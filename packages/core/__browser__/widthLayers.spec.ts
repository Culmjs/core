// The md and sm width layers in a real browser: what a block computes at each side of 640 and 768 px, and that phone still wins at 600.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Node } from '../src/index.ts'
import { sampleRegistry, siteWith, text } from '../__tests__/kit.ts'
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
const box = (id: string, style: object, more: object = {}): Node =>
  ({ id, kind: 'box', name: id, slot: {}, style, ...more }) as Node
const row = (id: string, style: object, children: Node[]): Node =>
  ({ id, kind: 'row', name: id, slot: {}, style, children }) as Node

// Each block sets the same properties in every layer with a different value, so a layer that loses the cascade shows.
const nodes: Node[] = [
  box('pad', {
    base: { padding: 48 },
    tablet: { padding: 40 },
    md: { padding: 32 },
    sm: { padding: 24 },
    phone: { padding: 16 },
  }),
  // a layer between two others, alone
  box('mdonly', { base: { padding: 48 }, md: { padding: 32 } }),
  box('sonly', { base: { padding: 48 }, sm: { padding: 24 } }),
  // the pagination case: a word hidden below 640 px, and a chevron that shows there
  text('word', 'Next', { style: { sm: { hidden: true } } }),
  text('chev', '>', {
    style: { base: { hidden: true }, sm: { hidden: false } },
  }),
  // hidden in md, shown again in phone
  box('back', { md: { hidden: true }, phone: { hidden: false } }),
  // the dialog's footer: a row below 640 px that stacks, with the order a column-reverse gives
  row('foot', { base: { gap: 8 }, sm: { direction: 'column' } }, [
    text('one', 'one', { style: { sm: { order: 2 } } }),
    text('two', 'two', { style: { sm: { order: 1 } } }),
  ]),
  box('spin', { base: { rotate: 10 }, sm: { scale: 2 } }),
]

async function open(run: (p: Page) => Promise<void>) {
  const r = compilePage(siteWith(nodes), 'home', {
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
    await p.setReducedMotion(false)
    await p.setViewport(1280, 900)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

/** Runs `read` in the page at `width`; `kids` are the page's blocks in the order of `nodes`, and `cs` reads a computed style. */
const pick = async <T>(p: Page, width: number, read: string): Promise<T> => {
  await p.setViewport(width, 900)
  return JSON.parse(
    await p.evaluate<string>(`JSON.stringify((() => {
      const kids = [...document.querySelector('main > div').children]
      const cs = e => getComputedStyle(e)
      ${read}
    })())`),
  ) as T
}
const [PAD, MDONLY, SONLY, WORD, CHEV, BACK, FOOT, SPIN] = [
  0, 1, 2, 3, 4, 5, 6, 7,
]

test('padding changes at 1024, 767 and 639 px and at 600, each layer winning inside its own width and the narrower one winning where they overlap', async () => {
  await open(async p => {
    const pads = (w: number) =>
      pick<string[]>(
        p,
        w,
        `return [${PAD}, ${MDONLY}, ${SONLY}].map(i => cs(kids[i]).paddingTop)`,
      )
    assert.deepEqual(await pads(1280), ['48px', '48px', '48px'])
    assert.deepEqual(await pads(1025), ['48px', '48px', '48px'])
    assert.deepEqual(await pads(1024), ['40px', '48px', '48px'])
    assert.deepEqual(await pads(768), ['40px', '48px', '48px'])
    assert.deepEqual(await pads(767), ['32px', '32px', '48px'])
    assert.deepEqual(await pads(700), ['32px', '32px', '48px'])
    assert.deepEqual(await pads(640), ['32px', '32px', '48px'])
    assert.deepEqual(await pads(639), ['24px', '32px', '24px'])
    assert.deepEqual(await pads(601), ['24px', '32px', '24px'])
    // phone still wins at 600 and below, over sm, md and tablet
    assert.deepEqual(await pads(600), ['16px', '32px', '24px'])
    assert.deepEqual(await pads(390), ['16px', '32px', '24px'])
  })
})

test('a word hidden in sm is shown at 640 and gone at 639, and the chevron that replaces it is the other way round', async () => {
  await open(async p => {
    const shown = (w: number) =>
      pick<{ word: boolean; chev: boolean }>(
        p,
        w,
        `return { word: cs(kids[${WORD}]).display !== 'none', chev: cs(kids[${CHEV}]).display !== 'none' }`,
      )
    assert.deepEqual(await shown(1280), { word: true, chev: false })
    assert.deepEqual(await shown(640), { word: true, chev: false })
    assert.deepEqual(await shown(639), { word: false, chev: true })
    assert.deepEqual(await shown(390), { word: false, chev: true })
  })
})

test('a block hidden in md is hidden from 767 px down, and phone shows it again at 600', async () => {
  await open(async p => {
    const display = (w: number) =>
      pick<string>(p, w, `return cs(kids[${BACK}]).display`)
    assert.equal(await display(768), 'block')
    assert.equal(await display(767), 'none')
    assert.equal(await display(601), 'none')
    assert.equal(await display(600), 'block')
  })
})

test('a row below 640 px stacks and draws its children in the order the layer gives, and not at 640', async () => {
  await open(async p => {
    const foot = (w: number) =>
      pick<{ dir: string; order: string[]; top: string }>(
        p,
        w,
        `const f = kids[${FOOT}], [one, two] = [...f.children]
        return {
          dir: cs(f).flexDirection,
          order: [cs(one).order, cs(two).order],
          top: (() => { const [a, b] = [one, two].map(e => e.getBoundingClientRect()); return (a.top - b.top || a.left - b.left) < 0 ? 'one' : 'two' })(),
        }`,
      )
    assert.deepEqual(await foot(640), {
      dir: 'row',
      order: ['0', '0'],
      top: 'one',
    })
    // at 639 the layer says column and two (order 1) sits above one (order 2); a row also folds to a column at 600 and below, so 639 is the layer's own reading
    assert.deepEqual(await foot(639), {
      dir: 'column',
      order: ['2', '1'],
      top: 'two',
    })
  })
})

test('a transform set in sm restates the base layer: rotate and scale together below 640 px, rotate alone from it', async () => {
  await open(async p => {
    const matrix = async (w: number) => {
      const m = await pick<string>(p, w, `return cs(kids[${SPIN}]).transform`)
      const [a, b] = m
        .replace(/^matrix\(|\)$/g, '')
        .split(',')
        .map(Number)
      return {
        scale: +Math.hypot(a!, b!).toFixed(3),
        deg: Math.round((Math.atan2(b!, a!) * 180) / Math.PI),
      }
    }
    assert.deepEqual(await matrix(640), { scale: 1, deg: 10 })
    assert.deepEqual(await matrix(639), { scale: 2, deg: 10 })
  })
})
