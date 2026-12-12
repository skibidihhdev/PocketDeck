function createSoundKeys({ store, shortcuts, play, reserved }) {
  let registered = []

  const register = (hotkey, soundId) => {
    try {
      return shortcuts.register(hotkey, () => play(soundId))
    } catch {
      return false
    }
  }

  function sync() {
    registered.forEach(hotkey => shortcuts.unregister(hotkey))
    registered = []
    const failed = []
    for (const sound of store.data.sounds) {
      if (!sound.hotkey) continue
      if (register(sound.hotkey, sound.id)) registered.push(sound.hotkey)
      else failed.push(sound.hotkey)
    }
    return failed
  }

  function set(soundId, hotkey) {
    const sound = store.data.sounds.find(s => s.id === soundId)
    if (!sound) return 'Sound not found'
    const previous = sound.hotkey || ''
    if (hotkey) {
      if (reserved().includes(hotkey)) return 'PocketDeck already uses that shortcut'
      const owner = store.data.sounds.find(s => s !== sound && s.hotkey === hotkey)
      if (owner) return `"${owner.name}" already uses that shortcut`
    }
    store.setSoundHotkey(soundId, hotkey)
    if (!sync().includes(hotkey)) return ''
    store.setSoundHotkey(soundId, previous)
    sync()
    return 'Another program already uses that shortcut'
  }

  return { set, sync }
}

module.exports = { createSoundKeys }
