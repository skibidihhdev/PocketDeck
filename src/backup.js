const fs = require('fs')
const crypto = require('crypto')
const { sniff } = require('./soundio')

const maxFile = 400 * 1024 * 1024
const maxSound = 30 * 1024 * 1024
const maxImage = 30 * 1024 * 1024
const secrets = [['obs', 'password'], ['discord', 'clientSecret'], ['youtube', 'apiKey']]

const object = value => value && typeof value === 'object' && !Array.isArray(value)
const safeId = value => typeof value === 'string' && /^[\w-]{1,64}$/.test(value)
const within = (value, low, high, fallback) => Number.isFinite(Number(value)) ? Math.min(Math.max(Math.round(Number(value)), low), high) : fallback

function sniffImage(bytes) {
  if (bytes.length < 12) return null
  const text = (a, b) => bytes.subarray(a, b).toString('latin1')
  if (bytes.readUInt32BE(0) === 0x89504e47) return 'png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg'
  if (text(0, 4) === 'GIF8') return 'gif'
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'webp'
  return null
}

function eachAction(action, visit) {
  if (!object(action)) return
  visit(action)
  if (Array.isArray(action.steps)) action.steps.forEach(step => eachAction(step, visit))
}

const buttonActions = (page, visit) => Object.values(page.buttons || {}).forEach(b =>
  [b.action, b.holdAction, b.doubleAction, b.offAction].forEach(a => eachAction(a, step => visit(step, b))))

const pictures = page => [page.background, ...Object.values(page.buttons || {}).map(b => b.picture)].filter(Boolean)

const risky = {
  open: a => `opens ${a.target}`,
  text: a => `types "${a.text}"`,
  hotkey: a => `presses ${a.keys}`,
  hold: a => `holds ${a.keys}`,
  mouse: () => 'controls the mouse',
  power: a => `power: ${a.command}`,
  app: a => `${a.command === 'kill' ? 'force closes' : a.command === 'close' ? 'closes' : 'starts'} ${a.path || a.name}`,
  status: a => a.check === 'website' ? `checks the website ${a.url}` : `reads the file ${a.path}`
}

function describe(pages) {
  const lines = []
  for (const page of pages) {
    buttonActions(page, (action, button) => {
      if (Object.hasOwn(risky, action.type)) lines.push(`${button.label || 'Unnamed key'}: ${risky[action.type](action)}`.slice(0, 120))
    })
  }
  return [...new Set(lines)]
}

function withFolders(all, first) {
  const found = new Map([[first.id, first]])
  const queue = [first]
  while (queue.length) {
    buttonActions(queue.shift(), action => {
      if (action.type !== 'folder') return
      const page = all.find(p => p.id === action.target)
      if (page && !found.has(page.id)) {
        found.set(page.id, page)
        queue.push(page)
      }
    })
  }
  return [...found.values()]
}

function cleanPage(page) {
  if (!object(page) || !safeId(page.id) || !object(page.buttons)) return null
  const buttons = Object.fromEntries(Object.entries(page.buttons)
    .filter(([slot, b]) => /^\d{1,2}:\d{1,2}$/.test(slot) && object(b) && object(b.action) && typeof b.action.type === 'string'))
  return { ...page, name: String(page.name || '').slice(0, 60), rows: within(page.rows, 1, 6, 3), cols: within(page.cols, 1, 8, 5), buttons }
}

function createBackup({ store, images, now = () => new Date() }) {
  const read = file => {
    try { return fs.readFileSync(file).toString('base64') } catch { return null }
  }

  const packSounds = list => list.map(s => ({ ...s, file: undefined, data: read(store.soundPath(s)) })).filter(s => s.data !== null)
  const packImages = list => list.map(i => ({ id: i.id, name: i.name, data: read(images.path(i)) })).filter(i => i.data !== null)

  function share(pages) {
    const soundIds = new Set()
    const imageIds = new Set()
    for (const page of pages) {
      pictures(page).forEach(p => imageIds.add(p.id))
      buttonActions(page, action => action.soundId && soundIds.add(action.soundId))
    }
    return {
      format: 'pocketdeck-share',
      version: 1,
      pages,
      sounds: packSounds(store.data.sounds.filter(s => soundIds.has(s.id))).map(({ hotkey, ...s }) => s),
      images: packImages(store.data.library.filter(i => imageIds.has(i.id)))
    }
  }

  function parse(text, format) {
    let file
    try { file = JSON.parse(text) } catch { throw new Error('That file could not be read') }
    if (file?.format !== format || file.version !== 1 || !Array.isArray(file.pages)) {
      if (file?.format === 'pocketdeck-backup') throw new Error('That is a full backup, use Restore')
      if (file?.format === 'pocketdeck-share') throw new Error('That is a shared page file, use Import')
      throw new Error(format === 'pocketdeck-backup' ? 'That file is not a PocketDeck backup' : 'That file is not a shared PocketDeck page')
    }
    const pages = file.pages.slice(0, 200).map(cleanPage).filter(Boolean)
    if (!pages.length) throw new Error('That file has no pages')
    const media = (list, max, detect) => (Array.isArray(list) ? list : []).slice(0, 1000).flatMap(entry => {
      if (!object(entry) || !safeId(entry.id)) return []
      const bytes = Buffer.from(String(entry.data || ''), 'base64')
      const extension = bytes.length <= max && detect(bytes)
      return extension ? [{ entry, bytes, extension }] : []
    })
    return { file, pages, sounds: media(file.sounds, maxSound, sniff), images: media(file.images, maxImage, sniffImage) }
  }

  const writeSound = ({ entry, bytes, extension }, id) => {
    const sound = { id, name: String(entry.name || 'Sound').slice(0, 80), file: `${id}.${extension}` }
    if (Number.isFinite(entry.volume)) sound.volume = within(entry.volume, 0, 300, 100)
    if (typeof entry.hotkey === 'string') sound.hotkey = entry.hotkey
    fs.writeFileSync(store.soundPath(sound), bytes)
    return sound
  }

  const writeImage = ({ entry, bytes, extension }, id) => {
    const image = { id, name: String(entry.name || 'Picture').slice(0, 80), file: `${id}.${extension}` }
    fs.writeFileSync(images.path(image), bytes)
    return image
  }

  return {
    describe,

    full() {
      const settings = structuredClone(store.data.settings)
      for (const [group, key] of secrets) if (settings[group]) settings[group][key] = ''
      const { pages, rules, sounds, library } = store.data
      return JSON.stringify({ format: 'pocketdeck-backup', version: 1, created: now().toISOString(), settings, pages, rules, sounds: packSounds(sounds), images: packImages(library) })
    },

    sharePage(pageId) {
      const page = store.data.pages.find(p => p.id === pageId)
      if (!page) throw new Error('Page not found')
      return JSON.stringify(share(withFolders(store.data.pages, page)))
    },

    shareDeck: () => JSON.stringify(share(store.data.pages)),

    readShare: text => parse(text, 'pocketdeck-share'),
    readBackup: text => parse(text, 'pocketdeck-backup'),

    addShare(parsed) {
      const ids = new Map()
      const renew = old => {
        if (!ids.has(old)) ids.set(old, crypto.randomUUID())
        return ids.get(old)
      }
      const sounds = parsed.sounds.map(s => writeSound({ ...s, entry: { ...s.entry, hotkey: undefined } }, renew(s.entry.id)))
      const added = parsed.images.map(i => writeImage(i, renew(i.entry.id)))
      parsed.pages.forEach(p => renew(p.id))
      const taken = new Set(store.data.pages.map(p => p.name))
      const pages = structuredClone(parsed.pages).map(page => {
        page.id = ids.get(page.id)
        for (let n = 2, base = page.name; taken.has(page.name); n++) page.name = `${base} (${n})`
        taken.add(page.name)
        for (const view of pictures(page)) view.id = ids.get(view.id) || view.id
        buttonActions(page, action => {
          for (const key of ['soundId', 'pageId', 'target']) {
            if (key === 'target' && action.type !== 'folder') continue
            if (ids.has(action[key])) action[key] = ids.get(action[key])
          }
          if (action.id) action.id = renew(action.id)
        })
        return page
      })
      store.data.sounds.push(...sounds)
      store.data.library.push(...added)
      store.data.pages.push(...pages)
      store.save()
      return pages
    },

    restore(parsed) {
      store.save()
      const before = store.file
      fs.copyFileSync(before, before.replace(/\.json$/, '.before-restore.json'))
      const { file } = parsed
      const settings = { ...store.data.settings, ...(object(file.settings) ? structuredClone(file.settings) : {}) }
      for (const [group, key] of secrets) {
        const current = store.data.settings[group]?.[key]
        if (current && settings[group] && !settings[group][key]) settings[group] = { ...settings[group], [key]: current }
      }
      store.data.settings = settings
      store.data.sounds = parsed.sounds.map(s => writeSound(s, s.entry.id))
      store.data.library = parsed.images.map(i => writeImage(i, i.entry.id))
      store.data.pages = parsed.pages
      store.data.rules = Array.isArray(file.rules) ? file.rules.filter(r => object(r) && object(r.trigger) && object(r.action)) : []
      store.data.toggles = {}
      store.save()
    }
  }
}

module.exports = { createBackup, maxFile, describe }
