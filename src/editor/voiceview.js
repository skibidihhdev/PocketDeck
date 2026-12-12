let voiceList = null

function ttsPicker(target, key, fallback) {
  const options = names => [...new Set(['', target[key] || '', ...names])].map(n => [n, n || fallback])
  const list = select(options(voiceList || []), target[key] || '', v => { target[key] = v; save() })
  if (!voiceList) {
    window.deck.ttsVoices().then(names => {
      if (!names.length) return
      voiceList = names
      list.replaceChildren(...options(names).map(([v, label]) => el('option', { value: v, textContent: label })))
      list.value = target[key] || ''
    })
  }
  return field('Windows voice', list)
}

function voiceSlider(label, target, key, min, max, suffix, after) {
  const text = el('span', { textContent: `${label}: ${target[key]}${suffix}` })
  return el('label', { className: 'field' }, text, el('input', {
    type: 'range', min, max, step: 1, value: target[key],
    oninput: e => { text.textContent = `${label}: ${e.target.value}${suffix}` },
    onchange: e => {
      target[key] = Number(e.target.value)
      save()
      after?.()
    }
  }))
}

function ownVoice(preset, index) {
  for (const [key, value] of Object.entries(voiceDefaults)) preset[key] ??= value
  const live = async () => {
    await flush()
    if (activeVoice?.id === preset.id) setVoice(findVoice(state.settings, preset.id))
  }
  const slide = (label, key, min, max, suffix = '%') => voiceSlider(label, preset, key, min, max, suffix, live)
  return el('div', { className: 'step' },
    field('Name', input(preset, 'name')),
    slide('Pitch', 'pitch', -12, 12, ' semitones'),
    slide('Robot', 'robot', 0, 100),
    slide('Echo', 'echo', 0, 100),
    slide('Echo delay', 'delay', 60, 800, ' ms'),
    slide('Reverb', 'reverb', 0, 100),
    slide('Radio', 'radio', 0, 100),
    slide('Loudness', 'volume', 50, 200),
    el('div', { className: 'row' },
      button('Use this voice', () => chooseVoice(preset.id), 'primary'),
      button('Delete', async () => {
        if (!confirm(`Delete "${preset.name}"?`)) return
        state.settings.voice.presets.splice(index, 1)
        await flush()
        render()
      }, 'danger')))
}

async function chooseVoice(id) {
  await flush()
  const failure = await window.deck.setVoice(id)
  if (failure) toast(failure)
}

function levelMeter(ducking) {
  const fill = el('i')
  const mark = el('em')
  const meter = el('div', { className: 'meter' }, fill, mark)
  const share = db => `${Math.min(Math.max((db + 70) / 70, 0), 1) * 100}%`
  const timer = setInterval(() => {
    if (!meter.isConnected && meter.seen) return clearInterval(timer)
    meter.seen ||= meter.isConnected
    fill.style.width = share(micDb)
    mark.style.left = share(ducking.threshold)
    meter.classList.toggle('loud', micDb > ducking.threshold)
  }, 80)
  return meter
}

async function voiceView() {
  const { settings } = state
  const { ducking } = settings
  const active = await window.deck.voiceState()
  const remix = async () => {
    await flush()
    await updateMixer(settings, toast)
    render()
  }
  const check = (label, checked, onchange) => el('label', { className: 'check' },
    el('input', { type: 'checkbox', checked, onchange: e => onchange(e.target.checked) }), label)
  const sample = { text: 'Hello from PocketDeck' }

  return el('section', { className: 'page' },
    el('div', { className: 'card' },
      el('strong', { textContent: 'Voice effects' }),
      !settings.micDevice && el('p', { className: 'muted', textContent: 'Choose your real microphone under Settings first.' }),
      el('div', { className: 'row wrap' },
        button('Normal', () => chooseVoice(''), active ? '' : 'primary'),
        allVoices(settings).map(v => button(v.name, () => chooseVoice(v.id), v.id === active ? 'primary' : ''))),
      check('Hear myself (use headphones)', monitoring, on => { monitoring = on; remix() }),
      el('p', { className: 'muted', textContent: 'Others hear the effect when Discord or your game uses "CABLE Output" as its microphone. Pitch effects add a short delay.' })),
    el('div', { className: 'card' },
      el('strong', { textContent: 'Your own voices' }),
      settings.voice.presets.map(ownVoice),
      button('New voice', async () => {
        settings.voice.presets.push({ id: crypto.randomUUID(), name: `My voice ${settings.voice.presets.length + 1}`, ...voiceDefaults })
        await flush()
        render()
      })),
    el('div', { className: 'card' },
      el('strong', { textContent: 'Ducking' }),
      check('Turn other apps down while I talk', ducking.enabled, async on => {
        ducking.enabled = on
        await remix()
        window.deck.duck(false)
      }),
      voiceSlider('Turn them down by', ducking, 'amount', 10, 100, '%'),
      voiceSlider('Talking starts at', ducking, 'threshold', -60, -10, ' dB'),
      levelMeter(ducking),
      voiceSlider('Stay quiet after I stop', ducking, 'release', 200, 3000, ' ms'),
      field('Apps to leave alone (process names, separated by commas)', input(ducking, 'except', { placeholder: 'discord, spotify' })),
      el('p', { className: 'muted', textContent: 'The bar shows your microphone. Set "Talking starts at" just above your background noise. Soundboard sounds are not turned down.' })),
    el('div', { className: 'card' },
      el('strong', { textContent: 'Text to speech' }),
      ttsPicker(settings.tts, 'voice', 'Windows default'),
      voiceSlider('Speed', settings.tts, 'rate', -10, 10, ''),
      field('Try it', input(sample, 'text')),
      button('Speak', async () => {
        await flush()
        const failure = await window.deck.run({ type: 'speak', text: sample.text })
        if (failure) toast(failure)
      }, 'primary')))
}
