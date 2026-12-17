import session from 'express-session'
import MongoStore from 'connect-mongo'
import mongoose from 'mongoose'
import { sendError } from './errors.js'

export const cookieName = 'agrisol.sid'
export const cookieOptions = config => ({
  path: '/', httpOnly: true, secure: config.production, sameSite: 'lax',
})

const lifetime = 7 * 24 * 60 * 60

export function ownerSession(config, { store: testStore, db = mongoose.connection }) {
  // Express starts serving health before Mongoose connects.
  async function initialize() {
    let store = testStore
    if (!store) {
      if (db.readyState !== 1 || db.name !== 'agrisol') throw new Error('Session database unavailable')
      store = MongoStore.create({
        client: db.getClient(), dbName: db.name, collectionName: 'sessions', stringify: false,
        ttl: lifetime, touchAfter: lifetime,
      })
      // Catch TTL index creation failures as part of setup.
      await store.collectionP
    }
    return session({
      store, name: cookieName, secret: config.sessionSecret,
      resave: false, saveUninitialized: false,
      cookie: { ...cookieOptions(config), maxAge: lifetime * 1000 },
    })
  }

  let ready
  return async (req, res, next) => {
    let middleware
    try {
      ready ??= initialize()
      middleware = await ready
    } catch {
      ready = undefined
      return sendError(res, 503, 'SESSION_UNAVAILABLE', 'Please try again shortly.')
    }
    middleware(req, res, next)
  }
}

export function requireAuth(sessionMiddleware) {
  return (req, res, next) => {
    function check(error) {
      if (error) return next(error)
      if (req.session?.role === 'owner' && req.session.username) return next()
      return res.status(401).json({ authenticated: false, error: {
        code: 'AUTH_REQUIRED', message: 'Sign in to continue.',
      } })
    }
    // A missing cookie needs no session lookup, even during an Atlas cold start.
    if (!req.headers.cookie?.includes(cookieName + '=')) return check()
    return sessionMiddleware(req, res, check)
  }
}
