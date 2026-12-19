// What a layer writes beside its declarations (the lines of a divide, a button's label alignment, a divider's one edge) in a `when`, an `atWidth` and a `has` entry: each draws what the same decl draws on the base layer.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import type { Decl, Node, Style } from '../src/index.ts'
import { node, text } from '../__tests__/kit.ts'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../tools/src/measure/browser.ts'
import { box, css, hover, openDoc } from './openDoc.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const line = (id: string, words = id) => text(id, words)
/** The block under a sized container that starts the state `s` on, after a text that a `has` entry finds. */
const page = (block: Node): Node[] => [
  {
    ...node('q', 'column', [line('first'), block]),
    style: { base: { queryWidth: true } },
    state: [{ name: 's', values: 'on-off', initial: 'on' }],
  },
]
const ways: Record<string, (d: Decl) => Style> = {
  has: decl => ({ has: [{ before: 'text', decl }] }),
  when: decl => ({ when: [{ state: 's', is: 'on', decl }] }),
  atWidth: decl => ({ atWidth: [{ min: 400, decl }] }),
}
/** Computed values and places of `el` and its children, as one text. */
const LOOK = (el: string) =>
  `(() => { const e = ${el}; return JSON.stringify([e, ...e.children].map(x => { const c = getComputedStyle(x), b = x.getBoundingClientRect(); return [${[
    'display',
    'flexDirection',
    'flexWrap',
    'justifyContent',
    'borderTopWidth',
    'borderRightWidth',
    'borderBottomWidth',
    'borderLeftWidth',
    'scrollSnapAlign',
  ]
    .map(k => `c.${k}`)
    .join(',')}, b.x, b.y, b.width, b.height] })) })()`
const second = (p: Page) =>
  css(p, `document.querySelectorAll('p')[2]`, [
    'borderTopWidth',
    'borderLeftWidth',
  ])
const TOP = { borderTopWidth: '1px', borderLeftWidth: '0px' }
const START = { borderTopWidth: '0px', borderLeftWidth: '1px' }

const items = () => [line('one'), line('two', 'two words'), line('three')]
const rows = () => [
  node('l1', 'column', [line('one')]),
  node('l2', 'column', [line('two', 'two longer words')]),
]
const px = (n: number) => ({ n, unit: 'px' as const })
const PARENT = `document.querySelectorAll('p')[1].parentElement`
const cases: {
  name: string
  block: Node
  base?: Decl
  decl: Decl
  el: string
  centre?: true
}[] = [
  {
    name: 'the lines of a divided column that becomes a row',
    block: { ...node('b', 'column', items()), props: { divide: true } },
    decl: { direction: 'row' },
    el: PARENT,
  },
  {
    name: 'the lines of a divided row that becomes a column',
    block: { ...node('b', 'row', items()), props: { divide: true } },
    decl: { direction: 'column' },
    el: PARENT,
  },
  {
    name: "a button's label alignment",
    block: { ...node('b', 'button'), props: { label: 'go' } },
    base: { width: px(300), textAlign: 'center' },
    decl: { textAlign: 'end' },
    el: `document.querySelector('button')`,
  },
  {
    name: "a divider's border",
    block: node('b', 'divider'),
    base: { border: { width: 1, color: 'line' } },
    decl: { border: { width: 4, color: 'ink' } },
    el: `document.querySelector('hr')`,
  },
  {
    name: 'a menu that scrolls sideways',
    block: node('b', 'menu'),
    decl: { overflow: 'scroll-x' },
    el: `document.querySelector('nav')`,
  },
  {
    name: 'a list aligned as one block',
    block: node('b', 'list', rows()),
    decl: { align: 'center' },
    el: `document.querySelector('ul')`,
  },
  {
    name: 'an aligned list that stretches its rows again',
    block: node('b', 'list', rows()),
    base: { align: 'center' },
    decl: { align: 'stretch' },
    el: `document.querySelector('ul')`,
  },
  {
    name: 'an aligned list it shows',
    block: node('b', 'list', rows()),
    base: { align: 'center', hidden: true },
    decl: { hidden: false },
    el: `document.querySelector('ul')`,
  },
  {
    name: 'a code line as wide as its words',
    block: {
      ...node('b', 'text'),
      props: { level: 'code', runs: [{ text: 'const a = 1' }] },
    },
    decl: { width: 'fit' },
    el: `document.querySelector('pre')`,
    centre: true,
  },
  {
    name: 'the stops of a row that snaps',
    block: node('b', 'row', items()),
    decl: { snap: true, overflow: 'scroll-x' },
    el: PARENT,
  },
]

for (const c of cases)
  test(`${c.name}: a has, a when and an atWidth entry draw what the base layer draws`, async () => {
    const look = async (style: Style) => {
      let out = ''
      await openDoc(
        browser,
        page({ ...c.block, style }),
        c.centre ? { centre: true } : {},
        async p => void (out = await p.evaluate<string>(LOOK(c.el))),
      )
      return out
    }
    const want = await look({ base: { ...c.base, ...c.decl } })
    assert.notEqual(await look(c.base ? { base: c.base } : {}), want)
    const got: Record<string, string> = {}
    for (const [way, style] of Object.entries(ways))
      got[way] = await look({
        ...(c.base ? { base: c.base } : {}),
        ...style(c.decl),
      })
    assert.deepEqual(got, { has: want, when: want, atWidth: want })
  })

test('a width layer that turns a divided block draws the line on the side it has there, and only that one', async () => {
  const block: Node = {
    ...node('b', 'column', items()),
    props: { divide: true },
    style: { md: { direction: 'row' }, phone: { direction: 'column' } },
  }
  for (const [width, want] of [
    [1000, TOP],
    [700, START],
    [500, TOP],
  ] as const)
    await openDoc(browser, page(block), { width }, async p =>
      assert.deepEqual(await second(p), want, `${width}`),
    )
})

test('a width layer still wins over an entry that turns a divided block, its lines too', async () => {
  for (const way of ['when', 'atWidth'] as const) {
    const block: Node = {
      ...node('b', 'column', items()),
      props: { divide: true },
      style: {
        ...ways[way]!({ direction: 'row' }),
        phone: { direction: 'column' },
      },
    }
    for (const [width, want] of [
      [1000, START],
      [500, TOP],
    ] as const)
      await openDoc(browser, page(block), { width }, async p =>
        assert.deepEqual(await second(p), want, `${way} ${width}`),
      )
  }
})

test('a list an entry aligns keeps that alignment on a tablet and a phone, and a width layer that stretches it wins over the entry', async () => {
  const UL = `document.querySelector('ul')`
  for (const way of ['when', 'atWidth'] as const)
    for (const [width, phone, want] of [
      [1000, false, 'grid'],
      [500, false, 'grid'],
      [1000, true, 'grid'],
      [500, true, 'flex'],
    ] as const) {
      const block: Node = {
        ...node('b', 'list', rows()),
        style: {
          ...ways[way]!({ align: 'center' }),
          ...(phone ? { phone: { align: 'stretch' } } : {}),
        },
      }
      await openDoc(browser, page(block), { width }, async p =>
        assert.equal(
          (await css(p, UL, ['display'])).display,
          want,
          `${way} ${width} ${phone}`,
        ),
      )
      // the list the base aligns, stretched by the entry, is not aligned again by a width layer that says nothing
      const back: Node = {
        ...node('b', 'list', rows()),
        style: {
          base: { align: 'center' },
          ...ways[way]!({ align: 'stretch' }),
        },
      }
      await openDoc(browser, page(back), { width }, async p =>
        assert.equal((await css(p, UL, ['display'])).display, 'flex'),
      )
    }
})

test('two atWidth entries that both hold move and scale the block together', async () => {
  const block: Node = {
    ...node('b', 'box', [line('in')]),
    style: {
      atWidth: [
        { min: 400, decl: { move: { x: px(10), y: px(0) } } },
        { min: 700, decl: { scale: 2 } },
      ],
    },
  }
  await openDoc(browser, page(block), {}, async p =>
    assert.equal(
      (
        await css(p, `document.querySelectorAll('p')[1].parentElement`, [
          'transform',
        ])
      ).transform,
      'matrix(2, 0, 0, 2, 10, 0)',
    ),
  )
})

test('a row stacks on a phone unless phone, sm, md or an atWidth entry that holds sets its direction; tablet alone does not count', async () => {
  const row = { direction: 'row' } as const
  const column = { direction: 'column' } as const
  for (const [name, style, want] of [
    ['nothing', {}, 'column'],
    ['tablet', { tablet: row }, 'column'],
    ['sm', { sm: row }, 'row'],
    ['md', { md: row }, 'row'],
    ['sm over md', { md: row, sm: column }, 'column'],
    ['phone over sm', { sm: row, phone: column }, 'column'],
    ['atWidth', { atWidth: [{ min: 400, decl: row }] }, 'row'],
    ['a wider atWidth', { atWidth: [{ min: 700, decl: row }] }, 'column'],
    [
      'phone over atWidth',
      { atWidth: [{ min: 400, decl: row }], phone: column },
      'column',
    ],
    [
      'sm over atWidth',
      { atWidth: [{ min: 400, decl: row }], sm: column },
      'column',
    ],
  ] as [string, Style, string][]) {
    const block: Node = {
      ...node('b', 'row', items()),
      props: { divide: true },
      style,
    }
    await openDoc(browser, page(block), { width: 500 }, async p => {
      assert.equal(
        (await css(p, PARENT, ['flexDirection'])).flexDirection,
        want,
        name,
      )
      assert.deepEqual(await second(p), want === 'row' ? START : TOP, name)
    })
  }
})

test('a nav wraps on a phone unless sm, md or an atWidth entry that holds says it does not', async () => {
  const off: Decl = { wrap: false }
  for (const [style, want] of [
    [{}, 'wrap'],
    [{ tablet: off }, 'wrap'],
    [{ sm: off }, 'nowrap'],
    [{ md: off }, 'nowrap'],
    [{ atWidth: [{ min: 400, decl: off }] }, 'nowrap'],
    [{ atWidth: [{ min: 700, decl: off }] }, 'wrap'],
  ] as [Style, string][]) {
    const block: Node = {
      ...node('b', 'row', items()),
      props: { as: 'nav' },
      style,
    }
    await openDoc(browser, page(block), { width: 500 }, async p =>
      assert.equal(
        (await css(p, PARENT, ['flexWrap'])).flexWrap,
        want,
        JSON.stringify(style),
      ),
    )
  }
})

test('a divided row that its base stacks and a when or an atWidth entry lays side by side draws the line where the items touch, stacked on a phone too', async () => {
  for (const [way, phone] of [
    // a `when` does not stop a row from stacking on a phone, an `atWidth` entry does
    ['when', TOP],
    ['atWidth', START],
  ] as const) {
    const block: Node = {
      ...node('b', 'row', items()),
      props: { divide: true },
      style: {
        base: { direction: 'column' },
        ...ways[way]!({ direction: 'row' }),
      },
    }
    for (const [width, want] of [
      [1280, START],
      [420, phone],
    ] as const)
      await openDoc(browser, page(block), { width }, async p =>
        assert.deepEqual(await second(p), want, `${way} ${width}`),
      )
  }
})

test("a button's authored justify wins over the text alignment of an entry, from whichever layer it comes, and the alignment holds where none does", async () => {
  const icon = `document.querySelector('button svg')`
  const look = async (style: Style, over = false) => {
    let x = -1
    const block: Node = {
      ...node('b', 'button'),
      props: { label: 'go', icon: 'star' },
      style: { ...style, base: { width: px(600), ...style.base } },
    }
    await openDoc(
      browser,
      page(block),
      { scheme: style.dark ? 'dark' : 'light' },
      async p => {
        if (over) await hover(p, `document.querySelector('button')`)
        x = (await box(p, icon)).x
      },
    )
    return x
  }
  const between = { justify: 'between' } as const
  const centre = { textAlign: 'center' } as const
  for (const way of ['when', 'atWidth'] as const) {
    const entry = ways[way]!(centre)
    assert.equal(await look({ base: between, ...entry }), 0, `${way} base`)
    assert.equal(await look({ hover: between, ...entry }, true), 0, way)
    assert.equal(await look({ dark: between, ...entry }), 0, `${way} dark`)
    assert.equal((await look({ md: between, ...entry })) > 200, true, way)
    // the alignment moves the label where nothing places it, beside a hover that does too
    assert.ok((await look(entry)) > 200, way)
    assert.ok((await look({ hover: between, ...entry })) > 200, way)
    assert.equal(await look(ways[way]!({ ...centre, ...between })), 0, way)
  }
  assert.equal(
    await look({ ...ways.when!(between), ...ways.atWidth!(centre) }),
    0,
    'a when places it, an atWidth aligns it',
  )
  assert.equal(
    await look({
      atWidth: [
        { min: 700, decl: between },
        { min: 400, decl: centre },
      ],
    }),
    0,
    'an earlier, wider entry places it',
  )
})
