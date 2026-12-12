const types = [
  ['none', 'Nothing (decoration)'], ['open', 'Open app, file or website'], ['hotkey', 'Hotkey'], ['text', 'Type text'],
  ['media', 'Media and volume'], ['sound', 'Play sound'], ['stopsounds', 'Stop all sounds'], ['voice', 'Voice effect'], ['speak', 'Say a phrase (text to speech)'], ['tts', 'Type to speak (from iPad)'], ['spotify', 'Spotify'], ['chat', 'Stream chat'], ['obsview', 'OBS preview and status'], ['obs', 'OBS'], ['discord', 'Discord'],
  ['app', 'Process: start, show or close'], ['window', 'Window: move and resize'], ['processes', 'Open process manager'], ['clipboard', 'Open clipboard history'], ['search', 'Open quick search'], ['clip', 'Clip the last moments'], ['mic', 'Mute microphone (all apps)'], ['volume', 'App volume'], ['mixer', 'Open volume mixer'], ['screenshot', 'Screenshot'], ['power', 'Power'],
  ['multi', 'Macro / multi-action'], ['hold', 'Hold keys'], ['mouse', 'Mouse'], ['page', 'Switch page'], ['notify', 'Show a reminder'], ['stopmacros', 'Stop all macros'], ['stat', 'System monitor'], ['clock', 'Digital clock'], ['folder', 'Open a folder (extra keys)'], ['slider', 'Slider (volume or microphone)'], ['timer', 'Timer (countdown, stopwatch, Pomodoro)'], ['weather', 'Weather'], ['status', 'Status (website up or down, text file)']
]
const stepTypes = [...types.filter(([t]) => !['none', 'multi', 'stat', 'clock', 'mixer', 'processes', 'clipboard', 'search', 'folder', 'slider', 'timer', 'weather', 'status', 'tts', 'chat', 'obsview'].includes(t)), ['delay', 'Wait'], ['onlyif', 'Only continue if…']]
const mediaKeys = [['playpause', 'Play / pause'], ['next', 'Next track'], ['previous', 'Previous track'], ['stop', 'Stop'], ['mute', 'Mute'], ['volumeup', 'Volume up'], ['volumedown', 'Volume down']]
const obsCommands = [['scene', 'Switch scene'], ['record', 'Start / stop recording'], ['stream', 'Start / stop stream'], ['mute', 'Mute / unmute source']]

const discordCommands = [['muteon', 'Mute'], ['muteoff', 'Unmute'], ['mute', 'Mute / unmute'], ['deafen', 'Deafen / undeafen'], ['screenshare', 'Start / stop screen share'], ['screenstart', 'Start screen share'], ['screenstop', 'Stop screen share'], ['video', 'Camera on / off'], ['join', 'Join voice channel'], ['leave', 'Leave voice channel'], ['noise', 'Noise suppression on / off'], ['mode', 'Switch voice activity / push to talk']]

const monitorTypes = [['cpu', 'CPU usage'], ['gpu', 'GPU usage'], ['gputemp', 'GPU temperature'], ['ram', 'RAM usage'], ['down', 'Download speed'], ['up', 'Upload speed'], ['ping', 'Ping'], ['disk', 'Free disk space']]
const powerCommands = [['lock', 'Lock'], ['sleep', 'Sleep'], ['restart', 'Restart'], ['shutdown', 'Shut down'], ['logoff', 'Sign out']]
const volumeCommands = [['up', 'Volume up'], ['down', 'Volume down'], ['mute', 'Mute / unmute'], ['set', 'Set to a level']]

const appCommands = [['show', 'Show it, or start if closed'], ['start', 'Start'], ['close', 'Close'], ['kill', 'Force close']]
const windowCommands = [['left', 'Left half'], ['right', 'Right half'], ['top', 'Top half'], ['bottom', 'Bottom half'], ['topleft', 'Top left quarter'], ['topright', 'Top right quarter'], ['bottomleft', 'Bottom left quarter'], ['bottomright', 'Bottom right quarter'], ['center', 'Center'], ['custom', 'Custom position'], ['maximize', 'Maximize'], ['minimize', 'Minimize'], ['restore', 'Restore'], ['focus', 'Bring to front'], ['nextscreen', 'Active window to next screen'], ['desktop', 'Show desktop']]

let state
let view = 'buttons'
let pageIndex = 0
let slot = null
let address = ''
let saveTimer
const root = document.getElementById('view')

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  const { value, ...rest } = props
  Object.assign(node, rest)
  node.append(...children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false))
  if (value !== undefined) node.value = value
  return node
}

const button = (label, onclick, className = '') => el('button', { textContent: label, onclick, className })
const field = (label, control) => el('label', { className: 'field' }, label, control)

function save() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => window.deck.save(state), 250)
}

function flush() {
  clearTimeout(saveTimer)
  return window.deck.save(state)
}

function toast(message) {
  const node = document.getElementById('toast')
  node.textContent = message
  node.className = 'on'
  clearTimeout(node.timer)
  node.timer = setTimeout(() => { node.className = '' }, 3500)
}

function input(target, key, { type = 'text', placeholder = '', after } = {}) {
  return el('input', {
    type,
    placeholder,
    value: target[key] ?? '',
    oninput: e => {
      target[key] = type === 'number' || type === 'range' ? Number(e.target.value) : e.target.value
      save()
      after?.()
    }
  })
}

function select(options, value, onchange) {
  return el('select', { value, onchange: e => onchange(e.target.value) },
    options.map(([v, label]) => el('option', { value: v, textContent: label })))
}

function checkbox(label, key) {
  return el('label', { className: 'check' },
    el('input', { type: 'checkbox', checked: state.settings[key], onchange: e => { state.settings[key] = e.target.checked; save() } }),
    label)
}

function recorder(action) {
  const node = input(action, 'keys', { placeholder: 'Click and press keys' })
  const names = { Control: 'ctrl', Meta: 'win', Escape: 'esc', ' ': 'space', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }
  node.onkeydown = e => {
    e.preventDefault()
    let key = names[e.key] || e.key.toLowerCase()
    if (/^Key[A-Z]$/.test(e.code)) key = e.key.length === 1 && /[a-z]/i.test(e.key) ? e.key.toLowerCase() : e.code.slice(3).toLowerCase()
    if (/^Digit\d$/.test(e.code)) key = e.code.slice(5)
    const mods = [e.ctrlKey && 'ctrl', e.shiftKey && 'shift', e.altKey && 'alt', e.metaKey && 'win'].filter(Boolean)
    action.keys = [...new Set([...mods, key])].join('+')
    node.value = action.keys
    save()
  }
  return node
}

function fresh(type) {
  const base = {
    open: { target: '' }, hotkey: { keys: '' }, text: { text: '' }, media: { key: 'playpause' },
    sound: { soundId: state.sounds[0]?.id || '' }, voice: { preset: 'deep' }, speak: { text: '', voice: '' }, spotify: { command: 'nowplaying' }, obsview: { view: 'preview' }, obs: { command: 'scene', name: '' },
    mic: { command: 'toggle', scope: 'all' }, clip: { command: 'save', seconds: 0 },
    multi: { id: crypto.randomUUID(), steps: [], mode: 'times', repeat: 1, gap: 500 }, hold: { keys: '', ms: 500 }, mouse: { command: 'left', at: false, x: 0, y: 0, amount: 3 }, page: { pageId: state.pages[0].id }, notify: { message: '' }, onlyif: { check: 'running', app: '' }, discord: { command: 'mute' }, stat: { stat: 'cpu' }, clock: { animation: 'slide', format: 'auto', seconds: true, date: true, zone: '', color: '#ffffff' }, volume: { app: 'master', command: 'up', step: 5, level: 50 }, screenshot: { target: 'primary', copy: true }, app: { command: 'show', name: '', path: '' }, window: { command: 'left', app: '', x: 0, y: 0, w: 50, h: 100 }, power: { command: 'lock' }, folder: { target: '' }, slider: { target: 'master', app: '' }, timer: { id: crypto.randomUUID(), precision: 'ms', mode: 'countdown', minutes: 5, work: 25, rest: 5, name: '', soundId: '' }, weather: { city: '', units: 'c' }, status: { check: 'website', url: 'https://', path: '' }, delay: { ms: 500 }
  }
  return { type, ...base[type] }
}

function actionFields(action) {
  if (action.type === 'open') {
    const target = input(action, 'target', { placeholder: 'https://… or C:\\…\\app.exe' })
    return [field('Target', target), button('Browse', async () => {
      const file = await window.deck.pickFile()
      if (!file) return
      action.target = target.value = file
      save()
    })]
  }
  if (action.type === 'hotkey') return [field('Keys', recorder(action))]
  if (action.type === 'text') {
    return [field('Text', el('textarea', { value: action.text, oninput: e => { action.text = e.target.value; save() } }))]
  }
  if (action.type === 'media') return [field('Control', select(mediaKeys, action.key, v => { action.key = v; save() }))]
  if (action.type === 'sound') {
    if (!state.sounds.length) return [el('p', { className: 'muted', textContent: 'Add sounds in the Sounds tab first.' })]
    if (!state.sounds.some(s => s.id === action.soundId)) {
      action.soundId = state.sounds[0].id
      save()
    }
    return [field('Sound', select(state.sounds.map(s => [s.id, s.name]), action.soundId, v => { action.soundId = v; save() }))]
  }
  if (action.type === 'voice') {
    return [
      field('Voice', select([['off', 'Normal voice (turn effects off)'], ...allVoices(state.settings).map(v => [v.id, v.name])], action.preset, v => { action.preset = v; save() })),
      el('p', { className: 'muted', textContent: 'Press once to turn it on and again to turn it off. The key turns red while it is on.' })
    ]
  }
  if (action.type === 'speak') {
    return [
      field('Text', el('textarea', { value: action.text, maxLength: 500, oninput: e => { action.text = e.target.value; save() } })),
      ttsPicker(action, 'voice', 'Same as in the Voice tab')
    ]
  }
  if (action.type === 'tts') return [el('p', { className: 'muted', textContent: 'Opens a text box on your iPad. What you type is spoken through your speakers and the PocketDeck microphone.' })]
  if (action.type === 'spotify') {
    return [
      field('Show', select([['nowplaying', 'Now playing (press to play or pause)'], ['playpause', 'Play / pause'], ['next', 'Next song'], ['previous', 'Previous song'], ['like', 'Like the current song']], action.command, v => { action.command = v; save() })),
      el('p', { className: 'muted', textContent: 'Connect Spotify in the Stream tab. Make the Now playing key bigger to see the cover.' })
    ]
  }
  if (action.type === 'chat') return [el('p', { className: 'muted', textContent: 'Shows your stream chat. A key larger than 1x1 shows the latest messages; press it for the full chat. Set up your channel in the Stream tab.' })]
  if (action.type === 'obsview') {
    return [
      field('Show', select([['preview', 'Live preview'], ['stream', 'Stream status'], ['record', 'Recording status'], ['scene', 'Current scene'], ['stats', 'Frame rate and CPU']], action.view, v => { action.view = v; save() })),
      el('p', { className: 'muted', textContent: 'Uses the OBS connection from Settings. Make the preview key bigger for a larger picture.' })
    ]
  }
  if (action.type === 'obs') {
    const named = ['scene', 'mute'].includes(action.command)
    return [
      field('Command', select(obsCommands, action.command, v => { action.command = v; save(); render() })),
      named && field(action.command === 'scene' ? 'Scene name' : 'Source name', input(action, 'name'))
    ]
  }
  if (action.type === 'discord') {
    return [
      field('Command', select(discordCommands, action.command, v => { action.command = v; save(); render() })),
      action.command === 'join' && channelPicker(action),
      action.command.startsWith('screen') && action.command !== 'screenstop' &&
        el('p', { className: 'muted', textContent: 'Discord may ask you to choose what to share on your PC.' })
    ]
  }
  if (action.type === 'clip') return clipActionFields(action)
  if (action.type === 'mic') {
    return [
      field('Command', select([['toggle', 'Mute / unmute'], ['on', 'Mute'], ['off', 'Unmute']], action.command, v => { action.command = v; save() })),
      field('What to mute', select([['all', 'Everything, including soundboard mic'], ['voice', 'My voice only, sounds still play']], action.scope, v => { action.scope = v; save() })),
      el('p', { className: 'muted', textContent: 'Mutes in Windows, so no app can hear you. The key turns red while muted.' })
    ]
  }
  if (action.type === 'hold') return [field('Keys', recorder(action)), field('Milliseconds', input(action, 'ms', { type: 'number' }))]
  if (action.type === 'mouse') return mouseFields(action)
  if (action.type === 'page') return [field('Page', select(state.pages.map(p => [p.id, p.name || 'Page']), action.pageId, v => { action.pageId = v; save() }))]
  if (action.type === 'notify') return [field('Message', el('textarea', { value: action.message, oninput: e => { action.message = e.target.value; save() } }))]
  if (action.type === 'onlyif') {
    return [
      field('Condition', select([['running', 'App is open'], ['notrunning', 'App is closed']], action.check, v => { action.check = v; save() })),
      processField(action, 'app', 'Process name, such as discord')
    ]
  }
  if (action.type === 'delay') return [field('Milliseconds', input(action, 'ms', { type: 'number' }))]
  if (action.type === 'clock') return clockFields(action)
  if (action.type === 'stat') {
    return [
      field('Show', select(monitorTypes, action.stat, v => { action.stat = v; if (v === 'disk') action.drive ||= 'C'; save(); render() })),
      action.stat === 'disk' && field('Drive letter', Object.assign(input(action, 'drive'), { maxLength: 1 })),
      ['gpu', 'gputemp'].includes(action.stat) && el('p', { className: 'muted', textContent: 'Read from your NVIDIA driver.' })
    ]
  }
  if (action.type === 'power') {
    return [
      field('Command', select(powerCommands, action.command, v => { action.command = v; save() })),
      el('p', { className: 'muted', textContent: 'Everything except Lock asks for confirmation on your iPad.' })
    ]
  }
  if (action.type === 'screenshot') {
    return [
      field('Capture', select([['primary', 'Main screen'], ['all', 'All screens']], action.target, v => { action.target = v; save() })),
      el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: action.copy, onchange: e => { action.copy = e.target.checked; save() } }), 'Copy to clipboard'),
      el('p', { className: 'muted', textContent: 'Saved in Pictures, in the PocketDeck folder.' })
    ]
  }
  if (action.type === 'volume') {
    return [
      appPicker(action),
      field('Command', select(volumeCommands, action.command, v => { action.command = v; save(); render() })),
      ['up', 'down'].includes(action.command) && field('Step in percent', input(action, 'step', { type: 'number' })),
      action.command === 'set' && field('Level in percent', input(action, 'level', { type: 'number' }))
    ]
  }
  if (action.type === 'folder') {
    const folders = state.pages.filter(p => p.hidden)
    return [
      field('Folder', select([['', 'Choose a folder page…'], ...folders.map(p => [p.id, p.name || 'Folder'])], action.target || '', v => { action.target = v; save() })),
      button('Create a new folder page', () => {
        const page = { id: crypto.randomUUID(), name: 'Folder', rows: 3, cols: 4, hidden: true, buttons: {} }
        state.pages.push(page)
        action.target = page.id
        save()
        render()
      }),
      el('p', { className: 'muted', textContent: 'A folder is a page that is not swiped to. The key opens it, and a Back button closes it. You can also turn any page into a folder with the Folder page box above the keys.' })
    ]
  }
  if (action.type === 'timer') {
    const sounds = [['', 'No sound'], ...state.sounds.map(s => [s.id, s.name])]
    return [
      field('Type', select([['countdown', 'Countdown'], ['stopwatch', 'Stopwatch'], ['pomodoro', 'Pomodoro (work and break)']], action.mode, v => { action.mode = v; save(); render() })),
      action.mode === 'stopwatch' && field('Show', select([['ms', 'Milliseconds (00:01.234)'], ['cs', 'Hundredths (00:01.23)'], ['s', 'Seconds (00:01)']], action.precision || 'ms', v => { action.precision = v; save() })),
      action.mode === 'countdown' && field('Minutes', input(action, 'minutes', { type: 'number', step: 0.5 })),
      action.mode === 'pomodoro' && [field('Work minutes', input(action, 'work', { type: 'number' })), field('Break minutes', input(action, 'rest', { type: 'number' }))],
      action.mode !== 'stopwatch' && field('Sound when finished', select(sounds, action.soundId || '', v => { action.soundId = v; save() })),
      field('Name in the reminder', input(action, 'name', { placeholder: 'Timer' })),
      el('p', { className: 'muted', textContent: 'Tap to start or pause. Hold the key to reset. You get a reminder on the PC and on your iPad when time is up.' })
    ]
  }
  if (action.type === 'weather') {
    return [
      field('City', input(action, 'city', { placeholder: 'Berlin' })),
      field('Units', select([['c', 'Celsius'], ['f', 'Fahrenheit']], action.units, v => { action.units = v; save() })),
      el('p', { className: 'muted', textContent: 'Uses the free Open-Meteo service. No account or key needed. Press Test to check the city. It updates every 15 minutes.' })
    ]
  }
  if (action.type === 'status') {
    const path = input(action, 'path', { placeholder: 'C:\\…\\status.txt' })
    return [
      field('Show', select([['website', 'Whether a website is up'], ['file', 'First line of a text file']], action.check, v => { action.check = v; save(); render() })),
      action.check === 'website' ? field('Web address', input(action, 'url', { placeholder: 'https://example.com' })) : [
        field('Text file', path),
        button('Browse', async () => {
          const file = await window.deck.pickFile()
          if (!file) return
          action.path = path.value = file
          save()
        }),
        el('p', { className: 'muted', textContent: 'Any program or script can write a line of text into the file, and the key shows it. It is checked every few seconds.' })
      ]
    ]
  }
  if (action.type === 'slider') {
    return [
      field('Controls', select([['master', 'Whole PC volume'], ['app', 'One app volume'], ['mic', 'Microphone volume (your voice, not the soundboard cable)']], action.target, v => { action.target = v; save(); render() })),
      action.target === 'app' && appPicker(action),
      el('p', { className: 'muted', textContent: 'Make the key wider than tall for a horizontal slider, or taller than wide for a vertical one.' })
    ]
  }
  if (action.type === 'app') {
    const target = input(action, 'path', { placeholder: 'C:\\…\\app.exe' })
    const opens = ['show', 'start'].includes(action.command)
    return [
      field('Command', select(appCommands, action.command, v => { action.command = v; save(); render() })),
      action.command !== 'start' && processField(action, 'name', 'Process name, such as discord'),
      opens && field('Program to start', target),
      opens && button('Browse', async () => {
        const file = await window.deck.pickFile()
        if (!file) return
        action.path = target.value = file
        action.name ||= file.split(/[\\/]/).pop().replace(/\.(exe|lnk)$/i, '').toLowerCase()
        save()
        render()
      }),
      el('p', { className: 'muted', textContent: 'The key gets a green border while the process is running.' })
    ]
  }
  if (action.type === 'window') {
    const global = ['nextscreen', 'desktop'].includes(action.command)
    return [
      field('Command', select(windowCommands, action.command, v => { action.command = v; save(); render() })),
      !global && processField(action, 'app', 'App (empty means the active window)'),
      ...(action.command === 'custom' ? [['x', 'From left %'], ['y', 'From top %'], ['w', 'Width %'], ['h', 'Height %']].map(([key, label]) => field(label, input(action, key, { type: 'number' }))) : [])
    ]
  }
  if (action.type === 'processes') return [el('p', { className: 'muted', textContent: 'Lists open apps on your iPad, where you can show or close them.' })]
  if (action.type === 'clipboard') return [el('p', { className: 'muted', textContent: 'Shows copied text on your iPad. Turn the history on in Settings.' })]
  if (action.type === 'search') return [el('p', { className: 'muted', textContent: 'Search Start menu apps, files in your main folders and the web from your iPad.' })]
  if (action.type === 'mixer') return [el('p', { className: 'muted', textContent: 'Opens volume sliders for every app on your iPad.' })]
  if (action.type === 'multi') {
    const steps = action.steps
    action.id ||= crypto.randomUUID()
    return [
      field('Repeat', select([['times', 'A set number of times'], ['toggle', 'Until pressed again']], action.mode || 'times', v => { action.mode = v; save(); render() })),
      action.mode !== 'toggle' && field('Times', input(Object.assign(action, { repeat: action.repeat || 1 }), 'repeat', { type: 'number' })),
      (action.mode === 'toggle' || action.repeat > 1) && field('Pause between rounds (ms)', input(Object.assign(action, { gap: action.gap ?? 500 }), 'gap', { type: 'number' })),
      el('p', { className: 'muted', textContent: 'Press the key again to stop. Ctrl+Alt+F12 stops all macros.' }),
      ...steps.map((step, i) => el('div', { className: 'step' },
        field(`Step ${i + 1}`, select(stepTypes, step.type, v => { steps[i] = fresh(v); save(); render() })),
        actionFields(step),
        el('div', { className: 'row' },
          i > 0 && button('Move up', () => { [steps[i - 1], steps[i]] = [steps[i], steps[i - 1]]; save(); render() }),
          button('Remove', () => { steps.splice(i, 1); save(); render() }, 'danger')))),
      button('Add step', () => { steps.push(fresh('hotkey')); save(); render() })
    ]
  }
  return []
}

function processField(action, key, label) {
  const id = `list-${crypto.randomUUID()}`
  const list = el('datalist', { id })
  const control = input(action, key)
  control.setAttribute('list', id)
  window.deck.runningApps().then(names => list.append(...names.map(name => el('option', { value: name }))))
  return el('div', {}, field(label, control), list)
}

async function clipboardView() {
  const items = await window.deck.clipboardList()
  const on = state.settings.clipboard.enabled
  return el('section', { className: 'page' },
    el('div', { className: 'row' },
      button(on ? 'Turn history off' : 'Turn history on', async () => {
        state.settings.clipboard.enabled = !on
        await flush()
        render()
      }, on ? '' : 'primary'),
      on && button('Clear', async () => { await window.deck.clipboardClear(); render() }, 'danger')),
    el('p', { className: 'muted', textContent: 'Up to 25 texts, kept only until PocketDeck closes. While on, paired devices with a clipboard button can read them, including copied passwords, over an unencrypted connection.' }),
    el('div', { className: 'card' },
      items.length
        ? items.map(item => el('div', { className: 'item' },
          el('span', { textContent: item.text }),
          button('Copy', () => window.deck.clipboardCopy(item.id))))
        : el('p', { className: 'muted', textContent: on ? 'Copy some text and it appears here.' : 'History is off.' })))
}

const risky = action => action.type === 'power' || (action.type === 'app' && ['close', 'kill'].includes(action.command)) || (action.type === 'multi' && action.steps.some(risky))

function mouseFields(action) {
  const clicking = !['move', 'scrollup', 'scrolldown'].includes(action.command)
  const positioned = action.command === 'move' || (clicking && action.at)
  return [
    field('Mouse action', select([['left', 'Left click'], ['double', 'Double click'], ['right', 'Right click'], ['middle', 'Middle click'], ['move', 'Move pointer'], ['scrollup', 'Scroll up'], ['scrolldown', 'Scroll down']], action.command, v => { action.command = v; save(); render() })),
    clicking && el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: action.at, onchange: e => { action.at = e.target.checked; save(); render() } }), 'At a fixed position'),
    ...(positioned ? [
      field('X', input(action, 'x', { type: 'number' })),
      field('Y', input(action, 'y', { type: 'number' })),
      button('Pick position in 3 seconds', async e => {
        e.target.disabled = true
        const point = await window.deck.cursor()
        Object.assign(action, { x: point.x, y: point.y })
        save()
        render()
      })
    ] : []),
    action.command.startsWith('scroll') && field('Notches', input(action, 'amount', { type: 'number' }))
  ]
}

function appPicker(action) {
  const options = names => [...new Set(['master', action.app || 'master', ...names])].map(n => [n, n === 'master' ? 'Whole PC' : n])
  const list = select(options([]), action.app || 'master', v => { action.app = v; save() })
  window.deck.audioApps().then(({ apps }) => {
    list.replaceChildren(...options(apps.map(a => a.name)).map(([v, label]) => el('option', { value: v, textContent: label })))
    list.value = action.app || 'master'
  })
  return field('App (it must have played sound)', list)
}

function monitorCard() {
  const { monitor } = state.settings
  const results = el('div', { className: 'muted' })
  return el('div', { className: 'card' },
    el('strong', { textContent: 'System monitor' }),
    el('p', { className: 'muted', textContent: 'GPU usage and temperature come from the tool included with your NVIDIA driver.' }),
    field('Ping target', input(monitor, 'pingHost')),
    button('Test system features', async e => {
      e.target.disabled = true
      await flush()
      const lines = await window.deck.testSystem()
      results.replaceChildren(...lines.map(line => el('p', { textContent: line })))
      e.target.disabled = false
    }, 'primary'),
    results)
}

function monitorPage() {
  const keys = [['CPU', 'cpu'], ['GPU', 'gpu'], ['GPU temp', 'gputemp'], ['RAM', 'ram'], ['Download', 'down'], ['Upload', 'up'], ['Ping', 'ping'], ['Disk C', 'disk']]
  const buttons = Object.fromEntries(keys.map(([label, stat], i) =>
    [`${Math.floor(i / 5)}:${i % 5}`, { label, icon: '', color: '#1c1c22', action: { type: 'stat', stat, drive: 'C' } }]))
  buttons['1:3'] = { label: 'Mixer', icon: '🎚️', color: '#1c1c22', action: { type: 'mixer' } }
  state.pages.push({ id: crypto.randomUUID(), name: 'Monitor', rows: 3, cols: 5, buttons })
  pageIndex = state.pages.length - 1
  slot = null
  save()
  render()
}

function channelPicker(action) {
  const box = el('div', { className: 'step' }, el('span', { className: 'muted', textContent: action.channelName ? `Chosen: ${action.channelName}` : 'No channel chosen' }))
  window.deck.discordGuilds().then(guilds => {
    if (!guilds.length) return box.append(el('span', { className: 'muted', textContent: 'Connect Discord in Settings to list channels.' }))
    const channelBox = el('div')
    const loadChannels = async guildId => {
      action.guildId = guildId
      const channels = await window.deck.discordChannels(guildId)
      if (action.guildId !== guildId) return
      channelBox.replaceChildren(field('Voice channel', select(
        [['', 'Choose…'], ...channels.map(c => [c.id, c.name])],
        channels.some(c => c.id === action.channelId) ? action.channelId : '',
        v => {
          action.channelId = v
          action.channelName = channels.find(c => c.id === v)?.name || ''
          box.firstChild.textContent = v ? `Chosen: ${action.channelName}` : 'No channel chosen'
          save()
        })))
    }
    box.append(field('Server', select([['', 'Choose…'], ...guilds.map(g => [g.id, g.name])], action.guildId || '', loadChannels)), channelBox)
    if (action.guildId) loadChannels(action.guildId)
  })
  return box
}

async function discordCard() {
  const { discord } = state.settings
  const status = await window.deck.discordStatus()
  const allowed = value => value ? 'allowed' : 'not allowed'
  return el('div', { className: 'card' },
    el('strong', { textContent: 'Discord' }),
    el('p', { className: 'muted', textContent: 'Create an application in the Developer Portal. Under OAuth2 add the redirect http://localhost, then copy the Client ID and Client Secret here. Keep the secret private.' }),
    button('Open Developer Portal', () => window.deck.developerPortal()),
    field('Client ID', input(discord, 'clientId')),
    field('Client Secret', input(discord, 'clientSecret', { type: 'password' })),
    el('p', { textContent: status.message }),
    status.connected && el('p', { className: 'muted', textContent: `Mute and deafen: allowed. Screen share: ${allowed(status.features.screenshare)}. Camera: ${allowed(status.features.video)}.` }),
    el('div', { className: 'row' },
      button('Connect and test', async e => {
        e.target.disabled = true
        e.target.textContent = 'Accept the request in Discord…'
        await window.deck.save(state)
        const failure = await window.deck.discordConnect()
        if (failure) toast(failure)
        render()
      }, 'primary'),
      button('Disconnect', async () => { await window.deck.discordDisconnect(); render() }, 'danger')))
}

const plainTypes = ['none', 'stat', 'clock', 'mixer', 'processes', 'clipboard', 'search', 'folder', 'slider', 'timer', 'weather', 'status', 'tts', 'chat', 'obsview']
const extraTypes = stepTypes.filter(([t]) => !['delay', 'onlyif'].includes(t))

function extraAction(label, owner, key) {
  const has = Boolean(owner[key])
  return [
    el('label', { className: 'check' },
      el('input', { type: 'checkbox', checked: has, onchange: e => { if (e.target.checked) owner[key] = fresh('hotkey'); else delete owner[key]; save(); render() } }),
      label),
    has && field('Action', select(extraTypes, owner[key].type, v => { owner[key] = fresh(v); save(); render() })),
    has && actionFields(owner[key])
  ]
}

function gestureFields(current, repaint) {
  if (plainTypes.includes(current.action.type)) return []
  return [
    el('strong', { textContent: 'Toggle and gestures' }),
    el('label', { className: 'check' },
      el('input', { type: 'checkbox', checked: Boolean(current.toggle), onchange: e => { current.toggle = e.target.checked; save(); render() } }),
      'Toggle key (remembers on or off)'),
    current.toggle && [
      field('Icon when on', input(current, 'onIcon', { placeholder: 'Same as above' })),
      field('Color when on', input(current, 'onColor', { type: 'color', after: repaint })),
      extraAction('Run a different action when turning off', current, 'offAction')
    ],
    extraAction('Hold the key for half a second to run another action', current, 'holdAction'),
    extraAction('Double tap to run another action', current, 'doubleAction')
  ]
}

function preview(action) {
  if (action.type === 'timer') {
    if (action.mode === 'stopwatch') return { s: '00:00', cs: '00:00.00' }[action.precision] || '00:00.000'
    const minutes = Number(action.mode === 'pomodoro' ? action.work : action.minutes) || 5
    const total = Math.round(minutes * 60)
    const pad = n => String(n).padStart(2, '0')
    return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`
  }
  if (action.type === 'weather') return '🌤️ 20°'
  if (action.type === 'status') return action.check === 'file' ? 'Text' : '✅ Up'
  return '--'
}

function keyContent(b) {
  if (!b) return [el('span', { textContent: '+' })]
  const image = b.picture && imageById(b.picture.id)
  const stat = ['stat', 'weather', 'status', 'timer'].includes(b.action.type)
  const clock = b.action.type === 'clock'
  return [
    image && pictureNode(image.url, b.picture),
    clock && clockNode(b.action),
    !clock && (stat || !image) && el('b', { textContent: stat ? preview(b.action) : b.icon }),
    b.showLabel !== false && b.label && el('span', { textContent: b.label })
  ].filter(Boolean)
}

function paintKey(node, page, id) {
  const b = page.buttons[id]
  node.className = `key${b ? '' : ' empty'}${b?.picture ? ' pictured' : ''}${b?.action.type === 'clock' ? ' clocked' : ''}${id === slot ? ' selected' : ''}`
  if (b) paintTint(node, b.color, page.keyOpacity)
  else Object.assign(node.style, { backgroundColor: '', color: '' })
  node.replaceChildren(...keyContent(b))
  if (b && id === slot) node.append(resizeHandle(node, page, id))
}

function resizeHandle(node, page, id) {
  const handle = el('i', { className: 'handle', title: 'Drag to resize', onclick: e => e.stopPropagation() })
  handle.onpointerdown = start => {
    start.preventDefault()
    start.stopPropagation()
    const current = page.buttons[id]
    const grid = node.parentElement
    const cell = parseFloat(grid.style.getPropertyValue('--size')) + 10
    const origin = node.getBoundingClientRect()
    node.draggable = false
    handle.setPointerCapture(start.pointerId)
    handle.onpointermove = e => {
      const w = Math.max(1, Math.round((e.clientX - origin.left + 10) / cell))
      const h = Math.max(1, Math.round((e.clientY - origin.top + 10) / cell))
      if (!fits(page, id, w, h)) return
      current.w = w
      current.h = h
      const [r, c] = id.split(':').map(Number)
      node.style.gridArea = `${r + 1} / ${c + 1} / span ${h} / span ${w}`
      grid.querySelectorAll('.key.empty').forEach(other => {
        const [or, oc] = other.dataset.slot.split(':').map(Number)
        other.hidden = or >= r && or < r + h && oc >= c && oc < c + w
      })
    }
    handle.onpointerup = handle.onpointercancel = () => { save(); render() }
  }
  return handle
}

function moveButton(page, from, to) {
  const moved = page.buttons[from]
  if (!moved || from === to) return false
  const other = page.buttons[to]
  const single = b => (b.w || 1) === 1 && (b.h || 1) === 1
  if (other && single(other) && single(moved)) {
    page.buttons[from] = other
  } else {
    if (other || !fits(page, to, moved.w || 1, moved.h || 1, from)) {
      toast('Not enough free space there')
      return false
    }
    delete page.buttons[from]
  }
  page.buttons[to] = moved
  return true
}

function movePage(from, to) {
  if (from === to || !state.pages[from] || !state.pages[to]) return
  const shown = state.pages[pageIndex]
  state.pages.splice(to, 0, ...state.pages.splice(from, 1))
  pageIndex = state.pages.indexOf(shown)
  save()
  render()
}

function sendToPage(from, id, target) {
  const moved = from.buttons[id]
  if (!moved || from === target) return
  const slots = Array.from({ length: target.rows * target.cols }, (_, i) => `${Math.floor(i / target.cols)}:${i % target.cols}`)
  const free = slots.find(s => !target.buttons[s] && fits(target, s, moved.w || 1, moved.h || 1))
  if (!free) {
    toast(`Not enough free space on "${target.name || 'Page'}"`)
    return render()
  }
  target.buttons[free] = moved
  delete from.buttons[id]
  slot = null
  save()
  render()
}

const tabName = p => `${p.hidden ? '📁 ' : ''}${p.name || 'Page'}`

function pageTab(p, i) {
  const tab = button(tabName(p), () => { pageIndex = i; slot = null; render() }, i === pageIndex ? 'active' : '')
  return Object.assign(tab, {
    draggable: true,
    ondragstart: e => e.dataTransfer.setData('application/x-page', String(i)),
    ondragover: e => { e.preventDefault(); tab.classList.add('over') },
    ondragleave: () => tab.classList.remove('over'),
    ondrop: e => {
      e.preventDefault()
      tab.classList.remove('over')
      const dragged = e.dataTransfer.getData('application/x-page')
      if (dragged) return movePage(Number(dragged), i)
      sendToPage(state.pages[pageIndex], e.dataTransfer.getData('text/plain'), p)
    }
  })
}

const newButton = () => ({ label: 'New', icon: '⭐', color: '#1c1c22', action: { type: 'none' } })

async function dropOnKey(e, page, id) {
  e.preventDefault()
  if (hasFiles(e)) {
    const [added] = await importDropped(e.dataTransfer.files)
    if (!added) return
    page.buttons[id] ??= { ...newButton(), label: added.name.slice(0, 20), showLabel: false }
    page.buttons[id].picture = freshView(added.id)
  } else if (!moveButton(page, e.dataTransfer.getData('text/plain'), id)) {
    return
  }
  slot = id
  save()
  render()
}

function buildBoard(page) {
  const grid = el('div', { className: 'grid' })
  const board = el('div', { className: 'board' })
  const background = page.background && imageById(page.background.id)
  if (background) {
    const shade = el('i')
    shade.style.opacity = (page.dim ?? 30) / 100
    board.append(el('div', { className: 'backdrop' }, pictureNode(background.url, page.background), shade))
  }
  const { tiles, empty } = arrange(page)
  for (const tile of [...tiles, ...empty]) {
    const id = tile.slot
    const node = el('button', {
      draggable: Boolean(page.buttons[id]),
      onclick: () => { slot = id; render() },
      ondragstart: e => e.dataTransfer.setData('text/plain', id),
      ondragover: e => e.preventDefault(),
      ondrop: e => dropOnKey(e, page, id)
    })
    node.dataset.slot = id
    node.style.gridArea = `${tile.r + 1} / ${tile.c + 1} / span ${tile.h} / span ${tile.w}`
    grid.append(node)
    paintKey(node, page, id)
  }
  board.append(grid)
  new ResizeObserver(() => {
    const size = Math.floor(Math.min((board.clientWidth - 24 - 10 * (page.cols - 1)) / page.cols, (board.clientHeight - 24 - 10 * (page.rows - 1)) / page.rows))
    if (size <= 0) return
    grid.style.setProperty('--size', `${size}px`)
    grid.style.gridTemplate = `repeat(${page.rows}, ${size}px) / repeat(${page.cols}, ${size}px)`
  }).observe(board)
  return board
}

function buttonsView() {
  const page = state.pages[pageIndex]
  const board = buildBoard(page)

  const size = (label, key, max) => [el('label', { textContent: label }), el('input', {
    type: 'number', min: 1, max, value: page[key],
    onchange: e => { page[key] = Math.min(Math.max(Math.round(e.target.value) || 1, 1), max); slot = null; save(); render() }
  })]

  const stage = el('section', { className: 'stage' },
    el('div', { className: 'tabs' },
      state.pages.map(pageTab),
      button('+ Page', () => {
        state.pages.push({ id: crypto.randomUUID(), name: `Page ${state.pages.length + 1}`, rows: page.rows, cols: page.cols, buttons: {} })
        pageIndex = state.pages.length - 1
        slot = null
        save()
        render()
      }),
      button('+ Monitor page', monitorPage)),
    el('div', { className: 'bar' },
      input(page, 'name', { after: () => { stage.querySelector('.tabs .active').textContent = tabName(page) } }),
      el('label', { className: 'check' },
        el('input', {
          type: 'checkbox', checked: Boolean(page.hidden),
          onchange: e => {
            if (e.target.checked && state.pages.filter(p => !p.hidden).length <= 1) {
              e.target.checked = false
              return toast('Keep at least one normal page')
            }
            page.hidden = e.target.checked
            save()
            render()
          }
        }),
        'Folder page'),
      size('Rows', 'rows', 6),
      size('Columns', 'cols', 8),
      state.pages.length > 1 && [
        Object.assign(button('◀ Move page', () => movePage(pageIndex, pageIndex - 1)), { disabled: pageIndex === 0 }),
        Object.assign(button('Move page ▶', () => movePage(pageIndex, pageIndex + 1)), { disabled: pageIndex === state.pages.length - 1 })
      ],
      state.pages.length > 1 && button('Delete page', () => {
        if (!confirm(`Delete "${page.name}"?`)) return
        state.pages.splice(pageIndex, 1)
        pageIndex = 0
        slot = null
        save()
        render()
      }, 'danger')),
    board)

  return [stage, inspector(page, board)]
}

function pageInspector(page, board) {
  page.dim ??= 30
  page.keyOpacity ??= 100
  const backdrop = () => {
    const img = board.querySelector('.backdrop img')
    if (!img) return
    applyView(img, page.background)
    board.querySelector('.backdrop i').style.opacity = page.dim / 100
  }
  const keys = () => board.querySelectorAll('.key:not(.empty)').forEach(node => {
    paintTint(node, page.buttons[node.dataset.slot].color, page.keyOpacity)
  })
  return el('aside', {},
    el('p', { className: 'muted', textContent: 'Select a key to edit it. Drag keys to move them, or onto a page tab to send them there. Drag tabs to reorder pages.' }),
    picturePicker(page, 'background', 16 / 10, backdrop),
    page.background && slider('Darken background', page, 'dim', 0, 90, 1, backdrop),
    slider('Key color opacity', page, 'keyOpacity', 0, 100, 1, keys),
    gameCard(page))
}

function inspector(page, board) {
  if (!slot) return pageInspector(page, board)
  const current = page.buttons[slot]
  const done = button('Page settings', () => { slot = null; render() })
  if (!current) {
    return el('aside', {}, done, button('Create button', () => {
      page.buttons[slot] = newButton()
      save()
      render()
    }, 'primary'))
  }
  const repaint = () => paintKey(board.querySelector(`[data-slot="${slot}"]`), page, slot)
  const span = (label, key) => field(label, el('input', {
    type: 'number', min: 1, max: key === 'w' ? page.cols : page.rows, value: current[key] || 1,
    onchange: e => {
      const next = { w: current.w || 1, h: current.h || 1, [key]: Math.max(1, Math.round(e.target.value) || 1) }
      if (fits(page, slot, next.w, next.h)) Object.assign(current, next)
      else toast('Not enough free space there')
      save()
      render()
    }
  }))
  return el('aside', {},
    done,
    field('Label', input(current, 'label', { after: repaint })),
    el('label', { className: 'check' },
      el('input', { type: 'checkbox', checked: current.showLabel !== false, onchange: e => { current.showLabel = e.target.checked; save(); repaint() } }),
      'Show label'),
    el('label', { className: 'check' },
      el('input', { type: 'checkbox', checked: Boolean(current.confirm), onchange: e => { current.confirm = e.target.checked; save() } }),
      'Ask before running'),
    el('div', { className: 'pair' }, span('Width in keys', 'w'), span('Height in keys', 'h')),
    picturePicker(current, 'picture', (current.w || 1) / (current.h || 1), repaint),
    !current.picture && current.action.type !== 'clock' && field('Icon (emoji, Win + . opens the picker)', input(current, 'icon', { after: repaint })),
    field('Color', input(current, 'color', { type: 'color', after: repaint })),
    state.pages.length > 1 && field('Move to page', select(
      state.pages.map(p => [p.id, p.name || 'Page']), page.id, v => sendToPage(page, slot, state.pages.find(p => p.id === v)))),
    field('Action', select(types, current.action.type, v => {
      current.action = fresh(v)
      if (v === 'clock') current.showLabel = false
      const starter = { timer: '⏱️', weather: '🌤️', status: '📡' }[v]
      if (starter && current.icon === '⭐') current.icon = starter
      save()
      render()
    })),
    actionFields(current.action),
    gestureFields(current, repaint),
    el('div', { className: 'row' },
      current.action.type !== 'clock' && button('Test', async () => {
        if (risky(current.action) && !confirm('Run this on your PC now?')) return
        const failure = await window.deck.run(current.action)
        if (failure) toast(failure)
      }, 'primary'),
      button('Delete', () => { delete page.buttons[slot]; save(); render() }, 'danger')))
}

const packed = new Set()

function accelerator(e) {
  const key = /^Key([A-Z])$/.exec(e.code)?.[1] || /^Digit(\d)$/.exec(e.code)?.[1] || (/^Numpad(\d)$/.test(e.code) && `num${e.code.slice(6)}`) || (/^F\d{1,2}$/.test(e.code) && e.code)
  if (!key) return ''
  const mods = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean)
  if (!mods.length && !/^(F\d|num)/.test(key)) return ''
  return [...mods, key].join('+')
}

function hotkeyField(sound) {
  const apply = async hotkey => {
    const result = await window.deck.setSoundHotkey(sound.id, hotkey)
    state.sounds = result.sounds
    if (result.error) toast(result.error)
    render()
  }
  const box = el('input', { readOnly: true, className: 'grow', placeholder: 'PC shortcut: click, then press keys', value: sound.hotkey || '' })
  box.onkeydown = e => {
    if (e.key === 'Tab') return
    e.preventDefault()
    if (['Escape', 'Backspace', 'Delete'].includes(e.key)) return apply('')
    const hotkey = accelerator(e)
    if (hotkey) apply(hotkey)
  }
  return el('div', { className: 'item' }, box, sound.hotkey && button('Clear', () => apply('')))
}

function soundRow(sound) {
  const level = el('b', { className: 'level', textContent: `${sound.volume ?? 100}%` })
  let saving = Promise.resolve()
  const range = el('input', {
    type: 'range', min: 0, max: 300, step: 5, value: sound.volume ?? 100,
    oninput: e => {
      sound.volume = Number(e.target.value)
      level.textContent = `${sound.volume}%`
      saving = window.deck.setSoundVolume(sound.id, sound.volume)
    }
  })
  const pick = el('input', {
    type: 'checkbox', title: 'Include in a sound pack', checked: packed.has(sound.id),
    onchange: e => { e.target.checked ? packed.add(sound.id) : packed.delete(sound.id) }
  })
  return el('div', { className: 'sound' },
    el('div', { className: 'item' },
      pick,
      el('span', { textContent: sound.name }),
      button('Play', async () => {
        await saving
        const failure = await window.deck.run({ type: 'sound', soundId: sound.id })
        if (failure) toast(failure)
      }),
      button('Remove', async () => { packed.delete(sound.id); state.sounds = await window.deck.removeSound(sound.id); render() }, 'danger')),
    el('div', { className: 'item' }, range, level),
    hotkeyField(sound))
}

function soundsView() {
  const link = el('input', { className: 'grow', placeholder: 'https://example.com/sound.mp3' })
  const add = async e => {
    if (!link.value.trim()) return
    e.target.disabled = true
    const result = await window.deck.addSoundLink(link.value)
    e.target.disabled = false
    state.sounds = result.sounds
    if (result.error) return toast(result.error)
    render()
  }
  return el('section', { className: 'page' },
    el('div', { className: 'row' },
      button('Add sounds', async () => { state.sounds = await window.deck.addSounds(); render() }, 'primary'),
      button('Stop all', stopSounds)),
    el('div', { className: 'card' },
      el('strong', { textContent: 'Add from a link' }),
      el('div', { className: 'item' }, link, button('Add', add)),
      el('p', { className: 'muted', textContent: 'The link must point straight to an audio file, up to 20 MB. Only use sounds you are allowed to use.' })),
    el('div', { className: 'card' },
      el('strong', { textContent: 'Sound packs' }),
      el('div', { className: 'row' },
        button('Import a pack', async () => {
          const result = await window.deck.importPack()
          state.sounds = result.sounds
          if (result.message) toast(result.message)
          render()
        }),
        button('Export a pack', async () => {
          const ids = state.sounds.filter(s => !packed.size || packed.has(s.id)).map(s => s.id)
          if (!ids.length) return toast('Add some sounds first')
          const message = await window.deck.exportPack(ids)
          if (message) toast(message)
        })),
      el('p', { className: 'muted', textContent: 'Tick sounds below to export only those. With nothing ticked, all sounds are exported.' })),
    el('div', { className: 'card' },
      state.sounds.length
        ? state.sounds.map(soundRow)
        : el('p', { className: 'muted', textContent: 'No sounds yet. MP3, WAV, OGG, M4A and FLAC work.' })),
    state.sounds.length > 0 && el('p', { className: 'muted', textContent: 'Shortcuts work while you are in other apps. Use Ctrl, Alt, Shift or the Windows key, or an F key or number pad key. On German keyboards Ctrl + Alt is the same as AltGr.' }))
}

async function connectView() {
  const status = await window.deck.status(address)
  address = status.address || ''
  return el('section', { className: 'page' },
    status.error && el('div', { className: 'card danger', textContent: status.error }),
    el('div', { className: 'card' },
      status.qr
        ? [el('img', { className: 'qr', src: status.qr, alt: 'QR code' }), el('p', { textContent: status.url })]
        : el('p', { textContent: 'No network connection found.' }),
      status.addresses.length > 1 && field('Network address', select(status.addresses.map(a => [a, a]), address, v => { address = v; render() })),
      el('p', { className: 'muted', textContent: 'Scan with your iPhone or iPad on the same Wi-Fi. In Safari tap Share, then Add to Home Screen. Open PocketDeck from the new icon and enter this PIN:' }),
      el('div', { className: 'pin', textContent: status.pin })),
    devicesCard(status.devices),
    await lockCard())
}
async function microphoneCard() {
  const { settings } = state
  const { outputs, inputs, cable } = await listDevices()
  const canInstall = !cable && await window.deck.canInstallCable()
  const apply = () => { save(); updateMixer(settings, toast) }
  const named = (devices, fallback) => devices.map((d, i) => [d.deviceId, d.label || `${fallback} ${i + 1}`])
  return el('div', { className: 'card' },
    el('strong', { textContent: 'PocketDeck microphone' }),
    el('p', { className: 'muted', textContent: cable
      ? 'Ready. Choose "CABLE Output" as your microphone in Discord or your game.'
      : 'Not set up yet. Sounds only play on your speakers. If you just installed it, restart your PC.' }),
    canInstall && button('Set up microphone', async e => {
      e.target.disabled = true
      const failure = await window.deck.installCable()
      e.target.disabled = false
      toast(failure || 'Done. Restart your PC to finish.')
    }, 'primary'),
    !cable && !canInstall && el('p', { className: 'muted', textContent: 'The VB-CABLE setup files are not included in this copy.' }),
    field('Your real microphone (mixed with the sounds)', select(
      [['', 'Off'], ...named(inputs, 'Microphone')], settings.micDevice || '', v => { settings.micDevice = v; apply() })),
    field('Send sounds to', select(
      [['', 'PocketDeck microphone (automatic)'], ['off', 'Speakers only'], ...named(outputs, 'Output')],
      settings.soundDevice, v => { settings.soundDevice = v; apply() })),
    field('Sound volume', Object.assign(input(settings, 'volume', { type: 'range' }), { min: 0, max: 100, value: settings.volume })),
    el('p', { className: 'muted', textContent: 'The virtual audio device is VB-CABLE by VB-Audio, which is donationware.' }),
    button('Visit vb-cable.com to donate', () => window.deck.cableSite()))
}

async function settingsView() {
  const { settings } = state
  return el('section', { className: 'page' },
    el('div', { className: 'card' },
      el('strong', { textContent: 'Windows' }),
      checkbox('Start with Windows', 'startWithWindows'),
      checkbox('Minimize and close to tray', 'minimizeToTray')),
    backupCard(),
    await updatesCard(),
    await microphoneCard(),
    await discordCard(),
    monitorCard(),
    el('div', { className: 'card' },
      el('strong', { textContent: 'Quick search' }),
      field('Web search address', input(state.settings.search, 'engine'))),
    el('div', { className: 'card' },
      el('strong', { textContent: 'OBS' }),
      el('p', { className: 'muted', textContent: 'In OBS open Tools, then WebSocket Server Settings, and enable the server.' }),
      field('Host', input(settings.obs, 'host')),
      field('Port', input(settings.obs, 'port', { type: 'number' })),
      field('Password', input(settings.obs, 'password', { type: 'password' }))))
}

let renderId = 0

async function render() {
  const current = ++renderId
  const views = { buttons: buttonsView, automations: automationsView, clipboard: clipboardView, pictures: libraryView, sounds: soundsView, voice: voiceView, stream: streamView, clips: clipsView, connect: connectView, settings: settingsView }
  const content = await views[view]()
  if (current === renderId) root.replaceChildren(...[content].flat())
}

async function updateOnline() {
  const { devices } = await window.deck.status(address)
  const count = devices.filter(d => d.online).length
  const online = document.getElementById('online')
  online.textContent = count ? `${count} connected` : 'No device connected'
  online.classList.toggle('on', count > 0)
}

document.querySelectorAll('nav button').forEach(tab => {
  tab.onclick = () => {
    view = tab.dataset.view
    document.getElementById('title').textContent = tab.textContent.trim()
    root.classList.add('entering')
    clearTimeout(root.settle)
    root.settle = setTimeout(() => root.classList.remove('entering'), 800)
    document.querySelectorAll('nav button').forEach(t => t.classList.toggle('active', t === tab))
    render()
  }
})

window.deck.onClipboard(() => view === 'clipboard' && render())
window.deck.onClip(clipChanged)
setTimeout(() => root.classList.remove('entering'), 1200)
window.deck.onAwake?.(awake => document.body.classList.toggle('asleep', !awake))
document.addEventListener('pointermove', e => {
  const card = e.target.closest?.('.card')
  if (!card) return
  const box = card.getBoundingClientRect()
  card.style.setProperty('--mx', `${e.clientX - box.left}px`)
  card.style.setProperty('--my', `${e.clientY - box.top}px`)
})
window.deck.onPlay(sound => playSound(sound, state.settings, toast))
window.deck.onStop(stopSounds)
window.deck.onStream(() => view === 'stream' && refreshStream())
window.deck.onVoice(id => {
  setVoice(findVoice(state.settings, id))
  if (view === 'voice') render()
})
window.deck.onDiscord(() => {
  if (view === 'settings' && !root.contains(document.activeElement)) render()
})
window.deck.onChanged(() => {
  updateOnline()
  paintLocker()
  if (view === 'connect' && document.activeElement?.tagName !== 'INPUT') render()
})

window.deck.state().then(initial => {
  state = initial
  render()
  startSetup()
  updateOnline()
  updateMixer(state.settings, toast)
})

navigator.mediaDevices.ondevicechange = () => {
  if (!state) return
  updateMixer(state.settings, toast)
  if (view === 'settings') render()
}
