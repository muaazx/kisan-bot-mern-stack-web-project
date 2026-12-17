import assert from 'node:assert/strict'
import { test } from 'node:test'
import { once } from 'node:events'
import express from 'express'
import { ratesRoutes } from '../routes/ratesRoutes.js'

async function serve(t, sync = async () => ({ lastSyncStatus: 'success' })) {
  const app = express()
  app.use(express.json())
  app.use('/api/rates', ratesRoutes({
    service: { sync },
    read: async query => ({ rates: [{ cropName: 'Gram' }], meta: { totalCount: 1, query } }),
  }))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  return 'http://127.0.0.1:' + server.address().port + '/api/rates'
}

test('rates supports category, Unicode search and bounded limit', async t => {
  const url = await serve(t)
  const params = new URLSearchParams({ category: 'Pulses & Seeds', search: 'چنا', limit: '3' })
  const response = await fetch(url + '?' + params)
  assert.equal(response.status, 200)
  assert.deepEqual((await response.json()).meta.query, { category: 'Pulses & Seeds', search: 'چنا', limit: 3 })
  for (const query of ['limit=1001', 'limit=0', 'limit=1.2', 'category=vegetables', 'search=x&search=y', 'url=abc']) {
    assert.equal((await fetch(url + '?' + query)).status, 400)
  }
})

test('POST refresh returns the saved snapshot, then 409 for overlap and 429 on a third request', async t => {
  let runs = 0
  const url = await serve(t, async () => ++runs === 1 ? { lastSyncStatus: 'success' } : null)
  const refresh = () => fetch(url + '/refresh', { method: 'POST' })
  assert.equal((await (await refresh()).json()).rates[0].cropName, 'Gram')
  assert.equal((await refresh()).status, 409)
  const limited = await refresh()
  assert.equal(limited.status, 429)
  assert.equal(runs, 2)
  assert.ok(Number(limited.headers.get('retry-after')) > 0)
  assert.equal((await fetch(url)).status, 200)
})

test('total scrape failure returns the prior saved rows and a 502', async t => {
  const url = await serve(t, async () => ({ lastSyncStatus: 'failed' }))
  const response = await fetch(url + '/refresh', { method: 'POST' })
  assert.equal(response.status, 502)
  assert.equal((await response.json()).rates.length, 1)
})
