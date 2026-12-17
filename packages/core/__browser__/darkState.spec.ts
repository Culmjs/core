import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Color, type Node } from '../src/index.ts'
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
const ring = (color: Color, spread: number) => ({
  x: 0,
  y: 0,
  blur: 0,
  spread,
  color,
})
// Every layer of a button and a field sets the same properties, with a different value, so a layer that loses the cascade shows.
// `brand` is #2244aa in light and #8598d0 in dark: the same name in hover and darkHover reads as two colours.
const button: Node = {
  ...node('b', 'button'),
  props: { label: 'Go' },
  style: {
    base: { bg: '#c0c0c0' },
    hover: { bg: 'brand' },
    focus: { shadow: ring('#ff0000', 3) },
    dark: { bg: '#303030', shadow: ring('#0000ff', 1) },
    darkHover: { bg: 'brand' },
    darkFocus: { shadow: ring('brand', 4) },
  },
}
const field: Node = {
  ...node('fld', 'field'),
  props: { name: 'email', label: 'Email' },
  style: {
    base: { bg: '#c0c0c0' },
    focus: { bg: '#dddddd' },
    dark: { bg: '#303030' },
    darkFocus: { bg: 'brand' },
  },
}
const flip: Node = {
  ...node('sc', 'button'),
  props: { label: 'Dark' },
  on: [{ on: 'click', do: { scheme: 'dark' } }],
}

async function open(
  run: (p: Page, reload: () => Promise<void>) => Promise<void>,
) {
  const r = compilePage(
    siteWith([button, node('fm', 'form', [field]), flip]),
    'home',
    { registry: sampleRegistry(), mode: 'live' },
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
    await p.setViewport(800, 600)
    await p.setReducedMotion(false)
    const reload = async () => void assert.ok((await p.goto(url, 15000)).ok)
    await reload()
    await run(p, reload)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

const js = <T>(p: Page, expr: string) => p.evaluate<T>(expr)
const BTN = `[...document.querySelectorAll('button')].find(b => b.textContent === 'Go')`
const fill = (p: Page, sel = BTN) =>
  js<string>(p, `getComputedStyle(${sel}).backgroundColor`)
/** Reads again, a frame at a time, until `ok` holds (about 3 s at most): the pointer's `:hover` follows a frame later. */
async function until<T>(get: () => Promise<T>, ok: (v: T) => boolean) {
  let v = await get()
  for (let i = 0; i < 50 && !ok(v); i++) {
    await new Promise(r => setTimeout(r, 60))
    v = await get()
  }
  return v
}

type Seen = {
  scheme: string
  rest: string
  hover: string
  ring: string
  field: string
}
/** The button at rest, under a real pointer and then focused from the keyboard, and the field focused from the keyboard. */
async function seen(p: Page): Promise<Seen> {
  const scheme = await js<string>(
    p,
    `document.querySelector('.s-site').className.match(/s-scheme-\\w+/)[0]`,
  )
  const rest = await fill(p)
  const [x, y] = JSON.parse(
    await js<string>(
      p,
      `(() => { const r = ${BTN}.getBoundingClientRect(); return JSON.stringify([r.x + r.width / 2, r.y + r.height / 2]) })()`,
    ),
  ) as [number, number]
  await p.pointer(x, y)
  const hover = await until(
    () => fill(p),
    v => v !== rest,
  )
  await p.pointer(790, 590)
  await until(
    () => fill(p),
    v => v === rest,
  )
  await p.tab()
  const focused = (sel: string) =>
    js<boolean>(
      p,
      `document.activeElement === ${sel} && document.activeElement.matches(':focus-visible')`,
    )
  assert.ok(await focused(BTN), 'the button took focus from the keyboard')
  const ringed = await js<string>(p, `getComputedStyle(${BTN}).boxShadow`)
  await p.tab()
  const input = `document.querySelector('input[name=email]')`
  assert.ok(await focused(input), 'the field took focus from the keyboard')
  return { scheme, rest, hover, ring: ringed, field: await fill(p, input) }
}

const LIGHT: Omit<Seen, 'scheme'> = {
  rest: 'rgb(192, 192, 192)',
  hover: 'rgb(34, 85, 170)',
  ring: 'rgb(255, 0, 0) 0px 0px 0px 3px',
  field: 'rgb(221, 221, 221)',
}
// the dark layer's values at rest, and the darkHover and darkFocus values in the dark palette's brand (#85a2d0)
const DARK: Omit<Seen, 'scheme'> = {
  rest: 'rgb(48, 48, 48)',
  hover: 'rgb(133, 162, 208)',
  ring: 'rgb(133, 162, 208) 0px 0px 0px 4px',
  field: 'rgb(133, 162, 208)',
}

test('darkHover and darkFocus apply on a site that follows the system, with prefers-color-scheme: dark', async () => {
  await open(async p => {
    await p.setScheme('dark')
    await js(p, 'localStorage.clear()')
    await p.goto(url, 15000)
    assert.deepEqual(await seen(p), { scheme: 's-scheme-auto', ...DARK })
  })
})

test('darkHover and darkFocus apply on a site whose saved scheme is dark, whatever the system says', async () => {
  await open(async (p, reload) => {
    await p.setScheme('light')
    await js(p, `localStorage.setItem('culm-scheme', 'dark')`)
    await reload()
    try {
      assert.deepEqual(await seen(p), { scheme: 's-scheme-dark', ...DARK })
    } finally {
      await js(p, 'localStorage.clear()')
    }
  })
})

test('the same node in light keeps its hover and focus values, the dark layers beneath them unused', async () => {
  await open(async p => {
    await p.setScheme('light')
    await js(p, 'localStorage.clear()')
    await p.goto(url, 15000)
    assert.deepEqual(await seen(p), { scheme: 's-scheme-auto', ...LIGHT })
  })
})
