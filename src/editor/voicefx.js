const grain = 0.06
const shortest = 0.005

function loopSource(context, seconds, shape) {
  const length = Math.max(Math.round(seconds * context.sampleRate), 2)
  const buffer = context.createBuffer(1, length, context.sampleRate)
  const samples = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) samples[i] = shape(i / length)
  const source = context.createBufferSource()
  source.buffer = buffer
  source.loop = true
  return source
}

function pitchShift(context, semitones, input, started) {
  const output = context.createGain()
  const ratio = 2 ** (semitones / 12)
  const period = grain / Math.abs(1 - ratio)
  const sweep = x => shortest + grain * (ratio > 1 ? 1 - x : x)
  for (const offset of [0, 0.5]) {
    const delay = context.createDelay(1)
    delay.delayTime.value = 0
    const fade = context.createGain()
    fade.gain.value = 0
    const ramp = loopSource(context, period, sweep)
    const envelope = loopSource(context, period, x => Math.sin(Math.PI * x) ** 2)
    ramp.connect(delay.delayTime)
    envelope.connect(fade.gain)
    input.connect(delay).connect(fade).connect(output)
    ramp.start(0, offset * period)
    envelope.start(0, offset * period)
    started.push(ramp, envelope)
  }
  return output
}

function mix(context, dry, wet, amount) {
  const output = context.createGain()
  const clean = context.createGain()
  const effect = context.createGain()
  clean.gain.value = 1 - amount
  effect.gain.value = amount
  dry.connect(clean).connect(output)
  wet.connect(effect).connect(output)
  return output
}

function robotise(context, input, started) {
  const ring = context.createGain()
  ring.gain.value = 0
  const tone = context.createOscillator()
  tone.frequency.value = 55
  tone.connect(ring.gain)
  tone.start()
  started.push(tone)
  const comb = context.createDelay(1)
  comb.delayTime.value = 0.009
  const feedback = context.createGain()
  feedback.gain.value = 0.55
  const output = context.createGain()
  output.gain.value = 1.2
  input.connect(ring).connect(output)
  ring.connect(comb).connect(feedback).connect(comb)
  comb.connect(output)
  return output
}

function radio(context, input) {
  const low = context.createBiquadFilter()
  low.type = 'highpass'
  low.frequency.value = 500
  const high = context.createBiquadFilter()
  high.type = 'lowpass'
  high.frequency.value = 2600
  const crunch = context.createWaveShaper()
  crunch.curve = Float32Array.from({ length: 1024 }, (_, i) => Math.tanh((i / 511.5 - 1) * 6) * 0.6)
  const after = context.createBiquadFilter()
  after.type = 'lowpass'
  after.frequency.value = 3200
  input.connect(low).connect(high).connect(crunch).connect(after)
  return after
}

function room(context) {
  const length = Math.round(context.sampleRate * 1.6)
  const buffer = context.createBuffer(2, length, context.sampleRate)
  for (let channel = 0; channel < 2; channel++) {
    const samples = buffer.getChannelData(channel)
    for (let i = 0; i < length; i++) samples[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3
  }
  return buffer
}

function createVoiceChain(context, voice) {
  const started = []
  const input = context.createGain()
  const amount = key => Math.min(Math.max(Number(voice[key]) || 0, 0), 100) / 100
  const pitch = Math.min(Math.max(Number(voice.pitch) || 0, -12), 12)
  let node = pitch ? pitchShift(context, pitch, input, started) : input

  if (amount('robot')) node = mix(context, node, robotise(context, node, started), amount('robot'))
  if (amount('radio')) node = mix(context, node, radio(context, node), amount('radio'))

  if (amount('echo')) {
    const sum = context.createGain()
    const delay = context.createDelay(1)
    delay.delayTime.value = Math.min(Math.max(Number(voice.delay) || 250, 60), 800) / 1000
    const feedback = context.createGain()
    feedback.gain.value = 0.25 + amount('echo') * 0.3
    const level = context.createGain()
    level.gain.value = amount('echo') * 0.8
    node.connect(sum)
    node.connect(delay).connect(feedback).connect(delay)
    delay.connect(level).connect(sum)
    node = sum
  }

  if (amount('reverb')) {
    const sum = context.createGain()
    const space = context.createConvolver()
    space.buffer = room(context)
    const level = context.createGain()
    level.gain.value = amount('reverb') * 0.9
    node.connect(sum)
    node.connect(space).connect(level).connect(sum)
    node = sum
  }

  const output = context.createGain()
  output.gain.value = Math.min(Math.max(Number(voice.volume) || 100, 0), 200) / 100
  const limiter = context.createDynamicsCompressor()
  limiter.threshold.value = -3
  limiter.knee.value = 0
  limiter.ratio.value = 20
  limiter.attack.value = 0.002
  node.connect(limiter).connect(output)

  return {
    input,
    output,
    stop() {
      started.forEach(source => source.stop())
      input.disconnect()
      output.disconnect()
    }
  }
}
