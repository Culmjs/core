import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Node, type SiteDocument } from '../src/index.ts'
import { node, sampleRegistry, siteWith, text } from '../__tests__/kit.ts'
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
const W = 800
const H = 900

async function open(
  nodes: Node[],
  run: (p: Page) => Promise<void>,
  o: {
    reduced?: boolean
    scheme?: 'light' | 'dark'
    doc?: Partial<SiteDocument>
  } = {},
) {
  const r = compilePage(siteWith(nodes, o.doc), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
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
    await p.setViewport(W, H)
    await p.setReducedMotion(o.reduced === true)
    if (o.scheme) await p.setScheme(o.scheme)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

const heading = (id: string) =>
  text(`${id}h`, 'Title', { props: { level: 'h2', runs: [{ text: 'Title' }] } })
const opener = (id: string): Node => ({
  ...node(`${id}o`, 'button'),
  props: { label: `Open ${id}`, opens: id, command: 'show-modal' },
})
const closer = (id: string): Node => ({
  ...node(`${id}x`, 'button'),
  props: { label: `Close ${id}`, opens: id, command: 'close' },
})
/** A dialog, with the button that opens it before it and the one that closes it inside. */
const dialog = (
  id: string,
  base: object,
  props: object = {},
  more: Partial<Node> & { open?: object } = {},
  kids: Node[] = [],
): Node[] => {
  const { open: look, ...rest } = more
  return [
    opener(id),
    {
      ...node(id, 'column', [heading(id), ...kids, closer(id)]),
      props: { layer: 'dialog', ...props },
      style: { base, ...(look ? { open: look } : {}) },
      ...rest,
    },
  ]
}
const DLG = (id: string) => `document.getElementById('w-${id}')`

test('a dialog with maxWidth fillLess 32 is 358 px wide in a 390 px window at any font size, and maxHeight none lifts the browser maximum', async () => {
  const long = (id: string) =>
    Array.from({ length: 80 }, (_, i) =>
      text(`${id}l${i}`, `Line ${i} of a dialog far taller than the window.`),
    )
  const wide = { width: 'fill', bg: '#ffffff' }
  await open(
    [
      ...dialog('f14', { ...wide, maxWidth: { fillLess: 32 }, size: 14 }),
      ...dialog('f20', { ...wide, maxWidth: { fillLess: 32 }, size: 20 }),
      ...dialog('base', wide),
      ...dialog('none', { ...wide, maxHeight: 'none' }, {}, {}, long('none')),
      ...dialog('free', wide, {}, {}, long('free')),
    ],
    async p => {
      await p.setViewport(390, H)
      const read = async (id: string) => {
        await p.evaluate(`${DLG(id)}.showModal()`)
        const r = await p.evaluate<{
          w: number
          h: number
          mw: string
          mh: string
        }>(
          `(() => { const d = ${DLG(id)}, c = getComputedStyle(d), b = d.getBoundingClientRect(); return { w: b.width, h: b.height, mw: c.maxWidth, mh: c.maxHeight } })()`,
        )
        await p.evaluate(`${DLG(id)}.close()`)
        return r
      }
      for (const id of ['f14', 'f20']) {
        const r = await read(id)
        assert.equal(r.w, 358, `${id} ${JSON.stringify(r)}`)
        assert.equal(r.mw, 'calc(100% - 32px)')
      }
      // the control: without the decl the browser's maximum is in em, so it follows the font
      const base = await read('base')
      assert.ok(base.mw.includes('calc') || base.mw.endsWith('px'), base.mw)
      assert.notEqual(base.w, 358)
      const lifted = await read('none')
      assert.equal(lifted.mh, 'none')
      const free = await read('free')
      assert.ok(free.h < H && free.mh !== 'none', JSON.stringify(free))
      assert.ok(lifted.h > H, JSON.stringify(lifted))
    },
  )
})
