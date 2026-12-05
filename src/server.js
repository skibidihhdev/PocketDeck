const fs = require('fs')
const os = require('os')
const path = require('path')
const http = require('http')
const crypto = require('crypto')
const { WebSocketServer } = require('ws')
const { needsConfirm } = require('./actions')
const { appName } = require('./system')

const files = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'],
  '/grid.js': ['grid.js', 'text/javascript'],
  '/clock.js': ['clock.js', 'text/javascript'],
  '/clock.css': ['clock.css', 'text/css'],
  '/manifest.json': ['manifest.json', 'application/manifest+json'],
  '/icon.png': ['icon.png', 'image/png']
}

const digest = text => crypto.createHash('sha256').update(text).digest('hex')
const newPin = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0')

function addresses() {
  const virtual = /virtual|vethernet|vmware|vbox|wsl|docker|hyper-v|loopback|tailscale/i
  return Object.entries(os.networkInterfaces())
    .flatMap(([name, list]) => list.map(entry => ({ name, ...entry })))
    .filter(e => e.family === 'IPv4' && !e.internal && !e.address.startsWith('169.254.'))
    .sort((a, b) => score(b) - score(a))
    .map(e => e.address)

  function score(e) {
    return (virtual.test(e.name) ? 0 : 10) + (e.address.startsWith('192.168.') ? 2 : 1)
  }
}

function createServer({ store, images, system, panels, readStats = async () => ({}), actions, onChange, discordState = () => ({}) }) {
  let pin = newPin()
  let failures = 0
  let lockedUntil = 0
  let looping = []
  let notices = []
  let microphone = {}
  let recording = false

  const server = http.createServer((request, response) => {
    const url = request.url.split('?')[0]
    const image = url.startsWith('/images/') && images?.find(url.slice(8))
    if (image) {
      response.writeHead(200, { 'Content-Type': images.type(image), 'Cache-Control': 'max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' })
      return fs.createReadStream(images.path(image)).on('error', () => response.destroy()).pipe(response)
    }
    const entry = files[url]
    if (!entry) return response.writeHead(404).end()
    response.writeHead(200, { 'Content-Type': entry[1], 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' })
    fs.createReadStream(path.join(__dirname, 'mobile', entry[0])).pipe(response)
  })

  const sockets = new WebSocketServer({ server, maxPayload: 4096 })
  sockets.on('error', () => {})

  const send = (socket, message) => socket.readyState === 1 && socket.send(JSON.stringify(message))
  const authed = () => [...sockets.clients].filter(s => s.device)

  const statKey = action => {
    if (action?.type !== 'stat') return null
    return action.stat === 'disk' ? `disk:${String(action.drive || 'C').toUpperCase()}` : action.stat
  }

  const watchedApp = action => {
    if (action?.type !== 'app') return null
    try { return appName(action.name) } catch { return null }
  }

  const buttons = () => store.data.pages.flatMap(p => Object.values(p.buttons))
  const offered = kind => buttons().some(b => b.action?.type === kind)

  const watched = action => {
    if (action?.type === 'clip') return action.command === 'save' ? null : 'recording'
    if (action?.type === 'mic') return action.scope === 'voice' ? 'micvoice' : 'mic'
    if (action?.type !== 'discord') return null
    if (action.command.startsWith('screen')) return 'screenshare'
    return ['mute', 'deafen', 'video'].includes(action.command) ? action.command : null
  }

  const picture = view => {
    const found = view && store.data.library.find(i => i.id === view.id)
    return found ? { url: `/images/${found.file}`, fit: view.fit, zoom: view.zoom, x: view.x, y: view.y } : null
  }

  const layout = () => ({
    type: 'layout',
    pages: store.data.pages.map(page => ({
      id: page.id,
      name: page.name,
      rows: page.rows,
      cols: page.cols,
      background: picture(page.background),
      dim: page.dim ?? 30,
      keyOpacity: page.keyOpacity ?? 100,
      buttons: Object.fromEntries(Object.entries(page.buttons).map(([slot, b]) => [slot, {
        label: b.label,
        icon: b.icon,
        color: b.color,
        w: b.w || 1,
        h: b.h || 1,
        picture: picture(b.picture),
        showLabel: b.showLabel !== false,
        decoration: b.action?.type === 'none',
        stat: statKey(b.action),
        clock: b.action?.type === 'clock' ? { animation: b.action.animation, format: b.action.format, seconds: Boolean(b.action.seconds), date: Boolean(b.action.date), zone: b.action.zone || '', color: b.action.color } : null,
        opens: ['mixer', 'processes', 'clipboard', 'search'].includes(b.action?.type) ? b.action.type : null,
        app: watchedApp(b.action),
        watch: watched(b.action),
        loop: b.action?.type === 'multi' ? b.action.id || null : null
      }]))
    }))
  })

  const accept = (socket, device) => {
    socket.device = device.id
    send(socket, layout())
    send(socket, { type: 'discord', state: discordState() })
    send(socket, { type: 'loops', ids: looping })
    send(socket, { type: 'mic', state: microphone })
    send(socket, { type: 'recording', on: recording })
    notices = notices.filter(n => Date.now() - n.at < 3600000)
    send(socket, { type: 'notices', notices })
    onChange()
  }

  const handlers = {
    pair(socket, message) {
      if (Date.now() < lockedUntil) return send(socket, { type: 'denied', reason: 'Too many tries. Wait a minute.' })
      if (message.pin !== pin) {
        if (++failures >= 5) {
          failures = 0
          lockedUntil = Date.now() + 60000
          pin = newPin()
          onChange()
        }
        return send(socket, { type: 'denied', reason: 'Wrong PIN' })
      }
      const token = crypto.randomBytes(32).toString('hex')
      const device = { id: crypto.randomUUID(), name: String(message.name || 'Device').slice(0, 40), hash: digest(token) }
      store.data.devices.push(device)
      store.save()
      failures = 0
      pin = newPin()
      send(socket, { type: 'paired', token })
      accept(socket, device)
    },
    auth(socket, message) {
      const device = store.data.devices.find(d => d.hash === digest(String(message.token)))
      device ? accept(socket, device) : send(socket, { type: 'unpaired' })
    },
    async press(socket, message) {
      if (!socket.device) return
      const button = store.data.pages.find(p => p.id === message.page)?.buttons[message.slot]
      if (!button) return
      if ((button.confirm || needsConfirm(button.action)) && message.confirmed !== true) {
        const retry = { type: 'press', page: message.page, slot: message.slot, confirmed: true }
        return send(socket, { type: 'confirm', question: `Run "${button.label || 'this button'}"?`, retry })
      }
      try {
        await actions.run(button.action)
        send(socket, { type: 'result', slot: message.slot, ok: true })
      } catch (error) {
        send(socket, { type: 'result', slot: message.slot, ok: false, reason: error.message })
      }
    },
    dismiss(socket, message) {
      if (!socket.device) return
      notices = notices.filter(n => n.id !== message.id)
      authed().forEach(s => send(s, { type: 'notices', notices }))
    },
    async panel(socket, message) {
      if (!socket.device) return
      await sendPanel(socket, message.kind, message.query)
    },
    async panelAction(socket, message) {
      const panel = socket.device && offered(message.kind) && panels?.get(message.kind)
      if (!panel || typeof message.id !== 'string' || typeof message.act !== 'string') return
      const question = panel.confirm(message.id, message.act, socket)
      if (question && message.confirmed !== true) {
        const { kind, id, act, query } = message
        return send(socket, { type: 'confirm', question, retry: { type: 'panelAction', kind, id, act, query, confirmed: true } })
      }
      try {
        await panel.act(message.id, message.act, socket)
        send(socket, { type: 'done', text: 'Done' })
        if (message.kind === 'processes') setTimeout(() => sendPanel(socket, 'processes'), 800)
      } catch (error) {
        send(socket, { type: 'denied', reason: error.message })
      }
    },
    async mixer(socket) {
      if (!socket.device) return
      await sendMixer(socket)
    },
    async volume(socket, message) {
      if (!socket.device || typeof message.app !== 'string') return
      const change = { name: message.app.slice(0, 100) }
      if (Number.isFinite(message.volume)) change.volume = Math.round(Math.min(Math.max(message.volume, 0), 100))
      if (message.mute === true) change.mute = 'toggle'
      try {
        await system.audioSet(change)
        if (change.mute) await sendMixer(socket)
      } catch (error) {
        send(socket, { type: 'denied', reason: error.message })
      }
    }
  }

  async function sendPanel(socket, kind, query = '') {
    const panel = offered(kind) && panels?.get(kind)
    if (!panel) return
    const reply = { type: 'panel', kind, title: panel.title, query: String(query).slice(0, 100) }
    try {
      send(socket, { ...reply, rows: await panel.rows(reply.query, socket) })
    } catch (error) {
      send(socket, { ...reply, rows: [], error: error.message })
    }
  }

  async function updateMicrophone() {
    if (!authed().length || !offered('mic')) return
    try {
      const { all, voice } = await system.micState()
      microphone = { mic: all, micvoice: voice }
    } catch {
      microphone = {}
    }
    authed().forEach(s => send(s, { type: 'mic', state: microphone }))
  }

  async function sendMixer(socket) {
    try {
      send(socket, { type: 'mixer', apps: await system.audioList() })
    } catch (error) {
      send(socket, { type: 'mixer', apps: [], error: error.message })
    }
  }

  sockets.on('connection', socket => {
    socket.on('error', () => {})
    socket.on('close', () => socket.device && onChange())
    socket.on('message', raw => {
      let message
      try { message = JSON.parse(raw) } catch { return }
      if (message && Object.hasOwn(handlers, message.type)) handlers[message.type](socket, message)
    })
  })

  let reading = false
  const ticker = setInterval(async () => {
    if (reading || !authed().length) return
    reading = true
    try {
      const keys = buttons().map(b => statKey(b.action)).filter(Boolean)
      const apps = [...new Set(buttons().map(b => watchedApp(b.action)).filter(Boolean))]
      const [values, running] = await Promise.all([readStats(keys), apps.length ? system.running(apps).catch(() => []) : [], updateMicrophone()])
      authed().forEach(s => {
        send(s, { type: 'stats', values })
        if (apps.length) send(s, { type: 'running', apps: running })
      })
    } finally {
      reading = false
    }
  }, 2000)

  return {
    listen: port => new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, '0.0.0.0', () => resolve(server.address().port))
    }),
    close() {
      clearInterval(ticker)
      sockets.clients.forEach(s => s.terminate())
      server.close()
    },
    refresh: () => authed().forEach(s => send(s, layout())),
    updateMicrophone,
    setRecording(on) {
      if (on === recording) return
      recording = on
      authed().forEach(s => send(s, { type: 'recording', on }))
    },
    announce: text => authed().forEach(s => send(s, { type: 'done', text })),
    showPage: pageId => authed().forEach(s => send(s, { type: 'show', pageId })),
    loopsChanged(ids) {
      looping = ids
      authed().forEach(s => send(s, { type: 'loops', ids }))
    },
    notify(text) {
      notices = [...notices, { id: crypto.randomUUID(), text, at: Date.now() }].slice(-5)
      authed().forEach(s => send(s, { type: 'notices', notices }))
    },
    clipboardChanged: () => authed().forEach(s => send(s, { type: 'changed', kind: 'clipboard' })),
    discordChanged: () => authed().forEach(s => send(s, { type: 'discord', state: discordState() })),
    forget(deviceId) {
      store.data.devices = store.data.devices.filter(d => d.id !== deviceId)
      store.save()
      authed().filter(s => s.device === deviceId).forEach(s => {
        s.device = null
        send(s, { type: 'unpaired' })
      })
      onChange()
    },
    status: () => ({
      pin,
      addresses: addresses(),
      devices: store.data.devices.map(d => ({ id: d.id, name: d.name, online: authed().some(s => s.device === d.id) }))
    })
  }
}

module.exports = { createServer }
