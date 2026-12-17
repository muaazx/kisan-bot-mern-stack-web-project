import { createGeminiClient, sharedGemini, GeminiError } from './geminiClient.js'

const schema = {
  type: 'array', minItems: 2, maxItems: 4,
  items: {
    type: 'object',
    properties: {
      severity: { type: 'string', enum: ['high', 'medium', 'low'] },
      title: { type: 'string' },
      action: { type: 'string' },
    },
    required: ['severity', 'title', 'action'],
  },
}

const instruction = [
  'Give 2 to 4 distinct, practical farm and outdoor worker alerts, most urgent first.',
  'Use only these current observations. Never invent a forecast or diagnose illness.',
  'Consider heat or frost, wind and spraying, UV, irrigation, smog or pollen when supported.',
  'Use low severity routine checks in mild conditions. Title up to 5 words, action up to 14 words.',
  'Units: C, km/h, humidity and precipitation %, universal AQI 0-100 (higher is cleaner), pollen 0-5.',
].join(' ')

function parseAlerts(raw, lang) {
  const rows = JSON.parse(raw)
  if (!Array.isArray(rows) || rows.length < 2 || rows.length > 4) throw new Error('Invalid alert count')
  return rows.map(({ severity, title, action }) => {
    if ((lang === 'ur' && ![title, action].every(value => /\p{Script=Arabic}/u.test(value)))
      || !['high', 'medium', 'low'].includes(severity)
      || typeof title !== 'string' || !title.trim() || title.length > 72
      || typeof action !== 'string' || !action.trim() || action.length > 200) {
      throw new Error('Invalid alert')
    }
    return { severity, title: title.trim(), action: action.trim() }
  })
}

function notice(title) {
  return {
    alertSource: 'fallback',
    alerts: [{ severity: 'low', title, action: 'Check local advisories before fieldwork. Current conditions are shown above.' }],
  }
}

export function createAlertService(config, { client, reserve } = {}) {
  const ai = client || reserve
    ? createGeminiClient(config, { create: client ? () => client : undefined, reserve })
    : sharedGemini(config)
  return async ({ weather, airQuality, pollen }, lang = 'en') => {
    if (!config.model || !(config.geminiKey || config.fallbackKey)) return notice('AI alerts are not configured')
    const { iconBaseUri, observedAt, ...metrics } = weather
    const contents = JSON.stringify({ ...metrics, airQuality, pollen })
    try {
      const systemInstruction = instruction + (lang === 'ur'
        ? ' Write exactly two short alerts in Pakistani Urdu. Every title and action MUST use the Urdu alphabet (Arabic script), never Roman Urdu or transliteration. Keep JSON keys and severity in English. ہر عنوان اور ہدایت آسان اردو رسم الخط میں لکھیں۔ مثال: تیز ہوا، سپرے روک دیں۔'
        : ' Write the titles and actions in plain English.')
      const estimate = Buffer.byteLength(systemInstruction + contents + JSON.stringify(schema)) + 256
      const { result } = await ai.generateContentWithFallback({
        contents,
        config: {
          systemInstruction,
          maxOutputTokens: 250,
          responseMimeType: 'application/json',
          responseJsonSchema: schema,
        },
      }, estimate)
      return { alertSource: 'gemini', alerts: parseAlerts(result.text, lang) }
    } catch (error) {
      if (error instanceof GeminiError && error.reason === 'budget') return notice('AgriSol AI usage limit reached')
      if (error instanceof GeminiError && error.reason === 'quota') return notice('AI alert limit reached')
      return notice('AI alerts temporarily unavailable')
    }
  }
}
