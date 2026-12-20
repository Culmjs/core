// A details with a turning icon, its own summary style and a focus ring, inside a surface's mount root.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { compileSurface } from '@culmjs/core'
import {
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../../core/__tests__/surfaceKit.ts'
import { ACCORDION } from '../../core/__tests__/summaryKit.ts'
import { fullState } from '../__tests__/kit.ts'
import { openProduct, type Product } from './fixtures/page.ts'

let p: Product
before(async () => {
  p = await openProduct()
})
after(async () => {
  await p?.close()
})

const SUM = 'window.root.querySelector("details > summary")'
const ICON = `${SUM}.querySelector(".s-si")`
const css = (sel: string, prop: string) =>
  p.page.evaluate<string>(`getComputedStyle(${sel}).${prop}`)
async function until<T>(get: () => Promise<T>, ok: (v: T) => boolean) {
  let v = await get()
  for (let i = 0; i < 50 && !ok(v); i++) {
    await new Promise(r => setTimeout(r, 60))
    v = await get()
  }
  return v
}

async function ready(reduced: boolean) {
  const c = compileSurface(surfaceDoc(ACCORDION), {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.ok(c.ok, JSON.stringify(!c.ok && c.problems))
  await p.load({ width: 600 })
  await p.page.setReducedMotion(reduced)
  // the colours asserted below are the light scheme's, whatever the machine's appearance
  await p.page.setScheme('light')
  await p.mount()
  assert.equal(await p.send(fullState(c)), true)
}
const box = (sel: string) =>
  p.page
    .evaluate<string>(
      `JSON.stringify((r => [r.x + 20, r.y + r.height / 2])(${sel}.getBoundingClientRect()))`,
    )
    .then(s => JSON.parse(s) as [number, number])
/** The icon's angle (0 to 180) on each frame after the click, until 90 frames have passed. */
async function turnAfterClick() {
  await p.page.evaluate(
    `window.__a = []; (function f(){ const m = new DOMMatrix(getComputedStyle(${ICON}).transform); window.__a.push(Math.abs(Math.atan2(m.b, m.a) * 180 / Math.PI)); if (window.__a.length < 90) requestAnimationFrame(f) })()`,
  )
  const [x, y] = await box(SUM)
  await p.page.pointer(x, y, true)
  return until(
    () => p.page.evaluate<number[]>('window.__a'),
    a => a.length >= 90,
  )
}

test('on a surface the summary takes the ring and no outline, the underline on its own hover, and the icon turns over markerMs, open and closed', async () => {
  await ready(false)
  // keyboard focus: the ring on the summary alone, the outline off
  await p.page.tab()
  assert.equal(
    await p.page.evaluate(
      `window.root.activeElement === ${SUM} && window.root.activeElement.matches(':focus-visible')`,
    ),
    true,
  )
  assert.equal(await css(SUM, 'outlineStyle'), 'none')
  assert.equal(await css(SUM, 'boxShadow'), 'rgb(34, 85, 170) 0px 0px 0px 3px')
  assert.equal(
    await p.page.evaluate(
      `[...window.root.querySelectorAll("details, details *")].filter(e => getComputedStyle(e).boxShadow !== "none").map(e => e.localName).join()`,
    ),
    'summary',
  )
  // the pointer on the summary underlines it; on the answer it does not
  await p.page.evaluate(`${SUM}.parentElement.open = true`)
  const line = () => css(SUM, 'textDecorationLine')
  const [ax, ay] = await box(`${SUM}.nextElementSibling`)
  await p.page.pointer(ax, ay)
  assert.equal(await until(line, v => v === 'none'), 'none')
  const [sx, sy] = await box(SUM)
  await p.page.pointer(sx, sy)
  assert.equal(await until(line, v => v === 'underline'), 'underline')
  // closed, then opened by a click: the icon turns through the half turn, and back when the click closes it
  await p.page.evaluate(`${SUM}.parentElement.open = false`)
  assert.equal(await css(ICON, 'transitionDuration'), '0.2s')
  const opened = await turnAfterClick()
  assert.equal(await p.page.evaluate(`${SUM}.parentElement.open`), true)
  assert.ok(Math.abs(opened.at(-1)! - 180) < 0.5, `ends at ${opened.at(-1)}`)
  assert.ok(
    opened.some(a => a > 5 && a < 175),
    'passes through the turn',
  )
  const closed = await turnAfterClick()
  assert.equal(await p.page.evaluate(`${SUM}.parentElement.open`), false)
  assert.ok(closed.at(-1)! < 0.5, `ends at ${closed.at(-1)}`)
  assert.ok(
    closed.some(a => a > 5 && a < 175),
    'passes through the turn back',
  )
})

test('on a surface with reduced motion the icon is turned at once, open and closed', async () => {
  await ready(true)
  const angle = () =>
    p.page.evaluate<number>(
      `(() => { const m = new DOMMatrix(getComputedStyle(${ICON}).transform); return Math.round(Math.abs(Math.atan2(m.b, m.a) * 180 / Math.PI)) })()`,
    )
  assert.equal(await angle(), 0)
  // read in the same task that opens it: a transition would still be at the start
  assert.equal(
    await p.page.evaluate<number>(
      `(() => { ${SUM}.parentElement.open = true; const m = new DOMMatrix(getComputedStyle(${ICON}).transform); return Math.round(Math.abs(Math.atan2(m.b, m.a) * 180 / Math.PI)) })()`,
    ),
    180,
  )
  assert.equal(
    await p.page.evaluate<number>(
      `(() => { ${SUM}.parentElement.open = false; const m = new DOMMatrix(getComputedStyle(${ICON}).transform); return Math.round(Math.abs(Math.atan2(m.b, m.a) * 180 / Math.PI)) })()`,
    ),
    0,
  )
})
