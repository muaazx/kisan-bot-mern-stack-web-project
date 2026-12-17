import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import express from 'express'
import { schemeSources } from '../config/schemeSources.js'
import { parseSchemes } from '../scrapers/adapters/punjabSchemes.js'
import { createSchemeScraper } from '../services/schemeScraperService.js'
import { startSchemeScheduler } from '../services/schemeScheduler.js'
import { schemesRoutes } from '../routes/schemesRoutes.js'
import GovScheme from '../models/GovScheme.js'

const html = `<table class="Table"><thead><tr><th>Sr No</th><th>Name of the Scheme</th><th>Cost</th>
  <th>Allocation for 2026-27</th><th>Overall Targets</th></tr></thead><tbody>
  <tr><td>1</td><td>Agricultural Farm Mechanization Project (2025-26 To 2027-28)</td>
  <td>1,234.50</td><td>120</td><td><ul><li>Machinery @ 60% subsidy (Rs. 0.5 Million)</li>
  <li>Group II: 12 Implements</li></ul></td></tr>
  <tr><td>2</td><td>ADP Establishment of Village Seed Banks (2024-25 to 2026-27)</td>
  <td>300</td><td>56.5</td><td><p>Local seeds<br>Farmer training</p><p>Procurement of staff vehicles</p>
  <p>Rs. in Million</p></td></tr></tbody></table>`

test('Punjab table produces short, concrete display fields separately from budgets and raw targets', async () => {
  const rows = parseSchemes(html, schemeSources[0])
  assert.equal(rows.length, 2)
  assert.equal(rows[0].allocationYear, '2026-27')
  assert.equal(rows[0].totalCostMillion, 1234.5)
  assert.equal(rows[0].gestationPeriod, '2025-26 to 2027-28')
  assert.equal(rows[0].timeline, '2025–2028')
  assert.match(rows[0].farmerBenefits[0], /60%/)
  assert.equal(rows[1].simpleTitle, 'Village Seed Banks')
  assert.deepEqual(rows[1].farmerBenefits, ['Local seeds', 'Farmer training'])
  assert.equal(rows[1].targets.length, 4)
  for (const row of rows) {
    await new GovScheme(row).validate()
    assert.ok(row.scope.split(' ').length <= 18)
    assert.ok(row.farmerBenefits.every(b => b.split(' ').length < 12))
    assert.doesNotMatch(JSON.stringify(row.farmerBenefits), /million|procurement|allocation/i)
  }
  for (const broken of [html.replace('Cost', 'Amount'), html.replace('120', 'missing'), '<table></table>']) {
    assert.throws(() => parseSchemes(broken, schemeSources[0]))
  }
})

function store(fetchHtml) {
  const saved = new Map()
  let meta
  let query
  const model = {
    async init() {},
    async bulkWrite(ops) {
      for (const { updateOne } of ops) {
        assert.equal(updateOne.upsert, true)
        saved.set(updateOne.filter.schemeKey, updateOne.update.$set)
      }
    },
    find(filter) {
      query = filter
      return { sort: () => ({ limit: limit => ({ lean: () => [...saved.values()].slice(0, limit) }) }) }
    },
    countDocuments: () => saved.size,
  }
  const metadata = {
    updateOne: (_, update) => { meta = { ...meta, ...update.$set } },
    findById: () => ({ lean: () => meta }),
  }
  const service = createSchemeScraper({ fetchHtml, model, metadata })
  return { service, saved, filter: () => query }
}

test('same title upserts cleanly, failure retains previous records and timestamp', async () => {
  let page = html
  const { service, saved } = store(async () => page)
  await service.sync()
  page = html.replace('60%', '50%')
  const last = await service.sync()
  assert.equal(saved.size, 2)
  assert.match([...saved.values()][0].farmerBenefits[0], /50%/)
  page = 'invalid'
  const failed = await service.sync()
  assert.equal(failed.lastSyncStatus, 'failed')
  assert.equal(failed.lastSyncedAt, last.lastSyncedAt)
  assert.equal(saved.size, 2)
})

test('scheme filters escape search, overlapping refresh returns 409 and third POST returns 429', async t => {
  const gate = Promise.withResolvers()
  const started = Promise.withResolvers()
  const { service, filter } = store(() => { started.resolve(); return gate.promise })
  const server = express().use(schemesRoutes(service)).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port
  const refresh = () => fetch(url + '/refresh', { method: 'POST' })
  const first = refresh()
  await started.promise
  const second = await refresh()
  gate.resolve(html)
  assert.equal(second.status, 409)
  assert.equal((await first).status, 200)
  const third = await refresh()
  assert.equal(third.status, 429)
  assert.ok(Number(third.headers.get('Retry-After')) > 0)
  const data = await (await fetch(url + '?limit=1&category=Crop%20%26%20Research&search=a.b')).json()
  assert.equal(data.schemes.length, 1)
  assert.ok(data.meta.lastUpdated)
  assert.equal(filter().category, 'Crop & Research')
  assert.ok(filter().$or.some(term => term.targets?.test('a.b') && !term.targets.test('axb')))
  for (const invalid of ['limit=201', 'category=no', 'url=test']) {
    assert.equal((await fetch(url + '?' + invalid)).status, 400)
  }
})

test('no cron or initial work under NODE_ENV=test', () => {
  const stop = startSchemeScheduler({ test: true }, null, null)
  stop()
})
