// The mount's setup, styles and drawing, in a real shadow root.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { compileSurface, writeHtml } from '@culmjs/core'
import {
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../../core/__tests__/surfaceKit.ts'
import type { Patch } from '../src/index.ts'
import {
  everything,
  fullState,
  HOSTILE_PATCHES,
  make,
  text,
} from '../__tests__/kit.ts'
import { openProduct, type Product } from './fixtures/page.ts'

let p: Product
before(async () => {
  p = await openProduct()
})
after(async () => {
  await p?.close()
})

const ok = <T extends { ok: boolean }>(c: T) => {
  assert.ok(c.ok, JSON.stringify(c))
  return c as Extract<T, { ok: true }>
}
const t = (id: string) => n(id, 'text', { props: { runs: [{ text: id }] } })
const ids = () =>
  p.page.evaluate<string[]>(
    `[...window.root.querySelectorAll('[data-id]')].map(e => e.getAttribute('data-id'))`,
  )

test('the mount draws what the compiler wrote: names, case and namespaces', async () => {
  const { doc, options } = everything()
  const c = ok(compileSurface(doc, options))
  await p.load()
  await p.mount()
  assert.equal(await p.send(fullState(c)), true)
  assert.deepEqual(
    await p.dom('host', ['aria-expanded']),
    await p.parsed(writeHtml(c.tree), ['aria-expanded']),
  )
})

test('order of nodes does not matter', async () => {
  const c = ok(
    compileSurface(surfaceDoc(t('10'), t('2'), t('constructor')), {
      registry: surfaceRegistry(),
      profile: PROFILE,
    }),
  )
  const full = fullState(c)
  const nodes: Patch['nodes'] = {}
  for (const k of Object.keys(full.nodes).reverse()) nodes[k] = full.nodes[k]!
  await p.load()
  await p.mount()
  assert.equal(await p.send({ ...full, nodes }), true)
  assert.deepEqual(await ids(), ['homeroot', '10', '2', 'constructor'])
  await p.page.evaluate(
    `window.root.querySelector('[data-id="constructor"]').mark = 1`,
  )
  const home = full.nodes.homeroot!
  assert.equal(
    await p.send({
      surface: full.surface,
      from: 1,
      v: 2,
      nodes: { homeroot: { ...home, content: [...home.content].reverse() } },
    }),
    true,
  )
  assert.deepEqual(await ids(), ['homeroot', 'constructor', '2', '10'])
  assert.equal(
    await p.page.evaluate(
      `window.root.querySelector('[data-id="constructor"]').mark`,
    ),
    1,
  )
})

test('a refused patch throws and changes nothing', async () => {
  const s = make()
  await p.load()
  await p.mount()
  assert.equal(await p.send(s.snapshot()), true)
  const before = await p.dom()
  for (const h of HOSTILE_PATCHES) {
    assert.match((await p.throws(h.patch)) ?? '', h.reason, h.name)
    assert.deepEqual(await p.dom(), before, h.name)
  }
  const next = ok(s.apply([text('t1', 'hello')])).patch
  assert.equal(await p.send(next), true)
  assert.notDeepEqual(await p.dom(), before)
})

test('the patch table, including a restart', async () => {
  const s = make()
  const first = s.snapshot()
  const a = ok(s.apply([text('a', 'A')])).patch
  const b = ok(s.apply([text('b', 'B')])).patch
  const c = ok(s.apply([text('c', 'C')])).patch
  await p.load()
  await p.mount()
  assert.equal(await p.send(a), false)
  assert.equal(await p.send(first), true)
  assert.equal(await p.send(a), true)
  const drawn = await p.dom()
  assert.equal(await p.send(a), true)
  assert.deepEqual(await p.dom(), drawn)
  assert.equal(await p.send(c), false)
  assert.equal(await p.send(b), true)
  const later = await p.dom()
  assert.equal(await p.send(first), true)
  assert.deepEqual(await p.dom(), later)
  const other = make({ id: 's2' })
  assert.equal(await p.send(other.snapshot()), true)
  assert.notDeepEqual(await p.dom(), later)
  assert.equal(
    await p.page.evaluate('window.root.querySelectorAll(".s-site").length'),
    1,
  )
})

test('setup and destroy', async () => {
  await p.load({
    rules: '#host{display:none!important;contain:none!important}',
  })
  const style = `(() => {
    const s = document.querySelector('[data-host]').style
    return ['width', 'display', 'contain'].map(k => [s.getPropertyValue(k), s.getPropertyPriority(k)])
  })()`
  await p.page.evaluate(`{
    const h = document.querySelector('[data-host]')
    h.style.cssText = 'width: 300px; display: inline; contain: none'
    const r = h.attachShadow({ mode: 'open' })
    r.append(document.createElement('p'))
    window.old = r
    window.sheets = document.adoptedStyleSheets.length
  }`)
  const before = await p.page.evaluate(style)
  await p.mount()
  assert.deepEqual(
    await p.page.evaluate(`(() => {
      const h = document.querySelector('[data-host]')
      const c = getComputedStyle(h)
      return [h.shadowRoot === window.old, !!window.old.querySelector('p'),
        h.style.getPropertyPriority('display'), c.display, c.contain]
    })()`),
    [true, false, 'important', 'block', 'layout paint'],
  )
  const view = make().snapshot()
  assert.equal(await p.send(view), true)
  await p.page.evaluate('window.views.host.destroy()')
  assert.deepEqual(await p.page.evaluate(style), before)
  assert.deepEqual(
    await p.page
      .evaluate(`[window.old.childNodes.length, window.old.adoptedStyleSheets.length,
      document.adoptedStyleSheets.length === window.sheets]`),
    [0, 0, true],
  )
  assert.match((await p.throws(view)) ?? '', /destroyed/)
  await p.page.evaluate('window.views.host.destroy()') // a second call does nothing
})

test('a second mount on one element takes it over', async () => {
  const snapshot = make().snapshot()
  await p.load()
  await p.mount()
  await p.send(snapshot)
  await p.page.evaluate('window.first = window.views.host')
  await p.mount()
  await p.send(snapshot)
  assert.equal(
    await p.page.evaluate('window.root.querySelectorAll(".s-site").length'),
    1,
  )
  assert.match(
    await p.page.evaluate<string>(
      `(() => { try { window.first.patch(${JSON.stringify(snapshot)}) } catch (e) { return e.message } })()`,
    ),
    /destroyed/,
  )
})

test('css goes to the shadow root, fonts to the page only while there are any', async () => {
  await p.load()
  await p.mount()
  const counts = `[document.adoptedStyleSheets.length, document.styleSheets.length]`
  const [docSheets, linked] = await p.page.evaluate<number[]>(counts)
  const fonted = font()
  const withFonts = fonted.snapshot()
  assert.notEqual(withFonts.fonts, '')
  assert.equal(await p.send(withFonts), true)
  assert.deepEqual(await p.page.evaluate(counts), [docSheets! + 1, linked])
  assert.equal(
    await p.page.evaluate(
      `(() => { const r = document.adoptedStyleSheets.at(-1).cssRules
        return r.length > 0 && [...r].every(x => x instanceof CSSFontFaceRule) })()`,
    ),
    true,
  )
  assert.equal(
    await p.page.evaluate(
      'window.root.adoptedStyleSheets[0].cssRules.length > 0',
    ),
    true,
  )
  const gone = ok(
    fonted.apply([{ op: 'remove', tree: { page: 'home' }, id: 't' }]),
  ).patch
  assert.equal(gone.fonts, '')
  assert.equal(await p.send(gone), true)
  assert.deepEqual(await p.page.evaluate(counts), [docSheets, linked])
  await p.load()
  await p.mount()
  const plain = make({ fontBase: '/fonts/' }).snapshot()
  assert.equal(plain.fonts, '')
  assert.equal(await p.send(plain), true)
  assert.deepEqual(await p.page.evaluate(counts), [docSheets, linked])
})

/** A surface whose one text uses a site font, so its state carries `@font-face` rules. */
function font() {
  const document = surfaceDoc()
  document.fonts.push('cat:inter')
  const s = make({ look: undefined, document, fontBase: '/fonts/' })
  ok(s.apply([text('t', 'Hi', { style: { base: { font: 'cat:inter' } } })]))
  return s
}
