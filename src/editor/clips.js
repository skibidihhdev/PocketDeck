const clipLengths = [15, 30, 60, 90, 120, 180, 300]
const clipHeights = [[0, 'Same as the monitor'], [1440, '1440p'], [1080, '1080p'], [720, '720p']]
const clipRates = [[8, 'Low, 8 Mbps'], [15, 'Medium, 15 Mbps'], [20, 'Good, 20 Mbps'], [30, 'High, 30 Mbps'], [50, 'Very high, 50 Mbps']]
const clipHotkeys = [['', 'Off'], ['F8', 'F8'], ['F9', 'F9'], ['Alt+F9', 'Alt + F9'], ['Control+Alt+C', 'Ctrl + Alt + C'], ['Control+Shift+F8', 'Ctrl + Shift + F8']]

const lengthName = seconds => seconds < 120 ? `${seconds} seconds` : `${seconds / 60} minutes`

function clipStatusText(info) {
  if (info.state === 'recording') return `Ready to clip. ${info.message}`
  if (info.state === 'starting') return 'Starting…'
  if (info.state === 'error') return `Not recording: ${info.message}. Trying again shortly.`
  return 'Clipping is turned off.'
}

function clipActionFields(action) {
  const command = field('Command', select([['save', 'Save a clip'], ['toggle', 'Turn clipping on / off'], ['on', 'Turn clipping on'], ['off', 'Turn clipping off']], action.command, v => { action.command = v; save(); render() }))
  if (action.command !== 'save') return [command, el('p', { className: 'muted', textContent: 'The key turns red while PocketDeck is recording.' })]
  return [
    command,
    field('Length', select([[0, 'As set in the Clips tab'], ...clipLengths.map(s => [s, `Last ${lengthName(s)}`])], action.seconds || 0, v => { action.seconds = Number(v); save() })),
    el('p', { className: 'muted', textContent: 'A button cannot save more than the length set in the Clips tab.' })
  ]
}

async function clipsView() {
  const { clip } = state.settings
  const [info, { inputs }] = await Promise.all([window.deck.clipInfo(), listDevices()])
  const choose = (label, key, choices, number = true) => {
    const known = choices.some(([v]) => String(v) === String(clip[key]))
    return field(label, select(known ? choices : [...choices, [clip[key], String(clip[key])]], clip[key], v => { clip[key] = number ? Number(v) : v; save(); render() }))
  }
  const check = (label, key) => el('label', { className: 'check' },
    el('input', { type: 'checkbox', checked: clip[key], onchange: e => { clip[key] = e.target.checked; save(); render() } }), label)
  const volume = (label, key) => {
    const text = el('span', { textContent: `${label}: ${clip[key]}%` })
    return el('label', { className: 'field' }, text, el('input', {
      type: 'range', min: 0, max: 200, step: 5, value: clip[key],
      oninput: e => { text.textContent = `${label}: ${e.target.value}%` },
      onchange: e => { clip[key] = Number(e.target.value); save() }
    }))
  }
  const megabytes = Math.round(clip.length * clip.bitrate / 8)

  return el('section', { className: 'page' },
    el('div', { className: 'card' },
      check('Keep recording in the background so clips can be saved', 'enabled'),
      el('p', { id: 'clipstatus', className: 'muted', textContent: clipStatusText(info) }),
      el('div', { className: 'row' },
        button('Save a clip now', async () => {
          await flush()
          const failure = await window.deck.clipSave()
          if (failure) toast(failure)
          else render()
        }, 'primary'),
        button('Open clips folder', () => window.deck.clipFolder()),
        info.last && button('Show last clip', () => window.deck.clipShow()))),
    el('div', { className: 'card' },
      el('strong', { textContent: 'Video' }),
      choose('Clip length', 'length', clipLengths.map(s => [s, lengthName(s)])),
      choose('Monitor', 'monitor', info.monitors.map(m => [m.id, m.label]), false),
      choose('Resolution', 'height', clipHeights),
      choose('Frames per second', 'fps', [[30, '30'], [60, '60'], [120, '120']]),
      choose('Quality', 'bitrate', clipRates),
      check('Use the graphics card to encode', 'hardware'),
      el('p', { className: 'muted', textContent: `A full clip is about ${megabytes} MB, and the same amount of RAM is used while recording. Changing video or sound settings starts the recording over.` })),
    el('div', { className: 'card' },
      el('strong', { textContent: 'Sound' }),
      check('Record PC sound', 'pcSound'),
      clip.pcSound && volume('PC sound volume', 'pcVolume'),
      check('Record my microphone', 'mic'),
      clip.mic && choose('Microphone', 'micDevice', [['', 'Same as the soundboard, or the Windows default'], ...inputs.map((d, i) => [d.deviceId, d.label || `Microphone ${i + 1}`])], false),
      clip.mic && volume('Microphone volume', 'micVolume')),
    el('div', { className: 'card' },
      el('strong', { textContent: 'Saving' }),
      el('p', { className: 'muted', textContent: info.folder }),
      el('div', { className: 'row' },
        button('Choose folder', async () => {
          const folder = await window.deck.clipPickFolder()
          if (!folder) return
          clip.folder = folder
          await flush()
          render()
        }),
        clip.folder && button('Use default folder', async () => { clip.folder = ''; await flush(); render() })),
      choose('Keyboard shortcut to save a clip', 'hotkey', clipHotkeys, false),
      check('Show a Windows notification when a clip is saved', 'notify')),
    await savedClipsCard())
}

function clipChanged(info) {
  state.settings.clip.enabled = info.enabled
  const line = document.getElementById('clipstatus')
  if (!line) return
  line.textContent = clipStatusText(info)
  const box = line.parentElement.querySelector('input')
  box.checked = info.enabled
}

async function savedClipsCard() {
  const clips = await window.deck.clipList()
  const holder = el('div')
  const when = time => new Date(time).toLocaleString()

  const edit = clip => {
    const video = el('video', { src: clip.url, controls: true, className: 'trimmer' })
    const range = { from: 0, to: 0 }
    let stopAt = 0
    const label = el('p', { className: 'muted' })
    const show = () => { label.textContent = `Keep ${range.from.toFixed(1)} s to ${range.to.toFixed(1)} s (${Math.max(range.to - range.from, 0).toFixed(1)} s)` }
    const slider = key => {
      const node = el('input', { type: 'range', min: 0, step: 0.1, value: 0 })
      node.oninput = () => {
        range[key] = Number(node.value)
        stopAt = 0
        video.pause()
        video.currentTime = range[key]
        show()
      }
      return node
    }
    const from = slider('from')
    const to = slider('to')
    video.onloadedmetadata = () => {
      from.max = to.max = video.duration
      to.value = range.to = video.duration
      show()
    }
    video.ontimeupdate = () => {
      if (stopAt && video.currentTime >= stopAt) {
        stopAt = 0
        video.pause()
      }
    }
    holder.replaceChildren(el('div', { className: 'step' },
      el('strong', { textContent: clip.name }),
      video,
      field('Start', from),
      field('End', to),
      label,
      el('div', { className: 'row' },
        button('Play selection', () => {
          video.currentTime = range.from
          stopAt = range.to
          video.play()
        }),
        button('Save trimmed copy', async () => {
          const result = await window.deck.clipTrim(clip.name, range.from, range.to)
          if (result.error) return toast(result.error)
          toast(`Saved ${result.name}`)
          render()
        }, 'primary'),
        button('Close', () => holder.replaceChildren())),
      el('p', { className: 'muted', textContent: 'The start moves back to the nearest key frame, so a trimmed clip can begin up to 2 seconds early. The original is kept.' })))
    holder.scrollIntoView({ block: 'nearest' })
  }

  return el('div', { className: 'card' },
    el('strong', { textContent: 'Saved clips' }),
    holder,
    clips.length
      ? clips.map(clip => el('div', { className: 'item' },
          el('span', { textContent: `${clip.name} · ${Math.round(clip.size / 1e6)} MB`, title: when(clip.time) }),
          button('Trim', () => edit(clip)),
          button('Show', () => window.deck.clipReveal(clip.name))))
      : el('p', { className: 'muted', textContent: 'No clips yet.' }))
}
