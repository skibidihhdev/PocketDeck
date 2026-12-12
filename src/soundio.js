const path = require('path')

const maxSound = 20 * 1024 * 1024
const maxPack = 200 * 1024 * 1024
const extensions = ['mp3', 'wav', 'ogg', 'm4a', 'flac']

function sniff(bytes) {
  const text = (start, end) => bytes.subarray(start, end).toString('latin1')
  if (bytes.length < 12) return null
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WAVE') return 'wav'
  if (text(0, 4) === 'OggS') return 'ogg'
  if (text(0, 4) === 'fLaC') return 'flac'
  if (text(4, 8) === 'ftyp') return 'm4a'
  if (text(0, 3) === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 && (bytes[1] & 0x06) !== 0)) return 'mp3'
  return null
}

function nameFrom(url) {
  const last = url.pathname.split('/').filter(Boolean).pop() || 'Sound'
  let name = last
  try { name = decodeURIComponent(last) } catch {}
  return path.posix.parse(name).name.replace(/[_]+/g, ' ').slice(0, 80) || 'Sound'
}

async function download(address, request = (...args) => fetch(...args)) {
  let url
  try { url = new URL(String(address).trim()) } catch { throw new Error('Enter a full link, such as https://example.com/sound.mp3') }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only http and https links work')
  const tooBig = () => new Error('That file is larger than 20 MB')
  let response
  const chunks = []
  try {
    response = await request(url, { signal: AbortSignal.timeout(30000), redirect: 'follow' })
    if (!response.ok) throw new Error(`The link answered with error ${response.status}`)
    if (Number(response.headers.get('content-length')) > maxSound) throw tooBig()
    let size = 0
    for await (const chunk of response.body) {
      size += chunk.length
      if (size > maxSound) throw tooBig()
      chunks.push(Buffer.from(chunk))
    }
  } catch (error) {
    if (/larger than|answered with/.test(error.message)) throw error
    throw new Error('The link could not be downloaded')
  }
  const bytes = Buffer.concat(chunks)
  const extension = sniff(bytes)
  if (!extension) throw new Error('That link is not a direct audio file (MP3, WAV, OGG, M4A or FLAC)')
  return { name: nameFrom(url), extension, bytes }
}

function buildPack(sounds, read) {
  if (!sounds.length) throw new Error('There are no sounds to export')
  let total = 0
  const entries = sounds.map(sound => {
    const bytes = read(sound)
    total += bytes.length
    if (total > maxPack) throw new Error('A sound pack can hold up to 200 MB')
    return { name: sound.name, volume: sound.volume ?? 100, data: bytes.toString('base64') }
  })
  return JSON.stringify({ format: 'pocketdeck-sounds', version: 1, sounds: entries })
}

function parsePack(text) {
  let pack
  try { pack = JSON.parse(text) } catch { throw new Error('That file is not a sound pack') }
  if (pack?.format !== 'pocketdeck-sounds' || !Array.isArray(pack.sounds)) throw new Error('That file is not a sound pack')
  const sounds = []
  let skipped = 0
  for (const entry of pack.sounds.slice(0, 500)) {
    const bytes = Buffer.from(String(entry?.data || ''), 'base64')
    const extension = bytes.length <= maxSound && sniff(bytes)
    if (!extension) { skipped++; continue }
    sounds.push({ name: String(entry.name || 'Sound'), volume: Number(entry.volume), extension, bytes })
  }
  return { sounds, skipped: skipped + Math.max(pack.sounds.length - 500, 0) }
}

module.exports = { sniff, download, buildPack, parsePack, extensions, maxPack }
