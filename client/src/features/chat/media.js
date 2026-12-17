export const MAX_AUDIO_SECONDS = 15
export const clock = seconds => '0:' + String(Math.floor(seconds)).padStart(2, '0')

export async function compressPhoto(file) {
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    let scale = Math.min(1, 1024 / bitmap.width, 2048 / bitmap.height)
    for (let pass = 0; pass < 5; pass++) {
      canvas.width = Math.max(1, Math.floor(bitmap.width * scale))
      canvas.height = Math.max(1, Math.floor(bitmap.height * scale))
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.7))
      if (blob?.size && blob.size <= 1024 * 1024) return blob
      scale *= 0.75
    }
    throw Error('Photo too large')
  } finally {
    bitmap.close()
  }
}

export function startRecorder(stream, onTick, onComplete, onError) {
  const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/ogg', 'audio/mp4']
    .find(type => MediaRecorder.isTypeSupported(type))
  if (!mimeType) throw Error('No supported format')
  const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 })
  const chunks = []
  const start = performance.now()
  const elapsed = () => Math.max(0.01, Math.min(MAX_AUDIO_SECONDS, (performance.now() - start) / 1000))
  let cancelled = false
  let durationSec
  let timer
  let cutoff
  function release() {
    clearInterval(timer)
    clearTimeout(cutoff)
    stream.getTracks().forEach(track => track.stop())
  }
  function stop(discard = false) {
    cancelled ||= discard
    durationSec ??= elapsed()
    if (recorder.state !== 'inactive') recorder.stop()
    release()
  }
  recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
  recorder.onerror = () => { stop(true); onError() }
  recorder.onstop = () => {
    release()
    if (cancelled) return
    const blob = new Blob(chunks, { type: mimeType.split(';')[0] })
    if (!blob.size || blob.size > 512 * 1024) return onError()
    onComplete({ type: 'voice', blob, durationSec: Number((durationSec ?? elapsed()).toFixed(2)) })
  }
  recorder.start()
  timer = setInterval(() => onTick(elapsed()), 100)
  // Leave room for the last encoded audio frame inside the server's 15-second limit.
  cutoff = setTimeout(() => stop(), MAX_AUDIO_SECONDS * 1000 - 100)
  return stop
}
