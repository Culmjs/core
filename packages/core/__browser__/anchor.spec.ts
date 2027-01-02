import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import {
  compilePage,
  type Decl,
  type Node,
  type SiteDocument,
} from '../src/index.ts'
import { validateSite } from '../src/validate/index.ts'
import { node, sampleRegistry, siteWith, text } from '../__tests__/kit.ts'
import { comp } from '../__tests__/validate/helpers.ts'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../tools/src/measure/browser.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const url = 'https://site.culm.invalid/'

async function open(
  nodes: Node[],
  run: (p: Page) => Promise<void>,
  o: {
    w?: number
    h?: number
    reduced?: boolean
    doc?: Partial<SiteDocument>
  } = {},
) {
  const doc = siteWith(nodes, o.doc)
  const r = compilePage(doc, 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const files = new Map((r.assets ?? []).map(a => [url + a.path, a.content]))
  const p = await browser.newPage()
  try {
    await p.answer(async u =>
      u === url
        ? { type: 'text/html', body: r.html }
        : files.has(u)
          ? { type: 'text/javascript', body: files.get(u)! }
          : u === url + 'favicon.ico'
            ? { type: 'image/x-icon', body: '' }
            : undefined,
    )
    await p.setViewport(o.w ?? 1280, o.h ?? 720)
    await p.setReducedMotion(o.reduced === true)
    await p.setScheme('light')
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

type Anchor = NonNullable<Decl['anchor']>
const px = (n: number) => ({ n, unit: 'px' as const })
/** A button fixed in the window, `left` and `top` px from its corner. */
const fixedAt = (left: number, top: number, w = 100, h = 40) => ({
  position: 'fixed' as const,
  inset: { top: px(top), left: px(left) },
  width: px(w),
  height: px(h),
})
/** The layer each opener opens: a button has no DOM id of its own, so a test finds it by what its `commandfor` points at. */
const OPENS = new Map<string, string>()
const opener = (
  id: string,
  opens: string,
  style: object = {},
  command = 'toggle-popover',
): Node => ({
  ...node(id, 'button'),
  props: { label: id, opens, command },
  style: { base: style },
  ...(OPENS.set(id, opens) && {}),
})
const word = (id: string, label = 'item'): Node =>
  text(id, label, { props: { level: 'p', runs: [{ text: label }] } })
/** A popover layer, `w` by `h`, with no border or padding of its own, so the box measured is the one the anchor places. */
const layer = (
  id: string,
  base: object,
  more: Partial<Node> & { w?: number; h?: number; kids?: Node[] } = {},
): Node => {
  const { w = 150, h = 60, kids, ...rest } = more
  return {
    ...node(id, 'column', kids ?? [word(`${id}t`)]),
    props: { layer: 'popover-auto' },
    style: {
      base: {
        width: px(w),
        height: px(h),
        padding: 0,
        border: { width: 0, color: 'line' },
        ...base,
      },
    },
    ...rest,
  }
}

type R = { x: number; y: number; w: number; h: number; r: number; b: number }
/** The element a test means: an opener by its layer, the button labelled `hide`, or a node by its DOM id. */
const DOM = (id: string) =>
  OPENS.has(id)
    ? `document.querySelector('[commandfor="w-${OPENS.get(id)}"]:is([command="toggle-popover"],[command="show-popover"])')`
    : id === 'hide'
      ? `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'hide')`
      : `document.getElementById('w-${id}')`
const rectOf = async (p: Page, id: string): Promise<R> => {
  const r = JSON.parse(
    await p.evaluate<string>(
      `(() => { const r = ${DOM(id)}.getBoundingClientRect(); return JSON.stringify({ x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }) })()`,
    ),
  ) as R
  return r
}
/** Polls in the page, a frame at a time, until the expression holds (or 20 s have passed). */
const until = (p: Page, cond: string) =>
  p.evaluate<boolean>(`new Promise(res => {
    const t0 = performance.now()
    const f = () => ${cond} ? res(true) : performance.now() - t0 > 20000 ? res(false) : requestAnimationFrame(f)
    f()
  })`)
const frames = (p: Page, n: number) =>
  p.evaluate(
    `new Promise(res => { let i = 0; const f = () => ++i >= ${n} ? res(true) : requestAnimationFrame(f); f() })`,
  )
const isOpen = (id: string) => `${DOM(id)}.matches(':popover-open')`
/** A trusted click in the middle of an element. */
async function click(p: Page, id: string) {
  const r = await rectOf(p, id)
  await p.pointer(r.x + r.w / 2, r.y + r.h / 2, true)
}
/** Clicks the opener, waits for the layer to be open and drawn, and answers its box and the opener's. */
async function shown(p: Page, opener: string, layerId: string) {
  await click(p, opener)
  assert.ok(await until(p, isOpen(layerId)), `${layerId} opens`)
  await frames(p, 3)
  return { b: await rectOf(p, opener), l: await rectOf(p, layerId) }
}
const hide = (p: Page, layerId: string) =>
  p.evaluate(`${DOM(layerId)}.hidePopover()`)

/** Where the layer sits against its button, by the design (docs/overview.md): the button's side, and the align along it. */
function expected(
  side: string,
  align: string,
  gap: number,
  b: R,
  l: R,
  rtl = false,
) {
  const along = (lo: number, hi: number, size: number) =>
    align === 'start' ? lo : align === 'end' ? hi - size : (lo + hi - size) / 2
  // start and end are the inline sides, so they follow the page's direction: in a right-to-left page start is on the right
  const toLeft = rtl ? side === 'end' : side === 'start'
  const x =
    side === 'bottom' || side === 'top'
      ? rtl
        ? align === 'start'
          ? b.r - l.w
          : align === 'end'
            ? b.x
            : (b.x + b.r - l.w) / 2
        : along(b.x, b.r, l.w)
      : toLeft
        ? b.x - gap - l.w
        : b.r + gap
  const y =
    side === 'bottom'
      ? b.b + gap
      : side === 'top'
        ? b.y - gap - l.h
        : along(b.y, b.b, l.h)
  return { x, y }
}
/** The layer is where it should be to the pixel: each coordinate within half a pixel, which is what rounding a layout position to the device pixel can move. */
const near = (got: R, want: { x: number; y: number }, what: string) => {
  assert.ok(
    Math.abs(got.x - want.x) <= 0.5 && Math.abs(got.y - want.y) <= 0.5,
    `${what}: layer at ${got.x},${got.y}, wanted ${want.x},${want.y}`,
  )
}

const SIDES = ['bottom', 'top', 'start', 'end'] as const
const ALIGNS = ['start', 'center', 'end'] as const

/** Twelve sides and aligns at two gaps: each button its own layer, laid out on a grid wide enough that no layer needs a flip. */
const grid = (
  w: number,
  rtl = false,
): { nodes: Node[]; cases: [string, string, number, string, string][] } => {
  const nodes: Node[] = []
  const cases: [string, string, number, string, string][] = []
  let i = 0
  for (const gap of [0, 8])
    for (const side of SIDES)
      for (const align of ALIGNS) {
        const [c, r] = [i % 6, Math.floor(i / 6)]
        const at = [
          rtl ? 1000 - c * 150 : 220 + c * 150,
          120 + r * 140,
        ] as const
        nodes.push(
          opener(`b${i}`, `l${i}`, fixedAt(at[0], at[1])),
          layer(`l${i}`, { anchor: { side, align, gap } }, { w }),
        )
        cases.push([side, align, gap, `b${i}`, `l${i}`])
        i++
      }
  return { nodes, cases }
}

test('every side and align, at a gap of 0 and of 8, puts the layer against its button to the pixel, with a layer wider than the button and one narrower', async () => {
  for (const w of [150, 60]) {
    const { nodes, cases } = grid(w)
    await open(nodes, async p => {
      for (const [side, align, gap, b, l] of cases) {
        const m = await shown(p, b, l)
        assert.equal(m.l.w, w, `${side} ${align} ${gap}: width`)
        near(
          m.l,
          expected(side, align, gap, m.b, m.l),
          `${side} ${align} gap ${gap} width ${w}`,
        )
        await hide(p, l)
      }
    })
  }
})

test('a right-to-left page swaps start and end', async () => {
  const { nodes, cases } = grid(150, true)
  await open(
    nodes,
    async p => {
      assert.equal(
        await p.evaluate(`document.documentElement.dir`),
        'rtl',
        'the page is right to left',
      )
      for (const [side, align, gap, b, l] of cases) {
        const m = await shown(p, b, l)
        near(
          m.l,
          expected(side, align, gap, m.b, m.l, true),
          `rtl ${side} ${align} gap ${gap}`,
        )
        await hide(p, l)
      }
      // and the swap is real: end is on the button's left
      const m = await shown(p, 'b11', 'l11')
      assert.ok(m.l.r <= m.b.x, 'end, in a right-to-left page, is the left')
    },
    { doc: { languages: [{ code: 'ar', dir: 'rtl' }] } },
  )
})

test('at the right edge the layer flips to stay in the window, and at the bottom it opens above with its gap between the button and the layer', async () => {
  const nodes = [
    opener('right', 'lr', fixedAt(1180, 300)),
    layer('lr', { anchor: { side: 'bottom', align: 'start', gap: 8 } }),
    opener('low', 'll', fixedAt(500, 670)),
    layer('ll', { anchor: { side: 'bottom', gap: 8 } }),
    opener('low0', 'll0', fixedAt(700, 670)),
    layer('ll0', { anchor: { side: 'bottom', align: 'end' } }),
    opener('edge', 'le', fixedAt(1180, 100)),
    layer('le', { anchor: { side: 'end', align: 'start', gap: 8 } }),
    opener('corner', 'lc', fixedAt(1180, 670)),
    layer('lc', { anchor: { side: 'bottom', align: 'start', gap: 8 } }),
  ]
  await open(nodes, async p => {
    // the button is at the right edge: the layer's end lines up with the button's end, inside the window
    let m = await shown(p, 'right', 'lr')
    assert.ok(
      m.l.r <= 1280 && m.l.x >= 0,
      `inside the window: ${m.l.x}..${m.l.r}`,
    )
    near(m.l, { x: m.b.r - m.l.w, y: m.b.b + 8 }, 'right edge')
    await hide(p, 'lr')
    // the button is at the bottom edge: the layer is above, the 8 px between the button's top and the layer's bottom
    m = await shown(p, 'low', 'll')
    near(
      m.l,
      { x: m.b.x + (m.b.w - m.l.w) / 2, y: m.b.y - 8 - m.l.h },
      'bottom edge',
    )
    assert.equal(m.b.y - m.l.b, 8, 'the gap follows the flip')
    await hide(p, 'll')
    // with no gap the layer touches the button's top
    m = await shown(p, 'low0', 'll0')
    near(m.l, { x: m.b.r - m.l.w, y: m.b.y - m.l.h }, 'bottom edge, no gap')
    await hide(p, 'll0')
    // a layer at the end of a button at the right edge opens on the other side, the gap between them
    m = await shown(p, 'edge', 'le')
    near(m.l, { x: m.b.x - 8 - m.l.w, y: m.b.y }, 'end flips to start')
    await hide(p, 'le')
    // both at once: above and to the end's side
    m = await shown(p, 'corner', 'lc')
    near(m.l, { x: m.b.r - m.l.w, y: m.b.y - 8 - m.l.h }, 'corner')
    assert.ok(m.l.r <= 1280 && m.l.y >= 0)
  })
})

test('a button inside a card that clips is no reason to cut the layer: the layer is drawn whole beyond the card', async () => {
  const card: Node = {
    ...node('card', 'column', [
      opener('cb', 'cl', { margin: 0 }),
      layer('cl', { anchor: { side: 'bottom', gap: 4 } }, { h: 80 }),
    ]),
    style: {
      base: {
        ...fixedAt(300, 200, 200, 60),
        overflow: 'clip',
        border: { width: 1, color: 'line' },
      },
    },
  }
  await open([card], async p => {
    const m = await shown(p, 'cb', 'cl')
    const c = JSON.parse(
      await p.evaluate<string>(
        `(() => { const r = ${DOM('cb')}.parentElement.getBoundingClientRect(); return JSON.stringify({ x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }) })()`,
      ),
    ) as R
    assert.ok(
      m.l.b > c.b + 30,
      `the layer runs ${m.l.b - c.b} px past the card`,
    )
    // a point of the layer below the card's edge hits the layer, not what the card clips to
    const hit = await p.evaluate<boolean>(
      `(() => { const e = document.elementFromPoint(${m.l.x + 20}, ${c.b + 20}); return !!e && ${DOM('cl')}.contains(e) })()`,
    )
    assert.ok(hit, 'the layer is hit below the card')
  })
})

test('scrolling the page with the layer open keeps it against its button', async () => {
  const nodes = [
    {
      ...node('top', 'column'),
      style: { base: { height: px(300) } },
    },
    opener('sb', 'sl', {}),
    layer('sl', { anchor: { side: 'bottom', align: 'start', gap: 8 } }),
    {
      ...node('rest', 'column'),
      style: { base: { height: px(2000) } },
    },
  ]
  await open(nodes, async p => {
    const before = await shown(p, 'sb', 'sl')
    for (const y of [120, 280]) {
      await p.evaluate(`window.scrollTo(0, ${y})`)
      assert.ok(await until(p, `Math.round(scrollY) === ${y}`))
      await frames(p, 3)
      const b = await rectOf(p, 'sb')
      const l = await rectOf(p, 'sl')
      assert.ok(Math.abs(b.y - (before.b.y - y)) <= 0.5, 'the button scrolled')
      near(l, { x: b.x, y: b.b + 8 }, `scrolled ${y}`)
      assert.ok(await p.evaluate<boolean>(isOpen('sl')), 'still open')
    }
  })
})

test('two layers side by side and a component used twice each open against their own button', async () => {
  const master = node('root', 'column', [
    opener('go', 'pop', {}),
    layer('pop', { anchor: { side: 'bottom', align: 'start', gap: 4 } }),
  ])
  const component = { ...comp('menu', master), props: [] }
  OPENS.set('i1.go', 'i1.pop').set('i2.go', 'i2.pop')
  const use = (id: string, left: number): Node => ({
    ...node(`h${id}`, 'column', [
      { ...node(id, 'instance'), component: 'menu' },
    ]),
    style: { base: fixedAt(left, 200, 120, 40) },
  })
  const nodes = [
    use('i1', 100),
    use('i2', 700),
    opener('a', 'la', fixedAt(300, 400)),
    layer('la', { anchor: { side: 'bottom', gap: 2 } }),
    opener('c', 'lc', fixedAt(500, 400)),
    layer('lc', { anchor: { side: 'bottom', gap: 2 } }),
  ]
  await open(
    nodes,
    async p => {
      // every id a part gets from its instance is the one the button points at
      const ids = await p.evaluate<string>(
        `JSON.stringify([...document.querySelectorAll('[popover]')].map(e => e.id))`,
      )
      assert.deepEqual(JSON.parse(ids).sort(), [
        'w-i1.pop',
        'w-i2.pop',
        'w-la',
        'w-lc',
      ])
      for (const [b, l] of [
        ['i1.go', 'i1.pop'],
        ['i2.go', 'i2.pop'],
        ['a', 'la'],
        ['c', 'lc'],
        ['i2.go', 'i2.pop'],
      ] as const) {
        const m = await shown(p, b, l)
        near(
          m.l,
          {
            x: l.endsWith('pop') ? m.b.x : m.b.x + (m.b.w - m.l.w) / 2,
            y: m.b.b + (l.endsWith('pop') ? 4 : 2),
          },
          `${l} against ${b}`,
        )
        await hide(p, l)
      }
    },
    { doc: { components: [component] } },
  )
})

test('the native layer keeps what a popover gives: a click outside closes it, Escape closes it and gives focus back to the button, and opening a second closes the first', async () => {
  const nodes = [
    opener('o1', 'p1', fixedAt(200, 200)),
    layer('p1', { anchor: { side: 'bottom', gap: 4 } }),
    opener('o2', 'p2', fixedAt(500, 200)),
    layer('p2', { anchor: { side: 'bottom', gap: 4 } }),
  ]
  await open(nodes, async p => {
    const active = () =>
      p.evaluate<boolean>(`document.activeElement === ${DOM('o1')}`)
    await shown(p, 'o1', 'p1')
    // a click outside
    await p.pointer(900, 600, true)
    assert.ok(await until(p, `!${isOpen('p1')}`), 'a click outside closes it')
    // Escape, with focus back on the button
    await shown(p, 'o1', 'p1')
    await p.key('Escape', true)
    await p.key('Escape', false)
    assert.ok(await until(p, `!${isOpen('p1')}`), 'Escape closes it')
    assert.ok(await active(), 'focus is back on the button')
    // a second opens: the first closes
    await shown(p, 'o1', 'p1')
    await shown(p, 'o2', 'p2')
    assert.ok(await until(p, `!${isOpen('p1')}`), 'the first closed')
    assert.ok(await p.evaluate<boolean>(isOpen('p2')), 'the second is open')
  })
})

test('with prefers-reduced-motion nothing changes in placement', async () => {
  const { nodes, cases } = grid(150)
  const some = cases.filter((_, i) => i % 5 === 0)
  const put = async (reduced: boolean) => {
    const out: string[] = []
    await open(
      nodes,
      async p => {
        for (const [, , , b, l] of some) {
          const m = await shown(p, b, l)
          out.push(`${m.l.x},${m.l.y},${m.l.w},${m.l.h}`)
          await hide(p, l)
        }
      },
      { reduced },
    )
    return out
  }
  const plain = await put(false)
  assert.deepEqual(await put(true), plain)
  assert.ok(plain.length >= 5)
})

test('a layer that sets side end in base and bottom on the phone opens beside the button at 1280 and below it at 390, each with its gap on the facing side', async () => {
  const nodes = [
    opener('pb', 'pl', fixedAt(40, 200)),
    layer(
      'pl',
      { anchor: { side: 'end', align: 'start', gap: 12 } },
      {
        style: {
          base: {
            width: px(150),
            height: px(60),
            padding: 0,
            border: { width: 0, color: 'line' },
            anchor: { side: 'end', align: 'start', gap: 12 },
          },
          phone: { anchor: { side: 'bottom', align: 'start', gap: 6 } },
        },
      },
    ),
  ]
  await open(nodes, async p => {
    let m = await shown(p, 'pb', 'pl')
    near(m.l, { x: m.b.r + 12, y: m.b.y }, 'beside at 1280')
    await hide(p, 'pl')
    await p.setViewport(390, 800)
    await frames(p, 3)
    m = await shown(p, 'pb', 'pl')
    near(m.l, { x: m.b.x, y: m.b.b + 6 }, 'below at 390')
    await hide(p, 'pl')
    // and back
    await p.setViewport(1280, 720)
    await frames(p, 3)
    m = await shown(p, 'pb', 'pl')
    near(m.l, { x: m.b.r + 12, y: m.b.y }, 'beside again')
  })
})

test('width button makes the layer exactly as wide as a 200 px button, narrower content and wider; min-button makes it at least as wide', async () => {
  const wide = (id: string): Node => ({
    ...node(`${id}w`, 'column'),
    style: { base: { width: px(320), height: px(20) } },
  })
  const cases: [Anchor['width'], string, boolean, number][] = [
    ['button', 'narrow', false, 200],
    ['button', 'wide', true, 200],
    ['min-button', 'narrow', false, 200],
    ['min-button', 'wide', true, 320],
  ]
  const nodes: Node[] = []
  cases.forEach(([width, , big], i) => {
    const id = `w${i}`
    nodes.push(
      opener(`b${id}`, `l${id}`, fixedAt(100 + i * 300, 200, 200, 40)),
      {
        ...layer(
          `l${id}`,
          { anchor: { side: 'bottom', width, gap: 4 } },
          { kids: big ? [wide(id)] : [word(`${id}t`, 'a')] },
        ),
        style: {
          base: {
            padding: 0,
            border: { width: 0, color: 'line' },
            anchor: { side: 'bottom', width, gap: 4 },
          },
        },
      },
    )
  })
  await open(nodes, async p => {
    for (const [i, [width, what, , want]] of cases.entries()) {
      const m = await shown(p, `bw${i}`, `lw${i}`)
      assert.equal(m.b.w, 200, 'the button is 200 wide')
      assert.equal(m.l.w, want, `${width} with ${what} content`)
      await hide(p, `lw${i}`)
    }
  })
})

test("a phone anchor width beats the layer's own width of a wider layer, whichever wider layer sets it: 200 px at 390", async () => {
  const wider = ['tablet', 'md', 'sm'] as const
  const nodes: Node[] = []
  wider.forEach((own, i) => {
    nodes.push(
      opener(`ob${i}`, `ol${i}`, fixedAt(20, 100 + i * 100, 200, 40)),
      {
        ...layer(`ol${i}`, {}),
        style: {
          base: { padding: 0, border: { width: 0, color: 'line' } },
          [own]: { width: px(300), height: px(30) },
          phone: { anchor: { side: 'bottom', width: 'button', gap: 4 } },
        },
      },
    )
  })
  await open(
    nodes,
    async p => {
      for (const [i, own] of wider.entries()) {
        const m = await shown(p, `ob${i}`, `ol${i}`)
        assert.equal(m.b.w, 200, 'the button is 200 wide')
        assert.equal(m.l.w, 200, `phone anchor width after own ${own} width`)
        await hide(p, `ol${i}`)
      }
    },
    { w: 390, h: 800 },
  )
})

test('a narrower anchor that leaves the width out does not take back a width the layer sets itself, in its own layer or a wider one: 300 px at 390', async () => {
  const cases = [
    { phone: { anchor: { side: 'bottom' }, width: px(300), height: px(30) } },
    {
      tablet: { width: px(300), height: px(30) },
      phone: { anchor: { side: 'bottom' } },
    },
    {
      md: { width: px(300), height: px(30) },
      phone: { anchor: { side: 'bottom' } },
    },
  ] satisfies NonNullable<Node['style']>[]
  const nodes: Node[] = []
  cases.forEach((own, i) => {
    nodes.push(
      opener(`ob${i}`, `ol${i}`, fixedAt(20, 100 + i * 100, 200, 40)),
      {
        ...layer(`ol${i}`, {}),
        style: {
          base: {
            padding: 0,
            border: { width: 0, color: 'line' },
            anchor: { side: 'bottom', width: 'button', gap: 4 },
          },
          ...own,
        },
      },
    )
  })
  await open(
    nodes,
    async p => {
      for (const i of cases.keys()) {
        const m = await shown(p, `ob${i}`, `ol${i}`)
        assert.equal(m.l.w, 300, `case ${i}`)
        await hide(p, `ol${i}`)
      }
    },
    { w: 390, h: 800 },
  )
})

test('a layer with an anchor and a transition opening is against its button from the first frame it is drawn, and stays there while it fades out', async () => {
  const MS = 1200
  const nodes: Node[] = [
    opener('fb', 'fl', fixedAt(300, 200)),
    {
      ...layer('fl', {}),
      style: {
        base: {
          width: px(150),
          height: px(60),
          padding: 0,
          border: { width: 0, color: 'line' },
          opacity: 0,
          anchor: { side: 'bottom', align: 'start', gap: 8 } as Anchor,
          transition: {
            what: 'opacity',
            ms: MS,
            ease: 'smooth',
            opening: true,
          },
        },
        open: { opacity: 1 },
      },
    },
  ]
  await open(nodes, async p => {
    await p.evaluate(`(() => {
      const el = ${DOM('fl')}, b = ${DOM('fb')}, out = []
      let on = true
      const loop = () => {
        if (!on) return
        const c = getComputedStyle(el)
        if (c.display !== 'none') {
          const r = el.getBoundingClientRect(), k = b.getBoundingClientRect()
          out.push({ x: r.x - k.x, y: r.y - k.bottom, o: parseFloat(c.opacity), open: el.matches(':popover-open') })
        }
        requestAnimationFrame(loop)
      }
      loop()
      window.__stop = () => { on = false; return out }
    })()`)
    await click(p, 'fb')
    assert.ok(await until(p, `getComputedStyle(${DOM('fl')}).opacity === '1'`))
    await frames(p, 4)
    const opening =
      await p.evaluate<{ x: number; y: number; o: number; open: boolean }[]>(
        `window.__stop()`,
      )
    assert.ok(opening.length > 4, 'frames were sampled')
    // against the button in every frame: its left edge on the button's, 8 px below it
    for (const f of opening) {
      assert.equal(f.x, 0, JSON.stringify(f))
      assert.equal(f.y, 8, JSON.stringify(f))
    }
    assert.ok(
      opening.some(f => f.o > 0.02 && f.o < 0.98),
      'it faded in',
    )
    // out
    await p.evaluate(`(() => {
      const el = ${DOM('fl')}, b = ${DOM('fb')}, out = []
      let on = true
      const loop = () => {
        if (!on) return
        const c = getComputedStyle(el)
        if (c.display !== 'none') {
          const r = el.getBoundingClientRect(), k = b.getBoundingClientRect()
          out.push({ x: r.x - k.x, y: r.y - k.bottom, o: parseFloat(c.opacity), open: el.matches(':popover-open') })
        }
        requestAnimationFrame(loop)
      }
      loop()
      window.__stop = () => { on = false; return out }
    })()`)
    await p.key('Escape', true)
    await p.key('Escape', false)
    assert.ok(
      await until(p, `getComputedStyle(${DOM('fl')}).display === 'none'`),
    )
    await frames(p, 2)
    const closing =
      await p.evaluate<{ x: number; y: number; o: number; open: boolean }[]>(
        `window.__stop()`,
      )
    assert.ok(closing.length > 4, 'frames were sampled')
    for (const f of closing) {
      assert.equal(f.x, 0, JSON.stringify(f))
      assert.equal(f.y, 8, JSON.stringify(f))
    }
    assert.ok(
      closing.some(f => !f.open && f.o > 0.02 && f.o < 0.98),
      'it faded out, closed and still against the button',
    )
  })
})

/** The menu of the kit: a layer of items, one of which opens a submenu at the side of the item. */
const menus = (inside: boolean): Node[] => {
  const sub = layer(
    'sub',
    { anchor: { side: 'end', align: 'start', gap: 0 } },
    { w: 120, h: 40, kids: [word('subt', 'child')] },
  )
  const item = opener('item', 'sub', { width: px(180), height: px(32) })
  const menu = layer(
    'menu',
    { anchor: { side: 'bottom', align: 'start', gap: 4 } },
    {
      w: 200,
      h: 120,
      kids: [item, word('more', 'more'), ...(inside ? [sub] : [])],
    },
  )
  return [
    opener('top', 'menu', fixedAt(200, 100)),
    menu,
    ...(inside ? [] : [sub]),
  ]
}

for (const inside of [true, false])
  test(`a menu inside a menu, with the child layer written ${inside ? 'inside' : 'beside'} the parent: the child opens against its item at the end, the parent stays open, Escape closes the child and then the parent, and a click outside closes both`, async () => {
    await open(menus(inside), async p => {
      await shown(p, 'top', 'menu')
      const m = await shown(p, 'item', 'sub')
      near(m.l, { x: m.b.r, y: m.b.y }, 'the child is at the end of its item')
      assert.ok(await p.evaluate<boolean>(isOpen('menu')), 'the parent is open')
      const esc = async () => {
        await p.key('Escape', true)
        await p.key('Escape', false)
      }
      await esc()
      assert.ok(await until(p, `!${isOpen('sub')}`), 'Escape closes the child')
      assert.ok(await p.evaluate<boolean>(isOpen('menu')), 'the parent stays')
      await esc()
      assert.ok(
        await until(p, `!${isOpen('menu')}`),
        'Escape closes the parent',
      )
      // a click outside closes both
      await shown(p, 'top', 'menu')
      await shown(p, 'item', 'sub')
      await p.pointer(1000, 600, true)
      assert.ok(
        await until(p, `!${isOpen('sub')} && !${isOpen('menu')}`),
        'a click outside closes both',
      )
    })
  })

test("a layer whose opener a state hides while the layer is open is drawn in the window's top-left corner, its gap left on the margin", async () => {
  const nodes: Node[] = [
    {
      ...node('holder', 'column', [
        {
          ...opener('hb', 'hl', fixedAt(400, 300), 'show-popover'),
          style: {
            base: fixedAt(400, 300),
            when: [{ state: 'gone', is: 'on', decl: { hidden: true } }],
          },
        },
        {
          ...node('hide', 'button'),
          props: { label: 'hide' },
          style: { base: fixedAt(100, 100) },
          on: [{ on: 'click', do: { set: 'gone', to: 'on' } }],
        },
      ]),
      state: [{ name: 'gone', values: 'on-off', initial: 'off' }],
    },
    {
      ...layer('hl', { anchor: { side: 'bottom', gap: 4 } }),
      props: { layer: 'popover-manual' },
    },
  ]
  await open(nodes, async p => {
    const m = await shown(p, 'hb', 'hl')
    near(
      m.l,
      { x: m.b.x + (m.b.w - m.l.w) / 2, y: m.b.b + 4 },
      'open at the button',
    )
    await click(p, 'hide')
    assert.ok(
      await until(p, `getComputedStyle(${DOM('hb')}).display === 'none'`),
      'the opener is gone',
    )
    await frames(p, 3)
    assert.ok(await p.evaluate<boolean>(isOpen('hl')), 'the layer stays open')
    const l = await rectOf(p, 'hl')
    // measured in Chrome 159: with its opener not drawn the layer has nothing to sit against and is drawn in the window's top-left corner, only its gap left on the margin
    assert.deepEqual([l.x, l.y], [0, 4])
  })
})

test('an anchored layer in a row of a repeated list is taken: its row has the one button that opens it', async () => {
  const row: Node = {
    ...node('row', 'column', [
      opener('rb', 'rl', {}),
      layer('rl', { anchor: { side: 'bottom', gap: 4 } }),
    ]),
  }
  const list: Node = {
    ...node('plist', 'list', [row]),
    repeat: { source: 'projects', max: 3 },
  }
  const doc = siteWith([list])
  const problems = validateSite(doc, sampleRegistry()).map(x => [
    x.path,
    x.message,
  ])
  assert.deepEqual(problems, [])
})

// wave 4 seam 2: md and sm take an anchor as tablet and phone do
test('a layer that sets side end in base, top in md and bottom in sm opens beside the button at 1280, above it at 700 and below it at 620, each with its gap on the facing side', async () => {
  const nodes = [
    opener('mb', 'ml', fixedAt(40, 300)),
    layer(
      'ml',
      {},
      {
        style: {
          base: {
            width: px(150),
            height: px(60),
            padding: 0,
            border: { width: 0, color: 'line' },
            anchor: { side: 'end', align: 'start', gap: 12 },
          },
          md: { anchor: { side: 'top', align: 'start', gap: 8 } },
          sm: { anchor: { side: 'bottom', align: 'start', gap: 6 } },
        },
      },
    ),
  ]
  await open(nodes, async p => {
    let m = await shown(p, 'mb', 'ml')
    near(m.l, { x: m.b.r + 12, y: m.b.y }, 'beside at 1280')
    await hide(p, 'ml')
    await p.setViewport(700, 800)
    await frames(p, 3)
    m = await shown(p, 'mb', 'ml')
    near(m.l, { x: m.b.x, y: m.b.y - 8 - m.l.h }, 'above at 700 (md)')
    await hide(p, 'ml')
    await p.setViewport(620, 800)
    await frames(p, 3)
    m = await shown(p, 'mb', 'ml')
    near(m.l, { x: m.b.x, y: m.b.b + 6 }, 'below at 620 (sm)')
  })
})

/** A popover as wide as its words: nothing but the anchor and what a case adds. */
const worded = (words: string, base: object, more: object = {}): Node => ({
  ...node('tip', 'row', [word('tipt', words)]),
  props: { layer: 'popover-auto' },
  style: {
    base: {
      padding: [4, 8, 4, 8],
      border: { width: 0, color: 'line' },
      ...base,
    },
    ...more,
  },
})
const LONG = 'A longer sentence that goes on and on. '.repeat(8).trim()
/** Opens the one layer and gives its box and its button's. */
const shownAt = async (p: Page): Promise<{ tip: R; b: R }> => {
  await p.evaluate(`${DOM('b')}.click()`)
  assert.ok(
    await until(p, `document.getElementById('w-tip').matches(':popover-open')`),
  )
  await frames(p, 3)
  return { tip: await rectOf(p, 'tip'), b: await rectOf(p, 'b') }
}
const same = (a: number, b: number, why: string) =>
  assert.ok(Math.abs(a - b) < 1, `${why}: ${a} is not ${b}`)

test('a layer as wide as its words keeps that width near the edge and flips when it does not fit, at every distance, on both sides', async () => {
  for (const fit of [{}, { width: 'fit' }])
    for (const side of ['end', 'start'] as const) {
      let whole = 0
      for (const space of [400, 120, 80, 60, 45, 35]) {
        const left = side === 'end' ? 1280 - 100 - space : space
        await open(
          [
            opener('b', 'tip', fixedAt(left, 300)),
            worded('Add to library', { anchor: { side, gap: 4 }, ...fit }),
          ],
          async p => {
            const { tip, b } = await shownAt(p)
            whole ||= tip.w
            same(tip.w, whole, `width at ${side} ${space}`)
            const there = whole + 4 <= space
            if ((side === 'end') === there) same(tip.x, b.r + 4, 'after it')
            else same(tip.r, b.x - 4, 'before it')
          },
        )
      }
    }
})

test('a layer as wide as its words that starts or ends with its button flips to the other end near the edge, above and below, also in a right-to-left page', async () => {
  for (const side of ['bottom', 'top'] as const)
    for (const align of ['start', 'end'] as const)
      for (const rtl of [false, true]) {
        // the edge the layer would run into
        const right = (align === 'start') !== rtl
        await open(
          [
            opener('b', 'tip', fixedAt(right ? 1220 : 10, 300, 50)),
            worded('Add to library', { anchor: { side, align } }),
          ],
          async p => {
            if (rtl) await p.evaluate(`document.documentElement.dir = 'rtl'`)
            const { tip, b } = await shownAt(p)
            assert.ok(tip.h < 40, `one line: ${tip.h}`)
            if (right) same(tip.r, b.r, `${side} ${align} ${rtl}`)
            else same(tip.x, b.x, `${side} ${align} ${rtl}`)
          },
        )
      }
})

test('a long text wraps and never goes past the window, at 1280 and at 390 px, on every side and align, with no maximum, with one, and where it fits nowhere', async () => {
  for (const [w, left] of [
    [1280, 600],
    [390, 150],
    [390, 280],
  ] as const)
    for (const side of ['bottom', 'top', 'start', 'end'] as const)
      for (const align of ['start', 'center', 'end'] as const)
        await open(
          [
            opener('b', 'tip', fixedAt(left, 330, 90)),
            worded(LONG, { anchor: { side, align, gap: 4 } }),
          ],
          async p => {
            const { tip, b } = await shownAt(p)
            const at = `${w} ${left} ${side} ${align} ${JSON.stringify(tip)}`
            assert.ok(tip.x >= -0.5 && tip.r <= w + 0.5, at)
            assert.ok(tip.h > 40, `wraps: ${at}`)
            assert.ok(tip.w > 200, `not squeezed: ${at}`)
            // it covers its button nowhere
            assert.ok(
              tip.b <= b.y + 1 ||
                tip.y >= b.b - 1 ||
                tip.r <= b.x + 1 ||
                tip.x >= b.r - 1,
              `beside: ${at}`,
            )
          },
          { w, h: 700 },
        )
  for (const [max, w] of [
    [300, 1280],
    [300, 390],
    [600, 390],
  ] as const)
    for (const side of ['end', 'bottom'] as const)
      await open(
        [
          opener('b', 'tip', fixedAt(w === 390 ? 150 : 600, 330, 90)),
          worded(LONG, {
            anchor: { side, align: 'start' },
            maxWidth: px(max),
          }),
        ],
        async p => {
          const { tip } = await shownAt(p)
          same(tip.w, Math.min(max, w), `${max} at ${w} ${side}`)
          assert.ok(tip.x >= -0.5 && tip.r <= w + 0.5)
        },
        { w, h: 700 },
      )
  // taller than the window wherever it goes
  await open(
    [
      opener('b', 'tip', fixedAt(150, 80, 90)),
      worded(LONG.repeat(6), { anchor: { side: 'end' } }),
    ],
    async p => {
      const { tip } = await shownAt(p)
      assert.ok(tip.w <= 390.5, `${tip.w}`)
    },
    { w: 390, h: 200 },
  )
})

test('a layer that fits nowhere stays inside the window, with every kind of maximum, in the base or in one width layer', async () => {
  const letters = (n: number) => LONG.repeat(9).slice(0, n).trim()
  const bad: string[] = []
  for (const [w, h, n, base, more] of [
    [390, 300, 624, { side: 'end' }, { base: { maxWidth: px(480) } }],
    [
      390,
      300,
      624,
      { side: 'bottom', align: 'start' },
      { base: { maxWidth: px(480) } },
    ],
    [1280, 200, 1800, { side: 'end' }, { phone: { maxWidth: px(300) } }],
    [390, 200, 1800, { side: 'end' }, { base: { maxWidth: 'none' } }],
    [390, 300, 624, { side: 'end', gap: 4 }, {}],
    [390, 200, 1800, { side: 'end', gap: 64 }, {}],
    [390, 200, 1800, { side: 'start' }, { phone: { maxWidth: px(600) } }],
    [390, 200, 1800, { side: 'end' }, { base: { maxWidth: 'fill' } }],
    [390, 200, 1800, { side: 'end' }, { base: { maxWidth: { fillLess: 20 } } }],
    [
      390,
      200,
      1800,
      { side: 'end' },
      { base: { maxWidth: px(300) }, phone: { maxWidth: 'none' } },
    ],
  ] as const) {
    const { base: own = {}, ...layers } = more as Record<string, object>
    await open(
      [
        opener('b', 'tip', fixedAt(w / 2 - 45, h / 2 - 20, 90)),
        worded(letters(n), { anchor: base, ...own }, layers),
      ],
      async p => {
        const { tip } = await shownAt(p)
        if (tip.x < -0.5 || tip.r > w + 0.5)
          bad.push(
            `${w}x${h} ${JSON.stringify([base, more])}: ${tip.x} to ${tip.r}`,
          )
      },
      { w, h },
    )
  }
  assert.deepEqual(bad, [])
})

test("a maximum set in a state's layer or at a width of its container stands beside an anchor in a width layer", async () => {
  const anchors = {
    anchor: { side: 'bottom', align: 'start' } as Anchor,
  }
  const at = async (more: object, why: string) => {
    const tip = worded(LONG, anchors, {
      phone: { anchor: { side: 'bottom', align: 'start', gap: 2 } },
      ...more,
    })
    const b = opener('b', 'tip', { width: px(90), height: px(40) })
    for (const w of [1280, 390])
      await open(
        [
          {
            ...node('holder', 'column', [b, tip]),
            style: { base: { queryWidth: true, width: 'fill' } },
            state: [{ name: 's', values: ['on', 'off'], initial: 'on' }],
          } as Node,
        ],
        async p => {
          await p.setScheme('dark')
          const { tip } = await shownAt(p)
          same(tip.w, 200, `${why} at ${w}`)
        },
        { w },
      )
  }
  const max = { maxWidth: px(200) }
  await at({ dark: max }, 'dark')
  await at({ open: max }, 'open')
  await at({ when: [{ state: 's', is: 'on', decl: max }] }, 'when')
  await at({ atWidth: [{ min: 120, decl: max }] }, 'atWidth')
})

test('a width of its own stands, in the base and in any width layer, beside an anchor and where the layer does not fit', async () => {
  const at = async (
    w: number,
    base: object,
    more: object,
    want: number | 'words',
  ) =>
    open(
      [
        opener('b', 'tip', fixedAt(w - 160, 300)),
        worded('Add to library', { anchor: { side: 'end' }, ...base }, more),
      ],
      async p => {
        const { tip } = await shownAt(p)
        const why = JSON.stringify([w, base, more])
        if (want === 'words')
          assert.ok(tip.w > 90 && tip.w < 140 && tip.h < 40, `${why} ${tip.w}`)
        else same(tip.w, want, why)
      },
      { w },
    )
  await at(1280, { width: px(220) }, {}, 220)
  await at(1280, { minWidth: px(180) }, {}, 180)
  await at(1280, { anchor: { side: 'end', width: 'button' } }, {}, 100)
  await at(1280, { anchor: { side: 'end', width: 'min-button' } }, {}, 'words')
  // `fill` is the room beside the button, as before
  await at(1280, { width: 'fill' }, {}, 60)
  for (const [layer, w] of [
    ['tablet', 1000],
    ['md', 760],
    ['sm', 630],
    ['phone', 390],
  ] as const) {
    await at(w, {}, { [layer]: { width: px(190) } }, 190)
    await at(1280, {}, { [layer]: { width: px(190) } }, 'words')
    await at(w, { width: px(190) }, { [layer]: { width: 'fit' } }, 'words')
    await at(
      w,
      { anchor: { side: 'end', width: 'button' } },
      { [layer]: { anchor: { side: 'end' } } },
      'words',
    )
    await at(
      w,
      {},
      { [layer]: { anchor: { side: 'end', width: 'button' } } },
      100,
    )
  }
})

test('a layer that fits on neither side opens under its button, over it for a top one, with its words whole; a hover card with blocks and a submenu do too', async () => {
  const words = 'A tooltip with rather more words'
  for (const side of ['end', 'start', 'top'] as const)
    await open(
      [
        opener('b', 'tip', fixedAt(60, 300, 270)),
        worded(words, {
          anchor: { side, align: side === 'top' ? 'start' : 'center', gap: 6 },
          width: 'fit',
        }),
      ],
      async p => {
        const { tip, b } = await shownAt(p)
        assert.ok(tip.h < 40, `one line: ${tip.w} x ${tip.h}`)
        if (side === 'top') same(tip.b, b.y - 6, 'over it')
        else same(tip.y, b.b + 6, 'under it')
      },
      { w: 390, h: 700 },
    )
  const card: Node = {
    ...worded('', { anchor: { side: 'end', gap: 4 } }),
    kind: 'column',
    children: [
      word('c1', 'The framework that writes one document'),
      node('c2', 'row', [word('c3', 'Joined'), word('c4', 'December 2026')]),
    ],
  }
  let whole = 0
  for (const left of [500, 1120])
    await open([opener('b', 'tip', fixedAt(left, 300)), card], async p => {
      const { tip, b } = await shownAt(p)
      whole ||= tip.w
      same(tip.w, whole, 'the card')
      if (left === 1120) same(tip.r, b.x - 4, 'flipped')
    })
  const menu = (id: string, side: string, kids: Node[]): Node => ({
    ...node(id, 'column', kids),
    props: { layer: 'popover-auto', keys: 'arrows' },
    style: { base: { anchor: { side, align: 'start' } as Anchor } },
  })
  await open(
    [
      opener('b', 'tip', fixedAt(1150, 300)),
      menu('tip', 'bottom', [
        word('m1', 'Team'),
        opener('sub', 'inner'),
        menu('inner', 'end', [word('s1', 'Invite by email address')]),
      ]),
    ],
    async p => {
      const { tip } = await shownAt(p)
      await p.evaluate(`${DOM('sub')}.click()`)
      await frames(p, 3)
      const inner = await rectOf(p, 'inner'),
        sub = await rectOf(p, 'sub')
      assert.ok(tip.r <= 1280.5 && inner.x >= 0)
      assert.ok(inner.h < 50, `one line: ${inner.w} x ${inner.h}`)
      same(inner.r, sub.x, 'the submenu flips to the other side')
    },
  )
})

test('an arrow stays between the layer and its button: on every side, after a flip, at the window edge and as the page scrolls', async () => {
  const at = (left: number, top: number) => ({
    position: 'absolute' as const,
    inset: { top: px(top), left: px(left) },
    width: px(60),
    height: px(20),
  })
  for (const [side, left, top, scroll] of [
    ['bottom', 400, 200, 0],
    ['top', 400, 200, 0],
    ['start', 400, 200, 0],
    ['end', 400, 200, 0],
    // no room: each opens on the other side
    ['bottom', 400, 575, 0],
    ['top', 400, 5, 0],
    ['start', 5, 200, 0],
    ['end', 735, 200, 0],
    // pushed along the side by the window
    ['bottom', 0, 200, 0],
    // a scroll that leaves no room above
    ['top', 400, 200, 170],
  ] as const)
    await open(
      [
        {
          ...node('far', 'box', [
            opener('o', 'p', at(left, top)),
            layer(
              'p',
              { anchor: { side, gap: 8 } },
              {
                kids: [
                  word('pt'),
                  {
                    ...node('ar', 'box'),
                    style: {
                      base: {
                        arrow: true,
                        width: px(10),
                        height: px(10),
                        rotate: 45,
                      },
                    },
                  },
                ],
              },
            ),
          ]),
          style: {
            base: {
              position: 'absolute',
              inset: { top: px(0), left: px(0) },
              width: px(800),
              height: px(2000),
            },
          },
        } as Node,
      ],
      async p => {
        let { b, l } = await shown(p, 'o', 'p')
        if (scroll) {
          await p.evaluate(`scrollTo(0,${scroll})`)
          await frames(p, 4)
          b = await rectOf(p, 'o')
          l = await rectOf(p, 'p')
        }
        // the arrow has no id of its own: it is the last block of the layer
        const a = JSON.parse(
          await p.evaluate<string>(
            `(() => { const r = ${DOM('p')}.lastElementChild.getBoundingClientRect(); return JSON.stringify({ x: r.x, y: r.y, w: r.width, h: r.height }) })()`,
          ),
        ) as R
        const c = { x: a.x + a.w / 2, y: a.y + a.h / 2 }
        const mid = { x: b.x + b.w / 2, y: b.y + b.h / 2 }
        const hold = (lo: number, v: number, hi: number) =>
          Math.min(Math.max(lo, v), hi)
        const what = `${side} at ${left},${top}`
        // on the edge that faces the button, level with the middle of the button
        assert.ok(
          Math.abs(c.x - hold(l.x, mid.x, l.r)) <= 1,
          `${what}: x ${c.x}`,
        )
        assert.ok(
          Math.abs(c.y - hold(l.y, mid.y, l.b)) <= 1,
          `${what}: y ${c.y}`,
        )
        assert.ok(
          [l.x, l.r].some(v => Math.abs(c.x - v) <= 1) ||
            [l.y, l.b].some(v => Math.abs(c.y - v) <= 1),
          `${what}: on an edge`,
        )
      },
      { w: 800, h: 600 },
    )
})
