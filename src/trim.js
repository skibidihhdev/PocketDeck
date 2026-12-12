const { buildMp4 } = require('./clips/mp4')

function boxes(buffer, start, end) {
  const out = []
  for (let at = start; at + 8 <= end;) {
    const size = buffer.readUInt32BE(at)
    if (size < 8 || at + size > end) break
    out.push({ type: buffer.toString('latin1', at + 4, at + 8), start: at + 8, end: at + size })
    at += size
  }
  return out
}

function find(buffer, parent, path) {
  let node = parent
  for (const type of path.split('/')) {
    node = node && boxes(buffer, node.start, node.end).find(b => b.type === type)
  }
  return node
}

function readTrack(buffer, trak) {
  const stbl = find(buffer, trak, 'mdia/minf/stbl')
  const mdhd = find(buffer, trak, 'mdia/mdhd')
  const handler = find(buffer, trak, 'mdia/hdlr')
  if (!stbl || !mdhd || !handler) throw new Error('This file cannot be trimmed')
  if (!buffer.toString('latin1', handler.start, handler.end).includes('PocketDeck')) throw new Error('Only clips recorded by PocketDeck can be trimmed')
  const kind = buffer.toString('latin1', handler.start + 8, handler.start + 12) === 'vide' ? 'video' : 'audio'
  const scale = buffer.readUInt32BE(mdhd.start + 12)
  const table = name => {
    const node = find(buffer, stbl, name)
    return node ? node.start + 4 : 0
  }
  const sizesAt = table('stsz')
  const total = buffer.readUInt32BE(sizesAt + 4)
  const offsetsAt = table('stco')
  const keys = new Set()
  const keysAt = table('stss')
  if (keysAt) for (let i = 0; i < buffer.readUInt32BE(keysAt); i++) keys.add(buffer.readUInt32BE(keysAt + 4 + i * 4) - 1)

  const elst = find(buffer, trak, 'edts/elst')
  let time = elst ? buffer.readUInt32BE(elst.start + 8) * 1000 : 0
  const samples = []
  const timesAt = table('stts')
  for (let run = 0, i = 0; run < buffer.readUInt32BE(timesAt); run++) {
    const repeat = buffer.readUInt32BE(timesAt + 4 + run * 8)
    const duration = buffer.readUInt32BE(timesAt + 8 + run * 8) * 1e6 / scale
    for (let n = 0; n < repeat; n++, i++) {
      const offset = buffer.readUInt32BE(offsetsAt + 4 + i * 4)
      const size = buffer.readUInt32BE(sizesAt + 8 + i * 4)
      samples.push({ data: buffer.subarray(offset, offset + size), time, end: time + duration, key: kind === 'audio' || keys.has(i) })
      time += duration
    }
  }
  if (samples.length !== total) throw new Error('This file cannot be trimmed')

  const entry = boxes(buffer, find(buffer, stbl, 'stsd').start + 8, find(buffer, stbl, 'stsd').end)[0]
  const track = { samples, kind }
  if (kind === 'video') {
    track.width = buffer.readUInt16BE(entry.start + 24)
    track.height = buffer.readUInt16BE(entry.start + 26)
    const config = boxes(buffer, entry.start + 78, entry.end).find(b => b.type === 'avcC')
    track.description = buffer.subarray(config.start, config.end)
  } else {
    track.codec = entry.type === 'Opus' ? 'opus' : 'mp4a'
    track.channels = buffer.readUInt16BE(entry.start + 16)
    track.sampleRate = scale
    track.bitrate = 192000
    const esds = boxes(buffer, entry.start + 28, entry.end).find(b => b.type === 'esds')
    if (esds) {
      for (let at = esds.start + 4; at + 2 <= esds.end;) {
        const tag = buffer[at]
        const length = buffer[at + 1]
        if (tag === 5) {
          track.description = buffer.subarray(at + 2, at + 2 + length)
          break
        }
        at += tag === 3 ? 5 : tag === 4 ? 15 : 2 + length
      }
    }
  }
  return track
}

function parse(buffer) {
  const moov = boxes(buffer, 0, buffer.length).find(b => b.type === 'moov')
  if (!moov) throw new Error('This file cannot be trimmed')
  const tracks = boxes(buffer, moov.start, moov.end).filter(b => b.type === 'trak').map(trak => readTrack(buffer, trak))
  const video = tracks.find(t => t.kind === 'video')
  if (!video) throw new Error('This file has no video')
  return { video, audio: tracks.find(t => t.kind === 'audio') }
}

function trim(buffer, from, to) {
  const { video, audio } = parse(buffer)
  const start = Math.max(Number(from) || 0, 0) * 1e6
  const stop = (Number(to) || 0) * 1e6
  if (stop - start < 500000) throw new Error('Choose at least half a second')
  const first = video.samples.findLast(s => s.key && s.time <= start + 1000) || video.samples[0]
  const inside = track => track && { ...track, samples: track.samples.filter(s => s.time >= first.time && s.time < stop - 1000) }
  const cut = inside(video)
  if (cut.samples.length < 2) throw new Error('That part of the clip is empty')
  const file = buildMp4({ video: cut, audio: inside(audio) })
  return { parts: [file.head, ...file.samples], from: first.time / 1e6 }
}

module.exports = { trim, parse }
