const names = page => String(page.app || '').split(',').map(n => n.trim().toLowerCase().replace(/\.exe$/, '')).filter(Boolean)

function createGames({ store, system, wanted, show, interval = 1000 }) {
  let current = null
  let pending = null
  let busy = false
  let timer = null

  const set = pageId => {
    if (pageId === current) return
    current = pageId
    show(pageId)
  }

  async function check() {
    if (busy) return
    const pages = store.data.pages.filter(p => names(p).length)
    if (!pages.length || !wanted()) {
      pending = null
      return set(null)
    }
    busy = true
    try {
      const front = await system.front()
      const match = front && pages.find(p => names(p).includes(front))
      const next = match ? match.id : null
      if (next === pending) set(next)
      pending = next
    } catch {
    } finally {
      busy = false
    }
  }

  return {
    check,
    start() { timer ||= setInterval(check, interval) },
    close() {
      clearInterval(timer)
      timer = null
    }
  }
}

module.exports = { createGames }
