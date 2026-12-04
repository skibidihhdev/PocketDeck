const blockedAtStartup = ['shutdown', 'restart', 'logoff', 'sleep']

const endsSession = action => (action?.type === 'power' && blockedAtStartup.includes(action.command))
  || (action?.type === 'multi' && (action.steps || []).some(endsSession))

const pad = value => String(value).padStart(2, '0')
const day = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
const clock = date => `${pad(date.getHours())}:${pad(date.getMinutes())}`

function measure(text) {
  const value = parseFloat(text)
  if (!Number.isFinite(value)) return null
  return String(text).includes('TB') ? value * 1000 : value
}

function createRules({ store, system, readStats, run, onError = () => {}, now = () => new Date() }) {
  const memory = new Map()
  let busy = false
  let timer = null

  const active = () => store.data.rules.filter(r => r.enabled)
  const metricKey = trigger => trigger.metric === 'disk' ? `disk:${String(trigger.drive || 'C').toUpperCase()}` : trigger.metric

  const recall = rule => {
    const signature = JSON.stringify(rule.trigger)
    let state = memory.get(rule.id)
    if (state?.signature !== signature) {
      state = { signature, since: now().getTime() }
      memory.set(rule.id, state)
    }
    return state
  }

  async function fire(rule) {
    try {
      const delay = Math.min(Math.max(Number(rule.delay) || 0, 0), 600)
      if (delay) await new Promise(resolve => setTimeout(resolve, delay * 1000))
      if (store.data.rules.some(r => r.id === rule.id && r.enabled)) await run(rule.action)
    } catch (error) {
      onError(`${rule.name || 'Automation'}: ${error.message}`)
    }
  }

  const checks = {
    appstart(trigger, state, context) {
      if (!context.running || !context.name(trigger.app)) return false
      const open = context.running.includes(context.name(trigger.app))
      const fired = open && !state.open
      state.open = open
      return fired
    },
    appstop(trigger, state, context) {
      if (!context.running || !context.name(trigger.app)) return false
      const open = context.running.includes(context.name(trigger.app))
      const fired = !open && state.open === true
      state.open = open
      return fired
    },
    metric(trigger, state, context) {
      const value = measure(context.values[metricKey(trigger)])
      if (value === null) return false
      const limit = Number(trigger.value) || 0
      const below = trigger.direction === 'below'
      if (below ? value > limit + 3 : value < limit - 3) state.latched = false
      const met = below ? value < limit : value > limit
      state.hits = met ? (state.hits || 0) + 1 : 0
      const time = now().getTime()
      if (state.hits < 2 || state.latched || time - (state.last || 0) < 300000) return false
      state.latched = true
      state.last = time
      return true
    },
    time(trigger, state) {
      const date = now()
      const stamp = `${day(date)} ${clock(date)}`
      if (clock(date) !== trigger.time || !(trigger.days || []).includes(date.getDay()) || state.stamp === stamp) return false
      state.stamp = stamp
      return true
    },
    once(trigger, state, context, rule) {
      const due = new Date(`${trigger.date}T${trigger.time}`).getTime()
      const late = now().getTime() - due
      const stamp = `${trigger.date} ${trigger.time}`
      if (!(late >= 0 && late < 43200000) || store.data.ruleLog[rule.id] === stamp) return false
      store.data.ruleLog[rule.id] = stamp
      store.save()
      return true
    },
    interval(trigger, state) {
      const every = Math.max(Number(trigger.minutes) || 0, 1) * 60000
      if (now().getTime() - state.since < every) return false
      state.since = now().getTime()
      return true
    }
  }

  async function tick() {
    if (busy) return
    busy = true
    try {
      const rules = active()
      for (const id of memory.keys()) if (!rules.some(r => r.id === id)) memory.delete(id)
      const name = value => {
        try { return system.name(value) } catch { return null }
      }
      const apps = [...new Set(rules.filter(r => r.trigger.type.startsWith('app')).map(r => name(r.trigger.app)).filter(Boolean))]
      const keys = rules.filter(r => r.trigger.type === 'metric').map(r => metricKey(r.trigger))
      const [running, values] = await Promise.all([
        apps.length ? system.running(apps).catch(() => null) : null,
        keys.length ? readStats(keys).catch(() => ({})) : {}
      ])
      for (const rule of rules) {
        const check = checks[rule.trigger.type]
        if (check?.(rule.trigger, recall(rule), { running, values, name }, rule)) fire(rule)
      }
    } finally {
      busy = false
    }
  }

  return {
    tick,
    startup: () => Promise.all(active().filter(r => r.trigger.type === 'startup' && !endsSession(r.action)).map(fire)),
    start(interval = 5000) {
      this.startup()
      timer = setInterval(tick, interval)
      timer.unref?.()
    },
    close: () => clearInterval(timer)
  }
}

module.exports = { createRules }
