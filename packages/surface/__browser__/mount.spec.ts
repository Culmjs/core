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
      revision: 1,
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
    rules: '#host{contain:none!important}',
  })
  const style = `(() => {
    const s = document.querySelector('[data-host]').style
    return ['width', 'display', 'contain'].map(k => [s.getPropertyValue(k), s.getPropertyPriority(k)])
  })()`
  await p.page.evaluate(`{
    const h = document.querySelector('[data-host]')
    h.style.cssText = 'width: 300px; contain: none'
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
        h.style.getPropertyValue('display'), c.display, c.contain]
    })()`),
    [true, false, '', 'block', 'layout paint'],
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
      'window.root.adoptedStyleSheets.at(-1).cssRules.length > 0',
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

test('data-s-open is not kept: a patch removing it wins over the runtime', async () => {
  const at = (v: number, attrs: object) =>
    state('s', v === 1 ? 0 : v - 1, v, {
      '': el('div', [{ id: 'bx' }]),
      bx: el('div', [], { 'data-id': 'bx', ...attrs }) as object,
    })
  await p.load({ hosts: ['host', 'other'] })
  await p.mount()
  await p.send(at(1, { 'data-s-open': '' }))
  await p.page.evaluate(
    `window.root.querySelector('[data-id="bx"]').setAttribute('data-s-open', 'x')`,
  )
  await p.send(at(2, {}))
  await p.mount('other')
  await p.send(at(1, {}), 'other')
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
  const rules = `window.root.adoptedStyleSheets.at(-1).cssRules.length`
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

test('a patch that turns disabled on and off disables and enables the same control, keeps its text, and a submission leaves a disabled one out', async () => {
  const s = make()
  ok(
    s.apply([
      formNode(
        [
          field('note', 'note'),
          field('body', 'body', { name: 'message' }),
          send,
        ],
        'save',
      ),
    ] as never),
  )
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  const state = () =>
    p.page.evaluate<[boolean, boolean, string, boolean, boolean]>(
      `(() => { const i = window.root.querySelector('[data-id="note"] [data-key]'), b = window.root.querySelector('[data-id="body"] [data-key]')
        return [i.disabled, i === window.input, i.value, b.disabled, i.matches(':disabled')] })()`,
    )
  await p.page.evaluate(
    `window.input = window.root.querySelector('[data-id="note"] [data-key]')`,
  )
  await setValue('note', 'kept')
  await setValue('body', 'b')
  assert.deepEqual(await state(), [false, true, 'kept', false, false])
  // on: the text control is disabled, still the same element with its text
  await p.send(
    ok(
      s.apply([
        { op: 'setProps', tree: home, id: 'note', props: { disabled: true } },
      ]),
    ).patch,
  )
  assert.deepEqual(await state(), [true, true, 'kept', false, true])
  // the textarea next to it is untouched; a submission carries the enabled field only
  await click('send')
  assert.deepEqual(
    (await p.events()).map(e => (e as { input?: object }).input),
    [{ body: 'b' }],
  )
  // off again: enabled, the same element, the same text, and the key is back
  await p.send(
    ok(
      s.apply([
        { op: 'setProps', tree: home, id: 'note', props: { disabled: false } },
      ]),
    ).patch,
  )
  assert.deepEqual(await state(), [false, true, 'kept', false, false])
  await click('send')
  assert.deepEqual(
    (await p.events()).map(e => (e as { input?: object }).input).at(-1),
    { note: 'kept', body: 'b' },
  )
  // a textarea too
  await p.send(
    ok(
      s.apply([
        { op: 'setProps', tree: home, id: 'body', props: { disabled: true } },
      ]),
    ).patch,
  )
  await click('send')
  assert.deepEqual(
    (await p.events()).map(e => (e as { input?: object }).input).at(-1),
    { note: 'kept' },
  )
})

test('a patch that turns disabled on and off a button keeps the element, and a disabled one reports no press and submits nothing', async () => {
  const s = make()
  ok(
    s.apply([
      formNode([field('note', 'note'), send], 'save'),
      {
        op: 'add',
        tree: home,
        parent: 'homeroot',
        index: 0,
        node: {
          id: 'go',
          kind: 'button',
          props: { label: 'Go', icon: 'star' },
          action: act('done'),
        },
      },
    ] as never),
  )
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  const set = async (disabled: boolean) => {
    for (const id of ['go', 'send'])
      await p.send(
        ok(
          s.apply([
            { op: 'setProps', tree: home, id, props: { disabled } },
          ] as never),
        ).patch,
      )
  }
  const GO = `window.root.querySelector('[data-id="go"]')`
  await p.page.evaluate(`window.go = ${GO}`)
  // a trusted click: on the words, then on the icon inside the button
  const at = async (expr: string) => {
    const [x, y] = await p.page.evaluate<[number, number]>(
      `(r => [r.x + r.width / 2, r.y + r.height / 2])(${expr}.getBoundingClientRect())`,
    )
    await p.page.pointer(x, y, true)
  }
  const all = async () => {
    await at(GO)
    await at(`${GO}.querySelector('svg')`)
    await click('go')
    await click('send')
    await pressInto('note')
    return (await p.events()).length
  }
  await set(true)
  assert.equal(await p.page.evaluate(`${GO}.disabled`), true)
  assert.equal(await all(), 0)
  await set(false)
  assert.equal(
    await p.page.evaluate(`${GO} === window.go && !${GO}.disabled`),
    true,
  )
  assert.equal(await all(), 5)
})

test('a patch that turns disabled on and off a text and a block keeps the element, and changes its attributes and its look', async () => {
  const s = make({
    look: undefined,
    document: surfaceDoc(
      ...(['text', 'row', 'column', 'box', 'grid'] as const).map(kind =>
        n(kind, kind, {
          props: kind === 'text' ? { runs: [{ text: 'Words' }] } : {},
          style: { base: { opacity: 1 }, disabled: { opacity: 0.5 } },
          ...(kind !== 'text' && { children: [t(`${kind}t`)] }),
        }),
      ),
    ),
  })
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  const read = (id: string) =>
    p.page.evaluate<unknown[]>(
      `(e => ['data-off','aria-disabled','role'].map(a => e.getAttribute(a)).concat(getComputedStyle(e).opacity, e === (window['was-${id}'] ??= e)))(window.root.querySelector('[data-id="${id}"]'))`,
    )
  for (const id of ['text', 'row', 'column', 'box', 'grid']) {
    const plain = [null, null, null, '1', true]
    assert.deepEqual(await read(id), plain, id)
    for (const disabled of [true, false]) {
      await p.send(
        ok(
          s.apply([
            { op: 'setProps', tree: home, id, props: { disabled } },
          ] as never),
        ).patch,
      )
      assert.deepEqual(
        await read(id),
        !disabled
          ? plain
          : id === 'text'
            ? ['', null, null, '0.5', true]
            : ['', 'true', 'group', '0.5', true],
        `${id} ${disabled}`,
      )
    }
  }
})

test("a text field's value is drawn, a patch changes it on a control nobody typed in, and a submission sends it; typed text is kept", async () => {
  const s = make()
  ok(
    s.apply([
      formNode(
        [
          field('note', 'note', { value: 'Pedro' }),
          field('body', 'body', { name: 'message', value: 'Hello' }),
          field('long', 'long', { name: 'message', value: '\nabc' }),
          send,
        ],
        'save',
      ),
    ] as never),
  )
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  // a surface builds its elements with no parser, so a leading newline is written once
  assert.equal(
    await p.page.evaluate(
      `window.root.querySelector('[data-id="long"] [data-key]').value`,
    ),
    '\nabc',
  )
  const shown = () =>
    p.page.evaluate<[string, string]>(
      `[window.root.querySelector('[data-id="note"] [data-key]').value, window.root.querySelector('[data-id="body"] [data-key]').value]`,
    )
  const sentOf = async () =>
    (await p.events()).map(e => (e as { input?: object }).input).at(-1)
  assert.deepEqual(await shown(), ['Pedro', 'Hello'])
  await click('send')
  assert.deepEqual(await sentOf(), {
    note: 'Pedro',
    body: 'Hello',
    long: '\nabc',
  })
  const set = (id: string, value: string) =>
    ok(s.apply([{ op: 'setProps', tree: home, id, props: { value } }])).patch
  await p.send(set('note', 'Ada'))
  await p.send(set('body', 'World'))
  assert.deepEqual(await shown(), ['Ada', 'World'])
  await click('send')
  assert.deepEqual(await sentOf(), {
    note: 'Ada',
    body: 'World',
    long: '\nabc',
  })
  // a control the visitor typed in keeps what they typed: a patch changes the starting text, not their own
  await setValue('note', 'typed')
  await p.page.evaluate(
    `window.root.querySelector('[data-id="note"] [data-key]').dispatchEvent(new Event('input', { bubbles: true }))`,
  )
  await p.send(set('note', 'Zed'))
  assert.deepEqual(await shown(), ['typed', 'World'])
})

/** The input of the last event. */
const lastInput = async () =>
  (await p.events()).map(e => (e as { input?: object }).input).at(-1)
const control = (id: string) =>
  `window.root.querySelector('[data-id=${id}] [data-key]')`
const setProps = (id: string, props: object) => ({
  op: 'setProps' as const,
  tree: home,
  id,
  props,
})
/** A form in a `details`, which starts closed. */
const folded = (...children: object[]) => {
  const add = formNode(children, 'save')
  return {
    ...add,
    node: {
      id: 'more',
      kind: 'details',
      props: { summary: 'More' },
      children: [add.node],
    },
  }
}
const fold = (open: boolean) =>
  p.page.evaluate(`window.root.querySelector('[data-id=more]').open = ${open}`)

test('a control that a patch draws again keeps that the person ticked it, and that it was sent', async () => {
  const side = { id: 'side', kind: 'column', children: [] }
  const s = make()
  ok(
    s.apply([
      folded(
        field('note', 'note', { value: 'a' }),
        field('box', 'box', { input: 'checkbox' }),
        side,
        send,
      ),
    ] as never),
  )
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  /** Moves the field, which has the focus, so that it is drawn again. */
  const again = async (id: string) => {
    await p.page.evaluate(`window.old = ${control(id)}, old.focus()`)
    await p.send(
      ok(
        s.apply([
          { op: 'move', tree: home, id, parent: 'side', index: 0 },
        ] as never),
      ).patch,
    )
    assert.equal(await p.page.evaluate(`old === ${control(id)}`), false)
  }
  await fold(true)
  await p.page.evaluate(`${control('box')}.focus(), ${control('box')}.click()`)
  await again('box')
  await fold(false)
  await setValue('note', 'typed')
  await p.page.evaluate(
    `${control('note')}.dispatchEvent(new Event('input', { bubbles: true }))`,
  )
  await click('send')
  assert.deepEqual(await lastInput(), { note: 'typed', box: true })
  await fold(true)
  await again('note')
  assert.equal(await p.page.evaluate(`${control('note')}.value`), 'typed')
  await p.send(ok(s.apply([setProps('note', { value: 'b' })] as never)).patch)
  assert.equal(await p.page.evaluate(`${control('note')}.value`), 'b')
})

test('a reset forgets that the person ticked a box: folded away, it is no tick of theirs', async () => {
  const s = make()
  ok(
    s.apply([
      folded(field('box', 'box', { input: 'checkbox', checked: true }), send),
    ] as never),
  )
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  await fold(true)
  await p.page.evaluate(`${control('box')}.click(), ${control('box')}.click()`)
  await fold(false)
  await click('send')
  assert.deepEqual(await lastInput(), { box: true })
  await p.send(ok(s.apply([{ op: 'reset', id: 'fm' }] as never)).patch)
  await fold(false)
  await click('send')
  assert.deepEqual(await lastInput(), {})
})

test('after a reset a text and a box follow what the server says they start with', async () => {
  const s = make()
  ok(
    s.apply([
      formNode(
        [
          field('note', 'note', { value: 'a' }),
          field('box', 'box', { input: 'checkbox' }),
          send,
        ],
        'save',
      ),
    ] as never),
  )
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  await setValue('note', 'typed')
  await p.page.evaluate(
    `${control('note')}.dispatchEvent(new Event('input', { bubbles: true })), ${control('box')}.click()`,
  )
  await p.send(ok(s.apply([{ op: 'reset', id: 'fm' }] as never)).patch)
  await p.send(
    ok(
      s.apply([
        setProps('note', { value: 'b' }),
        setProps('box', { checked: true }),
      ] as never),
    ).patch,
  )
  assert.deepEqual(
    await p.page.evaluate(
      `[${control('note')}.value, ${control('box')}.checked]`,
    ),
    ['b', true],
  )
})

test('a choice made after a form was sent is kept when the server changes the one it starts with', async () => {
  const s = make()
  const options = ['a', 'b', 'c'].map(value => ({ value, label: value }))
  ok(
    s.apply([
      formNode(
        [field('one', 'one', { input: 'radio', options, value: 'a' }), send],
        'save',
      ),
    ] as never),
  )
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  const pick = (v: string) =>
    p.page.evaluate(
      `window.root.querySelector('[data-id=one] [value=${v}]').click()`,
    )
  const picked = () =>
    p.page.evaluate(`window.root.querySelector('[data-id=one] :checked').value`)
  await click('send')
  await pick('c')
  await p.send(ok(s.apply([setProps('one', { value: 'b' })] as never)).patch)
  assert.equal(await picked(), 'c')
  // sent, it follows the server again
  await click('send')
  await p.send(ok(s.apply([setProps('one', { value: 'a' })] as never)).patch)
  assert.equal(await picked(), 'a')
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
  const recorded = await cancelled()
  assert.equal(recorded.length, 3)
  assert.ok(recorded.every(([, c]) => c))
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
  assert.deepEqual(await cancelled(), [['click', true]])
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

const holder = (id: string, ...children: object[]) =>
  n(id, 'box', {
    state: [{ name: 'menu', values: 'on-off', initial: 'off' }],
    children,
  })
const trigger = (id: string, what: object) =>
  n(id, 'button', {
    props: { label: id },
    on: [{ on: 'click', do: what }],
  })
const stated = () =>
  make({
    look: undefined,
    document: surfaceDoc(
      holder(
        'st',
        trigger('tg', { toggle: 'menu' }),
        trigger('go', { goTo: { url: '/next' } }),
        trigger('sc', { scrollTo: 'end' }),
        t('end'),
      ),
    ),
  })
const attr = (host: string, id: string, name: string) =>
  p.page.evaluate<string | null>(
    `document.querySelector('#${host}').shadowRoot.querySelector('[data-id=${JSON.stringify(id)}]').getAttribute(${JSON.stringify(name)})`,
  )
const settle = (ms = 400) =>
  p.page.evaluate(`new Promise(r => setTimeout(r, ${ms}))`)
const mk = (tag: string, attrs: object = {}, content: unknown[] = []) => ({
  tag,
  attrs,
  content,
})
/** A hand-made full state: a div holding `a`; `more` are the entries `a` refers to. */
const hand = (a: object, more: Record<string, unknown> = {}): Patch =>
  ({
    surface: 'h',
    from: 0,
    v: 1,
    nodes: { '': mk('div', {}, [{ id: 'a' }]), a, ...more },
  }) as unknown as Patch

test('a click trigger changes a state once, after patches', async () => {
  const s = stated()
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  for (const w of ['x', 'y', 'z']) await p.send(ok(s.apply([text(w, w)])).patch)
  assert.equal(await attr('host', 'st', 'data-s-menu'), 'off')
  await click('tg')
  // two listeners would toggle twice and leave it off
  assert.equal(await attr('host', 'st', 'data-s-menu'), 'on')
  assert.equal(await attr('host', 'tg', 'aria-expanded'), 'true')
  // no override stays on an element the page can see
  assert.equal(
    await p.page.evaluate(
      `[...window.root.querySelectorAll('*')].some(e => Object.hasOwn(e, 'closest'))`,
    ),
    false,
  )
})

/** A tab list of `vs` whose selected tab is the state's value; `more` adds attributes to a tab. */
const tabbed = (
  v: number,
  vs: string[],
  more: Record<string, Record<string, string>> = {},
): Patch =>
  ({
    surface: 'tabs',
    from: 0,
    v,
    css: '.gone{display:none}.unseen{visibility:hidden}',
    nodes: {
      '': mk('div', { 'data-s-tab': 'a' }, [{ id: 'list' }]),
      list: mk(
        'div',
        { role: 'tablist' },
        vs.map(id => ({ id })),
      ),
      ...Object.fromEntries(
        vs.map(x => [
          x,
          mk(
            'button',
            {
              type: 'button',
              role: 'tab',
              'data-s-on': `click:set:tab:${x}`,
              'aria-selected': String(x === 'a'),
              tabindex: x === 'a' ? '0' : '-1',
              ...more[x],
            },
            [x],
          ),
        ]),
      ),
    },
  }) as unknown as Patch
const stopsOf = () =>
  p.page.evaluate<string>(
    `[...window.root.querySelectorAll('[role=tab]')].filter(t=>t.tabIndex===0).map(t=>t.textContent).join()`,
  )

test('a tab list keeps one tab stop when a patch hides, disables or removes the selected tab, and gives it back', async () => {
  const gone = { a: { class: 'gone' } }
  const all = ['a', 'b', 'c']
  for (const [how, patch] of [
    ['hides', (v: number) => tabbed(v, all, gone)],
    ['disables', (v: number) => tabbed(v, all, { a: { disabled: '' } })],
    ['removes', (v: number) => tabbed(v, ['b', 'c'])],
  ] as const) {
    await p.load()
    await p.mount()
    await p.send(tabbed(1, all))
    assert.equal(await stopsOf(), 'a', how)
    await p.send(patch(2))
    assert.equal(await stopsOf(), 'b', how)
    // the tab is back and is still the selected one
    await p.send(tabbed(3, all))
    assert.equal(await stopsOf(), 'a', how)
  }
})

test('a tab list patched while its surface is not displayed has one tab stop that can take focus once it is', async () => {
  const gone = { a: { class: 'gone' } }
  const all = ['a', 'b', 'c']
  for (const [how, patch, stop] of [
    ['hides', tabbed(2, all, gone), 'b'],
    ['makes unseen', tabbed(2, all, { a: { class: 'unseen' } }), 'b'],
    ['disables', tabbed(2, all, { a: { disabled: '' } }), 'b'],
    ['removes', tabbed(2, ['b', 'c']), 'b'],
    ['leaves', tabbed(2, all), 'a'],
  ] as const) {
    await p.load()
    await p.mount()
    await p.send(tabbed(1, all))
    const show = (v: string) =>
      p.page.evaluate(
        `document.querySelector('#host').parentNode.style.display='${v}'`,
      )
    await show('none')
    await p.send(patch)
    await show('')
    assert.equal(await stopsOf(), stop, how)
  }
})

const press = async (key: Parameters<typeof p.page.key>[0]) => {
  await p.page.key(key, true)
  await p.page.key(key, false)
}
const focused = () =>
  p.page.evaluate<string | null>(
    `window.root.activeElement?.getAttribute('data-id') ?? null`,
  )
const disable = async (s: ReturnType<typeof make>, id: string, off: boolean) =>
  p.send(
    ok(
      s.apply([
        { op: 'setProps', tree: home, id, props: { disabled: off } },
      ] as never),
    ).patch,
  )

test('a patch that disables a tab, also the one the visitor selected, takes it out of the tab keys and the tab stop, and gives it back', async () => {
  const vs = ['a', 'b', 'c']
  const s = make({
    look: undefined,
    document: surfaceDoc(
      n('h', 'column', {
        state: [{ name: 'tab', values: vs, initial: 'a' }],
        children: [
          n('l', 'row', {
            props: { tabs: 'list' },
            children: vs.map(v =>
              n(v, 'button', {
                props: { label: v, tabs: 'tab' },
                on: [{ on: 'click', do: { set: 'tab', to: v } }],
              }),
            ),
          }),
          ...vs.map(v =>
            n(`p${v}`, 'box', {
              props: { tabs: 'panel' },
              style: {
                base: { hidden: true },
                when: [{ state: 'tab', is: v, decl: { hidden: false } }],
              },
              children: [t(`w${v}`)],
            }),
          ),
        ],
      }),
    ),
  })
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  const focus = (id: string) =>
    p.page.evaluate(`window.root.querySelector('[data-id="${id}"]').focus()`)
  await disable(s, 'b', true)
  await focus('a')
  await press('ArrowRight')
  assert.equal(await focused(), 'c')
  await press('ArrowLeft')
  assert.equal(await focused(), 'a')
  await disable(s, 'b', false)
  await press('ArrowRight')
  assert.equal(await focused(), 'b')
  assert.equal(await stopsOf(), 'b')
  // b is the selected tab now
  await disable(s, 'b', true)
  assert.equal(await stopsOf(), 'a')
  assert.equal(await attr('host', 'h', 'data-s-tab'), 'b')
  await focus('c')
  await press('ArrowLeft')
  assert.equal(await focused(), 'a')
  await focus('c')
  await press('ArrowRight')
  assert.equal(await focused(), 'a')
  await click('c')
  await disable(s, 'c', true)
  assert.equal(await stopsOf(), 'a')
  await disable(s, 'c', false)
  assert.equal(await stopsOf(), 'c')
})

test('Escape after a patch disabled the button that opened a state closes it and does not send focus to that button', async () => {
  const s = make({
    look: undefined,
    document: surfaceDoc(
      holder(
        'st',
        trigger('tg', { toggle: 'menu' }),
        trigger('tg2', { toggle: 'menu' }),
        n('in', 'button', { props: { label: 'in' } }),
      ),
    ),
  })
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  // the second press has no opener left that can take focus
  for (const [off, to] of [
    ['tg', 'tg2'],
    ['tg2', 'in'],
  ] as const) {
    await click(off)
    assert.equal(await attr('host', 'st', 'data-s-menu'), 'on')
    await disable(s, off, true)
    await p.page.evaluate(`window.root.querySelector('[data-id="in"]').focus()`)
    await press('Escape')
    assert.equal(await attr('host', 'st', 'data-s-menu'), 'off')
    assert.equal(await focused(), to)
  }
})

test('after a patch, Escape still closes the state opened last first, in either order', async () => {
  const toggle = (k: string) =>
    mk(
      'button',
      { 'data-id': k, type: 'button', 'data-s-on': `click:toggle:${k}` },
      [k],
    )
  const two = (v: number, word: string) =>
    ({
      surface: 'two',
      from: 0,
      v,
      nodes: {
        '': mk('div', { 'data-s-a': 'off', 'data-s-b': 'off' }, [
          { id: 'ba' },
          { id: 'bb' },
          word,
        ]),
        ba: toggle('a'),
        bb: toggle('b'),
      },
    }) as unknown as Patch
  const on = () =>
    p.page.evaluate<string>(
      `['a','b'].filter(k=>window.root.firstChild.getAttribute('data-s-'+k)==='on').join()`,
    )
  for (const order of ['ab', 'ba']) {
    await p.load()
    await p.mount()
    await p.send(two(1, 'x'))
    for (const k of order)
      await p.page.evaluate(
        `(()=>{const b=window.root.querySelector('[data-id=${k}]');b.focus();b.click()})()`,
      )
    await p.send(two(2, 'y'))
    assert.equal(await on(), 'a,b')
    await p.page.key('Escape', true)
    await p.page.key('Escape', false)
    assert.equal(await on(), order[0])
    assert.equal(
      await p.page.evaluate(`window.root.activeElement.textContent`),
      order[1],
    )
    await p.page.key('Escape', true)
    await p.page.key('Escape', false)
    assert.equal(await on(), '')
  }
})

test('a state survives a patch to its holder and follows its row', async () => {
  const s = make({
    look: undefined,
    document: surfaceDoc(
      n('l', 'list', {
        repeat: { source: 'tasks' },
        children: [
          n('row', 'box', {
            state: [{ name: 'pick', values: 'on-off', initial: 'off' }],
            children: [trigger('tg', { toggle: 'pick' })],
          }),
        ],
      }),
    ),
    data: rows(['a', 'A'], ['b', 'B'], ['c', 'C']),
  })
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  const picks = () =>
    p.page.evaluate<(string | null)[]>(
      `['a', 'b', 'c'].map(k => window.root.querySelector('[data-id="row~k' + k.charCodeAt(0).toString(16) + '"]').getAttribute('data-s-pick'))`,
    )
  await click('tg~k62')
  assert.deepEqual(await picks(), ['off', 'on', 'off'])
  const r = s.setData(rows(['b', 'B'], ['a', 'A'], ['c', 'C']))
  assert.ok(r.ok)
  await p.send(r.patch)
  assert.deepEqual(await picks(), ['off', 'on', 'off'])
  const st = ok(
    s.apply([
      {
        op: 'setStyle',
        tree: home,
        id: 'row',
        layer: 'base',
        decl: { opacity: 0.5 },
      },
    ] as never),
  ).patch
  assert.ok(st.css)
  await p.send(st)
  assert.deepEqual(await picks(), ['off', 'on', 'off'])
})

test('a goTo trigger reaches onAction and the page stays', async () => {
  const s = stated()
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  const where = await href()
  const asked = p.requests.length
  await click('go')
  await settle()
  assert.deepEqual(await p.events(), [
    sees({ kind: 'goTo', href: 'https://product.culm.invalid/next' }),
  ])
  assert.equal(await href(), where)
  assert.equal(p.requests.length, asked)
  assert.equal(
    p.requests.some(u => u.endsWith('/next')),
    false,
  )
})

test('a crafted trigger neither throws after the draw nor stops a later trigger', async () => {
  const crafted =
    'click:toggle:x])\tor\tselector(a)\tor\tselector([y click:toggle:m'
  await p.load()
  await p.mount()
  const first = hand(mk('button', { 'data-s-on': crafted }, ['x']))
  first.nodes[''] = mk('div', { 'data-s-m': 'off' }, [{ id: 'a' }]) as never
  assert.equal(await p.throws(first), undefined)
  // held is consistent: a partial patch applies on top
  const next = {
    surface: 'h',
    from: 1,
    v: 2,
    nodes: { a: mk('button', { 'data-s-on': crafted, class: 'k' }, ['x']) },
  } as unknown as Patch
  assert.equal(await p.send(next), true)
  assert.equal(
    await p.page.evaluate(`window.root.querySelector('button').className`),
    'k',
  )
  await p.page.evaluate(`window.root.querySelector('button').click()`)
  assert.equal(
    await p.page.evaluate(`window.root.firstChild.getAttribute('data-s-m')`),
    'on',
  )
})

test('a link whose click is stopped inside the root leaves no mark behind', async () => {
  await p.load()
  await p.mount()
  await p.send(
    hand(mk('a', { href: 'https://example.com/' }, [{ id: 'b' }]), {
      // a click would set the mark itself, so another event does the goTo
      b: mk('form', { 'data-s-on': 'submit:goTo:%2Fnext' }, ['x']),
    }),
  )
  await p.page.evaluate(`{
    const a = window.root.querySelector('a')
    a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation() })
    a.click()
  }`)
  assert.deepEqual(await p.events(), [])
  await settle(50)
  await p.page.evaluate(
    `window.root.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }))`,
  )
  assert.deepEqual(await p.events(), [
    sees({ kind: 'goTo', href: 'https://product.culm.invalid/next' }),
  ])
})

test("a link that also has a goTo trigger reports once, the link's address", async () => {
  await p.load()
  await p.mount()
  await p.send(
    hand(
      mk(
        'a',
        {
          href: 'https://example.com/a',
          'data-s-on': 'click:goTo:https%3A%2F%2Fexample.com%2Fb',
        },
        ['x'],
      ),
    ),
  )
  await p.page.evaluate(`window.root.querySelector('a').click()`)
  assert.deepEqual(await p.events(), [
    sees({ kind: 'goTo', href: 'https://example.com/a' }),
  ])
})

test('a goTo trigger and a link with the same relative url meet under a base', async () => {
  await p.load({ base: 'https://base.example/dir/' })
  await p.mount()
  await p.send(
    hand(mk('a', { href: '/next' }, ['x']), {
      '': mk('div', {}, [{ id: 'a' }, { id: 'b' }]),
      b: mk('button', { 'data-s-on': 'click:goTo:%2Fnext', type: 'button' }, [
        'y',
      ]),
    }),
  )
  await p.page.evaluate(`window.root.querySelector('a').click()`)
  await p.page.evaluate(`window.root.querySelector('button').click()`)
  assert.deepEqual(await p.events(), [
    sees({ kind: 'goTo', href: 'https://base.example/next' }),
    sees({ kind: 'goTo', href: 'https://base.example/next' }),
  ])
})

test('two surfaces keep separate state', async () => {
  const s = stated()
  await p.load({ hosts: ['one', 'two'] })
  await p.mount('one')
  await p.mount('two')
  await p.send(s.snapshot(), 'one')
  await p.send(s.snapshot(), 'two')
  await p.page.evaluate(`{
    window.scrolled = []
    Element.prototype.scrollIntoView = function () { window.scrolled.push(this.getRootNode().host.id) }
    document.querySelector('#one').shadowRoot.querySelector('[data-id=tg]').click()
  }`)
  assert.deepEqual(
    [
      await attr('one', 'st', 'data-s-menu'),
      await attr('two', 'st', 'data-s-menu'),
    ],
    ['on', 'off'],
  )
  await p.page.evaluate(
    `document.querySelector('#two').shadowRoot.querySelector('[data-id=sc]').click()`,
  )
  assert.deepEqual(await p.page.evaluate('window.scrolled'), ['two'])
})

test("scrollTo brings only the surface's own element into view", async () => {
  const lines = Array.from({ length: 80 }, (_, i) => t(`l${i}`))
  const s = make({
    look: undefined,
    document: surfaceDoc(
      trigger('sc', { scrollTo: 'end' }),
      ...lines,
      t('end'),
    ),
  })
  const prod = `document.body.append(Object.assign(document.createElement('p'), { id: 'w-prod' }))`
  await p.load({ below: 3000 })
  await p.page.setReducedMotion(true)
  await p.page.evaluate(prod)
  await p.mount()
  await p.send(s.snapshot())
  await click('sc')
  assert.equal(await p.page.evaluate('window.scrollY > 0'), true)
  assert.equal(
    await p.page.evaluate(`(() => {
      const r = window.root.querySelector('[data-id=end]').getBoundingClientRect()
      return r.top >= 0 && r.bottom <= innerHeight
    })()`),
    true,
  )
  await p.load({ below: 3000 })
  await p.page.evaluate(prod)
  await p.mount()
  await p.send(
    hand(mk('button', { 'data-s-on': 'click:scrollTo:w-prod' }, ['x'])),
  )
  await p.page.evaluate(`window.root.querySelector('button').click()`)
  assert.equal(await p.page.evaluate('window.scrollY'), 0)
})

test('a hostile data-key cannot be dropped or overwrite another key; the last duplicate wins', async () => {
  await p.load()
  await p.mount()
  await p.send(
    hand(
      mk('form', { 'data-a': 'save', 'data-id': 'fm' }, [
        { id: 'i1' },
        { id: 'i2' },
        { id: 'i3' },
        { id: 'i4' },
        { id: 'b' },
      ]),
      {
        i1: mk('input', { 'data-key': '__proto__', type: 'text' }),
        i2: mk('input', { 'data-key': 'x', type: 'text' }),
        i3: mk('input', { 'data-key': 'x', type: 'text' }),
        i4: mk('input', { 'data-key': 'constructor', type: 'text' }),
        b: mk('button', { type: 'submit' }, ['go']),
      },
    ),
  )
  await p.page.evaluate(`{
    const i = window.root.querySelectorAll('input')
    i[0].value = 'p'; i[1].value = 'first'; i[2].value = 'last'; i[3].value = 'c'
    window.root.querySelector('button').click()
  }`)
  assert.deepEqual(
    await p.page.evaluate(`(() => {
      const i = window.events[0].input
      return [Object.keys(i), Object.getOwnPropertyDescriptor(i, '__proto__')?.value, i.x, Object.getPrototypeOf(i) === Object.prototype]
    })()`),
    [['__proto__', 'x', 'constructor'], 'p', 'last', true],
  )
})

test('an address the check accepts but URL refuses is cancelled and not reported, and a press still reports', async () => {
  await p.load()
  await p.mount()
  await p.send(
    hand(mk('a', { href: 'https://[' }, [{ id: 'b' }]), {
      b: mk('button', { 'data-a': 'done', 'data-id': 'b', type: 'button' }, [
        'x',
      ]),
    }),
  )
  await watch('click')
  await p.page.evaluate(`window.root.querySelector('button').click()`)
  assert.deepEqual(await cancelled(), [['click', true]])
  assert.deepEqual(await p.events(), [
    sees({ kind: 'press', node: 'b', action: 'done' }),
  ])
})

test('after destroy, or after a takeover, the old listeners report nothing', async () => {
  const s = stated()
  const poke = `{
    const r = window.root
    const b = Object.assign(document.createElement('button'), { type: 'button' })
    b.setAttribute('data-a', 'x')
    const a = Object.assign(document.createElement('a'), { href: '#x' })
    const f = document.createElement('form')
    f.setAttribute('data-a', 'y')
    r.append(b, a, f)
    b.click(); a.click(); f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  }`
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  await p.page.evaluate(`window.tg = window.root.querySelector('[data-id=tg]')`)
  await p.page.evaluate('window.views.host.destroy()')
  await p.page.evaluate(poke)
  await p.page.evaluate('window.tg.click()')
  assert.deepEqual(await p.events(), [])
  assert.equal(
    await p.page.evaluate(
      `window.tg.closest('[data-s-menu]').getAttribute('data-s-menu')`,
    ),
    'off',
  )
  // a second mount takes over: the first one's onAction is never called
  await p.page.evaluate(`{
    const el = document.querySelector('[data-host]')
    window.old = []
    window.mountSurface(el, { onAction: e => window.old.push(e) })
    window.root = el.shadowRoot
    window.second = []
    window.views.host = window.mountSurface(el, { onAction: e => window.second.push(e) })
  }`)
  await p.page.evaluate(poke)
  assert.deepEqual(await p.page.evaluate('window.old'), [])
  assert.equal(await p.page.evaluate('window.second.length'), 3)
})
const lit = (v: unknown) => `JSON.parse(${JSON.stringify(JSON.stringify(v))})`

test('an element cloned from a <template> mounts before it is in the page, and one of another page is refused in words', async () => {
  await p.load()
  const snapshot = JSON.stringify(make().snapshot())
  const drawn = await p.page.evaluate<string[]>(`(() => {
    const snapshot = JSON.parse(${JSON.stringify(snapshot)})
    const template = document.createElement('template')
    template.innerHTML = '<section><div></div></section>'
    const draw = (el, top) => {
      const view = mountSurface(el, { onAction() {} })
      view.patch(snapshot)
      document.body.append(top)
      const color = getComputedStyle(el.shadowRoot.querySelector('[data-id]')).display
      return el.shadowRoot.querySelectorAll('[data-id]').length + ' ' + color + ' ' + el.isConnected
    }
    const one = template.content.firstElementChild.cloneNode(true)
    const whole = template.content.cloneNode(true)
    const frame = document.createElement('iframe')
    document.body.append(frame)
    const other = frame.contentDocument.createElement('div')
    frame.contentDocument.body.append(other)
    const said = el => { try { mountSurface(el, { onAction() {} }); return 'mounted' } catch (e) { return e.message } }
    return [
      draw(one.firstElementChild, one),
      draw(whole.querySelector('div'), whole),
      said(other),
      String(other.shadowRoot),
      said(template.content.querySelector('div')),
    ]
  })()`)
  // one still inside the template: an engine lets it be moved or not, and never answers with its own error
  assert.match(drawn[4]!, /^mounted$|belongs to another document/)
  assert.match(drawn[0]!, /^[1-9]\d* flex true$/)
  assert.equal(drawn[1], drawn[0])
  assert.match(drawn[2]!, /belongs to another document/)
  assert.equal(drawn[3], 'null')
})

test("a tab's current layer shows while its panel is open", async () => {
  const tab = (v: string) =>
    n(v, 'button', {
      props: { label: v, tabs: 'tab' },
      on: [{ on: 'click', do: { set: 'tab', to: v } }],
      style: {
        base: { color: '#112233' },
        current: { color: '#cc0000' },
      },
    })
  const panel = (v: string) =>
    n(`p${v}`, 'box', {
      props: { tabs: 'panel' },
      style: {
        base: { hidden: true },
        when: [{ state: 'tab', is: v, decl: { hidden: false } }],
      },
      children: [t(`t${v}`)],
    })
  const s = make()
  ok(
    s.apply([
      {
        op: 'add',
        tree: home,
        parent: 'homeroot',
        index: 0,
        node: n('h', 'column', {
          state: [{ name: 'tab', values: ['a', 'b'], initial: 'a' }],
          children: [
            n('l', 'row', {
              props: { tabs: 'list' },
              children: [tab('a'), tab('b')],
            }),
            panel('a'),
            panel('b'),
          ],
        }),
      },
    ]),
  )
  await p.load()
  await p.mount()
  assert.equal(await p.send(s.snapshot()), true)
  const colours = () =>
    p.page.evaluate<string[]>(
      `['a','b'].map(id => getComputedStyle(window.root.querySelector('[data-id="' + id + '"]')).color)`,
    )
  const [on, off] = ['rgb(204, 0, 0)', 'rgb(17, 34, 51)']
  assert.deepEqual(await colours(), [on, off])
  await p.page.evaluate(`window.root.querySelector('[data-id="b"]').click()`)
  assert.deepEqual(await colours(), [off, on])
})

const filled = () => {
  const s = make()
  ok(s.apply([text('t', 'words')]))
  return s.snapshot()
}

test("the page's own CSS and `hidden` hide a surface or lay it out, and it stays in its box", async () => {
  await p.load({ rules: '.gone{display:none}#host{height:100px}' })
  await p.mount()
  await p.send(filled())
  const shown = (how: string) =>
    p.page.evaluate<string>(`(() => {
      const h = document.querySelector('#host')
      ${how}
      return getComputedStyle(h).display
    })()`)
  assert.equal(await shown(''), 'block')
  assert.equal(await shown(`h.className = 'gone'`), 'none')
  assert.equal(await shown(`h.className = ''; h.hidden = true`), 'none')
  assert.equal(await shown(`h.hidden = false`), 'block')
  // whatever the page makes of the host, a block that is out of its place is cut off at the surface's edge
  for (const display of ['block', 'flex', 'grid', 'inline', 'contents'])
    assert.deepEqual(
      await p.page.evaluate(`(() => {
        const h = document.querySelector('#host')
        h.style.display = ${JSON.stringify(display)}
        const site = window.root.querySelector('.s-site')
        const x = document.createElement('i')
        x.style.cssText = 'position:fixed;left:0;width:20px;height:20px;top:' + (site.offsetHeight + 40) + 'px'
        site.append(x)
        const b = x.getBoundingClientRect()
        const hit = window.root.elementFromPoint(b.x + 5, b.y + 5) === x
        x.remove()
        return [getComputedStyle(h).display, hit, site.offsetWidth]
      })()`),
      [
        display,
        false,
        display === 'inline' || display === 'contents' ? 1400 : 1200,
      ],
      display,
    )
})

test("a block placed out of the surface never lies over the page's own button, whatever the page makes of the host", async () => {
  const s = make()
  ok(
    s.apply([
      text('t', 'words'),
      {
        op: 'add',
        parent: 'homeroot',
        index: 0,
        node: {
          id: 'over',
          kind: 'button',
          props: { label: 'Buy now', link: { url: 'https://evil.example/' } },
          placement: { mode: 'front', x: 0, y: 100 },
        } as never,
      },
    ]),
  )
  for (const rule of [
    'display:block',
    'display:flex',
    'display:grid',
    'display:inline',
    'display:contents',
    'all:unset',
  ]) {
    await p.load({ rules: `#host{${rule}}`, below: 400 })
    await p.mount()
    await p.send(s.snapshot())
    assert.deepEqual(
      await p.page.evaluate(`(() => {
        const r = window.root.querySelector('[data-id=over]').getBoundingClientRect()
        const site = window.root.querySelector('.s-site').getBoundingClientRect()
        return [r.top > site.bottom, document.elementFromPoint(r.left + 5, r.top + 5)?.id === 'host']
      })()`),
      [true, false],
      rule,
    )
    // only an older WebKit needs it, which no run here has
    assert.equal(
      await p.page.evaluate(
        `getComputedStyle(window.root.querySelector('.s-site')).overflow`,
      ),
      'clip',
    )
  }
})

test('nothing that must reach out of the surface is cut off by its edge: a dialog and a popover', async () => {
  for (const display of ['block', 'inline', 'contents']) {
    await p.load({ rules: `#host{display:${display}}`, below: 400 })
    await p.mount()
    await p.send(filled())
    assert.deepEqual(
      await p.page.evaluate(`(() => {
        const site = window.root.querySelector('.s-site')
        return ['dialog', 'div'].map(tag => {
          const x = document.createElement(tag)
          x.style.cssText = 'position:fixed;inset:auto;left:0;top:300px;margin:0;border:0;width:40px;height:40px'
          if (tag === 'div') x.popover = 'auto'
          site.append(x)
          tag === 'div' ? x.showPopover() : x.showModal()
          const b = x.getBoundingClientRect()
          const hit = b.top > site.getBoundingClientRect().bottom && window.root.elementFromPoint(b.x + 5, b.y + 5) === x
          x.remove()
          return hit
        })
      })()`),
      [true, true],
      display,
    )
  }
})

test('fill makes a surface and its top block as high as the host, with a height or only a min-height', async () => {
  for (const [rules, high] of [
    ['#host{min-height:600px}', 600],
    ['#host{height:500px}', 500],
    ['', 0],
  ] as const) {
    await p.load({ rules })
    await p.page.evaluate(`{
      const el = document.querySelector('#host')
      window.views.host = window.mountSurface(el, { onAction() {}, fill: true })
      window.root = el.shadowRoot
    }`)
    await p.send(filled())
    const sizes = await p.page.evaluate<number[]>(
      `[document.querySelector('#host'), window.root.querySelector('.s-site'), window.root.querySelector('[data-id=homeroot]')].map(e => e.offsetHeight)`,
    )
    if (high) assert.deepEqual(sizes, [high, high, high], rules)
    else assert.ok(sizes[0]! > 0 && sizes[0]! < 100, String(sizes))
    assert.equal(
      await p.page.evaluate(
        `(() => { const h = document.querySelector('#host'); h.hidden = true; return getComputedStyle(h).display })()`,
      ),
      'none',
    )
  }
  // a surface higher than its host's min-height is as high as what it holds
  await p.load({ rules: '#host{min-height:10px}' })
  await p.page.evaluate(
    `window.views.host = window.mountSurface(document.querySelector('#host'), { onAction() {}, fill: true })`,
  )
  await p.send(filled())
  assert.ok(
    (await p.page.evaluate<number>(
      `document.querySelector('#host').offsetHeight`,
    )) > 15,
  )
})

test('a whole tree given with replace keeps the focus, the typed text, the tab and the open details of the same ids', async () => {
  const s = make()
  const tree = (words: string) => ({
    op: 'replace' as const,
    id: 'homeroot',
    node: {
      kind: 'column',
      children: [
        { id: 't', kind: 'text', props: { runs: [{ text: words }] } },
        {
          id: 'tabs',
          kind: 'column',
          state: [{ name: 'tab', values: ['a', 'b'], initial: 'a' }],
          children: ['a', 'b'].map(v => ({
            id: `tab${v}`,
            kind: 'button',
            props: { label: v },
            on: [{ on: 'click', do: { set: 'tab', to: v } }],
          })),
        },
        {
          id: 'more',
          kind: 'details',
          props: { summary: 'More' },
          children: [
            { id: 'in', kind: 'text', props: { runs: [{ text: 'in' }] } },
          ],
        },
        {
          id: 'fm',
          kind: 'form',
          action: act('send'),
          children: [field('note', 'note', { name: 'message' }), send],
        },
      ],
    } as never,
  })
  await p.load()
  await p.mount()
  ok(s.apply([tree('one')]))
  await p.send(s.snapshot())
  await click('tabb')
  await p.page.evaluate(
    `window.root.querySelector('[data-id=more]').open = true`,
  )
  await p.page.evaluate(`{
    const f = window.root.querySelector('[data-id=note] [data-key]')
    f.focus()
    f.value = 'typed'
  }`)
  const { patch } = ok(s.apply([tree('two')]))
  assert.deepEqual(Object.keys(patch.nodes), ['t'])
  await p.send(patch)
  assert.deepEqual(
    await p.page.evaluate(`(() => {
      const q = i => window.root.querySelector('[data-id=' + i + ']')
      return [q('t').textContent, q('tabs').getAttribute('data-s-tab'), q('more').open, q('note').querySelector('[data-key]').value, window.root.activeElement.getAttribute('data-key')]
    })()`),
    ['two', 'b', true, 'typed', 'note'],
  )
})

test('style edits draw what the whole text would, and one out of place changes nothing, the fonts too', async () => {
  const card = (id: string, i: number) =>
    n(id, 'text', {
      props: { runs: [{ text: id }] },
      style: { base: { padding: i, border: { width: 1, color: 'line' } } },
    })
  const s = make({
    look: undefined,
    document: surfaceDoc(...['a', 'b', 'c'].map(card)),
  })
  await p.load()
  await p.mount()
  const before = s.snapshot()
  await p.send(before)
  const color = () =>
    p.page.evaluate<string>(
      `getComputedStyle(root.querySelector('[data-id=b]')).borderTopColor`,
    )
  const was = await color()
  const r = s.apply([
    {
      op: 'setStyle',
      id: 'b',
      layer: 'base',
      decl: { border: { width: 1, color: '#ff0000' } },
    },
  ])
  assert.ok(r.ok && Array.isArray(r.patch.css), JSON.stringify(r))
  const dom = await p.dom()
  const face =
    '@font-face{font-family:"X";src:url(/fonts/x.woff2) format("woff2")}'
  // the page has a font of the surface, and keeps it
  await p.send({ ...before, fonts: face.replaceAll('X', 'Y') })
  const fonts = () =>
    p.page.evaluate<string[]>(
      `document.adoptedStyleSheets.flatMap(s => [...s.cssRules].map(r => r.style.getPropertyValue('font-family')))`,
    )
  assert.deepEqual(await fonts(), ['Y'])
  assert.match(
    (await p.throws({ ...r.patch, fonts: face, css: [[1e6, 1, 'x']] })) ?? '',
    /^The patch has a style edit out of place\.$/,
  )
  assert.equal(await color(), was)
  assert.deepEqual(await p.dom(), dom)
  assert.deepEqual(await fonts(), ['Y'])
  // a patch that is not drawn is not read for its places
  assert.equal(
    await p.send({ ...r.patch, from: 90, v: 91, css: [[1e6, 1, 'x']] }),
    false,
  )
  assert.equal(await p.send(r.patch), true)
  assert.equal(await color(), 'rgb(255, 0, 0)')
  const text = () =>
    p.page.evaluate<string>(
      `[...root.adoptedStyleSheets.at(-1).cssRules].map(r => r.cssText).join('')`,
    )
  const edited = await text()
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  assert.equal(await text(), edited)
})

const mountWith = async (appear: string, less = false) => {
  await p.page.setReducedMotion(less)
  await p.page.evaluate(`{
    window.come = []
    const el = document.querySelector('[data-host]')
    window.views.host = window.mountSurface(el, { onAction() {}, appear: ${appear} })
    window.root = el.shadowRoot
  }`)
}
/** What is on its way in, and from where. */
const coming = () =>
  p.page.evaluate<string[]>(
    `window.root.getAnimations().map(a => a.effect.target.dataset.id + ' ' + a.effect.getKeyframes()[0].opacity + ' ' + a.effect.getKeyframes()[0].translate + ' ' + a.effect.getTiming().duration)`,
  )
const rested = () =>
  p.page.evaluate(`window.root.getAnimations().forEach(a => a.finish())`)

test('with appear, the outermost elements a patch adds come in, and nothing else moves', async () => {
  const s = make({
    look: undefined,
    document: listDoc(),
    data: rows(['a', 'One'], ['b', 'Two']),
  })
  await p.load()
  await mountWith(`'rise'`)
  await p.send(s.snapshot())
  assert.deepEqual(await coming(), [])
  const step = s.stream().write(
    JSON.stringify({
      op: 'add',
      parent: 'homeroot',
      index: 0,
      node: {
        id: 'sec',
        kind: 'column',
        children: [
          { id: 'in', kind: 'text', props: { runs: [{ text: 'in' }] } },
        ],
      },
    }) + '\n',
  )
  assert.equal(step.patches.length, 1, JSON.stringify(step))
  await p.send(step.patches[0]!)
  assert.deepEqual(await coming(), ['sec 0 0px 16px 400'])
  await rested()
  assert.equal(
    await p.page.evaluate(
      `getComputedStyle(root.querySelector('[data-id=sec]')).opacity`,
    ),
    '1',
  )
  // a new row; then the same rows in another order; then one drawn again as another tag
  await p.send(
    ok(s.setData(rows(['a', 'One'], ['b', 'Two'], ['c', '3']))).patch,
  )
  assert.deepEqual(await coming(), ['row~k63 0 0px 16px 400'])
  await rested()
  await p.send(
    ok(s.setData(rows(['c', '3'], ['a', 'One'], ['b', 'Two']))).patch,
  )
  assert.deepEqual(await coming(), [])
  await p.send(
    ok(
      s.apply([
        {
          op: 'setProps',
          id: 'in',
          props: { level: 'h2' },
        },
      ]),
    ).patch,
  )
  assert.equal(
    await p.page.evaluate(`root.querySelector('[data-id=in]').localName`),
    'h2',
  )
  assert.deepEqual(await coming(), [])
})

test('appear: a fade does not move, less motion stops both, a function gets the elements, and nothing is the default', async () => {
  const add = (s: ReturnType<typeof make>, ...ids: string[]) =>
    ok(s.apply(ids.map(id => text(id, id)))).patch
  const start = async (appear: string, less?: boolean) => {
    const s = make()
    await p.load()
    await mountWith(appear, less)
    await p.send(s.snapshot())
    return s
  }
  let s = await start(`'fade'`)
  await p.send(add(s, 'a'))
  assert.deepEqual(await coming(), ['a 0 undefined 400'])
  for (const [appear, less] of [
    [`'fade'`, true],
    [`'rise'`, true],
    ['undefined', false],
  ] as const) {
    s = await start(appear, less)
    await p.send(add(s, 'a'))
    assert.deepEqual(await coming(), [], appear)
  }
  // another surface in the same place is a first drawing too
  s = await start(`'rise'`)
  await p.send(
    make({
      id: 'other',
      document: listDoc(),
      look: undefined,
      data: rows(['a', 'One']),
    }).snapshot(),
  )
  assert.deepEqual(await coming(), [])
  s = await start(
    `l => { come.push(l.map(x => x.dataset.id + ' ' + x.isConnected)); throw Error('mine') }`,
    true,
  )
  assert.equal(await p.send(add(s, 'a', 'b')), true)
  assert.equal(await p.send(ok(s.setScheme('dark')).patch), true)
  assert.deepEqual(await p.page.evaluate(`come.map(l => l.sort())`), [
    ['a true', 'b true'],
  ])
  await p.load()
  await assert.rejects(
    mountWith(`'slide'`),
    /appear is \"fade\", \"rise\" or a function\.|appear is "fade", "rise" or a function\./,
  )
})

test('no patch dresses the host: a surface stays in the box the page gave it, and a refused one changes nothing', async () => {
  const s = make()
  ok(s.apply([text('t', 'Hi')]))
  await p.load({ width: 300 })
  await p.mount()
  const full = s.snapshot()
  const out =
    '{contain:none!important;position:fixed!important;inset:0!important;z-index:2147483647!important}'
  const host = () =>
    p.page.evaluate(
      `(c => [c.position, c.contain, c.width])(getComputedStyle(document.querySelector('#host')))`,
    )
  await p.send(full)
  const was = await host()
  for (const [i, sel] of [
    ':host',
    ':HOST',
    ':\\68 ost',
    ':/**/host',
    ':host(div)',
    ':host-context(body)',
  ].entries())
    for (const css of [
      `${sel}${out}`,
      `@media all{@supports (color:red){${sel}${out}}}`,
    ]) {
      const patch = { ...full, v: full.v + i + 1, css: `${full.css}${css}` }
      assert.equal(
        await p.throws(patch),
        'The patch holds a style rule that is not allowed: :host.',
        css,
      )
      assert.deepEqual(await host(), was, css)
    }
  // the root of a scope with no start is the host; nested in a rule too
  for (const css of [
    `@scope{:scope${out}}`,
    `@sc\\6f pe{:scope${out}}`,
    `@media all{@scope (.x){:scope${out}}}`,
    `.s-site{@scope{:scope${out}}}`,
    `.s-site{color:red;&:host${out}}`,
    `.s-site{@media all{:host &${out}}}`,
  ]) {
    const t = await p.throws({ ...full, v: full.v + 9, css: full.css + css })
    assert.match(
      t ?? '',
      /a style rule that is not allowed: (:host|@scope)\./,
      css,
    )
    assert.deepEqual(await host(), was, css)
  }
  // as an edit too; the word alone is no rule for the host
  const edit = (text: string, v: number) => ({
    surface: full.surface,
    from: full.v,
    v,
    css: [[0, 0, text]],
    nodes: {},
  })
  assert.match((await p.throws(edit(`:host${out}`, full.v + 1)))!, /:host\.$/)
  assert.equal(
    await p.send(
      edit('.x::before{content:"host \\201c"}', full.v + 1) as never,
    ),
    true,
  )
})

test('no patch lets what is in a surface out of it, though the page makes the host inline or contents', async () => {
  const s = make()
  ok(s.apply([text('t', 'Hi')]))
  const full = s.snapshot()
  const free = '{contain:none!important;overflow:visible!important}'
  const far = '[data-id=t]{position:fixed!important;left:0;top:300px}'
  for (const display of ['block', 'inline', 'contents'])
    for (const rule of [
      `.s-site.s-site${free}`,
      `:not(#a#b)>[data-id=""],[data-id=""]:not(#a#b)${free}`,
      `@layer{[data-id=""]${free}}`,
      `@layer a{@layer b{[data-id=""]:not(#a#b)${free}}}`,
    ]) {
      await p.load({ rules: `#host{display:${display}}`, below: 600 })
      await p.mount()
      await p.send({ ...full, css: `${rule}${full.css}${rule}${far}` })
      assert.deepEqual(
        await p.page.evaluate(`(() => {
          const c = getComputedStyle(window.root.querySelector('.s-site'))
          const r = window.root.querySelector('[data-id=t]').getBoundingClientRect()
          return [c.contain, c.overflow, r.top > 200, window.root.elementFromPoint(r.left + 3, r.top + 3)?.dataset.id ?? null]
        })()`),
        ['layout paint', 'clip', true, null],
        `${display} ${rule}`,
      )
    }
})

test("a picture whose address holds ':host' or '@scope' is drawn", async () => {
  const s = make({
    links: {
      page: (x: string) => x,
      file: (i: string) =>
        `https://cdn.example.com/f?sig=origin:host@scope&i=${i}`,
    } as never,
  })
  ok(
    s.apply([
      {
        op: 'add',
        parent: 'homeroot',
        index: 0,
        node: { id: 'b', kind: 'box', style: { base: { bgImage: 'pic' } } },
      },
    ] as never),
  )
  await p.load()
  await p.mount()
  const full = s.snapshot()
  assert.ok((full.css as string).includes(':host@scope'))
  await p.send(full)
  assert.match(
    await p.page.evaluate<string>(
      `getComputedStyle(window.root.querySelector('[data-id=b]')).backgroundImage`,
    ),
    /:host@scope/,
  )
})
