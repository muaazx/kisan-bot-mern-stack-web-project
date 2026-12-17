export class WeatherError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

const number = value => Number.isFinite(value) ? value : null
const text = value => typeof value === 'string' ? value.trim() : ''
const invalidData = () => new WeatherError(502, 'UPSTREAM_INVALID', 'Google returned incomplete weather data. Please try again.')

function conditions(data) {
  const temp = number(data.temperature?.degrees)
  const conditionText = text(data.weatherCondition?.description?.text) || text(data.weatherCondition?.type)
  if (temp === null || !conditionText) throw invalidData()
  const icon = data.weatherCondition?.iconBaseUri
  return {
    temp,
    feelsLike: number(data.feelsLikeTemperature?.degrees),
    relativeHumidity: number(data.relativeHumidity),
    windSpeed: number(data.wind?.speed?.value),
    windGust: number(data.wind?.gust?.value),
    uvIndex: number(data.uvIndex),
    precipitation: number(data.precipitation?.probability?.percent),
    precipitationMm: number(data.precipitation?.qpf?.quantity),
    conditionText,
    iconBaseUri: /^https:\/\/maps\.gstatic\.com\/weather\/[\w/-]+$/.test(icon) ? icon : null,
    observedAt: Number.isFinite(Date.parse(data.currentTime)) ? new Date(data.currentTime) : null,
  }
}

function airSummary(data) {
  const index = data.indexes?.find(item => item.code === 'uaqi')
  if (!index || !Number.isInteger(index.aqi) || index.aqi < 0 || index.aqi > 100 || !text(index.category)) return null
  return { aqi: index.aqi, category: text(index.category), dominantPollutant: text(index.dominantPollutant) || null }
}

function pollenSummary(data) {
  const types = data.dailyInfo?.[0]?.pollenTypeInfo
  if (!Array.isArray(types)) return null
  const values = { grass: null, tree: null, weed: null }
  for (const item of types) {
    const code = text(item?.code).toLowerCase()
    const value = item?.indexInfo?.value
    if (Object.hasOwn(values, code) && Number.isInteger(value) && value >= 0 && value <= 5) values[code] = value
  }
  return Object.values(values).some(value => value !== null) ? values : null
}

export function googleEnvironment(apiKey, request = fetch) {
  async function google(endpoint, params, body, timeout = 8000) {
    if (!apiKey) throw new WeatherError(503, 'NOT_CONFIGURED', 'The Google Maps API key is missing on the server.')
    const url = new URL(endpoint)
    url.search = new URLSearchParams({ ...params, key: apiKey })
    let response, data
    try {
      response = await request(url, {
        signal: AbortSignal.timeout(timeout),
        redirect: 'error',
        ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      })
      data = await response.json()
    } catch (error) {
      if (error.name === 'TimeoutError') throw new WeatherError(504, 'UPSTREAM_TIMEOUT', 'Google took too long to respond. Please try again.')
      throw new WeatherError(502, 'UPSTREAM_UNAVAILABLE', 'Could not reach Google Maps services. Please try again.')
    }
    const code = data?.error?.status || data?.status
    if (code === 'ZERO_RESULTS') throw new WeatherError(404, 'ZERO_RESULTS', 'No matching location found. Try adding a district or country.')
    if ([401, 403].includes(response.status) || ['PERMISSION_DENIED', 'REQUEST_DENIED', 'OVER_DAILY_LIMIT'].includes(code)) {
      throw new WeatherError(502, 'REQUEST_DENIED', 'Google Maps denied access. Check billing, enabled APIs and API key restrictions.')
    }
    if (response.status === 429 || ['RESOURCE_EXHAUSTED', 'OVER_QUERY_LIMIT'].includes(code)) {
      throw new WeatherError(429, 'RESOURCE_EXHAUSTED', 'Google Maps has reached its request limit. Try again later.')
    }
    if (!response.ok || !data || (code && code !== 'OK')) throw invalidData()
    return data
  }

  async function geocode({ q, lat, lng }) {
    const params = q ? { address: q } : { latlng: lat + ',' + lng }
    const data = await google('https://maps.googleapis.com/maps/api/geocode/json', { ...params, language: 'en' })
    const results = data.results
    if (!Array.isArray(results) || !results.length) throw invalidData()
    const result = q ? results[0] : results.find(r => r.types?.includes('locality'))
      ?? results.find(r => r.types?.some(t => t.startsWith('administrative_area'))) ?? results[0]
    const point = result.geometry?.location
    const locationName = text(result.formatted_address)
    if (!locationName || (q && !(Math.abs(number(point?.lat) ?? Infinity) <= 90 && Math.abs(number(point?.lng) ?? Infinity) <= 180))) {
      throw invalidData()
    }
    return { locationName, lat: q ? point.lat : lat, lng: q ? point.lng : lng }
  }

  async function environment({ lat, lng }) {
    const coords = { 'location.latitude': lat, 'location.longitude': lng }
    const [weather, air, pollen] = await Promise.allSettled([
      google('https://weather.googleapis.com/v1/currentConditions:lookup',
        { ...coords, unitsSystem: 'METRIC', languageCode: 'en' }).then(conditions),
      google('https://airquality.googleapis.com/v1/currentConditions:lookup', {}, {
        location: { latitude: lat, longitude: lng },
        extraComputations: ['DOMINANT_POLLUTANT_CONCENTRATION', 'HEALTH_RECOMMENDATIONS'],
      }, 5000).then(airSummary),
      google('https://pollen.googleapis.com/v1/forecast:lookup',
        { ...coords, days: 1, plantsDescription: false }, null, 5000).then(pollenSummary),
    ])
    if (weather.status === 'rejected') throw weather.reason
    return { weather: weather.value, airQuality: air.value ?? null, pollen: pollen.value ?? null }
  }
  return { geocode, environment }
}
