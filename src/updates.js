const page = 'https://github.com/skibidihhdev/PocketDeck/releases'
const api = 'https://api.github.com/repos/skibidihhdev/PocketDeck/releases/latest'

const parts = version => String(version).trim().replace(/^v/i, '').split(/[.+-]/).slice(0, 3).map(n => parseInt(n, 10) || 0)

function newer(candidate, current) {
  const a = parts(candidate)
  const b = parts(current)
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0)
  return false
}

function createUpdates({ version, enabled, onFound, request = fetch }) {
  let found = null
  let timer = null
  let first = null

  async function check() {
    let response
    try {
      response = await request(api, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'PocketDeck' }, signal: AbortSignal.timeout(15000) })
    } catch {
      throw new Error('Could not reach GitHub')
    }
    if (response.status === 404) throw new Error('No releases were found on GitHub')
    if (!response.ok) throw new Error('GitHub did not answer, try again later')
    const release = await response.json()
    const latest = String(release.tag_name || '').replace(/^v/i, '')
    if (!newer(latest, version)) {
      found = null
      return { current: version, latest, newer: false }
    }
    const url = String(release.html_url || '').startsWith(`${page}/`) ? release.html_url : page
    const fresh = found?.latest !== latest
    found = { current: version, latest, newer: true, url }
    if (fresh) onFound(found)
    return found
  }

  const quietly = () => enabled() && check().catch(() => {})

  return {
    check,
    found: () => found,
    url: () => found?.url || page,
    start() {
      first = setTimeout(quietly, 8000)
      timer = setInterval(quietly, 12 * 3600000)
    },
    close() {
      clearTimeout(first)
      clearInterval(timer)
    }
  }
}

module.exports = { createUpdates, newer }
