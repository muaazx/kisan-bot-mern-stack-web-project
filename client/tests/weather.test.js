import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { currentPosition, fetchWeather } from '../src/features/weather/weather.js'

test('GPS rounds coordinates before sending and handles a permission denial', async () => {
  assert.deepEqual(await currentPosition({
    getCurrentPosition(ok) { ok({ coords: { latitude: 33.684, longitude: 73.047 } }) },
  }), { lat: '33.68', lng: '73.05' })
  await assert.rejects(currentPosition({ getCurrentPosition(ok, fail) { fail({ code: 1 }) } }), /denied/)
})

test('search safely encodes text and returns retry guidance on a throttle', async t => {
  let requested
  t.mock.method(globalThis, 'fetch', async url => {
    requested = url
    return Response.json({ error: { message: 'Please wait.' } }, { status: 429, headers: { 'Retry-After': '24' } })
  })
  await assert.rejects(fetchWeather({ q: 'City & District' }, new AbortController().signal), /24 seconds/)
  assert.match(requested, /\/api\/weather\?q=City\+%26\+District/)
})

test('weather card renders grades, zero readings, source and a graceful missing pollen state', async () => {
  const vite = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true },
  })
  try {
    const { WeatherResult } = await vite.ssrLoadModule('/src/features/weather/WeatherPanel.jsx')
    const data = {
      weather: { temp: 12, uvIndex: 0, precipitation: 0, conditionText: 'Clear' },
      locationName: 'Islamabad', fetchedAt: new Date().toISOString(), cached: true,
      alerts: [{ severity: 'high', title: 'Strong gusts', action: 'Delay spraying.' }], alertSource: 'gemini',
    }
    const render = props => renderToStaticMarkup(createElement(WeatherResult, { data: { ...data, ...props } }))
    const cached = render({})
    assert.match(cached, /Cached/)
    assert.match(cached, /0%/)
    assert.match(cached, /data-severity="high"/)
    assert.match(cached, /AI Farm Alerts/)
    assert.doesNotMatch(cached, /Universal AQI/)
    assert.match(cached, /No current pollen readings/)
    const live = render({ cached: false, airQuality: { aqi: 55, category: 'Moderate' },
      pollen: { tree: 0, grass: null }, alertSource: 'fallback' })
    assert.match(live, /Live/)
    const text = live.replace(/<[^>]*>/g, '')
    assert.match(text, /Universal AQI 55/)
    assert.match(text, /tree 0\/5/)
    assert.doesNotMatch(live, /grass|AI Farm Alerts/)
  } finally {
    await vite.close()
  }
})
