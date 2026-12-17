import { RefreshCw } from 'lucide-react'
import { timestamp } from '../features/rates/rates.js'

export default function RefreshTools({ name, lastUpdated, busy, seconds, onRefresh }) {
  return <div className="freshness-tools">
    <span>Last Updated · {timestamp(lastUpdated)}</span>
    <button type="button" className="btn secondary" disabled={busy || seconds > 0} onClick={onRefresh}
      aria-label={'Refresh ' + name}>
      <RefreshCw size={18} className={busy ? 'rotating' : ''} />
      {busy ? 'Refreshing…' : seconds > 0 ? 'Retry in ' + seconds + 's' : 'Refresh'}
    </button>
  </div>
}
