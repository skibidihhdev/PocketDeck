const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFile } = require('child_process')

const hints = {
  xdotool: 'Install it with: sudo apt install xdotool',
  pactl: 'Install it with: sudo apt install pulseaudio-utils',
  cliclick: 'Install it with: brew install cliclick'
}

function exec(file, args, { input, timeout = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, { timeout, maxBuffer: 8e6, env: { ...process.env, LC_ALL: 'C.UTF-8', LANG: 'C.UTF-8', LANGUAGE: 'C' } }, (error, stdout, stderr) => {
      if (!error) return resolve(String(stdout))
      if (error.code === 'ENOENT') return reject(new Error(`${file} is not installed. ${hints[file] || ''}`.trim()))
      reject(new Error(String(stderr || error.message).trim().split('\n')[0] || `${file} failed`))
    })
    if (input !== undefined) child.stdin.end(input)
  })
}

const unsupported = what => () => Promise.reject(new Error(`${what} is not available on this system yet`))
const script = text => ['-e', text]
const quote = text => `"${String(text).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
const clamp = (value, low, high) => Math.min(Math.max(Math.round(Number(value) || 0), low), high)

function parsePs(output) {
  const apps = new Map()
  for (const line of String(output).split('\n')) {
    const match = /^\s*(\d+)\s+(.+)$/.exec(line)
    if (!match) continue
    const name = path.basename(match[2].trim().replace(/\.app\/Contents\/MacOS\/.*$/, '').replace(/\s+-.*$/, '')).toLowerCase()
    if (!name) continue
    const entry = apps.get(name) || { name, memory: 0, title: '' }
    entry.memory += Number(match[1]) * 1024
    apps.set(name, entry)
  }
  return [...apps.values()]
}

function parseNetDev(text) {
  let received = 0
  let sent = 0
  for (const line of String(text).split('\n').slice(2)) {
    const [name, rest] = line.split(':')
    if (!rest || name.trim() === 'lo') continue
    const fields = rest.trim().split(/\s+/).map(Number)
    received += fields[0] || 0
    sent += fields[8] || 0
  }
  return { received, sent }
}

function parseNetstat(text) {
  const seen = new Set()
  let received = 0
  let sent = 0
  for (const line of String(text).split('\n').slice(1)) {
    const f = line.trim().split(/\s+/)
    if (f.length < 10 || !/^en\d+$/.test(f[0]) || seen.has(f[0]) || !f[2].startsWith('<Link')) continue
    seen.add(f[0])
    received += Number(f[f.length - 5]) || 0
    sent += Number(f[f.length - 2]) || 0
  }
  return { received, sent }
}

const percent = text => {
  const match = /(\d+)%/.exec(text)
  return match ? Number(match[1]) : 0
}

function createUnixSystem({ platform = process.platform, run = exec } = {}) {
  const mac = platform === 'darwin'
  const osa = code => run('osascript', script(code))
  const frontName = async () => {
    if (mac) return (await osa('tell application "System Events" to get name of first process whose frontmost is true')).trim().toLowerCase()
    const pid = (await run('xdotool', ['getactivewindow', 'getwindowpid']).catch(() => run('xdotool', ['getwindowfocus', 'getwindowpid']))).trim()
    return (await fs.promises.readFile(`/proc/${pid}/comm`, 'utf8')).trim().toLowerCase()
  }

  const processes = async () => parsePs(await run('ps', ['-axo', 'rss=,comm=']))
  const listed = name => name && !/^(kernel|systemd|launchd|ps|kworker|dbus|bash|zsh|sh)/.test(name)
  const mine = name => String(name || '').toLowerCase()

  const sink = {
    async get() {
      if (mac) {
        const settings = await osa('get volume settings')
        return { volume: Number(/output volume:(\d+)/.exec(settings)?.[1] || 0), mute: /output muted:true/.test(settings) }
      }
      const [volume, mute] = await Promise.all([run('pactl', ['get-sink-volume', '@DEFAULT_SINK@']), run('pactl', ['get-sink-mute', '@DEFAULT_SINK@'])])
      return { volume: percent(volume), mute: /yes/.test(mute) }
    },
    async set({ volume, delta, mute }) {
      const now = await sink.get()
      const target = volume >= 0 ? volume : clamp(now.volume + delta, 0, 100)
      if (mute) {
        const next = mute === 'toggle' ? !now.mute : mute === 'true'
        return mac ? osa(`set volume output muted ${next}`) : run('pactl', ['set-sink-mute', '@DEFAULT_SINK@', next ? '1' : '0'])
      }
      return mac ? osa(`set volume output volume ${target}`) : run('pactl', ['set-sink-volume', '@DEFAULT_SINK@', `${target}%`])
    }
  }

  let savedInput = 60
  const mic = {
    async level() {
      if (mac) return Number((await osa('input volume of (get volume settings)')).trim()) || 0
      return percent(await run('pactl', ['get-source-volume', '@DEFAULT_SOURCE@']))
    },
    async muted() {
      if (mac) return await mic.level() === 0
      return /yes/.test(await run('pactl', ['get-source-mute', '@DEFAULT_SOURCE@']))
    },
    async setLevel(volume) {
      if (mac) return osa(`set volume input volume ${clamp(volume, 0, 100)}`)
      return run('pactl', ['set-source-volume', '@DEFAULT_SOURCE@', `${clamp(volume, 0, 100)}%`])
    },
    async setMuted(on) {
      if (!mac) return run('pactl', ['set-source-mute', '@DEFAULT_SOURCE@', on ? '1' : '0'])
      if (on) {
        const level = await mic.level()
        if (level) savedInput = level
        return mic.setLevel(0)
      }
      return mic.setLevel(savedInput)
    }
  }

  const power = {
    shutdown: () => mac ? osa('tell application "System Events" to shut down') : run('systemctl', ['poweroff']),
    restart: () => mac ? osa('tell application "System Events" to restart') : run('systemctl', ['reboot']),
    logoff: () => mac ? osa('tell application "System Events" to log out') : run('loginctl', ['terminate-user', os.userInfo().username]),
    lock: () => mac ? run('pmset', ['displaysleepnow']) : run('loginctl', ['lock-session']),
    sleep: () => mac ? run('pmset', ['sleepnow']) : run('systemctl', ['suspend'])
  }

  const stop = (signal, name) => run('pkill', [signal, '-i', '-x', name]).catch(() => Promise.reject(new Error(`${name} is not running`)))

  return {
    name: value => {
      const name = String(value || '').trim().toLowerCase().replace(/\.exe$/, '')
      if (!name || name.length > 100 || /[*?[\]\\/:"<>|`]/.test(name)) throw new Error('Enter a process name, such as discord')
      return name
    },
    traffic: async () => mac
      ? parseNetstat(await run('netstat', ['-ib']))
      : parseNetDev(await fs.promises.readFile('/proc/net/dev', 'utf8')),
    duck: unsupported('Ducking'),
    voices: async () => [],
    speak: unsupported('Text to speech'),
    micState: async () => ({ all: await mic.muted(), voice: false }),
    micSet: async (mode) => {
      const next = mode === 'toggle' ? !await mic.muted() : mode === 'off'
      await mic.setMuted(next)
      return { all: next, voice: false }
    },
    micLevel: () => mic.level(),
    micLevelSet: volume => mic.setLevel(volume),
    processes: async () => (await processes()).filter(p => listed(p.name)).sort((a, b) => b.memory - a.memory).slice(0, 200),
    running: async names => {
      const open = new Set((await processes()).map(p => p.name))
      return names.filter(name => open.has(mine(name)))
    },
    closeApp: name => mac
      ? osa(`tell application ${quote(name)} to quit`)
      : stop('-TERM', name),
    killApp: name => stop('-KILL', name),
    window: async ({ mode, name }) => {
      if (mode === 'focus') {
        if (mac) return osa(`tell application ${quote(name)} to activate`)
        return run('xdotool', ['search', '--onlyvisible', '--class', name]).then(ids => {
          const id = ids.trim().split('\n')[0]
          if (!id) throw new Error(`${name} has no open window`)
          return run('xdotool', ['windowactivate', id])
        })
      }
      if (mode === 'minimize' && !mac) {
        const id = name
          ? (await run('xdotool', ['search', '--onlyvisible', '--class', name])).trim().split('\n')[0]
          : (await run('xdotool', ['getactivewindow'])).trim()
        if (!id) throw new Error(`${name} has no open window`)
        return run('xdotool', ['windowminimize', id])
      }
      throw new Error('Moving and resizing windows is not available on this system yet')
    },
    windowCheck: () => mac ? osa('return 1') : run('xdotool', ['getactivewindow']).catch(error => {
      if (/not installed/.test(error.message)) throw error
      return 'no window'
    }),
    front: () => frontName(),
    audioList: async () => [{ name: 'master', ...await sink.get() }],
    audioSet: ({ name, volume = -1, delta = 0, mute = '' }) => {
      if (name && name !== 'master') return Promise.reject(new Error('Volume for single apps is not available on this system yet'))
      return sink.set({ volume, delta, mute })
    },
    power(command) {
      if (!Object.hasOwn(power, command)) throw new Error('Unknown power command')
      return power[command]()
    },
    close() {}
  }
}

module.exports = { createUnixSystem, parsePs, parseNetDev, parseNetstat, exec }
