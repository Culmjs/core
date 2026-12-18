// A shape that paints in "currentColor" follows the text colour of the button it sits in, on hover too (the exit gaps collapsible-chevron-hover and pagination-chevron-hover).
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
const chevron = (id: string, paint: object): Node =>
  ({
    id,
    kind: 'shape',
    name: id,
    slot: {},
    placement: { mode: 'behind' },
    props: {
      geometry: { type: 'path', d: 'M2 6L8 12L14 6', view: [16, 16] },
      ...paint,
    },
  }) as Node
const button = (id: string, label: string, kids: Node[]): Node =>
  ({
    ...node(id, 'button', kids),
    props: { label },
    style: {
      base: { color: 'ink', padding: [16, 40, 16, 40] },
      hover: { color: 'brand' },
    },
  }) as Node
// the first button's chevron follows the text colour (stroke), the second's is a chevron filled and stroked in it, the third keeps its own colour
const doc = siteWith([
  button('b1', 'Follows', [
    chevron('c1', {
      fill: 'none',
      stroke: { color: 'currentColor', width: 2 },
    }),
  ]),
  button('b2', 'Fills', [
    chevron('c2', {
      fill: 'currentColor',
      stroke: { color: 'currentColor', width: 1 },
    }),
  ]),
  button('b3', 'Keeps', [
    chevron('c3', { fill: 'none', stroke: { color: 'ink', width: 2 } }),
  ]),
])

const js = <T>(p: Page, expr: string) => p.evaluate<T>(expr)
const rgb = (hex: string) =>
  `rgb(${[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`
const INK = rgb('#111111')
const BRAND = rgb('#2255aa')
const read = (p: Page, i: number) =>
  js<{ color: string; stroke: string; fill: string }>(
    p,
    `(() => { const b = document.querySelectorAll('button')[${i}]; const s = getComputedStyle(b.querySelector('svg')); return { color: getComputedStyle(b).color, stroke: s.stroke, fill: s.fill } })()`,
  )
const centre = (p: Page, i: number) =>
  js<[number, number]>(
    p,
    `(() => { const r = document.querySelectorAll('button')[${i}].getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`,
  )

async function until<T>(get: () => Promise<T>, ok: (v: T) => boolean) {
  let v = await get()
  for (let i = 0; i < 50 && !ok(v); i++) {
    await new Promise(r => setTimeout(r, 60))
    v = await get()
  }
  return v
}

test('a chevron painted in "currentColor" turns with its button on hover, in light, and one with its own colour does not', async () => {
  const r = compilePage(doc, 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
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
    await p.setViewport(800, 700)
    await p.setScheme('light')
    assert.ok((await p.goto(url, 15000)).ok)
    // at rest every chevron is the ink of its button
    assert.deepEqual(await read(p, 0), {
      color: INK,
      stroke: INK,
      fill: 'none',
    })
    assert.deepEqual(await read(p, 1), {
      color: INK,
      stroke: INK,
      fill: INK,
    })
    for (const [i, own] of [
      [0, { stroke: BRAND, fill: 'none' }],
      [1, { stroke: BRAND, fill: BRAND }],
      [2, { stroke: INK, fill: 'none' }],
    ] as const) {
      const [x, y] = await centre(p, i)
      await p.pointer(x, y)
      const got = await until(
        () => read(p, i),
        v => v.color === BRAND,
      )
      assert.deepEqual(got, { color: BRAND, ...own }, `button ${i}`)
    }
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
})
