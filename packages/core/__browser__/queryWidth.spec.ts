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
const words = (id: string): Node => ({
  ...node(`${id}t`, 'text'),
  props: { level: 'p', runs: [{ text: id }] },
})
/** A block that asks its container: 4 px of padding, 20 from 448 px wide and 30 from 700, and 7 on a phone, where the viewport's layer must still win. */
const asks = (id: string): Node => ({
  ...node(id, 'column', [words(id)]),
  style: {
    base: { padding: 4 },
    atWidth: [
      { min: 448, decl: { padding: 20 } },
      { min: 700, decl: { padding: 30 } },
    ],
    phone: { padding: 7 },
  },
})
const holder = (id: string, kids: Node[], width?: number): Node => ({
  ...node(id, 'column', kids),
  style: {
    base: {
      queryWidth: true,
      ...(width ? { width: { n: width, unit: 'px' } } : {}),
    },
  },
})
// a wide container, a 300 px one, and a 300 px one inside the wide one: each asks the nearest one above it
const page: Node[] = [
  holder('wide', [asks('inwide')]),
  holder('narrow', [asks('innarrow')], 300),
  holder('outer', [holder('inner', [asks('innest')], 300)]),
  // a container nobody asks, and the block that has one above it only through a block without queryWidth
  holder('plain', [{ ...node('mid', 'box', [asks('deep')]) }]),
]

async function open(run: (p: Page) => Promise<void>) {
  const r = compilePage(siteWith(page), 'home', {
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
    await p.setViewport(1000, 700)
    await p.goto(url, 15000)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

const padding = (p: Page, id: string) =>
  p.evaluate<string>(
    `getComputedStyle([...document.querySelectorAll('p')].find(x => x.textContent === '${id}').parentElement).paddingTop`,
  )

test('a container is a named inline-size container, and a block asks the nearest one above it', async () => {
  await open(async p => {
    assert.deepEqual(
      await p.evaluate<string[]>(
        `[...document.querySelectorAll('p')].map(x => getComputedStyle(x.parentElement.parentElement).containerType + ' ' + getComputedStyle(x.parentElement.parentElement).containerName).slice(0, 2)`,
      ),
      ['inline-size s-q', 'inline-size s-q'],
    )
    // 1,000 px wide: the whole entry list applies, the later entry last
    assert.equal(await padding(p, 'inwide'), '30px')
    // 300 px wide: below every entry, whatever the viewport is
    assert.equal(await padding(p, 'innarrow'), '4px')
    // the 300 px container inside the wide one is the one asked
    assert.equal(await padding(p, 'innest'), '4px')
    // a block inside a block that sets no queryWidth asks the one further up
    assert.equal(await padding(p, 'deep'), '30px')
  })
})

test('the entries follow the width of the container as the window changes, and the phone layer of the viewport still wins on a phone', async () => {
  await open(async p => {
    // the page is as wide as the window: 650 holds the first entry only, 720 both
    await p.setViewport(650, 700)
    assert.equal(await padding(p, 'inwide'), '20px')
    await p.setViewport(720, 700)
    assert.equal(await padding(p, 'inwide'), '30px')
    // 447 px: no entry holds, and the phone layer (up to 600) sets 7
    await p.setViewport(447, 700)
    assert.equal(await padding(p, 'inwide'), '7px')
    // 500 px: the container is wide enough for the first entry, but a phone's own layer is written after it and wins
    await p.setViewport(500, 700)
    assert.equal(await padding(p, 'inwide'), '7px')
    // back on a wide window the entry holds again
    await p.setViewport(1000, 700)
    assert.equal(await padding(p, 'inwide'), '30px')
  })
})
