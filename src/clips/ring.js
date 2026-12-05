;(function (root) {
  function createRing(seconds) {
    let video = []
    let audio = []
    let bytes = 0
    let limit = seconds * 1e6

    function trim() {
      if (!video.length) return
      const cutoff = video[video.length - 1].time - limit
      let first = 0
      for (let i = 1; i < video.length && video[i].time <= cutoff; i++) if (video[i].key) first = i
      if (first) video.splice(0, first).forEach(s => { bytes -= s.data.length })
      let old = 0
      while (old < audio.length && audio[old].time < video[0].time) old++
      if (old) audio.splice(0, old).forEach(s => { bytes -= s.data.length })
    }

    return {
      get bytes() { return bytes },
      get seconds() { return video.length ? (video[video.length - 1].time - video[0].time) / 1e6 : 0 },
      resize(next) {
        limit = next * 1e6
        trim()
      },
      video(sample) {
        if (!video.length && !sample.key) return
        video.push(sample)
        bytes += sample.data.length
        if (sample.key) trim()
      },
      audio(sample) {
        audio.push(sample)
        bytes += sample.data.length
      },
      take(wanted) {
        if (!video.length) return { video: [], audio: [] }
        const cutoff = video[video.length - 1].time - Math.min(wanted * 1e6, limit)
        let first = 0
        for (let i = 1; i < video.length && video[i].time <= cutoff; i++) if (video[i].key) first = i
        const start = video[first].time
        return { video: video.slice(first), audio: audio.filter(s => s.time >= start) }
      },
      clear() {
        video = []
        audio = []
        bytes = 0
      }
    }
  }

  if (typeof module === 'object') module.exports = { createRing }
  else root.createRing = createRing
})(this)
