import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { scraperSources } from '../config/scraperSources.js'
import { parseRates, rateKey } from '../scrapers/adapters/kisanKaPakistan.js'
import { createScraper } from '../services/scraperService.js'
import { startScheduler } from '../services/scraperScheduler.js'
import { validateEnv } from '../config/env.js'
import CropRate from '../models/CropRate.js'

const wheat = scraperSources.find(s => s.slug === 'wheat')
const row = {
  commodity: { name: 'Wheat', urduName: 'گندم' },
  province: 'Punjab', market: 'Sample Mandi', qualityStatus: 'VALID',
  priceAverage: 'PKR 12,345', priceMin: 'Rs. 12,000', priceMax: 13000, unit: '100 KG',
  priceDate: '2026-12-16', changePercent: '-1.5%',
}

function page(rows, family = 'wheat') {
  const text = '2:Taa,' + JSON.stringify({
    initialGovPrices: rows, initialPrices: [{ price: 123 }], initialCropFamilyId: family,
  })
  const chunk = value => '<script>self.__next_f.push(' + JSON.stringify([1, value]) + ')</script>'
  return '<table><tr><td>99999</td></tr></table>' + chunk(text.slice(0, 46)) + chunk(text.slice(46))
}

test('extracts only official records from split JSON and rounds per-maund amounts', async () => {
  const [result] = parseRates(page([row]), wheat)
  assert.equal(result.pricePer40Kg, 4938)
  assert.equal(result.pricePer100Kg, 12345)
  assert.equal(result.minPrice40Kg, 4800)
  assert.equal(result.maxPrice40Kg, 5200)
  assert.equal(result.changePercent, -1.5)
  assert.equal(result.variety, 'گندم')
  assert.equal(result.sourceUrl, wheat.url)
  await new CropRate(result).validate()
})

test('uses a native 40 kg result without inventing a 100 kg price or an official date', () => {
  const [result] = parseRates(page([{ ...row, unit: '40kg', priceAverage: null, priceValue: 2000,
    priceMin: null, priceMax: null, priceDate: null, changePercent: null }]), wheat)
  assert.equal(result.pricePer40Kg, 2000)
  assert.equal(result.pricePer100Kg, null)
  assert.equal(result.officialDate, null)
  assert.equal(result.changePercent, null)
})

test('retains the newest observation per normalized identity, including Unicode variety', () => {
  const old = { ...row, market: ' SAMPLE   mandi ', priceDate: '2026-11-30', priceAverage: 12000 }
  const other = { ...row, market: 'Market [2] "A"' }
  const results = parseRates(page([row, other, old]), wheat)
  assert.equal(results.length, 2)
  assert.equal(results[0].pricePer100Kg, 12345)
  assert.equal(rateKey(results[0]), rateKey({ ...results[0], market: old.market, pricePer100Kg: 1 }))
  for (const key of ['cropName', 'market', 'category', 'variety']) {
    assert.notEqual(rateKey(results[0]), rateKey({ ...results[0], [key]: 'other' }))
  }
})

test('excludes other provinces, invalid quality and by-products even on an approved page', () => {
  const result = parseRates(page([row, { ...row, province: 'Sindh', market: 'Other' },
    { ...row, commodity: { name: 'Wheat Straw' } }, { ...row, qualityStatus: 'INVALID', market: 'Old' }]), wheat)
  assert.equal(result.length, 1)
})

test('rejects incomplete pages, different families, invalid amounts and dates before writing', () => {
  for (const html of ['<table>Loading</table>', page([]), page([row], 'spices'), page([row]).slice(0, 90),
    ...[{ unit: 'kg' }, { priceAverage: '10,00' }, { priceAverage: 0 }, { priceMin: 16000 },
      { priceDate: '2026-02-30' }, { market: '' }].map(change => page([row, { ...row, ...change }]))]) {
    assert.throws(() => parseRates(html, wheat))
  }
})

test('sequential partial sync spaces requests, excludes disabled pages and retains failed market rows', async () => {
  const events = []
  const saved = new Map([['bad', 'previous']])
  const service = createScraper({
    sources: ['one', 'bad', 'off', 'last'].map(slug => ({ slug, enabled: slug !== 'off' })),
    pause: async ms => events.push(ms),
    load: async source => {
      events.push(source.slug)
      if (source.slug === 'bad') throw new Error()
      return [source.slug]
    },
    save: async ([slug]) => { saved.set(slug, 'new'); return 1 },
    writeMeta: async () => {}, warn: () => {},
  })
  const result = await service.sync()
  assert.deepEqual(events, ['one', 500, 'bad', 500, 'last'])
  assert.equal(saved.get('bad'), 'previous')
  assert.equal(result.lastSyncStatus, 'partial')
  assert.equal(result.recordsUpdated, 2)
  assert.match(result.lastError, /bad/)
})

test('overlap is refused and complete failure never changes the previous success timestamp', async () => {
  let state = { lastSyncedAt: 'prior' }
  const service = createScraper({
    sources: [wheat], load: async () => [], save: () => assert.fail('empty batches cannot write'),
    writeMeta: async values => { state = { ...state, ...values } }, warn: () => {},
  })
  const first = service.sync()
  assert.equal(await service.sync(), null)
  await first
  assert.equal(state.lastSyncStatus, 'failed')
  assert.equal(state.lastSyncedAt, 'prior')
  assert.equal(service.isSyncing, false)
})

test('metadata errors release the lock', async () => {
  const service = createScraper({ sources: [], writeMeta: async () => { throw Error('storage') } })
  await assert.rejects(service.sync(), /storage/)
  assert.equal(service.isSyncing, false)
})

test('test mode never initializes cron and invalid schedules fail early', () => {
  const settings = validateEnv({ NODE_ENV: 'test' }).scraper
  assert.equal(settings.test, true)
  assert.equal(settings.cron, '0 6 * * *')
  assert.equal(settings.timezone, 'Asia/Karachi')
  startScheduler(settings, {}, { init() { assert.fail('scheduler must stay disabled') } })()
  assert.throws(() => validateEnv({ SCRAPER_CRON: 'bad' }), /SCRAPER_CRON/)
})

test('scheduler seeds only empty stores and records the next 06:00 Karachi run', async () => {
  for (const [enabled, populated] of [[true, false], [true, true], [false, false]]) {
    let runs = 0, next
    const stop = startScheduler({ ...validateEnv({}).scraper, enabled }, {
      setSchedule: async fn => { next = fn() },
      sync: async () => { runs++ },
    }, { init: async () => {}, exists: async () => populated })
    await nextTurn()
    stop()
    assert.equal(runs, enabled && !populated ? 1 : 0)
    if (enabled) assert.equal(next.getUTCHours(), 1)
    else assert.equal(next, null)
  }
})
