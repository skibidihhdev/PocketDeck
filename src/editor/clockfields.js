const clockZones = () => [['', 'Automatic (the device showing it)'], ...Intl.supportedValuesOf('timeZone').map(z => [z, z.replaceAll('_', ' ')])]

function clockFields(action) {
  const repaint = () => {
    const page = state.pages[pageIndex]
    const node = root.querySelector(`.grid [data-slot="${slot}"]`)
    if (node) paintKey(node, page, slot)
  }
  const change = (key, value) => {
    action[key] = value
    save()
    repaint()
  }
  const check = (label, key) => el('label', { className: 'check' },
    el('input', { type: 'checkbox', checked: action[key], onchange: e => change(key, e.target.checked) }), label)
  return [
    field('Time format', select([['auto', 'Automatic'], ['24', '24 hour'], ['12', '12 hour']], action.format, v => change('format', v))),
    field('Timezone', select(clockZones(), action.zone, v => change('zone', v))),
    check('Show seconds', 'seconds'),
    check('Show date', 'date'),
    field('Text color (white follows the theme)', el('input', { type: 'color', value: action.color, onchange: e => change('color', e.target.value) })),
    el('div', { className: 'field' }, 'Animation',
      el('div', { className: 'library-clocks' }, clockAnimations.map(([id, name]) => el('button', {
        className: id === action.animation ? 'choice chosen' : 'choice',
        title: name,
        onclick: e => {
          change('animation', id)
          e.currentTarget.parentElement.querySelectorAll('.choice').forEach(node => node.classList.toggle('chosen', node === e.currentTarget))
        }
      }, el('div', { className: 'preview clocked' }, clockNode({ ...action, animation: id, seconds: true, date: false })), el('small', { textContent: name }))))),
    el('p', { className: 'muted', textContent: 'Make the key wider or taller for a bigger clock. Digit animations play each time a number changes.' })
  ]
}
