// CUJ 9 and the security table: a surface made in Node, drawn by the mount in Chrome, with the page around it hostile.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { compileSurface, type SurfaceOp } from '@culmjs/core'
import {
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../../core/__tests__/surfaceKit.ts'
import {
  everything,
  fullState,
  home,
  HOSTILE_PATCHES,
  listDoc,
  make,
  P,
  rows,
  text,
} from '../__tests__/kit.ts'
import type { Patch } from '../src/index.ts'
import { openProduct, type Product } from './fixtures/page.ts'
import {
  HOSTILE,
  names,
  PROPERTIES,
  richDoc,
  ROWS,
  unequal,
  VALUES,
} from './fixtures/rich.ts'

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
// a task after the dispatch, and a page that is leaving answers no evaluation: wait in Node
const settle = (ms = 300) => new Promise(r => setTimeout(r, ms))
const q = (id: string, inner = '') =>
  `window.root.querySelector('[data-id=${JSON.stringify(id)}]${inner}')`
const click = (id: string) => p.page.evaluate(`${q(id)}.click()`)
const href = () => p.page.evaluate<string>('location.href')
const act = (name: string) => ({ name, description: name })
const enter = async () => {
  await p.page.key('Enter', true)
  await p.page.key('Enter', false)
}
/** Types in the field of `id`, caret at 3, as a person would leave it. */
const type = (id: string, v: string) =>
  p.page.evaluate(`{
    const i = ${q(id, ' [data-key]')}
    i.focus()
    i.value = ${JSON.stringify(v)}
    i.setSelectionRange(3, 3)
  }`)
const typed = (id: string) =>
  p.page.evaluate<[string, boolean, number]>(`(() => {
    const i = ${q(id, ' [data-key]')}
    return [i.value, window.root.activeElement === i, i.selectionStart]
  })()`)

const blockOps = [
  {
    op: 'insertBlock',
    tree: home,
    parent: 'homeroot',
    index: 0,
    block: 'note',
    look: 'default',
    id: 'b',
  },
  {
    op: 'setBlockSetting',
    tree: home,
    id: 'b',
    key: 'heading',
    value: 'Hello',
  },
] as SurfaceOp[]
const note = (profile = P) => make({ profile }).apply(blockOps)
const batch1 = (): SurfaceOp[] => [
  ...blockOps,
  {
    op: 'add',
    tree: home,
    parent: 'homeroot',
    index: 0,
    node: {
      id: 'fm',
      kind: 'form',
      action: act('save'),
      children: [
        {
          id: 'note',
          kind: 'field',
          props: { name: 'name', label: 'Note', key: 'note' },
        },
        { id: 'send', kind: 'button', props: { label: 'Send' } },
      ],
    },
  },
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
]
const invalid = (): SurfaceOp[] => [
  text('z', 'Z'),
  { op: 'setText', tree: home, id: 'nope', text: 'x' } as SurfaceOp,
]

/** The three batches of CUJ 9 on `s`, drawn as they come, with typing between the first and the third. */
async function journey(host = 'host') {
  const s = make()
  await p.mount(host)
  await p.send(s.snapshot(), host)
  const one = ok(s.apply(batch1()))
  await p.send(one.patch, host)
  return { s, one }
}

test('CUJ 9: three batches, one refused, with typing between', async () => {
  await p.load()
  const { s } = await journey()
  const rootText = () => p.page.evaluate<string>('window.root.textContent')
  assert.match(await rootText(), /Hello/)
  assert.doesNotMatch(await rootText(), /Write something here\./)

  await type('note', 'typed')
  const drawn = await p.dom()
  const asked = p.requests.length
  const bad = s.apply(invalid())
  assert.equal(bad.ok, false)
  const problem = !bad.ok && bad.problems[0]!
  assert.equal(problem.op, 1)
  assert.equal(problem.code, 'INVALID_OPERATION')
  // nothing came of it: no patch to send, and the page is as it was
  assert.deepEqual(await p.dom(), drawn)
  assert.equal(p.requests.length, asked)
  assert.deepEqual(await typed('note'), ['typed', true, 3])

  await p.send(ok(s.apply([text('u', 'Unrelated')])).patch)
  assert.deepEqual(await typed('note'), ['typed', true, 3])
  assert.match(await rootText(), /Unrelated/)

  const refused = note({ ...P, blocks: [] })
  assert.equal(refused.ok, false)
  const v = !refused.ok && refused.problems[0]!
  assert.deepEqual(
    [v.code, v.rule, v.nodeId],
    ['POLICY_VIOLATION', 'surface.block', 'b'],
  )
})

test('CUJ 9: a submission and a press reach onAction', async () => {
  await p.load()
  await journey()
  await type('note', 'typed')
  await click('send')
  await click('go')
  assert.deepEqual(await p.events(), [
    {
      host: 'host',
      kind: 'submit',
      node: 'fm',
      action: 'save',
      input: { note: 'typed' },
    },
    { host: 'host', kind: 'press', node: 'go', action: 'go' },
  ])
})

test('CUJ 9: a link reaches onAction and the page stays; a form with no action goes nowhere', async () => {
  const s = make()
  ok(
    s.apply([
      {
        op: 'add',
        tree: home,
        parent: 'homeroot',
        index: 0,
        node: {
          id: 'plain',
          kind: 'form',
          children: [
            {
              id: 'only',
              kind: 'field',
              props: { name: 'name', label: 'Only', key: 'only' },
            },
          ],
        },
      },
      {
        op: 'add',
        tree: home,
        parent: 'homeroot',
        index: 0,
        node: {
          id: 'lk',
          kind: 'text',
          props: { runs: [{ text: 'go', link: { url: '/next' } }] },
        },
      },
    ] as SurfaceOp[]),
  )
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  const where = await href()
  const asked = p.requests.length
  await p.page.tab()
  assert.equal(
    await p.page.evaluate(
      `window.root.activeElement === window.root.querySelector('a[href]')`,
    ),
    true,
  )
  await enter()
  await settle()
  assert.deepEqual(await p.events(), [
    { host: 'host', kind: 'goTo', href: 'https://product.culm.invalid/next' },
  ])
  assert.equal(await href(), where)
  assert.equal(p.requests.length, asked)

  await p.page.evaluate(`{
    const i = ${q('only', ' [data-key]')}
    i.focus()
    i.value = 'x'
  }`)
  await enter()
  await settle()
  assert.equal((await p.events()).length, 1)
  assert.equal(await href(), where)
  assert.equal(p.requests.length, asked)
})

/** Inline style of the host as [name, value, priority], and the sheet counts. */
const pageState = () =>
  p.page.evaluate<unknown>(`(() => {
    const h = document.querySelector('[data-host]')
    return {
      local: JSON.stringify(localStorage),
      session: JSON.stringify(sessionStorage),
      cookie: document.cookie,
      sheets: document.styleSheets.length,
      adopted: document.adoptedStyleSheets.length,
      inline: [...h.style].map(k => [k, h.style.getPropertyValue(k), h.style.getPropertyPriority(k)]),
    }
  })()`)

test('CUJ 9 and security: the page storage and styles are untouched', async () => {
  await p.load()
  await p.page.evaluate(`{
    localStorage.a = '1'
    sessionStorage.b = '2'
    document.cookie = 'c=1'
    document.querySelector('[data-host]').style.cssText = 'width: 300px; contain: none; color: red !important'
  }`)
  const before = (await pageState()) as Record<string, unknown> & {
    inline: [string, string, string][]
    adopted: number
  }
  const s = make({
    look: undefined,
    document: (() => {
      const d = surfaceDoc()
      d.fonts.push('cat:inter')
      return d
    })(),
    fontBase: '/fonts/',
  })
  await p.mount()
  await p.send(s.snapshot())
  await p.send(
    ok(
      s.apply([
        ...batch1(),
        text('t', 'Hi', { style: { base: { font: 'cat:inter' } } }),
      ]),
    ).patch,
  )
  await type('note', 'typed')
  await click('go')
  await click('send')
  await p.send(ok(s.apply([text('u', 'U')])).patch)

  const during = (await pageState()) as typeof before & Record<string, unknown>
  for (const k of ['local', 'session', 'cookie', 'sheets'])
    assert.equal(during[k], before[k as 'adopted'], k)
  assert.equal(during.adopted, before.adopted + 1)
  assert.equal(
    await p.page.evaluate(
      `(() => { const r = document.adoptedStyleSheets.at(-1).cssRules
        return r.length > 0 && [...r].every(x => x instanceof CSSFontFaceRule) })()`,
    ),
    true,
  )
  const keep = (rows: [string, string, string][]) =>
    rows.filter(([k]) => k !== 'contain')
  assert.deepEqual(keep(during.inline), keep(before.inline))
  assert.deepEqual(
    during.inline.filter(([k]) => k === 'display' || k === 'contain'),
    [['contain', 'layout paint', 'important']],
  )

  await p.page.evaluate('window.views.host.destroy()')
  assert.deepEqual(await pageState(), before)
})

test('CUJ 9: a second mount given snapshot() shows the same surface', async () => {
  await p.load({ hosts: ['one', 'two'] })
  const { s } = await journey('one')
  await p.send(ok(s.apply([text('u', 'Unrelated')])).patch, 'one')
  await p.send(ok(s.apply([text('v', 'More')])).patch, 'one')
  await p.mount('two')
  assert.equal(await p.send(s.snapshot(), 'two'), true)
  const one = await p.dom('one')
  assert.ok(JSON.stringify(one).length > 500)
  assert.deepEqual(await p.dom('two'), one)
})

test('CUJ 9: a surface restored from state() and the same rows draws the same, keeping typed text', async () => {
  const data = rows(['a', 'A'], ['b', 'B'])
  const a = make({ look: undefined, document: listDoc(), data })
  ok(
    a.apply([
      {
        op: 'add',
        tree: home,
        parent: 'row',
        index: 0,
        node: {
          id: 'rf',
          kind: 'form',
          children: [
            {
              id: 'f',
              kind: 'field',
              props: { name: 'name', label: 'Note', key: 'note' },
            },
          ],
        },
      },
    ] as SurfaceOp[]),
  )
  await p.load({ hosts: ['one', 'two'] })
  await p.mount('one')
  await p.send(a.snapshot(), 'one')
  await type('f~k62', 'typed')

  const { document, revision } = a.state()
  const b = make({ look: undefined, document, revision, data, id: undefined })
  assert.notEqual(b.snapshot().surface, a.snapshot().surface)
  assert.equal(await p.send(b.snapshot(), 'one'), true)
  assert.deepEqual(await typed('f~k62'), ['typed', true, 3])

  await p.mount('two')
  await p.send(a.snapshot(), 'two')
  assert.deepEqual(await p.dom('one'), await p.dom('two'))
})

const PAGE = /^(\/page\d+|\/mount\.js|\/f\/[^/]+|\/fonts\/.+)$/

test('CUJ 9 and security: hostile values load only what links.file returned, and nothing escapes the host', async () => {
  const { doc, options } = everything()
  const c = ok(compileSurface(doc, options))
  const assets = new Set(
    [
      ...JSON.stringify(doc).matchAll(/"(?:assetId|poster|file)":"([^"]+)"/g),
    ].map(m => m[1]),
  )
  assert.ok(assets.size >= 2)
  await p.load({
    width: 300,
    rules: '#parent{position:absolute;left:100px;top:100px}#host{height:200px}',
  })
  await p.page.setViewport(800, 600)
  await p.mount()
  await p.send(fullState(c))
  await settle(500)
  const asked = p.requests.map(u =>
    u.replace('https://product.culm.invalid', ''),
  )
  assert.ok(asked.some(u => u.startsWith('/f/')))
  assert.deepEqual(
    asked.filter(u => !PAGE.test(u)),
    [],
  )
  for (const u of asked)
    if (u.startsWith('/f/')) assert.ok(assets.has(u.slice(3)), u)

  // containment: a plain surface, then hand-made elements that try to leave the host
  const view = (v: number, extra: object = {}, more: unknown[] = []) =>
    ({
      surface: 'h',
      from: v - 1,
      v,
      nodes: {
        '': { tag: 'div', attrs: {}, content: [{ id: 'a' }, ...more] },
        a: { tag: 'p', attrs: {}, content: ['x'] },
        ...extra,
      },
    }) as unknown as Patch
  // placed by the patch's own CSS: it takes no style attribute
  const div = (id: string) => ({
    tag: 'div',
    attrs: { 'data-id': id },
    content: [],
  })
  await p.send(view(1))
  // the host's own box is covered by a page element, so the whole window is the strips around it; one capture of the window, because clipped captures were not stable
  await p.page.evaluate(`{
    const o = document.createElement('div')
    o.style.cssText = 'position:absolute;left:100px;top:100px;width:300px;height:200px;background:#fff;z-index:99'
    document.body.append(o)
  }`)
  const shoot = async () => {
    await settle(100)
    return Buffer.from(await p.page.screenshot())
  }
  const before = await shoot()
  assert.ok(before.equals(await shoot()), 'twice')
  const bad = [
    'position:fixed;inset:0;background:red',
    'position:absolute;top:-90px;left:-90px;width:50px;height:50px;background:red',
    'box-shadow:0 0 0 999px red',
  ]
  assert.equal(
    await p.send({
      ...view(2, { x0: div('x0'), x1: div('x1'), x2: div('x2') }, [
        { id: 'x0' },
        { id: 'x1' },
        { id: 'x2' },
      ]),
      from: 0,
      css: bad.map((d, i) => `[data-id=x${i}]{${d}}`).join(''),
    }),
    true,
  )
  assert.deepEqual(
    await p.page.evaluate(
      `['x0', 'x1', 'x2'].map(i => getComputedStyle(window.root.querySelector('[data-id=' + i + ']')).position)`,
    ),
    ['fixed', 'absolute', 'static'],
  )
  assert.ok(before.equals(await shoot()), 'after')
  for (const [x, y] of [
    [400, 50],
    [50, 200],
    [600, 200],
    [400, 450],
  ])
    assert.equal(
      await p.page.evaluate(
        `document.elementFromPoint(${x}, ${y}) === document.querySelector('[data-host]')`,
      ),
      false,
    )
  // the control: with the containment of the host and of the root off, the same elements do reach the strips
  await p.page.evaluate(`{
    document.querySelector('[data-host]').style.setProperty('contain', 'none', 'important')
    window.root.adoptedStyleSheets = window.root.adoptedStyleSheets.slice(1)
  }`)
  assert.ok(!before.equals(await shoot()))
})

test('security: injected markup and script are refused', async () => {
  const s = make()
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  const before = await p.dom()
  for (const h of HOSTILE_PATCHES) {
    assert.match((await p.throws(h.patch)) ?? '', h.reason, h.name)
    assert.deepEqual(await p.dom(), before, h.name)
  }
  const evil = '<img src=x onerror=alert(1)>'
  await p.send(ok(s.apply([text('t', evil)])).patch)
  await settle(200)
  assert.deepEqual(
    await p.page.evaluate(`(() => {
      const t = ${q('t')}
      return [window.root.querySelector('img'), t.childNodes.length, t.firstChild.nodeType, t.firstChild.data]
    })()`),
    [null, 1, 3, evil],
  )
  assert.equal(
    p.requests.some(u => u.endsWith('/x')),
    false,
  )
  assert.deepEqual(p.page.errors, [])
})

const rich = () =>
  fullState(
    ok(
      compileSurface(richDoc(), {
        registry: surfaceRegistry(),
        profile: PROFILE,
        data: ROWS,
      }),
    ),
  )
const read = async (state: Patch, o: Parameters<Product['load']>[0] = {}) => {
  await p.load(o)
  await p.mount()
  await p.send(state)
}

test("the product page's inherited styles and variables change no computed value, through the mount", async () => {
  const state = rich()
  const css = state.css as string
  const reset = css.slice(0, css.indexOf('}') + 1)
  assert.match(reset, /^:where\(\.s-site\)\{all:initial;/)
  const named = names(reset, /;(--[\w-]+):initial/g)
  assert.ok(named.length, 'the reset names no variable')
  const html = JSON.stringify(state.nodes)
  const used = names(css + html, /var\(\s*(--[\w-]+)/g)
  const variables = [...new Set([...named, ...used])]
  const all = [...HOSTILE, ...variables.map(v => `${v}:13px`)]
  const rules = `body,#parent{${all.join(';')}}#host{${all.map(d => `${d}!important`).join(';')}}`
  const values = () =>
    p.page.evaluate<Record<string, string>>(VALUES(variables))

  await read(state)
  const blank = await values()
  assert.ok(Object.keys(blank).length > 5000, 'too little was read')

  await read(state, { rules })
  assert.deepEqual(
    await p.page.evaluate(`(() => {
      const h = getComputedStyle(document.getElementById('host'))
      return [h.letterSpacing, h.color, h.cursor, h.getPropertyValue(${JSON.stringify(variables[0])})]
    })()`),
    ['7px', 'rgb(200, 0, 0)', 'wait', '13px'],
    'the hostile rules are in force',
  )
  const hosted = await values()
  assert.deepEqual(
    unequal(blank, hosted).map(k => `${k}: ${blank[k]} != ${hosted[k]}`),
    [],
  )

  await read(state, { dir: 'rtl' })
  assert.equal(
    await p.page.evaluate(
      'document.documentElement.dir + getComputedStyle(document.body).direction',
    ),
    'rtlrtl',
  )
  assert.deepEqual(unequal(blank, await values()), [])

  // the controls: with less of the surface's own css, the product's values do come through
  const through = async (less: string, o: Parameters<Product['load']>[0]) => {
    await read({ ...state, css: less }, {})
    const plain = await values()
    await read({ ...state, css: less }, o)
    const leaked = unequal(plain, await values())
    return (end: string) => leaked.some(k => k.endsWith(` ${end}`))
  }
  const noReset = await through(css.slice(reset.length), { rules })
  for (const prop of PROPERTIES.filter(x => x !== 'color'))
    assert.ok(noReset(prop), `${prop} does not come through without the reset`)
  assert.ok(named.some(noReset), 'no named variable comes through')
  assert.ok((await through('', { rules }))('color'), 'color: no css at all')
  assert.ok(
    (await through(css.slice(reset.length), { dir: 'rtl' }))('direction'),
    'direction does not come through without the reset',
  )
})

test('a hidden parent hides the surface, through the mount', async () => {
  const state = rich()
  const seen = () =>
    p.page.evaluate<string[]>(
      `['title', 'send', 'note'].map(id => getComputedStyle(window.root.querySelector('[data-id="' + id + '"]')).visibility)`,
    )
  await read(state)
  assert.deepEqual(await seen(), ['visible', 'visible', 'visible'])
  await read(state, { rules: '#parent{visibility:hidden}' })
  assert.deepEqual(await seen(), ['hidden', 'hidden', 'hidden'])
})

test("a surface in a narrow panel is drawn in its profile's layout", async () => {
  const doc = () =>
    surfaceDoc(
      n('grid', 'grid', {
        props: { cols: 3, phoneCols: 1 },
        children: ['c1', 'c2', 'c3'].map(id =>
          n(id, 'text', { props: { runs: [{ text: id }] } }),
        ),
      }),
    )
  const ys = async (layout: 'desktop' | 'phone') => {
    const s = make({
      look: undefined,
      document: doc(),
      profile: { ...P, layout },
    })
    await p.load({ width: 390 })
    await p.mount()
    await p.send(s.snapshot())
    return p.page.evaluate<number[]>(
      `['c1', 'c2', 'c3'].map(id => window.root.querySelector('[data-id="' + id + '"]').getBoundingClientRect().y)`,
    )
  }
  const desktop = await ys('desktop')
  assert.equal(new Set(desktop).size, 1)
  // the control: the phone layout in the same panel stacks them
  assert.equal(new Set(await ys('phone')).size, 3)
})
