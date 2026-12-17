import { load } from 'cheerio'
import { authority } from '../../config/schemeSources.js'
import { simplify } from './schemeDisplay.js'

const clean = value => value.normalize('NFKC').replace(/\s+/gu, ' ').trim()
const slug = value => clean(value).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')

function amount(text) {
  const value = clean(text).replace(/^Rs\.?\s*/i, '')
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(value)) throw Error('Invalid scheme amount')
  return Number(value.replaceAll(',', ''))
}

function targetList($, cell) {
  const copy = $(cell).clone()
  copy.find('br').replaceWith('\n')
  copy.find('li,p').each((_, el) => { $(el).prepend('\n').append('\n') })
  const parts = copy.text().split(/\n|[•▪]/u).map(clean)
    .map(s => s.replace(/^[-–✓]\s*/, '')).filter(Boolean)
  return [...new Set(parts)]
}

export function parseSchemes(html, source, scrapedAt = new Date()) {
  const $ = load(html)
  const table = $(source.selector || 'table').filter((i, el) => {
    const headers = $(el).find('tr').first().children('th,td').map((_, c) => clean($(c).text())).get()
    return headers.length === 5 && /^sr\.? no\.?$/i.test(headers[0]) && /^name of the scheme$/i.test(headers[1])
      && /^cost/i.test(headers[2]) && /^allocation for/i.test(headers[3]) && /^overall targets/i.test(headers[4])
  })
  if (table.length !== 1) throw Error('Expected one ongoing schemes table')
  const year = clean(table.find('tr').first().children().eq(3).text()).match(/\d{4}\s*[-–]\s*\d{2}/)
  if (!year) throw Error('Missing allocation year')
  const allocationYear = year[0].replace(/\s/g, '').replace('–', '-')
  const records = new Map()
  for (const tr of table.find('tr').slice(1).toArray()) {
    const cells = $(tr).children('td,th')
    if (!clean($(tr).text())) continue
    const srNo = Number(clean(cells.eq(0).text()).replace(/\.$/, ''))
    if (cells.length !== 5 || !Number.isInteger(srNo) || srNo < 1) throw Error('Invalid scheme row')
    const name = clean(cells.eq(1).text())
    const period = name.match(/\(\s*(\d{4})\s*[-–]\s*(\d{2})\s*to\s*(\d{4})\s*[-–]\s*(\d{2})\s*\)\s*$/i)
    const title = period ? name.slice(0, period.index).trim() : name
    const gestationPeriod = period ? period[1] + '-' + period[2] + ' to ' + period[3] + '-' + period[4] : null
    const targets = targetList($, cells[4])
    const schemeKey = slug(title)
    if (!schemeKey || !targets.length || records.has(schemeKey)) throw Error('Missing or repeated scheme')
    const summary = targets[0].split(/(?<=[.!?])\s+/)[0]
    records.set(schemeKey, {
      schemeKey, srNo, title, gestationPeriod, authority,
      totalCostMillion: amount(cells.eq(2).text()), allocationMillion: amount(cells.eq(3).text()),
      allocationYear, targets, summary: summary.length > 180 ? summary.slice(0, 177) + '…' : summary,
      sourceUrl: source.url, scrapedAt, ...simplify(title, targets, gestationPeriod),
    })
  }
  if (!records.size) throw Error('Empty scheme list')
  return [...records.values()]
}
