import { apiFetch } from './farmApi.js'

export async function readHealth(baseUrl, signal) {
  const response = await apiFetch('/health', {
    signal,
    credentials: 'include',
    cache: 'no-store',
  }, baseUrl)
  const result = await response.json()
  if (response.status === 429) return { state: 'limited' }
  if (response.status !== 200 && response.status !== 503) throw new Error('Health check failed')
  if (!Number.isFinite(result.uptime) || typeof result.database !== 'string') {
    throw new Error('Invalid health response')
  }
  return {
    state: response.ok && result.database === 'connected' ? 'online' : 'degraded',
    database: result.database,
    uptime: result.uptime,
  }
}
