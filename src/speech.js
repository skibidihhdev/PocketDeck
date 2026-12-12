const os = require('os')
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

function createSpeech({ store, system, play, folder = os.tmpdir() }) {
  async function say({ text, voice, rate } = {}) {
    const words = String(text || '').trim().slice(0, 500)
    if (!words) throw new Error('Enter some text to say')
    const settings = store.data.settings.tts
    const speed = Number(rate ?? settings.rate) || 0
    const file = path.join(folder, `pocketdeck-speech-${crypto.randomUUID()}.wav`)
    try {
      await system.speak({ text: words, voice: voice || settings.voice || '', rate: Math.round(Math.min(Math.max(speed, -10), 10)), path: file })
      play(await fs.promises.readFile(file))
    } finally {
      await fs.promises.rm(file, { force: true })
    }
  }

  return { say }
}

module.exports = { createSpeech }
