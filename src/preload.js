const { contextBridge, ipcRenderer, webUtils } = require('electron')

const call = channel => (...args) => ipcRenderer.invoke(channel, ...args)
const listen = channel => callback => ipcRenderer.on(channel, (_, payload) => callback(payload))

contextBridge.exposeInMainWorld('deck', {
  state: call('state'),
  status: call('status'),
  save: call('save'),
  forget: call('forget'),
  run: call('run'),
  pickFile: call('pickFile'),
  cursor: call('cursor'),
  runningApps: call('runningApps'),
  clipboardList: call('clipboardList'),
  clipboardCopy: call('clipboardCopy'),
  clipboardClear: call('clipboardClear'),
  onClipboard: listen('clipboard'),
  audioApps: call('audioApps'),
  testSystem: call('testSystem'),
  addImages: call('addImages'),
  removeImage: call('removeImage'),
  importImages: files => ipcRenderer.invoke('importImages', files.map(file => webUtils.getPathForFile(file))),
  discordStatus: call('discordStatus'),
  discordConnect: call('discordConnect'),
  discordDisconnect: call('discordDisconnect'),
  discordGuilds: call('discordGuilds'),
  discordChannels: call('discordChannels'),
  developerPortal: call('developerPortal'),
  onDiscord: listen('discord'),
  canInstallCable: call('canInstallCable'),
  installCable: call('installCable'),
  cableSite: call('cableSite'),
  addSounds: call('addSounds'),
  removeSound: call('removeSound'),
  soundData: call('soundData'),
  setSoundVolume: call('setSoundVolume'),
  onPlay: listen('play'),
  onStop: listen('stop'),
  onChanged: listen('changed')
})
