import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { sendError } from '../middleware/errors.js'
import { GeminiError } from '../services/geminiClient.js'
import { createTtsService } from '../services/ttsService.js'

export function ttsRoutes(config, speak = createTtsService(config)) {
  const router = Router()
  const limit = rateLimit({
    windowMs: 60_000, limit: 12, standardHeaders: 'draft-7', legacyHeaders: false,
    handler(req, res) {
      sendError(res, 429, 'RATE_LIMITED', 'Please wait before listening again.', Number(res.get('Retry-After')))
    },
  })
  router.post('/', limit, async (req, res) => {
    if (!req.is('application/json')) return sendError(res, 415, 'UNSUPPORTED_MEDIA', 'Send JSON text.')
    const { text, lang = 'ur' } = req.body ?? {}
    if (Object.keys(req.query).length || Object.keys(req.body ?? {}).some(key => !['text', 'lang'].includes(key))
      || lang !== 'ur' || typeof text !== 'string' || [...text].length > 600) {
      return sendError(res, 400, 'INVALID_REQUEST', 'Send up to 600 characters for Urdu speech.')
    }
    const clean = text.normalize('NFC').replace(/[\p{Cc}\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu, ' ')
      .replace(/\s+/gu, ' ').trim()
    if (!/[\p{L}\p{N}]/u.test(clean)) return sendError(res, 400, 'INVALID_REQUEST', 'Provide text to read.')
    try {
      const audio = await speak(clean)
      res.set('Cache-Control', 'private, no-store').type('audio/wav').send(audio)
    } catch (error) {
      if (error instanceof GeminiError) {
        res.set('Retry-After', String(error.retryAfterSeconds))
        return sendError(res, 429, 'TTS_BUSY', 'Speech is busy. Please try again shortly.', error.retryAfterSeconds)
      }
      sendError(res, 503, 'TTS_UNAVAILABLE', 'Urdu speech is temporarily unavailable.')
    }
  })
  return router
}
