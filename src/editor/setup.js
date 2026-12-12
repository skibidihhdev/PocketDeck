async function paintLocker() {
  const node = document.getElementById('locker')
  const { locked } = await window.deck.lockInfo()
  node.hidden = !state.settings.lock.button
  node.textContent = locked ? '🔒 Unlock deck' : '🔓 Lock deck'
  node.classList.toggle('danger', locked)
  node.onclick = async () => {
    await window.deck.setPcLocked(!locked)
    paintLocker()
  }
}

function paintUpdate(found) {
  const node = document.getElementById('update')
  node.hidden = !found?.newer
  if (!found?.newer) return
  node.textContent = `Get ${found.latest}`
  node.onclick = () => window.deck.updateOpen()
}

function startSetup() {
  paintLocker()
  window.deck.updateStatus().then(paintUpdate)
  window.deck.onUpdate(paintUpdate)
}

function devicesCard(devices) {
  const when = time => time ? new Date(time).toLocaleDateString() : 'unknown'
  const row = d => {
    const name = el('input', { value: d.name, maxLength: 40, onchange: e => window.deck.renameDevice(d.id, e.target.value) })
    return el('div', { className: 'item' },
      name,
      el('span', { className: 'muted', textContent: d.pending ? 'Waiting for you' : d.online ? 'Online' : `Last seen ${when(d.seen)}` }),
      d.pending && button('Allow', () => window.deck.approveDevice(d.id)),
      button(d.pending ? 'Deny' : 'Remove', () => window.deck.forget(d.id), 'danger'))
  }
  return el('div', { className: 'card' },
    el('strong', { textContent: 'Paired devices' }),
    devices.length
      ? [...devices].sort((a, b) => b.pending - a.pending).map(row)
      : el('p', { className: 'muted', textContent: 'None yet.' }))
}

async function lockCard() {
  const lock = state.settings.lock
  const { hasPin } = await window.deck.lockInfo()
  const toggle = (label, key) => el('label', { className: 'check' },
    el('input', {
      type: 'checkbox', checked: lock[key],
      onchange: async e => {
        lock[key] = e.target.checked
        await flush()
        paintLocker()
        render()
      }
    }),
    label)
  const pin = el('input', { type: 'password', inputMode: 'numeric', maxLength: 8, placeholder: hasPin ? 'Set. Type to change it' : '4 to 8 digits' })
  const setPin = async () => {
    const problem = await window.deck.setLockPin(pin.value)
    if (problem) return toast(problem)
    toast(pin.value ? 'Unlock PIN saved' : 'Unlock PIN removed')
    render()
  }
  return el('div', { className: 'card' },
    el('strong', { textContent: 'Device lock' }),
    toggle('Ask me here before a new device can connect', 'approve'),
    toggle('Ask for an unlock PIN on the iPad', 'pin'),
    lock.pin && [
      field('Unlock PIN', pin),
      el('div', { className: 'bar' }, button('Save PIN', setPin)),
      !hasPin && el('p', { className: 'muted', textContent: 'Nothing is locked until you save a PIN.' }),
      field('Ask again after the app has been closed for', select([[0, 'No time, ask every time'], [5, '5 minutes'], [60, '1 hour'], [720, '12 hours']], lock.again, v => { lock.again = Number(v); save() }))
    ],
    toggle('Show a Lock button on this PC (top bar and tray)', 'button'))
}

function loadState(next) {
  state = next
  pageIndex = 0
  slot = null
  render()
  paintLocker()
  updateMixer(state.settings, toast)
}

async function transfer(call, message) {
  await flush()
  const result = await call()
  if (result.error) return toast(result.error)
  if (result.state) loadState(result.state)
  if (result.done) toast(message)
}

function backupCard() {
  return el('div', { className: 'card' },
    el('strong', { textContent: 'Backup' }),
    el('p', { className: 'muted', textContent: 'Everything in one file: pages, sounds, pictures, automations and settings. Passwords, sign-ins and paired devices are left out.' }),
    el('div', { className: 'bar' },
      button('Back up…', () => transfer(window.deck.backupSave, 'Backup saved')),
      button('Restore…', () => transfer(window.deck.backupRestore, 'Backup restored'))),
    el('strong', { textContent: 'Share pages' }),
    el('p', { className: 'muted', textContent: 'A shared file holds pages with their pictures and sounds. Check typed text, file paths and web addresses on your keys before sending one. To share a single page, open it under Buttons.' }),
    el('div', { className: 'bar' },
      button('Share whole deck…', () => transfer(window.deck.shareDeck, 'Deck saved')),
      button('Import a shared file…', () => transfer(window.deck.shareImport, 'Pages added'))))
}

async function updatesCard() {
  const status = el('p', { className: 'muted', textContent: `You have version ${state.version}.` })
  const check = async () => {
    status.textContent = 'Checking…'
    const result = await window.deck.updateCheck()
    if (result.error) status.textContent = result.error
    else status.textContent = result.newer ? `Version ${result.latest} is available.` : `You have version ${state.version}, nothing newer is published.`
    paintUpdate(result)
  }
  return el('div', { className: 'card' },
    el('strong', { textContent: 'Updates' }),
    status,
    el('label', { className: 'check' },
      el('input', { type: 'checkbox', checked: state.settings.updates.check, onchange: e => { state.settings.updates.check = e.target.checked; save() } }),
      'Tell me when there is a new version'),
    el('div', { className: 'bar' }, button('Check now', check)))
}

function gameCard(page) {
  return el('div', { className: 'game' },
    el('strong', { textContent: 'Show for a game' }),
    el('p', { className: 'muted', textContent: 'While this app is in front on your PC, your iPad shows this page. Leave empty to turn off. Separate several apps with commas.' }),
    processField(page, 'app', 'Process name'),
    el('div', { className: 'bar' },
      button('Share this page…', () => transfer(() => window.deck.sharePage(page.id), 'Page saved'))))
}
