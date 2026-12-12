const { exec } = require('./unix')

const linuxNames = {
  ctrl: 'ctrl', shift: 'shift', alt: 'alt', win: 'super', enter: 'Return', tab: 'Tab', esc: 'Escape', space: 'space', backspace: 'BackSpace',
  delete: 'Delete', insert: 'Insert', home: 'Home', end: 'End', pageup: 'Prior', pagedown: 'Next',
  left: 'Left', up: 'Up', right: 'Right', down: 'Down', printscreen: 'Print', capslock: 'Caps_Lock',
  ';': 'semicolon', '=': 'equal', ',': 'comma', '-': 'minus', '.': 'period', '/': 'slash', '`': 'grave',
  '[': 'bracketleft', '\\': 'backslash', ']': 'bracketright', "'": 'apostrophe',
  playpause: 'XF86AudioPlay', next: 'XF86AudioNext', previous: 'XF86AudioPrev', stop: 'XF86AudioStop',
  mute: 'XF86AudioMute', volumedown: 'XF86AudioLowerVolume', volumeup: 'XF86AudioRaiseVolume'
}

const macCodes = {
  a: 0, s: 1, d: 2, f: 3, h: 4, g: 5, z: 6, x: 7, c: 8, v: 9, b: 11, q: 12, w: 13, e: 14, r: 15, y: 16, t: 17,
  1: 18, 2: 19, 3: 20, 4: 21, 6: 22, 5: 23, '=': 24, 9: 25, 7: 26, '-': 27, 8: 28, 0: 29, ']': 30, o: 31, u: 32, '[': 33,
  i: 34, p: 35, enter: 36, l: 37, j: 38, "'": 39, k: 40, ';': 41, '\\': 42, ',': 43, '/': 44, n: 45, m: 46, '.': 47,
  tab: 48, space: 49, '`': 50, backspace: 51, esc: 53, left: 123, right: 124, down: 125, up: 126,
  home: 115, end: 119, pageup: 116, pagedown: 121, delete: 117,
  f1: 122, f2: 120, f3: 99, f4: 118, f5: 96, f6: 97, f7: 98, f8: 100, f9: 101, f10: 109, f11: 103, f12: 111
}
const macModifiers = { ctrl: 'control down', shift: 'shift down', alt: 'option down', win: 'command down' }
const modifiers = Object.keys(macModifiers)

const buttons = { left: 1, middle: 2, right: 3 }
const whole = (value, min, max) => Math.round(Math.min(Math.max(Number(value) || 0, min), max))
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

const linuxKey = name => /^f\d{1,2}$/.test(name) ? name.toUpperCase() : linuxNames[name] || name
const quote = text => `"${String(text).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

function createUnixKeyboard({ names, platform = process.platform, run = exec, env = process.env }) {
  const mac = platform === 'darwin'

  const parse = combo => {
    const keys = String(combo).toLowerCase().split('+').map(n => n.trim()).filter(Boolean)
    if (!keys.length) throw new Error('No keys set')
    for (const key of keys) if (!names.has(key)) throw new Error(`Unknown key: ${key}`)
    return keys
  }

  const failure = error => {
    if (!mac && env.XDG_SESSION_TYPE === 'wayland' && !/not installed/.test(error.message)) {
      return new Error('Keys and mouse only work on Xorg. At the login screen choose "Ubuntu on Xorg" (Linux Mint already uses it).')
    }
    return error
  }
  const guarded = async job => { try { return await job() } catch (error) { throw failure(error) } }

  const macStroke = keys => {
    const mods = keys.filter(k => modifiers.includes(k))
    const main = keys.filter(k => !modifiers.includes(k))
    if (main.length !== 1) throw new Error('Use one key plus optional Ctrl, Shift, Alt or Win (Win is Command)')
    if (!(main[0] in macCodes)) throw new Error(`${main[0]} cannot be sent on a Mac`)
    return `key code ${macCodes[main[0]]}${mods.length ? ` using {${mods.map(m => macModifiers[m]).join(', ')}}` : ''}`
  }
  const osa = body => run('osascript', ['-e', `tell application "System Events" to ${body}`])

  return {
    start() {},
    combo: combo => guarded(() => {
      const keys = parse(combo)
      return mac ? osa(macStroke(keys)) : run('xdotool', ['key', '--clearmodifiers', keys.map(linuxKey).join('+')])
    }),
    async hold(combo, ms) {
      const keys = parse(combo)
      const time = whole(ms, 30, 10000)
      if (mac) throw new Error('Holding a key is not available on a Mac yet')
      const list = keys.map(linuxKey)
      return guarded(async () => {
        await run('xdotool', ['keydown', ...list])
        await pause(time)
        await run('xdotool', ['keyup', ...[...list].reverse()])
      })
    },
    mouse: action => guarded(async () => {
      const { command, x, y, at, amount } = action
      const px = whole(x, -32000, 32000)
      const py = whole(y, -32000, 32000)
      if (mac) {
        const point = `${px},${py}`
        const map = { left: 'c', double: 'dc', right: 'rc', middle: null, move: 'm', scrollup: null, scrolldown: null }
        if (!(command in map) || !map[command]) throw new Error('That mouse command is not available on a Mac yet')
        return run('cliclick', [`${map[command]}:${command === 'move' || at ? point : '.'}`])
      }
      if (command === 'move') return run('xdotool', ['mousemove', String(px), String(py)])
      if (command === 'scrollup' || command === 'scrolldown') {
        return run('xdotool', ['click', '--repeat', String(whole(amount || 3, 1, 50)), command === 'scrollup' ? '4' : '5'])
      }
      const button = command === 'double' ? 1 : buttons[command]
      if (!button) throw new Error('Unknown mouse command')
      if (at) await run('xdotool', ['mousemove', String(px), String(py)])
      return run('xdotool', ['click', '--repeat', command === 'double' ? '2' : '1', String(button)])
    }),
    text: text => guarded(() => mac
      ? osa(`keystroke ${quote(String(text).slice(0, 2000))}`)
      : run('xdotool', ['type', '--delay', '12', '--', String(text)], { timeout: 60000 })),
    close() {}
  }
}

async function checkUnixKeyboard(platform = process.platform, run = exec) {
  if (platform === 'darwin') {
    await run('osascript', ['-e', 'tell application "System Events" to get name of first process'])
    return 'ready'
  }
  await run('xdotool', ['getdisplaygeometry'])
  return 'ready'
}

module.exports = { createUnixKeyboard, checkUnixKeyboard, linuxKey, macStrokeNames: Object.keys(macCodes) }
