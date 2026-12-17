import express from 'express'
import cors from 'cors'
import { databaseStatus } from './config/db.js'
import { healthRoutes } from './routes/health.js'
import { weatherRoutes } from './routes/weather.js'
import { ratesRoutes } from './routes/ratesRoutes.js'
import { chatRoutes } from './routes/chatRoutes.js'
import { ttsRoutes } from './routes/ttsRoutes.js'
import { schemesRoutes } from './routes/schemesRoutes.js'
import { handleError, notFound, sendError } from './middleware/errors.js'
import { requestLogger } from './middleware/requestLogger.js'

export function createApp(config, checkDatabase = databaseStatus, lookupWeather, speak) {
  const app = express()
  const origins = config.origins ?? [config.origin]
  app.set('trust proxy', 1)
  app.disable('x-powered-by')
  app.use(requestLogger)
  app.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    if (req.headers.origin && !origins.includes(req.headers.origin)) {
      return sendError(res, 403, 'ORIGIN_DENIED', 'Origin not allowed.')
    }
    next()
  })
  app.use(cors({
    origin: origins,
    credentials: true,
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    exposedHeaders: ['X-Request-Id', 'RateLimit', 'RateLimit-Policy', 'Retry-After'],
  }))
  app.use(express.json({ limit: '16kb' }))
  app.use('/api', healthRoutes(config, checkDatabase))
  app.use('/api', weatherRoutes(config, lookupWeather))
  app.use('/api/rates', ratesRoutes())
  app.use('/api/chat', chatRoutes(config))
  app.use('/api/tts', ttsRoutes(config, speak))
  app.use('/api/schemes', schemesRoutes())
  app.use(notFound)
  app.use(handleError)
  return app
}
