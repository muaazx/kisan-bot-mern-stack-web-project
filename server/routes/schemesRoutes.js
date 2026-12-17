import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { schemeCategories } from '../config/schemeSources.js'
import { schemeScraper } from '../services/schemeScraperService.js'
import { sendError } from '../middleware/errors.js'

export function schemesRoutes(service = schemeScraper) {
  const router = Router()
  const refreshLimit = rateLimit({
    windowMs: 300_000, limit: 2, standardHeaders: 'draft-7', legacyHeaders: false,
    handler(req, res) {
      sendError(res, 429, 'RATE_LIMITED', 'Please wait before refreshing schemes again.', Number(res.get('Retry-After')))
    },
  })
  router.get('/', async (req, res) => {
    const { category, search = '', limit = '200' } = req.query
    if (Object.keys(req.query).some(k => !['category', 'search', 'limit'].includes(k))
      || (category !== undefined && !schemeCategories.includes(category))
      || typeof search !== 'string' || search.length > 120
      || typeof limit !== 'string' || !/^[1-9]\d{0,2}$/.test(limit) || Number(limit) > 200) {
      return sendError(res, 400, 'INVALID_REQUEST', 'Check category, search and limit (1–200).')
    }
    res.json(await service.read({ category, search: search.trim(), limit: Number(limit) }))
  })
  router.post('/refresh', refreshLimit, async (req, res) => {
    if (Object.keys(req.query).length || Object.keys(req.body ?? {}).length) {
      return sendError(res, 400, 'INVALID_REQUEST', 'Refresh accepts no parameters.')
    }
    const result = await service.sync()
    if (!result) return sendError(res, 409, 'SYNC_IN_PROGRESS', 'Schemes are already being refreshed.')
    res.status(result.lastSyncStatus === 'failed' ? 502 : 200).json(await service.read())
  })
  router.use((error, req, res, next) => {
    sendError(res, 503, 'DATABASE_UNAVAILABLE', 'Scheme storage is temporarily unavailable.')
  })
  return router
}
