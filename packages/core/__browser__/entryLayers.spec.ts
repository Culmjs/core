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
  /** A `when` draws it as beta.9 did. */
  noWhen?: true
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
    noWhen: true,
    block: node('b', 'list', rows()),
    decl: { align: 'center' },
    el: `document.querySelector('ul')`,
  },
  {
    name: 'an aligned list that stretches its rows again',
    noWhen: true,
    block: node('b', 'list', rows()),
    base: { align: 'center' },
    decl: { align: 'stretch' },
    el: `document.querySelector('ul')`,
  },
  {
    name: 'an aligned list it shows',
    noWhen: true,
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
    base: { overflow: 'scroll-x' },
    decl: { snap: true },
    el: PARENT,
  },
]

for (const c of cases)
  test(`${c.name}: a has, ${c.noWhen ? '' : 'a when '}and an atWidth entry draw what the base layer draws`, async () => {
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
    for (const [way, style] of Object.entries(ways).filter(
      ([way]) => way !== 'when' || !c.noWhen,
    ))
      got[way] = await look({
        ...(c.base ? { base: c.base } : {}),
        ...style(c.decl),
      })
    assert.deepEqual(got, {
      has: want,
      ...(c.noWhen ? {} : { when: want }),
      atWidth: want,
    })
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

const UL = `document.querySelector('ul')`
/** The left edge of each row of the list, or none where it is not drawn. */
const lefts = (p: Page) =>
  p.evaluate<string>(
    `getComputedStyle(${UL}).display === 'none' ? 'none' : [...${UL}.children].map(x => Math.round(x.getBoundingClientRect().x)).join(' ')`,
  )
const listLook = async (style: Style, width: number, on = true) => {
  let out = ''
  const nodes = page({ ...node('b', 'list', rows()), style })
  if (!on) nodes[0]!.state = [{ name: 's', values: 'on-off', initial: 'off' }]
  await openDoc(
    browser,
    nodes,
    { width },
    async p => void (out = await lefts(p)),
  )
  return out
}

test('a list its author hides stays hidden beside a when or an atWidth that aligns it, at every width, until the entry shows it', async () => {
  for (const layer of [
    { direction: 'row' },
    { direction: 'column' },
    { align: 'start' },
    { align: 'stretch' },
  ] as const) {
    const style: Style = { base: { hidden: true }, tablet: layer }
    for (const width of [1280, 1000, 390]) {
      const say = `${JSON.stringify(layer)} ${width}`
      const shown = { align: 'end', hidden: false } as const
      assert.equal(
        await listLook({ ...style, ...ways.when!(shown) }, width, false),
        'none',
        `off ${say}`,
      )
      assert.notEqual(
        await listLook({ ...style, ...ways.when!(shown) }, width),
        'none',
        `on ${say}`,
      )
      // an entry that holds nowhere, then one that does
      assert.equal(
        await listLook(
          { ...style, atWidth: [{ min: 2000, decl: shown }] },
          width,
        ),
        'none',
        `atWidth off ${say}`,
      )
      assert.notEqual(
        await listLook(
          { ...style, atWidth: [{ min: 200, decl: shown }] },
          width,
        ),
        'none',
        `atWidth on ${say}`,
      )
    }
  }
  for (const width of [1280, 1000, 390])
    for (const entry of [
      ways.when!({ align: 'center' }),
      { atWidth: [{ min: 200, decl: { align: 'center' } }] } as Style,
    ])
      assert.equal(
        await listLook({ base: { hidden: true }, ...entry }, width),
        'none',
        `${width} ${JSON.stringify(entry)}`,
      )
})

test('a list keeps the alignment an atWidth entry gives it where a width layer names a direction or nothing, and a when leaves its rows where beta.9 did', async () => {
  for (const width of [1280, 1000, 390])
    for (const more of [
      {},
      { phone: { direction: 'column' } },
      { phone: { direction: 'row' } },
      { tablet: { direction: 'row' } },
      { tablet: { direction: 'column' }, phone: { align: 'stretch' } },
      { base: { align: 'center' }, phone: { direction: 'row' } },
    ] as Style[])
      for (const decl of [
        { align: 'end' },
        { align: 'stretch' },
        { align: 'end', direction: 'row' },
      ] as Decl[])
        assert.equal(
          await listLook({ ...more, atWidth: [{ min: 200, decl }] }, width),
          await listLook({ ...more, base: { ...more.base, ...decl } }, width),
          `${width} ${JSON.stringify(more)} ${JSON.stringify(decl)}`,
        )
  // each row at the end of the list, by its own width
  const [one, two] = (
    await listLook(
      { phone: { direction: 'column' }, ...ways.when!({ align: 'end' }) },
      390,
    )
  )
    .split(' ')
    .map(Number)
  assert.ok(one! > 300 && two! > 200 && one! > two!, `${one} ${two}`)
})

test('a justify in a width layer does not move the rows an atWidth entry aligns', async () => {
  const decl = { align: 'center' as const }
  const tablet = { justify: 'end' as const }
  assert.deepEqual(
    await listLook({ tablet, atWidth: [{ min: 200, decl }] }, 900),
    await listLook({ tablet, base: decl }, 900),
  )
})

test('a block that snaps only in a state and does not scroll in base leaves an outer row to scroll freely', async () => {
  const inner = (overflow: boolean): Node => ({
    ...node('in', 'row', items()),
    style: {
      ...(overflow ? { base: { overflow: 'scroll-x' } } : {}),
      when: [{ state: 's', is: 'off', decl: { snap: true } }],
    },
  })
  const stop = async (overflow: boolean) => {
    let out = ''
    await openDoc(browser, page(inner(overflow)), {}, async p => {
      out = (
        await css(p, `document.querySelectorAll('p')[1]`, ['scrollSnapAlign'])
      ).scrollSnapAlign!
    })
    return out
  }
  assert.equal(await stop(false), 'none')
  assert.equal(await stop(true), 'start')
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
