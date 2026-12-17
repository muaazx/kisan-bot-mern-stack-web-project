import { useLanguage } from '../i18n/LanguageContext.jsx'
import { RefreshCw } from 'lucide-react'
import { timestamp } from '../features/rates/rates.js'

export default function RefreshTools({ name, lastUpdated, busy, seconds, onRefresh }) {
  const { t, locale } = useLanguage()
  return <div className="freshness-tools">
    <span>{t('Last Updated')} · {t(timestamp(lastUpdated, locale))}</span>
    <button type="button" className="btn secondary" disabled={busy || seconds > 0} onClick={onRefresh}
      aria-label={t('Refresh ' + name)}>
      <RefreshCw size={18} className={busy ? 'rotating' : ''} />
      {busy ? t('Refreshing…') : seconds > 0 ? t('Retry in {seconds}s', { seconds }) : t('Refresh')}
    </button>
  </div>
}
