const path = require('path')
const { BrowserWindow, ipcMain, session, desktopCapturer, screen } = require('electron')

function createClipHost({ onFailed, onChunk }) {
  let window = null
  let ready = null
  let wanted = null

  const own = event => window && event.sender === window.webContents

  ipcMain.handle('clipWrite', (event, data) => own(event) ? onChunk(Buffer.from(data.buffer, data.byteOffset, data.byteLength)) : null)
  ipcMain.on('clipFailed', (event, message) => own(event) && onFailed(String(message)))

  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    try {
      if (!window || request.frame?.frameTreeNodeId !== window.webContents.mainFrame.frameTreeNodeId) return callback({})
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
      const id = wanted.monitor || String(screen.getPrimaryDisplay().id)
      const video = sources.find(s => s.display_id === id) || sources[0]
      callback(wanted.pcSound && process.platform === 'win32' ? { video, audio: 'loopback' } : { video })
    } catch {
      callback({})
    }
  })

  function open() {
    if (window) return ready
    window = new BrowserWindow({
      show: false,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false }
    })
    const mine = window
    mine.on('closed', () => { if (window === mine) window = null })
    mine.webContents.on('render-process-gone', () => {
      mine.destroy()
      window = null
      onFailed('The recorder stopped unexpectedly')
    })
    ready = mine.loadFile(path.join(__dirname, 'recorder.html'))
    return ready
  }

  async function call(name, value, gesture = false) {
    await open()
    const result = await window.webContents.executeJavaScript(
      `Promise.resolve(window.recorder.${name}(${JSON.stringify(value) ?? ''})).then(value => ({ value }), error => ({ error: error.message }))`, gesture)
    if (result.error) throw new Error(result.error)
    return result.value
  }

  function close() {
    window?.destroy()
    window = null
  }

  return {
    start: options => {
      wanted = options
      return call('start', options, true)
    },
    save: seconds => call('save', seconds),
    resize: seconds => call('resize', seconds).catch(() => {}),
    stop: async () => close(),
    close,
    monitors: () => {
      const primary = screen.getPrimaryDisplay().id
      return screen.getAllDisplays().map((d, i) => ({
        id: d.id === primary ? '' : String(d.id),
        label: `Monitor ${i + 1}, ${Math.round(d.size.width * d.scaleFactor)}x${Math.round(d.size.height * d.scaleFactor)}${d.id === primary ? ' (main)' : ''}`
      }))
    }
  }
}

module.exports = { createClipHost }
