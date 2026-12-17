import { createHash } from 'node:crypto'
import { createGeminiClient, GeminiError } from './geminiClient.js'

const sampleRate = 24000
const cacheBytes = 16 * 1024 * 1024
const ttl = 30 * 60_000

// Gemini sends raw mono signed 16-bit little-endian samples. Browsers need a container.
function toWav(result) {
  const candidate = result.candidates?.[0]
  const audio = candidate?.content?.parts?.find(part => part.inlineData)?.inlineData
  if ((candidate?.finishReason && candidate.finishReason !== 'STOP')
    || !/^audio\/l16\s*;\s*rate=24000(?:\s*;\s*channels=1)?$/i.test(audio?.mimeType)
    || typeof audio?.data !== 'string') throw Error('Missing speech')
  const pcm = Buffer.from(audio.data, 'base64')
  if (pcm.length < sampleRate / 5 || pcm.length > sampleRate * 2 * 120 || pcm.length % 2) {
    throw Error('Invalid speech length')
  }
  let audible = false
  for (let i = 0; i < pcm.length; i += 2) {
    if (Math.abs(pcm.readInt16LE(i)) > 64) { audible = true; break }
  }
  if (!audible) throw Error('Silent speech')

  const header = Buffer.alloc(44)
  header.write('RIFF')
  header.writeUInt32LE(36 + pcm.length, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20) // PCM
  header.writeUInt16LE(1, 22) // mono
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(sampleRate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([header, pcm])
}

export function createTtsService(config, { now = Date.now, client } = {}) {
  // Keep both key slots and the existing quota reservation, but never request audio from a text model.
  const ai = client ?? createGeminiClient({
    ...config.weather, model: 'gemini-3.1-flash-tts-preview', fallbackModels: [],
  })
  const cache = new Map()
  const pending = new Map()
  let bytes = 0

  async function synthesize(text, key) {
    const contents = 'Read the following text aloud in Pakistani Urdu, exactly as written, with no additions:\n' + text
    const { result } = await ai.generateContentWithFallback({
      contents,
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } },
        httpOptions: { apiVersion: 'v1beta', timeout: 18000 },
      },
    }, Buffer.byteLength(contents) + 3000)
    const wav = toWav(result)
    while (bytes + wav.length > cacheBytes || cache.size >= 64) {
      const oldest = cache.keys().next().value
      bytes -= cache.get(oldest).wav.length
      cache.delete(oldest)
    }
    cache.set(key, { wav, expires: now() + ttl })
    bytes += wav.length
    return wav
  }

  return async text => {
    const key = createHash('sha256').update(text).digest('hex')
    const hit = cache.get(key)
    if (hit?.expires > now()) return hit.wav
    if (hit) {
      bytes -= hit.wav.length
      cache.delete(key)
    }
    if (pending.has(key)) return pending.get(key)
    if (pending.size >= 2) throw new GeminiError(5, 'busy')
    const job = synthesize(text, key).finally(() => pending.delete(key))
    pending.set(key, job)
    return job
  }
}
