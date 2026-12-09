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

/** A page of `nodes` under `centreMaxWidth`, opened 390 px wide in the given scheme; `run` reads it. */
async function phone(
  nodes: Node[],
  run: (p: Page) => Promise<void>,
  scheme: 'light' | 'dark' = 'light',
) {
  const r = compilePage(siteWith(nodes, { centreMaxWidth: true }), 'home', {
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
    await p.setViewport(390, 800)
    await p.setScheme(scheme)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
  } finally {
    await p.close()
  }
}

test('a code text of one long line fits a 390 px page wherever it sits, and scrolls inside its own box', async () => {
  const code = (): Node => ({
    ...node('code', 'text'),
    props: { level: 'code', runs: [{ text: 'x'.repeat(100) }] },
  })
  const grid = (kids: Node[]): Node => ({
    ...node('grid', 'grid', kids),
    props: { cols: 2, phoneCols: 1 },
  })
  const placed: [string, Node][] = [
    ['in a grid', grid([code()])],
    ['in a column in a grid', grid([node('col', 'column', [code()])])],
    ['in a column', node('col', 'column', [code()])],
    ['in a row', node('row', 'row', [code()])],
  ]
  for (const [where, tree] of placed)
    await phone([tree], async p => {
      const m = JSON.parse(
        await p.evaluate<string>(
          `(() => { const e = document.querySelector('pre'); const b = e.getBoundingClientRect(), q = e.parentElement.getBoundingClientRect(); return JSON.stringify({ w: b.width, parent: q.width, scroll: e.scrollWidth > e.clientWidth, page: document.documentElement.scrollWidth }) })()`,
        ),
      ) as { w: number; parent: number; scroll: boolean; page: number }
      assert.ok(m.w <= m.parent + 0.5, `${where}: pre ${m.w} in ${m.parent}`)
      assert.ok(m.scroll, `${where}: the line scrolls inside the pre`)
      assert.equal(m.page, 390, `${where}: the page does not scroll sideways`)
    })
})

test('a code text of width fit keeps its content width under centreMaxWidth and does not scroll', async () => {
  const code: Node = {
    ...node('code', 'text'),
    props: { level: 'code', runs: [{ text: 'x = 1' }] },
    style: { base: { width: 'fit' } },
  }
  await phone([node('col', 'column', [code])], async p => {
    const m = JSON.parse(
      await p.evaluate<string>(
        `(() => { const e = document.querySelector('pre'); return JSON.stringify({ w: e.getBoundingClientRect().width, scroll: e.scrollWidth > e.clientWidth }) })()`,
      ),
    ) as { w: number; scroll: boolean }
    assert.ok(m.w > 60, `pre ${m.w} wide`)
    assert.ok(!m.scroll, 'a short line does not scroll')
  })
})

test("a field's text reads against its own background inside a deep box in the light scheme", async () => {
  const field: Node = {
    ...node('f', 'field'),
    props: { name: 'name', label: 'Name', key: 'name' },
  }
  const deep: Node = {
    ...node('deep', 'box', [field]),
    style: { base: { bg: 'deep', color: 'on-deep' } },
  }
  await phone([node('form', 'form', [deep])], async p => {
    const [ink, bg] = JSON.parse(
      await p.evaluate<string>(
        `(() => { const s = getComputedStyle(document.querySelector('input[data-key]')); return JSON.stringify([s.color, s.backgroundColor]) })()`,
      ),
    ) as [string, string]
    const lum = (c: string) => {
      const v = (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)
      const [r, g, b] = v.map(x => {
        const s = x / 255
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const [hi, lo] = [lum(ink), lum(bg)].sort((a, b) => b - a)
    assert.notEqual(ink, bg)
    assert.ok((hi + 0.05) / (lo + 0.05) >= 4.5, `${ink} on ${bg}`)
  })
})
