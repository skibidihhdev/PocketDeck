const crypto = require('crypto')
const WebSocket = require('ws')

const hash = text => crypto.createHash('sha256').update(text).digest('base64')

function obsRequest({ host, port, password }, requestType, requestData = {}) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://${host}:${port}`)
    const finish = (error, result) => {
      clearTimeout(timer)
      socket.removeAllListeners()
      socket.on('error', () => {})
      socket.close()
      error ? reject(error) : resolve(result)
    }
    const timer = setTimeout(() => finish(new Error('OBS did not answer')), 4000)

    socket.on('error', () => finish(new Error('Cannot reach OBS')))
    socket.on('close', code => finish(new Error(code === 4009 ? 'Wrong OBS password' : 'OBS closed the connection')))
    socket.on('message', raw => {
      const { op, d } = JSON.parse(raw)
      if (op === 0) {
        const identify = { rpcVersion: 1, eventSubscriptions: 0 }
        if (d.authentication) {
          const secret = hash(password + d.authentication.salt)
          identify.authentication = hash(secret + d.authentication.challenge)
        }
        socket.send(JSON.stringify({ op: 1, d: identify }))
      } else if (op === 2) {
        socket.send(JSON.stringify({ op: 6, d: { requestType, requestId: '1', requestData } }))
      } else if (op === 7) {
        const { result, comment } = d.requestStatus
        result ? finish(null, d.responseData) : finish(new Error(comment || 'OBS refused the request'))
      }
    })
  })
}

module.exports = { obsRequest }
