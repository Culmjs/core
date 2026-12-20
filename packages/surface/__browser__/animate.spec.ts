// `animate` in a surface: a spinner, a skeleton and a shimmering title play inside the mount's shadow root, and stop under reduced motion.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { compileSurface } from '@culmjs/core'
import {
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../../core/__tests__/surfaceKit.ts'
import { fullState } from '../__tests__/kit.ts'
import { SKELETON, SPINNER, TITLE } from '../../core/__tests__/animateKit.ts'
import { openProduct, type Product } from './fixtures/page.ts'

let p: Product
before(async () => {
  p = await openProduct()
})
after(async () => {
  await p?.close()
})

const doc = () => surfaceDoc(SPINNER, SKELETON, TITLE)

async function mounted(reduced: boolean) {
  const c = compileSurface(doc(), {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.ok(c.ok, JSON.stringify(!c.ok && c.problems))
  await p.load({ width: 600 })
  await p.page.setReducedMotion(reduced)
  await p.mount()
  assert.equal(await p.send(fullState(c)), true)
}
const BLOCKS = 'window.root.querySelector("[data-id=homeroot]").children'
const NAMES = (i: number) =>
  `[...${BLOCKS}[${i}].getAnimations()].filter(a => a instanceof CSSAnimation).map(a => a.animationName)`
/** Reads `read()` every frame of the page until `done(samples)`, with no fixed wait (or 20 s). */
const watch = <T>(read: string, done: string) =>
  p.page.evaluate<T[]>(`new Promise(res => {
    const out = [], read = ${read}, done = ${done}, t0 = performance.now()
    const f = () => {
      out.push(read())
      if (done(out) || performance.now() - t0 > 20000) res(out)
      else requestAnimationFrame(f)
    }
    f()
  })`)

test('on a surface a spinner turns, a skeleton pulses and a title shimmers, in the mount root', async () => {
  await mounted(false)
  assert.deepEqual(await p.page.evaluate(NAMES(0)), ['s-lp-spin'])
  assert.deepEqual(await p.page.evaluate(NAMES(1)), ['s-lp-pulse'])
  assert.deepEqual(await p.page.evaluate(NAMES(2)), ['s-lp-shimmer'])
  const spin = await watch<string>(
    `() => getComputedStyle(${BLOCKS}[0]).rotate`,
    `o => new Set(o).size >= 6`,
  )
  assert.ok(new Set(spin).size >= 6, JSON.stringify(spin))
  const pulse = await watch<number>(
    `() => parseFloat(getComputedStyle(${BLOCKS}[1]).opacity)`,
    `o => { const lo = o.findIndex(v => v < 0.6); return lo >= 0 && o.slice(lo).some(v => v > 0.98) }`,
  )
  const lo = pulse.findIndex(v => v < 0.6)
  assert.ok(lo >= 0 && pulse.slice(lo).some(v => v > 0.98))
  const shimmer = await watch<string>(
    `() => getComputedStyle(${BLOCKS}[2]).backgroundPosition`,
    `o => new Set(o).size >= 6`,
  )
  assert.ok(new Set(shimmer).size >= 6, JSON.stringify(shimmer))
  // the letters are filled by the gradient, and the block's own colour (the ends of the gradient) is a colour that shows
  assert.equal(
    await p.page.evaluate(`getComputedStyle(${BLOCKS}[2]).webkitTextFillColor`),
    'rgba(0, 0, 0, 0)',
  )
  assert.notEqual(
    await p.page.evaluate(`getComputedStyle(${BLOCKS}[2]).color`),
    'rgba(0, 0, 0, 0)',
  )
})

test('on a surface nothing plays under reduced motion, and the title keeps its plain colour', async () => {
  await mounted(true)
  for (const i of [0, 1, 2])
    assert.deepEqual(await p.page.evaluate(NAMES(i)), [], `block ${i}`)
  assert.deepEqual(
    await p.page.evaluate(
      `[0, 1, 2].map(i => { const s = getComputedStyle(${BLOCKS}[i]); return [s.rotate, s.opacity, s.backgroundImage === 'none'].join('|') })`,
    ),
    ['none|1|true', 'none|1|true', 'none|1|true'],
  )
  // the letters are filled with the block's own colour, not left transparent
  assert.equal(
    await p.page.evaluate(
      `getComputedStyle(${BLOCKS}[2]).webkitTextFillColor === getComputedStyle(${BLOCKS}[2]).color`,
    ),
    true,
  )
})
