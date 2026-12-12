const http = require('http')
const crypto = require('crypto')

const redirect = 'http://127.0.0.1:8767/spotify'
const scopes = 'user-read-playback-state user-modify-playback-state user-library-read user-library-modify'

const base64url = bytes => bytes.toString('base64url')

function createSpotify({ store, openUrl, onChange = () => {}, request = (...args) => fetch(...args) }) {
  let listener = null
  let current = { playing: false, title: '', artist: '', art: '', uri: '', liked: false }
  let readAt = 0
  let blockedUntil = 0
  let reading = null
  let error = ''
  let art = { url: '', data: '' }

  const auth = () => store.data.auth.spotify
  const clientId = () => String(store.data.settings.spotify.clientId || '').trim()

  function keep(tokens, id) {
    store.data.auth.spotify = {
      clientId: id,
      access: tokens.access_token,
      refresh: tokens.refresh_token || auth()?.refresh,
      expires: Date.now() + (tokens.expires_in - 60) * 1000
    }
    store.save()
  }

  async function token(body) {
    const response = await request('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body).toString(),
      signal: AbortSignal.timeout(10000)
    })
    const json = await response.json().catch(() => ({}))
    if (!response.ok) {
      const failure = new Error(json.error_description || 'Spotify refused the sign-in')
      failure.code = json.error
      throw failure
    }
    return json
  }

  async function access() {
    const saved = auth()
    if (!saved) throw new Error('Connect Spotify in the Stream tab on your PC first')
    if (Date.now() < saved.expires) return saved.access
    try {
      keep(await token({ grant_type: 'refresh_token', refresh_token: saved.refresh, client_id: saved.clientId }), saved.clientId)
    } catch (failure) {
      if (failure.code === 'invalid_grant') disconnect()
      throw failure
    }
    return auth().access
  }

  async function api(method, path) {
    if (Date.now() < blockedUntil) throw new Error('Spotify asked PocketDeck to slow down. Try again shortly.')
    const response = await request(`https://api.spotify.com/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${await access()}` },
      signal: AbortSignal.timeout(10000)
    })
    if (response.status === 429) {
      blockedUntil = Date.now() + (Number(response.headers.get('retry-after')) || 10) * 1000
      throw new Error('Spotify asked PocketDeck to slow down. Try again shortly.')
    }
    const text = await response.text()
    let json = null
    try { json = JSON.parse(text) } catch {}
    if (response.ok) return json
    if (response.status === 404) throw new Error('Open Spotify and start a song first')
    throw new Error(json?.error?.message || `Spotify error ${response.status}`)
  }

  async function cover(url) {
    if (!url) return ''
    if (art.url === url) return art.data
    try {
      const response = await request(url, { signal: AbortSignal.timeout(10000) })
      const bytes = Buffer.from(await response.arrayBuffer())
      if (!response.ok || bytes.length > 600000) return ''
      art = { url, data: `data:${response.headers.get('content-type') || 'image/jpeg'};base64,${bytes.toString('base64')}` }
      return art.data
    } catch {
      return ''
    }
  }

  async function read() {
    const state = await api('GET', '/me/player')
    const item = state?.item
    if (!item) return { playing: false, title: '', artist: '', art: '', uri: '', liked: false }
    const images = item.album?.images || item.images || []
    const uri = item.uri || ''
    let liked = current.uri === uri && current.liked
    if (current.uri !== uri && uri.startsWith('spotify:track:')) {
      liked = Boolean((await api('GET', `/me/library/contains?uris=${encodeURIComponent(uri)}`))?.[0])
    }
    return {
      playing: Boolean(state.is_playing),
      title: item.name || '',
      artist: (item.artists || []).map(a => a.name).join(', ') || item.show?.name || '',
      art: await cover((images[1] || images[0])?.url),
      uri,
      liked
    }
  }

  function refresh(force = false) {
    if (!auth()) return Promise.resolve(current)
    if (reading) return reading
    if (!force && Date.now() - readAt < 4000) return Promise.resolve(current)
    reading = read().then(next => {
      current = next
      error = ''
    }, failure => {
      error = failure.message
    }).then(() => {
      readAt = Date.now()
      reading = null
      return current
    })
    return reading
  }

  async function run({ command } = {}) {
    if (command === 'nowplaying') command = 'playpause'
    await reading
    await refresh(true)
    if (error) throw new Error(error)
    if (command === 'playpause') {
      await api('PUT', current.playing ? '/me/player/pause' : '/me/player/play')
      current = { ...current, playing: !current.playing }
    } else if (command === 'next' || command === 'previous') {
      await api('POST', `/me/player/${command}`)
    } else if (command === 'like') {
      if (!current.uri.startsWith('spotify:track:')) throw new Error('Only songs can be liked')
      await api(current.liked ? 'DELETE' : 'PUT', `/me/library?uris=${encodeURIComponent(current.uri)}`)
      current = { ...current, liked: !current.liked }
    }
    onChange()
    readAt = command === 'next' || command === 'previous' ? Date.now() - 3000 : Date.now()
  }

  function stopListening() {
    listener?.close()
    listener = null
  }

  async function connect() {
    const id = clientId()
    if (!/^[0-9a-zA-Z]{20,}$/.test(id)) throw new Error('Paste your Spotify client ID first')
    stopListening()
    const verifier = base64url(crypto.randomBytes(48))
    const state = base64url(crypto.randomBytes(16))
    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url, redirect)
      if (url.pathname !== '/spotify' || url.searchParams.get('state') !== state) return res.writeHead(404).end()
      let message = 'Spotify is connected. You can close this tab.'
      try {
        const code = url.searchParams.get('code')
        if (!code) throw new Error('Sign-in was cancelled')
        keep(await token({ grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: id, code_verifier: verifier }), id)
        error = ''
        readAt = 0
      } catch (failure) {
        error = message = failure.message
      }
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', Connection: 'close' }).end(message)
      stopListening()
      onChange()
    })
    await new Promise((resolve, reject) => {
      server.once('error', () => reject(new Error('Port 8767 is in use, so Spotify sign-in cannot start')))
      server.listen(8767, '127.0.0.1', resolve)
    })
    listener = server
    setTimeout(() => server === listener && stopListening(), 300000).unref()
    const challenge = base64url(crypto.createHash('sha256').update(verifier).digest())
    await openUrl(`https://accounts.spotify.com/authorize?${new URLSearchParams({ client_id: id, response_type: 'code', redirect_uri: redirect, scope: scopes, state, code_challenge_method: 'S256', code_challenge: challenge })}`)
  }

  function disconnect() {
    delete store.data.auth.spotify
    store.save()
    current = { playing: false, title: '', artist: '', art: '', uri: '', liked: false }
    error = ''
    onChange()
  }

  return {
    connect,
    disconnect,
    run,
    refresh,
    current: () => current,
    status: () => ({ connected: Boolean(auth()), error, title: current.title, artist: current.artist, redirect }),
    close: stopListening
  }
}

module.exports = { createSpotify, redirect }
