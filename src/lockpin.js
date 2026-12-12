const crypto = require('crypto')

const valid = pin => /^\d{4,8}$/.test(pin)

function hash(pin, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(pin, salt, 32).toString('hex') }
}

const matches = (pin, saved) => Boolean(saved) && valid(pin) && crypto.timingSafeEqual(Buffer.from(hash(pin, saved.salt).hash), Buffer.from(saved.hash))

module.exports = { valid, hash, matches }
