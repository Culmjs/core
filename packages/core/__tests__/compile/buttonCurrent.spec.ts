// Task 1.21: a switch `current` on a button writes aria-current="page" and the button's `current` layer dresses it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { validateSite } from '../../src/index.ts'
import type { Node, SiteDocument } from '../../src/index.ts'
import { READ_SCRIPT } from '../../src/scripts/index.ts'
import { KINDS } from '../../src/document/kinds.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'
import { node, sampleRegistry, siteWith } from '../kit.ts'

const reg = sampleRegistry()
const button = (props: Record<string, unknown>, more: object = {}): Node =>
  ({
    id: 'b',
    kind: 'button',
    name: 'B',
    slot: {},
    props: { label: 'Go', ...props },
    ...more,
  }) as Node
const said = (node: Node) =>
  validateSite(siteWith([node, dialog]), reg)
    .filter(p => p.nodeId === node.id)
    .map(p => p.path)
/** The page holds the button and a dialog named `dlg`, which a command button opens. */
const dialog = {
  id: 'dlg',
  kind: 'box',
  name: 'D',
  slot: {},
  props: { layer: 'dialog' },
  children: [
    {
      id: 'dh',
      kind: 'text',
      name: 'H',
      slot: {},
      props: { level: 'h2', runs: [{ text: 'Hello' }] },
    },
  ],
} as Node
const compiled = (node: Node, mode: 'live' | 'edit' = 'live') => {
  const r = compilePage(siteWith([node, dialog]), 'home', {
    registry: reg,
    mode,
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const CURRENT = 'aria-current="page"'

test('current is a switch prop of a button and a text; the blocks that hold links take auto alone', () => {
  assert.deepEqual(KINDS.button.props.current, {
    type: 'switch',
    or: ['auto'],
  })
  assert.ok(KINDS.text.props.current)
  for (const kind of ['row', 'column', 'box', 'grid', 'list'] as const) {
    assert.deepEqual(KINDS[kind].props.current?.or, ['auto'])
    const holder = (current: unknown) =>
      ({
        ...button({}),
        id: 'h',
        kind,
        props: { current },
        children: [
          {
            ...button({}),
            id: 'in',
            kind: 'box',
            props: {},
            children: [button({})],
          },
        ],
      }) as unknown as Node
    assert.deepEqual(said(holder('auto')), [], kind)
    assert.deepEqual(
      validateSite(siteWith([holder(true)]), reg).map(p => [p.path, p.message]),
      [
        [
          'props.current',
          'A block is not a link: write current "auto" to mark the links inside it.',
        ],
      ],
      kind,
    )
  }
  assert.equal(KINDS.icon.props.current, undefined)
})

test('a button takes current: true or false, and any other value is refused at props.current', () => {
  assert.deepEqual(said(button({ current: true })), [])
  assert.deepEqual(said(button({ current: false })), [])
  for (const current of ['page', 'true', 1, null, {}])
    assert.deepEqual(
      said(button({ current })),
      ['props.current'],
      String(current),
    )
})

test('a linked button that is current writes aria-current="page" on its link, in a live page and in edit', () => {
  for (const mode of ['live', 'edit'] as const) {
    const html = compiled(
      button({ current: true, link: { url: '/a' } }),
      mode,
    ).html
    assert.match(html, new RegExp(`<a [^>]*${CURRENT}`), mode)
  }
})

test('a button with no link and a command button that is current write aria-current="page" too', () => {
  const plain = compiled(button({ current: true })).html
  assert.match(plain, new RegExp(`<button [^>]*${CURRENT}`))
  const cmd = compiled(
    button({ current: true, command: 'show-modal', opens: 'dlg' }),
  ).html
  assert.match(cmd, new RegExp(`<button [^>]*${CURRENT}`))
})

test('a button that is not current, or says current: false, compiles byte for byte as a button with no current', () => {
  for (const more of [
    {},
    { link: { url: '/a' } },
    { command: 'close', opens: 'dlg' },
  ]) {
    const bare = compiled(button(more))
    const off = compiled(button({ ...more, current: false }))
    assert.equal(off.html, bare.html)
    assert.equal(off.css, bare.css)
    assert.ok(!/<[a-z]+ [^>]*aria-current[^>]*>[^<]*Go</.test(bare.html))
  }
})

test("a button's current layer is written for aria-current=page and shows on a current button", () => {
  const r = compiled(
    button(
      { current: true, link: { url: '/a' } },
      { style: { base: { padding: 1 }, current: { padding: 5 } } },
    ),
  )
  assert.match(
    r.css,
    /\.c\d+:where\(\[aria-current="page"\]\)\{[^}]*padding:5px/,
  )
  assert.match(r.html, new RegExp(CURRENT))
})

test('current auto on a block marks its links to the open page, and those to a part of it for the script; no other', () => {
  const run = (words: string, url: string) => ({ text: words, link: { url } })
  const nav = {
    ...button({}),
    id: 'nav',
    kind: 'column',
    props: { current: 'auto' },
    children: [
      { ...button({ label: 'here', link: { page: '/' } }), id: 'b1' },
      { ...button({ label: 'part', link: { url: '#b1' } }), id: 'b2' },
      { ...button({ label: 'top', link: { url: '#top' } }), id: 'b3' },
      {
        ...button({}),
        id: 't',
        kind: 'text',
        style: { base: {}, current: { color: 'brand' } },
        props: {
          level: 'p',
          runs: [
            run('full', '/#b1'),
            run('self', '/'),
            run('out', 'https://x.example/#b1'),
          ],
        },
      },
      {
        ...button({}),
        id: 'card',
        kind: 'row',
        props: { link: { page: '/' } },
        children: [
          {
            ...button({}),
            id: 'ct',
            kind: 'text',
            props: { level: 'p', runs: [{ text: 'card' }] },
          },
        ],
      },
    ],
  } as unknown as Node
  const r = compiled(nav)
  const tag = (words: string) =>
    new RegExp(`<a [^>]*>${words}<`).exec(r.html)![0]
  for (const w of ['here', 'self']) assert.match(tag(w), / aria-current="page"/)
  for (const w of ['part', 'full']) assert.match(tag(w), / data-read[ >]/)
  for (const w of ['top', 'out'])
    assert.doesNotMatch(tag(w), /data-read|aria-current/)
  assert.match(r.html, /<a [^>]*aria-current="page"[^>]*><p/)
  assert.ok(r.scripts[0]!.code!.endsWith(READ_SCRIPT))
  assert.match(
    r.css,
    /\.c\d+:where\(\[aria-current\],:has\(\[aria-current\]\)\)\{color:/,
  )
  const off = compiled({ ...nav, props: {} } as Node)
  assert.doesNotMatch(off.html, / data-read[ >]| aria-current=/)
  assert.ok(!off.scripts.some(s => s.code?.includes(READ_SCRIPT)))
})

test('an address with and without a closing slash is the same page', () => {
  const run = (words: string, url: string) => ({ text: words, link: { url } })
  const doc = siteWith([
    {
      ...button({}),
      id: 't',
      kind: 'text',
      style: {},
      props: {
        level: 'p',
        current: 'auto',
        runs: [
          run('bare', '/guide'),
          run('slash', '/guide/'),
          run('part', '/guide/#t'),
          run('other', '/guides/'),
        ],
      },
    } as unknown as Node,
  ])
  doc.pages[0]!.slug = '/guide'
  const r = compilePage(doc, 'home', { registry: reg, mode: 'live' })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const tag = (words: string) =>
    new RegExp(`<a [^>]*>${words}<`).exec(r.html)![0]
  for (const w of ['bare', 'slash'])
    assert.match(tag(w), / aria-current="page"/)
  assert.match(tag('part'), / data-read[ >]/)
  assert.doesNotMatch(tag('other'), /data-read|aria-current/)
})

test('a surface has no pages, so current auto is refused there', () => {
  const doc = surfaceDoc(
    n('b', 'button', {
      props: { label: 'Go', current: 'auto', link: { url: '/a' } },
    }),
  )
  assert.deepEqual(
    validateSite(doc, surfaceRegistry(), PROFILE).map(p => [p.path, p.message]),
    [
      [
        'props.current',
        'A surface has no pages, so no link in it is the open one: remove current.',
      ],
    ],
  )
})

test('a surface takes current on a button as a site does', () => {
  const doc = surfaceDoc(
    n('b', 'button', {
      props: { label: 'Go', current: true, link: { url: '/a' } },
    }),
  )
  assert.deepEqual(found(doc), [])
  const r = compileSurface(doc, {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.match(JSON.stringify(r.tree), /"aria-current":"page"/)
  const bad = surfaceDoc(
    n('b', 'button', { props: { label: 'Go', current: 'x' } }),
  )
  assert.deepEqual(
    validateSite(bad, surfaceRegistry(), PROFILE).map(p => p.path),
    ['props.current'],
  )
})

test('a tab, a filter button and a scheme button refuse current: true at props.current, in a house sentence', () => {
  const tab = said(
    button(
      { current: true, tabs: 'tab' },
      { on: [{ on: 'click', do: { set: 'tab', to: 'a' } }] },
    ),
  )
  assert.ok(tab.includes('props.current'), 'tab')
  for (const d of [{ filter: 'x' }, { scheme: 'dark' }]) {
    const node = button({ current: true }, { on: [{ on: 'click', do: d }] })
    const msgs = validateSite(siteWith([node, dialog]), reg).filter(
      p => p.path === 'props.current',
    )
    assert.equal(msgs.length, 1, JSON.stringify(d))
    assert.match(
      msgs[0]!.message,
      /^A filter, sort or scheme button is marked while it is pressed, not as the current page: remove current\.$/,
    )
  }
  // the same buttons without current, and current: false, are not refused for it
  const ok = button({}, { on: [{ on: 'click', do: { scheme: 'dark' } }] })
  assert.ok(!said(ok).includes('props.current'))
  const off = button(
    { current: false },
    { on: [{ on: 'click', do: { scheme: 'dark' } }] },
  )
  assert.ok(!said(off).includes('props.current'))
})

test('a surface refuses current on a scheme button, a filter button and a tab as a site does', () => {
  const on = (action: object) => [{ on: 'click', do: action }]
  const cases = [
    [{}, on({ scheme: 'dark' })],
    [{}, on({ filter: 'x' })],
    [{ tabs: 'tab' }, on({ set: 'tab', to: 'a' })],
  ] as const
  for (const [extra, trig] of cases) {
    const doc = surfaceDoc(
      n('b', 'button', {
        props: { label: 'Go', current: true, ...extra },
        on: trig,
      }),
    )
    assert.ok(
      validateSite(doc, surfaceRegistry(), PROFILE).some(
        p => p.nodeId === 'b' && p.path === 'props.current',
      ),
      JSON.stringify(trig),
    )
  }
})

const SCHEME_SAY =
  'A filter, sort or scheme button is marked while it is pressed, not as the current page: remove current.'
const TAB_SAY =
  'A tab is marked by its panel being open, not as the current page: remove current.'
const look = { key: 'look', label: 'L', type: 'choice', options: ['a', 'b'] }
const compOf = (part: Node, variants: object[] = [], more: Node[] = []) =>
  ({
    id: 'c1',
    name: 'C1',
    props: variants.length ? [look] : [],
    variants,
    root: {
      id: 'croot',
      kind: 'column',
      name: 'croot',
      slot: {},
      state: [{ name: 'tab', values: ['a', 'b'], initial: 'a' }],
      children: [part, ...more],
    },
  }) as unknown as SiteDocument['components'][number]
const use = (more: object = {}): Node =>
  ({
    id: 'u',
    kind: 'instance',
    name: 'u',
    slot: {},
    component: 'c1',
    ...more,
  }) as unknown as Node
const schemePart = () =>
  button({}, { on: [{ on: 'click', do: { scheme: 'dark' } }] })
const panel = (id: string, v: string) =>
  ({
    id,
    kind: 'box',
    name: id,
    slot: {},
    props: { tabs: 'panel' },
    style: {
      base: { hidden: true },
      when: [{ state: 'tab', is: v, decl: { hidden: false } }],
    },
  }) as unknown as Node
const tabOf = (id: string, v: string) =>
  button(
    { tabs: 'tab' },
    { id, on: [{ on: 'click', do: { set: 'tab', to: v } }] },
  )
/** A valid tab list: two tabs, `b` and `b2`, and their panels. */
const tabPart = () =>
  ({
    id: 'tl',
    kind: 'row',
    name: 'tl',
    slot: {},
    props: { tabs: 'list' },
    children: [tabOf('b', 'a'), tabOf('b2', 'b')],
  }) as unknown as Node
const tabPanels = () => [panel('p1', 'a'), panel('p2', 'b')]
const currents = (doc: SiteDocument) =>
  validateSite(doc, reg)
    .filter(p => p.path?.endsWith('props.current'))
    .map(p => [p.nodeId, p.path, p.message])

const kinds = (): [Node, string, Node[]][] => [
  [schemePart(), SCHEME_SAY, []],
  [tabPart(), TAB_SAY, tabPanels()],
]

test('a use or a variant cannot make a component part a current tab or pressed button', () => {
  // an override
  for (const [part, say, more] of kinds())
    assert.deepEqual(
      currents(
        siteWith([use({ overrides: { b: { props: { current: true } } } })], {
          components: [compOf(part, [], more)],
        }),
      ),
      [['u', 'parts.b.props.current', say]],
    )
  // a variant patch, checked once over its part
  for (const [part, say, more] of kinds())
    assert.deepEqual(
      currents(
        siteWith([use()], {
          components: [
            compOf(
              part,
              [
                {
                  when: { look: 'b' },
                  patch: { b: { props: { current: true } } },
                },
              ],
              more,
            ),
          ],
        }),
      ),
      [['croot', 'variants.0.patch.b.props.current', say]],
    )
  // a master written with current is said once, not again at the use
  assert.equal(
    currents(
      siteWith([use()], {
        components: [
          compOf(
            button(
              { current: true },
              { on: [{ on: 'click', do: { scheme: 'dark' } }] },
            ),
          ),
        ],
      }),
    ).length,
    1,
  )
  // not refused: current: false, a plain button, a variant that sets current: false
  const okDoc = (o: object, part = schemePart()) =>
    currents(
      siteWith([use({ overrides: { b: { props: o } } })], {
        components: [compOf(part)],
      }),
    )
  assert.deepEqual(okDoc({ current: false }), [])
  assert.deepEqual(okDoc({ current: true }, button({})), [])
})

test('the current layer dresses the chosen one of buttons that say so by themselves', () => {
  const pick = (id: string, act: object): Node => ({
    ...node(id, 'button'),
    props: { label: id },
    on: [{ on: 'click', do: act as never }],
    style: { current: { bg: 'brand' } },
  })
  const css = (children: Node[], more: Partial<Node> = {}) => {
    const d = siteWith([{ ...node('r', 'row', children), ...more }])
    d.values = [{ name: 'plan', type: 'text', initial: 'pro', keep: 'view' }]
    const r = compilePage(d, 'home', { registry: sampleRegistry() })
    assert.ok(r.ok, JSON.stringify(r))
    assert.match(r.html, /aria-pressed="true"/)
    return r.css
  }
  const DRESSED = /aria-pressed="true"\][^{}]*\{[^}]*background/
  assert.match(
    css([pick('a', { set: 'v', to: 'a' }), pick('b', { set: 'v', to: 'b' })], {
      state: [{ name: 'v', values: ['a', 'b'], initial: 'a' }],
    }),
    DRESSED,
  )
  assert.match(
    css([
      pick('a', { value: 'plan', to: 'pro' }),
      pick('b', { value: 'plan', to: 'free' }),
    ]),
    DRESSED,
  )
})
