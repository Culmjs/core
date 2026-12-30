// the page is put in its dark scheme by hand, so the rules of every scheme are kept
import '../__tests__/asWritten.ts'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import test, { type TestContext } from 'node:test'
import {
  compilePage,
  type Decl,
  type Node,
  type SiteDocument,
} from '../src/index.ts'
import { node, sampleRegistry, siteWith, text } from '../__tests__/kit.ts'
import { openBrowser } from '../../tools/src/measure/browser.ts'

const px = (n: number) => ({ n, unit: 'px' }) as const
/** The page in a browser, and the box of a block on it. */
async function open(
  t: TestContext,
  nodes: Node[],
  o: { w?: number; doc?: Partial<SiteDocument> } = {},
) {
  const page = compilePage(siteWith(nodes, o.doc), 'home', {
    registry: sampleRegistry(),
  })
  assert.ok(page.ok, JSON.stringify(!page.ok && page.problems))
  const files = new Map(
    (page.assets ?? []).map(a => [`/${a.path}` as string, a.content] as const),
  )
  const server = createServer((req, res) => {
    const js = files.get(req.url!)
    res
      .setHeader('content-type', js ? 'text/javascript' : 'text/html')
      .end(js ?? page.html)
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  t.after(async () => {
    await b.browser.close()
    server.close()
    server.closeAllConnections()
  })
  const p = await b.browser.newPage()
  await p.unblock()
  await p.setViewport(o.w ?? 1200, 800)
  const { port } = server.address() as AddressInfo
  assert.ok((await p.goto(`http://127.0.0.1:${port}/`, 15000)).ok)
  const box = (what: string) =>
    p.evaluate<{ x: number; y: number; w: number; h: number; r: number }>(
      `(()=>{const r=document.querySelector(${JSON.stringify(what)}).getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,r:r.right}})()`,
    )
  const press = (label: string) =>
    p.evaluate(
      `[...document.querySelectorAll('button')].find(b=>b.textContent==='${label}').click()`,
    )
  return { p, box, press }
}
const styled = (n: Node, base: Decl, more: Node['style'] = {}): Node => ({
  ...n,
  style: { ...n.style, base, ...more },
})
const button = (id: string, label: string, on: Node['on']): Node => ({
  id,
  kind: 'button',
  name: id,
  slot: {},
  props: { label },
  on,
})
const opener = button('go', 'Open', [{ on: 'click', do: { open: 'dlg' } }])
const dialog = (base: Decl): Node => ({
  ...styled(node('dlg', 'column', [text('dt', 'Bag')]), {
    width: px(300),
    ...base,
  }),
  props: { layer: 'dialog', labelledBy: 'dt' },
})

test('a dialog with a place sits at that side, in both directions', async t => {
  for (const [place, x] of [
    ['end', 900],
    ['start', 0],
    ['center', 450],
  ] as const) {
    const r = await open(t, [opener, dialog({ place })])
    await r.press('Open')
    assert.equal((await r.box('dialog')).x, x, place)
  }
  const r = await open(t, [opener, dialog({ place: 'end' })], {
    doc: { languages: [{ code: 'fa', dir: 'rtl' }] },
  })
  await r.press('Open')
  assert.equal((await r.box('dialog')).x, 0)
})

test('a margin beside a place keeps its distance from that side', async t => {
  const r = await open(t, [opener, dialog({ place: 'end', margin: 20 })])
  await r.press('Open')
  assert.equal((await r.box('dialog')).r, 1180)
})

test('a dialog held to one side by inset opens at that side', async t => {
  const r = await open(t, [
    opener,
    dialog({ inset: { top: px(0), right: px(0), bottom: px(0) }, margin: 0 }),
  ])
  await r.press('Open')
  assert.equal((await r.box('dialog')).r, 1200)
})

test('under centreMaxWidth an anchored layer with a max width opens at its button', async t => {
  const r = await open(
    t,
    [
      opener,
      {
        ...styled(node('dlg', 'column', [text('dt', 'Hi')]), {
          maxWidth: px(300),
          anchor: { side: 'bottom', align: 'start' },
        } as Decl),
        props: { layer: 'popover-auto' },
      },
    ],
    { doc: { centreMaxWidth: true } },
  )
  await r.press('Open')
  const [b, l] = [await r.box('button'), await r.box('[popover]')]
  assert.ok(Math.abs(b.x - l.x) < 2, `${b.x} ${l.x}`)
})

test('the phone layer wins over a `when` on a site value, as over one on a local state', async t => {
  const r = await open(
    t,
    [
      button('go', 'Rail', [{ on: 'click', do: { value: 'nav', to: 'rail' } }]),
      styled(
        node('bx', 'box', [text('bt', 'x')]),
        { width: px(200) },
        {
          when: [{ state: 'site.nav', is: 'rail', decl: { width: px(60) } }],
          phone: { width: px(300) },
        },
      ),
    ],
    {
      w: 390,
      doc: {
        values: [{ name: 'nav', type: 'text', initial: 'open', keep: 'view' }],
      },
    },
  )
  await r.press('Rail')
  assert.equal(
    await r.p.evaluate(`document.documentElement.getAttribute('data-v-nav')`),
    'rail',
  )
  assert.equal((await r.box('div:has(>p)')).w, 300)
})

test('align on a row places blocks that carry the slot every added block carries', async t => {
  const r = await open(t, [
    styled(
      node('rw', 'row', [
        {
          ...node('bx', 'box', [text('bt', 'x')]),
          slot: { grow: 0, align: 'stretch' },
        },
      ]),
      { align: 'center', height: px(200) },
    ),
  ])
  const b = await r.box('div:has(>p)')
  const row = await r.box('div:has(>div>p)')
  assert.ok(b.h < 100, String(b.h))
  assert.ok(Math.abs(b.y + b.h / 2 - (row.y + row.h / 2)) < 1)
})

test('equal fr columns stay equal beside a block with an aspect', async t => {
  const r = await open(t, [
    {
      ...styled(
        node('gr', 'grid', [
          node(
            'a',
            'column',
            Array.from({ length: 30 }, (_, i) => text(`l${i}`, 'line')),
          ),
          styled(node('pic', 'box', []), { aspect: 1.5 }),
        ]),
        { columns: [{ fr: 1 }, { fr: 1 }] },
      ),
      props: { cols: 2 },
    },
  ])
  const [a, b] = [await r.box('div:has(>p)'), await r.box('div:has(>p) + div')]
  assert.equal(a.w, 600)
  assert.equal(b.w, 600)
})

test('a tablet count equal to the desktop one keeps the widths of the columns', async t => {
  const r = await open(
    t,
    [
      {
        ...styled(node('gr', 'grid', [text('a', 'a'), text('b', 'b')]), {
          columns: [{ n: 56, unit: 'px' }, { fr: 1 }],
        }),
        props: { cols: 2, tabletCols: 2, phoneCols: 2 },
      },
    ],
    { w: 390 },
  )
  assert.equal((await r.box('div:has(>p)>p')).w, 56)
})

test('centreMaxWidth centres a form and a list with a max width, as a box', async t => {
  const at = (n: Node) => styled(n, { maxWidth: px(400) })
  const r = await open(
    t,
    [
      node('c', 'column', [
        at(node('fm', 'form', [button('s', 'Send', undefined)])),
        at(node('li', 'list', [node('i', 'row', [text('it', 'item')])])),
      ]),
    ],
    { doc: { centreMaxWidth: true } },
  )
  assert.equal((await r.box('form')).x, 400)
  assert.equal((await r.box('form + *')).x, 400)
})

const field = (id: string, props: object, base: Decl = {}): Node =>
  ({
    id,
    kind: 'field',
    name: id,
    slot: {},
    props: { label: 'Label', post: id, ...props },
    style: { base },
  }) as Node
const form = (...kids: Node[]) => node('fm', 'form', kids)
const list = (id: string, base: Decl = {}): Node => ({
  ...styled(
    node(id, 'list', [node(`${id}r`, 'row', [text(`${id}t`, 'item')])]),
    base,
  ),
  props: { marker: 'disc' },
})
const css = (what: string, prop: string, pseudo = '') =>
  `getComputedStyle(document.querySelector(${JSON.stringify(what)}),${JSON.stringify(pseudo)}).getPropertyValue(${JSON.stringify(prop)})`

test('a form button and a text field take the height they are given', async t => {
  const r = await open(t, [
    form(
      field('a', { input: 'text' }, { input: { height: 32, width: 160 } }),
      styled(button('s', 'Send', undefined), { height: px(32) }),
    ),
  ])
  assert.equal((await r.box('button')).h, 32)
  const [c, l] = [
    await r.box('label:not(.s-trap) input'),
    await r.box('label:not(.s-trap)'),
  ]
  assert.equal(c.h, 32)
  assert.equal(c.w, 160)
  assert.ok(l.w > 1000, String(l.w))
})

test('what a person types has a weight of its own and takes no small caps from its label', async t => {
  const r = await open(t, [
    form(
      field(
        'a',
        { input: 'text', placeholder: 'Name' },
        { weight: 600, smallCaps: true, input: { weight: 400 } },
      ),
    ),
  ])
  assert.equal(
    await r.p.evaluate(css('label:not(.s-trap)', 'font-weight')),
    '600',
  )
  assert.equal(
    await r.p.evaluate(css('label:not(.s-trap) input', 'font-weight')),
    '400',
  )
  assert.equal(
    await r.p.evaluate(css('label:not(.s-trap) input', 'font-variant-caps')),
    'normal',
  )
})

test('a radio group starts where a label does, with its gap after the question', async t => {
  const options = [
    { label: 'One', value: '1' },
    { label: 'Two', value: '2' },
  ]
  const r = await open(t, [
    form(
      field('a', { input: 'text' }),
      field(
        'b',
        { input: 'radio', options },
        { gap: 24, weight: 600, input: { weight: 400 } },
      ),
    ),
  ])
  const at = (what: string) =>
    r.p.evaluate<{ x: number; y: number; b: number }>(
      `(()=>{const w=document.createRange();w.selectNodeContents(document.querySelector(${JSON.stringify(what)}));const r=w.getBoundingClientRect();return {x:r.x,y:r.y,b:r.bottom}})()`,
    )
  const legend = await at('legend')
  assert.equal(legend.x, (await r.box('label:not(.s-trap)')).x)
  const [one, two] = [
    await r.box('fieldset label'),
    await r.box('fieldset label + label'),
  ]
  assert.ok(Math.abs(one.y - legend.b - 24) < 4, `${one.y} ${legend.b}`)
  assert.equal(two.y - one.y - one.h, 24)
  assert.equal(await r.p.evaluate(css('fieldset label', 'font-weight')), '400')
  assert.equal(await r.p.evaluate(css('legend', 'font-weight')), '600')
})

test('list markers sit inside the list, unless the list has a padding of its own', async t => {
  const r = await open(t, [list('li'), list('lj', { padding: 0 })])
  assert.ok((await r.box('ul > *')).x >= 20)
  assert.equal(
    await r.p.evaluate(
      `getComputedStyle(document.querySelectorAll('ul')[1]).paddingLeft`,
    ),
    '0px',
  )
})

test('a basis is a width, so a row that folds to a column drops it', async t => {
  const kid = (id: string): Node => ({
    ...node(id, 'box', [text(`${id}t`, 'x')]),
    slot: { grow: 1, basis: px(300) },
  })
  for (const [kind, centreMaxWidth] of [
    ['row', true],
    ['row', false],
    ['column', true],
  ] as const) {
    const r = await open(
      t,
      [
        styled(
          node('rw', kind, [kid('a'), kid('b')]),
          kind === 'row' ? {} : { direction: 'row' },
          {
            phone: { direction: 'column' },
          },
        ),
      ],
      { w: 390, doc: { centreMaxWidth } },
    )
    assert.ok((await r.box('div:has(>p)')).h < 100)
  }
})

test('a grid aligns its items, has a gap of its own for rows, and a wide table in it scrolls', async t => {
  const r = await open(
    t,
    [
      {
        ...styled(
          node('gr', 'grid', [
            styled(node('a', 'box', [text('at', 'x')]), { height: px(100) }),
            node('b', 'box', [text('bt', 'x')]),
            styled(
              node('c', 'box', [
                styled(node('cw', 'box', [text('ct', 'x')]), {
                  width: px(900),
                }),
              ]),
              { overflow: 'scroll-x' },
            ),
          ]),
          { gap: 10, rowGap: 40, align: 'center' },
        ),
        props: { cols: 2 },
      },
    ],
    { w: 390, doc: { centreMaxWidth: true } },
  )
  const [a, b, c] = [
    await r.box('div:has(>p)'),
    await r.box('div:has(>p) + div'),
    await r.box('div:has(>div>p):not(:has(>div>div))'),
  ]
  assert.ok(Math.abs(b.y + b.h / 2 - (a.y + 50)) < 1)
  assert.equal(b.x - a.r, 10)
  assert.ok(c.w <= 390, String(c.w))
  assert.equal(await r.p.evaluate(`document.documentElement.scrollWidth`), 390)
})

test('code is drawn in the font of its block, and its runs in their own colour and weight', async t => {
  const r = await open(
    t,
    [
      {
        ...text('t', ''),
        props: {
          level: 'code',
          runs: [
            { text: 'a', style: { color: { style: 'lime' }, weight: 700 } },
            { text: 'b' },
          ],
        },
        style: { base: { font: 'sys:serif' } },
      } as Node,
    ],
    {
      doc: {
        styles: {
          text: [],
          shadows: [],
          space: { xs: 4, s: 8, m: 16, l: 24, xl: 40, '2xl': 64 },
          colors: [{ id: 'lime', name: 'Lime', value: '#00ff00' }],
        },
      } as Partial<SiteDocument>,
    },
  )
  assert.equal(
    await r.p.evaluate(css('pre code', 'font-family')),
    await r.p.evaluate(css('pre', 'font-family')),
  )
  assert.equal(await r.p.evaluate(css('code span', 'color')), 'rgb(0, 255, 0)')
  assert.equal(await r.p.evaluate(css('code span', 'font-weight')), '700')
})

test('code among words is a code element with a face and a ground of its own, in a link too, and the run style wins', async t => {
  const r = await open(t, [
    {
      ...text('t', ''),
      props: {
        level: 'p',
        runs: [
          { text: 'Call ' },
          { text: 'merge()', code: true },
          { text: ' or ' },
          { text: 'npm', code: true, link: { url: 'https://x.org' } },
          { text: 'big', code: true, style: { font: 'sys:serif' } },
        ],
      },
    } as Node,
  ])
  for (const what of ['p > code', 'a > code'])
    assert.match(await r.p.evaluate<string>(css(what, 'font-family')), /mono/i)
  assert.notEqual(
    await r.p.evaluate(css('p > code', 'background-color')),
    'rgba(0, 0, 0, 0)',
  )
  assert.equal(
    await r.p.evaluate(css('a > code', 'font-size')),
    await r.p.evaluate(css('p > code', 'font-size')),
  )
  assert.doesNotMatch(
    await r.p.evaluate<string>(css('p > code:last-child', 'font-family')),
    /mono/i,
  )
})

test('a placeholder is the quieter colour of its own text', async t => {
  const r = await open(t, [
    form(
      field(
        'a',
        { input: 'text', placeholder: 'Name' },
        { input: { bg: '#000000', color: '#ffffff' } as never },
      ),
    ),
  ])
  assert.match(
    await r.p.evaluate<string>(
      css('label:not(.s-trap) input', 'color', '::placeholder'),
    ),
    /1 1 1 \/ 0\.7|255, 255, 255, 0\.7/,
  )
})

const shape = (id: string, geometry: object, marks?: object[]): Node =>
  ({
    id,
    kind: 'shape',
    name: id,
    slot: {},
    props: { label: id, geometry, ...(marks && { marks }) },
    style: { base: { width: px(480) } },
  }) as Node

test('the numbers of a chart are drawn whole', async t => {
  const r = await open(t, [
    shape('c', {
      type: 'chart',
      chart: 'bar',
      view: [480, 200],
      labels: ['Oct', 'Nov'],
      series: [{ values: [1842000, 3127500] }],
    }),
  ])
  const left = await r.p.evaluate<number>(
    `Math.min(...[...document.querySelectorAll('svg text')].map(e=>e.getBoundingClientRect().x))`,
  )
  assert.ok(left >= (await r.box('svg')).x, String(left))
})

test('no two slices of a donut, or series of a chart, look alike on a site with no accent', async t => {
  const donut = (values: number[], more: object = {}) =>
    shape('d', {
      type: 'chart',
      chart: 'donut',
      series: [{ values, ...((more as { s?: object }).s ?? {}) }],
      ...more,
      s: undefined,
    })
  const fills = async (n: Node, what: string) => {
    const r = await open(t, [JSON.parse(JSON.stringify(n)) as Node])
    return r.p.evaluate<string[]>(
      `[...document.querySelectorAll('svg ${what}')].map(e=>{const s=getComputedStyle(e);return s.fill+' '+s.opacity})`,
    )
  }
  for (const n of [
    donut([1, 2, 3, 4, 5, 6]),
    donut([1, 2, 3], { s: { color: 'ink' } }),
  ]) {
    const f = await fills(n, 'path')
    assert.equal(new Set(f).size, f.length, f.join())
  }
  assert.deepEqual(
    await fills(donut([1, 2], { colors: ['#ff0000', '#00ff00'] }), 'path'),
    ['rgb(255, 0, 0) 1', 'rgb(0, 255, 0) 1'],
  )
  const bars = await fills(
    shape('b', {
      type: 'chart',
      chart: 'bar',
      series: [{ values: [3] }, { values: [4] }],
    }),
    'rect',
  )
  assert.equal(new Set(bars).size, 2, bars.join())
})

test('a blurred mark fades out instead of ending in a square', async t => {
  const r = await open(t, [
    shape('b', { type: 'scene', view: [100, 100] }, [
      { rect: [40, 40, 20, 20], fill: 'brand', blur: 8 },
    ]),
  ])
  const f = await r.p.evaluate<string[]>(
    `[...document.querySelectorAll('filter')].map(f=>[f.filterUnits.baseVal,f.x.baseVal.valueAsString,f.width.baseVal.valueAsString].join())`,
  )
  assert.deepEqual(f, ['1,-50%,200%'])
})

test('a menu that folds on a phone keeps its gap on a wide screen, and one with no links is not written', async t => {
  const home = siteWith().pages[0]!
  const menu = (id: string, props: object): Node =>
    ({
      id,
      kind: 'menu',
      name: id,
      slot: {},
      props,
      style: { base: { gap: 28 } },
    }) as Node
  const r = await open(
    t,
    [
      menu('m', { which: 'menu', foldOn: 'phone' }),
      menu('f', { which: 'footer' }),
    ],
    {
      doc: {
        pages: [
          {
            ...home,
            inMenu: true,
            root: {
              ...home.root,
              children: [
                menu('m', { which: 'menu', foldOn: 'phone' }),
                menu('f', { which: 'footer' }),
              ],
            },
          },
          {
            ...home,
            id: 'two',
            slug: '/two',
            inMenu: true,
            root: { ...home.root, id: 'root2', children: [] },
          },
        ],
      },
    },
  )
  const [a, b] = [await r.box('nav a'), await r.box('nav a + a')]
  assert.equal(Math.round(b.x - a.r), 28)
  assert.equal(await r.p.evaluate(`document.querySelectorAll('nav').length`), 1)
})

test('a menu that runs down does so too where its fold is open', async t => {
  const home = siteWith().pages[0]!
  const menu = (id: string, props: object, style = {}): Node =>
    ({ id, kind: 'menu', name: id, slot: {}, props, style }) as Node
  const heading = (id: string): Node =>
    ({
      ...text(id, id),
      props: { level: 'h2', anchor: id, runs: [{ text: id }] },
    }) as Node
  const children = [
    menu('p', { which: 'page', foldOn: 'phone' }),
    menu('g', { which: 'groups', foldOn: 'phone' }),
    menu(
      'm',
      { which: 'menu', foldOn: 'phone' },
      { base: { direction: 'column' } },
    ),
    heading('one'),
  ]
  const r = await open(t, children, {
    doc: {
      pages: [
        {
          ...home,
          inMenu: true,
          group: 'First',
          root: { ...home.root, children },
        },
        {
          ...home,
          id: 'two',
          slug: '/two',
          inMenu: true,
          group: 'Second',
          root: { ...home.root, id: 'root2', children: [] },
        },
      ],
    },
  })
  for (const n of [1, 2, 3])
    assert.equal(
      await r.p.evaluate(
        css(`nav:nth-of-type(${n}) details > div`, 'flex-direction'),
      ),
      'column',
    )
})

test('the line under the current breadcrumb leaves out the slash before it', async t => {
  const r = await open(t, [
    {
      ...node('bc', 'row', [text('a', 'Home'), text('b', 'Here')]),
      props: { as: 'breadcrumb' },
    } as Node,
  ])
  assert.equal(
    await r.p.evaluate(css('nav > * + *', 'display', '::before')),
    'inline-block',
  )
})

test('a linked button takes the label face of the look, as one with no link', async t => {
  const r = await open(
    t,
    [
      button('a', 'One', undefined),
      {
        ...button('b', 'Two', undefined),
        props: { label: 'Two', link: { url: 'https://culm.dev' } },
      } as Node,
    ],
    {
      doc: {
        look: { ...siteWith().look, labelFont: 'sys:mono', labelCase: 'caps' },
      },
    },
  )
  for (const k of ['font-family', 'text-transform', 'letter-spacing'])
    assert.equal(
      await r.p.evaluate(css('main a', k)),
      await r.p.evaluate(css('main button', k)),
      k,
    )
})

test("a menu's own colour reaches its links", async t => {
  const home = siteWith().pages[0]!
  const r = await open(t, [], {
    doc: {
      pages: [
        {
          ...home,
          inMenu: true,
          root: {
            ...home.root,
            children: [
              {
                ...styled(node('m', 'menu'), { color: '#00ff00' }),
                props: { which: 'menu' },
              } as Node,
            ],
          },
        },
      ],
    },
  })
  assert.equal(await r.p.evaluate(css('nav a', 'color')), 'rgb(0, 255, 0)')
})

test('a height in one layer leaves a least height of another', async t => {
  const r = await open(
    t,
    [
      styled(
        { ...node('b', 'button'), props: { label: 'Go' } } as Node,
        { minHeight: px(44) },
        { phone: { height: px(30) } },
      ),
    ],
    { w: 390 },
  )
  assert.equal((await r.box('main button')).h, 44)
})

const folding = (style: object, state?: object[]): Node =>
  ({
    ...node('r', 'row', [
      { ...text('k', 'Kid'), slot: { basis: px(200) } } as Node,
    ]),
    ...(state && { state }),
    style: { base: {}, ...style },
  }) as Node

test('a row that is a row again on the phone gives the basis back', async t => {
  const r = await open(
    t,
    [folding({ tablet: { direction: 'column' }, phone: { direction: 'row' } })],
    { w: 390 },
  )
  assert.equal((await r.box('main p')).w, 200)
})

test('a row that a state folds takes the basis from its blocks', async t => {
  const r = await open(t, [
    folding(
      { when: [{ state: 'v', is: 'on', decl: { direction: 'column' } }] },
      [{ name: 'v', values: 'on-off', initial: 'on' }],
    ),
  ])
  assert.ok((await r.box('main p')).h < 200)
})

test('a dialog that a state places opens at that side', async t => {
  for (const decl of [{ place: 'end' }, { inset: { right: px(0) } }]) {
    const d = dialog({})
    const r = await open(t, [
      {
        ...node('h', 'box', [
          opener,
          {
            ...d,
            style: { ...d.style, when: [{ state: 'v', is: 'on', decl }] },
          },
        ] as Node[]),
        state: [{ name: 'v', values: 'on-off', initial: 'on' }],
      } as Node,
    ])
    await r.press('Open')
    assert.equal((await r.box('dialog')).r, 1200, JSON.stringify(decl))
  }
})

test('a code block in a column of a one-track grid scrolls in its cell', async t => {
  const r = await open(
    t,
    [
      styled(
        node('g', 'grid', [
          node('c', 'column', [
            {
              ...text('t', ''),
              props: { level: 'code', runs: [{ text: 'x'.repeat(300) }] },
            } as Node,
          ]),
        ]),
        { columns: [{ fr: 1 }] } as Decl,
      ),
    ],
    { w: 390 },
  )
  assert.ok((await r.box('pre')).w <= 390, String((await r.box('pre')).w))
})

test('a phone with the count of the base keeps its widths when the tablet has another', async t => {
  const r = await open(
    t,
    [
      {
        ...styled(node('g', 'grid', [text('a', 'A'), text('b', 'B')]), {
          columns: [px(56), { fr: 1 }],
        } as Decl),
        props: { cols: 2, tabletCols: 1, phoneCols: 2 },
      } as Node,
    ],
    { w: 390 },
  )
  assert.match(
    await r.p.evaluate<string>(
      css('main > div > div', 'grid-template-columns'),
    ),
    /^56px /,
  )
})

test('the last slice of a donut differs from the first, and every slice has its colour', async t => {
  const donut = (values: number[], more: object = {}, of: object = {}) =>
    shape('c', {
      type: 'chart',
      chart: 'donut',
      view: [480, 200],
      series: [{ values, ...of }],
      ...more,
    })
  for (const [n, of] of [
    [6, { color: 'brand' }],
    [13, {}],
  ] as const) {
    const r = await open(t, [donut(Array(n).fill(1), {}, of)])
    const looks = await r.p.evaluate<string[]>(
      `[...document.querySelectorAll('main svg path')].map(e=>getComputedStyle(e).fill+getComputedStyle(e).opacity)`,
    )
    assert.equal(looks.length, n)
    looks.forEach((x, i) => assert.notEqual(x, looks[(i + 1) % n], `${n} ${i}`))
  }
  const short = compilePage(
    siteWith([donut([1, 2, 3], { colors: ['ink'] })]),
    'home',
    { registry: sampleRegistry() },
  )
  assert.ok(!short.ok)
})

test('the words of a radio take their weight in the dark too', async t => {
  const r = await open(t, [
    form({
      ...field('a', {
        input: 'radio',
        options: [{ value: 'x', label: 'X' }],
      }),
      style: { base: {}, dark: { input: { weight: 600 } } },
    } as Node),
  ])
  await r.p.evaluate(
    `document.querySelector('.s-site').classList.replace('s-scheme-auto','s-scheme-dark')`,
  )
  assert.equal(
    await r.p.evaluate(
      `getComputedStyle(document.querySelector('[type=radio]').closest('label')).fontWeight`,
    ),
    '600',
  )
})

test('a card with a fit basis keeps its vw or % width in a row that scrolls sideways', async t => {
  for (const unit of ['vw', '%'] as const) {
    const { box } = await open(t, [
      styled(
        node(
          'rail',
          'row',
          ['a', 'b', 'c', 'd', 'e'].map(k => ({
            ...styled(
              node(`card${k}`, 'column', [
                text(`t${k}`, 'long words '.repeat(40)),
              ]),
              { width: { n: 25, unit } },
            ),
            slot: { basis: 'fit' as const },
          })),
        ),
        { overflow: 'scroll-x', width: 'fill' },
        { phone: { direction: 'row' } },
      ),
    ])
    const want = unit === 'vw' ? 300 : (await box('div:has(>div>p)')).w / 4
    assert.ok(Math.abs((await box('div:has(>p)')).w - want) < 1, unit)
  }
})

test('a row that scrolls sideways keeps cards of a vw or % width and scrolls', async t => {
  for (const unit of ['vw', '%'] as const) {
    const { p, box } = await open(t, [
      styled(
        node(
          'rail',
          'row',
          Array.from({ length: 8 }, (_, i) =>
            styled(node(`card${i}`, 'column', [text(`t${i}`, 'Card')]), {
              width: { n: 25, unit },
            }),
          ),
        ),
        { overflow: 'scroll-x', width: 'fill' },
        { phone: { direction: 'row' } },
      ),
    ])
    const rail = await box('div:has(>div>p)')
    const want = unit === 'vw' ? 300 : rail.w / 4
    assert.ok(Math.abs((await box('div:has(>p)')).w - want) < 1, unit)
    assert.ok(
      await p.evaluate(
        `(e => e.scrollWidth > e.clientWidth * 1.8)(document.querySelector('div:has(>div>p)'))`,
      ),
      unit,
    )
  }
})
