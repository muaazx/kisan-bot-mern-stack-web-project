import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export function anonymousSession({ sessionSecret, production }) {
  const sign = token => createHmac('sha256', sessionSecret).update(token).digest('base64url')

  return (req, res, next) => {
    const cookie = req.headers.cookie?.match(/(?:^|;\s*)agrisol_sid=([\w-]{43})\.([\w-]{43})(?:;|$)/)
    if (cookie && timingSafeEqual(Buffer.from(cookie[2]), Buffer.from(sign(cookie[1])))) {
      req.sessionToken = cookie[1]
    } else {
      const token = randomBytes(32).toString('base64url')
      req.sessionToken = token
      res.cookie('agrisol_sid', token + '.' + sign(token), {
        path: '/api',
        httpOnly: true,
        sameSite: 'lax',
        secure: production,
      })
    }
    next()
  }
}
