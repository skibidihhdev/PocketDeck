const fs = require('fs')

const symbols = [[0, '☀️'], [2, '🌤️'], [3, '☁️'], [48, '🌫️'], [57, '🌦️'], [67, '🌧️'], [77, '❄️'], [82, '🌧️'], [86, '❄️'], [99, '⛈️']]
const symbol = code => (symbols.find(([max]) => code <= max) || [0, '🌡️'])[1]
const clean = value => String(value || '').trim().slice(0, 200)

function key(action) {
  if (action.type === 'weather') return `weather:${clean(action.city).toLowerCase()}:${action.units === 'f' ? 'f' : 'c'}`
  return action.check === 'file' ? `file:${clean(action.path)}` : `site:${clean(action.url)}`
}

const isInfoKey = value => /^(weather|site|file):/.test(value)

function createInfo({ request = (...args) => fetch(...args), readFile = fs.promises.readFile } = {}) {
  const places = new Map()
  const cache = new Map()

  async function getJson(url) {
    let response
    try {
      response = await request(url, { signal: AbortSignal.timeout(6000) })
    } catch {
      throw new Error('The weather service could not be reached')
    }
    if (!response.ok) throw new Error('The weather service did not answer')
    return response.json()
  }

  async function weather(action) {
    const city = clean(action.city)
    if (!city) throw new Error('Enter a city')
    let place = places.get(city.toLowerCase())
    if (!place) {
      const found = await getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1`)
      place = found.results?.[0]
      if (!place) throw new Error(`"${city}" was not found`)
      places.set(city.toLowerCase(), place)
    }
    const unit = action.units === 'f' ? 'fahrenheit' : 'celsius'
    const data = await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,weather_code&temperature_unit=${unit}`)
    if (!data.current) throw new Error('The weather service sent no data')
    return `${symbol(data.current.weather_code)} ${Math.round(data.current.temperature_2m)}°`
  }

  async function website(action) {
    let url
    try { url = new URL(clean(action.url)) } catch { throw new Error('Enter a full web address, such as https://example.com') }
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only http and https addresses work')
    try {
      const response = await request(url, { signal: AbortSignal.timeout(5000), redirect: 'follow' })
      return response.status < 500 ? '✅ Up' : '❌ Down'
    } catch {
      return '❌ Down'
    }
  }

  async function file(action) {
    const path = clean(action.path)
    if (!path) throw new Error('Choose a text file')
    const text = String(await readFile(path, 'utf8').catch(() => { throw new Error('The file could not be read') })).slice(0, 4000)
    return text.split(/\r?\n/).map(l => l.trim()).find(Boolean)?.slice(0, 24) || '--'
  }

  const load = action => action.type === 'weather' ? weather(action) : action.check === 'file' ? file(action) : website(action)
  const lifetime = action => action.type === 'weather' ? 900000 : action.check === 'file' ? 2000 : 30000

  return {
    key,
    check: load,
    text(action) {
      const id = key(action)
      const hit = cache.get(id)
      const now = Date.now()
      if (!hit || (!hit.pending && now - hit.at > (hit.failed ? Math.min(lifetime(action), 60000) : lifetime(action)))) {
        const pending = load(action).then(
          text => cache.set(id, { at: Date.now(), text }),
          () => cache.set(id, { at: Date.now(), text: hit?.text || '--', failed: true })
        )
        cache.set(id, { ...hit, at: hit?.at || 0, pending })
        pending.finally(() => {})
      }
      return hit?.text ?? '…'
    }
  }
}

module.exports = { createInfo, isInfoKey }
