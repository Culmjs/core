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
  const drawn = (n: Node): Node => ({
    ...n,
    ...(n.style?.focus && {
      style: { ...n.style, focus: { ...n.style.focus, outline } },
    }),
    ...(n.children && { children: n.children.map(drawn) }),
  })
  const w = drawn(block)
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
    await p.setViewport(600, 800)
    await p.setScheme('light')
    assert.ok((await p.goto(url, 15000)).ok)
    let at = ''
    for (let i = 0; i < 8 && !/^(A|SUMMARY|INPUT)$/.test(at); i++) {
      await p.tab()
      at = await p.evaluate<string>(
        `document.activeElement.matches('main *') ? document.activeElement.tagName : ''`,
      )
    }
    assert.match(at, /^(A|SUMMARY|INPUT)$/)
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
  const base = { overflow: 'clip' } as const
  assert.ok((await red(linked({ ...ring, base }))) > 1000)
  assert.deepEqual(refused(linked({ ...ring, base })), [])
})

const SIZES = [
  ['square', 160, 160],
  ['wide', 300, 60],
  ['tall', 60, 300],
] as const
const CORNERS = [undefined, ['tl'], ['tr', 'bl']] as const
/** Every value `clip` takes and both shapes of `cut`, with whether it can hide a whole shadow, and a whole border. */
const SHAPES: [string, Style['base'], boolean, boolean][] = [
  ['clip', { clip: 'circle' }, true, false],
  ['clip', { clip: 'blob' }, true, true],
  ['clip', { clip: 'pill' }, false, false],
  ['clip', { clip: 'arch' }, false, false],
  ...(['chamfer', 'notch'] as const).flatMap(shape =>
    CORNERS.map((corners): [string, Style['base'], boolean, boolean] => [
      'cut',
      { cut: { shape, size: 12, ...(corners && { corners: [...corners] }) } },
      true,
      false,
    ]),
  ),
]
test('a clip or a cut that hides the whole shadow of a square, a wide or a tall block is refused beside one; a border is left by all but a blob', async () => {
  for (const [key, clip, hides, hidesBorder] of SHAPES) {
    const name = JSON.stringify(clip)
    const left: number[] = []
    for (const [size, w, h] of SIZES) {
      const base = { ...clip, width: px(w), height: px(h) }
      left.push(await red(linked({ ...ring, base })))
      const lined = await red(linked({ ...border, base }))
      // a blob leaves slivers of it where it meets the box
      if (!hidesBorder) assert.ok(lined > 100, `${name} ${size} ${lined} px`)
    }
    assert.equal(Math.min(...left) === 0, hides, `${name} ${left}`)
    const at = (no: boolean) => (no ? [`style.base.${key}`] : [])
    assert.deepEqual(refused(linked({ ...ring, base: clip })), at(hides), name)
    assert.deepEqual(
      refused(linked({ ...border, base: clip })),
      at(hidesBorder),
      name,
    )
  }
})

test('a circle leaves out the small control of a switch with its ring, shadow or border, and the summary of a tall details however wide its padding', async () => {
  const round = { clip: 'circle' } as const
  const form = (style: Style) => ({
    ...node('f', 'form', [
      {
        ...node('x', 'field'),
        props: { key: 'k', label: 'On', input: 'switch' },
        style,
      },
      { ...node('go', 'button'), props: { label: 'Go' } },
    ]),
  })
  for (const focus of [ring, border]) {
    assert.ok((await red(form({ ...focus }))) > 100)
    const cut = form({ ...focus, base: round })
    assert.equal(await red(cut), 0)
    assert.deepEqual(refused(cut), ['style.base.clip'])
  }
  const tall = details({
    ...summaryRing,
    base: { ...round, padding: 24, width: px(120), height: px(700) },
  })
  assert.equal(await red(tall), 0)
  assert.deepEqual(refused(tall), ['style.base.clip'])
})

test("a summary's ring is cut by its details without padding, and whole with padding that holds it; the guard says the same", async () => {
  const whole = await red(details({ ...summaryRing, base: { padding: 5 } }))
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
    const roomy = details({ ...summaryRing, base: { ...base, padding: 5 } })
    const n = await red(roomy)
    assert.ok(n > whole * 0.85, `${name} ${n} of ${whole} px`)
    assert.deepEqual(refused(roomy), [], name)
  }
})
