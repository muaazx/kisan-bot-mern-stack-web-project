import { useEffect, useId, useState } from 'react'
import { LoaderCircle, Play, Square, Volume2 } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext.jsx'
import { stopSpeech, toggleSpeech } from '../utils/speech.js'

export default function ListenButton({ text, active = true }) {
  const { t, lang } = useLanguage()
  const id = useId()
  const [state, setState] = useState('idle')
  useEffect(() => {
    setState('idle')
    return () => stopSpeech(id)
  }, [id, active, text, lang])
  if (!active || typeof window === 'undefined' || import.meta.env.VITE_ENABLE_SPEECH_SYNTHESIS === 'false') return null

  const loading = state === 'loading'
  const playing = state === 'playing'
  const ready = state === 'ready'
  const Icon = loading ? LoaderCircle : playing ? Square : ready ? Play : Volume2
  const label = ready ? 'Play audio' : loading ? 'Cancel audio' : playing ? 'Stop' : 'Listen'
  const notice = state === 'urdu-error' ? 'Urdu audio is unavailable right now. Please try again shortly.'
    : state === 'error' ? 'Voice unavailable on this device.'
      : ready ? 'Tap Play audio to start listening.' : null
  return <>
    <button className="listen" type="button" onClick={() => toggleSpeech(id, text, lang, setState)}
      aria-pressed={playing} aria-busy={loading} aria-label={t(label)}>
      <Icon size={18} className={loading ? 'rotating' : undefined} />
      {t(loading ? 'Preparing audio…' : label)}
    </button>
    {notice && <small className="speech-notice" role="status">{t(notice)}</small>}
  </>
}
