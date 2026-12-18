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
// A card that rings red while anything inside it has focus; in dark it rests with a blue ring of its own, which the focus ring must win over.
const card: Node = {
  ...node('card', 'box', [
    { ...node('go', 'button'), props: { label: 'Go' } },
    {
      ...node('more', 'details'),
      props: { summary: 'More' },
      children: [
        { ...node('tx', 'text'), props: { level: 'p', runs: [{ text: 'x' }] } },
      ],
      style: { focusWithin: { shadow: ring('#ff0000', 2) } },
    },
  ]),
  style: {
    base: { padding: 16 },
    dark: { shadow: ring('#0000ff', 1) },
    focusWithin: { shadow: ring('#ff0000', 3), borderColor: '#00aa00' },
  },
}
const out: Node = { ...node('out', 'button'), props: { label: 'Out' } }
// the page needs a scheme button for the saved choice to be read back
const flip: Node = {
  ...node('sc', 'button'),
  props: { label: 'Dark' },
  on: [{ on: 'click', do: { scheme: 'dark' } }],
}

async function open(run: (p: Page) => Promise<void>) {
  const r = compilePage(siteWith([card, out, flip]), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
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
    await p.goto(url, 15000)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

const js = <T>(p: Page, expr: string) => p.evaluate<T>(expr)
const CARD = `document.querySelector('button').parentElement`
const DETAILS = `document.querySelector('details')`
const shadow = (p: Page, sel: string) =>
  js<string>(p, `getComputedStyle(${sel}).boxShadow`)
const edge = (p: Page, sel: string) =>
  js<string>(p, `getComputedStyle(${sel}).borderTopColor`)
const focusedIs = (p: Page, text: string) =>
  js<boolean>(p, `document.activeElement.textContent.startsWith('${text}')`)

const RED3 = 'rgb(255, 0, 0) 0px 0px 0px 3px'
const RED2 = 'rgb(255, 0, 0) 0px 0px 0px 2px'
const BLUE1 = 'rgb(0, 0, 255) 0px 0px 0px 1px'

test('a card rings while a button or a summary inside it has focus, and not while focus is outside', async () => {
  await open(async p => {
    await p.setScheme('light')
    await js(p, 'localStorage.clear()')
    await p.goto(url, 15000)
    assert.equal(await shadow(p, CARD), 'none')
    await p.tab()
    assert.ok(await focusedIs(p, 'Go'))
    assert.equal(await shadow(p, CARD), RED3)
    assert.equal(await edge(p, CARD), 'rgb(0, 170, 0)')
    // the details inside is not the focused node, and holds no focus-within yet
    assert.equal(await shadow(p, DETAILS), 'none')
    await p.tab()
    assert.ok(await focusedIs(p, 'More'))
    assert.equal(await shadow(p, CARD), RED3)
    assert.equal(await shadow(p, DETAILS), RED2)
    await p.tab()
    assert.ok(await focusedIs(p, 'Out'))
    assert.equal(await shadow(p, CARD), 'none')
    assert.equal(await shadow(p, DETAILS), 'none')
  })
})

test('in dark the card rests with its dark ring and the focus-within ring wins over it, then gives it back', async () => {
  await open(async p => {
    await p.setScheme('dark')
    await js(p, 'localStorage.clear()')
    await p.goto(url, 15000)
    assert.equal(await shadow(p, CARD), BLUE1)
    await p.tab()
    assert.ok(await focusedIs(p, 'Go'))
    assert.equal(await shadow(p, CARD), RED3)
    await p.tab()
    await p.tab()
    assert.ok(await focusedIs(p, 'Out'))
    assert.equal(await shadow(p, CARD), BLUE1)
  })
})

test('a saved dark scheme on a light system is the same: the layer is written once, for both', async () => {
  await open(async p => {
    await p.setScheme('light')
    await js(p, `localStorage.setItem('culm-scheme', 'dark')`)
    await p.goto(url, 15000)
    try {
      assert.equal(await shadow(p, CARD), BLUE1)
      await p.tab()
      assert.equal(await shadow(p, CARD), RED3)
    } finally {
      await js(p, 'localStorage.clear()')
    }
  })
})
