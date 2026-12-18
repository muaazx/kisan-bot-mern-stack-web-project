import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { readHealth } from '../src/lib/health.js'

test('initial markup exposes only the session check', async () => {
  const vite = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  try {
    const { default: App } = await vite.ssrLoadModule('/src/App.jsx')
    const html = renderToStaticMarkup(createElement(App))
    assert.match(html, /Checking session/)
    assert.doesNotMatch(html, /sidebar|role="tab"|hero|Checking status|footer|input|AgriSol|AI Assistant/)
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
