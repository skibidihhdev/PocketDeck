function arrange(page) {
  const taken = new Set()
  const tiles = []
  const empty = []
  for (let r = 0; r < page.rows; r++) {
    for (let c = 0; c < page.cols; c++) {
      const slot = `${r}:${c}`
      if (taken.has(slot)) continue
      const button = page.buttons[slot]
      if (!button) {
        empty.push({ slot, r, c, w: 1, h: 1 })
        continue
      }
      let w = Math.min(button.w || 1, page.cols - c)
      const h = Math.min(button.h || 1, page.rows - r)
      for (let x = 1; x < w; x++) if (taken.has(`${r}:${c + x}`)) w = x
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) taken.add(`${r + y}:${c + x}`)
      tiles.push({ slot, r, c, w, h, button })
    }
  }
  return { tiles, empty: empty.filter(e => !taken.has(e.slot)) }
}

function fits(page, slot, w, h, ignore = slot) {
  const [r, c] = slot.split(':').map(Number)
  if (r + h > page.rows || c + w > page.cols) return false
  return Object.entries(page.buttons).every(([other, b]) => {
    if (other === ignore) return true
    const [or, oc] = other.split(':').map(Number)
    if (or >= page.rows || oc >= page.cols) return true
    return or >= r + h || or + (b.h || 1) <= r || oc >= c + w || oc + (b.w || 1) <= c
  })
}

function pictureNode(url, view) {
  const img = document.createElement('img')
  img.className = 'picture'
  img.alt = ''
  img.draggable = false
  img.src = url
  applyView(img, view)
  return img
}

function applyView(img, { fit = 'cover', zoom = 1, x = 50, y = 50 }) {
  img.style.objectFit = fit
  img.style.objectPosition = `${x}% ${y}%`
  img.style.transformOrigin = `${x}% ${y}%`
  img.style.transform = `scale(${zoom})`
}

function paintTint(node, color, opacity = 100) {
  const plain = !color || color.toLowerCase() === '#1c1c22'
  node.classList.toggle('plain', plain)
  node.style.setProperty('--tint', opacity / 100)
  if (plain) {
    node.style.backgroundColor = ''
    node.style.color = ''
    return
  }
  const value = parseInt(String(color).slice(1), 16) || 0
  const light = ((value >> 16) * 299 + ((value >> 8) & 255) * 587 + (value & 255) * 114) / 255000 > .6
  node.style.backgroundColor = tint(color, opacity)
  node.style.color = opacity < 50 ? '' : light ? '#1d1d1f' : '#ffffff'
}

function tint(color, opacity = 100) {
  const value = parseInt(String(color).slice(1), 16) || 0
  return `rgba(${value >> 16}, ${(value >> 8) & 255}, ${value & 255}, ${opacity / 100})`
}
