import { useEffect, useRef, useState } from 'react'
import { Search, Wheat } from 'lucide-react'
import RefreshTools from '../../components/RefreshTools.jsx'
import { commodityAverages } from './summary.js'
import { filters, filterRates, money, relativeTime, requestRates } from './rates.js'
import './rates.css'

const pageSize = 20

export function RatesTable({ rows }) {
  return (
    <table className="rates-table">
      <thead><tr>
        <th>Crop / Variety</th><th>Category</th><th>Market (Mandi)</th>
        <th>40 KG (1 Maund)<br />PKR</th><th>Min–Max Range<br />40 KG</th>
        <th>100 KG Rate</th><th>Source Date</th>
      </tr></thead>
      <tbody>
        {rows.map(row => (
          <tr key={JSON.stringify([row.category, row.cropName, row.variety, row.market])}>
            <th scope="row">
              <a href={row.sourceUrl} target="_blank" rel="noopener noreferrer">{row.cropName}</a>
              {row.variety && <span dir="auto">{row.variety}</span>}
            </th>
            <td data-label="Category">{row.category}</td>
            <td data-label="Market (Mandi)">{row.market}</td>
            <td data-label="40 KG (1 Maund)" className="primary-price">PKR {money(row.pricePer40Kg)}</td>
            <td data-label="Min–Max · 40 KG">{row.minPrice40Kg != null && row.maxPrice40Kg != null
              ? money(row.minPrice40Kg) + ' – ' + money(row.maxPrice40Kg) : '—'}</td>
            <td data-label="100 KG Rate">{money(row.pricePer100Kg)}</td>
            <td data-label="Source Date">{row.officialDate
              ? <time dateTime={row.officialDate}>{new Date(row.officialDate).toLocaleDateString('en-GB',
                { dateStyle: 'medium', timeZone: 'UTC' })}</time> : '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export default function RatesPanel() {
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
  const filtered = filterRates(snapshot?.rates ?? [], category, term)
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
      <div className="page-heading">
        <h1>Punjab Mandi Rates</h1>
        <RefreshTools name="Rates" lastUpdated={meta?.lastUpdated} busy={!!busy} seconds={cooldown} onRefresh={() => load(true)} />
      </div>
      {message && <p className="rates-notice" role="status">{message}</p>}
      <section className="price-summary" aria-label="Average Punjab prices">
        {commodityAverages(snapshot?.rates ?? []).filter(row => row.name !== 'Cotton').map(({ name, average }) =>
          <article key={name} className="surface">
            <h2>{name} <span>average</span></h2>
            <strong>{average == null ? '—' : 'PKR ' + money(average)}</strong>
            <small> / 40 kg</small>
          </article>)}
      </section>
      <div className="filters">
        <label className="search"><Search size={19} />
          <input type="search" maxLength={120} placeholder="Search crop, variety or mandi" aria-label="Search crop, variety or mandi"
            value={term} onChange={e => { setTerm(e.target.value); setPage(0) }} />
        </label>
        <div className="chips" role="group" aria-label="Filter by category">
          {filters.map(label => <button key={label} aria-pressed={category === label}
            onClick={() => { setCategory(label); setPage(0) }}>{label}</button>)}
        </div>
      </div>
      {filtered.length ? <>
        <div className="market surface"><RatesTable rows={filtered.slice(start, start + pageSize)} /></div>
        <div className="rates-caption">
          <span>{start + 1}–{Math.min(filtered.length, start + pageSize)} of {filtered.length} rates · PKR</span>
          <span>{meta.source}{meta.lastUpdated && ' · ' + relativeTime(meta.lastUpdated, now)}</span>
        </div>
        {pages > 1 && <div className="rates-pagination">
          <button disabled={!current} onClick={() => setPage(current - 1)}>Previous</button>
          <span>Page {current + 1} of {pages}</span>
          <button disabled={current + 1 === pages} onClick={() => setPage(current + 1)}>Next</button>
        </div>}
      </> : <div className="empty" role="status">
        <Wheat size={42} />
        <h2>{busy ? 'Loading rates…' : snapshot?.rates.length ? 'No matching rates' : 'No saved rates yet'}</h2>
        <p>{busy ? 'Checking Punjab market prices.' : snapshot?.rates.length
          ? 'Try another crop or market, or select All.' : 'Refresh to check the latest available prices.'}</p>
      </div>}
    </div>
  )
}
