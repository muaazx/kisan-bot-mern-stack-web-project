import { randomUUID } from 'node:crypto'
import { performance } from 'node:perf_hooks'

// Only publish known route names. Even a rejected URL can contain private data.
const publicPaths = new Set([
  '/api/auth/login', '/api/auth/me', '/api/auth/logout',
  '/api/health', '/api/weather', '/api/weather/suggest', '/api/tts',
  '/api/rates', '/api/rates/refresh', '/api/schemes', '/api/schemes/refresh',
  '/api/chat/text', '/api/chat/voice', '/api/chat/image',
])

function routeLabel(req) {
  const path = req.path.toLowerCase().replace(/\/$/, '')
  if (publicPaths.has(path)) return path
  if (/^\/api\/chat\/[^/]+$/.test(path)) return '/api/chat/:sessionId'
  return 'unmatched'
}

export function requestLogger(req, res, next) {
  const start = performance.now()
  const requestId = randomUUID()
  const path = routeLabel(req)
  res.set('X-Request-Id', requestId)

  function write(aborted) {
    const entry = {
      event: 'http_request', method: req.method, path, requestId,
      statusCode: aborted && !res.headersSent ? null : res.statusCode,
      durationMs: Math.round((performance.now() - start) * 10) / 10,
      errorCode: aborted ? 'CONNECTION_CLOSED' : res.locals.errorCode,
    }
    const line = JSON.stringify(path.startsWith('/api/auth/')
      ? { method: entry.method, path, statusCode: entry.statusCode, durationMs: entry.durationMs }
      : entry)
    if (aborted || res.statusCode >= 500) console.error(line)
    else console.log(line)
  }

  res.once('finish', () => write(false))
  res.once('close', () => {
    if (!res.writableFinished) write(true)
  })
  next()
}
