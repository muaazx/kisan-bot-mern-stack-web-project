import multer from 'multer'
import { Input, BufferSource, WEBM, OGG, MP4, MP3, WAVE, ADTS } from 'mediabunny'
import { ChatError } from '../services/kisanBotService.js'

const formats = new Map([
  ['audio/webm', WEBM], ['audio/ogg', OGG], ['audio/mp4', MP4], ['audio/m4a', MP4],
  ['audio/mpeg', MP3], ['audio/mp3', MP3], ['audio/wav', WAVE], ['audio/aac', ADTS],
])

export const normalizeMime = value => String(value).split(';')[0].trim().toLowerCase()
const invalid = () => new ChatError(415, 'UNSUPPORTED_MEDIA', 'Unsupported or invalid media file.')
const tooLong = () => new ChatError(400, 'INVALID_DURATION', 'Record between 0 and 15 seconds of audio.')

export function upload(field, maxBytes) {
  const parse = multer({
    storage: multer.memoryStorage(),
    // Busboy emits its limit event at equality. Check the inclusive limit below too.
    // One file plus session, lang, optional weather and caption/duration.
    limits: { fileSize: maxBytes + 1, files: 1, fields: 4, fieldSize: 4096, parts: 6 },
  }).single(field)
  return (req, res, next) => {
    if (!req.is('multipart/form-data')) return next(invalid())
    parse(req, res, error => {
      if (error?.code === 'LIMIT_FILE_SIZE' || req.file?.size > maxBytes) {
        return next(new ChatError(413, 'PAYLOAD_TOO_LARGE', 'The attachment exceeds the upload limit.'))
      }
      if (error || !req.file?.size) return next(new ChatError(400, 'INVALID_UPLOAD', 'Upload one file in the ' + field + ' field.'))
      next()
    })
  }
}

function checkImage(mime, data) {
  const ascii = (start, end) => data.toString('ascii', start, end)
  if (mime === 'image/jpeg' && data.length > 12 && data.readUInt16BE() === 0xffd8 && data[2] === 255
    && data.lastIndexOf(Buffer.from([255, 217])) > 3) return
  if (mime === 'image/png' && data.length >= 45 && data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
    && ascii(12, 16) === 'IHDR' && data.includes(Buffer.from('IEND'))) return
  if (mime === 'image/webp' && data.length >= 20 && ascii(0, 4) === 'RIFF' && ascii(8, 15) === 'WEBPVP8') return
  throw invalid()
}

async function checkVoice(mime, data, duration) {
  if (typeof duration !== 'string' || !/^\d+(\.\d+)?$/.test(duration) || !(+duration > 0 && +duration <= 15)) throw tooLong()
  if (!formats.has(mime)) throw invalid()
  const input = new Input({ source: new BufferSource(data), formats: [formats.get(mime)] })
  try {
    const tracks = await input.getTracks()
    if (tracks.length !== 1 || !tracks[0].isAudioTrack()) throw invalid()
    const seconds = await input.computeDuration() - await input.getFirstTimestamp()
    if (!Number.isFinite(seconds) || seconds <= 0) throw invalid()
    if (seconds > 15) throw tooLong()
    return Math.max(0.001, Math.round(seconds * 1000) / 1000)
  } catch (error) {
    if (error instanceof ChatError) throw error
    throw invalid()
  } finally {
    input.dispose()
  }
}

export async function validateMedia(inputType, file, body, limits) {
  const mimeType = normalizeMime(file.mimetype)
  const voice = inputType === 'voice'
  if (file.buffer.length > (voice ? limits.audioBytes : limits.imageBytes)) {
    throw new ChatError(413, 'PAYLOAD_TOO_LARGE', 'The attachment exceeds the upload limit.')
  }
  const mediaMeta = { mimeType, sizeBytes: file.buffer.length }
  if (voice) mediaMeta.durationSec = await checkVoice(mimeType, file.buffer, body.durationSec)
  else {
    checkImage(mimeType, file.buffer)
    mediaMeta.caption = body.caption?.trim() || null
  }
  return { mediaMeta, file: { mimeType, buffer: file.buffer } }
}
