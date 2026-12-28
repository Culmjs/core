// Batch time on the real mount: Node apply plus Chrome patch and layout, at 100, 160 and 1,500 elements.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { compileSurface, type SurfaceOp } from '@culmjs/core'
import { n, surfaceDoc } from '../../core/__tests__/surfaceKit.ts'
import { make, P, registry, text } from '../__tests__/kit.ts'
import type { Patch } from '../src/index.ts'
import { openProduct, type Product } from './fixtures/page.ts'

let p: Product
before(async () => {
  p = await openProduct()
})
after(async () => {
  await p?.close()
})

const BATCHES = 110
const DISCARD = 10
const profile = { ...P, elements: 1500 }
/** The most a batch may take at p95, in ms, on the reference machine. */
const CEILING: Record<number, number> = { 100: 10, 160: 10, 1500: 100 }
const t = (id: string) => n(id, 'text', { props: { runs: [{ text: id }] } })
/** A document of `x0` and fillers that compiles to exactly `count` elements. */
const base = (count: number) => {
  const filled = (k: number) => {
    const doc = surfaceDoc(
      t('x0'),
      ...Array.from({ length: k }, (_, i) => t('f' + i)),
    )
    const c = compileSurface(doc, { registry: registry(), profile })
    assert.ok(c.ok, JSON.stringify(!c.ok && c.problems))
    return { doc, elements: c.elements }
  }
  // a text is one element
  const made = filled(count - filled(0).elements)
  assert.equal(made.elements, count)
  return made.doc
}
const percentile = (xs: number[], q: number) =>
  [...xs].sort((a, b) => a - b)[Math.ceil(q * xs.length) - 1]!

async function run(count: number) {
  const doc = base(count - 1)
  const batch: number[] = []
  const node: number[] = []
  const page: number[] = []
  await p.load()
  for (let i = 0; i < BATCHES; i++) {
    const s = make({ look: undefined, document: structuredClone(doc), profile })
    await p.mount()
    assert.equal(await p.send(s.snapshot()), true, 'snapshot ' + i)
    // the snapshot's first layout must not land in the timed flush
    await p.page.evaluate('document.body.offsetHeight')
    const op: SurfaceOp =
      i % 2 === 0
        ? ({
            op: 'setText',
            tree: { page: 'home' },
            id: 'x0',
            text: 'New ' + i,
          } as SurfaceOp)
        : text('n' + i, 'New')
    const t0 = performance.now()
    const r = s.apply([op])
    const a = performance.now() - t0
    assert.ok(r.ok, JSON.stringify(r))
    const [b, ok] = await p.page.evaluate<[number, boolean]>(
      `(() => {
        const patch = JSON.parse(${JSON.stringify(JSON.stringify(r.patch satisfies Patch))})
        const t0 = performance.now()
        const ok = window.views.host.patch(patch)
        document.body.offsetHeight
        return [performance.now() - t0, ok]
      })()`,
    )
    assert.equal(ok, true, 'batch ' + i)
    if (i < DISCARD) continue
    node.push(a)
    page.push(b)
    batch.push(a + b)
  }
  return {
    median: percentile(batch, 0.5),
    p95: percentile(batch, 0.95),
    node: percentile(node, 0.95),
    page: percentile(page, 0.95),
  }
}

test('batch time at the element ceiling', { timeout: 600_000 }, async t => {
  const f = (x: number) => x.toFixed(2)
  const res: Record<number, Awaited<ReturnType<typeof run>>> = {}
  for (const count of [100, 160, 1500]) {
    const r = (res[count] = await run(count))
    assert.ok(Number.isFinite(r.p95), `p95 at ${count} is finite`)
    t.diagnostic(
      `${count} elements: median ${f(r.median)} ms, p95 ${f(r.p95)} ms (node p95 ${f(r.node)}, page p95 ${f(r.page)})`,
    )
  }
  const held = [100, 160, 1500].filter(c => res[c]!.p95 <= CEILING[c]!).pop()
  t.diagnostic(`element ceiling held: ${held ?? 'none at 100'}`)
  if (process.env.CULM_REFERENCE === '1')
    for (const count of [160, 1500])
      assert.ok(
        res[count]!.p95 <= CEILING[count]!,
        `p95 at ${count} is ${f(res[count]!.p95)} ms, over ${CEILING[count]}`,
      )
  else
    t.diagnostic(
      '10 and 100 ms not asserted: set CULM_REFERENCE=1 on the reference machine',
    )
})
