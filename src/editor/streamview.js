let streamInfo = null

function streamLines(info) {
  const { spotify, chat, follows } = info
  const song = spotify.title ? `Playing: ${spotify.title} · ${spotify.artist}` : 'Connected'
  const words = { off: 'not set up', connecting: 'connecting…', reconnecting: 'reconnecting…', connected: 'connected' }
  return {
    spotifyline: spotify.error || (spotify.connected ? song : 'Not connected'),
    twitchline: chat.channel ? `Chat of ${chat.channel}: ${words[chat.twitch]}` : 'Enter your channel name to show its chat',
    youtubeline: `YouTube chat: ${words[chat.youtube] || chat.youtube}`,
    followline: follows.code ? `Enter the code ${follows.code} on the Twitch page that opened` : `Follow alerts: ${follows.connected ? follows.state : 'not connected'}`
  }
}

async function refreshStream() {
  streamInfo = await window.deck.streamStatus()
  for (const [id, text] of Object.entries(streamLines(streamInfo))) {
    const node = document.getElementById(id)
    if (node) node.textContent = text
  }
  const list = document.getElementById('streamchat')
  if (list) list.replaceChildren(...streamInfo.messages.map(m => el('p', { className: 'muted', textContent: m.kind === 'event' ? `★ ${m.text}` : `${m.name}: ${m.text}` })))
  const spotify = document.getElementById('spotifybutton')
  if (spotify) spotify.textContent = streamInfo.spotify.connected ? 'Disconnect Spotify' : 'Connect Spotify'
  const twitch = document.getElementById('twitchbutton')
  if (twitch) twitch.textContent = streamInfo.follows.connected ? 'Disconnect Twitch' : 'Connect Twitch'
}

async function streamView() {
  const { spotify, twitch, youtube, autoclip } = state.settings
  streamInfo = await window.deck.streamStatus()

  const setting = (label, target, key, placeholder, type = 'text') => field(label, el('input', {
    type,
    placeholder,
    value: target[key] ?? '',
    onchange: async e => {
      target[key] = e.target.value.trim()
      await flush()
      refreshStream()
    }
  }))
  const check = (label, target, key) => el('label', { className: 'check' },
    el('input', { type: 'checkbox', checked: target[key], onchange: e => { target[key] = e.target.checked; save() } }), label)
  const number = (label, target, key, min, max) => field(label, el('input', {
    type: 'number', min, max, value: target[key],
    onchange: e => { target[key] = Math.min(Math.max(Number(e.target.value) || min, min), max); e.target.value = target[key]; save() }
  }))
  const toggle = (id, connected, name, connect, disconnect) => {
    const node = button(connected ? `Disconnect ${name}` : `Connect ${name}`, async () => {
      await flush()
      if (node.textContent.startsWith('Disconnect')) await disconnect()
      else {
        const failure = await connect()
        if (failure) toast(failure)
      }
      refreshStream()
    }, 'primary')
    node.id = id
    return node
  }
  const note = text => el('p', { className: 'muted', textContent: text })
  const lines = streamLines(streamInfo)
  const line = id => el('p', { id, className: 'muted', textContent: lines[id] })
  setTimeout(refreshStream)

  return el('section', { className: 'page' },
    el('div', { className: 'card' },
      el('strong', { textContent: 'Spotify' }),
      note(`Needs Premium. Create an app on the Spotify dashboard, add this redirect URI exactly: ${streamInfo.spotify.redirect} and tick "Web API". Then paste its client ID here.`),
      setting('Client ID', spotify, 'clientId', ''),
      line('spotifyline'),
      el('div', { className: 'row' },
        toggle('spotifybutton', streamInfo.spotify.connected, 'Spotify', window.deck.spotifyConnect, window.deck.spotifyDisconnect),
        button('Open Spotify dashboard', () => window.deck.streamSite('spotify')))),
    el('div', { className: 'card' },
      el('strong', { textContent: 'Stream chat' }),
      setting('Twitch channel', twitch, 'channel', 'yourname'),
      line('twitchline'),
      setting('YouTube API key (only for YouTube chat)', youtube, 'apiKey', '', 'password'),
      setting('Link to your live YouTube stream', youtube, 'video', 'https://youtube.com/watch?v=…'),
      number('Check YouTube every (seconds)', youtube, 'every', 4, 60),
      line('youtubeline'),
      note('YouTube limits daily use. At 8 seconds you get roughly 4 hours of chat a day; a higher number lasts longer.'),
      el('div', { className: 'row' }, button('Get a YouTube API key', () => window.deck.streamSite('youtube'))),
      el('div', { id: 'streamchat' })),
    el('div', { className: 'card' },
      el('strong', { textContent: 'Auto clips' }),
      check('Save a clip automatically', autoclip, 'enabled'),
      check('On a Twitch raid', autoclip.events, 'raid'),
      check('On a sub or gifted sub', autoclip.events, 'sub'),
      check('On a new follower (needs follow alerts below)', autoclip.events, 'follow'),
      check('When chat gets really fast', autoclip, 'chatSpike'),
      number('Fast means this many times the usual speed', autoclip, 'factor', 2, 20),
      number('And at least this many messages in 10 seconds', autoclip, 'minimum', 3, 200),
      number('Wait before saving, to catch the reaction (seconds)', autoclip, 'delay', 0, 60),
      number('Shortest time between auto clips (seconds)', autoclip, 'cooldown', 15, 3600),
      note('Clipping must be on in the Clips tab. Fast chat detection needs about 30 seconds of chat first.')),
    el('div', { className: 'card' },
      el('strong', { textContent: 'Follow alerts (optional)' }),
      note('Raids and subs work without this. For follows, create an app on the Twitch developer console with client type "Public" and redirect URL http://localhost, then paste its client ID. Sign in as the channel owner or a moderator.'),
      setting('Twitch client ID', twitch, 'clientId', ''),
      line('followline'),
      el('div', { className: 'row' },
        toggle('twitchbutton', streamInfo.follows.connected, 'Twitch', window.deck.twitchConnect, window.deck.twitchDisconnect),
        button('Open Twitch console', () => window.deck.streamSite('twitch')))))
}
