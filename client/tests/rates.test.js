import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { filterRates, relativeTime, requestRates } from '../src/features/rates/rates.js'

const rows = [
  { cropName: 'Wheat', market: 'Kasur Mandi', category: 'Crops', variety: 'گندم', pricePer40Kg: 5200,
    pricePer100Kg: 13000, minPrice40Kg: 5000, maxPrice40Kg: 5400, officialDate: '2026-12-16' },
  { cropName: 'Ginger', market: 'Okara', category: 'Spices' },
]

test('filters by crop, mandi, Urdu variety and category together', () => {
  for (const term of ['WHEAT', 'kasur', 'گندم']) assert.deepEqual(filterRates(rows, 'Crops', term), [rows[0]])
  assert.equal(filterRates(rows, 'Spices', 'Kasur').length, 0)
  assert.equal(filterRates(rows, 'All', '').length, 2)
  assert.equal(relativeTime('2026-01-01T00:00:00Z', Date.parse('2026-01-01T00:12:00Z')), '12 min ago')
})

test('rate limit keeps prior state and exposes the cooldown', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: { message: 'Wait' } },
    { status: 429, headers: { 'Retry-After': '300' } }))
  const response = await requestRates(true)
  assert.equal(response.cooldown, 300)
  assert.equal(response.snapshot, null)
  assert.equal(response.message, 'Wait')
})

test('table includes both unit prices, range, source date and Urdu variety', async () => {
  const vite = await createServer({ server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } })
  try {
    const { RatesTable } = await vite.ssrLoadModule('/src/features/rates/RatesPanel.jsx')
    const html = renderToStaticMarkup(createElement(RatesTable, { rows }))
    for (const value of ['5,200','13,000','5,000 – 5,400','16 Dec 2026','گندم','Kasur Mandi','—']) assert.ok(html.includes(value))
  } finally {
    await vite.close()
  }
})
