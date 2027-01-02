import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Decl, type Node, type Style } from '../src/index.ts'
import { node, sampleRegistry, siteWith } from '../__tests__/kit.ts'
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
const card = (id: string): Node => ({
  ...node(id, 'box'),
  style: {
    base: {
      snap: true,
      width: { n: 200, unit: 'px' },
      height: { n: 40, unit: 'px' },
    },
  },
})
/** A 300 px row of three 200 px cards: it overflows and scrolls along its inline axis. */
const scroller = (id: string, d: object, cards = 3): Node => ({
  ...node(
    id,
    'row',
    Array.from({ length: cards }, (_, i) => card(`${id}${i}`)),
  ),
  style: {
    base: { overflow: 'scroll-x', width: { n: 300, unit: 'px' }, ...d },
  },
})
const FULL = {
  scrollbar: 'none',
  scrollPadding: 4,
  overscroll: 'contain',
  edgeFade: true,
}

async function open(
  doc: Node[],
  run: (p: Page) => Promise<void>,
  lang?: string,
  b: Browser = browser,
) {
  const r = compilePage(
    siteWith(doc, { languages: [{ code: 'en' }, { code: 'fa', dir: 'rtl' }] }),
    'home',
    { registry: sampleRegistry(), mode: 'live', lang },
  )
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const p = await b.newPage()
  try {
    await p.answer(async u =>
      u === url
        ? { type: 'text/html', body: r.html }
        : u === url + 'favicon.ico'
          ? { type: 'image/x-icon', body: '' }
          : undefined,
    )
    await p.setViewport(1000, 700)
    await p.goto(url, 15000)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

/** The element's computed values, read in the page: the four decls, the bar's height, and the two fade lengths the mask resolved to. */
const read = (p: Page, id: number) =>
  p.evaluate<Record<string, string | number>>(
    `(() => {
      const e = [...document.querySelectorAll('*')].filter(x => getComputedStyle(x).overflowX === 'auto')[${id}]
      const c = getComputedStyle(e)
      return {
        bar: c.scrollbarWidth,
        pad: c.scrollPaddingTop + ' ' + c.scrollPaddingLeft,
        over: c.overscrollBehaviorX + ' ' + c.overscrollBehaviorY,
        barH: e.offsetHeight - e.clientHeight,
        mask: c.maskImage,
        efs: c.getPropertyValue('--s-efs').trim(),
        efe: c.getPropertyValue('--s-efe').trim(),
      }
    })()`,
  )
/** The two fade lengths, read on each frame until they are `want` or 5 s have passed: a scroll timeline has no value before the page's first sample of it. */
const fades = (p: Page, id: number, want: [string, string]) =>
  p.evaluate<[string, string]>(
    `new Promise(res => {
      const e = [...document.querySelectorAll('*')].filter(x => getComputedStyle(x).overflowX === 'auto')[${id}]
      const want = ${JSON.stringify(want)}, t0 = performance.now()
      const f = () => {
        const c = getComputedStyle(e)
        const got = [c.getPropertyValue('--s-efs').trim(), c.getPropertyValue('--s-efe').trim()]
        if ((got[0] === want[0] && got[1] === want[1]) || performance.now() - t0 > 5000) res(got)
        else requestAnimationFrame(f)
      }
      f()
    })`,
  )
const scrollTo = (p: Page, id: number, x: number | 'end') =>
  p.evaluate(
    `(() => {
      const e = [...document.querySelectorAll('*')].filter(x => getComputedStyle(x).overflowX === 'auto')[${id}]
      e.scrollLeft = ${x === 'end' ? 'e.scrollWidth' : x}
      return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
    })()`,
  )

test('the four decls reach the computed style of a scrolling row', async () => {
  await open(
    [scroller('s', FULL), scroller('t', { scrollbar: 'thin' })],
    async p => {
      const s = await read(p, 0)
      assert.equal(s.bar, 'none')
      assert.equal(s.pad, '4px 4px')
      assert.equal(s.over, 'contain auto')
      assert.equal(s.barH, 0, 'no bar takes room, whatever the scrollbar style')
      assert.equal((await read(p, 1)).bar, 'thin')
    },
  )
})

const NONE = 'calc(0% + (0 * min(12%, 40px)))'
const FULL_LEN = 'calc(0% + min(12%, 40px))'

test('edgeFade fades the start only once the row has scrolled, and the end only until it has reached it', async () => {
  await open([scroller('s', FULL)], async p => {
    const at = async (
      x: number | 'end',
      want: [string, string],
      why: string,
    ) => {
      await scrollTo(p, 0, x)
      assert.deepEqual(await fades(p, 0, want), want, why)
    }
    await at(0, [NONE, FULL_LEN], 'at the start only the end fades')
    await at(100, [FULL_LEN, FULL_LEN], 'inside both fade')
    await at('end', [FULL_LEN, NONE], 'at the end only the start fades')
    const r = await read(p, 0)
    assert.match(
      String(r.mask),
      /^linear-gradient\(to right, rgba\(0, 0, 0, 0\) 0px, rgb\(0, 0, 0\) calc\(0% \+ min\(12%, 40px\)\), rgb\(0, 0, 0\) calc\(100% - \(0 \* min\(12%, 40px\)\)\), rgba\(0, 0, 0, 0\) 100%\)$/,
    )
  })
})

test('a row that fits fades neither end, and a row without edgeFade has no mask', async () => {
  await open(
    [
      scroller('fits', { ...FULL, width: { n: 300, unit: 'px' } }, 1),
      scroller('plain', { scrollbar: 'none' }),
    ],
    async p => {
      // past the first sample, so a fade that did play would show
      await scrollTo(p, 0, 0)
      // the first row does not scroll: its overflow is auto, so it is found by index among the two that are
      const fits = await read(p, 0)
      assert.equal(fits.efs, '0px')
      assert.equal(fits.efe, '0px')
      const plain = await read(p, 1)
      assert.equal(plain.mask, 'none')
      assert.equal(plain.efs, '0px', 'its registered initial value')
    },
  )
})

test('the phone layer turns the fade off, and the row has no mask there', async () => {
  const phone = scroller('s', FULL)
  phone.style = {
    ...phone.style,
    phone: { edgeFade: false, scrollbar: 'thin' },
  } as Node['style']
  await open([phone], async p => {
    assert.notEqual((await read(p, 0)).mask, 'none')
    await p.setViewport(500, 700)
    const r = await read(p, 0)
    assert.equal(r.mask, 'none')
    assert.equal(r.bar, 'thin')
  })
})

test('a right-to-left page fades the start where the row starts, on the right', async () => {
  await open(
    [scroller('s', FULL)],
    async p => {
      const r = await read(p, 0)
      assert.match(String(r.mask), /^linear-gradient\(to left,/)
      assert.deepEqual(
        await fades(p, 0, [NONE, FULL_LEN]),
        [NONE, FULL_LEN],
        'its start is its right edge',
      )
      // scrolling to the end of an rtl row is a negative scrollLeft, and its end is the left edge
      await scrollTo(p, 0, -1000)
      assert.deepEqual(await fades(p, 0, [FULL_LEN, NONE]), [FULL_LEN, NONE])
    },
    'fa',
  )
})

/** A 240 x 100 px vertical scroll pane holding one 40 px fill-width child (fits until cloned). */
const pane = (id: string, base: Decl = {}, extra: Style = {}): Node => ({
  ...node(id, 'box', [
    {
      ...node(`${id}in`, 'box'),
      style: { base: { width: 'fill', height: { n: 40, unit: 'px' } } },
    },
  ]),
  style: {
    ...extra,
    base: {
      overflow: 'scroll-y',
      width: { n: 240, unit: 'px' },
      height: { n: 100, unit: 'px' },
      ...base,
    },
  },
})
type PaneBox = {
  gutter: string
  bar: number
  clientW: number
  childW: number
  over: boolean
  left: number
  right: number
}
const readPane = (p: Page, id: number) =>
  p.evaluate<PaneBox>(
    `(() => {
      const e = [...document.querySelectorAll('*')].filter(x => getComputedStyle(x).overflowY === 'auto')[${id}]
      const er = e.getBoundingClientRect(), cr = e.firstElementChild.getBoundingClientRect()
      return {
        gutter: getComputedStyle(e).scrollbarGutter,
        bar: e.offsetWidth - e.clientWidth,
        clientW: e.clientWidth,
        childW: Math.round(cr.width),
        over: e.scrollHeight > e.clientHeight,
        left: Math.round(cr.left - er.left),
        right: Math.round(er.right - cr.right),
      }
    })()`,
  )
const fillPane = (p: Page, id: number, over: boolean) =>
  p.evaluate(
    `(() => {
      const e = [...document.querySelectorAll('*')].filter(x => getComputedStyle(x).overflowY === 'auto')[${id}]
      while (e.children.length > 1) e.lastElementChild.remove()
      if (${over})
        for (let i = 0; i < 3; i++) e.append(e.firstElementChild.cloneNode(true))
      return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
    })()`,
  )

test('scrollbarGutter keeps classic vertical pane width stable before and after overflow, resets on phone, and follows RTL', async () => {
  const opened = await openBrowser({
    dropArgs: ['--hide-scrollbars'],
    addArgs: ['--disable-features=OverlayScrollbar'],
  })
  assert.ok(opened.ok, JSON.stringify(opened))
  try {
    for (const [lang, rtl] of [
      [undefined, false],
      ['fa', true],
    ] as const) {
      await open(
        [
          pane('plain'),
          pane(
            'stable',
            { scrollbarGutter: 'stable' },
            rtl ? {} : { phone: { scrollbarGutter: 'auto' } },
          ),
        ],
        async p => {
          const [plain0, stable0] = [await readPane(p, 0), await readPane(p, 1)]
          assert.equal(plain0.gutter, 'auto')
          assert.equal(stable0.gutter, 'stable')
          assert.ok(!plain0.over && !stable0.over)
          assert.deepEqual([plain0.clientW, plain0.childW], [240, 240])
          assert.deepEqual([plain0.left, plain0.right], [0, 0])
          await fillPane(p, 0, true)
          await fillPane(p, 1, true)
          const [plain1, stable1] = [await readPane(p, 0), await readPane(p, 1)]
          assert.ok(plain1.over && stable1.over && plain1.bar > 0)
          const inner = 240 - plain1.bar
          const gaps = rtl ? [plain1.bar, 0] : [0, plain1.bar]
          assert.deepEqual([plain1.clientW, plain1.childW], [inner, inner])
          assert.deepEqual([plain1.left, plain1.right], gaps)
          for (const s of [stable0, stable1]) {
            assert.deepEqual([s.clientW, s.childW], [inner, inner])
            assert.deepEqual([s.left, s.right], gaps)
          }
          if (!rtl) {
            await fillPane(p, 1, false)
            await p.setViewport(500, 700)
            const phone0 = await readPane(p, 1)
            assert.equal(phone0.gutter, 'auto')
            assert.deepEqual([phone0.clientW, phone0.childW], [240, 240])
            await fillPane(p, 1, true)
            assert.equal((await readPane(p, 1)).clientW, inner)
          }
        },
        lang,
        opened.browser,
      )
    }
  } finally {
    await opened.browser.close()
  }
})

test('overscroll "auto" holds in whatever layers and entries apply together, and "contain" changes no overflow', async () => {
  const size = { width: { n: 200, unit: 'px' }, height: { n: 40, unit: 'px' } }
  const block = (id: string, style: Style): Node => ({
    ...node(id, 'box', [card(`${id}c`)]),
    state: [
      { name: 'one', values: 'on-off', initial: 'on' },
      { name: 'two', values: 'on-off', initial: 'on' },
    ] as Node['state'],
    style: { ...style, base: { ...size, ...style.base } as Decl },
  })
  const on = (state: string, decl: Decl) => ({ state, is: 'on', decl })
  const y = { overflow: 'scroll-y' } as const
  const auto = { overscroll: 'auto' } as const
  await open(
    [
      block('a', { base: { ...y, ...auto } }),
      block('b', { base: { ...y, ...auto }, phone: { overflow: 'scroll' } }),
      block('c', { base: { ...y, ...auto }, phone: { overscroll: 'contain' } }),
      block('d', {
        base: { ...y, ...auto },
        when: [
          on('one', { overflow: 'clip' }),
          on('two', { overscroll: 'contain' }),
        ],
      }),
      block('e', {
        base: y,
        when: [on('one', auto)],
        phone: { overflow: 'scroll' },
      }),
      block('f', {
        base: y,
        when: [on('one', auto), on('two', { overflow: 'scroll' })],
      }),
      block('g', { base: { ...y, overscroll: 'contain' }, phone: auto }),
      // what an outer block lets through, an inner one does not
      {
        ...block('h', { base: { ...y, ...auto } }),
        children: [
          {
            ...block('i', { base: y, hover: auto }),
            state: [{ name: 'inner', values: 'on-off', initial: 'on' }],
          },
        ],
      },
    ],
    async p => {
      await p.setViewport(390, 700)
      // in the order of the page, each block holds the state
      const got = await p.evaluate<string[]>(
        `[...document.querySelectorAll('[data-s-one],[data-s-inner]')].map(e=>{const s=getComputedStyle(e);return [s.overflowY,s.overscrollBehaviorX,s.overscrollBehaviorY].join(' ')})`,
      )
      assert.deepEqual(got, [
        'auto auto auto',
        'auto auto auto',
        'auto contain contain',
        'clip contain contain',
        'auto auto auto',
        'auto auto auto',
        'auto auto auto',
        'auto auto auto',
        'auto contain contain',
      ])
    },
  )
})
