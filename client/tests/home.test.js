import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { act, createElement } from 'react'
import { createServer } from 'vite'
import { apiRoot } from '../src/lib/farmApi.js'
import { commodityAverages } from '../src/features/rates/summary.js'

test('one API root supports local proxy and deployed hosts with or without /api', () => {
  assert.equal(apiRoot(''), '/api')
  assert.equal(apiRoot('https://api.example.org/'), 'https://api.example.org/api')
  assert.equal(apiRoot('https://api.example.org/api/'), 'https://api.example.org/api')
})

test('mandi averages use matching 40 kg observations only', () => {
  const rows = ['Wheat', 'Wheat', 'Paddy Basmati', 'Rice Basmati Super (New)', 'Seed Cotton (Phutti)', 'Garlic (Local)']
    .map((cropName, index) => ({ cropName, pricePer40Kg: index * 1000 + 1000 }))
  assert.deepEqual(commodityAverages(rows).map(p => p.average), [1500, 4000, 5000, 6000])
  assert.ok(commodityAverages([]).every(p => p.average === null))
})

async function mount(t, reduced = false, reply) {
  const vite = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true },
  })
  const { default: App } = await vite.ssrLoadModule('/src/App.jsx')
  const dom = new JSDOM('<div id="app"></div>', { url: 'http://localhost:5173' })
  const { window } = dom
  const { document } = window
  window.matchMedia = () => ({ matches: reduced, addEventListener() {}, removeEventListener() {} })
  window.scrollTo = () => {}
  const previous = {}
  for (const [key, value] of Object.entries({ window, document, localStorage: window.localStorage, IS_REACT_ACT_ENVIRONMENT: true })) {
    previous[key] = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
  }
  // React detects browser input events when the DOM client module first loads.
  const { createRoot } = await import('react-dom/client')
  const root = createRoot(document.getElementById('app'))
  t.after(async () => {
    await act(() => root.unmount())
    dom.window.close()
    for (const [key, descriptor] of Object.entries(previous)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
    await vite.close()
  })
  const meta = { totalCount: 1, source: 'Mandi' }
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.includes('/health')) return Response.json({ database: 'connected', uptime: 1 })
    if (reply) return reply(url, options)
    if (url.includes('/rates')) return Response.json({ meta, rates: [
      { cropName: 'Wheat', category: 'Crops', market: 'Lahore', pricePer40Kg: 4000 },
    ] })
    if (url.includes('/schemes')) return Response.json({ meta, schemes: [{
      simpleTitle: 'Farm machinery subsidy', schemeKey: 'farm', category: 'Machinery & Subsidy',
      scope: 'Save on tools.', farmerBenefits: ['Tools', 'Training'], targets: [], title: 'Farm project',
    }] })
    return Response.json({ messages: [] })
  })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  await act(async () => root.render(createElement(App)))
  const get = selector => document.querySelector(selector)
  const click = selector => act(async () => get(selector).click())
  const tick = ms => act(async () => t.mock.timers.tick(ms))
  return { get, click, tick, window }
}

test('Home reads three mandi averages and two farmer summaries without submitting a refresh', async t => {
  const requests = []
  const { get, click } = await mount(t, true, url => {
    requests.push(url)
    const rates = ['Wheat', 'Wheat', 'Rice Basmati Super (New)', 'Seed Cotton (Phutti)', 'Garlic (Local)']
      .map((cropName, i) => ({ cropName, market: i ? 'Multan' : 'Lahore', pricePer40Kg: 1200 + 400 * i }))
    const schemes = ['Solar support', 'Mobile testing', 'Other support'].map(simpleTitle =>
      ({ simpleTitle, schemeKey: simpleTitle, scope: 'Benefit for ' + simpleTitle, title: 'Internal title', targets: [], farmerBenefits: [] }))
    return Response.json(url.includes('/rates') ? { rates, meta: { totalCount: 5 } } : { schemes, meta: { totalCount: 3 } })
  })
  assert.deepEqual(requests.sort(), ['/api/rates', '/api/schemes?limit=2'])
  assert.deepEqual([...get('.highlights').children].map(li => li.textContent),
    ['WheatPKR 1,400', 'Basmati RicePKR 2,000', 'CottonPKR 2,400'])
  assert.equal(get('.support').children.length, 2)
  assert.match(get('.support').textContent, /Benefit for Mobile testing/)
  assert.doesNotMatch(get('.support').textContent, /Internal title|Other support/)
  await click('.pulse-link')
  assert.equal(get('.price-summary').children.length, 3)
  assert.match(get('.price-summary').textContent, /Garlic averagePKR 2,800/)
  await click('#home')
  await click('.support + button')
  assert.equal(get('[role=tab][aria-selected=true]').id, 'schemes')
})

test('a rates outage leaves saved schemes and all tool links available', async t => {
  const { get, click } = await mount(t, true, url => {
    if (url.includes('/rates')) throw Error('offline')
    if (url.includes('/chat/')) return Response.json({ messages: [] })
    return Response.json({
      schemes: [{ simpleTitle: 'Seed support', schemeKey: 'seed', scope: 'Seed supply', title: 'Seed project', targets: [], farmerBenefits: [] }],
      meta: { lastSyncStatus: 'failed' },
    })
  })
  assert.match(get('.pulse-grid').textContent, /Could not load rates/)
  assert.match(get('.pulse-grid').textContent, /Saved schemes/)
  assert.match(get('.support').textContent, /Seed support/)
  for (const [index, id] of ['weather', 'rates', 'chat', 'schemes'].entries()) {
    await click('.tools-grid button:nth-child(' + (index + 1) + ')')
    assert.equal(get('[role=tab][aria-selected=true]').id, id)
    await click('#home')
  }
})

test('slides advance at six seconds, pause on hover and focus, and wrap with manual controls', async t => {
  const { get, click, tick, window } = await mount(t)
  const title = () => get('.hero h1').textContent
  const mouse = name => act(async () => get('.hero').dispatchEvent(new window.MouseEvent(name, { bubbles: true })))
  assert.match(title(), /Smarter Farming/)
  await tick(5999)
  assert.match(title(), /Smarter Farming/)
  await tick(1)
  assert.match(title(), /Punjab Mandi/)
  await mouse('mouseover')
  await tick(6000)
  assert.match(title(), /Punjab Mandi/)
  await mouse('mouseout')
  await tick(6000)
  assert.match(title(), /Ask by Voice/)
  await click('[aria-label="Next slide"]')
  assert.match(title(), /Smarter Farming/)
  await click('[aria-label="Previous slide"]')
  assert.match(title(), /Ask by Voice/)
  await click('[aria-label="Weather Alerts"]')
  await act(async () => get('.hero button').focus())
  await tick(6000)
  assert.match(title(), /Smarter Farming/)
})

test('location suggestions debounce, cancel stale requests and support keyboard, dismissal and click', async t => {
  const calls = []
  let pending
  const suggestions = ['Multan', 'Multan Saddar'].map(name => ({ description: name + ', Punjab, Pakistan' }))
  const { get, click, tick, window } = await mount(t, true, (url, options) => {
    if (!url.startsWith('/api/weather')) return Response.json({ rates: [], schemes: [], meta: {} })
    calls.push(url)
    if (url.endsWith('q=Mu')) return new Promise(resolve => { pending = { resolve, signal: options.signal } })
    if (url.includes('/suggest')) return Response.json({ suggestions, source: 'local' })
    return Response.json({ locationName: 'Multan', weather: { temp: 24 }, alerts: [], fetchedAt: new Date() })
  })
  await click('#weather')
  const field = get('[role=combobox]')
  const type = value => act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(field, value)
    field.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  const key = key => act(async () => field.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true })))
  await type('M')
  await tick(300)
  await type('Mu')
  await tick(249)
  assert.equal(calls.length, 0)
  await tick(1)
  await type('Mul')
  assert.equal(pending.signal.aborted, true)
  await tick(250)
  await act(async () => pending.resolve(Response.json({ suggestions: [] })))
  assert.equal(get('[role=listbox]').children.length, 2)
  await key('ArrowDown')
  assert.equal(field.getAttribute('aria-activedescendant'), 'place-0')
  await key('ArrowUp')
  assert.equal(field.getAttribute('aria-activedescendant'), 'place-1')
  await key('Enter')
  assert.equal(field.value, suggestions[1].description)
  assert.equal(calls.at(-1), '/api/weather?q=Multan+Saddar%2C+Punjab%2C+Pakistan')
  assert.equal(get('[role=listbox]'), null)
  await type('Mult')
  await tick(250)
  await key('Escape')
  assert.equal(get('[role=listbox]'), null)
  await type('Multa')
  await tick(250)
  await act(async () => window.document.body.dispatchEvent(new window.Event('pointerdown', { bubbles: true })))
  assert.equal(get('[role=listbox]'), null)
  await type('Multan')
  await tick(250)
  await click('[role=option]')
  await tick(300)
  assert.equal(field.value, suggestions[0].description)
  assert.equal(calls.at(-1), '/api/weather?q=Multan%2C+Punjab%2C+Pakistan')
  assert.equal(get('[role=listbox]'), null)
})

test('a searched city can be shared with a chat prompt and the saved turn cleared', async t => {
  let sent, cleared
  const { get, click, window } = await mount(t, true, (url, options) => {
    if (url === '/api/weather?q=Multan') return Response.json({
      locationName: 'Multan', weather: { temp: 25, windSpeed: 14, conditionText: 'Clear' },
      alerts: [], cached: false, fetchedAt: '2026-12-17T13:30:00Z',
    })
    if (url === '/api/chat/text') {
      sent = JSON.parse(options.body)
      return Response.json({
        user: { role: 'user', text: sent.message, sequence: 1 },
        assistant: { role: 'assistant', text: 'Check the forecast.', sequence: 2 },
      }, { status: 201 })
    }
    if (url.startsWith('/api/chat/')) {
      if (options.method === 'DELETE') cleared = url
      return Response.json({ messages: [] })
    }
    return Response.json({ rates: [], schemes: [], meta: {} })
  })
  await click('#weather')
  await act(async () => {
    const field = get('.location-form input')
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(field, 'Multan')
    field.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await click('.location-form [type=submit]')
  assert.match(get('.conditions').textContent, /Multan/)
  await click('#chat')
  assert.equal(get('.chat-weather input').checked, false)
  await click('.chat-weather input')
  await click('.starters button')
  await click('.composer .send')
  assert.equal(sent.weatherContext, 'Multan, 25°C, Wind 14 km/h')
  assert.match(get('.bubble.assistant').textContent, /Check the forecast/)
  await click('.chat-heading .clear')
  assert.equal(cleared, '/api/chat/' + sent.sessionId)
  assert.equal(get('.bubble'), null)
})

test('reduced motion, all five tabs, slide CTAs, live summaries and scheme handoff', async t => {
  const { get, click, tick, window } = await mount(t, true)
  const tab = () => get('[role=tab][aria-selected=true]').id
  assert.equal(tab(), 'home')
  assert.match(get('.pulse').textContent, /PKR 4,000/)
  await tick(12000)
  assert.match(get('.hero h1').textContent, /Smarter Farming/)
  for (const [label, target] of [['Weather Alerts', 'weather'], ['Mandi Rates', 'rates'], ['Voice Crop Doctor', 'chat']]) {
    await click('[aria-label="' + label + '"]')
    await click('.hero-actions .hero-primary')
    assert.equal(tab(), target)
    await click('#home')
  }
  await click('.hero-actions .glass')
  assert.equal(tab(), 'chat')
  for (const id of ['home', 'weather', 'rates', 'chat', 'schemes']) {
    await click('#' + id)
    assert.equal(tab(), id)
  }
  await click('.scheme-actions .primary')
  assert.equal(tab(), 'chat')
  assert.equal(get('textarea').value, 'Explain Farm machinery subsidy in simple Roman Urdu: who can apply and how?')
  await act(async () => get('#chat').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Home', bubbles: true })))
  assert.equal(tab(), 'home')
})
