import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import mongoose from 'mongoose'
import { loadEnv } from '../config/env.js'
import { connectOnce } from '../config/db.js'
import { createApp } from '../app.js'
import { createKisanBotService } from '../services/kisanBotService.js'
import { schemeScraper } from '../services/schemeScraperService.js'
import ChatMessage from '../models/ChatMessage.js'
import GovScheme from '../models/GovScheme.js'

// Explicit integration check. Writes official schemes and a temporary test conversation.
// The conversation uses real storage but no Gemini quota.
const sessionId = randomUUID()
let server
let stage = 'configuration'
let chat
try {
  const config = loadEnv()
  console.log('primary', config.weather.geminiKey ? 'loaded' : 'missing',
    'fallback', config.weather.fallbackKey ? 'loaded' : 'missing')
  stage = 'database'
  await connectOnce(config)
  assert.equal(mongoose.connection.name, 'agrisol')
  server = createApp(config).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const api = 'http://127.0.0.1:' + server.address().port + '/api/'
  stage = 'chat persistence'
  const lengths = []
  chat = createKisanBotService(config, { ai: {
    async generateContentWithFallback(request) {
      lengths.push(request.contents.length - 1)
      return { result: { text: 'Test reply' } }
    },
  } })
  for (let i = 0; i < 5; i++) await chat.send({ sessionId, inputType: 'text', text: 'Test ' + i })
  assert.deepEqual(lengths, [0, 2, 4, 6, 6])
  const history = await (await fetch(api + 'chat/' + sessionId)).json()
  assert.equal(history.messages.length, 10)
  assert.equal((await fetch(api + 'chat/' + sessionId, { method: 'DELETE' })).status, 200)
  assert.equal(await ChatMessage.countDocuments({ sessionId }), 0)
  console.log('Saved and cleared 10 messages. History windows:', lengths)
  stage = 'live scrape'
  const first = await schemeScraper.sync()
  assert.equal(first.lastSyncStatus, 'success')
  const post = () => fetch(api + 'schemes/refresh', { method: 'POST' })
  const refreshed = await post()
  assert.equal(refreshed.status, 200)
  const { schemes, meta } = await (await fetch(api + 'schemes')).json()
  assert.equal(meta.lastSyncStatus, 'success')
  assert.ok(Date.parse(meta.lastUpdated) > first.lastSyncedAt.getTime())
  assert.equal(schemes.length, first.recordsUpdated)
  const keys = schemes.map(row => row.schemeKey)
  assert.equal(new Set(keys).size, schemes.length)
  assert.equal(await GovScheme.countDocuments({ schemeKey: { $in: keys } }), schemes.length)
  for (const row of schemes) {
    await new GovScheme(row).validate()
    assert.ok(!/million|procurement|allocation|\bADP\b/i.test([row.simpleTitle, row.scope, ...row.farmerBenefits].join(' ')))
  }
  console.log('Schemes saved and re-scraped', schemes.length, meta.lastUpdated)
  console.table(schemes.map(r => [r.simpleTitle, r.timeline, r.farmerBenefits.length]))
  stage = 'filtered GET'
  const filtered = await (await fetch(api + 'schemes?category=Machinery%20%26%20Subsidy&search=seeder&limit=1')).json()
  assert.equal(filtered.schemes.length, 1)
  assert.match(filtered.schemes[0].simpleTitle, /seeder/i)
  const overlap = schemeScraper.sync()
  const busy = await post()
  const limited = await post()
  await overlap
  assert.equal(busy.status, 409)
  assert.equal(limited.status, 429)
  console.log('Filtered GET passed. Overlap and cooldown:', busy.status, limited.status)
} catch {
  console.error('Verification failed during', stage)
  process.exitCode = 1
} finally {
  if (chat) await chat.clear(sessionId).catch(() => { process.exitCode = 1 })
  server?.close()
  await mongoose.disconnect().catch(() => { process.exitCode = 1 })
}
