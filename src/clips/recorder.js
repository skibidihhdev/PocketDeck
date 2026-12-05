let session = null

const now = () => Math.round(performance.now() * 1000)

const copy = chunk => {
  const data = new Uint8Array(chunk.byteLength)
  chunk.copyTo(data)
  return data
}

const bytesOf = value => value && new Uint8Array(ArrayBuffer.isView(value) ? value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) : value.slice(0))

const even = value => Math.max(2, Math.round(value / 2) * 2)

async function pickVideoConfig(width, height, options) {
  const base = { width, height, bitrate: options.bitrate * 1e6, framerate: options.fps, latencyMode: 'realtime', avc: { format: 'avc' } }
  const choices = options.hardware ? ['prefer-hardware', 'no-preference'] : ['prefer-software', 'no-preference']
  for (const hardwareAcceleration of choices) {
    for (const codec of ['avc1.640034', 'avc1.64003c', 'avc1.4d0034', 'avc1.42e034']) {
      const config = { ...base, codec, hardwareAcceleration }
      if ((await VideoEncoder.isConfigSupported(config).catch(() => ({}))).supported) return config
    }
  }
  throw new Error('This PC cannot encode video with these settings. Try a lower resolution.')
}

async function pickAudioConfig() {
  for (const codec of ['mp4a.40.2', 'opus']) {
    const config = { codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 }
    if ((await AudioEncoder.isConfigSupported(config).catch(() => ({}))).supported) return config
  }
  throw new Error('This PC cannot encode audio')
}

async function microphone(deviceId) {
  const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
  if (deviceId) {
    try {
      return { stream: await navigator.mediaDevices.getUserMedia({ audio: { ...audio, deviceId: { exact: deviceId } } }) }
    } catch {}
  }
  try {
    return { stream: await navigator.mediaDevices.getUserMedia({ audio }), warning: deviceId ? 'The chosen microphone was not found, using the default one' : '' }
  } catch {
    return { warning: 'No microphone could be opened, clips have no voice' }
  }
}

async function pump(track, handle, current) {
  const reader = new MediaStreamTrackProcessor({ track }).readable.getReader()
  current.readers.push(reader)
  while (session === current) {
    const { value, done } = await reader.read()
    if (done) break
    try { handle(value) } finally { value.close() }
  }
}

function fail(current, message) {
  if (session !== current) return
  stop()
  window.clipHost.failed(message)
}

async function recordVideo(current, track, options) {
  const reader = new MediaStreamTrackProcessor({ track }).readable.getReader()
  current.readers.push(reader)
  const first = await Promise.race([reader.read(), new Promise((_, reject) => setTimeout(() => reject(new Error('The screen could not be captured')), 8000))])
  if (session !== current || first.done) return first.value?.close()
  const source = first.value
  const scale = options.height && source.displayHeight > options.height ? options.height / source.displayHeight : 1
  const width = even(source.displayWidth * scale)
  const height = even(source.displayHeight * scale)
  const config = await pickVideoConfig(width, height, options)
  if (session !== current) return source.close()
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      if (meta?.decoderConfig?.description) current.video.description = bytesOf(meta.decoderConfig.description)
      current.ring.video({ data: copy(chunk), time: chunk.timestamp, key: chunk.type === 'key' })
    },
    error: error => fail(current, `Video encoder stopped: ${error.message}`)
  })
  encoder.configure(config)
  current.encoders.push(encoder)
  Object.assign(current.video, { width, height })
  current.info = { width, height, fps: options.fps, hardware: config.hardwareAcceleration === 'prefer-hardware' }

  let latest = null
  let lastKey = -Infinity
  let lastTime = 0
  const step = 1e6 / options.fps
  let due = 0
  const encode = () => {
    if (!latest || encoder.state !== 'configured' || encoder.encodeQueueSize > 4) return
    const time = Math.max(now(), lastTime + 1)
    const keyFrame = time - lastKey >= 2e6
    if (keyFrame) lastKey = time
    lastTime = time
    const frame = new VideoFrame(latest, { timestamp: time })
    encoder.encode(frame, { keyFrame })
    frame.close()
  }
  const accept = frame => {
    latest?.close()
    latest = frame
    const time = now()
    if (time < due - step / 4) return
    due = Math.max(due + step, time)
    encode()
  }
  accept(source)
  current.timers.push(setInterval(() => now() - lastTime > 200000 && encode(), 100))
  current.cleanup.push(() => latest?.close())

  ;(async () => {
    while (session === current) {
      const { value, done } = await reader.read()
      if (done) break
      session === current ? accept(value) : value.close()
    }
  })().catch(error => fail(current, error.message))
}

async function recordAudio(current, display, options) {
  const sources = []
  if (options.pcSound && display.getAudioTracks().length) sources.push([display, options.pcVolume])
  if (options.mic) {
    const { stream, warning } = await microphone(options.micDevice)
    if (stream) {
      current.streams.push(stream)
      sources.push([stream, options.micVolume])
    }
    current.warning = warning || ''
  }
  if (!sources.length || session !== current) return
  const context = new AudioContext({ sampleRate: 48000 })
  current.cleanup.push(() => context.close())
  const output = context.createMediaStreamDestination()
  const silence = context.createConstantSource()
  silence.offset.value = 0
  silence.connect(output)
  silence.start()
  for (const [stream, volume] of sources) {
    const gain = context.createGain()
    gain.gain.value = volume / 100
    context.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(gain).connect(output)
  }
  await context.resume()
  const config = await pickAudioConfig()
  let offset = null
  const encoder = new AudioEncoder({
    output: (chunk, meta) => {
      if (meta?.decoderConfig?.description) current.audio.description = bytesOf(meta.decoderConfig.description)
      current.ring.audio({ data: copy(chunk), time: chunk.timestamp + offset, key: true })
    },
    error: error => fail(current, `Audio encoder stopped: ${error.message}`)
  })
  encoder.configure(config)
  current.encoders.push(encoder)
  Object.assign(current.audio, { codec: config.codec === 'opus' ? 'opus' : 'mp4a', sampleRate: 48000, channels: 2, bitrate: config.bitrate })
  pump(output.stream.getAudioTracks()[0], data => {
    const seen = now() - data.duration - data.timestamp
    offset = offset === null || Math.abs(seen - offset) > 500000 ? seen : offset + (seen - offset) * 0.002
    if (encoder.state === 'configured') encoder.encode(data)
  }, current).catch(error => fail(current, error.message))
}

function stop() {
  const old = session
  session = null
  if (!old) return
  old.timers.forEach(clearInterval)
  old.readers.forEach(reader => reader.cancel().catch(() => {}))
  old.encoders.forEach(encoder => encoder.state !== 'closed' && encoder.close())
  old.cleanup.forEach(run => run())
  old.streams.forEach(stream => stream.getTracks().forEach(track => track.stop()))
  old.ring.clear()
}

async function start(options) {
  stop()
  const current = session = { ring: createRing(options.length), video: {}, audio: {}, streams: [], readers: [], encoders: [], timers: [], cleanup: [], warning: '', info: {} }
  try {
    const display = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: options.fps, max: options.fps } },
      audio: options.pcSound ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false } : false
    })
    current.streams.push(display)
    if (session !== current) return display.getTracks().forEach(track => track.stop())
    const [track] = display.getVideoTracks()
    track.onended = () => fail(current, 'Screen capture ended')
    await recordAudio(current, display, options)
    await recordVideo(current, track, options)
    return { ...current.info, warning: current.warning }
  } catch (error) {
    if (session === current) stop()
    throw error
  }
}

async function save(seconds) {
  const current = session
  if (!current) throw new Error('Clipping is not running')
  const taken = current.ring.take(seconds)
  const { head, samples } = buildMp4({
    video: { ...current.video, samples: taken.video },
    audio: current.audio.codec ? { ...current.audio, samples: taken.audio } : null
  })
  let batch = [head]
  let size = head.length
  for (const data of samples) {
    batch.push(data)
    size += data.length
    if (size >= 8e6) {
      await window.clipHost.write(join(batch))
      batch = []
      size = 0
    }
  }
  if (size) await window.clipHost.write(join(batch))
  const length = (taken.video[taken.video.length - 1].time - taken.video[0].time) / 1e6
  return { seconds: Math.round(length) }
}

window.recorder = {
  start,
  stop,
  save,
  resize: seconds => session?.ring.resize(seconds),
  level: () => session ? { seconds: session.ring.seconds, bytes: session.ring.bytes } : null
}
