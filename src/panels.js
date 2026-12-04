function createPanels({ system, clipboard, search, keyboard }) {
  const size = bytes => bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`
  const found = new WeakMap()

  const kinds = {
    processes: {
      title: 'Process manager',
      async rows() {
        const list = await system.processes()
        return list.map(p => ({ id: p.name, title: p.name, detail: `${size(p.memory)} · ${p.title}`, actions: [['focus', 'Show'], ['close', 'Close'], ['kill', 'Force']] }))
      },
      confirm: (id, act) => act === 'close' ? `Close ${id}?` : act === 'kill' ? `Force close ${id}? Unsaved work is lost.` : null,
      async act(id, act) {
        if (act === 'focus') return system.window({ mode: 'focus', name: id })
        if (act === 'close') return system.closeApp(id)
        if (act === 'kill') return system.killApp(id)
        throw new Error('Unknown command')
      }
    },
    clipboard: {
      title: 'Clipboard history',
      async rows() {
        if (!clipboard.enabled()) throw new Error('Turn on clipboard history in the PocketDeck settings on your PC')
        return clipboard.list().map(i => ({ id: i.id, title: i.text.slice(0, 200), detail: '', actions: [['copy', 'Copy'], ['paste', 'Paste']] }))
      },
      confirm: () => null,
      async act(id, act) {
        clipboard.copy(id)
        if (act !== 'paste') return
        await new Promise(resolve => setTimeout(resolve, 150))
        keyboard.combo('ctrl+v')
      }
    },
    search: {
      title: 'Quick search',
      async rows(query, socket) {
        const results = await search.find(query)
        found.set(socket, results)
        return results.map((r, i) => ({ id: String(i), title: r.name, detail: r.kind === 'file' ? r.path : '', actions: [['open', 'Open']] }))
      },
      confirm(id, act, socket) {
        const item = found.get(socket)?.[Number(id)]
        return item && search.risky(item) ? `Run ${item.name}?` : null
      },
      async act(id, act, socket) {
        const item = found.get(socket)?.[Number(id)]
        if (!item) throw new Error('Search again')
        await search.open(item)
      }
    }
  }

  return { get: kind => Object.hasOwn(kinds, kind) ? kinds[kind] : null }
}

module.exports = { createPanels }
