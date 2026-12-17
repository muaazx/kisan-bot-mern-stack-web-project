// Run explicitly only. Each model/slot pair consumes one live generation attempt.
import { setTimeout as pause } from 'node:timers/promises'
import { GoogleGenAI } from '@google/genai'
import { loadEnv } from '../config/env.js'
import { modelOptions } from '../services/geminiClient.js'

const config = loadEnv().weather
const candidates = new Set([
  config.model, ...(config.fallbackModels ?? []),
  'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.6-flash',
  'gemini-3.8-flash', 'gemini-4-neon', 'gemini-2.5-flash-lite',
  'gemini-2.5-flash', 'gemini-2.0-flash-lite', 'gemini-2.0-flash',
])
const slots = { primary: config.geminiKey, fallback: config.fallbackKey }
for (const [slot, apiKey] of Object.entries(slots)) {
  if (!apiKey || (slot === 'fallback' && apiKey === slots.primary)) {
    console.log(slot, 'missing or duplicate')
    continue
  }
  const client = new GoogleGenAI({ apiKey })
  for (const model of candidates) {
    if (!/^gemini-[a-z0-9.-]+$/.test(model)) continue
    try {
      const response = await client.models.generateContent({
        model, contents: 'Reply with only OK.',
        config: modelOptions(model, { maxOutputTokens: 64, httpOptions: { timeout: 15000, retryOptions: { attempts: 1 } } }),
      })
      console.log(slot, model, response.text?.trim() ? 'OK' : 'empty')
    } catch (error) {
      const code = Number(error?.status ?? error?.code)
      const status = ['AbortError', 'TimeoutError'].includes(error?.name) ? 'timeout' : 'unavailable'
      console.log(slot, model, code >= 400 && code < 600 ? code : status)
    }
    await pause(750)
  }
}
