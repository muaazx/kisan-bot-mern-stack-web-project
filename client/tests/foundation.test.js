import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { readHealth } from '../src/lib/health.js'

test('shell exposes five tabs, a health indicator and a weather empty state', async () => {
  const vite = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  try {
    const { default: App } = await vite.ssrLoadModule('/src/App.jsx')
    const html = renderToStaticMarkup(createElement(App))
    assert.equal(html.match(/role="tab"/g).length, 5)
    assert.match(html, /Home/)
    assert.match(html, /Govt Schemes/)
    assert.equal(html.match(/aria-selected="true"/g).length, 1)
    assert.match(html, /Weather &amp; Alerts/)
    assert.match(html, /Crop Rates/)
    assert.match(html, /KisanBot/)
    assert.match(html, /Checking status/)
    assert.match(html, /Check your local weather/)
    assert.match(html, /Use My Location/)
  } finally {
    await vite.close()
  }
})

test('health indicator distinguishes a database outage from an unreachable API', async t => {
  const base = 'http://localhost:5000/api/'
  const request = t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url, base + 'health')
    return Response.json({ database: 'connected', uptime: 8 })
  })
  assert.equal((await readHealth(base)).state, 'online')
  request.mock.mockImplementation(async () =>
    Response.json({ database: 'disconnected', uptime: 10 }, { status: 503 }))
  assert.equal((await readHealth(base)).state, 'degraded')
  request.mock.mockImplementation(async () => { throw new Error('offline') })
  await assert.rejects(readHealth(base), /offline/)
})
