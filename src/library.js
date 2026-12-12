const fs = require('fs')
const path = require('path')
const { pathToFileURL } = require('url')
const { trim } = require('./trim')

function createClipLibrary({ folder }) {
  const resolve = name => {
    if (typeof name !== 'string' || path.basename(name) !== name || !name.toLowerCase().endsWith('.mp4')) throw new Error('Clip not found')
    return path.join(folder(), name)
  }

  async function list() {
    const names = await fs.promises.readdir(folder()).catch(() => [])
    const found = await Promise.all(names.filter(n => n.toLowerCase().endsWith('.mp4')).map(async name => {
      const file = path.join(folder(), name)
      const info = await fs.promises.stat(file).catch(() => null)
      return info && { name, size: info.size, time: info.mtimeMs, url: pathToFileURL(file).href }
    }))
    return found.filter(Boolean).sort((a, b) => b.time - a.time).slice(0, 30)
  }

  async function cut(name, from, to) {
    const source = resolve(name)
    const { parts } = trim(await fs.promises.readFile(source), from, to)
    const stem = path.parse(name).name
    let target = path.join(folder(), `${stem} trimmed.mp4`)
    for (let n = 2; fs.existsSync(target); n++) target = path.join(folder(), `${stem} trimmed ${n}.mp4`)
    const handle = await fs.promises.open(target, 'wx')
    try {
      for (const part of parts) await handle.writeFile(part)
    } finally {
      await handle.close()
    }
    return path.basename(target)
  }

  return { list, cut, path: resolve }
}

module.exports = { createClipLibrary }
