const fs = require('fs')
const path = require('path')

const runnable = /\.(desktop|sh|command|app|appimage|exe|com|bat|cmd|ps1|vbs|vbe|js|jse|wsf|wsh|msi|msc|scr|pif|reg|hta|cpl|jar|lnk|url)$/i
const skipped = /^(\.|node_modules$|\$|appdata$)/i
const limit = 30000

async function walk(root, depth, keep, found) {
  let entries
  try { entries = await fs.promises.readdir(root, { withFileTypes: true }) } catch { return }
  for (const entry of entries) {
    if (found.length >= limit) return
    if (skipped.test(entry.name)) continue
    const full = path.join(root, entry.name)
    if (entry.isDirectory() && /\.app$/i.test(entry.name) && keep(entry.name)) {
      found.push({ name: entry.name, path: full })
    } else if (entry.isDirectory()) {
      if (depth > 0) await walk(full, depth - 1, keep, found)
    } else if (entry.isFile() && keep(entry.name)) {
      found.push({ name: entry.name, path: full })
    }
  }
}

function createSearch({ store, appFolders, fileFolders, openFile, openUrl, maxAge = 300000 }) {
  let index = null
  let built = 0
  let building = null

  async function build() {
    const apps = []
    const files = []
    for (const folder of appFolders) await walk(folder, 4, name => /\.(lnk|url|desktop|app)$/i.test(name) && !/uninstall|deinstall/i.test(name), apps)
    for (const folder of fileFolders) await walk(folder, 4, name => !/\.(lnk|ini|tmp|desktop)$/i.test(name) && !/\.app$/i.test(name), files)
    index = [
      ...apps.map(a => ({ kind: 'app', name: path.parse(a.name).name, path: a.path })),
      ...files.map(f => ({ kind: 'file', name: f.name, path: f.path }))
    ]
    built = Date.now()
  }

  const ready = () => {
    if (index && Date.now() - built < maxAge) return Promise.resolve()
    building ??= build().finally(() => { building = null })
    return index ? Promise.resolve() : building
  }

  function website(query) {
    if (/^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(query) && !index.some(i => i.name.toLowerCase() === query.toLowerCase())) {
      return { kind: 'web', name: `Open ${query}`, url: /^https?:/i.test(query) ? query : `https://${query}` }
    }
    return null
  }

  return {
    async find(text) {
      const query = String(text || '').trim().slice(0, 100)
      if (!query) return []
      await ready()
      const words = query.toLowerCase().split(/\s+/)
      const rank = item => (item.name.toLowerCase().startsWith(words[0]) ? 0 : 2) + (item.kind === 'app' ? 0 : 1)
      const matches = index
        .filter(item => words.every(w => item.name.toLowerCase().includes(w)))
        .sort((a, b) => rank(a) - rank(b) || a.name.length - b.name.length)
        .slice(0, 20)
      const web = { kind: 'web', name: `Search the web for "${query}"`, url: store.data.settings.search.engine + encodeURIComponent(query) }
      return [...matches, website(query), web].filter(Boolean)
    },
    risky: item => item.kind === 'file' && runnable.test(item.path),
    async open(item) {
      if (item.kind === 'web') return openUrl(item.url)
      return openFile(item.path)
    }
  }
}

module.exports = { createSearch }
