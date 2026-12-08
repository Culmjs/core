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
  const p = await browser.newPage()
  try {
    await p.answer(async u =>
      u === url
        ? { type: 'text/html', body: r.html }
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

const sized = {
  width: { n: 200, unit: 'px' },
  height: { n: 80, unit: 'px' },
} as const
const pulsing = (kind: 'ping' | 'beat'): Node => ({
  ...node(kind, 'box'),
  style: { base: { ...sized, bg: 'brand', pulse: { kind, ms: 1800 } } },
})
const drifting: Node = {
  ...node('drift', 'box'),
  props: {
    pattern: { tile: 'dots', color: 'ink', strength: 40, drift: 'x' },
  },
  style: { base: sized },
}
const nodes = [pulsing('ping'), pulsing('beat'), drifting]
// The animation names of the two pulsing boxes (they carry --s-pu) and of the pattern layer (the one element painted with the dots).
const names = `JSON.stringify([...document.querySelectorAll('*')].filter(el => {
  const s = getComputedStyle(el)
  return s.getPropertyValue('--s-pu') !== '' || s.backgroundImage.startsWith('radial-gradient')
}).map(el => getComputedStyle(el).animationName))`
const read = async (p: Page) =>
  JSON.parse(await p.evaluate<string>(names)) as string[]

test('a pulse and a drifting pattern play with full motion', async () => {
  await open(nodes, async p => {
    const [ping, beat, drift, ...rest] = await read(p)
    assert.deepEqual(rest, [])
    assert.equal(ping, 's-ping')
    assert.equal(beat, 's-beat')
    assert.match(drift, /^s-dr-/)
    assert.equal(await p.evaluate<number>('document.getAnimations().length'), 3)
  })
})

test('a block that pulses only on hover does not play the pulse of the block around it', async () => {
  const inner: Node = {
    ...node('inner', 'box'),
    style: { base: sized, hover: { pulse: { kind: 'beat', ms: 900 } } },
  }
  const outer: Node = {
    ...node('outer', 'box'),
    children: [inner],
    style: {
      base: { padding: 40, bg: 'brand', pulse: { kind: 'ping', ms: 1800 } },
    },
  }
  await open([outer], async p => {
    // The outer box is the one painted with the brand colour; the inner box is its only child.
    const both = JSON.parse(
      await p.evaluate<string>(
        `(() => { const o = [...document.querySelectorAll('*')].find(el => getComputedStyle(el).animationName === 's-ping'); return JSON.stringify(o ? [getComputedStyle(o).animationName, getComputedStyle(o.firstElementChild).animationName, o.children.length] : []) })()`,
      ),
    ) as [string, string, number]
    assert.deepEqual(both, ['s-ping', 'none', 1])
  })
})

test('under reduced motion a pulse and a drifting pattern hold still', async () => {
  await open(
    nodes,
    async p => {
      assert.deepEqual(await read(p), ['none', 'none', 'none'])
      assert.equal(
        await p.evaluate<number>('document.getAnimations().length'),
        0,
      )
    },
    true,
  )
})
