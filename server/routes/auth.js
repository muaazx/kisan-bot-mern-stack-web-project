import { randomBytes } from 'node:crypto'
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import bcrypt from 'bcryptjs'
import { User, normalizeUsername } from '../models/User.js'
import { cookieName, cookieOptions, requireAuth } from '../middleware/requireAuth.js'
import { sendError } from '../middleware/errors.js'

const dummyHash = bcrypt.hashSync(randomBytes(32).toString('hex'), 12)
const lookup = username => User.findOne({ username, role: 'owner' }).select('+passwordHash').lean()

function identity(req, res) {
  res.json({ authenticated: true, username: req.session.username })
}

export function authRoutes(config, session, findOwner = lookup) {
  const router = express.Router()
  const limit = rateLimit({
    windowMs: 15 * 60_000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false,
    handler(req, res) {
      sendError(res, 429, 'RATE_LIMITED', 'Too many sign-in attempts.', Number(res.get('Retry-After')))
    },
  })
  router.post('/login', limit, express.json({ limit: '16kb' }), session, async (req, res, next) => {
    const username = normalizeUsername(req.body?.username)
    const password = req.body?.password
    const valid = typeof password === 'string' && password.length > 0 && !bcrypt.truncates(password)
    const owner = await findOwner(username.length <= 80 ? username : '')
    const matches = await bcrypt.compare(valid ? password : '', owner?.passwordHash ?? dummyHash)
    if (!owner || !valid || !matches) {
      return res.status(401).json({ authenticated: false, error: {
        code: 'INVALID_CREDENTIALS', message: 'Invalid username or password.',
      } })
    }
    req.session.regenerate(error => {
      if (error) return next(error)
      req.session.username = owner.username
      req.session.role = 'owner'
      req.session.save(err => err ? next(err) : identity(req, res))
    })
  })
  router.get('/me', requireAuth(session), identity)
  router.post('/logout', session, (req, res, next) => {
    req.session.destroy(error => {
      if (error) return next(error)
      res.clearCookie(cookieName, cookieOptions(config))
      res.json({ authenticated: false })
    })
  })
  return router
}
