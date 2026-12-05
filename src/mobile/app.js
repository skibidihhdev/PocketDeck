const $ = id => document.getElementById(id)
const pages = $('pages')
let socket
let layout = []
let stats = {}
let discord = {}
let microphone = {}
let recording = false
let statusTimer
let waiting = null
let dragging = false
let mixerTimer
let panel = null
let running = []
let typing
let loops = []
let notices = []

const storage = {
  get: () => { try { return localStorage.getItem('token') } catch { return null } },
  set: value => { try { value ? localStorage.setItem('token', value) : localStorage.removeItem('token') } catch {} }
}
let token = storage.get()

function status(text, duration) {
  clearTimeout(statusTimer)
  $('status').textContent = text
  if (duration) statusTimer = setTimeout(() => status(''), duration)
}

function screen(name) {
  $('pair').hidden = name !== 'pair'
  $('deck').hidden = name !== 'deck'
}

const send = message => socket?.readyState === 1 && socket.send(JSON.stringify(message))

function connect() {
  socket = new WebSocket(`ws://${location.host}`)
  socket.onopen = () => {
    status('')
    token ? send({ type: 'auth', token }) : screen('pair')
  }
  socket.onclose = () => {
    status('Reconnecting…')
    closeOverlays()
    setTimeout(connect, 1500)
  }
  socket.onmessage = event => handle(JSON.parse(event.data))
}

function handle(message) {
  if (message.type === 'layout') {
    layout = message.pages
    screen('deck')
    draw()
  } else if (message.type === 'paired') {
    status('')
    token = message.token
    storage.set(token)
    $('pin').value = ''
    $('pin').blur()
  } else if (message.type === 'unpaired') {
    token = null
    storage.set(null)
    screen('pair')
  } else if (message.type === 'denied') {
    status(message.reason, 3000)
  } else if (message.type === 'confirm') {
    waiting = message.retry
    $('question').textContent = message.question
    $('confirm').hidden = false
  } else if (message.type === 'panel') {
    drawPanel(message)
  } else if (message.type === 'changed') {
    if (panel === message.kind) send({ type: 'panel', kind: panel })
  } else if (message.type === 'done') {
    status(message.text, 1200)
  } else if (message.type === 'mic') {
    microphone = message.state
    paintDiscord()
  } else if (message.type === 'recording') {
    recording = message.on
    paintDiscord()
  } else if (message.type === 'show') {
    const index = layout.findIndex(p => p.id === message.pageId)
    if (index >= 0) pages.scrollTo({ left: index * pages.clientWidth })
  } else if (message.type === 'loops') {
    loops = message.ids
    paintRunning()
  } else if (message.type === 'notices') {
    notices = message.notices
    drawNotice()
  } else if (message.type === 'running') {
    running = message.apps
    paintRunning()
  } else if (message.type === 'mixer') {
    drawMixer(message)
  } else if (message.type === 'stats') {
    stats = message.values
    paintStats()
  } else if (message.type === 'discord') {
    discord = message.state
    paintDiscord()
  } else if (message.type === 'result') {
    const key = pages.children[currentPage()]?.querySelector(`[data-slot="${message.slot}"]`)
    if (!key) return
    const name = message.ok ? 'ok' : 'fail'
    key.classList.add(name)
    setTimeout(() => key.classList.remove(name), 400)
    if (!message.ok) status(message.reason, 3000)
  }
}

const currentPage = () => Math.round(pages.scrollLeft / (pages.clientWidth || 1))

function draw() {
  let index = currentPage()
  const kept = layout.findIndex(p => p.id === pages.children[index]?.dataset.id)
  if (kept >= 0) index = kept
  pages.replaceChildren(...layout.map(drawPage))
  $('dots').replaceChildren(...(layout.length > 1 ? layout.map(() => document.createElement('i')) : []))
  pages.scrollLeft = Math.min(index, layout.length - 1) * pages.clientWidth
  paintDots()
  paintStats()
  paintDiscord()
  paintRunning()
}

function drawPage(page) {
  const node = document.createElement('div')
  node.className = 'page'
  node.dataset.id = page.id
  const { tiles } = arrange(page)
  const spanned = tiles.some(t => t.w > 1 || t.h > 1)
  const turned = !spanned && (pages.clientHeight > pages.clientWidth) !== (page.rows > page.cols)
  const rows = turned ? page.cols : page.rows
  const cols = turned ? page.rows : page.cols
  const size = Math.floor(Math.min((pages.clientWidth - 28 - 12 * (cols - 1)) / cols, (pages.clientHeight - 28 - 12 * (rows - 1)) / rows, 180))
  node.style.setProperty('--size', `${size}px`)
  node.style.gridTemplate = `repeat(${rows}, ${size}px) / repeat(${cols}, ${size}px)`
  if (page.background) {
    const backdrop = document.createElement('div')
    backdrop.className = 'backdrop'
    const shade = document.createElement('i')
    shade.style.opacity = page.dim / 100
    backdrop.append(pictureNode(page.background.url, page.background), shade)
    node.append(backdrop)
  }
  tiles.forEach(tile => {
    const index = tile.r * page.cols + tile.c
    const r = turned ? Math.floor(index / cols) : tile.r
    const c = turned ? index % cols : tile.c
    const key = drawKey(page, tile)
    key.style.gridArea = `${r + 1} / ${c + 1} / span ${tile.h} / span ${tile.w}`
    node.append(key)
  })
  return node
}

function drawKey(page, { slot, button: data }) {
  const key = document.createElement('button')
  key.className = 'key'
  key.dataset.slot = slot
  paintTint(key, data.color, page.keyOpacity)
  if (data.picture) {
    key.classList.add('pictured')
    key.append(pictureNode(data.picture.url, data.picture))
  }
  if (data.clock) {
    key.classList.add('clocked')
    key.append(clockNode(data.clock))
  } else if (data.stat || !data.picture) {
    const icon = document.createElement('b')
    icon.textContent = data.stat ? '--' : data.icon
    if (data.stat) {
      icon.className = 'stat'
      icon.dataset.stat = data.stat
    }
    key.append(icon)
  }
  if (data.showLabel && data.label) {
    const label = document.createElement('span')
    label.textContent = data.label
    key.append(label)
  }
  if (data.watch) key.dataset.watch = data.watch
  if (data.app) key.dataset.app = data.app
  if (data.loop) key.dataset.loop = data.loop
  if (data.decoration || data.clock) key.classList.add('static')
  else if (data.opens === 'mixer') key.onclick = openMixer
  else if (data.opens) key.onclick = () => openPanel(data.opens)
  else if (!data.stat) key.onclick = () => send({ type: 'press', page: page.id, slot })
  return key
}

function openMixer() {
  $('apps').textContent = 'Loading…'
  $('mixer').hidden = false
  send({ type: 'mixer' })
  clearInterval(mixerTimer)
  mixerTimer = setInterval(() => !dragging && send({ type: 'mixer' }), 4000)
}

function openPanel(kind) {
  panel = kind
  $('panel').hidden = false
  $('title').textContent = ''
  $('finder').hidden = kind !== 'search'
  $('query').value = ''
  $('rows').textContent = kind === 'search' ? 'Type to search' : 'Loading…'
  if (kind === 'search') $('query').focus()
  send({ type: 'panel', kind })
}

function drawPanel({ kind, title, query, rows, error }) {
  if (kind !== panel || (kind === 'search' && query !== $('query').value.trim())) return
  $('title').textContent = title
  if (error || !rows.length) {
    $('rows').textContent = error || (kind === 'search' ? (query ? 'Nothing found' : 'Type to search') : 'Nothing here yet')
    return
  }
  $('rows').replaceChildren(...rows.map(row => {
    const node = document.createElement('div')
    const text = document.createElement('p')
    const name = document.createElement('span')
    const detail = document.createElement('small')
    name.textContent = row.title
    detail.textContent = row.detail
    text.append(name, detail)
    node.append(text, ...row.actions.map(([act, label]) => {
      const button = document.createElement('button')
      button.textContent = label
      button.onclick = () => send({ type: 'panelAction', kind, id: row.id, act })
      return button
    }))
    return node
  }))
}

function closeOverlays() {
  clearInterval(mixerTimer)
  waiting = null
  dragging = false
  panel = null
  $('panel').hidden = true
  $('mixer').hidden = true
  $('confirm').hidden = true
}

function drawMixer({ apps, error }) {
  if (dragging) return
  if (error || !apps.length) {
    $('apps').textContent = error || 'No apps are playing sound'
    return
  }
  $('apps').replaceChildren(...apps.map(app => {
    const row = document.createElement('div')
    const name = document.createElement('span')
    name.textContent = app.name === 'master' ? 'Whole PC' : app.name
    const slider = document.createElement('input')
    Object.assign(slider, { type: 'range', min: 0, max: 100, value: app.volume })
    let sent = 0
    const push = () => send({ type: 'volume', app: app.name, volume: Number(slider.value) })
    slider.oninput = () => {
      dragging = true
      if (Date.now() - sent < 150) return
      sent = Date.now()
      push()
    }
    slider.onchange = () => {
      dragging = false
      push()
    }
    const mute = document.createElement('button')
    mute.textContent = app.mute ? '🔇' : '🔊'
    mute.onclick = () => send({ type: 'volume', app: app.name, mute: true })
    row.append(name, mute, slider)
    return row
  }))
}

function dismiss() {
  waiting = null
  $('confirm').hidden = true
}

$('done').onclick = closeOverlays
$('close').onclick = closeOverlays
$('no').onclick = dismiss
$('yes').onclick = () => {
  if (waiting) send(waiting)
  dismiss()
}
$('finder').onsubmit = event => {
  event.preventDefault()
  $('query').blur()
}
$('query').oninput = () => {
  clearTimeout(typing)
  typing = setTimeout(() => send({ type: 'panel', kind: 'search', query: $('query').value.trim() }), 300)
}

function drawNotice() {
  $('notice').hidden = !notices.length
  if (!notices.length) return
  $('message').textContent = notices[0].text
  $('more').textContent = notices.length > 1 ? `${notices.length - 1} more` : ''
}

$('ok').onclick = () => {
  const [first] = notices
  if (first) send({ type: 'dismiss', id: first.id })
}

function paintRunning() {
  document.querySelectorAll('[data-app]').forEach(key => key.classList.toggle('running', running.includes(key.dataset.app)))
  document.querySelectorAll('[data-loop]').forEach(key => key.classList.toggle('looping', loops.includes(key.dataset.loop)))
}

function paintStats() {
  document.querySelectorAll('[data-stat]').forEach(node => {
    const value = stats[node.dataset.stat]
    if (value === undefined) return
    node.textContent = value
    node.classList.toggle('long', value.length > 5)
  })
}

function paintDiscord() {
  document.querySelectorAll('[data-watch]').forEach(key => key.classList.toggle('active', ({ ...discord, ...microphone, recording })[key.dataset.watch] === true))
}

function paintDots() {
  [...$('dots').children].forEach((dot, i) => dot.classList.toggle('on', i === currentPage()))
}

$('pair').onsubmit = event => {
  event.preventDefault()
  const name = /iPad|Macintosh/.test(navigator.userAgent) ? 'iPad' : /iPhone/.test(navigator.userAgent) ? 'iPhone' : 'Device'
  send({ type: 'pair', pin: $('pin').value.trim(), name })
}

pages.onscroll = paintDots
window.addEventListener('resize', () => !$('deck').hidden && draw())
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && socket.readyState === 1 && token) send({ type: 'auth', token })
})

connect()
