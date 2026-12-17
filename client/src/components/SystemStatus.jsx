import { useLanguage } from '../i18n/LanguageContext.jsx'
import { useEffect, useRef, useState } from 'react'
import { readHealth } from '../lib/health.js'
import { ChevronDown } from 'lucide-react'

const labels = {
  checking: 'Checking status',
  online: 'Online',
  degraded: 'Limited service',
  offline: 'Server offline',
  limited: 'Check paused',
}

export default function SystemStatus() {
  const { t } = useLanguage()
  const [health, setHealth] = useState({ state: 'checking' })
  const [attempt, setAttempt] = useState(0)
  const details = useRef(null)

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)])
    let timer
    readHealth(undefined, signal)
      .catch(() => ({ state: 'offline' }))
      .then(result => {
        if (controller.signal.aborted) return
        setHealth(result)
        timer = setTimeout(() => setAttempt(value => value + 1), 30_000)
      })
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [attempt])

  useEffect(() => {
    function dismiss(event) {
      if (!details.current.contains(event.target)) details.current.open = false
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [])

  return (
    <details className="status" ref={details} onKeyDown={event => {
      if (event.key === 'Escape') {
        details.current.open = false
        details.current.querySelector('summary').focus()
      }
    }}>
      <summary data-state={health.state}>
        <span aria-live="polite">{t(labels[health.state])}</span>
        <ChevronDown size={14} />
      </summary>
      <div className="status-panel">
        <strong>{t("System status")}</strong>
        {health.uptime != null ? (
          <dl>
            <dt>{t("API server")}</dt><dd>{t("Online")}</dd>
            <dt>MongoDB</dt><dd>{t(health.database)}</dd>
            <dt>{t("Uptime")}</dt><dd>{t('{min}m {sec}s', { min: Math.floor(health.uptime / 60), sec: health.uptime % 60 })}</dd>
          </dl>
        ) : (
          <p>{t(health.state === 'limited' ? 'Too many status checks.' : labels[health.state])}</p>
        )}
        <small>{t("Updates every 30 seconds")}</small>
      </div>
    </details>
  )
}
