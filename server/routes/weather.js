import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { anonymousSession } from '../middleware/session.js'
import { sendError } from '../middleware/errors.js'
import { createSuggestionService, createWeatherService } from '../services/weatherService.js'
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

function respond(lookup) {
  return async (req, res) => {
    try {
      res.json(await lookup(req.query))
    } catch (error) {
      if (!(error instanceof WeatherError)) throw error
      if (error.status === 429) res.set('Retry-After', '60')
      sendError(res, error.status, error.code, error.message, error.status === 429 ? 60 : null)
    }
  }
}

export function weatherRoutes(config, lookup = createWeatherService(config.weather)) {
  const router = Router()
  router.get('/weather/suggest', limiter(60), respond(createSuggestionService(config.weather)))
  router.get('/weather', limiter(20), anonymousSession(config), limiter(10, req => req.sessionToken), respond(lookup))
  return router
}
