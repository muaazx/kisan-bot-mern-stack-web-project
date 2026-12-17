import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { createApp } from '../app.js'
import { validateEnv } from '../config/env.js'
import { ownerCredentials } from '../scripts/seedOwner.js'
import { credentials, login, testAuth } from './helpers/auth.js'

async function start(t, auth = testAuth()) {
  const logs = []
  for (const name of ['log', 'error', 'warn']) t.mock.method(console, name, line => logs.push(line))
  const config = validateEnv({ NODE_ENV: 'production', SESSION_SECRET: randomUUID() })
  const server = createApp(config, async () => 'connected', async () => ({ cached: true }), undefined, auth)
    .listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port
  const call = async (path, method = 'GET', cookie = '') => {
    const res = await fetch(base + '/api/' + path, { method, headers: {
      Cookie: cookie, 'X-Forwarded-Proto': 'https', 'X-Forwarded-For': '192.0.2.10',
    } })
    assert.equal(res.headers.get('cache-control'), 'no-store')
    return res
  }
  return { base, call, logs, store: auth.store }
}

test('only health and authentication are public, including for future endpoints', async t => {
  const { call, base } = await start(t)
  for (const method of ['GET', 'HEAD']) assert.equal((await call('health', method)).status, 200)
  for (const path of ['auth/me', 'weather', 'weather/suggest?q=Mul', 'rates', 'schemes', 'chat/id', 'unknown']) {
    const res = await call(path)
    assert.equal(res.status, 401)
    assert.equal((await res.json()).authenticated, false)
  }
  for (const path of ['health', 'auth/register', 'rates/refresh', 'schemes/refresh', 'chat/text',
    'chat/image', 'chat/voice', 'tts', 'future']) {
    assert.equal((await call(path, 'POST')).status, 401)
  }
  assert.equal((await call('chat/id', 'DELETE')).status, 401)
  const malformed = await fetch(base + '/api/chat/text', {
    method: 'POST', body: '{', headers: { 'Content-Type': 'application/json' },
  })
  assert.equal(malformed.status, 401)
})

test('owner cookie is secure behind a proxy, rotates on login and is revoked on logout', async t => {
  const { call, base, store, logs } = await start(t)
  const expected = { authenticated: true, username: credentials.username }
  const res = await login(base, { ...credentials, username: ' ' + credentials.username.toUpperCase() + ' ' })
  assert.equal(res.status, 200)
  assert.ok(JSON.stringify(await res.json()) === JSON.stringify(expected))
  const header = res.headers.get('set-cookie')
  for (const part of ['agrisol.sid=', 'HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) assert.ok(header.includes(part))
  assert.ok(Math.abs(Date.parse(header.match(/Expires=([^;]+)/)[1]) - Date.now() - 604800000) < 60000)
  const first = header.split(';')[0]
  const again = await login(base, credentials, first)
  const cookie = again.headers.get('set-cookie').split(';')[0]
  assert.ok(first !== cookie)
  assert.equal((await call('auth/me', 'GET', first)).status, 401)
  assert.deepEqual(await (await call('auth/me', 'GET', cookie)).json(), expected)
  assert.equal((await call('weather?q=Multan', 'GET', cookie)).status, 200)
  assert.equal((await call('auth/register', 'POST', cookie)).status, 404)
  const logout = await call('auth/logout', 'POST', cookie)
  assert.equal(logout.status, 200)
  assert.ok(logout.headers.get('set-cookie').startsWith('agrisol.sid=;'))
  assert.equal(Object.keys(store.sessions).length, 0)
  assert.equal((await call('weather', 'GET', cookie)).status, 401)
  assert.equal((await call('auth/me', 'GET', cookie)).status, 401)
  for (const value of [...Object.values(credentials), first, cookie, 'Cookie', 'agrisol.sid']) {
    assert.ok(!logs.join('').includes(value))
  }
  const entries = logs.map(line => JSON.parse(line)).filter(line => line.path.startsWith('/api/auth/'))
  assert.ok(entries.length >= 6)
  for (const entry of entries) assert.deepEqual(Object.keys(entry), ['method', 'path', 'statusCode', 'durationMs'])
})

test('connect-mongo uses agrisol.sessions, creates a TTL index and removes the session on logout', async t => {
  const sessions = new Map()
  let index
  const collection = {
    async createIndex(keys, options) { index = { keys, seconds: options.expireAfterSeconds } },
    async findOne({ _id }) { return structuredClone(sessions.get(_id)) },
    async updateOne({ _id }, { $set }) {
      sessions.set(_id, structuredClone({ ...sessions.get(_id), ...$set }))
      return { upsertedCount: 1, matchedCount: 1 }
    },
    async deleteOne({ _id }) { sessions.delete(_id) },
  }
  const db = {
    readyState: 0, name: 'agrisol',
    getClient: () => ({ db: name => {
      assert.equal(name, 'agrisol')
      return { collection: key => { assert.equal(key, 'sessions'); return collection } }
    } }),
  }
  const { base, call } = await start(t, { db, findOwner: testAuth().findOwner })
  assert.equal((await call('rates')).status, 401)
  assert.equal((await login(base)).status, 503)
  db.readyState = 1
  const res = await login(base)
  assert.equal(res.status, 200)
  const cookie = res.headers.get('set-cookie').split(';')[0]
  assert.deepEqual(index, { keys: { expires: 1 }, seconds: 0 })
  assert.equal(sessions.size, 1)
  const doc = [...sessions.values()][0]
  assert.equal(doc.session.role, 'owner')
  assert.ok(doc.expires > Date.now())
  assert.ok(!JSON.stringify(doc).includes(credentials.password))
  assert.equal((await call('auth/me', 'GET', cookie)).status, 200)
  assert.equal((await call('auth/logout', 'POST', cookie)).status, 200)
  assert.equal(sessions.size, 0)
})

test('invalid credentials are indistinguishable and attempt six is rate limited', async t => {
  const { base, logs } = await start(t)
  const wrong = { ...credentials, password: randomUUID() }
  const missing = { ...credentials, username: randomUUID() }
  let message
  for (const body of [wrong, missing, {}, { username: { $ne: null } }, wrong]) {
    const res = await login(base, body)
    assert.equal(res.status, 401)
    assert.equal(res.headers.has('set-cookie'), false)
    const data = await res.json()
    message ??= data
    assert.equal(data.error.code, 'INVALID_CREDENTIALS')
    assert.deepEqual(data, message)
  }
  const blocked = await login(base)
  assert.equal(blocked.status, 429)
  assert.ok(Number(blocked.headers.get('retry-after')) > 0)
  assert.ok(!logs.join('').includes(wrong.password))
})

test('seed rejects absent, weak and bcrypt-truncated credentials before connecting', () => {
  assert.throws(() => ownerCredentials({}))
  for (const value of ['', randomUUID().slice(0, 8), 'a'.repeat(20), randomUUID().repeat(3)]) {
    assert.throws(() => ownerCredentials({ OWNER_USERNAME: credentials.username, OWNER_PASSWORD: value }))
  }
  assert.ok(ownerCredentials({ OWNER_USERNAME: credentials.username, OWNER_PASSWORD: randomUUID() }).username)
})
