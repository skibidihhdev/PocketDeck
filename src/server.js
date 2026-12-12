const fs = require('fs')
const os = require('os')
const path = require('path')
const http = require('http')
const crypto = require('crypto')
const { WebSocketServer } = require('ws')
const { needsConfirm } = require('./actions')
const { appName } = require('./system')
const { idOf } = require('./timers')
const { isInfoKey } = require('./info')
const lockpin = require('./lockpin')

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

function createServer({ store, images, system, panels, readStats = async () => ({}), timers = { snapshot: () => ({}) }, info = { key: () => '', text: () => '' }, actions, onChange, discordState = () => ({}), speech, voiceState = () => '', obsLive, spotify, chat = () => [], onPending = () => {} }) {
  let pin = newPin()
  let failures = 0
  let lockedUntil = 0
  let looping = []
  let notices = []
  let microphone = {}
  let recording = false
  store.data.toggles ??= {}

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

  const liveKey = action => {
    if (action?.type === 'obsview') return `obs:${action.view || 'preview'}`
    if (action?.type === 'spotify') return `spotify:${action.command || 'nowplaying'}`
    return null
  }

  async function liveValues() {
    const keys = [...new Set(buttons().map(b => liveKey(b.action)).filter(Boolean))]
    const values = {}
    const views = keys.filter(k => k.startsWith('obs:')).map(k => k.slice(4))
    if (views.length && obsLive) {
      const read = await obsLive.read(views)
      for (const view of views) values[`obs:${view}`] = read[view]
    }
    const music = keys.filter(k => k.startsWith('spotify:'))
    if (music.length && spotify) {
      await spotify.refresh()
      const { title, artist, art, playing, liked } = spotify.current()
      const { connected } = spotify.status()
      const idle = connected ? 'Nothing playing' : 'Not connected'
      for (const key of music) {
        const command = key.slice(8)
        if (command === 'nowplaying') values[key] = { text: title || idle, sub: artist, image: art }
        else if (command === 'playpause') values[key] = { icon: playing ? '⏸️' : '▶️' }
        else if (command === 'like') values[key] = { icon: liked ? '💚' : '🤍' }
      }
    }
    return values
  }

  let liveBusy = false
  let liveAgain = false
  async function pushLive() {
    if (liveBusy) return void (liveAgain = true)
    if (!authed().length) return
    liveBusy = true
    try {
      const values = await liveValues()
      authed().forEach(s => {
        const fresh = Object.fromEntries(Object.entries(values).filter(([key, value]) => s.live?.get(key) !== JSON.stringify(value)))
        if (!Object.keys(fresh).length) return
        s.live ||= new Map()
        for (const [key, value] of Object.entries(fresh)) s.live.set(key, JSON.stringify(value))
        send(s, { type: 'live', values: fresh })
      })
    } finally {
      liveBusy = false
      if (liveAgain) {
        liveAgain = false
        pushLive()
      }
    }
  }

  const chatKeys = () => offered('chat')
  let chatTimer = null
  const sendChat = socket => chatKeys() && send(socket, { type: 'chat', messages: chat() })

  const statKey = action => {
    if (action?.type === 'weather' || action?.type === 'status') return info.key(action)
    if (action?.type !== 'stat') return null
    return action.stat === 'disk' ? `disk:${String(action.drive || 'C').toUpperCase()}` : action.stat
  }

  const watchedApp = action => {
    if (action?.type !== 'app') return null
    try { return appName(action.name) } catch { return null }
  }

  const sliders = () => buttons().filter(b => b.action?.type === 'slider').map(b => b.action)
  const levelKey = s => s.target === 'app' ? `app:${s.app || ''}` : s.target === 'mic' ? 'mic' : 'master'
  const plain = name => String(name).toLowerCase().replace(/\.exe$/, '')
  const timerActions = () => buttons().filter(b => b.action?.type === 'timer').map(b => b.action)
  const toggled = () => Object.keys(store.data.toggles).filter(k => store.data.toggles[k])
  const buttons = () => store.data.pages.flatMap(p => Object.values(p.buttons))
  const offered = kind => buttons().some(b => b.action?.type === kind)

  const watched = action => {
    if (action?.type === 'clip') return action.command === 'save' ? null : 'recording'
    if (action?.type === 'voice') return action.preset && action.preset !== 'off' ? `voice:${action.preset}` : null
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
      hidden: Boolean(page.hidden),
      buttons: Object.fromEntries(Object.entries(page.buttons).map(([slot, b]) => [slot, {
        label: b.label,
        icon: b.icon,
        color: b.color,
        w: b.w || 1,
        h: b.h || 1,
        picture: picture(b.picture),
        showLabel: b.showLabel !== false,
        decoration: b.action?.type === 'none',
        toggle: Boolean(b.toggle),
        onIcon: b.onIcon || '',
        onColor: b.onColor || '',
        hold: Boolean(b.holdAction) || b.action?.type === 'timer',
        timer: b.action?.type === 'timer' ? idOf(b.action) : null,
        double: Boolean(b.doubleAction),
        folder: b.action?.type === 'folder' ? b.action.target || null : null,
        slider: b.action?.type === 'slider' ? { key: levelKey(b.action), vertical: (b.h || 1) > (b.w || 1) } : null,
        stat: statKey(b.action),
        clock: b.action?.type === 'clock' ? { animation: b.action.animation, format: b.action.format, seconds: Boolean(b.action.seconds), date: Boolean(b.action.date), zone: b.action.zone || '', color: b.action.color } : null,
        opens: ['mixer', 'processes', 'clipboard', 'search', 'tts', 'chat'].includes(b.action?.type) ? b.action.type : null,
        app: watchedApp(b.action),
        live: liveKey(b.action),
        watch: watched(b.action),
        loop: b.action?.type === 'multi' ? b.action.id || null : null
      }]))
    }))
  })

  const known = id => store.data.devices.find(d => d.id === id)
  const lock = () => store.data.settings.lock || {}
  const grace = () => Math.max(Number(lock().again) || 0, 0) * 60000
  const pcLocked = () => Boolean(lock().button && store.data.auth.pcLocked)
  const lastActive = new Map()
  const pinTries = new Map()
  let game = null

  const gate = (socket, device) => {
    if (device.pending) return 'approve'
    if (pcLocked()) return 'pc'
    if (lock().pin && store.data.auth.lockPin && !socket.unlocked) return 'pin'
    return null
  }

  const apply = socket => {
    const device = known(socket.known)
    if (!device) return
    const reason = gate(socket, device)
    if (!reason) return void (socket.device || accept(socket, device))
    if (socket.gate === reason) return
    socket.gate = reason
    socket.device = null
    send(socket, { type: 'locked', reason })
    onChange()
  }

  const applyAll = () => sockets.clients.forEach(apply)

  const enter = (socket, device) => {
    socket.known = device.id
    socket.gate = null
    const last = lastActive.get(device.id)
    socket.unlocked = last !== undefined && Date.now() - last < grace()
    apply(socket)
  }

  const accept = (socket, device) => {
    socket.device = device.id
    socket.gate = null
    if (lock().pin && store.data.auth.lockPin) socket.unlocked = true
    device.seen = Date.now()
    store.save()
    socket.live = null
    send(socket, layout())
    send(socket, { type: 'game', pageId: game })
    send(socket, { type: 'discord', state: discordState() })
    send(socket, { type: 'loops', ids: looping })
    send(socket, { type: 'mic', state: microphone })
    send(socket, { type: 'recording', on: recording })
    send(socket, { type: 'voice', id: voiceState() })
    send(socket, { type: 'toggles', keys: toggled() })
    send(socket, { type: 'timers', values: timers.snapshot(timerActions()) })
    notices = notices.filter(n => Date.now() - n.at < 3600000)
    send(socket, { type: 'notices', notices })
    sendChat(socket)
    pushLive()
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
      const device = { id: crypto.randomUUID(), name: String(message.name || 'Device').slice(0, 40), hash: digest(token), added: Date.now() }
      if (lock().approve) device.pending = true
      store.data.devices.push(device)
      store.save()
      failures = 0
      pin = newPin()
      send(socket, { type: 'paired', token })
      enter(socket, device)
      onChange()
      if (device.pending) onPending(device.name)
    },
    auth(socket, message) {
      const device = store.data.devices.find(d => d.hash === digest(String(message.token)))
      if (!device) return send(socket, { type: 'unpaired' })
      if (socket.known !== device.id) return enter(socket, device)
      socket.gate = null
      socket.device = null
      apply(socket)
    },
    unlock(socket, message) {
      if (socket.gate !== 'pin') return
      const tries = pinTries.get(socket.known) || { count: 0, until: 0 }
      pinTries.set(socket.known, tries)
      if (Date.now() < tries.until) return send(socket, { type: 'denied', reason: 'Too many tries. Wait a minute.' })
      if (!lockpin.matches(String(message.pin), store.data.auth.lockPin)) {
        if (++tries.count >= 5) {
          tries.count = 0
          tries.until = Date.now() + 60000
        }
        return send(socket, { type: 'denied', reason: 'Wrong PIN' })
      }
      pinTries.delete(socket.known)
      socket.unlocked = true
      apply(socket)
    },
    away(socket) {
      if (socket.device) socket.awayAt = Date.now()
    },
    back(socket) {
      const since = socket.awayAt
      socket.awayAt = 0
      if (!since || !socket.device || Date.now() - since < grace()) return
      socket.unlocked = false
      lastActive.delete(socket.known)
      apply(socket)
    },
    async press(socket, message) {
      if (!socket.device) return
      const page = store.data.pages.find(p => p.id === message.page)
      const button = page?.buttons[message.slot]
      if (!button) return
      const gesture = ['hold', 'double'].includes(message.gesture) ? message.gesture : 'tap'
      const id = `${page.id}:${message.slot}`
      const flips = gesture === 'tap' && button.toggle
      let action = button.action
      if (gesture === 'hold') action = button.holdAction || (button.action?.type === 'timer' ? { ...button.action, command: 'reset' } : null)
      else if (gesture === 'double') action = button.doubleAction
      else if (flips && store.data.toggles[id] && button.offAction) action = button.offAction
      if (!action) return
      if (((button.confirm && gesture === 'tap') || needsConfirm(action)) && message.confirmed !== true) {
        const retry = { type: 'press', page: message.page, slot: message.slot, gesture, confirmed: true }
        return send(socket, { type: 'confirm', question: `Run "${button.label || 'this button'}"?`, retry })
      }
      try {
        await actions.run(action)
        if (flips) {
          if (store.data.toggles[id]) delete store.data.toggles[id]
          else store.data.toggles[id] = true
          store.save()
          authed().forEach(s => send(s, { type: 'toggles', keys: toggled() }))
        }
        send(socket, { type: 'result', page: message.page, slot: message.slot, ok: true })
        if (action.type === 'spotify') pushLive()
      } catch (error) {
        send(socket, { type: 'result', page: message.page, slot: message.slot, ok: false, reason: error.message })
      }
    },
    async say(socket, message) {
      if (!socket.device || !offered('tts') || typeof message.text !== 'string') return
      try {
        await speech.say({ text: message.text })
        send(socket, { type: 'done', text: 'Speaking' })
      } catch (error) {
        send(socket, { type: 'denied', reason: error.message })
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
    async level(socket, message) {
      if (!socket.device || !Number.isFinite(message.volume)) return
      const volume = Math.round(Math.min(Math.max(message.volume, 0), 100))
      const target = String(message.key || '')
      const slider = sliders().find(s => levelKey(s) === target)
      if (!slider) return
      try {
        if (slider.target === 'mic') await system.micLevelSet(volume)
        else await system.audioSet({ name: slider.target === 'app' ? String(slider.app).slice(0, 100) : 'master', volume })
      } catch (error) {
        send(socket, { type: 'denied', reason: error.message })
      }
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

  async function readLevels() {
    const wanted = sliders()
    const values = {}
    if (!wanted.length) return values
    try {
      if (wanted.some(s => s.target !== 'mic')) {
        const list = await system.audioList()
        for (const s of wanted) {
          if (s.target === 'mic') continue
          const found = list.find(a => s.target === 'master' ? a.name === 'master' : plain(a.name) === plain(s.app || ''))
          if (found) values[levelKey(s)] = found.volume
        }
      }
      if (wanted.some(s => s.target === 'mic')) {
        const level = await system.micLevel()
        if (level >= 0) values.mic = level
      }
    } catch {}
    return values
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
    socket.on('close', () => {
      if (!socket.known) return
      if (socket.unlocked && socket.device) lastActive.set(socket.known, socket.awayAt || Date.now())
      onChange()
    })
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
    pushLive()
    try {
      const infos = buttons().map(b => b.action).filter(a => a?.type === 'weather' || a?.type === 'status')
      const keys = buttons().map(b => statKey(b.action)).filter(k => k && !isInfoKey(k))
      const apps = [...new Set(buttons().map(b => watchedApp(b.action)).filter(Boolean))]
      const [values, running, levels] = await Promise.all([readStats(keys), apps.length ? system.running(apps).catch(() => []) : [], readLevels(), updateMicrophone()])
      authed().forEach(s => {
        send(s, { type: 'stats', values: { ...values, ...Object.fromEntries(infos.map(a => [info.key(a), info.text(a)])) } })
        if (Object.keys(levels).length) send(s, { type: 'levels', values: levels })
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
      clearTimeout(chatTimer)
      sockets.clients.forEach(s => s.terminate())
      server.close()
    },
    refresh() {
      applyAll()
      authed().forEach(s => {
        s.live = null
        send(s, layout())
        sendChat(s)
        send(s, { type: 'timers', values: timers.snapshot(timerActions()) })
        send(s, { type: 'toggles', keys: toggled() })
      })
    },
    connected: () => authed().length > 0,
    showGame(pageId) {
      game = pageId
      authed().forEach(s => send(s, { type: 'game', pageId }))
    },
    setPcLocked(on) {
      store.data.auth.pcLocked = Boolean(on)
      store.save()
      applyAll()
      onChange()
    },
    pcLocked,
    setLockPin(pin) {
      if (pin && !lockpin.valid(pin)) throw new Error('Use 4 to 8 digits')
      if (pin) store.data.auth.lockPin = lockpin.hash(pin)
      else delete store.data.auth.lockPin
      store.save()
      lastActive.clear()
      pinTries.clear()
      sockets.clients.forEach(s => { s.unlocked = false })
      applyAll()
    },
    approve(deviceId) {
      const device = known(deviceId)
      if (!device) return
      delete device.pending
      store.save()
      applyAll()
      onChange()
    },
    rename(deviceId, name) {
      const device = known(deviceId)
      const next = String(name || '').trim().slice(0, 40)
      if (!device || !next) return
      device.name = next
      store.save()
    },
    updateMicrophone,
    liveChanged: pushLive,
    chatChanged() {
      chatTimer ||= setTimeout(() => {
        chatTimer = null
        authed().forEach(sendChat)
      }, 300)
    },
    watching: () => authed().length > 0 && chatKeys(),
    voiceChanged: () => authed().forEach(s => send(s, { type: 'voice', id: voiceState() })),
    setRecording(on) {
      if (on === recording) return
      recording = on
      authed().forEach(s => send(s, { type: 'recording', on }))
    },
    announce: text => authed().forEach(s => send(s, { type: 'done', text })),
    timersChanged: () => authed().forEach(s => send(s, { type: 'timers', values: timers.snapshot(timerActions()) })),
    togglesChanged: () => authed().forEach(s => send(s, { type: 'toggles', keys: toggled() })),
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
      lastActive.delete(deviceId)
      ;[...sockets.clients].filter(s => s.known === deviceId).forEach(s => {
        s.device = null
        s.known = null
        s.gate = null
        send(s, { type: 'unpaired' })
      })
      onChange()
    },
    status: () => ({
      pin,
      addresses: addresses(),
      pcLocked: pcLocked(),
      devices: store.data.devices.map(d => ({ id: d.id, name: d.name, pending: Boolean(d.pending), added: d.added, seen: d.seen, online: [...sockets.clients].some(s => s.known === d.id) }))
    })
  }
}

module.exports = { createServer }
