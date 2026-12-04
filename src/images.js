const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const types = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' }
const limit = 30 * 1024 * 1024

function loopForever(data) {
  if (data.length < 14 || data.toString('ascii', 0, 4) !== 'GIF8') return data
  const found = data.indexOf('NETSCAPE2.0')
  if (found >= 0 && data[found + 11] === 3 && data[found + 12] === 1) {
    data.writeUInt16LE(0, found + 13)
    return data
  }
  const packed = data[10]
  const start = 13 + (packed & 128 ? 3 * (2 << (packed & 7)) : 0)
  const loop = Buffer.concat([Buffer.from([33, 255, 11]), Buffer.from('NETSCAPE2.0'), Buffer.from([3, 1, 0, 0, 0])])
  return Buffer.concat([data.subarray(0, start), loop, data.subarray(start)])
}

function createImages(store, dir) {
  const folder = path.join(dir, 'images')
  fs.mkdirSync(folder, { recursive: true })
  const filePath = image => path.join(folder, image.file)

  return {
    path: filePath,
    find: file => store.data.library.find(i => i.file === file),
    type: image => types[path.extname(image.file)],
    add(source) {
      const extension = path.extname(source).toLowerCase()
      if (!types[extension]) throw new Error('Only PNG, JPG, GIF and WEBP work')
      if (fs.statSync(source).size > limit) throw new Error('Pictures must be under 30 MB')
      const id = crypto.randomUUID()
      const image = { id, name: path.parse(source).name, file: id + extension }
      const data = fs.readFileSync(source)
      fs.writeFileSync(filePath(image), extension === '.gif' ? loopForever(data) : data)
      store.data.library.push(image)
      store.save()
      return image
    },
    remove(id) {
      const image = store.data.library.find(i => i.id === id)
      if (!image) return
      fs.rmSync(filePath(image), { force: true })
      store.data.library = store.data.library.filter(i => i !== image)
      for (const page of store.data.pages) {
        if (page.background?.id === id) delete page.background
        for (const button of Object.values(page.buttons)) if (button.picture?.id === id) delete button.picture
      }
      store.save()
    }
  }
}

module.exports = { createImages, loopForever }
