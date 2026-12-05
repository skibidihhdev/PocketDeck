const fs = require('fs')
const path = require('path')

const capture = ['monitor', 'height', 'fps', 'bitrate', 'hardware', 'pcSound', 'pcVolume', 'mic', 'micVolume', 'micDevice']

const within = (value, min, max, fallback) => Math.min(Math.max(Number(value) || fallback, min), max)

function options(settings) {
  const clip = settings.clip
  return {
    monitor: String(clip.monitor || ''),
    length: within(clip.length, 5, 300, 60),
    height: Number(clip.height) || 0,
    fps: within(clip.fps, 15, 120, 60),
    bitrate: within(clip.bitrate, 2, 80, 20),
    hardware: clip.hardware !== false,
    pcSound: clip.pcSound !== false,
    pcVolume: within(clip.pcVolume ?? 100, 0, 200, 0),
    mic: clip.mic !== false,
    micVolume: within(clip.micVolume ?? 100, 0, 200, 0),
    micDevice: clip.micDevice || settings.micDevice || ''
  }
}

function fileName(date) {
  const two = n => String(n).padStart(2, '0')
  return `PocketDeck ${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}-${two(date.getMinutes())}-${two(date.getSeconds())}`
}

function createClips({ store, host, defaultFolder, onStatus = () => {}, onSaved = () => {}, retry = 10000 }) {
  let status = { state: 'off', message: '' }
  let key = ''
  let length = 0
  let generation = 0
  let timer = null
  let saving = null
  let target = null
  let last = ''
  let queue = Promise.resolve()

  const config = () => store.data.settings.clip
  const folder = () => config().folder || defaultFolder

  const report = (state, message = '') => {
    status = { state, message }
    onStatus()
  }

  async function apply() {
    const enabled = config().enabled
    const next = options(store.data.settings)
    const wanted = enabled ? JSON.stringify(capture.map(name => next[name])) : ''
    if (wanted === key) {
      if (wanted && next.length !== length) host.resize(length = next.length)
      return
    }
    key = wanted
    length = next.length
    const mine = ++generation
    clearTimeout(timer)
    if (!enabled) {
      await host.stop()
      return report('off')
    }
    report('starting')
    try {
      const info = await host.start(next)
      if (mine !== generation) return
      const size = info?.width ? `${info.width}x${info.height} at ${info.fps} fps, ${info.hardware ? 'graphics card' : 'automatic'} encoding` : ''
      report('recording', [size, info?.warning].filter(Boolean).join('. '))
    } catch (error) {
      if (mine === generation) broken(error.message)
    }
  }

  function broken(message) {
    key = ''
    generation++
    report('error', message)
    clearTimeout(timer)
    timer = setTimeout(() => sync(), retry)
  }

  function sync() {
    queue = queue.then(apply).catch(error => report('error', error.message))
    return queue
  }

  async function write(seconds) {
    if (status.state !== 'recording') throw new Error(status.state === 'off' ? 'Clipping is turned off' : status.message || 'Clipping is still starting')
    const wanted = within(seconds, 5, 300, options(store.data.settings).length)
    await fs.promises.mkdir(folder(), { recursive: true })
    const name = fileName(new Date())
    let file = path.join(folder(), `${name}.mp4`)
    for (let n = 2; fs.existsSync(file); n++) file = path.join(folder(), `${name} ${n}.mp4`)
    const part = `${file}.part`
    const handle = await fs.promises.open(part, 'w')
    target = handle
    try {
      const result = await host.save(wanted)
      await handle.close()
      await fs.promises.rename(part, file)
      last = file
      onSaved({ file, seconds: result.seconds })
      onStatus()
      return file
    } catch (error) {
      await handle.close().catch(() => {})
      await fs.promises.rm(part, { force: true })
      throw error
    } finally {
      target = null
    }
  }

  function save(seconds) {
    if (saving) return Promise.reject(new Error('A clip is already being saved'))
    saving = write(seconds).finally(() => { saving = null })
    return saving
  }

  function setEnabled(enabled) {
    config().enabled = enabled
    store.save()
    onStatus()
    return sync()
  }

  return {
    sync,
    save,
    broken,
    folder,
    chunk: data => target?.writeFile(data),
    status: () => ({ ...status, enabled: config().enabled, folder: folder(), last }),
    async run(action) {
      if (action.command === 'toggle') return setEnabled(!config().enabled)
      if (action.command === 'on' || action.command === 'off') return setEnabled(action.command === 'on')
      await save(action.seconds)
    },
    close() {
      clearTimeout(timer)
      generation++
    }
  }
}

module.exports = { createClips, options }
