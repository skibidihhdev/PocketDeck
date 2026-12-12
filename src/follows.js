const WebSocket = require('ws')

const scope = 'moderator:read:followers'

function createFollows({ store, openUrl, onFollow, onChange = () => {}, request = (...args) => fetch(...args), connect = url => new WebSocket(url) }) {
  let socket = null
  let state = 'off'
  let code = ''
  let attempt = 0
  let watching = ''
  let timer = null
  let quiet = null

  const auth = () => store.data.auth.twitch

  const report = (next, userCode = '') => {
    state = next
    code = userCode
    onChange()
  }

  async function form(url, body) {
    const response = await request(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString(), signal: AbortSignal.timeout(10000) })
    return { ok: response.ok, json: await response.json().catch(() => ({})) }
  }

  function keep(tokens, clientId) {
    store.data.auth.twitch = { clientId, access: tokens.access_token, refresh: tokens.refresh_token }
    store.save()
  }

  async function renew() {
    const saved = auth()
    const { ok, json } = await form('https://id.twitch.tv/oauth2/token', { grant_type: 'refresh_token', refresh_token: saved.refresh, client_id: saved.clientId })
    if (!ok) {
      disconnect()
      throw new Error('Connect Twitch again')
    }
    keep(json, saved.clientId)
  }

  async function helix(path, body, retried = false) {
    const response = await request(`https://api.twitch.tv/helix/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${auth().access}`, 'Client-Id': auth().clientId, ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(10000)
    })
    if (response.status === 401 && !retried) {
      await renew()
      return helix(path, body, true)
    }
    const json = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(json.message || `Twitch error ${response.status}`)
    return json
  }

  function drop(target) {
    target?.removeAllListeners()
    target?.on('error', () => {})
    target?.close()
  }

  function stop() {
    clearTimeout(timer)
    clearTimeout(quiet)
    drop(socket)
    socket = null
    watching = ''
  }

  function retry(message) {
    const channel = watching
    stop()
    report(message)
    timer = setTimeout(() => start(channel), 30000)
  }

  function open(url, userId, broadcaster, previous) {
    const mine = socket = connect(url)
    const alive = seconds => {
      clearTimeout(quiet)
      quiet = setTimeout(() => retry('Reconnecting'), (seconds + 15) * 1000)
    }
    let keepalive = 30
    alive(keepalive)
    mine.on('error', () => {})
    mine.on('close', () => socket === mine && retry('Reconnecting'))
    mine.on('message', async raw => {
      let message
      try { message = JSON.parse(raw) } catch { return }
      const kind = message.metadata?.message_type
      alive(keepalive)
      if (kind === 'session_welcome') {
        keepalive = message.payload.session.keepalive_timeout_seconds || 30
        alive(keepalive)
        if (previous) return drop(previous)
        try {
          await helix('eventsub/subscriptions', { type: 'channel.follow', version: '2', condition: { broadcaster_user_id: broadcaster, moderator_user_id: userId }, transport: { method: 'websocket', session_id: message.payload.session.id } })
          report('connected')
        } catch (error) {
          stop()
          report(error.message)
        }
      } else if (kind === 'session_reconnect') {
        open(message.payload.session.reconnect_url, userId, broadcaster, mine)
      } else if (kind === 'notification' && message.metadata.subscription_type === 'channel.follow') {
        onFollow(String(message.payload.event.user_name || 'Someone'))
      } else if (kind === 'revocation') {
        stop()
        report('Twitch removed the permission. Connect again.')
      }
    })
  }

  async function start(channel) {
    stop()
    if (!auth() || !channel) return report('off')
    watching = channel
    report('connecting')
    try {
      const [me] = (await helix('users')).data
      const [owner] = (await helix(`users?login=${encodeURIComponent(channel)}`)).data
      if (!owner) throw new Error('That Twitch channel does not exist')
      if (watching === channel) open('wss://eventsub.wss.twitch.tv/ws', me.id, owner.id)
    } catch (error) {
      if (!auth()) return
      watching = channel
      retry(error.message)
    }
  }

  async function connectAccount(channel) {
    const clientId = String(store.data.settings.twitch.clientId || '').trim()
    if (!clientId) throw new Error('Paste your Twitch client ID first')
    if (!channel) throw new Error('Enter your Twitch channel name first')
    const mine = ++attempt
    const { ok, json } = await form('https://id.twitch.tv/oauth2/device', { client_id: clientId, scopes: scope })
    if (!ok) throw new Error(json.message || 'Twitch refused the client ID')
    report('waiting', json.user_code)
    await openUrl(json.verification_uri)
    const deadline = Date.now() + json.expires_in * 1000
    const poll = async () => {
      if (mine !== attempt) return
      const result = await form('https://id.twitch.tv/oauth2/token', { client_id: clientId, scopes: scope, device_code: json.device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }).catch(() => null)
      if (mine !== attempt) return
      if (result?.ok) {
        keep(result.json, clientId)
        return start(channel)
      }
      if (Date.now() > deadline || (result && result.json.message !== 'authorization_pending')) return report(result?.json.message || 'The code expired')
      timer = setTimeout(poll, (json.interval || 5) * 1000)
    }
    clearTimeout(timer)
    timer = setTimeout(poll, (json.interval || 5) * 1000)
  }

  function disconnect() {
    attempt++
    stop()
    delete store.data.auth.twitch
    store.save()
    report('off')
  }

  return {
    connect: connectAccount,
    disconnect,
    sync(channel) {
      if (auth() && channel !== watching && state !== 'waiting') start(channel)
    },
    status: () => ({ connected: Boolean(auth()), state, code }),
    close() {
      attempt++
      stop()
    }
  }
}

module.exports = { createFollows }
