import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { sendError } from '../middleware/errors.js'
import { upload, validateMedia } from '../middleware/chatMedia.js'
import { createKisanBotService, ChatError } from '../services/kisanBotService.js'
import { GeminiError } from '../services/geminiClient.js'

const bad = message => new ChatError(400, 'INVALID_REQUEST', message)
function sessionId(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{16,100}$/.test(value)) throw bad('A valid session ID is required.')
  return value
}

export function chatRoutes(config, service = createKisanBotService(config)) {
  const router = Router()
  const limit = rateLimit({
    limit: 12, windowMs: 60_000, standardHeaders: 'draft-7', legacyHeaders: false,
    handler(req, res) {
      sendError(res, 429, 'RATE_LIMITED', 'Please wait before sending another message.', Number(res.get('Retry-After')))
    },
  })
  router.get('/:sessionId', async (req, res) => {
    res.json({ messages: await service.history(sessionId(req.params.sessionId)) })
  })
  router.delete('/:sessionId', async (req, res) => {
    res.json(await service.clear(sessionId(req.params.sessionId)))
  })

  function turn(inputType, key) {
    return async (req, res) => {
      const body = req.body ?? {}
      const fields = ['sessionId', 'weatherContext', 'lang', key]
      if (inputType === 'text') fields.push('schemeTitle')
      if (Object.keys(body).some(k => !fields.includes(k) || typeof body[k] !== 'string')) {
        throw bad('Unexpected or repeated field.')
      }
      if (body.lang !== undefined && !['en', 'ur'].includes(body.lang)) throw bad('Unsupported language.')
      if (body.schemeTitle?.length > 160) throw bad('Invalid scheme title.')
      const id = sessionId(body.sessionId)
      const context = body.weatherContext?.trim().replace(/\s+/g, ' ')
      if (context?.length > 240) throw bad('Weather context is too long.')
      const raw = inputType === 'text' ? body.message : inputType === 'image' ? body.caption : ''
      if (raw?.length > 1000) throw bad('Questions must be 1000 characters or fewer.')
      if (inputType === 'text' && !raw?.trim()) throw bad('Enter a question.')
      const media = inputType === 'text' ? {} : await validateMedia(inputType, req.file, body, config.chat)
      const text = raw?.trim() || (inputType === 'voice' ? 'Voice note' : 'Crop photo')
      const result = await service.send({
        sessionId: id, inputType, text, weatherContext: context, lang: body.lang, schemeTitle: body.schemeTitle, ...media,
      })
      res.status(201).json(result)
    }
  }
  router.post('/text', limit, turn('text', 'message'))
  router.post('/voice', limit, upload('audio', config.chat.audioBytes), turn('voice', 'durationSec'))
  router.post('/image', limit, upload('image', config.chat.imageBytes), turn('image', 'caption'))

  router.use((error, req, res, next) => {
    if (error instanceof GeminiError || error instanceof ChatError) {
      if (error.retryAfterSeconds) res.set('Retry-After', String(error.retryAfterSeconds))
      return sendError(res, error.status, error.code, error.message, error.retryAfterSeconds)
    }
    if (error.name?.startsWith('Mongo') || error.name?.startsWith('Mongoose')) {
      return sendError(res, 503, 'DATABASE_UNAVAILABLE', 'Chat storage is temporarily unavailable.')
    }
    next(error)
  })
  return router
}
