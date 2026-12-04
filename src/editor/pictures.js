const imageById = id => state.library.find(i => i.id === id)
const freshView = id => ({ id, fit: 'cover', zoom: 1, x: 50, y: 50 })
const hasFiles = e => e.dataTransfer.types.includes('Files')

async function importDropped(files) {
  const result = await window.deck.importImages([...files])
  state.library = result.library
  if (result.failure) toast(result.failure)
  return result.added
}

async function chooseImages() {
  const result = await window.deck.addImages()
  state.library = result.library
  if (result.failure) toast(result.failure)
  return result.added
}

function slider(label, view, key, min, max, step, after) {
  return field(label, el('input', {
    type: 'range', min, max, step, value: view[key],
    oninput: e => { view[key] = Number(e.target.value); save(); after() }
  }))
}

function framer(view, ratio, update) {
  const image = imageById(view.id)
  if (!image) return null
  const img = pictureNode(image.url, view)
  const frame = el('div', { className: 'frame' }, img)
  frame.style.aspectRatio = ratio
  frame.style.width = `min(100%, ${Math.round(220 * ratio)}px)`
  const zoom = slider('Zoom', view, 'zoom', 0.2, 5, 0.05, () => refresh())
  const across = slider('Left / right', view, 'x', 0, 100, 1, () => refresh())
  const down = slider('Up / down', view, 'y', 0, 100, 1, () => refresh())
  const refresh = () => { applyView(img, view); update() }
  const sync = () => {
    zoom.querySelector('input').value = view.zoom
    across.querySelector('input').value = view.x
    down.querySelector('input').value = view.y
    save()
    refresh()
  }
  const clamp = (value, min, max) => Math.min(Math.max(value, min), max)
  frame.onpointerdown = start => {
    const origin = { x: view.x, y: view.y }
    frame.setPointerCapture(start.pointerId)
    frame.onpointermove = e => {
      view.x = clamp(origin.x - (e.clientX - start.clientX) / frame.clientWidth * 100, 0, 100)
      view.y = clamp(origin.y - (e.clientY - start.clientY) / frame.clientHeight * 100, 0, 100)
      sync()
    }
    frame.onpointerup = frame.onpointercancel = () => { frame.onpointermove = null }
  }
  frame.onwheel = e => {
    e.preventDefault()
    view.zoom = clamp(view.zoom * (e.deltaY < 0 ? 1.08 : 0.92), 0.2, 5)
    sync()
  }
  return el('div', { className: 'step' },
    el('span', { className: 'muted', textContent: 'Drag to move, scroll to zoom.' }),
    frame,
    field('Fit', select([['cover', 'Fill the area'], ['contain', 'Show whole picture']], view.fit, v => { view.fit = v; save(); refresh() })),
    zoom, across, down,
    button('Reset', () => { Object.assign(view, { zoom: 1, x: 50, y: 50 }); sync() }))
}

function picturePicker(target, key, ratio, update) {
  const choose = id => { target[key] = freshView(id); save(); render() }
  return [
    field(key === 'background' ? 'Page background' : 'Picture or GIF', select(
      [['', 'None'], ...state.library.map(i => [i.id, i.name])],
      target[key]?.id || '',
      id => { if (id) return choose(id); delete target[key]; save(); render() })),
    button('Upload…', async () => {
      const added = await chooseImages()
      if (added[0]) choose(added[0].id)
      else render()
    }),
    target[key] && framer(target[key], ratio, update)
  ]
}

function libraryView() {
  const zone = el('section', {
    className: 'page',
    ondragover: e => e.preventDefault(),
    ondrop: async e => {
      e.preventDefault()
      if (!hasFiles(e)) return
      await importDropped(e.dataTransfer.files)
      render()
    }
  },
    el('div', { className: 'row' }, button('Add pictures', async () => { await chooseImages(); render() }, 'primary')),
    el('p', { className: 'muted', textContent: 'Drop PNG, JPG, GIF or WEBP files here, or straight onto a key in the Buttons tab.' }),
    el('div', { className: 'gallery' }, state.library.map(image => el('div', { className: 'card' },
      el('img', { src: image.url, alt: '' }),
      el('div', { className: 'item' },
        el('span', { textContent: image.name }),
        button('Delete', async () => {
          if (!confirm(`Delete "${image.name}"? It is removed from all keys and pages.`)) return
          await flush()
          const result = await window.deck.removeImage(image.id)
          state.library = result.library
          state.pages = result.pages
          render()
        }, 'danger'))))))
  return zone
}

window.addEventListener('dragover', e => e.preventDefault())
window.addEventListener('drop', e => e.preventDefault())
