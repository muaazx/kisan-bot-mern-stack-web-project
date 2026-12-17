import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createApp } from '../app.js'
import { testAuth, ownerCookie } from './helpers/auth.js'
import { validateEnv } from '../config/env.js'
import WeatherCache from '../models/WeatherCache.js'
import { createWeatherService, createSuggestionService } from '../services/weatherService.js'
import { googleEnvironment } from '../services/googleEnvironment.js'
import { createAlertService } from '../services/geminiAlertService.js'

const config = validateEnv({ NODE_ENV: 'test', GEMINI_MODEL: 'test-model', GEMINI_API_KEY: 'test' })
const weather = {
  temperature: { degrees: 23 }, feelsLikeTemperature: { degrees: 24 }, relativeHumidity: 40,
  weatherCondition: { description: { text: 'Clear' } }, uvIndex: 0,
  precipitation: { probability: { percent: 0 } }, wind: { speed: { value: 14 }, gust: { value: 24 } },
}
const advice = [
  { severity: 'medium', title: 'Gusts', action: 'Wait for calmer conditions.' },
  { severity: 'low', title: 'Irrigation', action: 'Check soil moisture.' },
]
const point = { lat: '33.684', lng: '73.047' }

function setup({ status = 'OK', air = true, pollen = true, invalid = false, generate } = {}) {
  const calls = []
  let row
  const cache = {
    init: async () => {},
    findOne(filter) {
      return { lean: async () => {
        if (!row || row.expiresAt <= filter.expiresAt.$gt || row.fetchedAt <= filter.fetchedAt.$gt) return null
        return row.key === filter.key || row.aliases.includes(filter.aliases) ? row : null
      } }
    },
    findOneAndUpdate(filter, update, options) {
      assert.equal(options.upsert, true)
      row = update.$set
      return { lean: async () => row }
    },
    async updateOne(filter, update) { row.aliases.push(update.$addToSet.aliases) },
  }
  const google = googleEnvironment('fixture', async (url, options) => {
    calls.push(url.hostname.split('.')[0])
    switch (url.hostname.split('.')[0]) {
      case 'maps':
        return Response.json({ status, results: [{ formatted_address: 'Islamabad, Pakistan',
          types: ['locality'], geometry: { location: { lat: 33.684, lng: 73.047 } } }] })
      case 'weather':
        assert.equal(url.searchParams.get('unitsSystem'), 'METRIC')
        return Response.json(invalid ? {} : weather)
      case 'airquality':
        if (!air) return Response.json({ error: { status: 'PERMISSION_DENIED' } }, { status: 403 })
        return Response.json({ indexes: [{ code: 'uaqi', aqi: 71, category: 'Good', dominantPollutant: 'o3' }] })
      case 'pollen':
        return Response.json({ dailyInfo: [{ pollenTypeInfo: [
          { code: 'GRASS' }, { code: 'WEED', indexInfo: pollen ? { value: 0 } : undefined },
        ] }] })
    }
  })
  const client = { models: { async generateContent(input) {
    calls.push('gemini')
    return generate ? generate(input) : { text: JSON.stringify(advice) }
  } } }
  const alertService = createAlertService(config.weather, { client, reserve: async () => true })
  const lookup = createWeatherService(config.weather, { cache, google, generate: alertService })
  return { lookup, calls, get row() { return row } }
}

test('weather caches language-specific advice while reusing fresh observations and the original expiry', async () => {
  const rows = new Map()
  const cache = {
    init: async () => {},
    findOne: filter => ({ lean: async () => rows.get(filter.key)
      ?? [...rows.values()].find(row => row.aliases.includes(filter.aliases)) }),
    findOneAndUpdate: ({ key }, { $set }) => ({ lean: async () => {
      rows.set(key, $set)
      return $set
    } }),
  }
  let observations = 0
  const google = {
    geocode: async () => ({ lat: 33.68, lng: 73.05, locationName: 'Islamabad' }),
    environment: async () => { observations++; return { weather: { temp: 26 }, airQuality: null, pollen: null } },
  }
  const instructions = []
  const client = { models: { generateContent: async ({ config }) => {
    instructions.push(config.systemInstruction)
    const alerts = config.systemInstruction.includes('Pakistani Urdu')
      ? advice.map(item => ({ ...item, title: 'تیز ہوا', action: 'سپرے روک دیں۔' })) : advice
    return { text: JSON.stringify(alerts) }
  } } }
  const generate = createAlertService(config.weather, { client, reserve: async () => true })
  const lookup = createWeatherService(config.weather, { cache, google, generate })
  const english = await lookup({ q: 'Islamabad' })
  const urdu = await lookup({ ...point, lang: 'ur' })
  assert.equal(urdu.alertSource, 'gemini')
  assert.equal(urdu.alerts[0].title, 'تیز ہوا')
  assert.equal(english.alerts[0].title, 'Gusts')
  assert.equal(urdu.expiresAt.getTime(), english.expiresAt.getTime())
  for (const lang of ['ur', 'en']) {
    assert.equal((await lookup({ q: 'Islamabad', lang })).cached, true)
    assert.equal((await lookup({ ...point, lang })).cached, true)
  }
  assert.equal(instructions.length, 2)
  assert.match(instructions[0], /plain English/)
  assert.match(instructions[1], /Pakistani Urdu/)
  assert.equal(observations, 1)
  assert.equal(rows.size, 2)
  await assert.rejects(lookup({ ...point, lang: 'invalid' }), { status: 400 })
})

test('Roman Urdu cannot be served as a generated Urdu-script alert', async () => {
  const roman = advice.map(item => ({ ...item, title: 'Tez hawa', action: 'Spray rok dein.' }))
  const s = setup({ generate: () => ({ text: JSON.stringify(roman) }) })
  const result = await s.lookup({ ...point, lang: 'ur' })
  assert.equal(result.alertSource, 'fallback')
  assert.equal(result.weather.temp, 23)
  assert.ok(!result.alerts.some(alert => alert.title === 'Tez hawa'))
})

test('normalized text and GPS hits reuse the same validated 45-minute record with no external calls', async () => {
  const s = setup()
  const first = await s.lookup({ q: 'Islamabad' })
  assert.equal(first.cached, false)
  assert.deepEqual(s.calls, ['maps', 'weather', 'airquality', 'pollen', 'gemini'])
  assert.equal(s.row.key, '33.68,73.05')
  assert.equal(s.row.expiresAt - s.row.fetchedAt, 45 * 60000)
  assert.equal(first.airQuality.aqi, 71)
  assert.deepEqual(first.pollen, { grass: null, tree: null, weed: 0 })
  assert.equal(first.weather.precipitation, 0)
  await new WeatherCache(s.row).validate()
  for (const search of [{ q: '  ISLAMABAD ' }, point, { q: 'Islamabad, Pakistan' }]) {
    const next = await s.lookup(search)
    assert.equal(next.cached, true)
    assert.deepEqual(next.alerts, advice)
    assert.equal(s.calls.length, 5)
  }
})

test('GPS reverse geocodes once and an expired row cannot be reused before TTL cleanup', async () => {
  const s = setup()
  assert.equal((await s.lookup(point)).locationName, 'Islamabad, Pakistan')
  s.row.expiresAt = new Date(0)
  assert.equal((await s.lookup(point)).cached, false)
  assert.equal(s.calls.length, 10)
})

test('concurrent identical requests share geocoding, weather and generation', async () => {
  const s = setup()
  const results = await Promise.all(Array.from({ length: 10 }, () => s.lookup({ q: 'Islamabad' })))
  assert.equal(s.calls.length, 5)
  assert.ok(results.every(row => row.alertSource === 'gemini'))
})

test('a new spelling for an existing cell becomes an alias without regenerating', async () => {
  const s = setup()
  await s.lookup(point)
  await s.lookup({ q: 'Islamabad' })
  await s.lookup({ q: 'Islamabad' })
  assert.deepEqual(s.calls.slice(5), ['maps'])
})

test('missing optional data preserves required observations and valid zero readings', async () => {
  const s = setup({ air: false, pollen: false })
  const row = await s.lookup(point)
  assert.equal(row.airQuality, null)
  assert.equal(row.pollen, null)
  assert.equal(row.weather.uvIndex, 0)
  assert.equal(row.alertSource, 'gemini')
})

test('invalid weather, unknown places and permission failures do not trigger AI or write a cache', async () => {
  for (const [params, code] of [[{ invalid: true }, 'UPSTREAM_INVALID'], [{ status: 'ZERO_RESULTS' }, 'ZERO_RESULTS'],
    [{ status: 'REQUEST_DENIED' }, 'REQUEST_DENIED']]) {
    const s = setup(params)
    await assert.rejects(s.lookup({ q: 'Test city' }), { code })
    assert.ok(!s.calls.includes('gemini'))
    assert.equal(s.row, undefined)
  }
})

test('invalid or mixed parameters fail before any external request', async () => {
  const s = setup()
  for (const input of [{}, { q: ' ' }, { q: ['ab'] }, { lat: '1' }, { ...point, q: 'city' },
    { ...point, lat: '91' }, { ...point, lng: 'Infinity' }, { ...point, lng: '-181' }]) {
    await assert.rejects(s.lookup(input), { status: 400 })
  }
  assert.equal(s.calls.length, 0)
})

test('weather route enforces session limits and returns retry headers', async t => {
  const s = setup()
  const server = createApp(config, undefined, s.lookup, undefined, testAuth()).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port + '/api/weather?q=Islamabad'
  const Cookie = await ownerCookie(url)
  const first = await fetch(url, { headers: { Cookie } })
  assert.equal(first.status, 200)
  const headers = { Cookie: Cookie + '; ' + first.headers.get('set-cookie').split(';')[0] }
  for (let i = 1; i < 10; i++) assert.equal((await fetch(url, { headers })).status, 200)
  const blocked = await fetch(url, { headers })
  assert.equal(blocked.status, 429)
  assert.ok(Number(blocked.headers.get('Retry-After')) > 0)
})

test('a Gemini 429, broken JSON or invalid alert yields a cached notice with weather intact', async () => {
  for (const [generate, attempts] of [
    [() => { throw Object.assign(new Error('RESOURCE_EXHAUSTED'), { status: 429 }) }, 3],
    [() => ({ text: 'broken' }), 1], [() => ({ text: '[{},{}]' }), 1],
  ]) {
    const s = setup({ generate })
    const result = await s.lookup(point)
    assert.equal(result.alertSource, 'fallback')
    assert.equal(result.weather.temp, 23)
    assert.equal((await s.lookup(point)).cached, true)
    assert.equal(s.calls.filter(call => call === 'gemini').length, attempts)
  }
})

test('Places asks for Pakistani regions, trims and deduplicates suggestions', async () => {
  let sent
  const suggest = createSuggestionService({ mapsKey: 'fixture' }, async (url, options) => {
    sent = { url, method: options.method, ...JSON.parse(options.body) }
    const row = { placePrediction: { placeId: 'place-1', text: { text: ' Multan,  Punjab, Pakistan ' } } }
    return Response.json({ suggestions: [{}, row, row] })
  })
  assert.deepEqual(await suggest({ q: ' Mul ' }), {
    source: 'google', suggestions: [{ description: 'Multan, Punjab, Pakistan', placeId: 'place-1' }],
  })
  assert.equal(sent.url, 'https://places.googleapis.com/v1/places:autocomplete')
  assert.equal(sent.method, 'POST')
  assert.deepEqual(sent.includedRegionCodes, ['pk'])
  assert.equal(sent.input, 'Mul')
})

test('denied, empty or offline Places uses local names and backs off after denial', async () => {
  for (const status of [403, 200, 0]) {
    let calls = 0
    const suggest = createSuggestionService({ mapsKey: 'fixture' }, async () => {
      calls++
      if (!status) throw Error('offline')
      return Response.json({ suggestions: [] }, { status })
    })
    const response = await suggest({ q: 'mUL' })
    assert.equal(response.source, 'local')
    assert.equal(response.suggestions[0].description, 'Multan, Punjab, Pakistan')
    assert.match((await suggest({ q: 'DG Khan' })).suggestions[0].description, /Dera Ghazi Khan/)
    assert.match((await suggest({ q: 'فیصل', lang: 'ur' })).suggestions[0].description, /Faisalabad/)
    assert.equal(calls, status === 403 ? 1 : 3)
  }
})

test('suggestions reject malformed queries and have an independent IP limit', async t => {
  const server = createApp(validateEnv({ NODE_ENV: 'test' }), undefined, async () => ({ cached: true }), undefined, testAuth()).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const weather = 'http://127.0.0.1:' + server.address().port + '/api/weather'
  const base = weather + '/suggest?'
  const Cookie = await ownerCookie(base)
  const get = url => fetch(url, { headers: { Cookie } })
  const invalid = ['', 'q=M', 'q=Mu&q=La', 'q=La&other=x', 'lat=1&lng=2', 'q=' + 'x'.repeat(121)]
  for (const query of invalid) assert.equal((await get(base + query)).status, 400)
  for (let i = invalid.length; i < 60; i++) assert.equal((await get(base + 'q=Mul')).status, 200)
  const res = await get(base + 'q=Mul')
  assert.equal(res.status, 429)
  assert.ok(Number(res.headers.get('Retry-After')) > 0)
  assert.equal((await get(weather + '?q=Multan')).status, 200)
})
