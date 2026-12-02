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
  home,
  HOSTILE_PATCHES,
  listDoc,
  make,
  rows,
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

const SVG_NS = 'http://www.w3.org/2000/svg'
const el = (tag: string, content: unknown[] = [], attrs = {}) => ({
  tag,
  attrs,
  content,
})
const state = (surface: string, from: number, v: number, nodes: object) =>
  ({ surface, from, v, nodes }) as unknown as Patch

test('patch after patch draws what a fresh mount of the snapshot draws', async () => {
  const s = make({
    look: undefined,
    document: listDoc(),
    data: rows(['a', 'A'], ['b', ''], ['c', 'C']),
  })
  const styled = {
    op: 'add',
    tree: home,
    parent: 'row',
    index: 0,
    node: {
      id: 'x',
      kind: 'text',
      props: { runs: [{ text: 'X' }] },
      style: { base: { color: 'brand' } },
    },
  }
  const steps = [
    () => s.apply([styled] as never),
    () => s.apply([{ op: 'setText', tree: home, id: 'plain', text: 'Z' }]),
    () =>
      s.apply([
        { op: 'move', tree: home, id: 'plain', parent: 'homeroot', index: 0 },
      ]),
    () => s.apply([{ op: 'remove', tree: home, id: 'tt' }]),
    () => s.setData(rows(['c', 'C'], ['a', 'A'], ['b', ''])),
    () => s.setData(rows(['c', 'C'], ['a', 'A'])),
    () =>
      s.apply([
        { op: 'setProps', tree: home, id: 'row', props: {}, name: 'renamed' },
      ]),
  ]
  await p.load({ hosts: ['host', 'other'] })
  await p.mount()
  assert.equal(await p.send(s.snapshot()), true)
  for (const [i, step] of steps.entries()) {
    assert.equal(await p.send(ok(step()).patch), true, `step ${i}`)
    await p.mount('other')
    assert.equal(await p.send(s.snapshot(), 'other'), true)
    assert.deepEqual(await p.dom('host'), await p.dom('other'), `step ${i}`)
  }
})

/** Focus the input at `sel`, type, caret at 3, count blurs. */
const typeInto = (sel: string) =>
  p.page.evaluate(`(() => {
    const i = window.root.querySelector(${JSON.stringify(sel)})
    window.blurs = 0
    i.addEventListener('blur', () => window.blurs++)
    i.focus()
    i.value = 'typed'
    i.setSelectionRange(3, 3)
    window.input = i
  })()`)
const typed = () =>
  p.page.evaluate<[string, boolean, number | null, number]>(
    `(() => { const i = window.input
      return [i.value, window.root.activeElement === i, i.selectionStart, window.blurs] })()`,
  )
const formOf = (id: string, ...children: object[]) => ({
  op: 'add',
  tree: home,
  parent: 'homeroot',
  index: 0,
  node: { id, kind: 'form', children },
})
const fieldNode = (props: object = {}) => ({
  id: 'f',
  kind: 'field',
  props: { name: 'name', label: 'Note', key: 'note', ...props },
})
const INPUT = '[data-id="f"] input[data-key]'

test('typed text and focus survive an unrelated insert, a re-sort and a full state', async () => {
  const s = make()
  ok(
    s.apply([
      formOf('fm', fieldNode()),
      text('o', 'O'),
      text('p', 'P'),
    ] as never),
  )
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  await typeInto(INPUT)
  assert.deepEqual(await typed(), ['typed', true, 3, 0])
  await p.send(ok(s.apply([text('z', 'Z')])).patch)
  await p.send(
    ok(
      s.apply([
        { op: 'move', tree: home, id: 'o', parent: 'homeroot', index: 0 },
      ]),
    ).patch,
  )
  assert.deepEqual(await typed(), ['typed', true, 3, 0])
  const restart = make({
    look: undefined,
    document: s.state().document,
    id: undefined,
  })
  assert.equal(await p.send(restart.snapshot()), true)
  assert.deepEqual(await typed(), ['typed', true, 3, 0])
})

test('a node that changes parent, or a field whose type or key changes, loses its text', async () => {
  const cases: [string, object, string?][] = [
    ['parent', { op: 'move', tree: home, id: 'f', parent: 'fm2', index: 0 }],
    [
      'type',
      { op: 'setProps', tree: home, id: 'f', props: { input: 'number' } },
      'number',
    ],
    ['key', { op: 'setProps', tree: home, id: 'f', props: { key: 'other' } }],
  ]
  for (const [name, op, type] of cases) {
    const s = make()
    ok(s.apply([formOf('fm', fieldNode()), formOf('fm2')] as never))
    await p.load()
    await p.mount()
    await p.send(s.snapshot())
    await typeInto(INPUT)
    await p.send(ok(s.apply([op as never])).patch)
    const now = await p.page.evaluate<[boolean, string, string | null]>(
      `(() => { const i = window.root.querySelector('[data-id="f"] input[data-key]')
        return [i !== window.input, i.value, i.getAttribute('type')] })()`,
    )
    assert.equal(now[0], true, name)
    assert.equal(now[1], '', name)
    if (type) assert.equal(now[2], type, name)
  }
})

test('a state attribute keeps the value the runtime gave it, and only that', async () => {
  const box = (attrs: object) =>
    el('div', [], { 'data-id': 'bx', ...attrs }) as object
  const at = (v: number, attrs: object) =>
    state('s', v === 1 ? 0 : v - 1, v, {
      '': el('div', [{ id: 'bx' }]),
      bx: box(attrs),
    })
  const get = (name: string) =>
    p.page.evaluate<string | null>(
      `window.root.querySelector('[data-id="bx"]').getAttribute('${name}')`,
    )
  const off = { 'data-s-menu': 'off', 'aria-selected': 'false' }
  await p.load({ hosts: ['host', 'other'] })
  // (i) the runtime changed them; the entry then changes the values too (and the class): the runtime's stay
  await p.mount()
  await p.send(at(1, { class: 'a', ...off }))
  await p.page.evaluate(`{
    const b = window.root.querySelector('[data-id="bx"]')
    b.setAttribute('data-s-menu', 'on')
    b.setAttribute('aria-selected', 'true')
  }`)
  await p.send(
    at(2, { class: 'b', 'data-s-menu': 'other', 'aria-selected': 'mixed' }),
  )
  assert.deepEqual(
    [await get('class'), await get('data-s-menu'), await get('aria-selected')],
    ['b', 'on', 'true'],
  )
  // (ii) the entry itself changes while the page still holds the old entry's value
  await p.mount()
  await p.send(at(1, { class: 'a', ...off }))
  await p.send(
    at(2, { class: 'a', 'data-s-menu': 'on', 'aria-selected': 'true' }),
  )
  assert.deepEqual(
    [await get('data-s-menu'), await get('aria-selected')],
    ['on', 'true'],
  )
  // the pattern and open marks are not the runtime's: a patch always wins
  await p.mount()
  await p.send(at(1, { 'data-s-pattern': 'glow', 'data-s-open': '' }))
  await p.page.evaluate(
    `window.root.querySelector('[data-id="bx"]').setAttribute('data-s-pattern', 'x')`,
  )
  await p.send(at(2, { 'data-s-pattern': 'cells' }))
  await p.mount('other')
  await p.send(at(1, { 'data-s-pattern': 'cells' }), 'other')
  assert.deepEqual(await p.dom('host'), await p.dom('other'))
})

test('an id no parent lists is forgotten', async () => {
  const s = make()
  ok(s.apply([text('t', 'T')]))
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  await p.page.evaluate(`window.root.querySelector('[data-id="t"]').mark = 1`)
  await p.send(ok(s.apply([{ op: 'remove', tree: home, id: 't' }])).patch)
  await p.send(ok(s.apply([text('t', 'T')])).patch)
  assert.equal(
    await p.page.evaluate(`window.root.querySelector('[data-id="t"]').mark`),
    undefined,
  )
})

test('an id nested in an inline element is drawn like a top-level one', async () => {
  const at = (tag: string, v: number, from = 1) =>
    state('s', from, v, {
      '': el('div', [el('div', [{ id: 'p1' }])], { 'data-id': '' }),
      p1: el(tag, ['hi'], { 'data-id': 'p1' }),
    })
  await p.load({ hosts: ['host', 'other'] })
  await p.mount()
  await p.send(at('p', 1, 0))
  await p.send(at('h2', 2))
  await p.mount('other')
  await p.send(at('h2', 2, 0), 'other')
  assert.deepEqual(await p.dom('host'), await p.dom('other'))
  assert.equal(
    await p.page.evaluate(
      `window.root.querySelector('[data-id="p1"]').localName`,
    ),
    'h2',
  )
  const svg = state('v', 0, 1, {
    '': el('div', [el('svg', [el('g', [{ id: 'c' }])])]),
    c: el('rect', [], { 'data-id': 'c' }),
  })
  await p.mount()
  await p.send(svg)
  assert.equal(
    await p.page.evaluate(
      `window.root.querySelector('[data-id="c"]').namespaceURI`,
    ),
    SVG_NS,
  )
})

test('a snapshot without css clears the old css; unchanged fonts keep their sheet', async () => {
  const nodes = { '': el('div') }
  const face = '@font-face{font-family:a;src:url(/fonts/a.woff2)}'
  await p.load()
  await p.mount()
  const rules = `window.root.adoptedStyleSheets[0].cssRules.length`
  await p.send({ ...state('s', 0, 1, nodes), css: '.a{color:red}' })
  assert.equal(await p.page.evaluate(rules), 1)
  await p.send(state('t', 0, 1, nodes))
  assert.equal(await p.page.evaluate(rules), 0)
  await p.send({ ...state('t', 1, 2, nodes), fonts: face })
  await p.page.evaluate(
    `window.sheet = document.adoptedStyleSheets.at(-1); window.rule = window.sheet.cssRules[0]`,
  )
  await p.send({ ...state('t', 2, 3, nodes), fonts: face })
  await p.send(state('t', 3, 4, nodes))
  assert.equal(
    await p.page.evaluate(
      `document.adoptedStyleSheets.at(-1) === window.sheet && window.sheet.cssRules[0] === window.rule`,
    ),
    true,
  )
})

test('a patch is copied before it is read', async () => {
  await p.load()
  await p.mount()
  assert.equal(
    await p.page.evaluate(`(() => {
      let n = 0
      const good = { '': { tag: 'div', attrs: {}, content: [] } }
      const evil = { '': { tag: 'iframe', attrs: {}, content: [] } }
      window.views.host.patch({ surface: 's', from: 0, v: 1, get nodes() { return n++ ? evil : good } })
      return window.root.querySelector('iframe') === null && window.root.querySelector('div') !== null
    })()`),
    true,
  )
  for (const bad of ['new Proxy({}, {})', '{ nodes: {}, f() {} }'])
    assert.match(
      await p.page.evaluate<string>(
        `(() => { try { window.views.host.patch(${bad}) } catch (e) { return e.message } })()`,
      ),
      /^The patch /,
    )
  // a held entry the caller changes afterwards cannot change a later draw
  await p.mount()
  assert.equal(
    await p.page.evaluate(`(() => {
      const e = (tag, content) => ({ tag, attrs: {}, content })
      const top = e('div', [{ id: 'a' }])
      window.views.host.patch({ surface: 's', from: 0, v: 1, nodes: { '': top, a: e('p', ['x']) } })
      top.content.push(e('iframe', []))
      window.views.host.patch({ surface: 's', from: 1, v: 2, nodes: { a: e('h2', ['x']) } })
      return window.root.querySelector('iframe') === null && window.root.querySelector('h2') !== null
    })()`),
    true,
  )
})

test('destroy on a host with no inline display or contain removes them', async () => {
  await p.load()
  await p.mount()
  await p.send(make().snapshot())
  await p.page.evaluate('window.views.host.destroy()')
  assert.deepEqual(
    await p.page.evaluate(`(() => {
      const s = document.querySelector('[data-host]').style
      return [s.getPropertyValue('display'), s.getPropertyValue('contain'), s.getPropertyValue('width')]
    })()`),
    ['', '', '1200px'],
  )
})

const act = (name: string) => ({ name, description: name })
const formNode = (children: object[], action?: string) => ({
  op: 'add',
  tree: home,
  parent: 'homeroot',
  index: 0,
  node: {
    id: 'fm',
    kind: 'form',
    ...(action && { action: act(action) }),
    children,
  },
})
const field = (id: string, key: string, props: object = {}, more = {}) => ({
  id,
  kind: 'field',
  props: { name: 'name', label: id, key, ...props },
  ...more,
})
const send = { id: 'send', kind: 'button', props: { label: 'Send' } }
const click = (id: string) =>
  p.page.evaluate(
    `window.root.querySelector('[data-id=${JSON.stringify(id)}]').click()`,
  )
const setValue = (id: string, v: string) =>
  p.page.evaluate(
    `window.root.querySelector('[data-id=${JSON.stringify(id)}] [data-key]').value = ${JSON.stringify(v)}`,
  )
/** Records, a task after each dispatch, whether each event of `type` was cancelled (a microtask would run between the listeners of a trusted event). */
const watch = (...types: string[]) =>
  p.page.evaluate(`{
    window.unwatch?.()
    window.cancelled = []
    const off = []
    for (const t of ${JSON.stringify(types)}) {
      const f = e => setTimeout(() => window.cancelled.push([t, e.defaultPrevented]))
      window.root.addEventListener(t, f)
      off.push(() => window.root.removeEventListener(t, f))
    }
    window.unwatch = () => off.forEach(f => f())
  }`)
const cancelled = async () => {
  await p.page.evaluate('new Promise(r => setTimeout(r, 20))')
  return p.page.evaluate<[string, boolean][]>('window.cancelled')
}
const href = () => p.page.evaluate<string>('location.href')
const sees = (...a: object[]) => ({ host: 'host', ...Object.assign({}, ...a) })
const pressInto = async (id: string) => {
  await p.page.evaluate(
    `window.root.querySelector('[data-id=${JSON.stringify(id)}] [data-key]').focus()`,
  )
  await p.page.key('Enter', true)
  await p.page.key('Enter', false)
}

test('a submission reports the visible keyed inputs, typed', async () => {
  const s = make()
  ok(
    s.apply([
      formNode(
        [
          field('note', 'note'),
          field('count', 'count', { name: 'subject', input: 'number' }),
          field('body', 'body', { name: 'message' }),
          field(
            'later',
            'later',
            { name: 'name' },
            { hide: { desktop: true } },
          ),
          field('req', 'req', { name: 'subject', required: true }),
          send,
        ],
        'save',
      ),
    ] as never),
  )
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  // the required field is empty: no submission yet
  await setValue('note', 'n')
  await setValue('body', 'b')
  await setValue('later', 'l')
  await click('send')
  assert.deepEqual(await p.events(), [])
  await setValue('req', 'r')
  await click('send')
  assert.deepEqual(await p.events(), [
    sees({
      kind: 'submit',
      node: 'fm',
      action: 'save',
      input: { note: 'n', body: 'b', req: 'r' },
    }),
  ])
  await setValue('count', '5')
  await pressInto('note')
  const last = (await p.events()).at(-1) as { input: Record<string, unknown> }
  assert.equal(last.input.count, 5)
  assert.equal('later' in last.input, false)
})

test('every submit is cancelled; a form with no action reports nothing', async () => {
  const s = make()
  ok(s.apply([formNode([field('note', 'note'), send], 'save')] as never))
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  await watch('submit')
  const where = await href()
  const asked = p.requests.length
  await click('send')
  assert.deepEqual(await cancelled(), [['submit', true]])
  const plain = make()
  ok(plain.apply([formNode([field('note', 'note')])] as never))
  await p.mount()
  await p.send(plain.snapshot())
  await watch('submit')
  await pressInto('note')
  assert.deepEqual(await cancelled(), [['submit', true]])
  assert.equal((await p.events()).length, 1)
  assert.equal(await href(), where)
  assert.equal(p.requests.length, asked)
})

test('a press names the node and its row', async () => {
  const go = (parent: string) => ({
    op: 'add',
    tree: home,
    parent,
    index: 0,
    node: {
      id: 'go',
      kind: 'button',
      props: { label: 'Go' },
      action: act('done'),
    },
  })
  const s = make({
    look: undefined,
    document: listDoc(),
    data: rows(['a', 'A'], ['b', 'B']),
  })
  ok(
    s.apply([
      go('row'),
      { ...go('homeroot'), node: { ...go('').node, id: 'lone' } },
    ] as never),
  )
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  await click('go~k62')
  await click('lone')
  assert.deepEqual(await p.events(), [
    sees({ kind: 'press', node: 'go', row: 'b', action: 'done' }),
    sees({ kind: 'press', node: 'lone', action: 'done' }),
  ])
})

const links = () => {
  const s = make()
  ok(
    s.apply([
      {
        op: 'add',
        tree: home,
        parent: 'homeroot',
        index: 0,
        node: {
          id: 'lk',
          kind: 'text',
          props: {
            runs: [
              { text: 'one', link: { url: '/next' } },
              { text: ' two', link: { url: 'https://example.com/' } },
            ],
          },
        },
      },
    ] as never),
  )
  return s.snapshot()
}

test('a link click is cancelled and reported once, with the absolute address', async () => {
  await p.load()
  await p.mount()
  await p.send(links())
  await watch('click')
  const where = await href()
  const asked = p.requests.length
  const a = (i: number) => `window.root.querySelectorAll('a[href]')[${i}]`
  await p.page.evaluate(`${a(0)}.click(); ${a(1)}.click()`)
  await p.page.tab()
  await p.page.tab()
  assert.equal(
    await p.page.evaluate(`window.root.activeElement === ${a(1)}`),
    true,
  )
  await p.page.key('Enter', true)
  await p.page.key('Enter', false)
  const goTo = (href: string) => sees({ kind: 'goTo', href })
  assert.deepEqual(await p.events(), [
    goTo('https://product.culm.invalid/next'),
    goTo('https://example.com/'),
    goTo('https://example.com/'),
  ])
  assert.ok((await cancelled()).every(([, c]) => c))
  assert.equal(await href(), where)
  assert.equal(p.requests.length, asked)
})

test('a middle click is cancelled and reported once', async () => {
  await p.load()
  await p.mount()
  await p.send(links())
  assert.equal(
    await p.page.evaluate(
      `window.root.querySelector('a[href]').dispatchEvent(new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true, composed: true }))`,
    ),
    false,
  )
  assert.deepEqual(await p.events(), [
    sees({ kind: 'goTo', href: 'https://product.culm.invalid/next' }),
  ])
})

test('onAction that throws does not let a submit or a link through', async () => {
  const s = make()
  ok(s.apply([formNode([field('note', 'note'), send], 'save')] as never))
  const l = links()
  await p.load()
  await p.page.evaluate(
    `window.addEventListener('error', e => { window.thrown = (window.thrown ?? 0) + 1; e.preventDefault() })`,
  )
  await p.page.evaluate(`{
    const el = document.querySelector('[data-host]')
    window.views.host = window.mountSurface(el, { onAction() { throw new Error('x') } })
    window.root = el.shadowRoot
  }`)
  await p.send(l)
  await watch('click')
  const where = await href()
  const asked = p.requests.length
  await p.page.evaluate(`window.root.querySelector('a[href]').click()`)
  await p.send(s.snapshot())
  await watch('submit')
  await click('send')
  assert.deepEqual(await cancelled(), [['submit', true]])
  assert.equal(await href(), where)
  assert.equal(p.requests.length, asked)
  // the product sees the error, after the cancel
  assert.equal(await p.page.evaluate('window.thrown'), 2)
})

test('onAction may patch the view while it is called', async () => {
  const s = make()
  ok(
    s.apply([
      { ...text('t', 'one') },
      {
        op: 'add',
        tree: home,
        parent: 'homeroot',
        index: 0,
        node: {
          id: 'go',
          kind: 'button',
          props: { label: 'Go' },
          action: act('go'),
        },
      },
    ] as never),
  )
  const first = s.snapshot()
  const next = ok(s.apply([text('t2', 'NEXT')])).patch
  await p.load()
  await p.page.evaluate(`window.next = ${lit(next)}`)
  await p.page.evaluate(`{
    const el = document.querySelector('[data-host]')
    window.returned = []
    window.views.host = window.mountSurface(el, { onAction(e) {
      window.events.push(e)
      window.returned.push(window.views.host.patch(window.next))
    } })
    window.root = el.shadowRoot
  }`)
  await p.send(first)
  await click('go')
  assert.equal((await p.events()).length, 1)
  assert.deepEqual(await p.page.evaluate('window.returned'), [true])
  assert.equal(
    await p.page.evaluate(`window.root.textContent.includes('NEXT')`),
    true,
  )
  await click('go')
  assert.equal((await p.events()).length, 2)
})
const lit = (v: unknown) => `JSON.parse(${JSON.stringify(JSON.stringify(v))})`
