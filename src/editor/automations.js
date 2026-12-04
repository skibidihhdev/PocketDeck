const triggerTypes = [['appstart', 'An app is open or gets opened'], ['appstop', 'An app gets closed'], ['metric', 'A system value crosses a limit'], ['time', 'At a time on chosen days'], ['once', 'Once on a date (reminder)'], ['interval', 'Every few minutes'], ['startup', 'PocketDeck starts']]
const metricTypes = [['gputemp', 'GPU temperature (°C)'], ['gpu', 'GPU usage (%)'], ['cpu', 'CPU usage (%)'], ['ram', 'RAM usage (%)'], ['disk', 'Free disk space (GB)']]
const weekdays = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']]

function freshTrigger(type) {
  const date = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  const base = {
    appstart: { app: '' }, appstop: { app: '' }, metric: { metric: 'gputemp', direction: 'above', value: 85, drive: 'C' },
    time: { time: '18:00', days: [1, 2, 3, 4, 5, 6, 0] }, once: { date, time: '18:00' }, interval: { minutes: 60 }, startup: {}
  }
  return { type, ...base[type] }
}

function triggerFields(trigger) {
  if (trigger.type === 'appstart' || trigger.type === 'appstop') return [processField(trigger, 'app', 'Process name, such as discord')]
  if (trigger.type === 'metric') {
    return [
      field('Value', select(metricTypes, trigger.metric, v => { trigger.metric = v; trigger.direction = v === 'disk' ? 'below' : 'above'; trigger.value = v === 'disk' ? 20 : 85; save(); render() })),
      trigger.metric === 'disk' && field('Drive letter', Object.assign(input(trigger, 'drive'), { maxLength: 1 })),
      field('Direction', select([['above', 'Goes above'], ['below', 'Drops below']], trigger.direction, v => { trigger.direction = v; save() })),
      field('Limit', input(trigger, 'value', { type: 'number' }))
    ]
  }
  if (trigger.type === 'time') {
    return [
      field('Time', input(trigger, 'time', { type: 'time' })),
      el('div', { className: 'row' }, weekdays.map(([number, name]) => el('label', { className: 'check' },
        el('input', {
          type: 'checkbox',
          checked: trigger.days.includes(number),
          onchange: e => { trigger.days = e.target.checked ? [...trigger.days, number] : trigger.days.filter(d => d !== number); save() }
        }), name)))
    ]
  }
  if (trigger.type === 'once') return [field('Date', input(trigger, 'date', { type: 'date' })), field('Time', input(trigger, 'time', { type: 'time' }))]
  if (trigger.type === 'interval') return [field('Minutes', input(trigger, 'minutes', { type: 'number' }))]
  return [el('p', { className: 'muted', textContent: 'Turn on Start with Windows in Settings to run this after signing in. Shut down, restart, sleep and sign out are skipped here.' })]
}

function ruleCard(rule, index) {
  const ruleTypes = types.filter(([t]) => !['none', 'stat', 'mixer', 'processes', 'clipboard', 'search'].includes(t))
  return el('div', { className: 'card' },
    el('div', { className: 'item' },
      el('input', { type: 'checkbox', checked: rule.enabled, title: 'Enabled', onchange: e => { rule.enabled = e.target.checked; save() } }),
      Object.assign(input(rule, 'name', { placeholder: 'Name' }), { className: 'grow' }),
      button('Delete', () => { state.rules.splice(index, 1); save(); render() }, 'danger')),
    field('When', select(triggerTypes, rule.trigger.type, v => { rule.trigger = freshTrigger(v); save(); render() })),
    triggerFields(rule.trigger),
    field('Wait before running (seconds)', input(rule, 'delay', { type: 'number' })),
    field('Do', select(ruleTypes, rule.action.type, v => { rule.action = fresh(v); save(); render() })),
    actionFields(rule.action),
    risky(rule.action) && el('p', { className: 'danger', textContent: 'This runs automatically, without asking first.' }),
    button('Run action now', async () => {
      if (risky(rule.action) && !confirm('Run this on your PC now?')) return
      const failure = await window.deck.run(rule.action)
      if (failure) toast(failure)
    }))
}

function automationsView() {
  return el('section', { className: 'page' },
    el('div', { className: 'row' },
      button('Add automation', () => {
        state.rules.push({ id: crypto.randomUUID(), name: 'New automation', enabled: false, delay: 0, trigger: freshTrigger('appstart'), action: fresh('notify') })
        save()
        render()
      }, 'primary')),
    el('p', { className: 'muted', textContent: 'New automations start switched off. Tick the box once they are set up. They run while PocketDeck is open.' }),
    state.rules.map(ruleCard))
}
