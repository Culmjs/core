import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Node } from '../src/index.ts'
import { node, sampleRegistry, siteWith } from '../__tests__/kit.ts'
import { openBrowser, type Browser } from '../../tools/src/measure/browser.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const url = 'https://site.culm.invalid/'
const look = [
  'display',
  'boxSizing',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'lineHeight',
  'letterSpacing',
  'textTransform',
  'textDecorationLine',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'marginTop',
  'marginRight',
  'marginBottom',
  'marginLeft',
  'borderTopWidth',
  'borderTopStyle',
  'borderRadius',
  'backgroundColor',
  'color',
  'cursor',
  'width',
  'height',
]
// An unstyled link takes the brand colour as a link; a button takes its text colour like every other button, so only a styled one has to match in colour.
const button = (id: string, style: object, link?: object): Node => ({
  ...node(id, 'button'),
  props: { label: 'Save', ...(link ? { link } : {}) },
  style,
})

for (const [name, style] of [
  ['an unstyled', {}],
  [
    'a styled',
    {
      base: {
        padding: 12,
        bg: 'brand',
        color: 'bg',
        radius: 6,
        gap: 8,
        justify: 'center',
        align: 'center',
      },
    },
  ],
] as const)
  test(`${name} linkless button draws exactly as a linked one and takes focus`, async () => {
    const r = compilePage(
      siteWith([
        button('free', style),
        button('linked', style, { url: 'https://x.org/' }),
      ]),
      'home',
      { registry: sampleRegistry(), mode: 'live' },
    )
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
      assert.ok((await p.goto(url, 15000)).ok)
      const tags = await p.evaluate<string>(
        `[...document.querySelectorAll('button,a')].map(e => e.tagName).join()`,
      )
      assert.equal(tags, 'BUTTON,A')
      const drawn = await p.evaluate<string>(`(() => {
        const [a, b] = [...document.querySelectorAll('button,a')].map(e => getComputedStyle(e))
        return JSON.stringify(${JSON.stringify(look)}.map(k => [k, a[k], b[k]]))
      })()`)
      for (const [k, a, b] of JSON.parse(drawn) as [string, string, string][])
        if (k !== 'color' || 'base' in style)
          assert.equal(a, b, `${name}: ${k}`)
      await p.tab()
      assert.equal(
        await p.evaluate<string>(
          'document.activeElement && document.activeElement.tagName',
        ),
        'BUTTON',
      )
      assert.deepEqual(p.errors, [])
    } finally {
      await p.close()
    }
  })

test('a button with a gap puts exactly that gap between its icon and its label, and takes justify and align', async () => {
  const withIcon = (id: string, style: object): Node => ({
    ...node(id, 'button'),
    props: { label: 'Save', icon: 'home' },
    style,
  })
  const r = compilePage(
    siteWith([
      withIcon('gapped', {
        base: { gap: 8, justify: 'center', align: 'center' },
      }),
      withIcon('plain', {}),
    ]),
    'home',
    { registry: sampleRegistry(), mode: 'live' },
  )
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
    assert.ok((await p.goto(url, 15000)).ok)
    const read = JSON.parse(
      await p.evaluate<string>(`JSON.stringify([...document.querySelectorAll('button')].map(b => {
        const svg = b.querySelector('svg'), r = document.createRange()
        r.selectNodeContents([...b.childNodes].find(n => n.nodeType === 3))
        const cs = getComputedStyle(b)
        return { icon: svg.getBoundingClientRect().right, label: r.getBoundingClientRect().left, gap: cs.columnGap, justify: cs.justifyContent, align: cs.alignItems, font: parseFloat(cs.fontSize) }
      }))`),
    ) as {
      icon: number
      label: number
      gap: string
      justify: string
      align: string
      font: number
    }[]
    const [gapped, plain] = read
    assert.deepEqual(
      [gapped.gap, gapped.justify, gapped.align],
      ['8px', 'center', 'center'],
    )
    assert.ok(
      Math.abs(gapped.label - gapped.icon - 8) < 0.5,
      JSON.stringify(gapped),
    )
    // with no gap the icon keeps its own 0.5em margin
    assert.ok(
      Math.abs(plain.label - plain.icon - 0.5 * plain.font) < 0.5,
      JSON.stringify(plain),
    )
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
})

test('a button with an iconSize draws its icon at that size, on hover too, with the gap beside it unchanged', async () => {
  const withIcon = (id: string, style: object, props: object = {}): Node => ({
    ...node(id, 'button'),
    props: { label: 'Save', icon: 'home', ...props },
    style,
  })
  const r = compilePage(
    siteWith([
      withIcon('sized', {
        base: { gap: 8, iconSize: 16 },
        hover: { iconSize: 24 },
      }),
      withIcon('only', { base: { iconSize: 20 } }, { iconOnly: true }),
      withIcon('hoveronly', { hover: { iconSize: 30 } }),
      withIcon('plain', {}),
    ]),
    'home',
    { registry: sampleRegistry(), mode: 'live' },
  )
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
    assert.ok((await p.goto(url, 15000)).ok)
    const read = async () =>
      JSON.parse(
        await p.evaluate<string>(`JSON.stringify([...document.querySelectorAll('button')].map(b => {
          const svg = b.querySelector('svg'), box = svg.getBoundingClientRect()
          return { w: box.width, h: box.height, font: parseFloat(getComputedStyle(b).fontSize) }
        }))`),
      ) as { w: number; h: number; font: number }[]
    const [sized, only, hoverOnly, plain] = await read()
    assert.deepEqual([sized.w, sized.h], [16, 16])
    assert.deepEqual([only.w, only.h], [20, 20])
    // a layer that sets none keeps the icon at 1em, and so does a button with no iconSize
    assert.deepEqual(
      [hoverOnly.w, hoverOnly.h],
      [hoverOnly.font, hoverOnly.font],
    )
    assert.deepEqual([plain.w, plain.h], [plain.font, plain.font])
    // the gap is still the whole space between the icon and the label
    assert.equal(
      await p.evaluate<number>(
        `(() => { const b = document.querySelector('button'), r = document.createRange(); r.selectNodeContents([...b.childNodes].find(n => n.nodeType === 3)); return Math.round(r.getBoundingClientRect().left - b.querySelector('svg').getBoundingClientRect().right) })()`,
      ),
      8,
    )
    // the hover layer's size is read while the pointer is on the button
    const box = JSON.parse(
      await p.evaluate<string>(
        `JSON.stringify((() => { const b = document.querySelector('button').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } })())`,
      ),
    ) as { x: number; y: number }
    await p.pointer(box.x, box.y)
    const after = await read()
    assert.deepEqual([after[0].w, after[0].h], [24, 24])
    assert.deepEqual([after[1].w, after[1].h], [20, 20])
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
})
