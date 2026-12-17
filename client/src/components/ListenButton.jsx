import { useEffect, useRef, useState } from 'react'
import { Square, Volume2 } from 'lucide-react'

// The browser has one speech queue. Keep the previous control in sync on handoff.
let stopCurrent

export default function ListenButton({ text, active = true }) {
  const [speaking, setSpeaking] = useState(false)
  const [failed, setFailed] = useState(false)
  const owner = useRef(null)
  useEffect(() => () => owner.current?.(), [active, text])
  if (!active || typeof window === 'undefined' || !window.speechSynthesis
    || !window.SpeechSynthesisUtterance || import.meta.env.VITE_ENABLE_SPEECH_SYNTHESIS === 'false') return null

  function play() {
    if (speaking) return owner.current?.()
    stopCurrent?.()
    setFailed(false)
    const speech = window.speechSynthesis
    const line = new window.SpeechSynthesisUtterance(text)
    line.lang = /[\u0600-\u06ff]/.test(text) ? 'ur-PK' : 'en-PK'
    line.rate = 0.9
    function finish() {
      if (owner.current !== stop) return
      owner.current = stopCurrent = null
      setSpeaking(false)
    }
    function stop() {
      finish()
      speech.cancel()
    }
    owner.current = stopCurrent = stop
    line.onend = finish
    line.onerror = () => {
      if (owner.current === stop) setFailed(true)
      finish()
    }
    setSpeaking(true)
    try { speech.speak(line) } catch { line.onerror() }
  }
  return <>
    <button className="listen" type="button" onClick={play} aria-pressed={speaking}>
      {speaking ? <Square size={17} /> : <Volume2 size={20} />}{speaking ? 'Stop' : 'Listen'}
    </button>
    {failed && <small role="status">Voice unavailable on this device.</small>}
  </>
}
