import { GoogleGenAI } from '@google/genai'
import { reserveBudget } from './geminiBudget.js'

export class GeminiError extends Error {
  constructor(retryAfterSeconds = 60) {
    super('KisanBot is temporarily at capacity. Please try again shortly.')
    this.status = 429
    this.code = 'ALL_GEMINI_KEYS_EXHAUSTED'
    this.retryAfterSeconds = retryAfterSeconds
  }
}

function canSwitch(error) {
  const status = Number(error?.status ?? error?.code)
  return [401, 403, 429, 503].includes(status)
    || /resource[_ ]exhausted|quota|rate[ _-]?limit|api_key_invalid/i.test(
      [error?.code, error?.status, error?.message].join(' '),
    )
}

export function createGeminiClient(config, {
  create = apiKey => new GoogleGenAI({ apiKey }),
  reserve = reserveBudget,
  now = Date.now,
} = {}) {
  const cooldown = (config.cooldownSeconds ?? 60) * 1000
  const slots = [
    { keySlot: 'primary', key: config.geminiKey, until: 0 },
    { keySlot: 'fallback', key: config.fallbackKey, until: 0 },
  ].filter((slot, index, list) => slot.key && (!index || slot.key !== list[0].key))

  async function generateContentWithFallback(params, estimatedTokens) {
    if (!slots.length || !config.model) throw new GeminiError()
    const request = {
      ...params, model: config.model,
      config: {
        ...params.config,
        httpOptions: { timeout: 15000, ...params.config?.httpOptions, retryOptions: { attempts: 1 } },
      },
    }
    // One local reservation per logical request. Provider cooldowns are per slot.
    let reserved = false
    for (const slot of slots) {
      if (slot.until > now()) continue
      if (!reserved) {
        if (!await reserve(config, estimatedTokens)) throw new GeminiError()
        reserved = true
      }
      try {
        slot.client ??= create(slot.key, slot.keySlot)
        const result = await slot.client.models.generateContent(request)
        return { result, keySlot: slot.keySlot }
      } catch (error) {
        // Never return, log or attach SDK errors, which can contain credentials.
        if (!canSwitch(error)) throw new GeminiError()
        slot.until = now() + cooldown
      }
    }
    const wait = Math.min(...slots.map(slot => slot.until)) - now()
    throw new GeminiError(Math.max(1, Math.ceil(wait / 1000)))
  }

  return { generateContentWithFallback }
}

// Weather and chat use the same configuration object and share cooldown state.
const clients = new WeakMap()
export function sharedGemini(config) {
  if (!clients.has(config)) clients.set(config, createGeminiClient(config))
  return clients.get(config)
}
