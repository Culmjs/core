// What a clip or a mask on the focused block leaves of its ring, in a real browser: the pixels the focus guard's answers stand on (validate/focusMark.ts).
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import {
  compilePage,
  validateSite,
  type Node,
  type Style,
} from '../src/index.ts'
import { node, sampleRegistry, siteWith, text } from '../__tests__/kit.ts'
import { openBrowser, type Browser } from '../../tools/src/measure/browser.ts'
import { decodePng } from '../../tools/src/measure/png.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const url = 'https://site.culm.invalid/'
const RED = '#ff0000'
const px = (n: number) => ({ n, unit: 'px' as const })
const shadow = { x: 0, y: 0, blur: 0, spread: 3, color: RED } as const
const ring: Style = { focus: { outline: 'none', shadow } }
const border: Style = {
  focus: { outline: 'none', border: { width: 2, color: RED } },
}
const summaryRing: Style = { focus: { outline: 'none', summary: { shadow } } }
const BOX = { bg: '#dddddd', width: px(200), height: px(120) } as const

const linked = (style: Style): Node => ({
  ...node('x', 'row', [text('t', 'Read')]),
  props: { link: { url: 'https://x.invalid/' } },
  style: { ...style, base: { ...BOX, ...style.base } },
})
const details = (style: Style): Node => ({
  ...node('x', 'details', [text('t', 'Yes')]),
  props: { summary: 'Is it?', marker: 'none' },
  style: { ...style, base: { bg: '#dddddd', ...style.base } },
})

/** How many pixels of a page are the ring's red once the keyboard has reached the block. The guard would refuse the page, so it is drawn with a green outline in place of none, clear of the ring. */
async function red(block: Node) {
  const outline = { color: '#00ff00', width: 1, offset: 12 } as const
  const w: Node = {
    ...block,
    style: {
      ...block.style,
      focus: { ...block.style!.focus, outline },
    },
  }
  const doc = siteWith([
    { ...node('page', 'column', [w]), style: { base: { padding: 40 } } },
  ])
  const r = compilePage(doc, 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const p = await browser.newPage()
  try {
    await p.answer(async u =>
      u === url ? { type: 'text/html', body: r.html } : undefined,
    )
    await p.setViewport(600, 400)
    await p.setScheme('light')
    assert.ok((await p.goto(url, 15000)).ok)
    let at = ''
    for (let i = 0; i < 8 && !/^(A|SUMMARY)$/.test(at); i++) {
      await p.tab()
      at = await p.evaluate<string>(
        `document.activeElement.matches('main *') ? document.activeElement.tagName : ''`,
      )
    }
    assert.match(at, /^(A|SUMMARY)$/)
    const { rgba } = decodePng(await p.screenshot())
    let n = 0
    for (let i = 0; i < rgba.length; i += 4)
      if (rgba[i]! > 200 && rgba[i + 1]! < 90 && rgba[i + 2]! < 90) n++
    return n
  } finally {
    await p.close()
  }
}
const refused = (w: Node) =>
  validateSite(siteWith([w]), sampleRegistry()).map(p => p.path)

const CUTS: [string, Style['base'], boolean][] = [
  ['cut', { cut: { shape: 'chamfer', size: 12 } }, true],
  ['mask', { mask: { edge: 'bottom', strength: 50 } }, true],
  ['mask', { mask: { edge: 'radial', strength: 50 } }, false],
  ['fade', { fade: 'bottom' }, true],
  ['edgeFade', { overflow: 'scroll-x', edgeFade: true }, true],
]

test('a cut, a mask, a fade and an edge fade leave no pixel of a focus shadow; a border shows but under a round mask; the guard says the same', async () => {
  const plain = await red(linked(ring))
  assert.ok(plain > 1000, `${plain} px`)
  for (const [key, base, edge] of CUTS) {
    const name = JSON.stringify(base)
    assert.equal(await red(linked({ ...ring, base })), 0, name)
    assert.deepEqual(refused(linked({ ...ring, base })), [`style.base.${key}`])
    const lined = await red(linked({ ...border, base }))
    assert.ok(edge ? lined > 400 : lined === 0, `${name} border ${lined} px`)
    assert.deepEqual(
      refused(linked({ ...border, base })),
      edge ? [] : [`style.base.${key}`],
    )
  }
  // a blob is inside its box at every size; a pill cuts what is inside alone
  assert.equal(await red(linked({ ...ring, base: { clip: 'blob' } })), 0)
  assert.deepEqual(refused(linked({ ...ring, base: { clip: 'blob' } })), [
    'style.base.clip',
  ])
  for (const base of [{ clip: 'pill' }, { overflow: 'clip' }] as const) {
    assert.ok((await red(linked({ ...ring, base }))) > 1000)
    assert.deepEqual(refused(linked({ ...ring, base })), [])
  }
})

test("a summary's ring is cut by its details without padding, and whole with padding as wide as the ring; the guard says the same", async () => {
  const whole = await red(details({ ...summaryRing, base: { padding: 3 } }))
  assert.ok(whole > 1000, `${whole} px`)
  for (const base of [
    { overflow: 'clip' },
    { overflow: 'scroll-x' },
    { clip: 'pill' },
    { cut: { shape: 'chamfer', size: 2 } },
  ] as const) {
    const name = JSON.stringify(base)
    const tight = details({ ...summaryRing, base })
    assert.equal(await red(tight), 0, name)
    assert.equal(refused(tight).length, 1, name)
    const roomy = details({ ...summaryRing, base: { ...base, padding: 3 } })
    const n = await red(roomy)
    assert.ok(n > whole * 0.85, `${name} ${n} of ${whole} px`)
    assert.deepEqual(refused(roomy), [], name)
  }
})
