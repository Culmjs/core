// bgClip: a translucent border over a coloured page shows the page through it, not the block's own fill, in a real browser.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Node, type Style } from '../src/index.ts'
import { node, sampleRegistry, siteWith } from '../__tests__/kit.ts'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../tools/src/measure/browser.ts'
import { decodePng } from '../../tools/src/measure/png.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const url = 'https://site.culm.invalid/'
type Scheme = 'light' | 'dark'
const px = (n: number) => ({ n, unit: 'px' as const })
// a green page, a red fill and a blue border at 25% alpha: the border over the fill is a purple, over the page a teal
const PAGE: [number, number, number] = [0, 255, 0]
const FILL: [number, number, number] = [255, 0, 0]
const EDGE = { width: 16, color: '#0000ff40' as const }
const over = (
  top: [number, number, number],
  under: [number, number, number],
  alpha = 0x40 / 255,
) => top.map((c, i) => c * alpha + under[i]! * (1 - alpha))
const near = (got: number[], want: number[]) =>
  got.every((c, i) => Math.abs(c - want[i]!) <= 3)

const block = (id: string, style: Style): Node => ({
  ...node(id, 'box'),
  style: {
    ...style,
    base: {
      width: px(100),
      height: px(100),
      bg: '#ff0000',
      border: EDGE,
      ...style.base,
    },
  },
})
const BLUE: [number, number, number] = [0, 0, 255]

async function open(scheme: Scheme, run: (p: Page) => Promise<void>) {
  const page: Node = {
    ...node('page', 'row', [
      block('plain', {}),
      block('clipped', { base: { bgClip: 'padding' } }),
      block('darkonly', { dark: { bgClip: 'padding' } }),
      block('hoveronly', { hover: { bgClip: 'padding' } }),
    ]),
    style: { base: { bg: '#00ff00', gap: 24, padding: 24 } },
  }
  const r = compilePage(siteWith([page]), 'home', {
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
    await p.setViewport(800, 400)
    await p.setScheme(scheme)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

const ORDER = ['plain', 'clipped', 'darkonly', 'hoveronly']
const el = (id: string) =>
  `document.querySelector('main > div > div').children[${ORDER.indexOf(id)}]`
/** The pixel in the middle of a block's left border and the one in the middle of its fill, as [r, g, b]. */
async function paint(p: Page, id: string) {
  const r = JSON.parse(
    await p.evaluate<string>(
      `(() => { const r = ${el(id)}.getBoundingClientRect(); return JSON.stringify({ x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height }) })()`,
    ),
  ) as { x: number; y: number; w: number; h: number }
  const at = async (x: number, y: number) => {
    const img = decodePng(
      await p.screenshot({ x: Math.floor(x), y: Math.floor(y), w: 1, h: 1 }),
    )
    return [img.rgba[0]!, img.rgba[1]!, img.rgba[2]!]
  }
  return {
    border: await at(r.x + EDGE.width / 2, r.y + r.h / 2),
    fill: await at(r.x + r.w / 2, r.y + r.h / 2),
    w: r.w,
  }
}

for (const scheme of ['light', 'dark'] as const)
  test(`a border with an alpha shows the page through it on a block with bgClip padding, and the fill under it on one without, in ${scheme}`, async () => {
    await open(scheme, async p => {
      const through = over(BLUE, PAGE)
      const under = over(BLUE, FILL)
      const plain = await paint(p, 'plain')
      const clipped = await paint(p, 'clipped')
      // 100 px wide with its border inside, so the pixel is on the border and the fill is the red one
      assert.equal(plain.w, 100)
      assert.ok(near(plain.border, under), `plain ${plain.border}`)
      assert.ok(near(clipped.border, through), `clipped ${clipped.border}`)
      assert.ok(near(plain.fill, FILL), `plain fill ${plain.fill}`)
      assert.ok(near(clipped.fill, FILL), `clipped fill ${clipped.fill}`)
      assert.equal(
        await p.evaluate<string>(
          `getComputedStyle(${el('clipped')}).backgroundClip`,
        ),
        'padding-box',
      )
      assert.equal(
        await p.evaluate<string>(
          `getComputedStyle(${el('plain')}).backgroundClip`,
        ),
        'border-box',
      )
      // the dark layer clips in the dark scheme only
      const darkonly = await paint(p, 'darkonly')
      assert.ok(
        near(darkonly.border, scheme === 'dark' ? through : under),
        `darkonly ${scheme} ${darkonly.border}`,
      )
    })
  })

test('a hover layer with bgClip clips while the pointer is on the block', async () => {
  await open('light', async p => {
    const before = await paint(p, 'hoveronly')
    assert.ok(near(before.border, over(BLUE, FILL)), `rest ${before.border}`)
    const r = JSON.parse(
      await p.evaluate<string>(
        `(() => { const r = ${el('hoveronly')}.getBoundingClientRect(); return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 }) })()`,
      ),
    ) as { x: number; y: number }
    await p.pointer(r.x, r.y)
    let got = before
    for (let i = 0; i < 50; i++) {
      got = await paint(p, 'hoveronly')
      if (near(got.border, over(BLUE, PAGE))) break
      await new Promise(res => setTimeout(res, 60))
    }
    assert.ok(near(got.border, over(BLUE, PAGE)), `hover ${got.border}`)
  })
})
