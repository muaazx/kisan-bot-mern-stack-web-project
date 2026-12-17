import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { startRecorder, compressPhoto } from '../src/features/chat/media.js'

test('scheme cards show only farmer copy, voice and the localized handoff', async t => {
  const vite = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  t.after(() => vite.close())
  const { SchemeCard, askPrompt } = await vite.ssrLoadModule('/src/features/schemes/SchemesPanel.jsx')
  const scheme = {
    srNo: 127, title: 'Official bureaucratic title', targets: ['Procurement of equipment'],
    totalCostMillion: 123456, allocationMillion: 98765, allocationYear: '2026-27',
    category: 'Machinery & Subsidy', timeline: '2025–2028', simpleTitle: 'Farm machinery subsidy',
    scope: 'Punjab helps farmers pay for selected tools.',
    farmerBenefits: ['60% subsidy on eligible equipment', 'Choose from two groups of tools'],
    sourceUrl: 'https://agripunjab.gov.pk/agri-adp-ongoingschemes',
  }
  const render = () => renderToStaticMarkup(createElement(SchemeCard, { scheme }))
  assert.doesNotMatch(render(), /Listen/)
  globalThis.window = { speechSynthesis: {}, SpeechSynthesisUtterance: class {} }
  t.after(() => { delete globalThis.window })
  const html = render()
  for (const value of [scheme.simpleTitle, scheme.scope, ...scheme.farmerBenefits, scheme.timeline,
    'Benefits for Farmers', 'Listen', 'Ask KisanBot', 'Official Link', scheme.sourceUrl]) assert.ok(html.includes(value))
  assert.equal(html.match(/<li>/g).length, 2)
  assert.doesNotMatch(html, /127|123456|98765|2026-27|bureaucratic|Procurement|Allocation|Total Cost|Sr No/)
  const { translate } = await vite.ssrLoadModule('/src/i18n/translations.js')
  assert.equal(askPrompt(scheme.simpleTitle, translate.bind(null, 'ur')), 'زرعی مشینری پر سبسڈی کے لیے کون درخواست دے سکتا ہے اور کیسے؟')
})

test('recording falls back to Ogg, stops inside 15 seconds and releases microphone', t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  let stopped = false
  let note
  globalThis.MediaRecorder = class {
    static isTypeSupported(type) { return type === 'audio/ogg' }
    start() { this.state = 'recording' }
    stop() {
      this.state = 'inactive'
      this.ondataavailable({ data: new Blob(['audio']) })
      this.onstop()
    }
  }
  t.after(() => { delete globalThis.MediaRecorder })
  startRecorder({ getTracks: () => [{ stop() { stopped = true } }] }, () => {}, value => { note = value }, assert.fail)
  t.mock.timers.tick(14000)
  assert.equal(stopped, false)
  t.mock.timers.tick(1000)
  assert.ok(stopped)
  assert.equal(note.blob.type, 'audio/ogg')
})

test('canvas JPEG is at most 1024px wide, quality 0.7 and reduced again if over 1 MiB', async t => {
  let passes = 0
  globalThis.createImageBitmap = async () => ({ width: 2048, height: 1500, close() {} })
  globalThis.document = { createElement: () => ({
    getContext: () => ({ fillRect() {}, drawImage() {} }),
    toBlob(callback, type, quality) {
      assert.ok(this.width <= 1024)
      assert.equal(type, 'image/jpeg')
      assert.equal(quality, 0.7)
      callback({ size: ++passes === 1 ? 1048577 : 800000 })
    },
  }) }
  t.after(() => { delete globalThis.document; delete globalThis.createImageBitmap })
  assert.equal((await compressPhoto({})).size, 800000)
  assert.equal(passes, 2)
})
