import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { request } from 'node:http'
import { createApp } from '../app.js'
import { testAuth, ownerCookie } from './helpers/auth.js'
import { validateEnv } from '../config/env.js'

async function serve(t, checkDatabase = async () => 'connected', lookupWeather) {
  const config = validateEnv({ NODE_ENV: 'production', SESSION_SECRET: randomUUID() })
  const app = createApp(config, checkDatabase, lookupWeather, undefined, testAuth())
  const stdout = [], stderr = []
  t.mock.method(console, 'log', (...args) => stdout.push(args.join(' ')))
  t.mock.method(console, 'error', (...args) => stderr.push(args.join(' ')))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  return { base: 'http://127.0.0.1:' + server.address().port, stdout, stderr }
}

test('GET and HEAD health checks emit one line each with the server request ID and final status', async t => {
  let state = 'connected'
  const { base, stdout, stderr } = await serve(t, async () => state)
  for (const method of ['GET', 'HEAD']) {
    const res = await fetch(base + '/api/health', { method, headers: { 'X-Request-Id': 'client-value' } })
    assert.equal(res.status, 200)
    assert.match(res.headers.get('set-cookie'), /Secure/)
    const line = JSON.parse(stdout.at(-1))
    assert.equal(line.event, 'http_request')
    assert.equal(line.method, method)
    assert.equal(line.path, '/api/health')
    assert.equal(line.statusCode, 200)
    assert.equal(line.requestId, res.headers.get('x-request-id'))
    assert.notEqual(line.requestId, 'client-value')
    assert.ok(Number.isFinite(line.durationMs) && line.durationMs >= 0)
  }
  state = 'disconnected'
  const degraded = await fetch(base + '/api/health')
  assert.equal(degraded.status, 503)
  assert.equal(JSON.parse(stderr[0]).statusCode, 503)
  assert.equal(stdout.length, 2)
  assert.equal(stderr.length, 1)
})

test('logs omit prompts, uploads, query strings, headers, session IDs and unknown paths', async t => {
  const { base, stdout, stderr } = await serve(t, undefined, async () => ({ cached: true }))
  const headers = { Authorization: 'Bearer private-token', Cookie: 'key=private-cookie; ' + await ownerCookie(base) }
  // Session-store callbacks can delay the server's finish event past fetch().
  await t.waitFor(() => assert.equal(stdout.length, 1), { interval: 5 })
  stdout.length = 0
  const body = new FormData()
  body.append('image', new Blob(['private-pixels'], { type: 'image/jpeg' }), 'private.jpg')
  body.append('caption', 'private-caption')
  const cases = [
    ['/api/weather?q=private-city', {}, 200, '/api/weather'],
    ['/api/weather/suggest?q=private-village', {}, 200, '/api/weather/suggest'],
    ['/api/rates?limit=private-query', {}, 400, '/api/rates'],
    ['/api/schemes?limit=private-query', {}, 400, '/api/schemes'],
    ['/api/chat/private-id', {}, 400, '/api/chat/:sessionId'],
    ['/api/chat/private-id', { method: 'DELETE' }, 400, '/api/chat/:sessionId'],
    ['/api/chat/text', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'private-prompt' }) }, 400, '/api/chat/text'],
    ['/api/chat/image', { method: 'POST', body }, 400, '/api/chat/image'],
    ['/api/chat/voice', { method: 'POST', body: 'private-audio' }, 415, '/api/chat/voice'],
    ['/private-path', {}, 404, 'unmatched'],
    ['/api/health', { headers: { Origin: 'https://private.invalid' } }, 403, '/api/health'],
    ['/api/chat/text', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: '{private-malformed' }, 400, '/api/chat/text'],
  ]
  for (const [path, options, status, label] of cases) {
    const count = stdout.length
    const res = await fetch(base + path, { ...options, headers: { ...headers, ...options.headers } })
    assert.equal(res.status, status)
    await t.waitFor(() => assert.equal(stdout.length, count + 1), { interval: 5 })
    const log = JSON.parse(stdout.at(-1))
    assert.equal(log.path, label)
    assert.equal(log.statusCode, status)
    assert.equal(log.requestId, res.headers.get('x-request-id'))
    if (status >= 400) assert.equal(log.errorCode, (await res.json()).error.code)
  }
  assert.equal(stdout.length, cases.length)
  assert.equal(stderr.length, 0)
  assert.doesNotMatch(stdout.join(''), /private|Bearer|Cookie|Authorization/i)
})

test('unexpected errors get one safe stderr line with no exception details', async t => {
  const { base, stdout, stderr } = await serve(t, async () => { throw Error('private-diagnostic') })
  const res = await fetch(base + '/api/health')
  assert.equal(res.status, 500)
  assert.equal(stderr.length, 1)
  assert.equal(stdout.length, 0)
  assert.doesNotMatch(stderr[0], /private-diagnostic/)
  const entry = JSON.parse(stderr[0])
  assert.equal(entry.errorCode, 'INTERNAL_ERROR')
  assert.equal(entry.requestId, (await res.json()).error.requestId)
})

test('an interrupted request is recorded once without reporting a false 200', { timeout: 5000 }, async t => {
  const started = Promise.withResolvers()
  const closed = Promise.withResolvers()
  const { base, stderr, stdout } = await serve(t, async () => {
    started.resolve()
    await closed.promise
    return 'connected'
  })
  t.mock.method(console, 'error', line => { stderr.push(line); closed.resolve() })
  const req = request(base + '/api/health')
  req.on('error', () => {})
  req.end()
  await started.promise
  req.destroy()
  await closed.promise
  assert.equal(stdout.length, 0)
  assert.equal(stderr.length, 1)
  const entry = JSON.parse(stderr[0])
  assert.equal(entry.errorCode, 'CONNECTION_CLOSED')
  assert.equal(entry.statusCode, null)
})
