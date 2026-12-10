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
async function open(
  nodes: Node[],
  run: (p: Page) => Promise<void>,
  reduced = false,
) {
  const r = compilePage(siteWith(nodes), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(r.problems))
  const files = new Map((r.assets ?? []).map(a => [url + a.path, a.content]))
  assert.ok(files.has(url + '_culm/pointer.js'))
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
    await p.setViewport(800, 600)
    await p.setReducedMotion(reduced)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

const px = (n: number) => ({ n, unit: 'px' }) as const
// Every stage sits away from the viewport origin, at (300, 200) to (700, 400): a fresh tab's mouse is at the origin, and Chrome may send a move there once the page has laid out, which must not reach a stage and write the pointer variables before a test has moved anything. Each test takes its coordinates from the stage's own box.
const away = [200, 0, 0, 300]
const stage = (track: true | 'page', children: Node[]): Node => ({
  ...node('stage', 'column', children),
  props: { track },
  style: {
    base: { width: px(400), height: px(200), margin: away },
  } as Node['style'],
})
const chip: Node = {
  ...node('chip', 'box'),
  style: {
    base: { width: px(40), height: px(40), follow: { x: 40 } },
  } as Node['style'],
}

// the stage's box and its variables, and the chip's computed translate, after two frames (the host paints on the next one)
const read = async (p: Page) =>
  JSON.parse(
    await p.evaluate<string>(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => {
      const s = document.querySelector('[data-track]'), c = s.firstElementChild, st = getComputedStyle(s)
      const r = s.getBoundingClientRect()
      done(JSON.stringify({
        box: [r.left, r.top, r.right, r.bottom],
        pdx: st.getPropertyValue('--pdx'), pdy: st.getPropertyValue('--pdy'),
        px: st.getPropertyValue('--px'), pin: st.getPropertyValue('--pin'),
        translate: c ? getComputedStyle(c).translate : '',
      }))
    })))`),
  ) as {
    box: [number, number, number, number]
    pdx: string
    pdy: string
    px: string
    pin: string
    translate: string
  }
/** Reads again, a frame or two at a time, until `ok` holds (at most about 3 s), so a slow machine does not fail a read that is merely early. The last read is returned even when it never held, for the assertion to show. */
async function until<T>(
  get: () => Promise<T>,
  ok: (v: T) => boolean,
): Promise<T> {
  let v = await get()
  for (let i = 0; i < 50 && !ok(v); i++) v = await get()
  return v
}
const shift = (t: string) => (t === 'none' ? 0 : parseFloat(t))

test('the pointer at the right edge of a tracked container moves a follow child by about x', async () => {
  await open([stage(true, [chip])], async p => {
    const still = await read(p)
    // before the pointer comes, the container holds its resting values and the chip stands still
    assert.equal(still.pdx, '0')
    assert.equal(shift(still.translate), 0)
    const [l, t, r, b] = still.box
    await p.pointer(r - 1, (t + b) / 2)
    const at = await until(
      () => read(p),
      v => Number(v.pdx) > 0.95,
    )
    assert.ok(Number(at.pdx) > 0.95, JSON.stringify(at))
    assert.ok(Math.abs(Number(at.pdy)) < 0.05, JSON.stringify(at))
    assert.equal(at.pin, '1')
    assert.ok(Number(at.px) > 0.99, JSON.stringify(at))
    assert.ok(Math.abs(shift(at.translate) - 40) < 2, JSON.stringify(at))
    // the left edge moves it the other way
    await p.pointer(l + 1, (t + b) / 2)
    const left = await until(
      () => read(p),
      v => Number(v.pdx) < -0.95,
    )
    assert.ok(Math.abs(shift(left.translate) + 40) < 2, JSON.stringify(left))
    // leaving the container puts it back
    await p.pointer(790, 590)
    const gone = await until(
      () => read(p),
      v => v.pin === '0',
    )
    assert.equal(gone.pin, '0')
    assert.equal(Number(gone.pdx), 0)
    assert.equal(shift(gone.translate), 0)
  })
})

test('a page-wide track follows the pointer outside the container, clamped', async () => {
  await open([stage('page', [chip])], async p => {
    const { box } = await read(p)
    await p.pointer(790, (box[1] + box[3]) / 2)
    const out = await until(
      () => read(p),
      v => Number(v.pdx) === 1,
    )
    assert.equal(out.pin, '0')
    assert.equal(Number(out.pdx), 1)
    assert.ok(Math.abs(shift(out.translate) - 40) < 0.5, JSON.stringify(out))
  })
})

test('under reduced motion a follow child does not move', async () => {
  await open(
    [stage(true, [chip])],
    async p => {
      const { box } = await read(p)
      await p.pointer(box[2] - 1, (box[1] + box[3]) / 2)
      // the absence only means something where the visitor asked for less motion; the right-edge test is the positive control
      assert.equal(
        await p.evaluate<boolean>(
          "matchMedia('(prefers-reduced-motion: reduce)').matches",
        ),
        true,
      )
      await p.evaluate<void>('new Promise(done => setTimeout(done, 300))')
      const at = await read(p)
      assert.equal(at.pdx, '')
      assert.equal(shift(at.translate), 0)
    },
    true,
  )
})

test('a spotlight on a tracked container moves its glow to the pointer', async () => {
  const lit: Node = {
    ...stage(true, []),
    style: {
      base: {
        width: px(400),
        height: px(200),
        margin: away,
        spotlight: { size: 120, color: 'brand', strength: 0.5 },
      },
    } as Node['style'],
  }
  const glow = (p: Page) =>
    p.evaluate<string>(
      `new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(getComputedStyle(document.querySelector('[data-track]'), '::after').backgroundImage))))`,
    )
  await open([lit], async p => {
    const before = await glow(p)
    assert.match(before, /radial-gradient/)
    // centred: the computed value leaves the default position out
    assert.doesNotMatch(before, / at /, before)
    const { box } = await read(p)
    await p.pointer(box[2] - 1, box[1] + 1)
    const after = await until(
      () => glow(p),
      v => / at 99\.\d+% 0\.\d+%/.test(v),
    )
    // near the top right corner
    assert.match(after, / at 99\.\d+% 0\.\d+%/, after)
  })
})

test('a tracked container inside another one rests until the pointer enters it', async () => {
  const inner: Node = {
    ...node('inner', 'column', [chip]),
    props: { track: true },
    style: { base: { width: px(100), height: px(60) } } as Node['style'],
  }
  await open([stage(true, [inner])], async p => {
    const [, , r, b] = (await read(p)).box
    // inside the outer stage, well clear of the inner one
    await p.pointer(r - 1, b - 1)
    await until(
      () => read(p),
      v => Number(v.pdx) > 0.95,
    )
    assert.equal(
      await p.evaluate<string>(
        `getComputedStyle(document.querySelector('[data-track] [data-track]').firstElementChild).translate`,
      ),
      '0px',
    )
  })
})

test('a leave before the next frame cancels the queued write', async () => {
  await open([stage(true, [chip])], async p => {
    await p.evaluate(`(() => {
      const s = document.querySelector('[data-track]'), r = s.getBoundingClientRect()
      const at = { clientX: r.right - 1, clientY: r.top + 1, pointerType: 'mouse' }
      s.dispatchEvent(new PointerEvent('pointermove', at))
      s.dispatchEvent(new PointerEvent('pointerleave', at))
    })()`)
    const gone = await read(p)
    assert.equal(gone.pin, '0', JSON.stringify(gone))
    assert.equal(shift(gone.translate), 0)
  })
})
