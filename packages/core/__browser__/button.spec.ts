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
