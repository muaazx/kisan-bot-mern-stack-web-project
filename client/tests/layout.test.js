import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
const theme = read('src/styles/theme.css')
const shell = read('src/styles/main.css')
const feature = name => read('src/features/' + name + '/' + name + '.css')

test('viewport and prepaint script restore dark mode and safely default to light', () => {
  const html = read('index.html')
  assert.match(html, /name="viewport"[^>]+viewport-fit=cover/)
  const script = html.match(/<script>([\s\S]+?)<\/script>/)[1]
  assert.ok(html.indexOf(script) < html.indexOf('type="module"'))
  for (const value of ['light', 'dark', 'other', null]) {
    const root = { style: {}, dataset: {} }
    runInNewContext(script, { document: { documentElement: root }, localStorage: {
      getItem(key) {
        assert.equal(key, 'agrisol_theme')
        if (!value) throw Error('Storage blocked')
        return value
      },
    } })
    assert.equal(root.dataset.theme, value === 'dark' ? 'dark' : 'light')
    assert.equal(root.style.colorScheme, root.dataset.theme)
  }
})

function tokens(text) {
  return Object.fromEntries([...text.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, key, value]) => [key, value]))
}

function rgb(value, background) {
  if (value.startsWith('rgba')) {
    const [r, g, b, a] = value.slice(5, -1).split(',').map(Number)
    return [r, g, b].map((n, i) => n * a + background[i] * (1 - a))
  }
  assert.match(value, /^#(?:\w{3}|\w{6})$/)
  const hex = value.length === 4 ? value.slice(1).replace(/./g, '$&$&') : value.slice(1)
  return hex.match(/../g).map(n => parseInt(n, 16))
}
function luminance(channels) {
  const [r, g, b] = channels.map(channel => channel / 255)
    .map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)
  return .2126 * r + .7152 * g + .0722 * b
}
for (const mode of ['light', 'dark']) {
  test(mode + ' text and icon contrast against themed surfaces, overlays and gradient stops', t => {
    const values = { ...tokens(theme.split('[data-theme="dark"]')[0]), ...tokens(theme.split(':root {')[1]) }
    if (mode === 'dark') Object.assign(values, tokens(theme.split('[data-theme="dark"] {')[1].split('}')[0]))
    let count = 0
    let minimum = Infinity
    function check(fg, bg, base = 'surface-card', threshold = 4.5) {
      const background = rgb(values[bg] ?? bg, rgb(values[base]))
      const a = luminance(rgb(values[fg], background)) + .05
      const b = luminance(background) + .05
      const ratio = Math.max(a, b) / Math.min(a, b)
      assert.ok(ratio >= threshold, [mode, fg, bg, base, ratio].join(' '))
      if (threshold === 4.5) minimum = Math.min(ratio, minimum)
      count++
      return ratio.toFixed(2)
    }
    for (const bg of ['bg-canvas', 'surface-card', 'surface-subtle', 'surface-input']) {
      for (const fg of ['text-primary', 'text-secondary', 'accent-price']) check(fg, bg)
      check('control-edge', bg, 'surface-card', 3)
      for (const kind of ['danger', 'warn', 'accent-soft']) check(kind + '-text', kind + '-bg', bg)
    }
    check('placeholder', 'surface-input')
    check('floating-icon', 'surface-floating')
    check('accent-price', 'accent-soft-bg')
    check('accent-on-primary', 'accent-primary-hover')
    check('forest-ink', 'forest-highlight')
    check('forest-ink', 'on-forest')
    check('on-forest', 'forest-active')
    check('forest-highlight', 'forest-active', 'surface-card', 3)
    for (const key of ['sidebar-bg', 'weather-bg']) {
      for (const stop of values[key].match(/#\w{6}/g)) {
        check('on-forest', stop)
        if (key === 'sidebar-bg') check('forest-muted', stop)
      }
    }
    const glass = check('on-forest', 'glass', 'on-forest')
    const hero = check('on-forest', 'scrim', 'on-forest')
    const primary = check('accent-on-primary', 'accent-primary')
    t.diagnostic(mode + ' pairs ' + count + ', lowest text ' + minimum.toFixed(2) +
      ', primary ' + primary + ', glass over white ' + glass + ', hero over white ' + hero)
  })
}

test('logical layout, mobile data cards, keyboard space and tap sizes are defined', () => {
  assert.match(shell, /inset-inline-start: 0/)
  assert.match(shell, /\[dir=rtl\] \.sidebar \{ transform: translateX\(100%\)/)
  assert.match(shell, /margin-inline-start: var\(--sidebar-width\)/)
  assert.match(shell, /inset-inline-end: var\(--toggle-end\)/)
  assert.match(shell, /max-width: 959px/)
  assert.match(theme, /min-height: 44px; min-width: 44px/)
  assert.match(theme, /font-size: max\(16px, 1rem\)/)
  assert.match(theme, /prefers-reduced-motion: reduce/)
  assert.match(feature('weather'), /max-width: 639px[\s\S]+\.metrics \{ grid-template-columns: repeat\(2,/)
  assert.match(feature('rates'), /max-width: 719px[\s\S]+content: attr\(data-label\)/)
  assert.match(feature('schemes'), /max-width: 767px[\s\S]+\.scheme-grid \{ grid-template-columns: minmax\(0, 1fr\)/)
  assert.match(feature('chat'), /100dvh/)
  assert.match(feature('chat'), /padding-inline-end: max\(0px, var\(--toggle-space\) - var\(--page-pad\)\)/)
  assert.match(feature('chat'), /env\(safe-area-inset-bottom\)/)
  for (const name of ['chat', 'weather', 'rates', 'schemes', 'home']) {
    assert.doesNotMatch(feature(name), /#[\da-f]{3,8}\b/i)
  }
})
