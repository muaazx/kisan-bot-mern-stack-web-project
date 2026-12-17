import { apiFetch } from '../../lib/farmApi.js'
export const filters = ['All', 'Crops', 'Pulses & Seeds', 'Spices']
const localDate = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
const price = new Intl.NumberFormat('en-PK', { maximumFractionDigits: 2 })

export const money = value => value == null ? '—' : price.format(value)
export const timestamp = value => value ? localDate.format(new Date(value)) : 'Not synced yet'

export function relativeTime(value, now) {
  const minutes = Math.max(0, Math.floor((now - Date.parse(value)) / 60000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return minutes + ' min ago'
  if (minutes < 1440) return Math.floor(minutes / 60) + ' hr ago'
  const days = Math.floor(minutes / 1440)
  return days + (days === 1 ? ' day ago' : ' days ago')
}

export function filterRates(rows, category, search) {
  const term = search.trim().toLowerCase()
  return rows.filter(row => (category === 'All' || row.category === category)
    && [row.cropName, row.variety, row.market].some(label => label?.toLowerCase().includes(term)))
}

export async function requestRates(refresh, signal) {
  const response = await apiFetch(refresh ? '/rates/refresh' : '/rates', {
    method: refresh ? 'POST' : 'GET', signal, cache: 'no-store',
  })
  const data = await response.json()
  const retry = Number(response.headers.get('Retry-After'))
  const remaining = response.headers.get('RateLimit') || ''
  const cooldown = retry || (/remaining=0\b/.test(remaining) ? Number(remaining.match(/reset=(\d+)/)?.[1]) : 0)
  const snapshot = Array.isArray(data.rates) && data.meta ? data : null
  return {
    snapshot,
    cooldown,
    busy: response.status === 409 || snapshot?.meta.isSyncing,
    message: data.error?.message || snapshot?.meta.lastError || (snapshot ? '' : 'Rates are temporarily unavailable.'),
  }
}
