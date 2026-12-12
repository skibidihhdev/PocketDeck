const $ = id => document.getElementById(id)
const pages = $('pages')
let socket
let layout = []
let stats = {}
let discord = {}
let microphone = {}
let recording = false
let voice = ''
let live = {}
let chat = []
let statusTimer
let waiting = null
let dragging = false
let mixerTimer
let panel = null
let running = []
let typing
let loops = []
let notices = []
let toggles = []
let timerValues = {}
let levels = {}
let trail = []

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
  $('locked').hidden = name !== 'locked'
}

const lockText = {
  approve: 'Allow this device on your PC to continue',
  pc: 'The deck was locked from your PC',
  pin: 'Enter your unlock PIN'
}

function showLocked(reason) {
  closeOverlays()
  $('notice').hidden = true
  $('why').textContent = lockText[reason] || ''
  $('code').value = ''
  $('code').hidden = $('unlock').hidden = reason !== 'pin'
  screen('locked')
}

let gamePage = null
let home = null

function goTo(pageId) {
  const target = layout.find(p => p.id === pageId)
  if (!target) return
  if (target.hidden) {
    trail = [target.id]
    drawFolder()
  } else {
    trail = []
    drawFolder()
    const index = visible().findIndex(p => p.id === pageId)
    if (index >= 0) pages.scrollTo({ left: index * pages.clientWidth })
  }
}

const shownPage = () => trail.at(-1) || visible()[currentPage()]?.id

function followGame(pageId) {
  if (pageId === gamePage) return
  if (pageId) {
    home ||= { page: visible()[currentPage()]?.id, trail: [...trail] }
    gamePage = pageId
    goTo(pageId)
    return
  }
  if (home && shownPage() === gamePage) {
    goTo(home.page)
    trail = [...home.trail]
    drawFolder()
  }
  gamePage = null
  home = null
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
    levels = {}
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
  } else if (message.type === 'voice') {
    voice = message.id
    paintDiscord()
  } else if (message.type === 'live') {
    Object.assign(live, message.values)
    paintLive()
  } else if (message.type === 'chat') {
    chat = message.messages
    paintChat()
  } else if (message.type === 'timers') {
    timerValues = message.values
    paintTimers()
  } else if (message.type === 'toggles') {
    toggles = message.keys
    paintToggles()
  } else if (message.type === 'levels') {
    const next = { ...message.values }
    document.querySelectorAll('.fader[data-drag]').forEach(key => delete next[key.dataset.level])
    levels = { ...levels, ...next }
    paintLevels()
  } else if (message.type === 'show') {
    goTo(message.pageId)
  } else if (message.type === 'locked') {
    showLocked(message.reason)
  } else if (message.type === 'game') {
    followGame(message.pageId)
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
    const key = document.querySelector(`.key[data-page="${message.page}"][data-slot="${message.slot}"]`)
    if (!key) return
    const name = message.ok ? 'ok' : 'fail'
    key.classList.add(name)
    setTimeout(() => key.classList.remove(name), 400)
    if (!message.ok) status(message.reason, 3000)
  }
}

const visible = () => layout.filter(p => !p.hidden)
const currentPage = () => Math.round(pages.scrollLeft / (pages.clientWidth || 1))

function draw() {
  let index = currentPage()
  const shown = visible()
  const kept = shown.findIndex(p => p.id === pages.children[index]?.dataset.id)
  if (kept >= 0) index = kept
  pages.replaceChildren(...shown.map(p => drawPage(p, pages)))
  $('dots').replaceChildren(...(shown.length > 1 ? shown.map(() => document.createElement('i')) : []))
  pages.scrollLeft = Math.min(index, shown.length - 1) * pages.clientWidth
  paintDots()
  drawFolder()
  paintAll()
}

function paintAll() {
  paintStats()
  paintDiscord()
  paintRunning()
  paintToggles()
  paintLevels()
  paintTimers()
  paintLive()
  paintChat()
}

function drawFolder() {
  trail = trail.filter(id => layout.some(p => p.id === id))
  $('folder').hidden = !trail.length
  if (!trail.length) return
  const page = layout.find(p => p.id === trail.at(-1))
  $('foldername').textContent = page.name || 'Folder'
  $('folderpage').replaceChildren(drawPage(page, $('folderpage')))
  paintAll()
}

function openFolder(id) {
  if (!layout.some(p => p.id === id)) return
  trail.push(id)
  drawFolder()
}

$('back').onclick = () => {
  trail.pop()
  drawFolder()
}

function drawPage(page, area) {
  const node = document.createElement('div')
  node.className = 'page'
  node.dataset.id = page.id
  const { tiles } = arrange(page)
  const spanned = tiles.some(t => t.w > 1 || t.h > 1)
  const turned = !spanned && (area.clientHeight > area.clientWidth) !== (page.rows > page.cols)
  const rows = turned ? page.cols : page.rows
  const cols = turned ? page.rows : page.cols
  const size = Math.floor(Math.min((area.clientWidth - 28 - 12 * (cols - 1)) / cols, (area.clientHeight - 28 - 12 * (rows - 1)) / rows, 180))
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

function drawFader(page, slot, data) {
  const key = document.createElement('div')
  key.className = `key fader ${data.slider.vertical ? 'vertical' : 'horizontal'}`
  key.dataset.page = page.id
  key.dataset.slot = slot
  key.dataset.level = data.slider.key
  paintTint(key, data.color, page.keyOpacity)
  const fill = document.createElement('i')
  const icon = document.createElement('b')
  icon.textContent = data.icon
  const percent = document.createElement('em')
  key.append(fill, icon, percent)
  if (data.showLabel && data.label) {
    const label = document.createElement('span')
    label.textContent = data.label
    key.append(label)
  }
  let sent = 0
  const move = (event, final) => {
    const box = key.getBoundingClientRect()
    const share = data.slider.vertical ? 1 - (event.clientY - box.top) / box.height : (event.clientX - box.left) / box.width
    const value = Math.round(Math.min(Math.max(share, 0), 1) * 100)
    levels[data.slider.key] = value
    paintLevels()
    if (final || Date.now() - sent > 80) {
      sent = Date.now()
      send({ type: 'level', key: data.slider.key, volume: value })
    }
  }
  key.onpointerdown = event => {
    key.setPointerCapture(event.pointerId)
    key.dataset.drag = '1'
    move(event)
  }
  key.onpointermove = event => key.dataset.drag && move(event)
  const finish = event => {
    if (!key.dataset.drag) return
    delete key.dataset.drag
    move(event, true)
  }
  key.onpointerup = finish
  key.onpointercancel = () => delete key.dataset.drag
  return key
}

function gestures(key, data, fire) {
  let timer
  let held = false
  let waitingTap = null
  if (data.hold) {
    key.onpointerdown = () => {
      held = false
      clearTimeout(timer)
      timer = setTimeout(() => {
        held = true
        navigator.vibrate?.(20)
        fire('hold')
      }, 500)
    }
    const cancel = () => clearTimeout(timer)
    key.onpointerup = cancel
    key.onpointerleave = cancel
    key.onpointercancel = cancel
    key.oncontextmenu = event => event.preventDefault()
  }
  key.onclick = () => {
    if (held) {
      held = false
      return
    }
    if (!data.double) return fire('tap')
    if (waitingTap) {
      clearTimeout(waitingTap)
      waitingTap = null
      return fire('double')
    }
    waitingTap = setTimeout(() => {
      waitingTap = null
      fire('tap')
    }, 260)
  }
}

function drawKey(page, { slot, button: data }) {
  if (data.slider) return drawFader(page, slot, data)
  const key = document.createElement('button')
  key.className = 'key'
  key.dataset.page = page.id
  key.dataset.slot = slot
  paintTint(key, data.color, page.keyOpacity)
  if (data.toggle) {
    key.dataset.toggle = '1'
    key.look = { icon: data.icon, color: data.color, onIcon: data.onIcon, onColor: data.onColor, opacity: page.keyOpacity }
  }
  if (data.picture) {
    key.classList.add('pictured')
    key.append(pictureNode(data.picture.url, data.picture))
  }
  if (data.clock) {
    key.classList.add('clocked')
    key.append(clockNode(data.clock))
  } else if (data.stat || data.timer || !data.picture) {
    const icon = document.createElement('b')
    icon.textContent = data.stat || data.timer ? '--' : data.icon
    if (data.stat || data.timer) icon.className = 'stat'
    if (data.stat) icon.dataset.stat = data.stat
    if (data.timer) icon.dataset.timer = data.timer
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
  if (data.live) key.dataset.live = data.live
  if (data.opens === 'chat' && data.w * data.h > 1) {
    const list = document.createElement('div')
    list.className = 'chatlist mini'
    key.append(list)
  }
  if (data.decoration || data.clock) key.classList.add('static')
  else if (data.folder) key.onclick = () => openFolder(data.folder)
  else if (data.opens === 'mixer') key.onclick = openMixer
  else if (data.opens === 'tts') key.onclick = openSpeak
  else if (data.opens === 'chat') key.onclick = openChat
  else if (data.opens) key.onclick = () => openPanel(data.opens)
  else if (!data.stat) gestures(key, data, gesture => send({ type: 'press', page: page.id, slot, gesture }))
  return key
}

function openMixer() {
  $('apps').textContent = 'Loading…'
  $('mixer').hidden = false
  send({ type: 'mixer' })
  clearInterval(mixerTimer)
  mixerTimer = setInterval(() => !dragging && send({ type: 'mixer' }), 4000)
}

function chatRow(message) {
  const row = document.createElement('p')
  row.className = message.kind === 'event' ? 'event' : ''
  const name = document.createElement('b')
  name.textContent = message.kind === 'event' ? '★ ' : `${message.name}: `
  if (message.color) name.style.color = message.color
  const tag = document.createElement('i')
  tag.className = message.platform
  row.append(tag, name, document.createTextNode(message.text))
  return row
}

function paintChat() {
  const list = $('messages')
  if (!$('chat').hidden) {
    const bottom = list.scrollHeight - list.scrollTop - list.clientHeight < 60
    list.replaceChildren(...chat.map(chatRow))
    if (bottom) list.scrollTop = list.scrollHeight
  }
  document.querySelectorAll('.chatlist.mini').forEach(node => {
    node.replaceChildren(...chat.slice(-25).map(chatRow))
    node.scrollTop = node.scrollHeight
    node.closest('.key').classList.toggle('chatting', chat.length > 0)
  })
}

function openChat() {
  $('chat').hidden = false
  paintChat()
  $('messages').scrollTop = $('messages').scrollHeight
}

function paintLive() {
  document.querySelectorAll('[data-live]').forEach(key => {
    const value = live[key.dataset.live]
    if (!value) return
    if (value.icon) {
      const face = key.querySelector('b')
      if (face) face.textContent = value.icon
      return
    }
    let face = key.querySelector('.live')
    if (!face) {
      face = document.createElement('div')
      face.className = 'live'
      face.append(document.createElement('img'), document.createElement('strong'), document.createElement('small'))
      key.append(face)
      key.classList.add('showing')
    }
    const [image, text, sub] = face.children
    image.hidden = !value.image
    if (value.image && image.getAttribute('src') !== value.image) image.src = value.image
    text.textContent = value.text || ''
    sub.textContent = value.sub || ''
    key.classList.toggle('active', value.on === true)
  })
}

function openSpeak() {
  $('speak').hidden = false
  $('words').focus()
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
  trail = []
  $('folder').hidden = true
  $('panel').hidden = true
  $('speak').hidden = true
  $('chat').hidden = true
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
$('hush').onclick = closeOverlays
$('leave').onclick = closeOverlays
$('saying').onsubmit = event => {
  event.preventDefault()
  const text = $('words').value.trim()
  if (text) send({ type: 'say', text })
}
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

function paintToggles() {
  document.querySelectorAll('[data-toggle]').forEach(key => {
    const on = toggles.includes(`${key.dataset.page}:${key.dataset.slot}`)
    const { icon, color, onIcon, onColor, opacity } = key.look
    key.classList.toggle('on', on)
    const face = key.querySelector('b')
    if (face && !face.dataset.stat) face.textContent = on && onIcon ? onIcon : icon
    paintTint(key, on && onColor ? onColor : color, opacity)
  })
}

let watchTimer = 0

function stopwatchText(ms, precision) {
  const places = { s: 0, cs: 2, ms: 3 }[precision] ?? 3
  const total = Math.max(0, Math.floor(ms))
  const seconds = Math.floor(total / 1000)
  const h = Math.floor(seconds / 3600)
  const pad = n => String(n).padStart(2, '0')
  const base = `${h ? `${h}:` : ''}${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}`
  return places ? `${base}.${String(total % 1000).padStart(3, '0').slice(0, places)}` : base
}

function tickWatches() {
  const live = document.querySelectorAll('[data-run="1"]')
  live.forEach(node => { node.textContent = stopwatchText(Number(node.dataset.ms) + performance.now() - Number(node.dataset.at), node.dataset.precision) })
  if (!live.length && watchTimer) {
    clearInterval(watchTimer)
    watchTimer = 0
  }
  return live.length
}

function animate() {
  if (tickWatches() && !watchTimer) watchTimer = setInterval(tickWatches, 30)
}

function paintTimers() {
  document.querySelectorAll('[data-timer]').forEach(node => {
    const value = timerValues[node.dataset.timer]
    if (!value) return
    const key = node.closest('.key')
    node.textContent = value.text
    node.classList.toggle('long', value.text.length > 5)
    if (value.ms !== undefined) {
      node.dataset.ms = value.ms
      node.dataset.at = performance.now()
      node.dataset.precision = value.precision
      node.dataset.run = value.status === 'running' ? '1' : ''
    }
    key.classList.toggle('running', value.status === 'running')
    key.classList.toggle('looping', value.status === 'paused')
    key.classList.toggle('active', value.status === 'done')
  })
  animate()
}

function paintLevels() {
  document.querySelectorAll('.fader').forEach(key => {
    const value = levels[key.dataset.level]
    if (value === undefined) return
    key.style.setProperty('--v', `${value}%`)
    key.querySelector('em').textContent = `${value}%`
    key.dataset.painted = String(value)
  })
}

function paintStats() {
  document.querySelectorAll('[data-stat]').forEach(node => {
    const value = stats[node.dataset.stat]
    if (value === undefined) return
    node.textContent = value
    node.classList.toggle('long', value.length > 5 || (value.length > 3 && /\p{Extended_Pictographic}/u.test(value)))
  })
}

function paintDiscord() {
  document.querySelectorAll('[data-watch]').forEach(key => key.classList.toggle('active', ({ ...discord, ...microphone, recording, [`voice:${voice}`]: true })[key.dataset.watch] === true))
}

function paintDots() {
  [...$('dots').children].forEach((dot, i) => dot.classList.toggle('on', i === currentPage()))
}

$('pair').onsubmit = event => {
  event.preventDefault()
  const name = /iPad|Macintosh/.test(navigator.userAgent) ? 'iPad' : /iPhone/.test(navigator.userAgent) ? 'iPhone' : 'Device'
  send({ type: 'pair', pin: $('pin').value.trim(), name })
}

$('locked').onsubmit = event => {
  event.preventDefault()
  const pin = $('code').value.trim()
  $('code').value = ''
  if (pin) send({ type: 'unlock', pin })
}

pages.onscroll = paintDots
window.addEventListener('resize', () => !$('deck').hidden && draw())
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return send({ type: 'away' })
  send({ type: 'back' })
  if (socket.readyState === 1 && token) send({ type: 'auth', token })
})

connect()
