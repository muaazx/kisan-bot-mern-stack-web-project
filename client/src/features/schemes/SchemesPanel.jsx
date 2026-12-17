import { useEffect, useRef, useState } from 'react'
import { farmApi } from '../../lib/farmApi.js'
import RefreshTools from '../../components/RefreshTools.jsx'
import ListenButton from '../../components/ListenButton.jsx'
import { CircleCheck, ExternalLink, Search } from 'lucide-react'
import './schemes.css'

const categories = ['All', 'Machinery & Subsidy', 'Irrigation & Water', 'Crop & Research', 'Farmer Services']
export const askPrompt = title => 'Explain ' + title + ' in simple Roman Urdu: who can apply and how?'

export function SchemeCard({ scheme, onAsk }) {
  const { simpleTitle, category, scope, timeline, farmerBenefits, sourceUrl } = scheme
  return (
    <article className="surface scheme-card">
      <div>
        <div className="scheme-label"><span>{category}</span>{timeline}</div>
        <h2>{simpleTitle}</h2>
      </div>
      <p>{scope}</p>
      <ul aria-label="Benefits for Farmers">
        {farmerBenefits.map(benefit => <li key={benefit}><CircleCheck size={20} />{benefit}</li>)}
      </ul>
      <div className="scheme-actions">
        <ListenButton text={simpleTitle + '. ' + scope + ' Benefits for farmers. ' + farmerBenefits.join('. ')} />
        <button className="btn primary" onClick={() => onAsk(askPrompt(simpleTitle))}>Ask KisanBot</button>
        <a className="round" href={sourceUrl} target="_blank" rel="noopener noreferrer"
          aria-label="Official Link" title="Official Link"><ExternalLink size={20} /></a>
      </div>
    </article>
  )
}

export default function SchemesPanel({ onAsk }) {
  const [snapshot, setSnapshot] = useState(null)
  const [category, setCategory] = useState('All')
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(true)
  const [notice, setNotice] = useState('')
  const [seconds, setSeconds] = useState(0)
  const controller = useRef(null)
  const polling = useRef(null)
  const until = useRef(0)

  async function load(refresh = false) {
    const request = new AbortController()
    controller.current = request
    setBusy(true)
    let sync = false
    let cooldown
    try {
      const result = await farmApi('/schemes' + (refresh ? '/refresh' : ''), {
        method: refresh ? 'POST' : 'GET', signal: request.signal,
      })
      if (request.signal.aborted) return
      setSnapshot(result.data)
      cooldown = result.cooldown
      sync = result.data.meta.isSyncing
      setNotice(result.data.meta.lastError || '')
    } catch (error) {
      if (request.signal.aborted) return
      cooldown = error.cooldown
      sync = error.status === 409
      setNotice(error.status ? error.message : 'Could not reach the schemes service. Check your connection.')
    }
    if (cooldown) {
      until.current = Date.now() + cooldown * 1000
      setSeconds(cooldown)
    }
    if (sync) polling.current = setTimeout(() => load(), 4000)
    else setBusy(false)
  }
  useEffect(() => {
    load()
    return () => {
      controller.current?.abort()
      clearTimeout(polling.current)
    }
  }, [])
  const waiting = seconds > 0
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => setSeconds(Math.max(0, Math.ceil((until.current - Date.now()) / 1000))), 1000)
    return () => clearInterval(timer)
  }, [waiting])

  const term = search.trim().toLowerCase()
  const visible = (snapshot?.schemes ?? []).filter(row => (category === 'All' || row.category === category)
    && [row.simpleTitle, row.scope, ...row.farmerBenefits, row.title, ...row.targets].some(s => s.toLowerCase().includes(term)))
  return <>
    <div className="page-heading scheme-heading">
      <div>
        <h1>Punjab Farmer Schemes</h1>
        <p>A simple guide to government support for farmers</p>
      </div>
      <RefreshTools name="Schemes" lastUpdated={snapshot?.meta.lastUpdated} busy={busy} seconds={seconds} onRefresh={() => load(true)} />
    </div>
    {notice && <p className="notice" role="status">{notice}</p>}
    <div className="filters scheme-filters">
      <label className="search"><Search size={20} /><input type="search" value={search} onChange={e => setSearch(e.target.value)}
        maxLength={120} aria-label="Search schemes" placeholder="Search schemes" /></label>
      <div className="chips" role="group" aria-label="Filter schemes">
        {categories.map(name => <button key={name} aria-pressed={name === category}
          onClick={() => setCategory(name)}>{name}</button>)}
      </div>
    </div>
    {visible.length ? <div className="scheme-grid">{visible.map(row =>
      <SchemeCard key={row.schemeKey} scheme={row} onAsk={onAsk} />)}</div>
      : <div className="empty" role="status"><h2>{busy ? 'Loading schemes…' :
        snapshot?.schemes.length ? 'No matching schemes' : 'No saved schemes yet'}</h2></div>}
  </>
}
