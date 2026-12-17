import https from 'node:https'
import tls from 'node:tls'
import axios from 'axios'
import { schemeSources } from '../config/schemeSources.js'
import GovScheme from '../models/GovScheme.js'
import SchemeMeta from '../models/SchemeMeta.js'
import { parseSchemes } from '../scrapers/adapters/punjabSchemes.js'

const httpsAgent = new https.Agent({
  ca: [...tls.rootCertificates, ...(tls.getCACertificates?.('system') ?? [])],
})

async function fetchPage(source) {
  const { data } = await axios.get(source.url, {
    httpsAgent, timeout: 15000, maxContentLength: 2_000_000, maxRedirects: 2,
    responseType: 'text',
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 AgriSol/1.0' },
  })
  return data
}

export function createSchemeScraper({
  sources = schemeSources, fetchHtml = fetchPage, model = GovScheme, metadata = SchemeMeta,
} = {}) {
  let isSyncing = false
  let nextRun = () => null
  const active = sources.filter(source => source.enabled)
  const save = fields => metadata.updateOne({ _id: 'ongoing' }, { $set: fields }, { upsert: true })

  async function sync() {
    if (isSyncing) return null
    isSyncing = true
    try {
      await model.init()
      const previous = await metadata.findById('ongoing').lean()
      const published = new Map(previous?.published?.map(page => [page.sourceUrl, page.keys]))
      let recordsUpdated = 0
      let failed = 0
      for (const source of active) {
        let rows
        try {
          rows = parseSchemes(await fetchHtml(source), source)
          for (const row of rows) await new GovScheme(row).validate()
        } catch {
          failed++
          console.warn('Punjab scheme page unavailable or changed. Keeping saved schemes.')
          continue
        }
        await model.bulkWrite(rows.map(row => ({
          updateOne: { filter: { schemeKey: row.schemeKey }, update: { $set: row }, upsert: true },
        })))
        published.set(source.url, rows.map(row => row.schemeKey))
        recordsUpdated += rows.length
      }
      const result = {
        recordsUpdated,
        lastSyncStatus: !recordsUpdated ? 'failed' : failed ? 'partial' : 'success',
        lastSyncedAt: recordsUpdated ? new Date() : previous?.lastSyncedAt ?? null,
        lastError: failed ? 'Some schemes could not be refreshed. Showing saved information.' : null,
        nextScheduledRun: nextRun(),
        published: Array.from(published, ([sourceUrl, keys]) => ({ sourceUrl, keys })),
      }
      await save(result)
      return result
    } finally {
      isSyncing = false
    }
  }

  async function read({ search, category, limit = 200 } = {}) {
    const info = await metadata.findById('ongoing').lean()
    const filter = {}
    if (info?.published?.length) filter.schemeKey = { $in: info.published.flatMap(page => page.keys) }
    if (category) filter.category = category
    if (search) {
      const match = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
      filter.$or = ['title', 'targets', 'simpleTitle', 'scope', 'farmerBenefits'].map(field => ({ [field]: match }))
    }
    const [schemes, totalCount] = await Promise.all([
      model.find(filter, '-_id').sort({ srNo: 1, schemeKey: 1 }).limit(limit).lean(),
      model.countDocuments(filter),
    ])
    return { schemes, meta: {
      lastUpdated: info?.lastSyncedAt ?? null, lastSyncStatus: info?.lastSyncStatus ?? 'never',
      totalCount, sourceUrl: active[0]?.url, lastError: info?.lastError ?? null,
      recordsUpdated: info?.recordsUpdated ?? 0, nextScheduledRun: info?.nextScheduledRun ?? null, isSyncing,
    } }
  }

  return { sync, read, setSchedule(callback) {
    nextRun = callback
    return save({ nextScheduledRun: callback() })
  } }
}

export const schemeScraper = createSchemeScraper()
