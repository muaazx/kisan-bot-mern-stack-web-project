export function apiRoot(base = import.meta.env?.VITE_API_BASE_URL || '') {
  if (import.meta.env?.PROD) return '/api'
  const root = base.trim().replace(/\/+$/, '')
  return root.endsWith('/api') ? root : root + '/api'
}

let onExpired

export function watchSession(expire) {
  onExpired = expire
  return () => { if (onExpired === expire) onExpired = undefined }
}

export async function apiFetch(path, options, base) {
  const expire = onExpired
  const response = await fetch(apiRoot(base) + path, { cache: 'no-store', ...options, credentials: 'include' })
  // Ignore a late 401 from a workspace that has already been discarded.
  if (response.status === 401 && !path.startsWith('/auth/') && expire === onExpired) expire?.()
  return response
}

export async function farmApi(path, options) {
  const response = await apiFetch(path, options)
  const data = await response.json()
  const limit = response.headers.get('RateLimit') || ''
  const retry = Number(response.headers.get('Retry-After')) || data.error?.retryAfterSeconds
  const cooldown = retry || (/remaining=0\b/.test(limit) ? Number(limit.match(/reset=(\d+)/)?.[1]) : 0)
  if (!response.ok && !data.schemes) {
    const error = new Error(data.error?.message || 'Please try again later.')
    throw Object.assign(error, { status: response.status, cooldown })
  }
  return { data, cooldown }
}
