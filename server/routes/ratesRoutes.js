import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { sendError } from '../middleware/errors.js'
import { categories } from '../config/scraperSources.js'
import { scraper, readRates } from '../services/scraperService.js'

function filters(query) {
  const { category, search = '', limit = '1000' } = query
  if (Object.keys(query).some(key => !['category', 'search', 'limit'].includes(key))
    || (category !== undefined && !categories.includes(category))
    || typeof search !== 'string' || search.length > 120
    || typeof limit !== 'string' || !/^[1-9]\d{0,3}$/.test(limit) || Number(limit) > 1000) return null
  return { category, search: search.trim(), limit: Number(limit) }
}

export function ratesRoutes({ service = scraper, read = readRates } = {}) {
  const router = Router()
  const refreshLimit = rateLimit({
    windowMs: 300_000, limit: 2, standardHeaders: 'draft-7', legacyHeaders: false,
    handler(req, res) {
      sendError(res, 429, 'RATE_LIMITED', 'Refresh limit reached. Please wait before trying again.', Number(res.get('Retry-After')))
    },
  })
  router.get('/', async (req, res) => {
    const query = filters(req.query)
    if (!query) return sendError(res, 400, 'INVALID_REQUEST', 'Check category, search and limit (1–1000).')
    try {
      res.json(await read(query))
    } catch {
      sendError(res, 503, 'DATABASE_UNAVAILABLE', 'Saved rates are temporarily unavailable.')
    }
  })
  router.post('/refresh', refreshLimit, async (req, res) => {
    if (Object.keys(req.query).length || (req.body != null && Object.keys(req.body).length)) {
      return sendError(res, 400, 'INVALID_REQUEST', 'Refresh accepts no parameters.')
    }
    try {
      const result = await service.sync()
      if (!result) return sendError(res, 409, 'SYNC_IN_PROGRESS', 'A rates refresh is already in progress.')
      const snapshot = await read({ limit: 1000 })
      res.status(result.lastSyncStatus === 'failed' ? 502 : 200).json(snapshot)
    } catch {
      sendError(res, 503, 'DATABASE_UNAVAILABLE', 'Rates could not be saved. Please try again later.')
    }
  })
  return router
}
