const os = require('os')
const fs = require('fs')
const net = require('net')
const path = require('path')
const { execFile } = require('child_process')

const locations = () => [
  path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'nvidia-smi.exe'),
  path.join(process.env.ProgramFiles || 'C:\\Program Files', 'NVIDIA Corporation', 'NVSMI', 'nvidia-smi.exe')
]

function queryNvidia() {
  const program = process.platform === 'win32' ? locations().find(file => fs.existsSync(file)) : 'nvidia-smi'
  if (!program) return Promise.reject(new Error('The NVIDIA tool was not found'))
  return new Promise((resolve, reject) => {
    execFile(program, ['--query-gpu=utilization.gpu,temperature.gpu', '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 4000 },
      (error, output) => error ? reject(new Error(error.code === 'ENOENT' ? 'The NVIDIA tool was not found' : 'The NVIDIA tool did not answer')) : resolve(output))
  })
}

function parseNvidia(output) {
  const [gpu, gputemp] = String(output).trim().split('\n')[0].split(',').map(part => {
    const value = Number(part.trim() || NaN)
    return Number.isFinite(value) ? value : undefined
  })
  return { gpu, gputemp }
}

function echoTime(host) {
  if (!/^[\w.:-]+$/.test(host) || host.startsWith('-')) return Promise.resolve(null)
  const win = process.platform === 'win32'
  const program = win ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'ping.exe') : 'ping'
  const args = win ? ['-n', '1', '-w', '1500', host] : ['-c', '1', '-W', process.platform === 'darwin' ? '1500' : '2', host]
  return new Promise(resolve => {
    execFile(program, args, { windowsHide: true, timeout: 4000 }, (error, output) => resolve(error ? null : parsePing(output)))
  })
}

function parsePing(output) {
  const match = /[=<]\s*(\d+(?:\.\d+)?)\s*ms/i.exec(String(output))
  return match ? Math.round(Number(match[1])) : null
}

async function pingTime(host) {
  return await echoTime(host) ?? await tcpTime(host, 443) ?? await tcpTime(host, 53)
}

const speed = bytes => bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB/s` : `${Math.round(bytes / 1e3)} KB/s`
const size = bytes => bytes >= 1e12 ? `${(bytes / 1e12).toFixed(1)} TB` : `${Math.round(bytes / 1e9)} GB`

function tcpTime(host, port) {
  return new Promise(resolve => {
    const started = process.hrtime.bigint()
    const socket = net.connect({ host, port })
    const finish = value => { socket.destroy(); resolve(value) }
    socket.setTimeout(1500, () => finish(null))
    socket.once('error', () => finish(null))
    socket.once('connect', () => finish(Math.round(Number(process.hrtime.bigint() - started) / 1e6)))
  })
}

function createMonitors({ store, system, nvidia = queryNvidia, statfs = fs.promises.statfs, ping = pingTime }) {
  const sample = () => os.cpus().reduce((total, { times }) => {
    total.idle += times.idle
    total.all += times.user + times.nice + times.sys + times.idle + times.irq
    return total
  }, { idle: 0, all: 0 })

  let last = sample()
  let traffic = null

  const settings = () => store.data.settings.monitor
  const percent = value => value === undefined ? 'N/A' : `${Math.round(value)}%`
  const degrees = value => value === undefined ? 'N/A' : `${Math.round(value)}°C`

  async function readTraffic() {
    try {
      const now = { ...await system.traffic(), at: Date.now() }
      const before = traffic
      traffic = now
      if (!before) return {}
      const seconds = (now.at - before.at) / 1000 || 1
      return { down: Math.max(0, now.received - before.received) / seconds, up: Math.max(0, now.sent - before.sent) / seconds }
    } catch {
      return {}
    }
  }

  return async function read(keys) {
    const wanted = new Set(keys)
    const values = {}
    const now = sample()
    const all = now.all - last.all
    values.cpu = `${all ? Math.round(100 * (1 - (now.idle - last.idle) / all)) : 0}%`
    values.ram = `${Math.round(100 * (1 - os.freemem() / os.totalmem()))}%`
    last = now

    const jobs = []
    if (wanted.has('gpu') || wanted.has('gputemp')) {
      jobs.push(nvidia().then(parseNvidia, () => ({})).then(card => {
        values.gpu = percent(card.gpu)
        values.gputemp = degrees(card.gputemp)
      }))
    }
    if (wanted.has('cputemp')) values.cputemp = 'N/A'
    if (wanted.has('down') || wanted.has('up')) {
      jobs.push(readTraffic().then(t => {
        values.down = t.down === undefined ? '…' : speed(t.down)
        values.up = t.up === undefined ? '…' : speed(t.up)
      }))
    }
    if (wanted.has('ping')) {
      jobs.push(ping(settings().pingHost).then(ms => { values.ping = ms === null ? 'N/A' : `${ms} ms` }))
    }
    for (const key of wanted) {
      const drive = /^disk:([A-Z])$/.exec(key)?.[1]
      if (!drive) continue
      jobs.push(statfs(process.platform === 'win32' ? `${drive}:\\` : '/').then(
        info => { values[key] = size(info.bavail * info.bsize) },
        () => { values[key] = 'N/A' }))
    }
    await Promise.all(jobs)
    return values
  }
}

module.exports = { createMonitors, parsePing, parseNvidia, queryNvidia }
