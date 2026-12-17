import { createHash } from 'node:crypto'
import WeatherCache from '../models/WeatherCache.js'
import { googleEnvironment, WeatherError } from './googleEnvironment.js'
import { createAlertService } from './geminiAlertService.js'

const normalize = value => value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase()
const alias = value => createHash('sha256').update(normalize(value)).digest('hex')

function cell(lat, lng) {
  const rounded = [lat, lng].map(n => Number(n.toFixed(2)))
  return { lat: rounded[0], lng: rounded[1], key: rounded.map(n => n.toFixed(2)).join(',') }
}

function parseLocation(query) {
  const { q, lat, lng } = query
  const keys = Object.keys(query)
  if (keys.length === 1 && typeof q === 'string' && normalize(q).length >= 2 && q.length <= 120) {
    return { q: q.trim() }
  }
  const valid = (v, max) => typeof v === 'string' && /^-?\d+(?:\.\d+)?$/.test(v) && Math.abs(Number(v)) <= max
  if (keys.length === 2 && valid(lat, 90) && valid(lng, 180)) return cell(Number(lat), Number(lng))
  throw new WeatherError(400, 'INVALID_REQUEST', 'Enter a city or village, or provide a valid latitude and longitude.')
}

function present(row, cached) {
  const { lat, lng, locationName, weather, airQuality, pollen, alerts, alertSource, fetchedAt, expiresAt } = row
  return { lat, lng, locationName, weather, airQuality, pollen, alerts, alertSource, fetchedAt, expiresAt, cached }
}

export function createWeatherService(config, {
  cache = WeatherCache,
  google = googleEnvironment(config.mapsKey),
  generate = createAlertService(config),
} = {}) {
  const inFlight = new Map()
  const ttlMs = config.ttlMinutes * 60_000
  const fresh = filter => cache.findOne({
    ...filter, expiresAt: { $gt: new Date() }, fetchedAt: { $gt: new Date(Date.now() - ttlMs) },
  }).lean()

  function share(id, start) {
    if (!inFlight.has(id)) inFlight.set(id, start().finally(() => inFlight.delete(id)))
    return inFlight.get(id)
  }

  async function forCell(point, resolved, queryHash) {
    const { key, lat, lng } = point
    const existing = await fresh({ key })
    if (existing) return present(existing, true)
    const { locationName } = resolved ?? await google.geocode({ lat, lng })
    const summary = await google.environment({ lat, lng })
    const fetchedAt = new Date()
    const advice = await generate(summary)
    const aliases = [...new Set([alias(locationName), queryHash].filter(Boolean))]
    const row = await cache.findOneAndUpdate({ key }, { $set: {
      key, lat, lng, locationName, aliases, ...summary, ...advice,
      fetchedAt, expiresAt: new Date(fetchedAt.getTime() + ttlMs),
    } }, { upsert: true, returnDocument: 'after', runValidators: true }).lean()
    return present(row, false)
  }

  return async query => {
    const input = parseLocation(query)
    try {
      if (cache.db && cache.db.readyState !== 1) {
        throw new WeatherError(503, 'DATABASE_UNAVAILABLE', 'Weather storage is reconnecting. Please try again shortly.')
      }
      await cache.init()
      if (!input.q) return await share(input.key, () => forCell(input))
      const hash = alias(input.q)
      return await share(hash, async () => {
        const existing = await fresh({ aliases: hash })
        if (existing) return present(existing, true)
        const resolved = await google.geocode(input)
        const point = cell(resolved.lat, resolved.lng)
        const joined = inFlight.has(point.key)
        const result = await share(point.key, () => forCell(point, resolved, hash))
        // Remember new spellings without extending the original deadline.
        if (result.cached || joined) {
          await cache.updateOne({ key: point.key, fetchedAt: result.fetchedAt }, { $addToSet: { aliases: hash } })
        }
        return result
      })
    } catch (error) {
      if (error instanceof WeatherError) throw error
      throw new WeatherError(503, 'DATABASE_UNAVAILABLE', 'Weather storage is unavailable. Please try again shortly.')
    }
  }
}
