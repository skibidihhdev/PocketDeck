const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const id = () => crypto.randomUUID()

const defaults = () => ({
  port: 8765,
  settings: {
    startWithWindows: false,
    minimizeToTray: true,
    soundDevice: '',
    micDevice: '',
    volume: 80,
    clipboard: { enabled: false },
    clip: { enabled: true, length: 60, monitor: '', height: 1080, fps: 60, bitrate: 20, hardware: true, pcSound: true, pcVolume: 100, mic: true, micVolume: 100, micDevice: '', folder: '', hotkey: '', notify: true },
    search: { engine: 'https://www.google.com/search?q=' },
    monitor: { pingHost: '8.8.8.8' },
    discord: { clientId: '', clientSecret: '' },
    obs: { host: '127.0.0.1', port: 4455, password: '' }
  },
  pages: [{
    id: id(),
    name: 'Main',
    rows: 3,
    cols: 5,
    buttons: {
      '0:0': { label: 'Play', icon: '⏯️', color: '#1c1c22', action: { type: 'media', key: 'playpause' } },
      '0:1': { label: 'Mute', icon: '🔇', color: '#1c1c22', action: { type: 'media', key: 'mute' } },
      '0:2': { label: 'CPU', icon: '', color: '#1c1c22', action: { type: 'stat', stat: 'cpu' } },
      '0:3': { label: 'RAM', icon: '', color: '#1c1c22', action: { type: 'stat', stat: 'ram' } }
    }
  }],
  sounds: [],
  library: [],
  rules: [],
  ruleLog: {},
  devices: []
})

function createStore(dir) {
  const file = path.join(dir, 'config.json')
  const soundDir = path.join(dir, 'sounds')
  fs.mkdirSync(soundDir, { recursive: true })

  let data = defaults()
  if (fs.existsSync(file)) {
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
      data = { ...data, ...saved, settings: { ...data.settings, ...saved.settings } }
    } catch {
      fs.copyFileSync(file, `${file}.broken`)
    }
  }

  const save = () => {
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2))
    fs.renameSync(`${file}.tmp`, file)
  }

  save()

  return {
    get data() { return data },
    save,
    soundPath: sound => path.join(soundDir, sound.file),
    addSound(source) {
      const soundId = id()
      const sound = { id: soundId, name: path.parse(source).name, file: soundId + path.extname(source).toLowerCase() }
      fs.copyFileSync(source, path.join(soundDir, sound.file))
      data.sounds.push(sound)
      save()
      return sound
    },
    setSoundVolume(soundId, volume) {
      const sound = data.sounds.find(s => s.id === soundId)
      if (!sound || !Number.isFinite(volume)) return
      sound.volume = Math.round(Math.min(Math.max(volume, 0), 300))
      save()
    },
    removeSound(soundId) {
      const sound = data.sounds.find(s => s.id === soundId)
      if (!sound) return
      fs.rmSync(path.join(soundDir, sound.file), { force: true })
      data.sounds = data.sounds.filter(s => s !== sound)
      save()
    }
  }
}

module.exports = { createStore }
