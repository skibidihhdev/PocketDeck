const crypto = require('crypto')
const WebSocket = require('ws')

const hash = text => crypto.createHash('sha256').update(text).digest('base64')

function createObsLive({ store, connect = url => new WebSocket(url) }) {
  let socket = null
  let ready = null
  let key = ''
  let next = 0
  const waiting = new Map()

  function close() {
    const old = socket
    socket = null
    ready = null
    waiting.forEach(entry => entry.reject(new Error('OBS closed the connection')))
    waiting.clear()
    old?.close()
  }

  function open() {
    const { host, port, password } = store.data.settings.obs
    const wanted = `${host}|${port}|${password}`
    if (ready && wanted === key) return ready
    close()
    key = wanted
    const mine = socket = connect(`ws://${host}:${port}`)
    ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('OBS did not answer'))
        if (socket === mine) close()
      }, 4000)
      const lost = () => {
        clearTimeout(timer)
        reject(new Error('Cannot reach OBS'))
        if (socket === mine) close()
      }
      mine.on('error', lost)
      mine.on('close', lost)
      mine.on('message', raw => {
        const { op, d } = JSON.parse(raw)
        if (op === 0) {
          const identify = { rpcVersion: 1, eventSubscriptions: 0 }
          if (d.authentication) identify.authentication = hash(hash(password + d.authentication.salt) + d.authentication.challenge)
          mine.send(JSON.stringify({ op: 1, d: identify }))
        } else if (op === 2) {
          clearTimeout(timer)
          resolve()
        } else if (op === 7) {
          const entry = waiting.get(d.requestId)
          if (!entry) return
          waiting.delete(d.requestId)
          d.requestStatus.result ? entry.resolve(d.responseData || {}) : entry.reject(new Error(d.requestStatus.comment || 'OBS refused the request'))
        }
      })
    })
    return ready
  }

  async function request(requestType, requestData = {}) {
    await open()
    const requestId = String(++next)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiting.delete(requestId)
        reject(new Error('OBS did not answer'))
      }, 4000)
      waiting.set(requestId, {
        resolve: value => { clearTimeout(timer); resolve(value) },
        reject: error => { clearTimeout(timer); reject(error) }
      })
      socket.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }))
    })
  }

  const short = timecode => String(timecode || '').split('.')[0]

  async function read(views) {
    const values = {}
    try {
      for (const view of views) {
        if (view === 'preview' || view === 'scene') {
          const scene = (await request('GetCurrentProgramScene')).currentProgramSceneName
          if (view === 'scene') values[view] = { text: scene, sub: 'Scene' }
          else values[view] = { image: (await request('GetSourceScreenshot', { sourceName: scene, imageFormat: 'jpg', imageWidth: 426, imageCompressionQuality: 55 })).imageData, sub: scene }
        } else if (view === 'stream') {
          const s = await request('GetStreamStatus')
          const dropped = s.outputTotalFrames ? (100 * s.outputSkippedFrames / s.outputTotalFrames).toFixed(1) : '0.0'
          values[view] = s.outputActive ? { text: 'LIVE', sub: `${short(s.outputTimecode)} · ${dropped}% dropped`, on: true } : { text: 'Offline', sub: 'Stream' }
        } else if (view === 'record') {
          const r = await request('GetRecordStatus')
          values[view] = r.outputActive ? { text: r.outputPaused ? 'PAUSED' : 'REC', sub: short(r.outputTimecode), on: true } : { text: 'Off', sub: 'Recording' }
        } else if (view === 'stats') {
          const s = await request('GetStats')
          values[view] = { text: `${Math.round(s.activeFps)} fps`, sub: `OBS CPU ${Math.round(s.cpuUsage)}%` }
        }
      }
    } catch (error) {
      for (const view of views) values[view] ||= { text: '—', sub: error.message }
    }
    return values
  }

  return { read, close }
}

module.exports = { createObsLive }
