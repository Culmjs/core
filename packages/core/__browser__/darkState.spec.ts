// the page is put in its dark scheme by hand, so the rules of every scheme are kept
import '../__tests__/asWritten.ts'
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
// `brand` is #2255aa in light and #85a2d0 in dark: the same name in hover and darkHover reads as two colours.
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
    base: { bg: '#c0c0c0', color: '#222222' },
    hover: { bg: '#e8e8e8', color: '#aa0000' },
    focus: { bg: '#dddddd' },
    dark: { bg: '#303030', color: '#333333' },
    darkHover: { bg: 'ink', color: 'brand' },
    darkFocus: { bg: 'brand' },
  },
}
// the page needs a scheme button for the saved choice to be read back; one test presses it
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
  fieldHover: string
  label: string
}
/** The button at rest, under a real pointer and then focused from the keyboard; the field under the pointer (its control's fill and its label's colour) and then focused from the keyboard. */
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
  const input = `document.querySelector('input[name=email]')`
  const [fx, fy] = JSON.parse(
    await js<string>(
      p,
      `(() => { const r = ${input}.getBoundingClientRect(); return JSON.stringify([r.x + r.width / 2, r.y + r.height / 2]) })()`,
    ),
  ) as [number, number]
  const fieldRest = await fill(p, input)
  await p.pointer(fx, fy)
  const fieldHover = await until(
    () => fill(p, input),
    v => v !== fieldRest,
  )
  const label = await js<string>(
    p,
    `getComputedStyle(${input}.parentElement).color`,
  )
  await p.pointer(790, 590)
  await until(
    () => fill(p, input),
    v => v === fieldRest,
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
  assert.ok(await focused(input), 'the field took focus from the keyboard')
  return {
    scheme,
    rest,
    hover,
    ring: ringed,
    field: await fill(p, input),
    fieldHover,
    label,
  }
}

const LIGHT: Omit<Seen, 'scheme'> = {
  rest: 'rgb(192, 192, 192)',
  hover: 'rgb(34, 85, 170)',
  ring: 'rgb(255, 0, 0) 0px 0px 0px 3px',
  field: 'rgb(221, 221, 221)',
  fieldHover: 'rgb(232, 232, 232)',
  label: 'rgb(170, 0, 0)',
}
// the dark layer's values at rest, and the darkHover and darkFocus values in the dark palette's brand (#85a2d0)
const DARK: Omit<Seen, 'scheme'> = {
  rest: 'rgb(48, 48, 48)',
  hover: 'rgb(133, 162, 208)',
  ring: 'rgb(133, 162, 208) 0px 0px 0px 4px',
  field: 'rgb(133, 162, 208)',
  fieldHover: 'rgb(236, 235, 240)',
  label: 'rgb(133, 162, 208)',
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

test('a visitor who presses the dark button gets the dark layers on a light system', async () => {
  await open(async p => {
    await p.setScheme('light')
    await js(p, 'localStorage.clear()')
    await p.goto(url, 15000)
    try {
      await js(
        p,
        `document.querySelector('[data-s-on*=":scheme:dark"]').click()`,
      )
      assert.deepEqual(await seen(p), { scheme: 's-scheme-dark', ...DARK })
    } finally {
      await js(p, 'localStorage.clear()')
    }
  })
})

test('a saved light scheme on a dark system shows the light values, and the dark layers do not apply', async () => {
  await open(async (p, reload) => {
    await p.setScheme('dark')
    await js(p, `localStorage.setItem('culm-scheme', 'light')`)
    await reload()
    try {
      assert.deepEqual(await seen(p), { scheme: 's-scheme-light', ...LIGHT })
    } finally {
      await js(p, 'localStorage.clear()')
    }
  })
})
