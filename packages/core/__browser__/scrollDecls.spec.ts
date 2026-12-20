import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Node } from '../src/index.ts'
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
) {
  const r = compilePage(
    siteWith(doc, { languages: [{ code: 'en' }, { code: 'fa', dir: 'rtl' }] }),
    'home',
    { registry: sampleRegistry(), mode: 'live', lang },
  )
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const p = await browser.newPage()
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
