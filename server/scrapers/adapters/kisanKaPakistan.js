import { createHash } from 'node:crypto'
import { load } from 'cheerio'
import { sourceName } from '../../config/scraperSources.js'

const clean = value => typeof value === 'string' ? value.normalize('NFKC').trim().replace(/\s+/gu, ' ') : ''

export function rateKey({ category, cropName, variety, market }) {
  const fields = [category, cropName, variety, market].map(value => clean(value).toLowerCase())
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex')
}

function price(value) {
  if (value == null || value === '') return null
  const raw = String(value).trim().replace(/^(?:PKR|Rs\.?|₨)\s*/i, '')
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(raw)) throw new Error('Invalid amount')
  const amount = Number(raw.replaceAll(',', ''))
  if (amount <= 0 || !Number.isSafeInteger(Math.round(amount * 100))) throw new Error('Invalid amount')
  return amount
}

function dateOnly(value) {
  if (!value) return null
  const day = String(value).split('T')[0]
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || new Date(day).toISOString().slice(0, 10) !== day) {
    throw new Error('Invalid date')
  }
  return day
}

// The public HTML contains price skeletons. Reassemble the streamed string
// chunks and parse only the government observation array. Never execute scripts.
function observations(html, source) {
  const $ = load(html)
  const chunks = []
  for (const tag of $('script:not([src])').toArray()) {
    const match = $(tag).text().trim().match(/^self\.__next_f\.push\(([\s\S]+)\);?$/)
    if (!match) continue
    const [kind, value] = JSON.parse(match[1])
    if (kind === 1 && typeof value === 'string') chunks.push(value)
  }
  const data = chunks.join('')
  const family = data.match(/"initialCropFamilyId"\s*:\s*"([^"]+)"/)?.[1]
  const start = /"initialGovPrices"\s*:\s*(?=\[)/.exec(data)
  if (family !== source.family || !start) throw new Error('Missing official data')
  const offset = start.index + start[0].length
  let depth = 0
  let quoted = false
  for (let i = offset; i < data.length; i++) {
    const c = data[i]
    if (quoted && c === '\\') { i++; continue }
    if (c === '"') quoted = !quoted
    if (quoted) continue
    if (c === '[') depth++
    if (c === ']' && --depth === 0) return JSON.parse(data.slice(offset, i + 1))
  }
  throw new Error('Incomplete official data')
}

function normalize(row, source, scrapedAt) {
  const cropName = clean(row.commodity?.name)
  if (!source.names.includes(cropName) || row.province !== 'Punjab') return null
  if (row.qualityStatus && row.qualityStatus !== 'VALID') return null
  const market = clean(row.market)
  const unit = clean(row.unit).toLowerCase().replace(/\s/g, '')
  if (!market || !['40kg', '100kg'].includes(unit)) throw new Error('Missing market or invalid unit')
  const amount = price(row.priceAverage ?? row.priceValue)
  if (amount === null) throw new Error('Missing rate')
  const perMaund = value => value === null || unit === '40kg' ? value : Math.round(value * 0.4)
  const min = price(row.priceMin)
  const max = price(row.priceMax)
  if ((min !== null && min > amount) || (max !== null && max < amount)) throw new Error('Inconsistent range')
  const change = String(row.changePercent ?? '').trim().replace(/%$/, '')
  const result = {
    category: source.category,
    cropName,
    variety: clean(row.commodity.urduName) || null,
    market,
    province: 'Punjab',
    unitPrimary: '40 KG (1 Maund)',
    pricePer40Kg: perMaund(amount),
    pricePer100Kg: unit === '100kg' ? amount : null,
    minPrice40Kg: perMaund(min),
    maxPrice40Kg: perMaund(max),
    changePercent: /^[+-]?\d+(\.\d+)?$/.test(change) ? Number(change) : null,
    officialDate: dateOnly(row.priceDate),
    sourceName,
    sourceUrl: source.url,
    scrapedAt,
  }
  return { ...result, rowKey: rateKey(result) }
}

export function parseRates(html, source, scrapedAt = new Date()) {
  const rows = new Map()
  for (const item of observations(html, source)) {
    const row = normalize(item, source, scrapedAt)
    if (!row) continue
    const prior = rows.get(row.rowKey)
    if (!prior || (row.officialDate ?? '') > (prior.officialDate ?? '')) rows.set(row.rowKey, row)
  }
  if (!rows.size) throw new Error('No eligible rates')
  return [...rows.values()]
}
