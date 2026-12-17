import test from 'node:test'
import assert from 'node:assert/strict'
import { createAlertService } from '../services/geminiAlertService.js'

const config = { model: 'fixture-model', geminiKey: 'fixture' }
const data = {
  weather: { temp: 21, iconBaseUri: 'excluded' },
  airQuality: { aqi: 60 },
  pollen: { tree: 2 },
}

test('one structured request uses the configured model, input summary and hard output ceiling', async () => {
  const requests = []
  const client = { models: { generateContent: async request => {
    requests.push(request)
    return { text: JSON.stringify([
      { severity: 'low', title: 'Check soil', action: 'Check moisture before watering.' },
      { severity: 'medium', title: 'Tree pollen', action: 'Monitor the pollen forecast.' },
    ]) }
  } } }
  const run = createAlertService(config, { client, reserve: async () => true })
  assert.equal((await run(data)).alertSource, 'gemini')
  assert.equal(requests.length, 1)
  const [request] = requests
  assert.equal(request.model, config.model)
  assert.equal(request.config.maxOutputTokens, 250)
  assert.equal(request.config.httpOptions.retryOptions.attempts, 1)
  assert.equal(request.config.responseMimeType, 'application/json')
  assert.deepEqual(JSON.parse(request.contents), { temp: 21, airQuality: data.airQuality, pollen: data.pollen })
})

test('provider exhaustion blocks further calls during cooldown, local exhaustion blocks every call', async () => {
  let count = 0
  const client = { models: { generateContent: async () => {
    count++
    throw Object.assign(new Error(), { status: 429 })
  } } }
  const run = createAlertService(config, { client, reserve: async () => true })
  assert.equal((await run(data)).alertSource, 'fallback')
  await run(data)
  await createAlertService(config, { client, reserve: async () => false })(data)
  assert.equal(count, 1)
})
