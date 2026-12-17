import axios from 'axios'
import { setTimeout as delay } from 'node:timers/promises'
import CropRate from '../models/CropRate.js'
import ScraperMeta from '../models/ScraperMeta.js'
import { scraperSources, sourceName } from '../config/scraperSources.js'
import { parseRates } from '../scrapers/adapters/kisanKaPakistan.js'

export async function fetchSource(source) {
  const { data, headers } = await axios.get(source.url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 AgriSol/1.0',
      Accept: 'text/html,application/xhtml+xml',
    },
    timeout: 15000,
    signal: AbortSignal.timeout(16000),
    maxRedirects: 0,
    maxContentLength: 2 * 1024 * 1024,
    responseType: 'text',
  })
  if (!headers['content-type']?.includes('text/html')) throw new Error('Unexpected format')
  return parseRates(data, source)
}

async function saveRows(rows) {
  // Validate the whole page before any write. Never delete absent markets.
  await Promise.all(rows.map(row => new CropRate(row).validate()))
  const previous = await CropRate.find({ rowKey: { $in: rows.map(r => r.rowKey) } }, 'rowKey officialDate').lean()
  const dates = new Map(previous.map(row => [row.rowKey, row.officialDate]))
  const updates = rows.filter(row => (row.officialDate ?? '') >= (dates.get(row.rowKey) ?? ''))
  if (!updates.length) throw new Error('Outdated observations')
  const result = await CropRate.bulkWrite(updates.map(row => ({
    updateOne: { filter: { rowKey: row.rowKey }, update: { $set: row }, upsert: true },
  })))
  return result.matchedCount + result.upsertedCount
}

async function updateMeta(values) {
  await ScraperMeta.findOneAndUpdate({ _id: 'rates' }, { $set: values }, { upsert: true, runValidators: true })
}

export function createScraper({
  sources = scraperSources, load = fetchSource, save = saveRows,
  writeMeta = updateMeta, pause = delay, warn = console.warn,
} = {}) {
  let isSyncing = false
  let getNextRun = () => null

  async function sync() {
    if (isSyncing) return null
    isSyncing = true
    try {
      const enabled = sources.filter(source => source.enabled)
      const failed = []
      let recordsUpdated = 0
      const lastAttemptAt = new Date()
      for (const [index, source] of enabled.entries()) {
        if (index) await pause(500)
        try {
          const rows = await load(source)
          if (!rows.length) throw new Error('Empty page')
          recordsUpdated += await save(rows)
        } catch (error) {
          failed.push(source.slug)
          warn('Rates refresh failed for', source.slug, error.response?.status ?? 'unavailable or invalid data')
        }
      }
      const lastSyncStatus = !recordsUpdated ? 'failed' : failed.length ? 'partial' : 'success'
      const lastError = failed.length ? 'Could not update ' + failed.join(', ') + '. Previous rates retained.'
        : enabled.length ? null : 'No enabled sources.'
      const result = {
        lastAttemptAt, recordsUpdated, lastSyncStatus, lastError, nextScheduledRun: getNextRun(),
        ...(recordsUpdated > 0 && { lastSyncedAt: new Date() }),
      }
      await writeMeta(result)
      return result
    } finally {
      isSyncing = false
    }
  }

  return {
    sync,
    get isSyncing() { return isSyncing },
    async setSchedule(nextRun) {
      getNextRun = nextRun
      await writeMeta({ nextScheduledRun: nextRun() })
    },
  }
}

export const scraper = createScraper()

export async function readRates({ category, search, limit }) {
  const filter = {}
  if (category) filter.category = category
  if (search) {
    const pattern = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
    filter.$or = ['cropName', 'variety', 'market'].map(field => ({ [field]: pattern }))
  }
  const [rates, totalCount, state] = await Promise.all([
    CropRate.find(filter, '-_id -rowKey').sort({ category: 1, cropName: 1, market: 1, rowKey: 1 }).limit(limit).lean(),
    CropRate.countDocuments(filter),
    ScraperMeta.findById('rates').lean(),
  ])
  return {
    rates,
    meta: {
      source: sourceName,
      lastUpdated: state?.lastSyncedAt ?? null,
      lastSyncStatus: state?.lastSyncStatus ?? 'never',
      totalCount,
      recordsUpdated: state?.recordsUpdated ?? 0,
      lastError: state?.lastError ?? null,
      nextScheduledRun: state?.nextScheduledRun ?? null,
      isSyncing: scraper.isSyncing,
    },
  }
}
