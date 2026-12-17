export function sendError(res, status, code, message, retryAfterSeconds = null) {
  // Log only the public application code, never the exception or its message.
  res.locals.errorCode = code
  res.status(status).json({
    error: { code, message, requestId: res.get('X-Request-Id'), retryAfterSeconds, details: null },
  })
}

export function notFound(req, res) {
  sendError(res, 404, 'NOT_FOUND', 'Route not found.')
}

export function handleError(error, req, res, next) {
  if (res.headersSent) return next(error)
  if (error.type === 'entity.too.large') {
    return sendError(res, 413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds 16 KiB.')
  }
  if (error.type === 'entity.parse.failed') {
    return sendError(res, 400, 'INVALID_REQUEST', 'Malformed JSON body.')
  }
  if (error.status === 415) {
    return sendError(res, 415, 'UNSUPPORTED_MEDIA', 'Unsupported encoding.')
  }
  sendError(res, 500, 'INTERNAL_ERROR', 'Something went wrong. Please try again.')
}
