const fs = require('fs')
const path = require('path')
const { app, desktopCapturer, screen, clipboard } = require('electron')

async function takeScreenshot({ target = 'primary', copy = true }) {
  const displays = screen.getAllDisplays()
  const largest = key => Math.max(...displays.map(d => Math.round(d.size[key] * d.scaleFactor)))
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: largest('width'), height: largest('height') } })
  const primary = String(screen.getPrimaryDisplay().id)
  const chosen = target === 'all' ? sources : [sources.find(s => s.display_id === primary) || sources[0]]
  if (!chosen[0] || chosen[0].thumbnail.isEmpty()) throw new Error('Could not capture the screen')
  const folder = path.join(app.getPath('pictures'), 'PocketDeck')
  fs.mkdirSync(folder, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  chosen.forEach((source, i) => fs.writeFileSync(path.join(folder, `Screenshot ${stamp} ${i + 1}.png`), source.thumbnail.toPNG()))
  if (copy) clipboard.writeImage(chosen[0].thumbnail)
}

module.exports = { takeScreenshot }
