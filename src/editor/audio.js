const playing = new Set()
let mixer = null
let mixing = Promise.resolve()

async function listDevices() {
  const all = (await navigator.mediaDevices.enumerateDevices())
    .filter(d => !['default', 'communications'].includes(d.deviceId))
  const outputs = all.filter(d => d.kind === 'audiooutput')
  return {
    outputs,
    inputs: all.filter(d => d.kind === 'audioinput' && !/^cable /i.test(d.label)),
    cable: outputs.find(d => /^cable input/i.test(d.label))
  }
}

async function soundTarget(settings) {
  if (settings.soundDevice === 'off') return ''
  if (settings.soundDevice) return settings.soundDevice
  return (await listDevices()).cable?.deviceId || ''
}

let activeVoice = null
let monitoring = false
let speaking = false
let micDb = -100

function setSpeaking(on) {
  if (on === speaking) return
  speaking = on
  window.deck.duck(on)
}

function listen(current, settings) {
  const samples = new Float32Array(current.analyser.fftSize)
  let loud = 0
  let lastLoud = 0
  current.timer = setInterval(() => {
    current.analyser.getFloatTimeDomainData(samples)
    const power = samples.reduce((sum, value) => sum + value * value, 0) / samples.length
    micDb = 10 * Math.log10(power + 1e-10)
    const { enabled, threshold, release } = settings().ducking
    if (!enabled) return setSpeaking(false)
    if (micDb > threshold) {
      if (++loud >= 2) {
        lastLoud = Date.now()
        setSpeaking(true)
      }
    } else {
      loud = 0
      if (speaking && Date.now() - lastLoud > release) setSpeaking(false)
    }
  }, 50)
}

function applyVoice() {
  if (!mixer) return
  const { source, context, out } = mixer
  if (mixer.chain) {
    source.disconnect(mixer.chain.input)
    mixer.chain.stop()
    mixer.chain = null
  } else if (mixer.direct) {
    source.disconnect(out)
  }
  mixer.direct = !activeVoice
  if (!activeVoice) return source.connect(out)
  mixer.chain = createVoiceChain(context, activeVoice)
  source.connect(mixer.chain.input)
  mixer.chain.output.connect(out)
}

function setVoice(voice) {
  activeVoice = voice
  applyVoice()
}

function stopMixer() {
  setSpeaking(false)
  micDb = -100
  if (!mixer) return
  clearInterval(mixer.timer)
  mixer.chain?.stop()
  mixer.monitor?.close()
  mixer.stream.getTracks().forEach(track => track.stop())
  mixer.context.close()
  mixer = null
}

async function applyMixer(settings) {
  const target = await soundTarget(settings)
  const wanted = settings.micDevice && (target || monitoring || settings.ducking.enabled)
  const key = wanted ? `${settings.micDevice}|${target}|${monitoring}` : ''
  if (mixer && mixer.key === key && mixer.stream.active) return
  stopMixer()
  if (!key) return
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { deviceId: { exact: settings.micDevice }, echoCancellation: false, noiseSuppression: false, autoGainControl: false }
  })
  const context = new AudioContext({ latencyHint: 'interactive' })
  let monitor = null
  try {
    if (target) await context.setSinkId(target)
    const source = context.createMediaStreamSource(stream)
    const analyser = context.createAnalyser()
    analyser.fftSize = 2048
    source.connect(analyser)
    const out = context.createGain()
    if (target) out.connect(context.destination)
    if (monitoring) {
      const copy = context.createMediaStreamDestination()
      out.connect(copy)
      monitor = new AudioContext({ latencyHint: 'interactive' })
      monitor.createMediaStreamSource(copy.stream).connect(monitor.destination)
      await monitor.resume()
    }
    await context.resume()
    mixer = { key, stream, context, source, analyser, out, monitor, toMic: Boolean(target) }
  } catch (error) {
    stream.getTracks().forEach(track => track.stop())
    context.close()
    monitor?.close()
    throw error
  }
  applyVoice()
  listen(mixer, () => settings)
}

function updateMixer(settings, onError) {
  mixing = mixing
    .then(() => applyMixer(settings))
    .catch(() => onError('Could not open your microphone'))
    .then(() => window.deck.micReady(Boolean(mixer?.toMic)))
  return mixing
}

let stops = 0

function stopSounds() {
  stops++
  playing.forEach(context => context.close())
  playing.clear()
}

async function playOn(device, data, level) {
  const context = new AudioContext()
  playing.add(context)
  const done = () => {
    if (playing.delete(context)) context.close()
  }
  try {
    if (device) await context.setSinkId(device)
    const source = context.createBufferSource()
    const gain = context.createGain()
    source.buffer = await context.decodeAudioData(data.slice().buffer)
    gain.gain.value = level
    source.connect(gain).connect(context.destination)
    source.onended = done
    await context.resume()
    source.start()
  } catch (error) {
    const stopped = !playing.has(context)
    done()
    if (!stopped) throw error
  }
}

async function playSound({ id, volume, data: given }, settings, onError) {
  const started = stops
  try {
    const target = await soundTarget(settings)
    const data = given || await window.deck.soundData(id)
    if (started !== stops) return
    const level = (settings.volume / 100) * (volume / 100)
    await Promise.all((target ? ['', target] : ['']).map(device => playOn(device, data, level)))
  } catch {
    onError('Could not play the sound')
  }
}
