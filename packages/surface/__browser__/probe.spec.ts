// The probe measures a surface inside its shadow root, against the host's own box; without a root it measures the page as before.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { PROBE_SCRIPT, type SurfaceOp } from '@culmjs/core'
import type { ProbeRaw } from '../../core/src/measure/types.ts'
import { home, make } from '../__tests__/kit.ts'
import { openProduct, type Product } from './fixtures/page.ts'

let p: Product
before(async () => {
  p = await openProduct()
})
after(async () => {
  await p?.close()
})

const add = (index: number, node: object) =>
  ({ op: 'add', tree: home, parent: 'homeroot', index, node }) as SurfaceOp

test('the probe measures inside a shadow root against its own box', async () => {
  const s = make()
  const c = s.apply([
    add(0, {
      id: 'wide',
      kind: 'text',
      props: { runs: [{ text: 'A text set 600 px wide' }] },
      style: { base: { width: { n: 600, unit: 'px' } } },
    }),
    add(1, {
      id: 'small',
      kind: 'button',
      props: { label: 'Go' },
      style: {
        base: {
          width: { n: 30, unit: 'px' },
          height: { n: 30, unit: 'px' },
          padding: [0, 0, 0, 0],
        },
      },
    }),
  ])
  assert.ok(c.ok, JSON.stringify(c))
  await p.load({ width: 390, rules: '#host{margin-left:300px}' })
  await p.mount()
  assert.equal(await p.send(s.snapshot()), true)
  const raw = await p.page.evaluate<ProbeRaw>(
    `(${PROBE_SCRIPT})(document, window, 390, { root: window.root, left: 300 })`,
  )
  assert.deepEqual(
    raw.wide.map(w => w.id),
    ['wide'],
  )
  assert.equal(raw.nodes.find(n => n.id === 'small')!.tap!.w, 30)
  assert.ok(raw.nodes.every(n => n.box === null || n.box.x >= 300 - 1))
})

// A fixed page in the light DOM: text, a button, a rolled-up list, a clipping parent, a block past the edge and a fixed bar.
const PAGE = `<style>body{margin:0;font:16px/1.5 monospace}.s-site{overflow-x:clip}</style>
<div class="s-site">
<header data-id="bar" style="position:fixed;top:0;left:0;width:100%;height:40px;background:#123456"></header>
<main data-id="root" style="padding:60px 20px">
<h1 data-id="title" style="font-size:32px">A heading of several words</h1>
<p data-id="intro" style="width:300px">Some words that wrap over more than one line in a box <a data-id="more" href="#">of three hundred</a> pixels.</p>
<button data-id="go" style="width:30px;height:30px;padding:0">Go</button>
<ul data-id="list" style="width:300px"><li data-id="list~1">One</li><li data-id="list~2">Two</li></ul>
<div data-id="clip" style="width:200px;overflow:hidden"><div data-id="inner" style="width:900px;height:10px;background:#eee"></div></div>
<div data-id="past" style="width:1600px;height:10px;border:1px solid #000"></div>
<div data-id="empty" style="height:80px"></div>
<p data-id="hidden" style="display:none">Hidden</p>
</main>
</div>`
const BEFORE = new URL('./fixtures/probe-before.json', import.meta.url)

test('without a root the probe gives the same output as before on the measure fixture page', async () => {
  await p.load()
  await p.page.evaluate(`document.body.innerHTML = ${JSON.stringify(PAGE)}`)
  const json = JSON.stringify(
    await p.page.evaluate(`(${PROBE_SCRIPT})(document, window, 1400)`),
  )
  // RECORD=1 writes the fixture: run once on the probe before a change, then commit it; the file is pretty-printed, so it is compared as parsed and written again
  if (process.env.RECORD) writeFileSync(BEFORE, json)
  assert.equal(json, JSON.stringify(JSON.parse(readFileSync(BEFORE, 'utf8'))))
})
