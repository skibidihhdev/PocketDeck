const voiceDefaults = { pitch: 0, robot: 0, echo: 0, delay: 250, reverb: 0, radio: 0, volume: 100 }

const builtinVoices = [
  { id: 'deep', name: 'Deep', pitch: -5 },
  { id: 'high', name: 'High', pitch: 6 },
  { id: 'robot', name: 'Robot', robot: 100 },
  { id: 'echo', name: 'Echo', echo: 60 },
  { id: 'reverb', name: 'Reverb', reverb: 60 },
  { id: 'radio', name: 'Radio', radio: 100 }
].map(voice => ({ ...voiceDefaults, ...voice, builtin: true }))

const allVoices = settings => [...builtinVoices, ...(settings.voice?.presets || []).map(voice => ({ ...voiceDefaults, ...voice, builtin: false }))]
const findVoice = (settings, id) => allVoices(settings).find(voice => voice.id === id) || null

if (typeof module !== 'undefined') module.exports = { voiceDefaults, builtinVoices, allVoices, findVoice }
