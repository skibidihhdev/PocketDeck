const WebSocket = require('ws')

const unescapeTag = value => value.replace(/\\(.)/g, (_, c) => ({ s: ' ', ':': ';', '\\': '\\', r: '', n: '' })[c] ?? c)

function parseIrc(line) {
  const match = /^(?:@(\S+) )?(?::(\S+) )?(\S+)(?: ([^:]*?))?(?: ?:(.*))?$/.exec(line)
  if (!match) return null
  const [, tagText, prefix = '', command, params = '', trailing = ''] = match
  const tags = Object.fromEntries((tagText || '').split(';').filter(Boolean).map(pair => {
    const at = pair.indexOf('=')
    return [pair.slice(0, at), unescapeTag(pair.slice(at + 1))]
  }))
  return { tags, prefix, command, params: params.trim().split(' ').filter(Boolean), text: trailing }
}

const channelName = value => {
  const name = String(value || '').trim().toLowerCase().replace(/^.*twitch\.tv\//, '').replace(/^[#@]/, '').split(/[/?]/)[0]
  return /^[a-z0-9_]{1,25}$/.test(name) ? name : ''
}

const videoId = value => {
  const text = String(value || '').trim()
  const found = /(?:v=|youtu\.be\/|\/live\/|\/video\/)([\w-]{11})/.exec(text)
  return found ? found[1] : /^[\w-]{11}$/.test(text) ? text : ''
}

function createChat({ store, onChange = () => {}, onMessage = () => {}, onEvent = () => {}, wanted = () => true, request = (...args) => fetch(...args), connect = url => new WebSocket(url) }) {
  let messages = []
  let count = 0
  let closed = false
  const twitch = { channel: '', socket: null, timer: null, state: 'off' }
  const youtube = { key: '', timer: null, state: 'off', chat: '', page: '', run: 0 }

  function add(message) {
    messages = [...messages, { id: String(++count), at: Date.now(), color: '', kind: 'chat', ...message }].slice(-60)
    onChange()
  }

  function twitchLine(line) {
    const irc = parseIrc(line)
    if (!irc) return
    const { tags, command, text } = irc
    if (command === 'PING') return twitch.socket?.send(`PONG :${text}`)
    if (command === 'RECONNECT') return twitch.socket?.close()
    if (command === 'JOIN') {
      twitch.state = 'connected'
      return onChange()
    }
    const name = tags['display-name'] || irc.prefix.split('!')[0]
    if (command === 'PRIVMSG') {
      const body = text.replace(/^\x01ACTION (.*)\x01$/, '$1')
      const message = { platform: 'twitch', ref: tags.id, user: tags.login || irc.prefix.split('!')[0], name, color: /^#[0-9a-f]{6}$/i.test(tags.color) ? tags.color : '', text: body.slice(0, 500) }
      add(message)
      onMessage({ at: Date.now() })
    } else if (command === 'USERNOTICE') {
      const kind = tags['msg-id'] || ''
      const type = kind === 'raid' ? 'raid' : /^(sub|resub|subgift|submysterygift)$/.test(kind) ? 'sub' : ''
      if (!type) return
      add({ platform: 'twitch', kind: 'event', name, text: [tags['system-msg'], text].filter(Boolean).join(' ').slice(0, 500) })
      onEvent(type)
    } else if (command === 'CLEARMSG') {
      messages = messages.filter(m => m.ref !== tags['target-msg-id'])
      onChange()
    } else if (command === 'CLEARCHAT') {
      messages = messages.filter(m => m.platform !== 'twitch' || (text && m.user !== text))
      onChange()
    }
  }

  function stopTwitch() {
    clearTimeout(twitch.timer)
    const old = twitch.socket
    twitch.socket = null
    old?.removeAllListeners()
    old?.on('error', () => {})
    old?.close()
    twitch.state = 'off'
  }

  function startTwitch() {
    const socket = twitch.socket = connect('wss://irc-ws.chat.twitch.tv:443')
    twitch.state = 'connecting'
    socket.on('open', () => {
      socket.send('CAP REQ :twitch.tv/tags twitch.tv/commands')
      socket.send(`NICK justinfan${10000 + Math.floor(Math.random() * 80000)}`)
      socket.send(`JOIN #${twitch.channel}`)
    })
    socket.on('message', raw => String(raw).split('\r\n').filter(Boolean).forEach(twitchLine))
    socket.on('error', () => {})
    socket.on('close', () => {
      if (closed || twitch.socket !== socket) return
      twitch.state = 'reconnecting'
      onChange()
      twitch.timer = setTimeout(startTwitch, 5000)
    })
  }

  async function google(path, query) {
    const response = await request(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams(query)}`, { signal: AbortSignal.timeout(10000) })
    const json = await response.json().catch(() => ({}))
    if (response.ok) return json
    const reason = json.error?.errors?.[0]?.reason || ''
    const failure = new Error(reason === 'quotaExceeded' ? 'The daily YouTube limit is used up' : json.error?.message || `YouTube error ${response.status}`)
    failure.slow = reason === 'quotaExceeded'
    throw failure
  }

  async function pollYoutube(run) {
    const settings = store.data.settings.youtube
    const [key, video] = youtube.key.split('|')
    let delay = Math.min(Math.max(Number(settings.every) || 8, 4), 60) * 1000
    try {
      if (wanted()) {
        if (!youtube.chat) {
          const found = await google('videos', { part: 'liveStreamingDetails', id: video, key })
          youtube.chat = found.items?.[0]?.liveStreamingDetails?.activeLiveChatId || ''
          if (!youtube.chat) throw Object.assign(new Error('That video is not live right now'), { slow: true })
          youtube.page = ''
        }
        const query = { part: 'snippet,authorDetails', liveChatId: youtube.chat, maxResults: 200, key }
        if (youtube.page) query.pageToken = youtube.page
        const data = await google('liveChat/messages', query)
        if (run !== youtube.run) return
        const backlog = !youtube.page
        youtube.page = data.nextPageToken || ''
        youtube.state = 'connected'
        for (const item of (data.items || []).slice(backlog ? -20 : 0)) {
          const text = item.snippet?.displayMessage
          if (!text) continue
          const event = item.snippet.type !== 'textMessageEvent'
          const at = Date.parse(item.snippet.publishedAt) || Date.now()
          add({ platform: 'youtube', kind: event ? 'event' : 'chat', name: item.authorDetails?.displayName || '', text: text.slice(0, 500) })
          if (backlog) continue
          if (!event) onMessage({ at })
          else if (/newSponsor|membership|superChat|superSticker/i.test(item.snippet.type)) onEvent('sub')
        }
        delay = Math.max(delay, data.pollingIntervalMillis || 0)
        onChange()
      }
    } catch (error) {
      if (run !== youtube.run) return
      youtube.state = error.message
      if (error.slow) delay = 120000
      else youtube.chat = ''
      onChange()
    }
    if (run === youtube.run && !closed) youtube.timer = setTimeout(() => pollYoutube(run), delay)
  }

  function sync() {
    const channel = channelName(store.data.settings.twitch.channel)
    if (channel !== twitch.channel) {
      stopTwitch()
      messages = messages.filter(m => m.platform !== 'twitch')
      twitch.channel = channel
      if (channel) startTwitch()
      onChange()
    }
    const { apiKey, video } = store.data.settings.youtube
    const id = videoId(video)
    const key = apiKey && id ? `${apiKey.trim()}|${id}` : ''
    if (key !== youtube.key) {
      clearTimeout(youtube.timer)
      youtube.run++
      youtube.key = key
      youtube.chat = ''
      youtube.state = key ? 'connecting' : 'off'
      messages = messages.filter(m => m.platform !== 'youtube')
      if (key) pollYoutube(youtube.run)
      onChange()
    }
  }

  return {
    sync,
    add,
    messages: () => messages,
    status: () => ({ twitch: twitch.state, channel: twitch.channel, youtube: youtube.state }),
    close() {
      closed = true
      youtube.run++
      clearTimeout(youtube.timer)
      stopTwitch()
    }
  }
}

module.exports = { createChat, parseIrc, channelName, videoId }
