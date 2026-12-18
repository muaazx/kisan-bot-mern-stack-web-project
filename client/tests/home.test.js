import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { act, createElement } from 'react'
import { createServer } from 'vite'
import { apiRoot } from '../src/lib/farmApi.js'
import { commodityAverages } from '../src/features/rates/summary.js'
import { selectVoice, speechChunks } from '../src/utils/speech.js'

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

async function mount(t, reduced = false, reply, language, { mobile = false, theme, auth, path = '/' } = {}) {
  const vite = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true },
  })
  const { default: App } = await vite.ssrLoadModule('/src/App.jsx')
  const dom = new JSDOM('<div id="app"></div>', { url: 'http://localhost:5173' + path })
  const { window } = dom
  const { document } = window
  if (language) window.localStorage.setItem('agrisol_lang', language)
  if (theme) window.localStorage.setItem('agrisol_theme', theme)
  window.matchMedia = query => ({ matches: query.includes('max-width') ? mobile : reduced, addEventListener() {}, removeEventListener() {} })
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
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, credentials: options.credentials })
    if (url.includes('/auth/')) return auth ? auth(url, options) : Response.json({ authenticated: true })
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
  let revision = 0
  const remount = () => act(async () => root.render(createElement(App, { key: ++revision })))
  return { get, click, tick, window, remount, requests }
}

const guest = () => Response.json({ authenticated: false }, { status: 401 })
const active = () => Response.json({ authenticated: true })

function locked(get) {
  assert.equal(get('.sidebar, .mobile-bar, .workspace, .hero, footer, [role=tab], .backdrop'), null)
  assert.ok(get('.login-card'))
}

async function submit({ get, click, window }) {
  get('#username').value = window.crypto.randomUUID()
  get('#password').value = window.crypto.randomUUID()
  await click('[type=submit]')
}

test('deep links and hashes make only a credentialed session check and render only login', async t => {
  const { get, window, requests, remount } = await mount(t, false, null, null,
    { mobile: true, auth: guest, path: '/weather#rates' })
  for (const path of ['/rates', '/kisanbot', '/schemes', '/#rates']) {
    locked(get)
    window.history.pushState(null, '', path)
    await remount()
  }
  locked(get)
  assert.equal(window.location.pathname + window.location.hash, '/')
  assert.equal(requests.length, 5)
  for (const request of requests) assert.deepEqual(request, { url: '/api/auth/me', credentials: 'include' })
  assert.equal(get('#username').autocomplete, 'username')
  assert.equal(get('#password').autocomplete, 'current-password')
})

test('login supports RTL, both themes, password visibility and localized failures', async t => {
  let status = 401
  const fixture = await mount(t, true, null, null, { auth: () => {
    if (!status) throw new Error()
    return Response.json({}, { status })
  } })
  const { get, click, window } = fixture
  assert.equal(get('h1').textContent, 'Welcome back')
  assert.equal(get('html').dataset.theme, 'light')
  await click('[aria-label="Show password"]')
  assert.equal(get('#password').type, 'text')
  await submit(fixture)
  assert.equal(get('#password').type, 'password')
  assert.equal(get('[role=alert]').textContent, 'Invalid username or password.')
  await click('.language-switch [lang=ur]')
  await click('.theme-toggle')
  assert.equal(get('html').dataset.theme, 'dark')
  assert.equal(get('html').dir, 'rtl')
  assert.equal(get('h1').textContent, 'خوش آمدید')
  assert.match(get('[role=alert]').textContent, /غلط/)
  status = 429
  await submit(fixture)
  assert.match(get('[role=alert]').textContent, /۱۵ منٹ/)
  status = 0
  await submit(fixture)
  assert.match(get('[role=alert]').textContent, /انٹرنیٹ/)
  assert.equal(window.localStorage.getItem('agrisol_lang'), 'ur')
  locked(get)
})

test('only a confirmed session unlocks tabs, and sign out clears workspace even before the server responds', async t => {
  const confirmation = Promise.withResolvers()
  const logout = Promise.withResolvers()
  let signedIn = false
  const fixture = await mount(t, true, null, 'ur', { theme: 'dark', auth(url, options) {
    if (url.endsWith('/login')) {
      signedIn = options.method === 'POST' && !!JSON.parse(options.body).password
      return active()
    }
    if (url.endsWith('/logout')) return logout.promise
    return signedIn ? confirmation.promise : guest()
  } })
  const { get, click, window, requests } = fixture
  await submit(fixture)
  locked(get)
  assert.deepEqual(requests.map(r => r.url), ['/api/auth/me', '/api/auth/login', '/api/auth/me'])
  await act(async () => confirmation.resolve(active()))
  assert.equal(window.document.querySelectorAll('.sidebar [role=tab]').length, 5)
  await click('#chat')
  assert.ok(window.localStorage.getItem('agrisol.chat.session'))
  assert.equal(get('.sign-out').textContent, 'لاگ آؤٹ')
  await click('.sign-out')
  locked(get)
  assert.equal(window.localStorage.getItem('agrisol.chat.session'), null)
  assert.equal(requests.at(-1).url, '/api/auth/logout')
  await act(async () => logout.resolve(Response.json({ authenticated: false })))
  assert.deepEqual(Object.keys(window.localStorage).sort(), ['agrisol_lang', 'agrisol_theme'])
  assert.equal(get('html').dir, 'rtl')
  assert.equal(get('html').dataset.theme, 'dark')
  assert.ok(requests.every(r => r.credentials === 'include'))
  locked(get)
})

test('an offline sign out stays locked and retries on reload before checking the session', async t => {
  let offline = true
  const { click, get, remount, requests } = await mount(t, true, null, null, { auth(url) {
    if (!url.endsWith('/logout')) return active()
    if (offline) throw new Error()
    return Response.json({ authenticated: false })
  } })
  await click('.sign-out')
  locked(get)
  assert.match(get('[role=alert]').textContent, /not confirmed/)
  offline = false
  await remount()
  locked(get)
  assert.equal(requests.at(-1).url, '/api/auth/logout')
  assert.ok(get('#username'))
})

test('a protected 401 clears private storage, drops the mobile shell and preserves preferences', async t => {
  const { get, click, window } = await mount(t, true, url => url.includes('/chat/') ? guest()
    : Response.json({ meta: {}, rates: [], schemes: [] }), 'en', { mobile: true })
  await click('.menu-toggle')
  assert.equal(get('[role=dialog] .sign-out').textContent, 'Sign Out')
  window.sessionStorage.setItem('agrisol.weather', 'stale')
  await click('#chat')
  locked(get)
  assert.match(get('[role=alert]').textContent, /expired/)
  assert.equal(window.sessionStorage.length, 0)
  assert.deepEqual(Object.keys(window.localStorage).sort(), ['agrisol_lang', 'agrisol_theme'])
})

test('back-forward cache restores a locked page until a fresh session check succeeds', async t => {
  let valid = true
  const { get, window } = await mount(t, true, null, null, { auth: () => valid ? active() : guest() })
  assert.ok(get('.sidebar'))
  const restore = type => act(async () => {
    window.dispatchEvent(new window.PageTransitionEvent(type, { persisted: true }))
  })
  await restore('pagehide')
  assert.equal(get('.sidebar'), null)
  valid = false
  await restore('pageshow')
  locked(get)
})

test('EN and Urdu switch all five tabs, keep translated prices legible and preserve the session', async t => {
  const { window, get, click } = await mount(t, true)
  const html = window.document.documentElement
  assert.equal(html.lang, 'en')
  assert.equal(html.dir, 'ltr')
  await click('.language-switch [lang=ur]')
  assert.equal(html.lang, 'ur')
  assert.equal(html.dir, 'rtl')
  assert.equal(window.localStorage.getItem('agrisol_lang'), 'ur')
  assert.equal(get('.language-switch [lang=ur]').getAttribute('aria-pressed'), 'true')
  assert.match(get('.hero h2').textContent, /بہتر کاشت/)
  assert.match(get('.highlights').textContent, /گندم/)
  assert.match(get('.site-footer small').textContent, /^© \d{4} ایگری سول$/)
  assert.equal(get('.identity').textContent, 'ایگری سول')
  assert.equal(get('#chat').textContent, 'اے آئی معاون')
  assert.equal(get('.utilities .ask').textContent, 'ایگری سول سے پوچھیں')
  await click('#weather')
  assert.equal(get('.location-form input').placeholder, 'شہر یا گاؤں تلاش کریں')
  await click('#rates')
  assert.equal(get('.rates-panel h1').textContent, 'پنجاب کی منڈیوں کے نرخ')
  assert.match(get('.rates-table').textContent, /گندم/)
  assert.equal(get('.primary-price [dir=ltr]').textContent, 'PKR 4,000')
  await click('#schemes')
  assert.equal(get('.scheme-card h2').textContent, 'زرعی مشینری پر سبسڈی')
  await click('.scheme-actions .primary')
  assert.match(get('textarea').value, /کون درخواست/)
  assert.equal(get('.chat-panel h1').textContent, 'ایگری سول رہنما')
  assert.equal(get('textarea').placeholder, 'ایگری سول سے پوچھیں…')
  const session = window.localStorage.getItem('agrisol.chat.session')
  await click('.language-switch [lang=en]')
  assert.equal(html.dir, 'ltr')
  assert.equal(html.lang, 'en')
  assert.equal(window.localStorage.getItem('agrisol_lang'), 'en')
  assert.equal(window.localStorage.getItem('agrisol.chat.session'), session)
  assert.equal(get('.chat-panel h1').textContent, 'AgriSol Assistant')
  assert.equal(get('textarea').placeholder, 'Message AgriSol…')
  assert.equal(get('textarea').value, 'Who can apply for Farm machinery subsidy and how?')
  await act(async () => {
    const draft = get('textarea')
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(draft, 'My own draft')
    draft.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await click('.language-switch [lang=ur]')
  assert.equal(get('textarea').value, 'My own draft')
})

test('restores Urdu, prefers ur-PK speech and sends the localized question with the original scheme title', async t => {
  let sent, spoken
  const { window, click, get, tick } = await mount(t, true, (url, options) => {
    if (url.includes('/chat/text')) {
      sent = JSON.parse(options.body)
      return Response.json({ user: { role: 'user', text: sent.message, sequence: 1 },
        assistant: { role: 'assistant', text: 'مزید معلومات لیں', sequence: 2 } })
    }
    if (url.includes('/chat/')) return Response.json({ messages: [] })
    return Response.json({ rates: [], meta: {}, schemes: [{
      simpleTitle: 'Farm machinery subsidy', schemeKey: 'farm', category: 'Machinery & Subsidy',
      scope: 'Punjab helps farmers pay for selected farm tools.', targets: [],
      farmerBenefits: ['60% subsidy on eligible equipment', 'Choose from two groups of tools'],
    }] })
  }, 'ur')
  assert.equal(window.document.documentElement.dir, 'rtl')
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text } }
  window.speechSynthesis = { getVoices: () => [{ lang: 'ur' }, { lang: 'ur-PK' }],
    speak: line => { spoken = line; line.onstart() }, cancel() {} }
  await click('#schemes')
  await click('.listen')
  assert.equal(spoken.voice.lang, 'ur-PK')
  assert.match(spoken.text, /60% سبسڈی/)
  assert.equal(get('.listen').textContent, 'روکیں')
  await click('.scheme-actions .primary')
  await click('.send')
  assert.equal(sent.lang, 'ur')
  assert.equal(sent.schemeTitle, 'Farm machinery subsidy')
  await click('.bubble .listen')
  await tick(50) // The native queue has just cancelled the previous card.
  assert.equal(spoken.voice.lang, 'ur-PK')
  assert.equal(spoken.text, 'مزید معلومات لیں')
})

test('switching languages refreshes active alerts for the same coordinates', async t => {
  const calls = []
  const { get, click, window } = await mount(t, true, url => {
    if (!url.includes('/weather?')) return Response.json({ rates: [], schemes: [], meta: {} })
    calls.push(url)
    const title = url.includes('lang=ur') ? 'تیز ہوا' : 'High wind'
    return Response.json({ locationName: 'Multan', lat: 30.2, lng: 71.5, fetchedAt: new Date(),
      weather: { temp: 28, conditionText: 'Clear' }, alertSource: 'gemini',
      alerts: [{ title, action: title, severity: 'low' }] })
  })
  await click('#weather')
  await act(async () => {
    const field = get('.location-form input')
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(field, 'Multan')
    field.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await click('.location-form [type=submit]')
  assert.equal(get('.farm-alerts h3').textContent, 'High wind')
  await click('.language-switch [lang=ur]')
  assert.equal(calls.at(-1), '/api/weather?lat=30.2&lng=71.5&lang=ur')
  assert.equal(get('.farm-alerts h3').textContent, 'تیز ہوا')
  assert.equal(get('.conditions h2').textContent, 'ملتان')
  assert.equal(get('.temperature strong').textContent, '28°C')
})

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
  const title = () => get('.hero h2').textContent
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
  assert.equal(calls.at(-1), '/api/weather?q=Multan+Saddar%2C+Punjab%2C+Pakistan&lang=en')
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
  assert.equal(calls.at(-1), '/api/weather?q=Multan%2C+Punjab%2C+Pakistan&lang=en')
  assert.equal(get('[role=listbox]'), null)
})

test('a searched city can be shared with a chat prompt and the saved turn cleared', async t => {
  let sent, cleared
  const { get, click, window } = await mount(t, true, (url, options) => {
    if (url === '/api/weather?q=Multan&lang=en') return Response.json({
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
  assert.equal(sent.lang, 'en')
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
  assert.match(get('.hero h2').textContent, /Smarter Farming/)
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
  assert.equal(get('textarea').value, 'Who can apply for Farm machinery subsidy and how?')
  await act(async () => get('#chat').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Home', bubbles: true })))
  assert.equal(tab(), 'home')
})

test('desktop sidebar keeps five visible choices, one current page and one heading', async t => {
  const { window, click, get } = await mount(t, true)
  const titles = {
    home: 'Dashboard Overview', weather: 'Weather & AI Alerts', rates: 'Punjab Mandi Rates',
    chat: 'AgriSol Assistant', schemes: 'Punjab Farmer Schemes',
  }
  assert.equal(get('.mobile-bar'), null)
  assert.equal(get('.identity').textContent, 'AgriSol')
  assert.equal(get('#chat').textContent, 'AI Assistant')
  assert.match(get('.site-footer small').textContent, /^© \d{4} AgriSol$/)
  assert.ok(get('.sidebar .status'))
  assert.equal(get('.sidebar').hasAttribute('inert'), false)
  for (const [id, title] of Object.entries(titles)) {
    await click('#' + id)
    assert.equal(window.document.querySelectorAll('.sidebar [role=tab]').length, 5)
    assert.equal(window.document.querySelectorAll('[aria-current=page]').length, 1)
    assert.equal(get('[aria-current=page]').id, id)
    assert.equal(window.document.querySelectorAll('h1').length, 1)
    assert.equal(get('main .page-heading h1').textContent, title)
    assert.equal(get('h1').closest('[hidden]'), null)
    assert.equal(Boolean(get('.site-footer')), id !== 'chat')
    assert.ok(get('.theme-toggle'))
  }
})

test('long conversations contain screen-reader labels within the scrollable thread', async t => {
  const messages = Array.from({ length: 48 }, (_, sequence) => ({
    sequence, role: sequence % 2 ? 'assistant' : 'user', text: 'Wheat irrigation advice',
  }))
  const { window, click, get } = await mount(t, true, url => Response.json(
    url.includes('/chat/') ? { messages } : { rates: [], schemes: [], meta: {} },
  ))
  const style = window.document.createElement('style')
  style.textContent = readFileSync(new URL('../src/features/chat/chat.css', import.meta.url), 'utf8')
  window.document.head.append(style)
  await click('#chat')
  const thread = get('.chat-log')
  assert.equal(thread.querySelectorAll('.bubble .sr-only').length, messages.length)
  const css = window.getComputedStyle(thread)
  assert.equal(css.position, 'relative')
  assert.equal(css.overflowY, 'auto')
  assert.equal(parseFloat(css.minHeight), 0)
})

test('mobile drawer locks the workspace, traps focus, closes four ways and handles Urdu navigation', async t => {
  const { window, click, get } = await mount(t, true, undefined, 'en', { mobile: true })
  const { document } = window
  const key = (key, shiftKey = false) => act(async () =>
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key, shiftKey, bubbles: true })))
  const check = open => {
    assert.equal(get('.menu-toggle').getAttribute('aria-expanded'), String(open))
    assert.equal(get('.menu-toggle').getAttribute('aria-controls'), 'sidebar')
    assert.equal(get('.workspace').hasAttribute('inert'), open)
    assert.equal(get('#sidebar').hasAttribute('inert'), !open)
    assert.equal(document.body.style.overflow, open ? 'hidden' : '')
  }
  check(false)
  for (const dismiss of ['.menu-close', 'Escape', '.backdrop', '#chat']) {
    await click('.menu-toggle')
    check(true)
    assert.ok(document.activeElement.matches('.menu-close'))
    get('.sidebar .brand').focus()
    await key('Tab', true)
    assert.ok(document.activeElement.matches('.sidebar .sign-out'))
    if (dismiss === '#chat') await click('.language-switch [lang=ur]')
    if (dismiss === 'Escape') await key('Escape')
    else await click(dismiss)
    check(false)
    assert.ok(document.activeElement.matches('.menu-toggle'))
  }
  assert.equal(document.documentElement.dir, 'rtl')
  assert.equal(get('[aria-current=page]').id, 'chat')
  assert.equal(get('.mobile-bar .brand').textContent, 'ایگری سول')
  assert.equal(get('.mobile-bar > span').textContent, 'اے آئی معاون')
  assert.equal(get('.composer textarea').maxLength, 1000)
  assert.ok(get('.composer .send'))
  assert.match(get('.composer .mic').getAttribute('aria-label'), /15|۱۵/)
})

test('theme defaults to light, persists across remounts and translates the next action', async t => {
  const { window, click, get, remount } = await mount(t, true)
  const html = window.document.documentElement
  function check(theme, label) {
    assert.equal(html.dataset.theme, theme)
    assert.equal(html.style.colorScheme, theme)
    assert.equal(window.localStorage.getItem('agrisol_theme'), theme)
    assert.equal(get('.theme-toggle').getAttribute('aria-label'), label)
  }
  check('light', 'Switch to dark theme')
  await click('.theme-toggle')
  check('dark', 'Switch to light theme')
  await remount()
  check('dark', 'Switch to light theme')
  await click('.language-switch [lang=ur]')
  check('dark', 'ہلکا رنگ منتخب کریں')
  await click('.theme-toggle')
  check('light', 'گہرا رنگ منتخب کریں')
})

test('mobile rates keep each labeled field, filter and search, then refresh without losing the selection', async t => {
  const rates = [
    { cropName: 'Wheat', category: 'Crops', variety: 'گندم', market: 'Kasur Mandi', pricePer40Kg: 5200,
      pricePer100Kg: 13000, minPrice40Kg: 5000, maxPrice40Kg: 5400, officialDate: '2026-12-16' },
    { cropName: 'Garlic', category: 'Spices', market: 'Lahore Mandi', pricePer40Kg: 9600 },
  ]
  let updates = 0
  const { window, click, get } = await mount(t, true, (url, options) => {
    if (url.includes('schemes')) return Response.json({ schemes: [], meta: {} })
    if (url.endsWith('/refresh')) {
      assert.equal(options.method, 'POST')
      rates[0].pricePer40Kg = 5300
      updates++
    }
    return Response.json({ rates, meta: { source: 'Mandi' } })
  }, 'en', { mobile: true, theme: 'dark' })
  await click('.menu-toggle')
  await click('#rates')
  await click('.chips button:nth-child(2)')
  const row = get('.rates-table tbody tr')
  assert.equal(get('tbody').children.length, 1)
  assert.equal(row.querySelectorAll('[role=cell][data-label]').length, 6)
  for (const value of ['Wheat', 'گندم', 'Crops', 'Kasur Mandi', 'PKR 5,200', '5,000 – 5,400', '13,000', '16 Dec 2026']) {
    assert.ok(row.textContent.includes(value), value)
  }
  const search = value => act(async () => {
    const field = get('.rates-panel input')
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(field, value)
    field.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await search('Lahore')
  assert.equal(get('tbody'), null)
  await search('Kasur')
  await click('.freshness-tools button')
  assert.equal(updates, 1)
  assert.equal(get('.primary-price').textContent, 'PKR 5,300')
  assert.equal(get('.chips [aria-pressed=true]').textContent, 'Crops')
  assert.equal(get('.rates-panel input').value, 'Kasur')
})

test('speech matches Urdu locales in order and splits long replies without dropping words', () => {
  const voices = [{ lang: 'en-US' }, { name: 'Urdu Standard' }, { lang: 'ur' }, { lang: 'ur_IN' }, { lang: 'UR-pk' }]
  for (let i = 4; i > 0; i--) {
    assert.equal(selectVoice(voices, 'ur'), voices[i])
    voices.pop()
  }
  assert.equal(selectVoice(voices, 'ur'), undefined)
  const text = 'آم کے صحت مند پودے '.repeat(80).trim()
  const chunks = speechChunks(text)
  assert.ok(chunks.every(chunk => [...chunk].length <= 600))
  assert.equal(chunks.join(' '), text)
})

async function speechPage(t, { lang = 'ur', response, blocked = false } = {}) {
  const requests = [], players = [], spoken = [], revoked = []
  const page = await mount(t, true, (url, options) => {
    if (url.endsWith('/tts')) {
      requests.push(options)
      return response?.() ?? new Response(new Uint8Array(48), { headers: { 'Content-Type': 'audio/wav' } })
    }
    if (url.includes('/chat/')) return Response.json({ messages: [
      { role: 'assistant', text: 'پہلے مٹی دیکھیں۔', sequence: 1 },
    ] })
    return Response.json({ rates: [], meta: {}, schemes: ['a', 'b'].map(schemeKey => ({
      simpleTitle: 'Farm machinery subsidy', schemeKey, category: 'Machinery & Subsidy',
      scope: 'Save on tools.', farmerBenefits: ['Tools', 'Training'], targets: [], title: 'Farm project',
    })) })
  }, lang)
  const { window, click } = page
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text } }
  window.speechSynthesis = {
    getVoices: () => [{ lang: 'en-US' }], speak(line) { spoken.push(line); line.onstart() }, cancel() {},
  }
  t.mock.method(URL, 'createObjectURL', () => 'blob:audio')
  t.mock.method(URL, 'revokeObjectURL', url => revoked.push(url))
  window.Audio = class {
    constructor() { players.push(this) }
    async play() {
      if (blocked) {
        blocked = false
        throw new window.DOMException('Playback needs a gesture', 'NotAllowedError')
      }
      this.onplaying()
    }
    pause() { this.paused = true }
    removeAttribute() {}
  }
  await click('#schemes')
  return { ...page, requests, players, spoken, revoked }
}

test('missing Urdu voice plays server audio, stops on second click and cleans up across cards and tabs', async t => {
  const { get, click, requests, players, spoken, revoked } = await speechPage(t)
  await click('.listen')
  assert.equal(spoken.length, 0)
  assert.equal(requests[0].method, 'POST')
  assert.match(JSON.parse(requests[0].body).text, /زرعی مشینری/)
  assert.equal(get('.listen').textContent, 'روکیں')
  await click('.listen')
  assert.equal(players[0].paused, true)
  assert.deepEqual(revoked, ['blob:audio'])
  assert.equal(get('.listen').textContent, 'سنیں')
  await click('.listen')
  await click('.scheme-card:nth-child(2) .listen')
  assert.equal(players[1].paused, true)
  assert.equal(get('.listen').textContent, 'سنیں')
  await click('#chat')
  assert.equal(players[2].paused, true)
  await click('.bubble .listen')
  assert.equal(JSON.parse(requests.at(-1).body).text, 'پہلے مٹی دیکھیں۔')
  await act(async () => players.at(-1).onended())
  assert.equal(get('.bubble .listen').textContent, 'سنیں')
  assert.equal(revoked.length, 4)
})

test('Urdu audio failure is announced even without any browser speech support', async t => {
  const { get, click, window } = await speechPage(t, { response: () => new Response(null, { status: 429 }) })
  delete window.speechSynthesis
  await click('.listen')
  assert.match(get('.speech-notice[role=status]').textContent, /اردو میں آواز دستیاب نہیں/)
  assert.equal(get('.listen').getAttribute('aria-pressed'), 'false')
})

test('a slow Urdu request can be cancelled before any audio starts', async t => {
  const { get, click, requests, players } = await speechPage(t, {
    response: () => new Promise((resolve, reject) => {
      requests.at(-1).signal.addEventListener('abort', () => reject(Error('cancelled')))
    }),
  })
  await click('.listen')
  assert.ok(get('.listen .rotating'))
  await click('.listen')
  assert.equal(requests[0].signal.aborted, true)
  assert.equal(players[0].src, undefined)
  assert.equal(get('.speech-notice'), null)
})

test('autoplay denial offers a fresh play gesture without another synthesis request', async t => {
  const { get, click, requests, players } = await speechPage(t, { blocked: true })
  await click('.listen')
  assert.equal(get('.listen').textContent, 'آواز چلائیں')
  await click('.listen')
  assert.equal(get('.listen').textContent, 'روکیں')
  assert.equal(requests.length, 1)
  await act(async () => players[0].onerror())
  assert.ok(get('.speech-notice'))
})

test('late voiceschanged resumes a paused engine, and a stalled Urdu voice uses server audio', async t => {
  const { click, window, get, spoken, requests, tick } = await speechPage(t)
  let voices = []
  const synth = window.speechSynthesis = Object.assign(new window.EventTarget(), {
    paused: true, resume() { this.paused = false }, getVoices: () => voices,
    speak(line) { spoken.push(line) }, cancel() {},
  })
  await click('.listen')
  assert.ok(get('.listen .rotating'))
  voices = [{ lang: 'ur-IN' }]
  await act(async () => synth.dispatchEvent(new window.Event('voiceschanged')))
  assert.equal(synth.paused, false)
  assert.equal(spoken[0].voice.lang, 'ur-IN')
  assert.equal(requests.length, 0)
  await tick(3500)
  assert.equal(requests.length, 1)
  assert.equal(get('.listen').textContent, 'روکیں')
})

test('English stays local and shows a visible error when the engine fails', async t => {
  const { click, get, requests, spoken } = await speechPage(t, { lang: 'en' })
  await click('.listen')
  assert.equal(spoken[0].voice.lang, 'en-US')
  assert.equal(get('.listen').textContent, 'Stop')
  await act(async () => spoken[0].onerror())
  assert.match(get('.speech-notice').textContent, /Voice unavailable/)
  assert.equal(requests.length, 0)
})

test('a silent native Urdu end retries through the server, never the English default', async t => {
  const { click, get, window, requests } = await speechPage(t)
  window.speechSynthesis.getVoices = () => [{ lang: 'en-US' }, { lang: 'ur-PK' }]
  window.speechSynthesis.speak = line => line.onend()
  await click('.listen')
  assert.equal(requests.length, 1)
  assert.equal(get('.listen').textContent, 'روکیں')
})

test('voice discovery times out if Chrome never sends voiceschanged', async t => {
  const { click, get, tick, window, requests } = await speechPage(t)
  window.speechSynthesis = Object.assign(new window.EventTarget(), { getVoices: () => [] })
  await click('.listen')
  await tick(550)
  assert.equal(requests.length, 1)
  assert.equal(get('.listen').textContent, 'روکیں')
})
