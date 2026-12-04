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

function stopMixer() {
  if (!mixer) return
  mixer.stream.getTracks().forEach(track => track.stop())
  mixer.context.close()
  mixer = null
}

async function applyMixer(settings) {
  const target = await soundTarget(settings)
  const key = settings.micDevice && target ? `${settings.micDevice}|${target}` : ''
  if (mixer && mixer.key === key && mixer.stream.active) return
  stopMixer()
  if (!key) return
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { deviceId: { exact: settings.micDevice }, echoCancellation: false, noiseSuppression: false, autoGainControl: false }
  })
  const context = new AudioContext({ latencyHint: 'interactive' })
  try {
    await context.setSinkId(target)
    context.createMediaStreamSource(stream).connect(context.destination)
    await context.resume()
  } catch (error) {
    stream.getTracks().forEach(track => track.stop())
    context.close()
    throw error
  }
  mixer = { key, stream, context }
}

function updateMixer(settings, onError) {
  mixing = mixing.then(() => applyMixer(settings)).catch(() => onError('Could not open your microphone'))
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

async function playSound({ id, volume }, settings, onError) {
  const started = stops
  try {
    const target = await soundTarget(settings)
    const data = await window.deck.soundData(id)
    if (started !== stops) return
    const level = (settings.volume / 100) * (volume / 100)
    await Promise.all((target ? ['', target] : ['']).map(device => playOn(device, data, level)))
  } catch {
    onError('Could not play the sound')
  }
}
