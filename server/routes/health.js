import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { healthController } from '../controllers/health.js'
import { sendError } from '../middleware/errors.js'
import { anonymousSession } from '../middleware/session.js'

export function healthRoutes(config, checkDatabase) {
  const router = Router()
  const limit = rateLimit({
    windowMs: 60_000,
    limit: 60,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler(req, res) {
      sendError(res, 429, 'RATE_LIMITED', 'Please try again shortly.', Number(res.get('Retry-After')))
    },
  })

  router.get('/health', limit, anonymousSession(config), healthController(checkDatabase))
  return router
}
