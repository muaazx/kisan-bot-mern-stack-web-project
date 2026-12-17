import { test } from 'node:test'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { validateEnv } from '../config/env.js'
import { createApp } from '../app.js'

test('one proxy hop and comma-separated allowlist support exact credentialed CORS origins', async t => {
  const origins = ['http://localhost:5173', 'https://agri.example.org']
  const config = validateEnv({ NODE_ENV: 'test', CLIENT_URL: origins.join(', ') + '/' })
  const app = createApp(config, async () => 'connected')
  assert.equal(app.get('trust proxy'), 1)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port + '/api/health'
  for (const origin of origins) {
    const res = await fetch(url, { method: 'OPTIONS', headers: { origin } })
    assert.equal(res.status, 204)
    assert.equal(res.headers.get('access-control-allow-origin'), origin)
    assert.equal(res.headers.get('access-control-allow-credentials'), 'true')
  }
  assert.equal((await fetch(url, { headers: { origin: origins[1] + '.example.net' } })).status, 403)
  assert.throws(() => validateEnv({ CLIENT_URL: origins[0] + ',*' }), /CLIENT_URL/)
  for (const ip of ['192.0.2.1', '192.0.2.2']) {
    const res = await fetch(url, { headers: { 'X-Forwarded-For': ip } })
    assert.match(res.headers.get('ratelimit'), /remaining=59/)
  }
})
