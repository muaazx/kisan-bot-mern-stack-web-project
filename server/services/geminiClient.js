import { GoogleGenAI } from '@google/genai'
import { reserveBudget } from './geminiBudget.js'

export class GeminiError extends Error {
  constructor(retryAfterSeconds = 60, reason = 'unavailable') {
    super('KisanBot is temporarily at capacity. Please try again shortly.')
    this.status = 429
    this.code = 'ALL_GEMINI_KEYS_EXHAUSTED'
    this.retryAfterSeconds = retryAfterSeconds
    this.reason = reason
  }
}

// The installed SDK defaults to v1. This preview is served on v1beta only.
export function modelOptions(model, config = {}) {
  if (model !== 'gemini-3-flash-preview') return config
  return {
    ...config, thinkingConfig: { thinkingLevel: 'MINIMAL' },
    httpOptions: { ...config.httpOptions, apiVersion: 'v1beta' },
  }
}

function failureType(error) {
  const status = Number(error?.status ?? error?.code)
  const signal = [error?.code, error?.status, error?.message].join(' ')
  if (status === 429 || /resource[_ ]exhausted|quota|rate[ _-]?limit/i.test(signal)) return 'quota'
  if (status === 401 || /api_key_invalid/i.test(signal)) return 'credential'
  if ([400, 403, 404, 500, 502, 503, 504].includes(status)
    || ['AbortError', 'TimeoutError'].includes(error?.name)
    || /not_found|unavailable|unsupported model|deprecated/i.test(signal)) return 'unavailable'
  return null
}

export function createGeminiClient(config, {
  create = apiKey => new GoogleGenAI({ apiKey }),
  reserve = reserveBudget,
  now = Date.now,
} = {}) {
  const cooldown = (config.cooldownSeconds ?? 60) * 1000
  const models = [...new Set([config.model, ...(config.fallbackModels ?? [])])]
  const slots = [
    { keySlot: 'primary', key: config.geminiKey, failures: new Map() },
    { keySlot: 'fallback', key: config.fallbackKey, failures: new Map() },
  ].filter((slot, index, list) => slot.key && (!index || slot.key !== list[0].key))
  const pairs = models.flatMap(model => slots.map(slot => ({ model, slot })))

  async function generateContentWithFallback(params, estimatedTokens) {
    if (!slots.length || !config.model) throw new GeminiError()
    // One local reservation per logical request, including all provider attempts.
    // Bound the whole chain so a slow provider cannot consume six full timeouts.
    const deadline = now() + 22000
    let reserved = false
    for (const { model, slot } of pairs) {
      if (slot.failures.get(model)?.until > now()) continue
      if (!reserved) {
        if (!await reserve(config, estimatedTokens)) throw new GeminiError(60, 'budget')
        reserved = true
      }
      const http = params.config?.httpOptions
      const timeout = Math.min(http?.timeout ?? 15000, deadline - now())
      if (timeout < 500) break
      try {
        slot.client ??= create(slot.key, slot.keySlot)
        const result = await slot.client.models.generateContent({
          ...params, model,
          config: modelOptions(model, { ...params.config, httpOptions: { ...http, timeout, retryOptions: { attempts: 1 } } }),
        })
        return { result, keySlot: slot.keySlot, model }
      } catch (error) {
        const reason = failureType(error)
        if (!reason) throw new GeminiError()
        // An invalid credential affects every model. Quota and availability can vary by model.
        for (const id of reason === 'credential' ? models : [model]) {
          slot.failures.set(id, { until: now() + cooldown, reason })
        }
        if (/^gemini-[a-z0-9.-]+$/.test(model)) console.warn('Gemini attempt failed', model, slot.keySlot)
      }
    }
    const failures = pairs.map(({ slot, model }) => slot.failures.get(model))
    const wait = Math.min(...failures.map(failure => failure?.until ?? now())) - now()
    const reason = failures.every(failure => failure?.reason === 'quota') ? 'quota' : 'unavailable'
    throw new GeminiError(Math.max(1, Math.ceil(wait / 1000)), reason)
  }

  return { generateContentWithFallback }
}

// Weather and chat use the same configuration object and share cooldown state.
const clients = new WeakMap()
export function sharedGemini(config) {
  if (!clients.has(config)) clients.set(config, createGeminiClient(config))
  return clients.get(config)
}
