import { apiFetch } from '../lib/farmApi.js'

// The browser speech queue and the HTML audio player share one owner.
let current
let cancelledAt = 0

export function selectVoice(voices, lang) {
  const code = voice => voice.lang?.toLowerCase().replaceAll('_', '-') || ''
  if (lang === 'ur') {
    return voices.find(v => code(v) === 'ur-pk')
      ?? voices.find(v => code(v) === 'ur-in')
      ?? voices.find(v => code(v).startsWith('ur'))
      ?? voices.find(v => /urdu/i.test(v.name))
  }
  return voices.find(v => code(v) === 'en-pk') ?? voices.find(v => code(v).startsWith('en'))
}

function waitForVoice(synth, lang, signal) {
  const read = () => selectVoice(synth.getVoices?.() ?? [], lang)
  const initial = read()
  if (initial || !synth.addEventListener) return Promise.resolve(initial)
  return new Promise((resolve, reject) => {
    const timer = setTimeout(finish, 550)
    function finish() {
      clearTimeout(timer)
      synth.removeEventListener('voiceschanged', changed)
      signal.removeEventListener('abort', finish)
      try { resolve(read()) } catch (err) { reject(err) }
    }
    function changed() {
      try { if (read()) finish() } catch { finish() }
    }
    signal.addEventListener('abort', finish)
    synth.addEventListener('voiceschanged', changed)
  })
}

async function localSpeech(text, lang, { signal, update }) {
  const synth = window.speechSynthesis
  if (!synth || !window.SpeechSynthesisUtterance) throw Error('No speech engine')
  const voice = await waitForVoice(synth, lang, signal)
  if (lang === 'ur' && !voice) throw Error('No Urdu voice')
  const delay = cancelledAt + 50 - Date.now()
  if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay))
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const line = new window.SpeechSynthesisUtterance(text)
    if (voice) line.voice = voice
    line.lang = lang === 'ur' && !voice.lang?.toLowerCase().startsWith('ur')
      ? 'ur-PK' : voice?.lang?.replaceAll('_', '-') || 'en'
    line.rate = 0.9
    let startedAt
    let timer = setTimeout(fail, 3500)
    function finish(cancel) {
      clearTimeout(timer)
      signal.removeEventListener('abort', fail)
      line.onstart = line.onend = line.onerror = null
      if (cancel) {
        cancelledAt = Date.now()
        try { synth.cancel() } catch { /* The engine may be unavailable. */ }
        reject(Error('Speech failed'))
      } else resolve()
    }
    function fail() { finish(true) }
    signal.addEventListener('abort', fail)
    line.onstart = () => {
      startedAt = Date.now()
      update('playing')
      clearTimeout(timer)
      timer = setTimeout(fail, Math.max(30000, text.length * 200))
    }
    // Some engines acknowledge an unsupported language with an immediate, silent end.
    line.onend = () => finish(startedAt === undefined ||
      (lang === 'ur' && text.length > 5 && Date.now() - startedAt < 100))
    line.onerror = fail
    try {
      if (synth.paused) synth.resume()
      synth.speak(line)
    } catch { fail() }
  })
}

// Split long assistant replies at word boundaries without dropping any text.
export function speechChunks(text) {
  const chars = Array.from(text.trim())
  const chunks = []
  while (chars.length > 600) {
    let cut = 600
    while (cut > 300 && !/\s/u.test(chars[cut])) cut--
    chunks.push(chars.splice(0, cut > 300 ? cut : 600).join('').trim())
  }
  if (chars.length) chunks.push(chars.join('').trim())
  return chunks.filter(Boolean)
}

async function serverSpeech(text, job) {
  const { signal, update } = job
  const player = new window.Audio()
  for (const chunk of speechChunks(text)) {
    signal.throwIfAborted()
    update('loading')
    const response = await apiFetch('/tts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: chunk, lang: 'ur' }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
    })
    if (!response.ok || !response.headers.get('content-type')?.startsWith('audio/')) throw Error('No audio')
    const blob = await response.blob()
    signal.throwIfAborted()
    if (!blob.size) throw Error('Empty audio')
    const url = URL.createObjectURL(blob)
    try {
      await new Promise((resolve, reject) => {
        let timer
        let retried = false
        let playing = false
        function finish(error) {
          clearTimeout(timer)
          signal.removeEventListener('abort', fail)
          player.onplaying = player.onended = player.onerror = null
          job.retry = null
          if (error) reject(Error('Audio stopped'))
          else resolve()
        }
        function fail() { finish(true) }
        async function play() {
          job.retry = null
          update('loading')
          timer = setTimeout(fail, 10000)
          try { await player.play() } catch (error) {
            if (signal.aborted || !player.onerror) return
            if (error.name !== 'NotAllowedError' || retried) return fail()
            // Some mobile browsers need a fresh gesture after the network round trip.
            clearTimeout(timer)
            retried = true
            job.retry = play
            update('ready')
          }
        }
        signal.addEventListener('abort', fail)
        player.onplaying = () => {
          playing = true
          clearTimeout(timer)
          timer = setTimeout(fail, 130000)
          update('playing')
        }
        player.onended = () => finish(!playing)
        player.onerror = fail
        player.src = url
        play()
      })
    } finally {
      URL.revokeObjectURL(url)
      player.pause()
      player.removeAttribute('src')
    }
  }
}

export function stopSpeech(id) {
  if (current?.id !== id) return
  const job = current
  current = null
  job.controller.abort()
  job.notify('idle')
}

export function toggleSpeech(id, text, lang, notify) {
  if (current?.id === id) return current.retry ? current.retry() : stopSpeech(id)
  if (current) stopSpeech(current.id)
  const controller = new AbortController()
  const job = { id, controller, signal: controller.signal, notify,
    update(state) { if (current === job) notify(state) } }
  current = job
  notify('loading')
  const language = lang === 'ur' || /\p{Script=Arabic}/u.test(text) ? 'ur' : 'en'
  localSpeech(text, language, job)
    .catch(error => {
      if (language !== 'ur' || job.signal.aborted) throw error
      return serverSpeech(text, job)
    })
    .then(() => job.update('idle'), () => job.update(language === 'ur' ? 'urdu-error' : 'error'))
    .finally(() => { if (current === job) current = null })
}
