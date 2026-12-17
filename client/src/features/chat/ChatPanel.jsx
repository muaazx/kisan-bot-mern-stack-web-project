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

function weatherLine(data) {
  if (!data) return ''
  const { temp, windSpeed } = data.weather
  return [data.locationName, temp != null && temp + '°C', windSpeed != null && 'Wind ' + windSpeed + ' km/h']
    .filter(Boolean).join(', ').slice(0, 240)
}

function sendOptions(sessionId, text, weatherContext, media) {
  const fields = { sessionId }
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
  const [url, setUrl] = useState('')
  useEffect(() => {
    const src = URL.createObjectURL(media.blob)
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [media])
  if (!url) return null
  return media.type === 'voice' ? <audio controls src={url} aria-label="Voice note preview" />
    : <img src={url} alt="Crop photo" />
}

function VoiceBubble({ media, seconds }) {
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
      <button type="button" className="round" aria-label={playing ? 'Pause voice note' : 'Play voice note'} onClick={toggle}>
        {playing ? <Pause size={18} /> : <Play size={18} />}
      </button>
    </>}
    <AudioLines size={24} />
    {failed ? 'Playback unavailable' : !media && 'Voice note'}
    <span>{clock(Math.ceil(seconds))} / 0:15</span>
  </div>
}

export default function ChatPanel({ active = true, prefill, weather }) {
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
  const context = weatherLine(weather)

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
    if (prefill) {
      setMedia(null)
      setText(prefill.text)
      draft.current?.focus()
    }
  }, [prefill])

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
        const options = sendOptions(sessionId, text.trim(), includeWeather && context, media)
        const { data } = await farmApi('/chat/' + (media?.type || 'text'), options)
        setMessages(previous => [...previous, { ...data.user, media }, data.assistant])
      }
      if (currentDraft === version.current) {
        setText('')
        setMedia(null)
      }
    } catch (err) {
      setError((err.status ? err.message : 'Could not reach KisanBot. Check your connection.')
        + (err.cooldown ? ' Try again in ' + err.cooldown + 's.' : ''))
    } finally { setBusy('') }
  }

  const disabled = !!busy || !sessionId
  return (
    <div className="chat-panel">
      <div className="chat-heading">
        <h1>KisanBot</h1>
        {context && <label className="chat-weather" title="Include this weather in the question">
          <input type="checkbox" aria-label="Include local weather" checked={includeWeather}
            onChange={e => setIncludeWeather(e.target.checked)} />
          {context}
        </label>}
        <button className="clear" aria-label="Clear Chat" disabled={disabled || recording !== null || !messages.length}
          onClick={() => submit(true)}>Clear</button>
      </div>
      <div role="log" aria-label="Conversation" className="chat-log" ref={log}>
        {!messages.length && !busy && <div className="empty">
          <img src="/mark.svg" width="48" height="48" alt="" />
          <h2>What’s happening on your farm?</h2>
          <p>Ask in English, Urdu or Roman Urdu. Send a question, a 15-second voice note or a crop photo.</p>
        </div>}
        {messages.map(message => message.mediaMeta?.durationSec
          ? <VoiceBubble key={message.sequence} seconds={message.mediaMeta.durationSec} media={active ? message.media : null} />
          : <div key={message.sequence} className={'bubble ' + message.role}>
            <span className="sr-only">{message.role === 'user' ? 'You' : 'KisanBot'}</span>
            {message.media && active && <Attachment media={message.media} />}
            <p dir="auto">{message.text}</p>
            {message.role === 'assistant' && <ListenButton text={message.text} active={active} />}
          </div>)}
        {busy && <p className="chat-busy" role="status"><Sparkles size={18} />{busy}</p>}
      </div>
      <div className="chat-dock">
        {error && <p role="alert" className="notice">{error}</p>}
        {!media && recording === null && !text && <div className="starters" role="group" aria-label="Quick prompts">
          {starters.map(prompt => <button key={prompt} disabled={disabled}
            onClick={() => { setText(prompt); draft.current?.focus() }}>{prompt}</button>)}
        </div>}
        {recording !== null ? <div className="composer recording">
          <span className="record-time"><Mic size={18} />{clock(recording)} / 0:15</span>
          <progress value={recording} max={MAX_AUDIO_SECONDS} aria-label="Recording time" />
          <button className="round" aria-label="Stop recording" onClick={() => recorder.current?.()}><Square size={18} /></button>
          <button className="round" aria-label="Cancel recording" onClick={cancelRecording}><X size={20} /></button>
        </div> : <form onSubmit={e => { e.preventDefault(); submit() }}>
          {media && <div className="preview">
            {active && <Attachment media={media} />}
            <button className="round" aria-label="Cancel attachment" type="button" disabled={disabled} onClick={() => setMedia(null)}><X size={20} /></button>
          </div>}
          <div className="composer">
            {!media && <>
              <button className="round" type="button" title="Upload crop photo" aria-label="Upload crop photo" disabled={disabled} onClick={() => photo.current.click()}>
                <Camera size={22} />
              </button>
              <input hidden type="file" accept="image/*" ref={photo} onChange={choosePhoto} />
            </>}
            {media?.type === 'voice' ? <span className="voice-preview">Voice note · {clock(Math.ceil(media.durationSec))}</span> :
              <textarea ref={draft} dir="auto" rows={1} maxLength={1000} value={text} disabled={!!busy}
                placeholder={media ? 'Add a question about your photo' : 'Message KisanBot…'}
                aria-label={media ? 'Photo caption' : 'Your question'} onChange={e => setText(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit() }
                }} />}
            {!media && <button className="round mic" type="button" title="Record up to 15 seconds" aria-label="Record voice note up to 15 seconds"
              disabled={disabled || !!text.trim()} onClick={record}><Mic size={21} /></button>}
            <button className="round send" aria-label="Send" title="Send" disabled={disabled || (!text.trim() && !media)}><ArrowUp size={22} /></button>
          </div>
          {!!text && <small className="counter">{text.length} / 1000</small>}
        </form>}
      </div>
    </div>
  )
}
