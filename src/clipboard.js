function createClipboardHistory({ store, read, write, onChange = () => {}, interval = 1000 }) {
  let items = []
  let last = null
  let counter = 0

  const enabled = () => Boolean(store.data.settings.clipboard.enabled)

  function check() {
    if (!enabled()) {
      last = null
      if (items.length) clear()
      return
    }
    const text = read()
    if (last === null) {
      last = text
      return
    }
    if (text === last) return
    last = text
    if (!text.trim() || text.length > 10000) return
    items = [{ id: String(++counter), text }, ...items.filter(i => i.text !== text)].slice(0, 25)
    onChange()
  }

  function clear() {
    items = []
    onChange()
  }

  const timer = setInterval(check, interval)
  timer.unref?.()

  return {
    enabled,
    check,
    clear,
    list: () => enabled() ? items : [],
    copy(id) {
      const item = enabled() && items.find(i => i.id === id)
      if (!item) throw new Error('That text is no longer in the history')
      write(item.text)
    },
    close: () => clearInterval(timer)
  }
}

module.exports = { createClipboardHistory }
