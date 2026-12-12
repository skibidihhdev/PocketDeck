const path = require('path')
const { spawn, execFile } = require('child_process')

const codes = {
  ctrl: 17, shift: 16, alt: 18, win: 91, enter: 13, tab: 9, esc: 27, space: 32, backspace: 8,
  delete: 46, insert: 45, home: 36, end: 35, pageup: 33, pagedown: 34,
  left: 37, up: 38, right: 39, down: 40, printscreen: 44, capslock: 20,
  ';': 186, '=': 187, ',': 188, '-': 189, '.': 190, '/': 191, '`': 192, '[': 219, '\\': 220, ']': 221, "'": 222,
  playpause: 179, next: 176, previous: 177, stop: 178, mute: 173, volumedown: 174, volumeup: 175
}
for (let i = 0; i < 26; i++) codes[String.fromCharCode(97 + i)] = 65 + i
for (let i = 0; i < 10; i++) codes[String(i)] = 48 + i
for (let i = 1; i <= 24; i++) codes[`f${i}`] = 111 + i

function parseCombo(combo) {
  const names = String(combo).toLowerCase().split('+').map(n => n.trim()).filter(Boolean)
  if (!names.length) throw new Error('No keys set')
  return names.map(name => {
    if (!(name in codes)) throw new Error(`Unknown key: ${name}`)
    return codes[name]
  })
}

const clicks = { left: '2 4 1', double: '2 4 2', right: '8 16 1', middle: '32 64 1' }
const whole = (value, min, max) => Math.round(Math.min(Math.max(Number(value) || 0, min), max))

function mouseLines({ command, x, y, at, amount }) {
  const move = `move ${whole(x, -32000, 32000)} ${whole(y, -32000, 32000)}`
  if (command === 'move') return [move]
  if (command === 'scrollup' || command === 'scrolldown') {
    const distance = 120 * whole(amount || 3, 1, 50)
    return [`scroll ${command === 'scrollup' ? distance : -distance}`]
  }
  if (!Object.hasOwn(clicks, command)) throw new Error('Unknown mouse command')
  return [...(at ? [move] : []), `click ${clicks[command]}`]
}

const scriptPath = () => path.join(__dirname, 'keyboard.ps1').replace('app.asar', 'app.asar.unpacked')

function checkKeyboard() {
  if (process.platform !== 'win32') return require('./unixkeys').checkUnixKeyboard()
  if (process.platform !== 'win32') return Promise.reject(new Error('This feature needs Windows'))
  return new Promise((resolve, reject) => {
    const child = execFile('powershell.exe', ['-NoProfile', '-NoLogo', '-ExecutionPolicy', 'Bypass', '-File', scriptPath()], { windowsHide: true, timeout: 20000 },
      (error, _, problems) => error || problems.trim() ? reject(new Error(problems.trim().split('\n')[0] || 'The helper failed')) : resolve('ready'))
    child.stdin.end()
  })
}

function createKeyboard() {
  if (process.platform !== 'win32') return require('./unixkeys').createUnixKeyboard({ names: new Set(Object.keys(codes)) })
  let child = null

  const send = line => {
    if (process.platform !== 'win32') throw new Error('Keyboard actions need Windows')
    if (!child) {
      child = spawn('powershell.exe', ['-NoProfile', '-NoLogo', '-ExecutionPolicy', 'Bypass', '-File', scriptPath()], {
        stdio: ['pipe', 'ignore', 'ignore'],
        windowsHide: true
      })
      const reset = () => { child = null }
      child.on('exit', reset)
      child.on('error', reset)
      child.stdin.on('error', reset)
    }
    child.stdin.write(`${line}\n`)
  }

  return {
    start: () => { if (process.platform === 'win32') send('ready') },
    combo: combo => send(`combo ${parseCombo(combo).join(',')}`),
    hold: (combo, ms) => send(`hold ${whole(ms, 30, 10000)} ${parseCombo(combo).join(',')}`),
    mouse: action => mouseLines(action).forEach(send),
    text: text => send(`text ${Buffer.from(String(text), 'utf8').toString('base64')}`),
    close: () => child?.kill()
  }
}

module.exports = { codes, createKeyboard, parseCombo, mouseLines, checkKeyboard }
