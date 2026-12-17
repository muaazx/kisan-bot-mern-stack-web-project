import PageHeading from '../../components/PageHeading.jsx'
import { useLanguage } from '../../i18n/LanguageContext.jsx'
import { translatedNotice } from '../../i18n/translations.js'
import { useEffect, useRef, useState } from 'react'
import { Search, Wheat } from 'lucide-react'
import RefreshTools from '../../components/RefreshTools.jsx'
import { commodityAverages } from './summary.js'
import { filters, filterRates, money, relativeTime, requestRates } from './rates.js'
import './rates.css'

const pageSize = 20

export function RatesTable({ rows }) {
  const { t, locale } = useLanguage()
  return (
    <table className="rates-table" role="table" aria-label={t("Punjab Mandi Rates")}>
      <thead role="rowgroup"><tr role="row">
        <th scope="col" role="columnheader">{t("Crop / Variety")}</th><th scope="col" role="columnheader">{t("Category")}</th><th scope="col" role="columnheader">{t("Market (Mandi)")}</th>
        <th scope="col" role="columnheader">{t("40 KG (1 Maund)")}<br />PKR</th><th scope="col" role="columnheader">{t("Min–Max Range")}<br />40 KG</th>
        <th scope="col" role="columnheader">{t("100 KG Rate")}</th><th scope="col" role="columnheader">{t("Source Date")}</th>
      </tr></thead>
      <tbody role="rowgroup">
        {rows.map(row => (
          <tr role="row" key={JSON.stringify([row.category, row.cropName, row.variety, row.market])}>
            <th role="rowheader" scope="row">
              <a href={row.sourceUrl} target="_blank" rel="noopener noreferrer">{t(row.cropName)}</a>
              {row.variety && <span dir="auto">{t(row.variety)}</span>}
            </th>
            <td role="cell" data-label={t("Category")}>{t(row.category)}</td>
            <td role="cell" data-label={t("Market (Mandi)")}>{t(row.market)}</td>
            <td role="cell" data-label={t("40 KG (1 Maund)")} className="primary-price"><bdi dir="ltr">PKR {money(row.pricePer40Kg)}</bdi></td>
            <td role="cell" data-label={t("Min–Max · 40 KG")}><bdi dir="ltr">{row.minPrice40Kg != null && row.maxPrice40Kg != null
              ? money(row.minPrice40Kg) + ' – ' + money(row.maxPrice40Kg) : '—'}</bdi></td>
            <td role="cell" data-label={t("100 KG Rate")}>{money(row.pricePer100Kg)}</td>
            <td role="cell" data-label={t("Source Date")}>{row.officialDate
              ? <time dateTime={row.officialDate}>{new Date(row.officialDate).toLocaleDateString(locale,
                { dateStyle: 'medium', timeZone: 'UTC' })}</time> : '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export default function RatesPanel() {
  const { t, locale } = useLanguage()
  const [snapshot, setSnapshot] = useState(null)
  const [category, setCategory] = useState('All')
  const [term, setTerm] = useState('')
  const [page, setPage] = useState(0)
  const [busy, setBusy] = useState('loading')
  const [message, setMessage] = useState('')
  const [until, setUntil] = useState(0)
  const [now, setNow] = useState(Date.now)
  const active = useRef(null)
  const poll = useRef(null)
  const cooldown = Math.max(0, Math.ceil((until - now) / 1000))
  const meta = snapshot?.meta
  const filtered = filterRates(snapshot?.rates ?? [], category, term, t)
  const pages = Math.ceil(filtered.length / pageSize)
  const current = Math.max(0, Math.min(page, pages - 1))
  const start = current * pageSize

  async function load(refresh = false) {
    clearTimeout(poll.current)
    const request = new AbortController()
    active.current = request
    setBusy(refresh ? 'refresh' : 'loading')
    try {
      const result = await requestRates(refresh, request.signal)
      if (request.signal.aborted) return
      if (result.snapshot) setSnapshot(result.snapshot)
      if (result.cooldown > 0) {
        setNow(Date.now())
        setUntil(Date.now() + result.cooldown * 1000)
      }
      setMessage(result.message)
      if (result.busy) {
        setBusy('sync')
        poll.current = setTimeout(() => load(), 5000)
      } else setBusy('')
    } catch {
      if (request.signal.aborted) return
      setMessage('Could not reach the rates service. Check your connection and try again.')
      setBusy('')
    }
  }

  useEffect(() => {
    load()
    return () => {
      active.current?.abort()
      clearTimeout(poll.current)
    }
  }, [])

  const counting = cooldown > 0
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), counting ? 1000 : 30000)
    return () => clearInterval(timer)
  }, [counting])

  return (
    <div className="rates-panel">
      <PageHeading page="rates">
        <RefreshTools name="Rates" lastUpdated={meta?.lastUpdated} busy={!!busy} seconds={cooldown} onRefresh={() => load(true)} />
      </PageHeading>
      {message && <p className="rates-notice" role="status">{translatedNotice(t, message, snapshot ? 'Some rates could not be updated. Showing saved rates.' : 'Rates are temporarily unavailable.')}</p>}
      <section className="price-summary" aria-label={t("Average Punjab prices")}>
        {commodityAverages(snapshot?.rates ?? []).filter(row => row.name !== 'Cotton').map(({ name, average }) =>
          <article key={name} className="surface">
            <h2>{t(name)} <span>{t("average")}</span></h2>
            <strong dir="ltr">{average == null ? '—' : 'PKR ' + money(average)}</strong>
            <small dir="ltr"> / 40 kg</small>
          </article>)}
      </section>
      <div className="filters">
        <label className="search"><Search size={19} />
          <input type="search" maxLength={120} placeholder={t("Search crop, variety or mandi")} aria-label={t("Search crop, variety or mandi")}
            value={term} onChange={e => { setTerm(e.target.value); setPage(0) }} />
        </label>
        <div className="chips" role="group" aria-label={t("Filter by category")}>
          {filters.map(label => <button key={label} aria-pressed={category === label}
            onClick={() => { setCategory(label); setPage(0) }}>{t(label)}</button>)}
        </div>
      </div>
      {filtered.length ? <>
        <div className="market surface"><RatesTable rows={filtered.slice(start, start + pageSize)} /></div>
        <div className="rates-caption">
          <span>{t('{range} of {count} rates · PKR', { range: (start + 1) + '–' + Math.min(filtered.length, start + pageSize), count: filtered.length })}</span>
          <span>{t(meta.source)}{meta.lastUpdated && ' · ' + relativeTime(meta.lastUpdated, now, locale)}</span>
        </div>
        {pages > 1 && <div className="rates-pagination">
          <button disabled={!current} onClick={() => setPage(current - 1)}>{t("Previous")}</button>
          <span>{t('Page {page} of {pages}', { page: current + 1, pages })}</span>
          <button disabled={current + 1 === pages} onClick={() => setPage(current + 1)}>{t("Next")}</button>
        </div>}
      </> : <div className="empty" role="status">
        <Wheat size={42} />
        <h2>{t(busy ? 'Loading rates…' : snapshot?.rates.length ? 'No matching rates' : 'No saved rates yet')}</h2>
        <p>{t(busy ? 'Checking Punjab market prices.' : snapshot?.rates.length
          ? 'Try another crop or market, or select All.' : 'Refresh to check the latest available prices.')}</p>
      </div>}
    </div>
  )
}
