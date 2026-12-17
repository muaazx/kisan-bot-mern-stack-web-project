import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { anonymousSession } from '../middleware/session.js'
import { sendError } from '../middleware/errors.js'
import { createWeatherService } from '../services/weatherService.js'
import { WeatherError } from '../services/googleEnvironment.js'

function limiter(limit, keyGenerator) {
  return rateLimit({
    limit, windowMs: 60_000, standardHeaders: 'draft-7', legacyHeaders: false,
    ...(keyGenerator && { keyGenerator }),
    handler(req, res) {
      sendError(res, 429, 'RATE_LIMITED', 'Too many weather searches. Please wait a minute.', Number(res.get('Retry-After')))
    },
  })
}

export function weatherRoutes(config, lookup = createWeatherService(config.weather)) {
  const router = Router()
  router.get('/weather', limiter(20), anonymousSession(config), limiter(10, req => req.sessionToken),
    async (req, res) => {
      try {
        res.json(await lookup(req.query))
      } catch (error) {
        if (!(error instanceof WeatherError)) throw error
        if (error.status === 429) res.set('Retry-After', '60')
        sendError(res, error.status, error.code, error.message, error.status === 429 ? 60 : null)
      }
    })
  return router
}
