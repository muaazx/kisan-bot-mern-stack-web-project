import { createHash } from 'node:crypto'
import WeatherCache from '../models/WeatherCache.js'
import { googleEnvironment, WeatherError } from './googleEnvironment.js'
import { createAlertService } from './geminiAlertService.js'
import { localPlaces } from '../config/pakistanPlaces.js'

const normalize = value => value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase()
// Preserve existing English keys. Never return another language's generated advice.
const localized = (value, lang) => lang === 'ur' ? 'ur-PK:' + value : value
const alias = (value, lang) => localized(createHash('sha256').update(normalize(value)).digest('hex'), lang)

export function createSuggestionService({ mapsKey }, request = fetch) {
  let retryAt = 0
  return async query => {
    const { q, lang } = parseLocation(query)
    if (!q) throw new WeatherError(400, 'INVALID_REQUEST', 'Enter a city or village.')
    if (mapsKey && Date.now() >= retryAt) {
      try {
        const response = await request('https://places.googleapis.com/v1/places:autocomplete', {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(1800),
          headers: {
            'Content-Type': 'application/json', 'X-Goog-Api-Key': mapsKey,
            'X-Goog-FieldMask': 'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text',
          },
          body: JSON.stringify({ input: q, includedRegionCodes: ['pk'], includedPrimaryTypes: ['(regions)'], languageCode: lang }),
        })
        if ([401, 403, 429].includes(response.status)) retryAt = Date.now() + 60000
        if (response.ok) {
          const data = await response.json()
          if (data.error?.status === 'PERMISSION_DENIED') retryAt = Date.now() + 60000
          const unique = new Map()
          for (const { placePrediction: place } of data.suggestions ?? []) {
            const description = place?.text?.text?.trim().replace(/\s+/gu, ' ')
            if (description && description.length <= 120 && typeof place.placeId === 'string' && place.placeId) {
              unique.set(place.placeId, { description, placeId: place.placeId })
            }
          }
          if (unique.size) return { source: 'google', suggestions: [...unique.values()].slice(0, 5) }
        }
      } catch {
        // Network, timeout and malformed predictions must not block normal search.
      }
    }
    return { source: 'local', suggestions: localPlaces(normalize(q)) }
  }
}

function cell(lat, lng, lang) {
  const rounded = [lat, lng].map(n => Number(n.toFixed(2)))
  const coordinates = rounded.map(n => n.toFixed(2)).join(',')
  return { lat: rounded[0], lng: rounded[1], key: localized(coordinates, lang), lang }
}

function parseLocation({ lang = 'en', ...query }) {
  if (!['en', 'ur'].includes(lang)) throw new WeatherError(400, 'INVALID_REQUEST', 'Unsupported language.')
  const { q, lat, lng } = query
  const keys = Object.keys(query)
  if (keys.length === 1 && typeof q === 'string' && normalize(q).length >= 2 && q.length <= 120) {
    return { q: q.trim(), lang }
  }
  const valid = (v, max) => typeof v === 'string' && /^-?\d+(?:\.\d+)?$/.test(v) && Math.abs(Number(v)) <= max
  if (keys.length === 2 && valid(lat, 90) && valid(lng, 180)) return cell(Number(lat), Number(lng), lang)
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
    const { key, lat, lng, lang } = point
    const existing = await fresh({ key })
    if (existing) return present(existing, true)
    const other = await fresh({ key: cell(lat, lng, lang === 'ur' ? 'en' : 'ur').key })
    const { locationName } = resolved ?? other ?? await google.geocode({ lat, lng })
    const summary = other
      ? { weather: other.weather, airQuality: other.airQuality, pollen: other.pollen }
      : await google.environment({ lat, lng })
    const fetchedAt = other?.fetchedAt ?? new Date()
    const advice = await generate(summary, lang)
    const aliases = [...new Set([alias(locationName, lang), queryHash].filter(Boolean))]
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
      const hash = alias(input.q, input.lang)
      return await share(hash, async () => {
        const existing = await fresh({ aliases: hash })
        if (existing) return present(existing, true)
        const resolved = await google.geocode(input)
        const point = cell(resolved.lat, resolved.lng, input.lang)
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
