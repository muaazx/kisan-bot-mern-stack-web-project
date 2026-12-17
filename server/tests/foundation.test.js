import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createApp } from '../app.js'
import { testAuth, ownerCookie } from './helpers/auth.js'
import { validateEnv } from '../config/env.js'
import { databaseStatus } from '../config/db.js'

const config = validateEnv({ NODE_ENV: 'test' })

async function start(t, probe) {
  const server = createApp(config, probe, undefined, undefined, testAuth()).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  return 'http://127.0.0.1:' + server.address().port + '/api/health'
}

test('defaults accept standalone MongoDB and Atlas without provider keys', () => {
  assert.equal(config.uri, 'mongodb://127.0.0.1:27017/agrisol')
  const uri = 'mongodb+srv://user:password@cluster.example.org/agrisol'
  assert.equal(validateEnv({ MONGODB_URI: uri }).uri, uri)
})

test('invalid settings fail without disclosing credentials', () => {
  for (const env of [
    { PORT: '0' }, { PORT: '65536' }, { PORT: '5.5' }, { CLIENT_ORIGIN: '*' },
    { CLIENT_ORIGIN: 'https://example.org/path' }, { NODE_ENV: 'invalid' },
    { MONGODB_URI: 'http://wrong' }, { MONGODB_URI: 'mongodb://localhost:99999' },
    { NODE_ENV: 'production' }, { SESSION_SECRET: 'short' },
  ]) assert.throws(() => validateEnv(env), /PORT|CLIENT_ORIGIN|NODE_ENV|MONGODB_URI|SESSION_SECRET/)
})

test('readiness checks current database state on every request', async t => {
  let state = 'connected'
  const url = await start(t, async () => state)
  for (state of ['connected', 'connecting', 'disconnected', 'disconnecting', 'connected']) {
    const res = await fetch(url)
    const body = await res.json()
    assert.equal(res.status, state === 'connected' ? 200 : 503)
    assert.equal(body.status, state === 'connected' ? 'ok' : 'degraded')
    assert.equal(body.database, state)
    assert.ok(Number.isInteger(body.uptime) && body.uptime >= 0)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    assert.ok(res.headers.has('x-request-id'))
    assert.match(res.headers.get('ratelimit'), /limit=60/)
  }
})

test('a disconnected Mongoose instance cannot report ready', async () => {
  assert.equal(await databaseStatus(), 'disconnected')
})

test('a connected driver must also answer the live ping', async t => {
  const command = t.mock.fn(async () => ({ ok: 1 }))
  const connection = { readyState: 1, db: { command } }
  const url = await start(t, () => databaseStatus(connection))
  assert.equal((await fetch(url)).status, 200)
  assert.deepEqual(command.mock.calls[0].arguments[0], { ping: 1 })
  command.mock.mockImplementation(async () => { throw new Error('timeout') })
  assert.equal((await fetch(url)).status, 503)
})

test('CORS allows the configured client and denies unknown origins', async t => {
  const url = await start(t)
  const res = await fetch(url, { method: 'OPTIONS', headers: { Origin: config.origin } })
  assert.equal(res.status, 204)
  assert.equal(res.headers.get('access-control-allow-origin'), config.origin)
  const denied = await fetch(url, { headers: { Origin: 'https://invalid.example' } })
  assert.equal(denied.status, 403)
  assert.equal((await denied.json()).error.code, 'ORIGIN_DENIED')
})

test('anonymous cookie is reused, and a tampered signature is replaced', async t => {
  const url = await start(t)
  const cookie = (await fetch(url)).headers.get('set-cookie')
  assert.match(cookie, /HttpOnly; SameSite=Lax/)
  const value = cookie.split(';')[0]
  const repeat = await fetch(url, { headers: { Cookie: value } })
  assert.equal(repeat.headers.has('set-cookie'), false)
  const changed = value.replace(/\.(.)/, (_, c) => c === 'x' ? '.y' : '.x')
  const invalid = await fetch(url, { headers: { Cookie: changed } })
  assert.ok(invalid.headers.has('set-cookie'))
})

test('errors use safe JSON and include the request ID', async t => {
  const url = await start(t, async () => { throw new Error('private detail') })
  const Cookie = await ownerCookie(url)
  const post = body => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
  for (const [path, options, status] of [
    ['/missing', {}, 404], ['', post('{'), 400], ['', post('x'.repeat(17000)), 413], ['', {}, 500],
  ]) {
    const res = await fetch(url + path, { ...options, headers: { ...options.headers, Cookie } })
    const body = await res.json()
    assert.equal(res.status, status)
    assert.equal(body.error.requestId, res.headers.get('x-request-id'))
    assert.doesNotMatch(JSON.stringify(body), /private detail/)
  }
})

test('the 61st health request is rate limited with a retry hint', async t => {
  const url = await start(t)
  for (let i = 0; i < 60; i++) await (await fetch(url)).text()
  const res = await fetch(url)
  assert.equal(res.status, 429)
  assert.ok(Number(res.headers.get('retry-after')) > 0)
  assert.equal((await res.json()).error.retryAfterSeconds, Number(res.headers.get('retry-after')))
})
