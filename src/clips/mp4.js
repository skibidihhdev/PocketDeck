;(function (root) {
  const text = value => Uint8Array.from(value, c => c.charCodeAt(0))
  const u8 = (...values) => Uint8Array.from(values)
  const u16 = (...values) => join(values.map(v => u8(v >>> 8 & 255, v & 255)))
  const u32 = (...values) => {
    const out = new Uint8Array(values.length * 4)
    const view = new DataView(out.buffer)
    values.forEach((v, i) => view.setUint32(i * 4, v >>> 0))
    return out
  }
  const zeros = length => new Uint8Array(length)

  function join(parts) {
    const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0))
    let at = 0
    for (const part of parts) {
      out.set(part, at)
      at += part.length
    }
    return out
  }

  const box = (type, ...parts) => {
    const body = join(parts)
    return join([u32(body.length + 8), text(type), body])
  }
  const full = (type, version, flags, ...parts) => box(type, u32(version * 0x1000000 + flags), ...parts)
  const matrix = () => u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000)
  const descriptor = (tag, ...parts) => {
    const body = join(parts)
    return join([u8(tag, body.length), body])
  }

  function videoEntry({ width, height, description }) {
    return box('avc1', zeros(6), u16(1), zeros(16), u16(width, height), u32(0x480000, 0x480000, 0), u16(1), zeros(32), u16(24, 0xffff), box('avcC', description))
  }

  function audioEntry({ codec, channels, sampleRate, description, bitrate }) {
    const start = join([zeros(6), u16(1), zeros(8), u16(channels, 16, 0, 0), u32(sampleRate * 0x10000)])
    if (codec === 'opus') {
      return box('Opus', start, box('dOps', u8(0, channels), u16(312), u32(sampleRate), u16(0), u8(0)))
    }
    const config = description?.length ? description : u8(0x11, 0x90)
    const decoder = descriptor(4, u8(0x40, 0x15, 0, 0, 0), u32(bitrate, bitrate), descriptor(5, config))
    return box('mp4a', start, full('esds', 0, 0, descriptor(3, u16(1), u8(0), decoder, descriptor(6, u8(2)))))
  }

  function timing(track, base) {
    const ticks = track.samples.map(s => Math.max(0, Math.round((s.time - base) * track.scale / 1e6)))
    const durations = ticks.map((t, i) => i + 1 < ticks.length ? Math.max(1, ticks[i + 1] - t) : 0)
    durations[durations.length - 1] = durations[durations.length - 2] || Math.round(track.scale / 50)
    return { delay: ticks[0], durations, length: durations.reduce((a, b) => a + b, 0) }
  }

  function runs(values) {
    const out = []
    for (const value of values) {
      const last = out[out.length - 1]
      if (last && last[1] === value) last[0]++
      else out.push([1, value])
    }
    return out
  }

  function trak(track, number, offsets) {
    const video = track.kind === 'video'
    const times = runs(track.timing.durations)
    const table = [
      full('stsd', 0, 0, u32(1), video ? videoEntry(track) : audioEntry(track)),
      full('stts', 0, 0, u32(times.length, ...[].concat(...times))),
      video && full('stss', 0, 0, join([u32(track.samples.filter(s => s.key).length), join(track.samples.flatMap((s, i) => s.key ? [u32(i + 1)] : []))])),
      full('stsc', 0, 0, u32(1, 1, 1, 1)),
      full('stsz', 0, 0, u32(0, track.samples.length), join(track.samples.map(s => u32(s.data.length)))),
      full('stco', 0, 0, u32(offsets.length), join(offsets.map(o => u32(o))))
    ].filter(Boolean)
    const delay = Math.round(track.timing.delay * 1000 / track.scale)
    const shown = Math.round(track.timing.length * 1000 / track.scale)
    return box('trak',
      full('tkhd', 0, 3, u32(0, 0, number, 0, delay + shown, 0, 0), u16(0, 0, video ? 0 : 0x100, 0), matrix(), u32(video ? track.width * 0x10000 : 0, video ? track.height * 0x10000 : 0)),
      delay > 0 && box('edts', full('elst', 0, 0, u32(2, delay, 0xffffffff, 0x10000, shown, 0, 0x10000))) || zeros(0),
      box('mdia',
        full('mdhd', 0, 0, u32(0, 0, track.scale, track.timing.length), u16(0x55c4, 0)),
        full('hdlr', 0, 0, u32(0), text(video ? 'vide' : 'soun'), zeros(12), text('PocketDeck\0')),
        box('minf',
          video ? full('vmhd', 0, 1, zeros(8)) : full('smhd', 0, 0, zeros(4)),
          box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))),
          box('stbl', ...table))))
  }

  function buildMp4({ video, audio }) {
    if (!video?.samples.length || !video.description) throw new Error('Nothing has been recorded yet')
    const base = video.samples[0].time
    const tracks = [{ ...video, kind: 'video', scale: 90000 }]
    const heard = audio?.samples.filter(s => s.time >= base) || []
    if (heard.length > 1) tracks.push({ ...audio, samples: heard, kind: 'audio', scale: audio.sampleRate })
    tracks.forEach(t => { t.timing = timing(t, base) })

    const order = tracks.flatMap((t, track) => t.samples.map((sample, index) => ({ sample, track, index })))
      .sort((a, b) => a.sample.time - b.sample.time)
    const size = order.reduce((sum, o) => sum + o.sample.data.length, 0)
    if (size > 0xf0000000) throw new Error('The clip is too large. Lower the length or the quality.')

    const brand = box('ftyp', text('isom'), u32(512), text('isomiso2avc1mp41'))
    const moov = start => {
      const offsets = tracks.map(t => new Array(t.samples.length))
      let at = start
      for (const o of order) {
        offsets[o.track][o.index] = at
        at += o.sample.data.length
      }
      const length = Math.max(...tracks.map(t => Math.round((t.timing.delay + t.timing.length) * 1000 / t.scale)))
      return box('moov',
        full('mvhd', 0, 0, u32(0, 0, 1000, length, 0x10000), u16(0x100, 0), zeros(8), matrix(), zeros(24), u32(tracks.length + 1)),
        ...tracks.map((t, i) => trak(t, i + 1, offsets[i])))
    }
    const start = brand.length + moov(0).length + 8
    return { head: join([brand, moov(start), u32(size + 8), text('mdat')]), samples: order.map(o => o.sample.data) }
  }

  const api = { buildMp4, join }
  if (typeof module === 'object') module.exports = api
  else Object.assign(root, api)
})(this)
