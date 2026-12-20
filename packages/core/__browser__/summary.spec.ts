// A details' summary in a real browser: the icon that turns, the summary's own style, the focus ring that replaces the outline, and the marker colour.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, defaultSiteStyles, type Node } from '../src/index.ts'
import { LOOK, node, sampleRegistry, siteWith } from '../__tests__/kit.ts'
import { ACCORDION } from '../__tests__/summaryKit.ts'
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
const flip: Node = {
  ...node('sc', 'button'),
  props: { label: 'Dark' },
  on: [{ on: 'click', do: { scheme: 'dark' } }],
}
const para = (id: string, text: string): Node => ({
  id,
  kind: 'text',
  name: id,
  slot: {},
  props: { level: 'p', runs: [{ text }] },
})
const item = (id: string, summary: string, props: object, style?: object) =>
  ({
    id,
    kind: 'details',
    name: id,
    slot: {},
    props: { summary, ...props },
    ...(style ? { style } : {}),
    children: [para(`${id}a`, `Answer of ${id}`)],
  }) as Node
// a native marker and a drawn one, each in a marker colour no other rule sets
const native = item(
  'nat',
  'Native',
  { marker: 'default' },
  {
    base: { markerColor: '#ff0000' },
  },
)
const drawn = item(
  'drw',
  'Drawn',
  { marker: 'chevron' },
  {
    base: { markerColor: '#00aa00' },
  },
)
const acc: Node = ACCORDION
// the summary's hover colour is a site colour with its own dark value, and no dark.summary key hides it
const hv = item(
  'hv',
  'Hover',
  { marker: 'none' },
  { hover: { summary: { color: { style: 'tone' } } } },
)
const TONE = {
  colors: [
    {
      id: 'tone',
      name: 'Tone',
      value: '#cc0000' as const,
      darkValue: '#00cc00' as const,
    },
  ],
  shadows: [],
}

async function open(
  run: (p: Page) => Promise<void>,
  scheme: 'light' | 'dark' = 'light',
) {
  const r = compilePage(
    siteWith([flip, acc, native, drawn, hv], {
      styles: { ...defaultSiteStyles(LOOK), ...TONE },
    }),
    'home',
    {
      registry: sampleRegistry(),
      mode: 'live',
    },
  )
  assert.ok(r.ok, JSON.stringify(r.problems))
  const files = new Map((r.assets ?? []).map(a => [url + a.path, a.content]))
  const p = await browser.newPage()
  try {
    await p.answer(async u =>
      u === url
        ? { type: 'text/html', body: r.html }
        : files.has(u)
          ? { type: 'text/javascript', body: files.get(u)! }
          : u === url + 'favicon.ico'
            ? { type: 'image/x-icon', body: '' }
            : undefined,
    )
    await p.setViewport(800, 700)
    await p.setReducedMotion(false)
    assert.ok((await p.goto(url, 15000)).ok)
    await p.setScheme(scheme)
    await js(p, 'localStorage.clear()') // the dark press of an earlier test is saved
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await js(p, 'localStorage.clear()').catch(() => undefined)
    await p.close()
  }
}

const js = <T>(p: Page, expr: string) => p.evaluate<T>(expr)
const D = (i: number) => `document.querySelectorAll('details')[${i}]`
const SUM = (i: number) => `${D(i)}.firstElementChild`
const centre = async (p: Page, sel: string) =>
  JSON.parse(
    await js<string>(
      p,
      `(() => { const r = ${sel}.getBoundingClientRect(); return JSON.stringify([r.x + 20, r.y + r.height / 2]) })()`,
    ),
  ) as [number, number]
const css = (p: Page, sel: string, prop: string, pseudo = 'null') =>
  js<string>(p, `getComputedStyle(${sel}, ${pseudo}).${prop}`)
async function until<T>(get: () => Promise<T>, ok: (v: T) => boolean) {
  let v = await get()
  for (let i = 0; i < 50 && !ok(v); i++) {
    await new Promise(r => setTimeout(r, 60))
    v = await get()
  }
  return v
}

/** The focus mark of the page: which element is focused from the keyboard, its outline, and every element that draws a ring (a box-shadow of 0 blur). */
async function mark(p: Page) {
  return JSON.parse(
    await js<string>(
      p,
      `JSON.stringify((() => {
        const f = document.activeElement
        const ringed = [...document.querySelectorAll('details, details > summary, details > *')]
          .filter(e => getComputedStyle(e).boxShadow !== 'none')
          .map(e => e.tagName.toLowerCase())
        return { tag: f.tagName.toLowerCase(), visible: f.matches(':focus-visible'), outline: getComputedStyle(f).outlineStyle, shadow: getComputedStyle(f).boxShadow, ringed }
      })())`,
    ),
  ) as {
    tag: string
    visible: boolean
    outline: string
    shadow: string
    ringed: string[]
  }
}

/** The keyboard starts from the scheme button, so the next stop is the accordion's own summary. */
async function focusFirstSummary(p: Page) {
  await js(p, `document.querySelector('button').focus()`)
  await p.tab()
}

test('a keyboard-focused summary draws a 3 px ring and no outline, one mark, in light and after a real switch to dark', async () => {
  await open(async p => {
    await focusFirstSummary(p)
    const light = await mark(p)
    assert.equal(light.tag, 'summary')
    assert.equal(light.visible, true)
    assert.equal(light.outline, 'none')
    assert.equal(light.shadow, 'rgb(34, 85, 170) 0px 0px 0px 3px')
    assert.deepEqual(light.ringed, ['summary'])
    // a real press of the page's dark button
    await js(p, `document.querySelector('[data-s-on*=":scheme:dark"]').click()`)
    await focusFirstSummary(p)
    const dark = await mark(p)
    assert.equal(dark.tag, 'summary')
    assert.equal(dark.outline, 'none')
    assert.equal(dark.shadow, 'rgb(133, 162, 208) 0px 0px 0px 3px')
    assert.deepEqual(dark.ringed, ['summary'])
  })
})

test('the underline is on the summary while the pointer is on it, and not while it is on the answer', async () => {
  await open(async p => {
    await p.pointer(700, 650) // away
    // open the item, so its answer has a box to hover
    await js(p, `${D(0)}.open = true`)
    const line = () => css(p, SUM(0), 'textDecorationLine')
    assert.equal(await line(), 'none')
    const [sx, sy] = await centre(p, SUM(0))
    await p.pointer(sx, sy)
    assert.equal(await until(line, v => v === 'underline'), 'underline')
    const [ax, ay] = await centre(p, `${D(0)}.lastElementChild`)
    await p.pointer(ax, ay)
    assert.equal(
      await until(line, v => v === 'none'),
      'none',
      'the answer under the pointer does not underline the summary',
    )
    // the summary's own look: block padding 16 px, 6 px corners, the open colour
    assert.equal(await css(p, SUM(0), 'paddingTop'), '16px')
    assert.equal(await css(p, SUM(0), 'paddingBottom'), '16px')
    assert.equal(await css(p, SUM(0), 'borderTopLeftRadius'), '6px')
    assert.equal(await css(p, SUM(0), 'color'), 'rgb(17, 17, 17)')
  })
})

test('the icon turns half a turn over markerMs when the item opens and turns back when it closes', async () => {
  await open(async p => {
    const ICON = `${SUM(0)}.querySelector('.s-si')`
    const angle = () =>
      js<number>(
        p,
        `(() => { const m = new DOMMatrix(getComputedStyle(${ICON}).transform); return Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI * 10) / 10 })()`,
      )
    assert.equal(Math.abs(await angle()), 0)
    assert.equal(await css(p, ICON, 'transitionDuration'), '0.2s')
    // sample every frame from the click until the icon rests
    const run = async () => {
      await js(
        p,
        `window.__a = []; (function f(){ const m = new DOMMatrix(getComputedStyle(${ICON}).transform); window.__a.push(Math.abs(Math.atan2(m.b, m.a) * 180 / Math.PI)); if (window.__a.length < 90) requestAnimationFrame(f) })()`,
      )
      const [x, y] = await centre(p, SUM(0))
      await p.pointer(x, y, true)
      return until(
        () => js<number[]>(p, 'window.__a'),
        a => a.length >= 90,
      )
    }
    const opened = await run()
    assert.equal(await js(p, `${D(0)}.open`), true)
    assert.ok(Math.abs(opened.at(-1)! - 180) < 0.5, `ends at ${opened.at(-1)}`)
    assert.ok(
      opened.some(a => a > 5 && a < 175),
      `it passes through the turn: ${opened.filter((_, i) => i % 6 === 0)}`,
    )
    const closed = await run()
    assert.equal(await js(p, `${D(0)}.open`), false)
    assert.ok(closed.at(-1)! < 0.5, `ends at ${closed.at(-1)}`)
    assert.ok(closed.some(a => a > 5 && a < 175))
  })
})

test('markerColor paints the native marker and the drawn one', async () => {
  await open(async p => {
    assert.equal(await css(p, SUM(1), 'color', "'::marker'"), 'rgb(255, 0, 0)')
    assert.equal(
      await css(p, SUM(2), 'borderRightColor', "'::after'"),
      'rgb(0, 170, 0)',
    )
    // the item that has an icon and no markerColor keeps the icon's own colour, not the marker colour
    assert.notEqual(
      await css(p, `${SUM(0)}.querySelector('.s-si')`, 'color'),
      'rgb(255, 0, 0)',
    )
  })
})

test('a state value of the summary in a site colour shows its dark value on hover in the dark scheme, which is why a dark state layer needs no summary', async () => {
  const hoverColour = async (p: Page) => {
    await p.pointer(700, 650)
    const [x, y] = await centre(p, SUM(3))
    await p.pointer(x, y)
    return until(
      () => css(p, SUM(3), 'color'),
      v => v !== 'rgb(17, 17, 17)' && v !== 'rgb(236, 235, 240)',
    )
  }
  await open(async p => {
    assert.equal(await hoverColour(p), 'rgb(204, 0, 0)')
  }, 'light')
  await open(async p => {
    assert.equal(await hoverColour(p), 'rgb(0, 204, 0)')
  }, 'dark')
})
