const fs = require('fs')
const os = require('os')
const { execFile } = require('child_process')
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
const { createTimers } = require('./timers')
const { createInfo } = require('./info')
const { createCable } = require('./cable')
const { createDiscord } = require('./discord')
const { createSystem } = require('./system')
const { createUnixSystem } = require('./unix')
const { createMonitors, parseNvidia, queryNvidia } = require('./monitors')
const { takeScreenshot } = require('./screenshot')
const { createClipboardHistory } = require('./clipboard')
const { createSearch } = require('./search')
const { createPanels } = require('./panels')
const { createClips } = require('./clips')
const { createClipHost } = require('./clips/host')
const { createSpeech } = require('./speech')
const { createVoiceControl } = require('./voicecontrol')
const { createSoundKeys } = require('./soundkeys')
const soundio = require('./soundio')
const { createSpotify } = require('./spotify')
const { createChat, channelName } = require('./chat')
const { createFollows } = require('./follows')
const { createAutoClip } = require('./autoclip')
const { createObsLive } = require('./obslive')
const { createClipLibrary } = require('./library')
const { createBackup, maxFile } = require('./backup')
const { createGames } = require('./games')
const { createUpdates } = require('./updates')

let window = null
let tray = null
let quitting = false

const icon = (name = 'app') => nativeImage.createFromPath(path.join(__dirname, 'icons', `${name}.png`))

function show() {
  window.show()
  window.focus()
}

function linuxAutostart(enabled) {
  const file = path.join(os.homedir(), '.config', 'autostart', 'pocketdeck.desktop')
  try {
    if (!enabled || !app.isPackaged) return fs.rmSync(file, { force: true })
    const program = process.env.APPIMAGE || process.execPath
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, `[Desktop Entry]\nType=Application\nName=PocketDeck\nExec="${program}" --hidden\nX-GNOME-Autostart-enabled=true\n`)
  } catch {}
}

function applyLoginItem(enabled) {
  if (process.platform === 'linux') return linuxAutostart(enabled)
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: enabled, args: ['--hidden'] })
}

async function start() {
  const store = createStore(app.getPath('userData'))
  const images = createImages(store, app.getPath('userData'))
  const keyboard = createKeyboard()
  const system = process.platform === 'win32' ? createSystem() : createUnixSystem()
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

  const launchDesktop = file => new Promise((resolve, reject) => {
    execFile('gtk-launch', [path.basename(file)], error => error ? reject(new Error('Could not start that app')) : resolve())
  })

  const openTarget = async target => {
    const value = String(target || '').trim().replace(/^"|"$/g, '')
    if (!value) throw new Error('Nothing to open')
    if (/^[a-z][a-z0-9+.-]+:/i.test(value)) return shell.openExternal(value)
    if (process.platform === 'linux' && /\.desktop$/i.test(value)) return launchDesktop(value)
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
  const appFolders = process.platform === 'win32'
    ? [startMenu(process.env.ProgramData), startMenu(process.env.APPDATA)]
    : process.platform === 'darwin'
      ? ['/Applications', '/System/Applications', path.join(os.homedir(), 'Applications')]
      : ['/usr/share/applications', '/var/lib/flatpak/exports/share/applications', path.join(os.homedir(), '.local/share/applications')]
  const search = createSearch({
    store,
    appFolders: appFolders.filter(Boolean),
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

  const timers = createTimers({
    notify: text => {
      report(text)
      server?.notify(text)
    },
    play: soundId => {
      const sound = store.data.sounds.find(s => s.id === soundId)
      if (sound) toWindow('play', { id: sound.id, volume: sound.volume ?? 100 })
    },
    onChange: () => server?.timersChanged()
  })
  const info = createInfo()

  const speech = createSpeech({ store, system, play: data => toWindow('play', { data, volume: 100 }) })
  const voice = createVoiceControl({
    store,
    onChange: id => {
      toWindow('voice', id)
      server?.voiceChanged()
    }
  })
  const playById = soundId => {
    const sound = store.data.sounds.find(s => s.id === soundId)
    if (sound) toWindow('play', { id: sound.id, volume: sound.volume ?? 100 })
  }
  const soundKeys = createSoundKeys({
    store,
    shortcuts: globalShortcut,
    play: playById,
    reserved: () => ['Control+Alt+F12', store.data.settings.clip.hotkey]
  })

  const spotify = createSpotify({
    store,
    openUrl: url => shell.openExternal(url),
    onChange: () => {
      server?.liveChanged()
      toWindow('stream')
    }
  })
  const autoClip = createAutoClip({
    store,
    save: () => clips.save(),
    notify: text => server?.announce(text)
  })
  let streamTimer = null
  const streamChanged = () => {
    server?.chatChanged()
    streamTimer ||= setTimeout(() => {
      streamTimer = null
      toWindow('stream')
    }, 500)
  }
  const chat = createChat({
    store,
    onChange: streamChanged,
    onMessage: message => autoClip.message(message),
    onEvent: type => autoClip.event(type),
    wanted: () => store.data.settings.autoclip.enabled || Boolean(server?.watching())
  })
  const follows = createFollows({
    store,
    openUrl: url => shell.openExternal(url),
    onChange: () => toWindow('stream'),
    onFollow: name => {
      chat.add({ platform: 'twitch', kind: 'event', name, text: `${name} followed` })
      autoClip.event('follow')
    }
  })
  const obsLive = createObsLive({ store })
  const clipLibrary = createClipLibrary({ folder: () => clips.folder() })
  const syncStream = () => {
    chat.sync()
    follows.sync(channelName(store.data.settings.twitch.channel))
  }

  const actions = createActions({
    spotify,
    voice,
    speech,
    timers,
    info,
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

  server = createServer({ store, images, system, panels, readStats, timers, info, actions, speech, voiceState: voice.active, obsLive, spotify, chat: chat.messages, onChange: () => toWindow('changed'), onPending: name => {
      report(`${name} wants to connect. Open PocketDeck, then Connect, to allow it.`)
      show()
    }, discordState: () => discord.status().state })
  let startError = ''
  await server.listen(store.data.port).catch(() => {
    startError = `Port ${store.data.port} is already in use`
  })
  keyboard.start()
  const rules = createRules({ store, system, readStats: createMonitors({ store, system }), run: actions.run, onError: report })
  globalShortcut.register('Control+Alt+F12', actions.stopAll)
  discord.connect(false)

  let duckFailed = false
  const duck = on => {
    const { enabled, amount, except } = store.data.settings.ducking
    const names = String(except || '').split(',').map(n => n.trim().replace(/\.exe$/i, '')).filter(Boolean)
    return system.duck({ on: Boolean(on && enabled), keep: 100 - amount, except: names }).then(
      () => { duckFailed = false },
      error => {
        if (!duckFailed) report(`Ducking: ${error.message}`)
        duckFailed = true
      })
  }

  const games = createGames({ store, system, wanted: () => server.connected(), show: pageId => server.showGame(pageId) })
  const updates = createUpdates({
    version: app.getVersion(),
    enabled: () => store.data.settings.updates.check,
    onFound: found => {
      report(`PocketDeck ${found.latest} is available`)
      toWindow('update', found)
    }
  })

  const buildMenu = () => {
    const locked = server.pcLocked()
    tray?.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open PocketDeck', click: show },
      ...(store.data.settings.lock.button ? [{ label: locked ? 'Unlock the deck' : 'Lock the deck', click: () => setPcLocked(!locked) }] : []),
      { label: 'Stop macros (Ctrl+Alt+F12)', click: actions.stopAll },
      { label: 'Quit', click: () => app.quit() }
    ]))
  }
  const setPcLocked = on => {
    server.setPcLocked(on)
    buildMenu()
    toWindow('changed')
  }

  const state = () => {
    const { port, settings, pages, sounds, rules } = store.data
    return { port, settings, pages, sounds, rules, library: library(), version: app.getVersion() }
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
  const applyAll = () => {
    if (!store.data.settings.lock.button) delete store.data.auth.pcLocked
    store.save()
    applyLoginItem(store.data.settings.startWithWindows)
    server.refresh()
    applyHotkey()
    clips.sync()
    voice.sync()
    syncStream()
    buildMenu()
  }
  ipcMain.handle('save', (_, next) => {
    store.data.pages = next.pages
    store.data.rules = next.rules
    store.data.settings = next.settings
    applyAll()
  })

  const backup = createBackup({ store, images })
  const day = () => new Date().toLocaleDateString('sv')
  const safeName = name => String(name).replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'page'
  const files = {
    backup: [{ name: 'PocketDeck backup', extensions: ['pdbackup'] }],
    share: [{ name: 'PocketDeck pages', extensions: ['pdshare'] }]
  }
  const exportFile = async (name, kind, build) => {
    const result = await dialog.showSaveDialog(window, { defaultPath: path.join(app.getPath('documents'), name), filters: files[kind] })
    if (result.canceled || !result.filePath) return {}
    try {
      await fs.promises.writeFile(result.filePath, build())
      return { done: true }
    } catch (error) {
      return { error: error.message }
    }
  }
  const importFile = async (kind, apply) => {
    const result = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: files[kind] })
    if (!result.filePaths[0]) return {}
    try {
      if ((await fs.promises.stat(result.filePaths[0])).size > maxFile) throw new Error('That file is too large')
      return await apply(await fs.promises.readFile(result.filePaths[0], 'utf8'))
    } catch (error) {
      return { error: error.message }
    }
  }
  const ask = async (message, detail, yes) => {
    const { response } = await dialog.showMessageBox(window, { type: 'warning', message, detail, buttons: [yes, 'Cancel'], defaultId: 1, cancelId: 1 })
    return response === 0
  }
  const listed = lines => lines.length
    ? `These keys can do things on your PC:\n\n${lines.slice(0, 15).join('\n')}${lines.length > 15 ? `\nand ${lines.length - 15} more` : ''}\n\nOnly continue if you trust whoever made the file.`
    : 'No keys in it open files, type or use the power controls.'
  const finished = () => {
    applyAll()
    soundKeys.sync()
    return { done: true, state: state() }
  }

  ipcMain.handle('backupSave', () => exportFile(`PocketDeck ${day()}.pdbackup`, 'backup', () => backup.full()))
  ipcMain.handle('sharePage', (_, pageId) => {
    const page = store.data.pages.find(p => p.id === pageId)
    return exportFile(`${safeName(page?.name)}.pdshare`, 'share', () => backup.sharePage(pageId))
  })
  ipcMain.handle('shareDeck', () => exportFile('My deck.pdshare', 'share', () => backup.shareDeck()))
  ipcMain.handle('shareImport', () => importFile('share', async text => {
    const parsed = backup.readShare(text)
    if (!await ask(`Add ${parsed.pages.length === 1 ? 'this page' : `these ${parsed.pages.length} pages`}?`, listed(backup.describe(parsed.pages)), 'Add')) return {}
    backup.addShare(parsed)
    return finished()
  }))
  ipcMain.handle('backupRestore', () => importFile('backup', async text => {
    const parsed = backup.readBackup(text)
    if (!await ask('Replace your deck with this backup?', 'Your pages, sounds, pictures, automations and settings are replaced. Only restore backups you made yourself.', 'Replace')) return {}
    actions.stopAll()
    backup.restore(parsed)
    return finished()
  }))

  ipcMain.handle('updateCheck', () => updates.check().catch(error => ({ error: error.message })))
  ipcMain.handle('updateStatus', () => updates.found())
  ipcMain.handle('updateOpen', () => shell.openExternal(updates.url()))

  ipcMain.handle('lockInfo', () => ({ hasPin: Boolean(store.data.auth.lockPin), locked: server.pcLocked() }))
  ipcMain.handle('setLockPin', (_, pin) => {
    try {
      server.setLockPin(String(pin || ''))
      return ''
    } catch (error) {
      return error.message
    }
  })
  ipcMain.handle('setPcLocked', (_, on) => setPcLocked(Boolean(on)))
  ipcMain.handle('approveDevice', (_, deviceId) => server.approve(deviceId))
  ipcMain.handle('renameDevice', (_, deviceId, name) => server.rename(deviceId, name))
  ipcMain.handle('micReady', (_, ready) => voice.setReady(ready))
  ipcMain.handle('duck', (_, on) => duck(on))
  ipcMain.handle('voiceState', () => voice.active())
  ipcMain.handle('setVoice', (_, id) => {
    try {
      voice.set(id)
      return ''
    } catch (error) {
      return error.message
    }
  })
  ipcMain.handle('ttsVoices', () => system.voices().catch(() => []))
  ipcMain.handle('setSoundHotkey', (_, soundId, hotkey) => ({ error: soundKeys.set(soundId, hotkey), sounds: store.data.sounds }))
  ipcMain.handle('addSoundLink', async (_, link) => {
    try {
      const { name, extension, bytes } = await soundio.download(link)
      store.addSoundData(name, extension, bytes)
      return { sounds: store.data.sounds, error: '' }
    } catch (error) {
      return { sounds: store.data.sounds, error: error.message }
    }
  })
  const packFilter = [{ name: 'PocketDeck sound pack', extensions: ['pdpack'] }]
  ipcMain.handle('exportPack', async (_, ids) => {
    const chosen = store.data.sounds.filter(s => ids.includes(s.id))
    try {
      const result = await dialog.showSaveDialog(window, { defaultPath: 'Sounds.pdpack', filters: packFilter })
      if (!result.filePath) return ''
      await fs.promises.writeFile(result.filePath, soundio.buildPack(chosen, sound => fs.readFileSync(store.soundPath(sound))))
      return `Exported ${chosen.length} sounds`
    } catch (error) {
      return error.message
    }
  })
  ipcMain.handle('importPack', async () => {
    const result = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: packFilter })
    const file = result.filePaths[0]
    if (!file) return { sounds: store.data.sounds, message: '' }
    try {
      if ((await fs.promises.stat(file)).size > soundio.maxPack * 1.5) throw new Error('That sound pack is too large')
      const { sounds, skipped } = soundio.parsePack(await fs.promises.readFile(file, 'utf8'))
      sounds.forEach(s => store.addSoundData(s.name, s.extension, s.bytes, s.volume))
      return { sounds: store.data.sounds, message: `Added ${sounds.length} sounds${skipped ? `, skipped ${skipped}` : ''}` }
    } catch (error) {
      return { sounds: store.data.sounds, message: error.message }
    }
  })
  const attempt = job => Promise.resolve().then(job).then(() => '', error => error.message)
  ipcMain.handle('streamStatus', () => ({ spotify: spotify.status(), chat: chat.status(), follows: follows.status(), messages: chat.messages().slice(-8) }))
  ipcMain.handle('spotifyConnect', () => attempt(() => spotify.connect()))
  ipcMain.handle('spotifyDisconnect', () => spotify.disconnect())
  ipcMain.handle('twitchConnect', () => attempt(() => follows.connect(channelName(store.data.settings.twitch.channel))))
  ipcMain.handle('twitchDisconnect', () => follows.disconnect())
  const streamSites = {
    spotify: 'https://developer.spotify.com/dashboard',
    twitch: 'https://dev.twitch.tv/console/apps',
    youtube: 'https://console.cloud.google.com/apis/library/youtube.googleapis.com'
  }
  ipcMain.handle('streamSite', (_, name) => Object.hasOwn(streamSites, name) && shell.openExternal(streamSites[name]))
  ipcMain.handle('clipList', () => clipLibrary.list())
  ipcMain.handle('clipTrim', async (_, name, from, to) => {
    try {
      return { name: await clipLibrary.cut(name, from, to), error: '' }
    } catch (error) {
      return { name: '', error: error.message }
    }
  })
  ipcMain.handle('clipReveal', (_, name) => shell.showItemInFolder(clipLibrary.path(name)))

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
    soundKeys.sync()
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
  buildMenu()
  tray.on('click', show)
  rules.start()
  games.start()
  updates.start()
  applyHotkey()
  clips.sync()
  syncStream()
  const taken = soundKeys.sync()
  if (taken.length) report(`These sound shortcuts are used by another program: ${taken.join(', ')}`)
  if (store.data.settings.ducking.enabled) duck(false)

  app.on('before-quit', () => {
    quitting = true
    keyboard.close()
    system.close()
    history.close()
    rules.close()
    games.close()
    updates.close()
    actions.stopAll()
    globalShortcut.unregisterAll()
    discord.close()
    server.close()
    clips.close()
    clipHost.close()
    spotify.close()
    chat.close()
    follows.close()
    obsLive.close()
  })
}

for (const flag of ['ignore-gpu-blocklist', 'enable-gpu-rasterization', 'enable-zero-copy']) app.commandLine.appendSwitch(flag)

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => window && show())
  app.on('window-all-closed', () => app.quit())
  if (process.platform === 'win32') app.setAppUserModelId('local.pocketdeck')
  app.whenReady().then(start)
}
