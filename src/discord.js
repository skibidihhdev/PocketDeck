const net = require('net')
const crypto = require('crypto')

const base = ['rpc', 'identify', 'rpc.voice.read', 'rpc.voice.write']
const extras = ['rpc.video.read', 'rpc.video.write', 'rpc.screenshare.read', 'rpc.screenshare.write']
const redirect = 'http://localhost'

const pipePaths = () => Array.from({ length: 10 }, (_, i) => `\\\\?\\pipe\\discord-ipc-${i}`)

function frame(op, payload) {
  const body = Buffer.from(JSON.stringify(payload))
  const head = Buffer.alloc(8)
  head.writeInt32LE(op, 0)
  head.writeInt32LE(body.length, 4)
  return Buffer.concat([head, body])
}

function openPipe(path) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(path)
    socket.once('error', reject)
    socket.once('connect', () => {
      socket.removeListener('error', reject)
      resolve(socket)
    })
  })
}

async function openClient(paths, clientId, onEvent, onClose) {
  let socket
  for (const path of paths) {
    socket = await openPipe(path).catch(() => null)
    if (socket) break
  }
  if (!socket) throw new Error('Discord is not running')

  const pending = new Map()
  let buffer = Buffer.alloc(0)
  let closed = false
  let ready
  const handshake = new Promise((resolve, reject) => { ready = { resolve, reject } })

  const fail = reason => {
    if (closed) return
    closed = true
    const error = new Error(reason)
    ready.reject(error)
    pending.forEach(p => p.reject(error))
    pending.clear()
    socket.destroy()
    onClose()
  }

  const receive = (op, message) => {
    if (op === 2) return fail(message.message || 'Discord closed the connection')
    if (op === 3) return socket.write(frame(4, message))
    if (op !== 1) return
    if (message.cmd === 'DISPATCH') {
      return message.evt === 'READY' ? ready.resolve() : onEvent(message.evt, message.data)
    }
    const request = pending.get(message.nonce)
    if (!request) return
    pending.delete(message.nonce)
    if (message.evt === 'ERROR') {
      request.reject(Object.assign(new Error(message.data?.message || 'Discord refused the request'), { code: message.data?.code }))
    } else {
      request.resolve(message.data)
    }
  }

  socket.on('data', chunk => {
    buffer = Buffer.concat([buffer, chunk])
    while (buffer.length >= 8) {
      const length = buffer.readInt32LE(4)
      if (length < 0 || length > 8e6) return fail('Bad data from Discord')
      if (buffer.length < 8 + length) break
      const op = buffer.readInt32LE(0)
      const body = buffer.subarray(8, 8 + length)
      buffer = buffer.subarray(8 + length)
      try { receive(op, JSON.parse(body)) } catch { return fail('Bad data from Discord') }
    }
  })
  socket.on('error', () => fail('Lost the connection to Discord'))
  socket.on('close', () => fail('Lost the connection to Discord'))

  socket.write(frame(0, { v: 1, client_id: clientId }))
  const timer = setTimeout(() => fail('Discord did not answer'), 8000)
  await handshake.finally(() => clearTimeout(timer))

  return {
    request(cmd, args = {}, { evt, timeout = 8000 } = {}) {
      if (closed) return Promise.reject(new Error('Discord is not connected'))
      return new Promise((resolve, reject) => {
        const nonce = crypto.randomUUID()
        const timer = setTimeout(() => {
          pending.delete(nonce)
          reject(new Error('Discord did not answer'))
        }, timeout)
        pending.set(nonce, {
          resolve: data => { clearTimeout(timer); resolve(data) },
          reject: error => { clearTimeout(timer); reject(error) }
        })
        socket.write(frame(1, { cmd, args, evt, nonce }))
      })
    },
    close: () => fail('Disconnected')
  }
}

function createDiscord({ store, onChange, paths = pipePaths(), fetcher = fetch }) {
  let client = null
  let connecting = null
  let retry = null
  let stopped = false
  let message = 'Not connected'
  let features = { video: false, screenshare: false }
  let state = {}

  const settings = () => store.data.settings.discord
  const status = () => ({ connected: Boolean(client), message, features, state })

  const update = patch => {
    state = { ...state, ...patch }
    onChange(status())
  }

  const onEvent = (event, data) => {
    if (event === 'VOICE_SETTINGS_UPDATE') update({ mute: data.mute || data.deaf, deafen: data.deaf })
    if (event === 'VIDEO_STATE_UPDATE') update({ video: Boolean(data.active) })
    if (event === 'SCREENSHARE_STATE_UPDATE') update({ screenshare: Boolean(data.active) })
  }

  async function token(params) {
    const { clientId, clientSecret } = settings()
    const response = await fetcher('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...params }),
      signal: AbortSignal.timeout(10000)
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(`Discord login failed: ${body.error_description || body.error || response.status}`)
    return body
  }

  async function authorize(connection) {
    const ask = scopes => connection.request('AUTHORIZE', { client_id: settings().clientId, scopes }, { timeout: 90000 })
    const result = await ask([...base, ...extras]).catch(error => {
      if (/scope/i.test(error.message)) return ask(base)
      throw error
    })
    return token({ grant_type: 'authorization_code', code: result.code, redirect_uri: redirect })
  }

  async function open(interactive) {
    clearTimeout(retry)
    const { clientId, clientSecret } = settings()
    if (!clientId || !clientSecret) throw new Error('Enter the Client ID and Client Secret first')
    const saved = store.data.discordAuth
    if (!interactive && !saved) return
    let connection
    connection = await openClient(paths, clientId, onEvent, () => {
      if (client !== connection) return
      client = null
      message = 'Lost the connection to Discord'
      state = {}
      onChange(status())
      schedule()
    })
    try {
      const auth = interactive
        ? await authorize(connection)
        : await token({ grant_type: 'refresh_token', refresh_token: saved.refreshToken })
      store.data.discordAuth = { refreshToken: auth.refresh_token }
      store.save()
      const { scopes = [] } = await connection.request('AUTHENTICATE', { access_token: auth.access_token })
      const subscribe = evt => connection.request('SUBSCRIBE', {}, { evt }).then(() => true, () => false)
      client = connection
      state = {}
      const voice = await connection.request('GET_VOICE_SETTINGS')
      onEvent('VOICE_SETTINGS_UPDATE', voice)
      await subscribe('VOICE_SETTINGS_UPDATE')
      features = {
        video: scopes.includes('rpc.video.write') && await subscribe('VIDEO_STATE_UPDATE'),
        screenshare: scopes.includes('rpc.screenshare.write') && await subscribe('SCREENSHARE_STATE_UPDATE')
      }
      message = 'Connected'
      onChange(status())
    } catch (error) {
      if (client === connection) client = null
      connection.close()
      throw error
    }
  }

  function connect(interactive) {
    if (connecting) return connecting
    stopped = false
    connecting = open(interactive)
      .then(() => '', error => {
        message = error.message
        onChange(status())
        if (!interactive) schedule()
        return error.message
      })
      .finally(() => { connecting = null })
    return connecting
  }

  function schedule() {
    clearTimeout(retry)
    if (stopped || !store.data.discordAuth) return
    retry = setTimeout(() => connect(false), 15000)
    retry.unref?.()
  }

  function close() {
    stopped = true
    clearTimeout(retry)
    const current = client
    client = null
    current?.close()
    state = {}
    message = 'Not connected'
  }

  const need = () => {
    if (!client) throw new Error('Discord is not connected')
    return client
  }

  const voice = async change => {
    const connection = need()
    const current = await connection.request('GET_VOICE_SETTINGS')
    await connection.request('SET_VOICE_SETTINGS', change(current))
  }

  async function screenshare(wanted) {
    const connection = need()
    if (!features.screenshare) throw new Error('Discord did not allow screen share control')
    if (wanted !== undefined && state.screenshare === wanted) return
    if (wanted === false && state.screenshare === undefined) throw new Error('Screen share state is unknown, stop it on your PC')
    await connection.request('TOGGLE_SCREENSHARE')
  }

  const commands = {
    mute: () => voice(v => v.deaf ? { deaf: false, mute: false } : { mute: !v.mute }),
    muteon: () => voice(() => ({ mute: true })),
    muteoff: () => voice(() => ({ deaf: false, mute: false })),
    deafen: () => voice(v => ({ deaf: !v.deaf })),
    noise: () => voice(v => ({ noise_suppression: !v.noise_suppression })),
    mode: () => voice(v => ({ mode: { type: v.mode.type === 'PUSH_TO_TALK' ? 'VOICE_ACTIVITY' : 'PUSH_TO_TALK' } })),
    join: a => {
      if (!a.channelId) throw new Error('No voice channel chosen')
      return need().request('SELECT_VOICE_CHANNEL', { channel_id: a.channelId, force: true })
    },
    leave: () => need().request('SELECT_VOICE_CHANNEL', { channel_id: null }),
    video: () => {
      if (!features.video) throw new Error('Discord did not allow camera control')
      return need().request('TOGGLE_VIDEO')
    },
    screenshare: () => screenshare(),
    screenstart: () => screenshare(true),
    screenstop: () => screenshare(false)
  }

  return {
    status,
    connect,
    close,
    disconnect() {
      close()
      delete store.data.discordAuth
      store.save()
      onChange(status())
    },
    async run(action) {
      if (!Object.hasOwn(commands, action.command)) throw new Error('Unknown Discord command')
      await commands[action.command](action)
    },
    async guilds() {
      const { guilds } = await need().request('GET_GUILDS')
      return guilds.map(g => ({ id: g.id, name: g.name }))
    },
    async channels(guildId) {
      const { channels } = await need().request('GET_CHANNELS', { guild_id: guildId })
      return channels.filter(c => c.type === 2 || c.type === 13).map(c => ({ id: c.id, name: c.name }))
    }
  }
}

module.exports = { createDiscord }
