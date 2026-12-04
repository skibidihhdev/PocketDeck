const fs = require('fs')
const path = require('path')
const { execFile } = require('child_process')

function createCable({ packaged, resources }) {
  const folder = packaged ? path.join(resources, 'vbcable') : path.join(__dirname, '..', 'vendor', 'vbcable')
  const setup = path.join(folder, 'VBCABLE_Setup_x64.exe')

  return {
    available: () => process.platform === 'win32' && fs.existsSync(setup),
    install: () => new Promise(resolve => {
      const quote = text => `'${text.replace(/'/g, "''")}'`
      const command = `$ErrorActionPreference = 'Stop'; Start-Process -FilePath ${quote(setup)} -WorkingDirectory ${quote(folder)} -ArgumentList '-i','-h' -Verb RunAs -Wait`
      execFile('powershell.exe', ['-NoProfile', '-Command', command], { windowsHide: true }, error => {
        resolve(error ? 'The microphone setup was cancelled or failed' : '')
      })
    })
  }
}

module.exports = { createCable }
