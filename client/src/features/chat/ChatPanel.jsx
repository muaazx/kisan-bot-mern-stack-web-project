import PageHeading from '../../components/PageHeading.jsx'
import { useLanguage } from '../../i18n/LanguageContext.jsx'
import { translatedNotice } from '../../i18n/translations.js'
import { useEffect, useRef, useState } from 'react'
import { ArrowUp, AudioLines, Camera, Mic, Play, Pause, Sparkles, Square, X } from 'lucide-react'
import ListenButton from '../../components/ListenButton.jsx'
import { farmApi } from '../../lib/farmApi.js'
import { clock, compressPhoto, MAX_AUDIO_SECONDS, startRecorder } from './media.js'
import './chat.css'

const starters = ['Wheat yellow rust treatment', 'Best time to spray in high wind?', 'Fertilizer schedule for rice']
const storageKey = 'agrisol.chat.session'
function getSessionId() {
  const id = localStorage.getItem(storageKey)
  if (id && /^[a-z0-9_-]{16,100}$/i.test(id)) return id
  const created = crypto.randomUUID()
  localStorage.setItem(storageKey, created)
  return created
}

function weatherLine(data, t) {
  if (!data) return ''
  const { temp, windSpeed } = data.weather
  return [t(data.locationName), temp != null && temp + '°C', windSpeed != null && t('Wind') + ' ' + windSpeed + ' km/h']
    .filter(Boolean).join(', ').slice(0, 240)
}

function sendOptions(sessionId, text, weatherContext, media, lang, schemeTitle) {
  const fields = { sessionId, lang }
  if (!media && schemeTitle) fields.schemeTitle = schemeTitle
  if (weatherContext) fields.weatherContext = weatherContext
  if (!media) return {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...fields, message: text }),
  }
  const body = new FormData()
  for (const [key, value] of Object.entries(fields)) body.append(key, value)
  if (media.type === 'voice') {
    body.append('audio', media.blob, 'note.' + media.blob.type.split('/')[1])
    body.append('durationSec', String(media.durationSec))
  } else {
    body.append('image', media.blob, 'crop.jpg')
    body.append('caption', text)
  }
  return { method: 'POST', body }
}

function Attachment({ media }) {
  const { t } = useLanguage()
  const [url, setUrl] = useState('')
  useEffect(() => {
    const src = URL.createObjectURL(media.blob)
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [media])
  if (!url) return null
  return media.type === 'voice' ? <audio controls src={url} aria-label={t("Voice note preview")} />
    : <img src={url} alt={t("Crop photo")} />
}

function VoiceBubble({ media, seconds }) {
  const { t } = useLanguage()
  const audio = useRef(null)
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!media) return
    const src = URL.createObjectURL(media.blob)
    const player = audio.current
    player.src = src
    return () => {
      player.pause()
      URL.revokeObjectURL(src)
    }
  }, [media])
  async function toggle() {
    if (playing) return audio.current.pause()
    try { await audio.current.play() } catch { setFailed(true) }
  }
  return <div className="voice-bubble">
    {media && <>
      <audio ref={audio} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
      <button type="button" className="round" aria-label={t(playing ? 'Pause voice note' : 'Play voice note')} onClick={toggle}>
        {playing ? <Pause size={18} /> : <Play size={18} />}
      </button>
    </>}
    <AudioLines size={24} />
    {failed ? t('Playback unavailable') : !media && t('Voice note')}
    <span dir="ltr">{clock(Math.ceil(seconds))} / 0:15</span>
  </div>
}

export default function ChatPanel({ active = true, prefill, weather }) {
  const { t, lang } = useLanguage()
  const [sessionId, setSessionId] = useState('')
  const [messages, setMessages] = useState([])
  const [text, setText] = useState('')
  const [media, setMedia] = useState(null)
  const [includeWeather, setIncludeWeather] = useState(false)
  const [busy, setBusy] = useState('Loading chat…')
  const [error, setError] = useState('')
  const [recording, setRecording] = useState(null)
  const recorder = useRef(null)
  const version = useRef(0)
  const draft = useRef(null)
  const log = useRef(null)
  const photo = useRef(null)
  const context = weatherLine(weather, t)
  const schemePrompt = prefill?.schemeTitle
    ? t('Who can apply for {title} and how?', { title: t(prefill.schemeTitle) }) : prefill?.text
  const previousPrompt = useRef(null)

  useEffect(() => {
    const request = new AbortController()
    async function load() {
      try {
        const id = getSessionId()
        setSessionId(id)
        const { data } = await farmApi('/chat/' + id, { signal: request.signal })
        if (!request.signal.aborted) setMessages(data.messages)
      } catch {
        if (!request.signal.aborted) setError('Could not load chat. Check your connection and allow site storage, then reload.')
      } finally {
        if (!request.signal.aborted) setBusy('')
      }
    }
    load()
    return () => request.abort()
  }, [])

  useEffect(() => {
    if (prefill && previousPrompt.current?.prefill !== prefill) {
      setMedia(null)
      setText(schemePrompt)
      draft.current?.focus()
    } else if (prefill) {
      // Translate untouched scheme drafts only. Never overwrite the farmer's edits.
      const previous = previousPrompt.current.text
      setText(value => value === previous ? schemePrompt : value)
    }
    previousPrompt.current = { prefill, text: schemePrompt }
  }, [prefill, schemePrompt])

  useEffect(() => {
    if (active && log.current) log.current.scrollTop = log.current.scrollHeight
  }, [active, messages, busy])

  function cancelRecording() {
    version.current++
    recorder.current?.(true)
    recorder.current = null
    setRecording(null)
  }
  useEffect(() => {
    if (!active) {
      cancelRecording()
      log.current?.querySelectorAll('audio').forEach(audio => audio.pause())
    }
    const hide = () => { if (document.hidden && recorder.current) cancelRecording() }
    document.addEventListener('visibilitychange', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      version.current++
      recorder.current?.(true)
    }
  }, [active])

  async function record() {
    const attempt = ++version.current
    setBusy('Opening microphone…')
    setError('')
    let stream
    function failed() {
      cancelRecording()
      setError('Could not record. Check microphone access or send a text question.')
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (attempt !== version.current || document.hidden) {
        stream.getTracks().forEach(track => track.stop())
        return
      }
      setRecording(0)
      recorder.current = startRecorder(stream, setRecording, note => {
        recorder.current = null
        setRecording(null)
        setMedia(note)
      }, failed)
    } catch {
      stream?.getTracks().forEach(track => track.stop())
      failed()
    } finally { setBusy('') }
  }

  async function choosePhoto(event) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    const attempt = ++version.current
    setBusy('Preparing photo…')
    setError('')
    try {
      const blob = await compressPhoto(file)
      if (version.current === attempt) setMedia({ type: 'image', blob })
    } catch { setError('Please choose a smaller, readable crop photo.') }
    finally { setBusy('') }
  }

  async function submit(clear = false) {
    if (busy || recording !== null || !sessionId || (!clear && !media && !text.trim())) return
    setError('')
    setBusy(clear ? 'Clearing chat…' : 'KisanBot is typing…')
    const currentDraft = version.current
    try {
      if (clear) {
        await farmApi('/chat/' + sessionId, { method: 'DELETE' })
        setMessages([])
      } else {
        const schemeTitle = text.trim() === schemePrompt ? prefill?.schemeTitle : undefined
        const options = sendOptions(sessionId, text.trim(), includeWeather && context, media, lang, schemeTitle)
        const { data } = await farmApi('/chat/' + (media?.type || 'text'), options)
        setMessages(previous => [...previous, { ...data.user, media }, data.assistant])
      }
      if (currentDraft === version.current) {
        setText('')
        setMedia(null)
      }
    } catch (err) {
      setError({ message: err.status ? err.message : 'Could not reach KisanBot. Check your connection.', cooldown: err.cooldown })
    } finally { setBusy('') }
  }

  const panel = useRef(null)
  useEffect(() => {
    const viewport = window.visualViewport
    if (!active || !viewport) return
    const resize = () => {
      panel.current.style.setProperty('--visible-height', viewport.height + 'px')
      panel.current.dataset.compact = String(viewport.height <= 540)
    }
    resize()
    viewport.addEventListener('resize', resize)
    return () => viewport.removeEventListener('resize', resize)
  }, [active])

  const disabled = !!busy || !sessionId
  return (
    <div className="chat-panel" ref={panel}>
      {active && <PageHeading page="chat">
        <div className="chat-heading">
          {context && <label className="chat-weather" title={t("Include this weather in the question")}>
            <input type="checkbox" aria-label={t("Include local weather")} checked={includeWeather}
              onChange={e => setIncludeWeather(e.target.checked)} />
            <bdi>{context}</bdi>
          </label>}
          <button className="clear" aria-label={t("Clear Chat")} disabled={disabled || recording !== null || !messages.length}
            onClick={() => submit(true)}>{t('Clear Chat')}</button>
        </div>
      </PageHeading>}
      <div role="log" aria-label={t("Conversation")} className="chat-log" ref={log}>
        {!messages.length && !busy && <div className="empty">
          <img src="/mark.svg" width="48" height="48" alt="" />
          <h2>{t("What’s happening on your farm?")}</h2>
          <p>{t("Ask in English, Urdu or Roman Urdu. Send a question, a 15-second voice note or a crop photo.")}</p>
        </div>}
        {messages.map(message => message.mediaMeta?.durationSec
          ? <VoiceBubble key={message.sequence} seconds={message.mediaMeta.durationSec} media={active ? message.media : null} />
          : <div key={message.sequence} className={'bubble ' + message.role}>
            <span className="sr-only">{t(message.role === 'user' ? 'You' : 'KisanBot')}</span>
            {message.media && active && <Attachment media={message.media} />}
            <p dir="auto">{message.inputType === 'image' && !message.mediaMeta?.caption && message.role === 'user' ? t(message.text) : message.text}</p>
            {message.role === 'assistant' && <ListenButton text={message.text} active={active} />}
          </div>)}
        {busy && <p className="chat-busy" role="status"><Sparkles size={18} />{t(busy)}</p>}
      </div>
      <div className="chat-dock">
        {error && <p role="alert" className="notice">
          {translatedNotice(t, error.message || error, 'Please try again later.')}
          {error.cooldown > 0 && ' ' + t('Try again in {seconds}s.', { seconds: error.cooldown })}
        </p>}
        {!media && recording === null && !text && <div className="starters" role="group" aria-label={t("Quick prompts")}>
          {starters.map(prompt => <button key={prompt} disabled={disabled}
            onClick={() => { setText(t(prompt)); draft.current?.focus() }}>{t(prompt)}</button>)}
        </div>}
        {recording !== null ? <div className="composer recording">
          <span dir="ltr" className="record-time"><Mic size={18} />{clock(recording)} / 0:15</span>
          <progress value={recording} max={MAX_AUDIO_SECONDS} aria-label={t("Recording time")} />
          <button className="round" aria-label={t("Stop recording")} onClick={() => recorder.current?.()}><Square size={18} /></button>
          <button className="round" aria-label={t("Cancel recording")} onClick={cancelRecording}><X size={20} /></button>
        </div> : <form onSubmit={e => { e.preventDefault(); submit() }}>
          {media && <div className="preview">
            {active && <Attachment media={media} />}
            <button className="round" aria-label={t("Cancel attachment")} type="button" disabled={disabled} onClick={() => setMedia(null)}><X size={20} /></button>
          </div>}
          <div className="composer">
            {!media && <>
              <button className="round" type="button" title={t("Upload crop photo")} aria-label={t("Upload crop photo")} disabled={disabled} onClick={() => photo.current.click()}>
                <Camera size={22} />
              </button>
              <input hidden type="file" accept="image/*" ref={photo} onChange={choosePhoto} />
            </>}
            {media?.type === 'voice' ? <span className="voice-preview">{t('Voice note')} · <bdi dir="ltr">{clock(Math.ceil(media.durationSec))}</bdi></span> :
              <textarea ref={draft} dir="auto" rows={1} maxLength={1000} value={text} disabled={!!busy}
                placeholder={t(media ? 'Add a question about your photo' : 'Message KisanBot…')}
                aria-label={t(media ? 'Photo caption' : 'Your question')} onChange={e => setText(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit() }
                }} />}
            {!media && <button className="round mic" type="button" title={t("Record up to 15 seconds")} aria-label={t("Record voice note up to 15 seconds")}
              disabled={disabled || !!text.trim()} onClick={record}><Mic size={21} /></button>}
            <button className="round send" aria-label={t("Send")} title={t("Send")} disabled={disabled || (!text.trim() && !media)}><ArrowUp size={22} /></button>
          </div>
          {!!text && <small dir="ltr" className="counter">{text.length} / 1000</small>}
        </form>}
      </div>
    </div>
  )
}
