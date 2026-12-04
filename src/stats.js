const os = require('os')

function createStats() {
  const sample = () => os.cpus().reduce((total, { times }) => {
    total.idle += times.idle
    total.all += times.user + times.nice + times.sys + times.idle + times.irq
    return total
  }, { idle: 0, all: 0 })

  let last = sample()

  return () => {
    const now = sample()
    const all = now.all - last.all
    const cpu = all ? Math.round(100 * (1 - (now.idle - last.idle) / all)) : 0
    last = now
    return { cpu, ram: Math.round(100 * (1 - os.freemem() / os.totalmem())) }
  }
}

module.exports = { createStats }
