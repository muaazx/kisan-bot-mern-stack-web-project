export function apiRoot(base = import.meta.env?.VITE_API_BASE_URL || '') {
  const root = base.trim().replace(/\/+$/, '')
  return root.endsWith('/api') ? root : root + '/api'
}

export function apiFetch(path, options, base) {
  return fetch(apiRoot(base) + path, { cache: 'no-store', ...options })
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
