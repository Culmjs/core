// A shape placed from the end edge sits against the end edge of its button, and a right-to-left page mirrors it (the exit gap pagination-next-anchor).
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
const chevron = (id: string, placement: object): Node =>
  ({
    id,
    kind: 'shape',
    name: id,
    slot: {},
    placement,
    style: {
      base: { width: { n: 16, unit: 'px' }, height: { n: 16, unit: 'px' } },
    },
    props: { geometry: { type: 'rect' }, fill: 'ink' },
  }) as Node
const button = (kids: Node[]): Node =>
  ({
    ...node('b', 'button', kids),
    props: { label: 'Next page' },
    style: { base: { padding: [8, 40, 8, 40], width: { n: 300, unit: 'px' } } },
  }) as Node
// a start chevron, an end chevron, and an end chevron that the phone moves to the start
const doc = siteWith([
  button([
    chevron('s', { mode: 'behind', x: 12, y: 8 }),
    chevron('e', { mode: 'behind', x: 12, y: 8, from: 'end' }),
    chevron('m', {
      mode: 'behind',
      x: 20,
      y: 8,
      from: 'end',
      phone: { from: 'start' },
    }),
  ]),
])

const gaps = (p: Page) =>
  p.evaluate<Record<string, number>>(
    `(() => { const b = document.querySelector('button').getBoundingClientRect(); const o = {}; document.querySelectorAll('button svg').forEach((s, i) => { const r = s.getBoundingClientRect(); o['start' + i] = Math.round(r.left - b.left); o['end' + i] = Math.round(b.right - r.right) }); return o })()`,
  )

async function open(width: number) {
  const r = compilePage(doc, 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const p = await browser.newPage()
  await p.answer(async u =>
    u === url
      ? { type: 'text/html', body: r.html }
      : u === url + 'favicon.ico'
        ? { type: 'image/x-icon', body: '' }
        : undefined,
  )
  await p.setViewport(width, 700)
  await p.setScheme('light')
  assert.ok((await p.goto(url, 15000)).ok)
  return p
}

test('a shape placed from the end edge is that far from the button end, and a start one from the start, on a wide screen', async () => {
  const p = await open(1280)
  try {
    const g = await gaps(p)
    assert.equal(g.start0, 12)
    assert.equal(g.end1, 12)
    assert.equal(g.end2, 20)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
})

test('a right-to-left page mirrors the edges: the end chevron sits at the left', async () => {
  const p = await open(1280)
  try {
    await p.evaluate(`document.documentElement.dir = 'rtl'`)
    const g = await gaps(p)
    assert.equal(g.end0, 12, 'the start chevron is at the right')
    assert.equal(g.start1, 12, 'the end chevron is at the left')
  } finally {
    await p.close()
  }
})

test('a phone layer that goes back to the start edge moves the chevron there', async () => {
  const p = await open(390)
  try {
    const g = await gaps(p)
    assert.equal(g.start2, 20)
    assert.equal(g.end1, 12, 'the layer above keeps its own edge')
  } finally {
    await p.close()
  }
})
