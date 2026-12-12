const path = require('path')
const readline = require('readline')
const { spawn, execFile } = require('child_process')

const launch = () => {
  if (process.platform !== 'win32') throw new Error('This feature needs Windows')
  const script = path.join(__dirname, 'system.ps1').replace('app.asar', 'app.asar.unpacked')
  return spawn('powershell.exe', ['-NoProfile', '-NoLogo', '-ExecutionPolicy', 'Bypass', '-File', script], {
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true
  })
}

const run = (file, args) => new Promise((resolve, reject) => {
  if (process.platform !== 'win32') return reject(new Error('This feature needs Windows'))
  execFile(file, args, { windowsHide: true }, error => error ? reject(new Error('Windows refused the command')) : resolve())
})

const protectedApps = ['explorer', 'csrss', 'wininit', 'winlogon', 'services', 'lsass', 'smss', 'dwm', 'system', 'svchost', 'pocketdeck', 'electron']

function appName(value) {
  const name = String(value || '').trim().toLowerCase().replace(/\.exe$/, '')
  if (!name || name.length > 100 || /[*?[\]\\/:"<>|`]/.test(name)) throw new Error('Enter a process name, such as discord')
  return name
}

function closable(value) {
  const name = appName(value)
  if (protectedApps.includes(name)) throw new Error(`${name} is protected`)
  return name
}

function createSystem({ start = launch, execute = run, timeout = 20000 } = {}) {
  let child = null
  let counter = 0
  const pending = new Map()

  const drop = (owner, reason) => {
    if (child !== owner) return
    child = null
    pending.forEach(p => p.reject(new Error(reason)))
    pending.clear()
  }

  function open() {
    const owner = start()
    child = owner
    readline.createInterface({ input: owner.stdout }).on('line', line => {
      let message
      try { message = JSON.parse(line.replace(/^﻿/, '')) } catch { return }
      const request = pending.get(message.id)
      if (!request) return
      pending.delete(message.id)
      message.ok ? request.resolve(message.data) : request.reject(new Error(message.error))
    })
    owner.on('exit', () => drop(owner, 'The Windows helper stopped'))
    owner.on('error', () => drop(owner, 'The Windows helper could not start'))
    owner.stdin.on('error', () => drop(owner, 'The Windows helper stopped'))
  }

  function request(command, args = {}) {
    return new Promise((resolve, reject) => {
      if (!child) open()
      const id = ++counter
      const timer = setTimeout(() => {
        const stuck = child
        drop(stuck, 'The Windows helper did not answer')
        stuck?.kill()
      }, timeout)
      pending.set(id, {
        resolve: data => { clearTimeout(timer); resolve(data) },
        reject: error => { clearTimeout(timer); reject(error) }
      })
      child.stdin.write(`${JSON.stringify({ id, command, args })}\n`)
    })
  }

  const power = {
    shutdown: () => execute('shutdown.exe', ['/s', '/t', '0']),
    restart: () => execute('shutdown.exe', ['/r', '/t', '0']),
    logoff: () => execute('shutdown.exe', ['/l']),
    lock: () => execute('rundll32.exe', ['user32.dll,LockWorkStation']),
    sleep: () => request('sleep')
  }

  return {
    name: appName,
    traffic: () => request('traffic'),
    duck: ({ on, keep = 30, except = [] }) => request('duck', { on, keep, except }),
    voices: async () => [await request('voices')].flat().filter(Boolean),
    speak: options => request('speak', options),
    micState: () => request('micState'),
    micSet: (mode, voice) => request('micSet', { mode, voice }),
    micLevel: () => request('micLevel'),
    micLevelSet: volume => request('micLevelSet', { volume }),
    processes: async () => [await request('processes')].flat().filter(p => p && !protectedApps.includes(p.name)).sort((a, b) => b.memory - a.memory),
    running: async names => [await request('running', { names: names.map(appName) })].flat().filter(Boolean),
    closeApp: async name => request('close', { name: closable(name) }),
    killApp: async name => request('kill', { name: closable(name) }),
    window: async ({ name, ...options }) => request('window', { ...options, name: name ? appName(name) : '' }),
    windowCheck: () => request('windowCheck'),
    front: () => request('front'),
    audioList: async () => [await request('audioList')].flat().filter(Boolean),
    audioSet: ({ name, volume = -1, delta = 0, mute = '' }) => request('audioSet', { name, volume, delta, mute }),
    power(command) {
      if (!Object.hasOwn(power, command)) throw new Error('Unknown power command')
      return power[command]()
    },
    close() {
      const current = child
      drop(current, 'Closing')
      current?.stdin.end()
    }
  }
}

module.exports = { createSystem, appName }
