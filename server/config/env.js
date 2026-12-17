import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import mongoose from 'mongoose'
import { validate as validCron } from 'node-cron'

export function validateEnv(env) {
  const mode = env.NODE_ENV ?? 'development'
  if (!['development', 'test', 'production'].includes(mode)) {
    throw new Error('NODE_ENV must be development, test or production')
  }
  const port = env.PORT ?? '5000'
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535')
  }
  const origins = (env.CLIENT_URL || env.CLIENT_ORIGIN || 'http://localhost:5173')
    .split(',').map(value => value.trim().replace(/\/$/, ''))
  if (origins.some(origin => !URL.canParse(origin) || !/^https?:\/\//.test(origin) || new URL(origin).origin !== origin)) {
    throw new Error('CLIENT_URL / CLIENT_ORIGIN requires exact HTTP(S) origins without paths')
  }
  const uri = env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/agrisol'
  try {
    // Parse with the same driver Mongoose uses, without opening a connection.
    new mongoose.mongo.MongoClient(uri)
  } catch {
    throw new Error('MONGODB_URI must be a MongoDB connection string')
  }
  const secret = env.SESSION_SECRET?.trim()
  if ((secret || mode === 'production') && Buffer.byteLength(secret ?? '') < 32) {
    throw new Error('SESSION_SECRET must contain at least 32 bytes')
  }
  const atlasSrvOnly = env.MONGODB_ATLAS_SRV_ONLY ?? 'false'
  if (!['true', 'false'].includes(atlasSrvOnly)) throw new Error('Invalid MONGODB_ATLAS_SRV_ONLY')
  const ttl = Number(env.WEATHER_CACHE_TTL_MINUTES ?? 45)
  const model = env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite'
  const chain = env.GEMINI_FALLBACK_MODELS?.trim() || 'gemini-3.1-flash-lite,gemini-3-flash-preview'
  const fallbackModels = [...new Set(chain.split(',').map(id => id.trim()).filter(id => id && id !== model))]
  if (![model, ...fallbackModels].every(id => /^[a-z0-9][a-z0-9.-]{0,99}$/.test(id))) {
    throw new Error('Use bare model IDs for GEMINI_MODEL and GEMINI_FALLBACK_MODELS')
  }
  if (!Number.isInteger(ttl) || ttl < 30 || ttl > 60) {
    throw new Error('WEATHER_CACHE_TTL_MINUTES must be between 30 and 60')
  }
  function budget(name, fallback) {
    const value = Number(env[name] ?? fallback)
    if (!Number.isSafeInteger(value) || value < 1) throw new Error(name + ' must be a positive integer')
    return value
  }
  const enabled = env.SCRAPER_ENABLED ?? 'true'
  const cron = env.SCRAPER_CRON ?? '0 6 * * *'
  const schemesCron = env.SCHEMES_CRON ?? '0 7 * * *'
  if (schemesCron.trim().split(/\s+/).length !== 5 || !validCron(schemesCron)) throw new Error('Invalid SCHEMES_CRON')
  const timezone = env.SCRAPER_TIMEZONE ?? 'Asia/Karachi'
  if (!['true', 'false'].includes(enabled)) throw new Error('Invalid SCRAPER_ENABLED')
  if (cron.trim().split(/\s+/).length !== 5 || !validCron(cron)) throw new Error('Invalid SCRAPER_CRON')
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone })
  } catch {
    throw new Error('Invalid SCRAPER_TIMEZONE')
  }
  return Object.freeze({
    schemes: { cron: schemesCron, timezone: 'Asia/Karachi', test: mode === 'test' },
    chat: {
      maxOutputTokens: Math.min(budget('GEMINI_CHAT_MAX_OUTPUT_TOKENS', 400), 400),
      audioBytes: Math.min(budget('MAX_AUDIO_BYTES', 524288), 524288),
      imageBytes: Math.min(budget('MAX_IMAGE_BYTES', 1048576), 1048576),
    },
    scraper: { enabled: enabled === 'true', cron, timezone, test: mode === 'test' },
    port: Number(port), origin: origins[0], origins, uri,
    atlasSrvOnly: atlasSrvOnly === 'true',
    weather: {
      ttlMinutes: ttl,
      mapsKey: env.GOOGLE_MAPS_API_KEY?.trim(),
      geminiKey: env.GEMINI_API_KEY?.trim(),
      fallbackKey: env.GEMINI_API_KEY_2?.trim(),
      cooldownSeconds: budget('GEMINI_KEY_COOLDOWN_SECONDS', 60),
      model, fallbackModels,
      rpm: budget('GEMINI_RPM', 4),
      tpm: budget('GEMINI_TPM', 12000),
      rpd: budget('GEMINI_RPD', 20),
    },
    production: mode === 'production',
    sessionSecret: secret || randomBytes(32).toString('hex'),
  })
}

export function loadEnv() {
  const path = fileURLToPath(new URL('../.env', import.meta.url))
  const { error } = dotenv.config({ path, quiet: true })
  if (error && error.code !== 'ENOENT') throw new Error('Cannot read server/.env')
  return validateEnv(process.env)
}
