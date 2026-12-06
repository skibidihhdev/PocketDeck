const fs = require('fs')
const path = require('path')
const { pathToFileURL } = require('url')
const { app, clipboard, screen, Notification, globalShortcut, BrowserWindow, Tray, Menu, ipcMain, shell, dialog, nativeImage, nativeTheme } = require('electron')
const QRCode = require('qrcode')
const { createStore } = require('./config')
const { createImages } = require('./images')
const { createKeyboard, checkKeyboard } = require('./keyboard')
const { createRules } = require('./rules')
const { createActions } = require('./actions')
const { createServer } = require('./server')
const { createCable } = require('./cable')
const { createDiscord } = require('./discord')
const { createSystem } = require('./system')
const { createMonitors, parseNvidia, queryNvidia } = require('./monitors')
const { takeScreenshot } = require('./screenshot')
const { createClipboardHistory } = require('./clipboard')
const { createSearch } = require('./search')
const { createPanels } = require('./panels')
const { createClips } = require('./clips')
const { createClipHost } = require('./clips/host')

let window = null
let tray = null
let quitting = false

const icon = (name = 'app') => nativeImage.createFromPath(path.join(__dirname, 'icons', `${name}.png`))

function show() {
  window.show()
  window.focus()
}

function applyLoginItem(enabled) {
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: enabled, args: ['--hidden'] })
}

async function start() {
  const store = createStore(app.getPath('userData'))
  const images = createImages(store, app.getPath('userData'))
  const keyboard = createKeyboard()
  const system = createSystem()
  const readStats = createMonitors({ store, system })
  const cable = createCable({ packaged: app.isPackaged, resources: process.resourcesPath })
  const toWindow = (channel, payload) => window?.webContents.send(channel, payload)

  let server = null
  const discord = createDiscord({
    store,
    onChange: () => {
      server?.discordChanged()
      toWindow('discord')
    }
  })

  const openTarget = async target => {
    const value = String(target || '').trim().replace(/^"|"$/g, '')
    if (!value) throw new Error('Nothing to open')
    if (/^[a-z][a-z0-9+.-]+:/i.test(value)) return shell.openExternal(value)
    const failure = await shell.openPath(value)
    if (failure) throw new Error(failure)
  }

  const history = createClipboardHistory({
    store,
    read: () => clipboard.readText(),
    write: text => clipboard.writeText(text),
    onChange: () => {
      server?.clipboardChanged()
      toWindow('clipboard')
    }
  })

  const startMenu = base => base ? path.join(base, 'Microsoft', 'Windows', 'Start Menu', 'Programs') : ''
  const search = createSearch({
    store,
    appFolders: [startMenu(process.env.ProgramData), startMenu(process.env.APPDATA)].filter(Boolean),
    fileFolders: ['desktop', 'documents', 'downloads', 'pictures', 'music', 'videos'].map(name => app.getPath(name)),
    openFile: openTarget,
    openUrl: url => shell.openExternal(url)
  })
  const panels = createPanels({ system, clipboard: history, search, keyboard })

  const report = text => new Notification({ title: 'PocketDeck', body: text }).show()

  let clips = null
  const clipHost = createClipHost({ onFailed: message => clips.broken(message), onChunk: data => clips.chunk(data) })
  clips = createClips({
    store,
    host: clipHost,
    defaultFolder: path.join(app.getPath('videos'), 'PocketDeck'),
    onStatus: () => {
      server?.setRecording(clips.status().state === 'recording')
      toWindow('clip', clips.status())
    },
    onSaved: ({ seconds }) => {
      const text = `Clip saved (${seconds} seconds)`
      server?.announce(text)
      if (store.data.settings.clip.notify) report(text)
    }
  })

  let hotkey = ''
  let hotkeyFailed = false
  const applyHotkey = () => {
    const next = store.data.settings.clip.hotkey || ''
    if (next === hotkey) return
    if (hotkey && !hotkeyFailed) globalShortcut.unregister(hotkey)
    hotkey = next
    hotkeyFailed = Boolean(next) && !globalShortcut.register(next, () => clips.save().catch(error => report(error.message)))
    if (hotkeyFailed) report(`The clip shortcut ${next} is already used by another program`)
  }

  const actions = createActions({
    store,
    notify: text => {
      report(text)
      server.notify(text)
    },
    showPage: pageId => server.showPage(pageId),
    onLoops: ids => server?.loopsChanged(ids),
    onMic: () => server?.updateMicrophone(),
    clips,
    onError: report,
    system,
    takeScreenshot,
    discord,
    keyboard,
    openTarget,
    playSound: sound => toWindow('play', { id: sound.id, volume: sound.volume ?? 100 }),
    stopSounds: () => toWindow('stop')
  })

  server = createServer({ store, images, system, panels, readStats, actions, onChange: () => toWindow('changed'), discordState: () => discord.status().state })
  let startError = ''
  await server.listen(store.data.port).catch(() => {
    startError = `Port ${store.data.port} is already in use`
  })
  keyboard.start()
  const rules = createRules({ store, system, readStats: createMonitors({ store, system }), run: actions.run, onError: report })
  globalShortcut.register('Control+Alt+F12', actions.stopAll)
  discord.connect(false)

  const state = () => {
    const { port, settings, pages, sounds, rules } = store.data
    return { port, settings, pages, sounds, rules, library: library() }
  }

  const withUrl = image => ({ ...image, url: pathToFileURL(images.path(image)).href })
  const library = () => store.data.library.map(withUrl)
  const importImages = files => {
    const added = []
    let failure = ''
    for (const file of files.filter(Boolean)) {
      try { added.push(withUrl(images.add(file))) } catch (error) { failure = error.message }
    }
    server.refresh()
    return { added, failure, library: library() }
  }

  ipcMain.handle('state', () => state())
  ipcMain.handle('status', async (_, preferred) => {
    const status = server.status()
    const address = status.addresses.includes(preferred) ? preferred : status.addresses[0]
    const url = address ? `http://${address}:${store.data.port}` : ''
    return { ...status, address, url, qr: url ? await QRCode.toDataURL(url, { margin: 1, width: 240 }) : '', error: startError }
  })
  ipcMain.handle('save', (_, next) => {
    store.data.pages = next.pages
    store.data.rules = next.rules
    store.data.settings = next.settings
    store.save()
    applyLoginItem(next.settings.startWithWindows)
    server.refresh()
    applyHotkey()
    clips.sync()
  })
  ipcMain.handle('clipInfo', () => ({ ...clips.status(), monitors: clipHost.monitors() }))
  ipcMain.handle('clipSave', () => clips.save().then(() => '', error => error.message))
  ipcMain.handle('clipFolder', async () => {
    await fs.promises.mkdir(clips.folder(), { recursive: true })
    return openTarget(clips.folder())
  })
  ipcMain.handle('clipPickFolder', async () => {
    const result = await dialog.showOpenDialog(window, { properties: ['openDirectory', 'createDirectory'] })
    return result.filePaths[0] || ''
  })
  ipcMain.handle('clipShow', () => clips.status().last && shell.showItemInFolder(clips.status().last))
  ipcMain.handle('forget', (_, deviceId) => server.forget(deviceId))
  ipcMain.handle('run', async (_, action) => {
    try {
      await actions.run(action)
      return ''
    } catch (error) {
      return error.message
    }
  })
  ipcMain.handle('canInstallCable', () => cable.available())
  ipcMain.handle('installCable', () => cable.install())
  ipcMain.handle('cableSite', () => shell.openExternal('https://vb-cable.com'))
  ipcMain.handle('discordStatus', () => discord.status())
  ipcMain.handle('discordConnect', () => discord.connect(true))
  ipcMain.handle('discordDisconnect', () => discord.disconnect())
  ipcMain.handle('discordGuilds', () => discord.guilds().catch(() => []))
  ipcMain.handle('discordChannels', (_, guildId) => discord.channels(guildId).catch(() => []))
  ipcMain.handle('developerPortal', () => shell.openExternal('https://discord.com/developers/applications'))
  ipcMain.handle('importImages', (_, files) => importImages(files))
  ipcMain.handle('addImages', async () => {
    const result = await dialog.showOpenDialog(window, {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Pictures and GIFs', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }]
    })
    return importImages(result.filePaths)
  })
  ipcMain.handle('removeImage', (_, imageId) => {
    images.remove(imageId)
    server.refresh()
    return { library: library(), pages: store.data.pages }
  })
  ipcMain.handle('audioApps', () => system.audioList().then(apps => ({ apps }), error => ({ apps: [], error: error.message })))
  ipcMain.handle('testSystem', async () => {
    const check = (name, job) => job.then(result => `${name}: ${result}`, error => `${name}: ${error.message}`)
    const stats = createMonitors({ store, system })
    return Promise.all([
      check('Volume mixer', system.audioList().then(apps => `works, ${apps.length} entries`)),
      check('Network speed', system.traffic().then(() => 'works')),
      check('Graphics card', queryNvidia().then(parseNvidia).then(card => `usage ${card.gpu ?? 'N/A'}%, temperature ${card.gputemp ?? 'N/A'}°C`)),
      check('Ping', stats(['ping']).then(v => v.ping)),
      check('Microphone mute', system.micState().then(state => `works, currently ${state.all ? 'muted' : 'not muted'}`)),
      check('Process manager', system.processes().then(list => `works, ${list.length} open apps`)),
      check('Window manager', system.windowCheck().then(() => 'ready')),
      check('Keyboard and mouse', checkKeyboard())
    ])
  })
  ipcMain.handle('runningApps', () => system.processes().then(list => list.map(p => p.name), () => []))
  ipcMain.handle('clipboardList', () => history.list())
  ipcMain.handle('clipboardCopy', (_, id) => history.copy(id))
  ipcMain.handle('clipboardClear', () => history.clear())
  ipcMain.handle('cursor', async () => {
    await new Promise(resolve => setTimeout(resolve, 3000))
    const point = screen.getCursorScreenPoint()
    return process.platform === 'win32' ? screen.dipToScreenPoint(point) : point
  })
  ipcMain.handle('pickFile', async () => {
    const result = await dialog.showOpenDialog(window, { properties: ['openFile'] })
    return result.filePaths[0] || ''
  })
  ipcMain.handle('addSounds', async () => {
    const result = await dialog.showOpenDialog(window, {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'flac'] }]
    })
    result.filePaths.forEach(file => store.addSound(file))
    return store.data.sounds
  })
  ipcMain.handle('soundData', (_, soundId) => {
    const sound = store.data.sounds.find(s => s.id === soundId)
    if (!sound) throw new Error('Sound not found')
    return fs.promises.readFile(store.soundPath(sound))
  })
  ipcMain.handle('setSoundVolume', (_, soundId, volume) => store.setSoundVolume(soundId, volume))
  ipcMain.handle('removeSound', (_, soundId) => {
    store.removeSound(soundId)
    return store.data.sounds
  })

  window = new BrowserWindow({
    width: 1120,
    height: 720,
    minWidth: 920,
    minHeight: 600,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1c1c1e' : '#ffffff',
    icon: icon(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      autoplayPolicy: 'no-user-gesture-required',
      backgroundThrottling: false
    }
  })
  window.removeMenu()
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', event => event.preventDefault())
  window.loadFile(path.join(__dirname, 'editor', 'index.html'))

  if (!process.argv.includes('--hidden')) window.once('ready-to-show', show)

  window.on('close', event => {
    if (quitting || !store.data.settings.minimizeToTray) return
    event.preventDefault()
    window.hide()
  })
  window.on('closed', () => app.quit())
  const awake = () => !window.isDestroyed() && window.webContents.send('awake', window.isVisible() && !window.isMinimized())
  for (const name of ['show', 'hide', 'minimize', 'restore']) window.on(name, awake)
  window.webContents.once('did-finish-load', awake)
  window.on('minimize', () => store.data.settings.minimizeToTray && window.hide())

  tray = new Tray(icon('tray').resize({ width: 16, height: 16 }))
  tray.setToolTip('PocketDeck')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open PocketDeck', click: show },
    { label: 'Stop macros (Ctrl+Alt+F12)', click: actions.stopAll },
    { label: 'Quit', click: () => app.quit() }
  ]))
  tray.on('click', show)
  rules.start()
  applyHotkey()
  clips.sync()

  app.on('before-quit', () => {
    quitting = true
    keyboard.close()
    system.close()
    history.close()
    rules.close()
    actions.stopAll()
    globalShortcut.unregisterAll()
    discord.close()
    server.close()
    clips.close()
    clipHost.close()
  })
}

for (const flag of ['ignore-gpu-blocklist', 'enable-gpu-rasterization', 'enable-zero-copy']) app.commandLine.appendSwitch(flag)

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => window && show())
  app.on('window-all-closed', () => app.quit())
  app.setAppUserModelId('local.pocketdeck')
  app.whenReady().then(start)
}
