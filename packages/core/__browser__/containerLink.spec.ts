// A column with a link is one real link in a browser: an `a` that lays out as the column did, takes the keyboard, draws its own focus outline and follows its address.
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
const words = (id: string, text: string): Node => ({
  ...node(id, 'text'),
  props: { level: 'p', runs: [{ text }] },
})
const card: Node = {
  ...node('card', 'column', [
    words('head', 'Pay by card'),
    words('body', 'One link, many words'),
  ]),
  props: { link: { url: '#end' } },
  style: {
    base: { padding: 16, gap: 4, width: { n: 300, unit: 'px' } },
    hover: { bg: '#ffeecc' },
    focus: { outline: { color: '#cc0000', width: 3, offset: 2 } },
    darkFocus: { outline: { color: '#00cc00' } },
  },
}
const out: Node = { ...node('out', 'button'), props: { label: 'Out' } }
const end: Node = words('end', 'The end')

async function open(run: (p: Page) => Promise<void>, shown: Node = card) {
  const r = compilePage(siteWith([shown, out, end]), 'home', {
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
    await p.setViewport(800, 600)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

const CARD = `document.querySelector('main a')`
const read = <T>(p: Page, expr: string) => p.evaluate<T>(expr)
const css = (p: Page, prop: string) =>
  read<string>(p, `getComputedStyle(${CARD}).${prop}`)

test('the linked column is an a that lays out as a column, with the text colour and no underline', async () => {
  await open(async p => {
    await p.setScheme('light')
    assert.equal(await read(p, `${CARD}.tagName`), 'A')
    assert.equal(await read(p, `${CARD}.getAttribute('href')`), '#w-end')
    assert.equal(await css(p, 'display'), 'flex')
    assert.equal(await css(p, 'flexDirection'), 'column')
    assert.equal(await css(p, 'width'), '300px')
    assert.equal(await css(p, 'textDecorationLine'), 'none')
    assert.equal(
      await css(p, 'color'),
      await read(p, `getComputedStyle(${CARD}.parentElement).color`),
      'the colour of the text around it, not the link blue',
    )
    // its two lines are stacked, 4 px apart
    const [a, b] = JSON.parse(
      await read<string>(
        p,
        `JSON.stringify([...${CARD}.children].map(c => c.getBoundingClientRect().top))`,
      ),
    ) as number[]
    assert.ok(b! > a!)
  })
})

test('Tab reaches the card, which draws its own outline, and leaves it for the next control', async () => {
  await open(async p => {
    await p.setScheme('light')
    assert.equal(await css(p, 'outlineStyle'), 'none')
    await p.tab()
    assert.equal(await read(p, `document.activeElement === ${CARD}`), true)
    assert.equal(await css(p, 'outlineStyle'), 'solid')
    assert.equal(await css(p, 'outlineWidth'), '3px')
    assert.equal(await css(p, 'outlineColor'), 'rgb(204, 0, 0)')
    assert.equal(await css(p, 'outlineOffset'), '2px')
    await p.tab()
    assert.equal(await read(p, `document.activeElement.textContent`), 'Out')
    assert.equal(await css(p, 'outlineStyle'), 'none')
  })
})

test('in dark the darkFocus colour wins and the width of focus is kept', async () => {
  await open(async p => {
    await p.setScheme('dark')
    await p.tab()
    assert.equal(await read(p, `document.activeElement === ${CARD}`), true)
    assert.equal(await css(p, 'outlineColor'), 'rgb(0, 204, 0)')
    assert.equal(await css(p, 'outlineWidth'), '3px')
    assert.equal(await css(p, 'outlineStyle'), 'solid')
  })
})

test('the pointer over its words is over the link: the hover fill shows and a click follows the address', async () => {
  await open(async p => {
    await p.setScheme('light')
    const at = JSON.parse(
      await read<string>(
        p,
        `JSON.stringify((r => [r.left + 20, r.top + 20])(${CARD}.firstElementChild.getBoundingClientRect()))`,
      ),
    ) as [number, number]
    await p.pointer(at[0], at[1])
    assert.equal(await css(p, 'backgroundColor'), 'rgb(255, 238, 204)')
    await p.pointer(at[0], at[1], true)
    assert.equal(await read(p, 'location.hash'), '#w-end')
  })
})

const zoom: Node = {
  ...node('zoom', 'box', [words('zt', 'Zoom')]),
  motion: {
    trigger: 'hover',
    steps: [
      {
        target: 'self',
        from: { opacity: 1 },
        to: { opacity: 0.5 },
        durationMs: 50,
      },
    ],
  },
}
const zoomCard: Node = { ...card, children: [zoom, ...(card.children ?? [])] }
const settled = (p: Page) =>
  read<string>(
    p,
    `new Promise(r => setTimeout(() => r(getComputedStyle(${CARD}.firstElementChild).opacity), 400))`,
  )

test('a hover motion on a block inside the link plays when the link has focus and adds no tab stop', async () => {
  await open(async p => {
    await p.setScheme('light')
    await p.setReducedMotion(false)
    assert.equal(
      await read(p, `${CARD}.querySelectorAll('[tabindex]').length`),
      0,
    )
    assert.equal(await settled(p), '1')
    await p.tab()
    assert.equal(await read(p, `document.activeElement === ${CARD}`), true)
    assert.equal(await settled(p), '0.5')
    await p.tab()
    assert.equal(await read(p, `document.activeElement.textContent`), 'Out')
    assert.equal(await settled(p), '1')
  }, zoomCard)
})
