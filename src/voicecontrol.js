const { findVoice } = require('./voices')

function createVoiceControl({ store, onChange }) {
  let active = ''
  let ready = false

  function change(id) {
    active = id
    onChange(id)
  }

  function set(id) {
    if (!id || id === 'off') return change('')
    if (!findVoice(store.data.settings, id)) throw new Error('That voice no longer exists')
    if (!ready) throw new Error('Choose your real microphone in Settings and set up the PocketDeck microphone first')
    change(id)
  }

  return {
    active: () => active,
    set,
    toggle: id => set(id === active ? '' : id),
    setReady(value) {
      ready = Boolean(value)
      if (!ready && active) change('')
    },
    sync() {
      if (active && !findVoice(store.data.settings, active)) change('')
    }
  }
}

module.exports = { createVoiceControl }
