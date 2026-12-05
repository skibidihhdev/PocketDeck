const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('clipHost', {
  write: data => ipcRenderer.invoke('clipWrite', data),
  failed: message => ipcRenderer.send('clipFailed', message)
})
