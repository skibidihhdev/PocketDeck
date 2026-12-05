const clockAnimations = [
  ['none', 'None'], ['fade', 'Fade'], ['slide', 'Slide up'], ['drop', 'Bounce drop'], ['flip', 'Flip'], ['zoom', 'Zoom'], ['blur', 'Blur'],
  ['wave', 'Wave'], ['breathe', 'Breathe'], ['neon', 'Neon glow'], ['rainbow', 'Rainbow'], ['blink', 'Blinking colon'], ['glitch', 'Glitch']
]

function clockParts(options, date) {
  const shape = { hour: '2-digit', minute: '2-digit', ...(options.seconds ? { second: '2-digit' } : {}) }
  if (options.format === '24') shape.hourCycle = 'h23'
  if (options.format === '12') shape.hourCycle = 'h12'
  let zone = options.zone || undefined
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: zone })
  } catch {
    zone = undefined
  }
  const parts = new Intl.DateTimeFormat(undefined, { ...shape, timeZone: zone }).formatToParts(date)
  return {
    time: parts.filter(p => p.type !== 'dayPeriod').map(p => p.value).join('').trim(),
    period: parts.find(p => p.type === 'dayPeriod')?.value || '',
    day: options.date ? new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: zone }).format(date) : ''
  }
}

const clocks = new Map()
let clockTimer = null

function clockText(tag, className, text = '') {
  const node = document.createElement(tag)
  node.className = className
  node.textContent = text
  return node
}

function paintClock(node, options) {
  const { time, period, day } = clockParts(options, new Date())
  const row = node.querySelector('.clock-time')
  if (row.children.length !== time.length) {
    row.replaceChildren(...[...time].map((char, i) => {
      const cell = clockText('i', /\d/.test(char) ? 'cell' : 'cell colon')
      cell.style.setProperty('--i', i)
      cell.append(clockText('i', 'glyph', char))
      return cell
    }))
    node.style.setProperty('--chars', time.length)
  } else {
    [...time].forEach((char, i) => {
      const cell = row.children[i]
      const shown = cell.lastElementChild.textContent
      if (shown === char) return
      cell.replaceChildren(clockText('i', 'leaving', shown), clockText('i', 'glyph entering', char))
    })
  }
  const extra = [day, period].filter(Boolean).join(' · ')
  const line = node.querySelector('.clock-day')
  if (line.textContent !== extra) line.textContent = extra
}

function tickClocks() {
  for (const [node, options] of clocks) {
    if (node.isConnected) {
      node.dataset.seen = '1'
      paintClock(node, options)
    } else if (node.dataset.seen || (node.dataset.missed = Number(node.dataset.missed || 0) + 1) > 25) {
      clocks.delete(node)
    }
  }
  if (!clocks.size) {
    clearInterval(clockTimer)
    clockTimer = null
  }
}

function clockNode(options) {
  const node = clockText('div', `clock anim-${clockAnimations.some(([id]) => id === options.animation) ? options.animation : 'none'}`)
  if (options.color && options.color.toLowerCase() !== '#ffffff') node.style.color = options.color
  node.append(clockText('div', 'clock-time'), clockText('div', 'clock-day'))
  paintClock(node, options)
  clocks.set(node, options)
  clockTimer ||= setInterval(tickClocks, 200)
  return node
}
