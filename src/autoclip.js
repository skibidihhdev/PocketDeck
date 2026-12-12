const windowMs = 10000
const historyMs = 130000
const warmupMs = 30000

function createAutoClip({ store, save, notify = () => {}, now = () => Date.now(), later = (fn, ms) => setTimeout(fn, ms) }) {
  let times = []
  let since = 0
  let readyAt = 0
  let pending = false

  const config = () => store.data.settings.autoclip

  function trigger(reason) {
    if (!config().enabled || pending || now() < readyAt) return false
    pending = true
    const delay = Math.min(Math.max(Number(config().delay) || 0, 0), 60) * 1000
    later(async () => {
      pending = false
      readyAt = now() + Math.max(Number(config().cooldown) || 90, 15) * 1000
      try {
        await save()
        notify(`Auto clip: ${reason}`)
      } catch (error) {
        notify(`Auto clip failed: ${error.message}`)
      }
    }, delay)
    return true
  }

  return {
    event(type) {
      if (config().events[type]) return trigger({ raid: 'raid', sub: 'new sub', follow: 'new follower' }[type] || type)
      return false
    },
    message({ at } = {}) {
      const current = now()
      const stamp = Math.min(at || current, current)
      if (!since || current - (times.at(-1) || current) > historyMs) since = current
      times.push(stamp)
      times = times.filter(t => current - t < historyMs)
      if (!config().chatSpike || current - since < warmupMs) return false
      const recent = times.filter(t => current - t < windowMs).length
      const older = times.length - recent
      const span = Math.min(current - since, historyMs) - windowMs
      const usual = older / (span / windowMs)
      const minimum = Math.max(Number(config().minimum) || 15, 3)
      if (recent < minimum || recent < usual * Math.max(Number(config().factor) || 3, 1.5)) return false
      return trigger('chat is going fast')
    },
    reset() {
      times = []
      since = 0
    }
  }
}

module.exports = { createAutoClip }
