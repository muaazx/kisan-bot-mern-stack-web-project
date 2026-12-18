import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import express from 'express'
import { validateEnv } from '../config/env.js'
import { chatRoutes } from '../routes/chatRoutes.js'
import { createGeminiClient } from '../services/geminiClient.js'
import { chatRequest } from '../services/kisanBotService.js'
import { normalizeMime } from '../middleware/chatMedia.js'
import { wave, tinyImage } from './fixtures/media.js'

const config = validateEnv({ NODE_ENV: 'test' })
const sessionId = randomUUID()
const post = message => ({
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId, message }),
})
async function serve(t, send) {
  const app = express()
  app.use(express.json(), chatRoutes(config, { send }))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  return 'http://127.0.0.1:' + server.address().port
}

function simulate(generate, now = Date.now) {
  return createGeminiClient({ ...config.weather, geminiKey: randomUUID(), fallbackKey: randomUUID() }, {
    now, reserve: async () => true,
    create: (_, slot) => ({ models: { generateContent: request => generate(slot, request) } }),
  })
}

test('quota failover skips the cooling primary and probes it again after 60 seconds', async () => {
  let time = 100
  const calls = []
  const ai = simulate((slot, request) => {
    calls.push(slot)
    assert.equal(request.config.httpOptions.retryOptions.attempts, 1)
    if (calls.length === 1) throw Object.assign(Error('RESOURCE_EXHAUSTED'), { status: 429 })
    return { text: 'ok' }
  }, () => time)
  const run = () => ai.generateContentWithFallback({ contents: 'test' }, 50)
  assert.equal((await run()).keySlot, 'fallback')
  time += 59999
  assert.equal((await run()).keySlot, 'fallback')
  time++
  assert.equal((await run()).keySlot, 'primary')
  assert.deepEqual(calls, ['primary', 'fallback', 'fallback', 'primary'])
})

test('key availability and quota messages permit exactly one failover', async () => {
  for (const error of [{ status: 401 }, { status: 403 }, { status: 503 }, Error('Quota exceeded'), Error('Rate limit')]) {
    const ai = simulate(slot => {
      if (slot === 'primary') throw error
      return { text: 'ok' }
    })
    assert.equal((await ai.generateContentWithFallback({}, 20)).keySlot, 'fallback')
  }
})

test('all keys exhausted returns a safe 429 and retry hint without calling a cooling slot', async t => {
  let count = 0
  const ai = simulate(() => {
    count++
    throw Object.assign(Error('private upstream diagnostic'), { status: 429 })
  })
  const base = await serve(t, () => ai.generateContentWithFallback({}, 2))
  for (let i = 0; i < 2; i++) {
    const response = await fetch(base + '/text', post('How to grow rice?'))
    assert.equal(response.status, 429)
    const { error } = await response.json()
    assert.equal(error.code, 'ALL_GEMINI_KEYS_EXHAUSTED')
    assert.ok(error.retryAfterSeconds > 0)
    assert.equal(response.headers.get('Retry-After'), String(error.retryAfterSeconds))
    assert.doesNotMatch(JSON.stringify(error), /diagnostic|keySlot/)
  }
  assert.equal(count, 2 * (1 + config.weather.fallbackModels.length))
})

test('ordered model pairs recover from missing models and quota with one budget reservation', async () => {
  const weather = validateEnv({
    GEMINI_MODEL: 'gemini-first', GEMINI_FALLBACK_MODELS: 'gemini-next, gemini-first,gemini-next,gemini-final',
    GEMINI_API_KEY: randomUUID(), GEMINI_API_KEY_2: randomUUID(),
  }).weather
  assert.deepEqual(weather.fallbackModels, ['gemini-next', 'gemini-final'])
  let reservations = 0
  const attempts = []
  const errors = [404, 400, 429, 503, 504]
  const ai = createGeminiClient(weather, {
    reserve: async () => ++reservations,
    create: (_, slot) => ({ models: { generateContent({ model, config }) {
      attempts.push([model, slot, config.maxOutputTokens])
      if (errors.length) throw Object.assign(Error('unsupported'), { status: errors.shift() })
      return { text: 'ok' }
    } } }),
  })
  const run = () => ai.generateContentWithFallback({ config: { maxOutputTokens: 250 } }, 40)
  assert.equal((await run()).keySlot, 'fallback')
  assert.equal(reservations, 1)
  assert.deepEqual(attempts, ['gemini-first', 'gemini-next', 'gemini-final'].flatMap(model =>
    ['primary', 'fallback'].map(slot => [model, slot, 250])))
  assert.equal((await run()).model, 'gemini-final')
  assert.equal(attempts.length, 7)
})

test('one key can switch models independently and the preview uses the beta endpoint', async () => {
  const calls = []
  const ai = createGeminiClient({ ...config.weather, geminiKey: randomUUID() }, {
    reserve: async () => true,
    create: () => ({ models: { generateContent({ model, config }) {
      calls.push([model, config.httpOptions.apiVersion])
      if (calls.length < 3) throw Error('RESOURCE_EXHAUSTED')
      return { text: 'ok' }
    } } }),
  })
  assert.equal((await ai.generateContentWithFallback({}, 1)).keySlot, 'primary')
  assert.deepEqual(calls, [['gemini-3.5-flash-lite', undefined], ['gemini-3.1-flash-lite', undefined],
    ['gemini-3-flash-preview', 'v1beta']])
})

test('text uses the latest six messages, weather and 400-token cap', async t => {
  const history = Array.from({ length: 10 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: String(i) }))
  const base = await serve(t, input => {
    const request = chatRequest({ ...input, weatherContext: 'Punjab' }, history, config.chat.maxOutputTokens)
    return { request }
  })
  const res = await fetch(base + '/text', post('  Wheat  '))
  assert.equal(res.status, 201)
  const { request } = await res.json()
  assert.deepEqual(request.contents.map(c => c.parts[0].text), ['4','5','6','7','8','9','Local weather: Punjab\nWheat'])
  assert.equal(request.contents[5].role, 'model')
  assert.equal(request.config.maxOutputTokens, 400)
  assert.equal((await fetch(base + '/text', post('x'.repeat(1001)))).status, 400)
  assert.equal((await fetch(base + '/text', post('  '))).status, 400)
})

function upload(base, field, data, type, duration = 1, lang) {
  const body = new FormData()
  body.append('sessionId', sessionId)
  if (lang) {
    body.append('lang', lang)
    body.append('weatherContext', 'Multan, 28°C')
  }
  body.append(field, new Blob([data], { type }), 'upload')
  if (field === 'audio') body.append('durationSec', String(duration))
  else body.append('caption', 'Crop spots')
  return fetch(base + (field === 'audio' ? '/voice' : '/image'), { method: 'POST', body })
}

test('language reaches text, voice and image instructions alongside weather without changing limits', async t => {
  const received = []
  const base = await serve(t, input => {
    received.push(input)
    return chatRequest(input, [], 400).config
  })
  const options = post('Wheat')
  options.body = JSON.stringify({ sessionId, message: 'گندم', lang: 'en' })
  const text = await fetch(base + '/text', options)
  const { systemInstruction } = await text.json()
  assert.match(systemInstruction, /plain English/)
  assert.match(systemInstruction, /You are AgriSol,/)
  for (const [field, file, mime] of [['audio', wave(15), 'audio/wav'], ['image', tinyImage, 'image/png']]) {
    const res = await upload(base, field, file, mime, 15, 'ur')
    assert.equal(res.status, 201)
    const config = await res.json()
    assert.match(config.systemInstruction, /Pakistani Urdu/)
    assert.match(config.systemInstruction, /ایگری سول in Urdu script/)
    assert.equal(config.maxOutputTokens, 400)
    assert.equal(received.at(-1).weatherContext, 'Multan, 28°C')
  }
  options.body = JSON.stringify({ sessionId, message: 'Wheat', lang: 'unknown' })
  assert.equal((await fetch(base + '/text', options)).status, 400)
  assert.equal(received.length, 3)
})

test('only valid memory uploads reach inline Gemini parts. Both duration checks and byte limits apply', async t => {
  assert.equal(normalizeMime('audio/webm;codecs=opus'), 'audio/webm')
  assert.equal(normalizeMime(' Audio/OGG; codecs=opus'), 'audio/ogg')
  const sent = []
  const base = await serve(t, input => {
    sent.push(chatRequest(input, [], 400).contents[0].parts[1].inlineData)
    return input.mediaMeta
  })
  const voice = await upload(base, 'audio', wave(15), 'audio/wav', 15)
  assert.equal(voice.status, 201)
  assert.equal((await voice.json()).durationSec, 15)
  assert.equal((await upload(base, 'audio', wave(), 'audio/wav', 20)).status, 400)
  assert.equal((await upload(base, 'audio', wave(16), 'audio/wav', 1)).status, 400)
  assert.equal((await upload(base, 'audio', Buffer.alloc(524289), 'audio/webm')).status, 413)
  assert.equal((await upload(base, 'audio', wave(), 'application/octet-stream')).status, 415)
  assert.equal((await upload(base, 'image', Buffer.alloc(1048577), 'image/jpeg')).status, 413)
  assert.equal((await upload(base, 'image', tinyImage, 'image/gif')).status, 415)
  assert.equal((await upload(base, 'image', wave(), 'image/jpeg')).status, 415)
  assert.equal((await upload(base, 'image', tinyImage, 'image/png')).status, 201)
  assert.deepEqual(sent.map(part => part.mimeType), ['audio/wav', 'image/png'])
  assert.equal(sent[1].data, tinyImage.toString('base64'))
})

test('one 12 per minute limiter covers all three modes', async t => {
  const base = await serve(t, () => ({ reply: 'ok' }))
  for (let i = 0; i < 11; i++) assert.equal((await fetch(base + '/text', post('Maize'))).status, 201)
  assert.equal((await upload(base, 'image', tinyImage, 'image/png')).status, 201)
  const limited = await upload(base, 'audio', wave(), 'audio/wav')
  assert.equal(limited.status, 429)
  assert.ok(Number(limited.headers.get('Retry-After')) > 0)
})
