const idOf = action => action.id || JSON.stringify(action)

const minutes = (value, fallback) => Math.min(Math.max(Number(value) || fallback, 0.05), 1440)
const pad = n => String(n).padStart(2, '0')

function clock(ms) {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  return h ? `${h}:${pad(m)}:${pad(total % 60)}` : `${pad(m)}:${pad(total % 60)}`
}

const digits = { s: 0, cs: 2, ms: 3 }
const precisionOf = action => Object.hasOwn(digits, action.precision) ? action.precision : 'ms'

function stopwatchText(ms, precision) {
  const places = digits[precision] ?? 3
  const total = Math.max(0, Math.floor(ms))
  const base = clock(total - (total % 1000))
  return places ? `${base}.${String(total % 1000).padStart(3, '0').slice(0, places)}` : base
}

function createTimers({ notify = () => {}, play = () => {}, onChange = () => {} } = {}) {
  const states = new Map()
  let ticker = null

  const length = (action, phase) => {
    if (action.mode === 'pomodoro') return minutes(phase === 'rest' ? action.rest : action.work, phase === 'rest' ? 5 : 25) * 60000
    return minutes(action.minutes, 5) * 60000
  }

  const elapsed = (state, now) => state.base + (state.status === 'running' ? now - state.started : 0)

  function view(action, now = Date.now()) {
    const state = states.get(idOf(action))
    const phase = state?.phase || 'work'
    const status = state?.status || 'idle'
    if (status === 'done') return { text: 'Done', status, phase }
    const used = state ? elapsed(state, now) : 0
    if (action.mode === 'stopwatch') {
      const precision = precisionOf(action)
      return { text: stopwatchText(used, precision), status, phase, ms: used, precision }
    }
    const text = clock(Math.ceil((length(action, phase) - used) / 1000) * 1000)
    return { text: phase === 'rest' && action.mode === 'pomodoro' ? `☕ ${text}` : text, status, phase }
  }

  const label = action => String(action.name || 'Timer').slice(0, 40)

  function finish(action, state, now) {
    if (action.mode === 'pomodoro') {
      state.phase = state.phase === 'work' ? 'rest' : 'work'
      state.base = 0
      state.started = now
      notify(state.phase === 'rest' ? `${label(action)}: time for a break` : `${label(action)}: back to work`)
    } else {
      state.status = 'done'
      notify(`${label(action)} finished`)
    }
    if (action.soundId) Promise.resolve(play(action.soundId)).catch(() => {})
  }

  function tick() {
    const now = Date.now()
    let active = false
    for (const state of states.values()) {
      if (state.status !== 'running') continue
      active = true
      if (state.action.mode !== 'stopwatch' && elapsed(state, now) >= length(state.action, state.phase)) {
        finish(state.action, state, now)
        active = state.status === 'running' || active
      }
    }
    onChange()
    if (!active && ticker) {
      clearInterval(ticker)
      ticker = null
    }
  }

  function run(action, command = 'toggle') {
    const id = idOf(action)
    const now = Date.now()
    const state = states.get(id)
    if (command === 'reset') {
      states.delete(id)
    } else if (!state || ['idle', 'done'].includes(state.status)) {
      states.set(id, { action, status: 'running', phase: 'work', started: now, base: 0 })
    } else if (state.status === 'running') {
      state.base = elapsed(state, now)
      state.status = 'paused'
    } else {
      state.started = now
      state.status = 'running'
    }
    const next = states.get(id)
    if (next) next.action = action
    if (next?.status === 'running' && !ticker) {
      ticker = setInterval(tick, 1000)
      ticker.unref?.()
    }
    onChange()
  }

  return {
    run,
    view,
    snapshot: actions => Object.fromEntries(actions.map(action => [idOf(action), view(action)])),
    stop() {
      clearInterval(ticker)
      ticker = null
    }
  }
}

module.exports = { createTimers, idOf, clock, stopwatchText }
