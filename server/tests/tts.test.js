import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createApp } from '../app.js'
import { testAuth, ownerCookie } from './helpers/auth.js'
import { validateEnv } from '../config/env.js'
import { createTtsService } from '../services/ttsService.js'
import { GeminiError } from '../services/geminiClient.js'

const phrase = 'آم کے صحت مند پودے'
const config = validateEnv({ NODE_ENV: 'test' })

async function setup(t, generate) {
  let time = 0
  const logs = []
  const client = { generateContentWithFallback: t.mock.fn(generate) }
  const speak = createTtsService(config, { client, now: () => time })
  for (const method of ['log', 'warn', 'error']) t.mock.method(console, method, line => logs.push(line))
  const server = createApp(config, undefined, undefined, speak, testAuth()).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const url = 'http://127.0.0.1:' + server.address().port + '/api/tts'
  const Cookie = await ownerCookie(url)
  await t.waitFor(() => assert.equal(JSON.parse(logs.at(-1)).path, '/api/auth/login'), { interval: 5 })
  logs.length = 0
  const post = (body, type = 'application/json') => fetch(url, {
    method: 'POST', headers: { 'Content-Type': type, Cookie }, body: JSON.stringify(body),
  })
  return { post, logs, provider: client.generateContentWithFallback.mock, speak, advance(ms) { time += ms } }
}

function fixture(fill = 4) {
  const inlineData = { mimeType: 'audio/l16; rate=24000; channels=1', data: Buffer.alloc(9600, fill).toString('base64') }
  return { result: { candidates: [{ finishReason: 'STOP', content: { parts: [{ inlineData }] } }] } }
}

test('TTS rejects empty, oversized, non-JSON and unexpected input before provider calls', async t => {
  const { post, provider } = await setup(t)
  for (const body of [{}, { text: '' }, { text: '  \n\u0000' }, { text: 3 }, { text: 'آ'.repeat(601) },
    { text: phrase, voice: 'custom' }, { text: phrase, lang: 'en' }]) {
    assert.equal((await post(body)).status, 400)
  }
  assert.equal((await post({ text: phrase }, 'text/plain')).status, 415)
  assert.equal(provider.callCount(), 0)
})

test('TTS serves playable PCM WAV, normalizes whitespace, caches by digest and logs no input', async t => {
  const { post, provider, logs, advance } = await setup(t, () => fixture())
  const response = await post({ lang: 'ur', text: '  ' + phrase.replace(' ', '\n\u0001') + '  ' })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), 'audio/wav')
  assert.match(response.headers.get('cache-control'), /no-store/)
  const data = Buffer.from(await response.arrayBuffer())
  assert.equal(data.toString('ascii', 0, 4), 'RIFF')
  assert.equal(data.toString('ascii', 8, 12), 'WAVE')
  assert.equal(data.readUInt32LE(4), data.length - 8)
  assert.equal(data.readUInt16LE(22), 1)
  assert.equal(data.readUInt32LE(24), 24000)
  assert.equal(data.readUInt16LE(34), 16)
  assert.equal(data.readUInt32LE(40), data.length - 44)
  assert.equal(data.length, 9644)
  const repeat = await post({ text: phrase })
  assert.deepEqual(Buffer.from(await repeat.arrayBuffer()), data)
  assert.equal(provider.callCount(), 1)
  assert.ok(provider.calls[0].arguments[0].contents.endsWith(phrase))
  assert.deepEqual(provider.calls[0].arguments[0].config.responseModalities, ['AUDIO'])
  advance(30 * 60_000)
  assert.equal((await post({ text: phrase })).status, 200)
  assert.equal(provider.callCount(), 2)
  await t.waitFor(() => assert.equal(logs.length, 3), { interval: 5 })
  assert.ok(logs.every(line => JSON.parse(line).path === '/api/tts' && !line.includes('پودے')))
})

test('concurrent TTS requests share one generation and invalid or silent audio is never cached', async t => {
  const { speak, provider } = await setup(t, () => fixture(0))
  await Promise.all([assert.rejects(speak(phrase)), assert.rejects(speak(phrase))])
  assert.equal(provider.callCount(), 1)
  await assert.rejects(speak(phrase))
  assert.equal(provider.callCount(), 2)
})

test('TTS provider errors return safe JSON without leaking request or exception content', async t => {
  const { post, logs } = await setup(t, () => { throw Error(phrase) })
  const response = await post({ text: phrase })
  assert.equal(response.status, 503)
  assert.equal((await response.json()).error.code, 'TTS_UNAVAILABLE')
  assert.ok(!logs.join('').includes(phrase))
})

test('TTS returns a retry hint when both keys or the shared budget are unavailable', async t => {
  const { post } = await setup(t, () => { throw new GeminiError(37) })
  const response = await post({ text: phrase })
  assert.equal(response.status, 429)
  assert.equal(response.headers.get('retry-after'), '37')
  assert.equal((await response.json()).error.code, 'TTS_BUSY')
})

test('TTS independently limits repeated requests per IP, including cache hits', async t => {
  const { post, provider } = await setup(t, () => fixture())
  for (let i = 0; i < 12; i++) assert.equal((await post({ text: phrase })).status, 200)
  const response = await post({ text: phrase })
  assert.equal(response.status, 429)
  assert.ok(Number(response.headers.get('retry-after')) > 0)
  assert.equal((await response.json()).error.code, 'RATE_LIMITED')
  assert.equal(provider.callCount(), 1)
})
