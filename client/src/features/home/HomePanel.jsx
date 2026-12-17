import PageHeading from '../../components/PageHeading.jsx'
import { useLanguage } from '../../i18n/LanguageContext.jsx'
import { useEffect, useState } from 'react'
import { ArrowRight, CloudSun, Landmark, Mic, TrendingUp, Sun, Tractor, Sprout, HandCoins } from 'lucide-react'
import { farmApi } from '../../lib/farmApi.js'
import { money, timestamp } from '../rates/rates.js'
import { commodityAverages } from '../rates/summary.js'
import Hero from './Hero.jsx'
import './home.css'

const categoryIcons = { 'Machinery & Subsidy': Tractor, 'Irrigation & Water': Sun, 'Crop & Research': Sprout }
const tools = [
  ['weather', CloudSun, 'Weather & Alerts', 'Live heat, wind and spray warnings.'],
  ['rates', TrendingUp, 'Daily Crop Rates', 'Compare prices across Punjab mandis.'],
  ['chat', Mic, 'KisanBot AI', 'Ask by text, voice or leaf photo.'],
  ['schemes', Landmark, 'Govt Schemes', 'Simple guide to Punjab farmer support.'],
]

function useSnapshot(path) {
  const [state, setState] = useState({ loading: true })
  useEffect(() => {
    const controller = new AbortController()
    let timer
    async function read() {
      try {
        const { data } = await farmApi(path, { signal: controller.signal })
        if (controller.signal.aborted) return
        setState({ data })
        if (data.meta.isSyncing) timer = setTimeout(read, 5000)
      } catch {
        if (!controller.signal.aborted) setState({ error: true })
      }
    }
    read()
    return () => { clearTimeout(timer); controller.abort() }
  }, [path])
  return state
}

function Feedback({ state, name }) {
  const { t } = useLanguage()
  const vars = { name: t(name) }
  return <p className="pulse-state" role="status">{state.loading || state.data?.meta.isSyncing
    ? t('Checking {name}…', vars) : state.error ? t('Could not load {name}. Please try again later.', vars)
      : t('No saved {name} yet.', vars)}</p>
}

export default function HomePanel({ onSelect }) {
  const { t, locale } = useLanguage()
  const rates = useSnapshot('/rates')
  const schemes = useSnapshot('/schemes?limit=2')
  const prices = commodityAverages(rates.data?.rates || []).slice(0, 3)
  const highlights = schemes.data?.schemes?.slice(0, 2) || []
  const saved = meta => ['failed', 'partial'].includes(meta?.lastSyncStatus)
  return <div className="home-panel">
    <PageHeading page="home" />
    <Hero onSelect={onSelect} />
    <section className="tools-grid" aria-label={t("Core tools")}>
      {tools.map(([id, Icon, title, detail]) => (
        <button className="surface tool" key={id} onClick={() => onSelect(id)}>
          <span className="icon-tile" data-tone={id === 'weather' ? 'gold' : 'sage'}><Icon size={24} /></span>
          <strong>{t(title)}</strong><span>{t(detail)}</span>
        </button>
      ))}
    </section>
    <section className="pulse-grid" aria-label={t("Today at a Glance")}>
      <article className="surface pulse">
        <div className="pulse-title">
          <h2>{t("Today's Mandi Highlights")}</h2><small>{t("Avg. per 40 kg")}</small>
        </div>
        {saved(rates.data?.meta) && <small>{t('Saved rates')} · {t(timestamp(rates.data.meta.lastUpdated, locale))}</small>}
        {prices.some(item => item.count) ? <ul className="highlights">
          {prices.map(({ name, average }) => <li key={name}>
            {t(name)}<strong dir="ltr">{average != null ? 'PKR ' + money(average) : t('Unavailable')}</strong>
          </li>)}
        </ul> : <Feedback state={rates} name="rates" />}
        <button className="pulse-link" onClick={() => onSelect('rates')}>{t('View all rates')} <ArrowRight size={17} /></button>
      </article>
      <article className="surface pulse">
        <div className="pulse-title"><h2>{t("Featured Farmer Support")}</h2><small>{t("Punjab")}</small></div>
        {saved(schemes.data?.meta) && <small>{t('Saved schemes')} · {t(timestamp(schemes.data.meta.lastUpdated, locale))}</small>}
        {highlights.length ? <ul className="support">
          {highlights.map(row => {
            const Icon = categoryIcons[row.category] || HandCoins
            return <li key={row.schemeKey}>
              <span className="icon-tile" data-tone={Icon === Sun ? 'gold' : 'sage'}><Icon size={20} /></span>
              <div><h3>{t(row.simpleTitle)}</h3><p>{t(row.scope)}</p></div>
            </li>
          })}
        </ul> : <Feedback state={schemes} name="schemes" />}
        <button className="pulse-link" onClick={() => onSelect('schemes')}>{t('Explore schemes')} <ArrowRight size={17} /></button>
      </article>
    </section>
  </div>
}
