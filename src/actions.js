const { obsRequest } = require('./obs')

const needsConfirm = action => {
  if (action?.type === 'power') return action.command !== 'lock'
  if (action?.type === 'app') return ['close', 'kill'].includes(action.command)
  return action?.type === 'multi' && (action.steps || []).some(needsConfirm)
}

const placements = {
  left: [0, 0, 0.5, 1], right: [0.5, 0, 0.5, 1], top: [0, 0, 1, 0.5], bottom: [0, 0.5, 1, 0.5],
  topleft: [0, 0, 0.5, 0.5], topright: [0.5, 0, 0.5, 0.5], bottomleft: [0, 0.5, 0.5, 0.5], bottomright: [0.5, 0.5, 0.5, 0.5],
  center: [0.15, 0.1, 0.7, 0.8]
}
const shortcuts = { nextscreen: 'win+shift+right', desktop: 'win+d' }

const wait = (ms, signal) => new Promise(resolve => {
  if (signal?.aborted) return resolve()
  const done = () => {
    clearTimeout(timer)
    signal?.removeEventListener('abort', done)
    resolve()
  }
  const timer = setTimeout(done, ms)
  signal?.addEventListener('abort', done)
})

const within = (value, min, max) => Math.min(Math.max(Number(value) || 0, min), max)

function createActions({ store, notify, showPage, onLoops = () => {}, onMic = () => {}, clips, onError = () => {}, timers = { run: () => {} }, info = { check: async () => {} }, system, takeScreenshot, discord, keyboard, openTarget, playSound, stopSounds, voice, speech, spotify }) {
  const loops = new Map()
  const changed = () => onLoops([...loops.keys()])

  const stopAll = () => loops.forEach(controller => controller.abort())

  async function holds(step) {
    const running = await system.running([step.app])
    return step.check === 'notrunning' ? !running.length : running.length > 0
  }

  async function sequence(action, signal) {
    const total = action.mode === 'toggle' ? Infinity : within(action.repeat || 1, 1, 1000)
    for (let round = 0; round < total && !signal.aborted; round++) {
      if (round) await wait(within(action.gap ?? 500, 100, 600000), signal)
      for (const step of action.steps || []) {
        if (signal.aborted) return
        if (step.type === 'multi') continue
        if (step.type === 'onlyif') {
          if (!await holds(step)) break
        } else if (step.type === 'delay') {
          await wait(within(step.ms, 0, 600000), signal)
        } else {
          await run(step)
          await wait(step.type === 'hold' ? within(step.ms, 30, 10000) + 80 : 80, signal)
        }
      }
    }
  }

  async function macro(action) {
    if (!action.steps?.length) return
    const key = action.id || JSON.stringify(action)
    if (loops.has(key)) return loops.get(key).abort()
    const controller = new AbortController()
    loops.set(key, controller)
    changed()
    const job = sequence(action, controller.signal).finally(() => {
      loops.delete(key)
      changed()
    })
    if (action.mode !== 'toggle') return job
    job.catch(error => onError(error.message))
  }

  const handlers = {
    none: () => {},
    stat: () => {},
    open: a => openTarget(a.target),
    hotkey: a => keyboard.combo(a.keys),
    text: a => keyboard.text(a.text),
    media: a => keyboard.combo(a.key),
    delay: a => wait(within(a.ms, 0, 60000)),
    hold: a => keyboard.hold(a.keys, a.ms),
    mouse: a => keyboard.mouse(a),
    stopmacros: () => stopAll(),
    onlyif: () => {},
    notify: a => notify(String(a.message || 'Reminder').slice(0, 300)),
    page: a => {
      if (!store.data.pages.some(p => p.id === a.pageId)) throw new Error('Page not found')
      return showPage(a.pageId)
    },
    sound: a => {
      const sound = store.data.sounds.find(s => s.id === a.soundId)
      if (!sound) throw new Error('Sound not found')
      return playSound(sound)
    },
    stopsounds: () => stopSounds(),
    voice: a => voice.toggle(a.preset),
    speak: a => speech.say(a),
    tts: () => {},
    spotify: a => spotify.run(a),
    chat: () => {},
    obsview: () => {},
    discord: a => discord.run(a),
    mixer: () => {},
    folder: () => {},
    timer: a => timers.run(a, a.command === 'reset' ? 'reset' : 'toggle'),
    weather: a => info.check(a),
    status: a => info.check(a),
    slider: () => {},
    mic: async a => {
      const mode = ['on', 'off'].includes(a.command) ? a.command : 'toggle'
      await system.micSet(mode, a.scope === 'voice')
      onMic()
    },
    clip: a => clips.run(a),
    processes: () => {},
    clipboard: () => {},
    search: () => {},
    app: async a => {
      if (a.command === 'start') return openTarget(a.path)
      if (a.command === 'close') return system.closeApp(a.name)
      if (a.command === 'kill') return system.killApp(a.name)
      const running = await system.running([a.name])
      return running.length ? system.window({ mode: 'focus', name: a.name }) : openTarget(a.path)
    },
    window: a => {
      if (Object.hasOwn(shortcuts, a.command)) return keyboard.combo(shortcuts[a.command])
      const name = a.app || ''
      if (['maximize', 'minimize', 'restore', 'focus'].includes(a.command)) return system.window({ mode: a.command, name })
      const share = value => Math.min(Math.max(Number(value) || 0, 0), 100) / 100
      const area = a.command === 'custom' ? [share(a.x), share(a.y), share(a.w) || 0.5, share(a.h) || 0.5] : placements[a.command]
      if (!area) throw new Error('Unknown window command')
      const [x, y, width, height] = area
      return system.window({ mode: 'place', name, x, y, width, height })
    },
    power: a => system.power(a.command),
    screenshot: a => takeScreenshot(a),
    volume: a => {
      const name = a.app || 'master'
      if (a.command === 'mute') return system.audioSet({ name, mute: 'toggle' })
      if (a.command === 'set') return system.audioSet({ name, volume: Math.min(Math.max(Number(a.level) || 0, 0), 100) })
      const step = Math.min(Math.max(Number(a.step) || 5, 1), 100)
      return system.audioSet({ name, delta: a.command === 'down' ? -step : step })
    },
    obs: a => {
      const config = store.data.settings.obs
      if (a.command === 'scene') return obsRequest(config, 'SetCurrentProgramScene', { sceneName: a.name })
      if (a.command === 'mute') return obsRequest(config, 'ToggleInputMute', { inputName: a.name })
      if (a.command === 'record') return obsRequest(config, 'ToggleRecord')
      if (a.command === 'stream') return obsRequest(config, 'ToggleStream')
      throw new Error('Unknown OBS command')
    },
    multi: macro
  }

  async function run(action) {
    const handler = handlers[action?.type]
    if (!handler) throw new Error('Unknown action')
    await handler(action)
  }

  return { run, stopAll }
}

module.exports = { createActions, needsConfirm }
