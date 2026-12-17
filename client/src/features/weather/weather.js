import { apiFetch } from '../../lib/farmApi.js'

export async function fetchSuggestions(q, signal, lang = 'en') {
  const response = await apiFetch('/weather/suggest?' + new URLSearchParams(lang === 'ur' ? { q, lang } : { q }), {
    signal: AbortSignal.any([signal, AbortSignal.timeout(4500)]),
  })
  if (response.ok) return response.json()
}

export function currentPosition(geo = navigator.geolocation) {
  return new Promise((resolve, reject) => {
    if (!geo) return reject(new Error('Location is unavailable in this browser. Search by name instead.'))
    geo.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude.toFixed(2), lng: coords.longitude.toFixed(2) }),
      error => reject(new Error(error.code === 1
        ? 'Location permission was denied. Enter a city or village instead.'
        : 'Could not find your location. Try searching by name.')),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    )
  })
}

export async function fetchWeather(params, signal) {
  let response, result
  try {
    response = await apiFetch('/weather?' + new URLSearchParams(params), {
      credentials: 'include',
      cache: 'no-store',
      signal: AbortSignal.any([signal, AbortSignal.timeout(40000)]),
    })
    result = await response.json()
  } catch (error) {
    if (error.name === 'TimeoutError') throw new Error('Weather is taking too long. Please try again.')
    throw new Error('Could not reach AgriSol. Check your connection and try again.')
  }
  if (!response.ok) {
    const wait = Number(response.headers.get('Retry-After'))
    const retry = wait > 0 ? ' Retry in ' + wait + ' seconds.' : ''
    const message = result?.error?.message || 'Weather is unavailable.'
    throw Object.assign(new Error(message + retry), { description: message, retrySeconds: wait })
  }
  return result
}
