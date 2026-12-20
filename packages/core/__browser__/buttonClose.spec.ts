// Task 1.32: a button that closes a dialog also follows its link or submits its form, in a real browser; and what a modal dialog does by itself.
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

async function open(
  nodes: Node[],
  run: (p: Page) => Promise<void>,
  o: { w?: number; h?: number; doc?: Partial<SiteDocument> } = {},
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
    await p.setViewport(o.w ?? 800, o.h ?? 700)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

const btn = (id: string, props: Record<string, unknown>): Node => ({
  ...node(id, 'button'),
  props: { label: id, ...props },
})
const heading = text('dh', 'Title', {
  props: { level: 'h2', runs: [{ text: 'Title' }] },
})
const dialogOf = (kids: Node[], base: object = {}): Node => ({
  ...node('dlg', 'column', [heading, ...kids]),
  props: { layer: 'dialog' },
  style: { base },
})
const opener = btn('open', { opens: 'dlg', command: 'show-modal' })
const CLOSE = { opens: 'dlg', command: 'close' }
const DLG = `document.getElementById('w-dlg')`

test('a close button with a link to an anchor closes the dialog and the page moves to the anchor', async () => {
  await open(
    [
      opener,
      dialogOf([btn('go', { ...CLOSE, link: { url: '#end' } })]),
      text('end', 'End'),
    ],
    async p => {
      await p.evaluate(`${DLG}.showModal()`)
      assert.equal(await p.evaluate(`${DLG}.open`), true)
      await p.evaluate(`document.querySelector('a[data-s-on]').click()`)
      assert.equal(await p.evaluate(`${DLG}.open`), false)
      assert.match(await p.evaluate<string>(`location.hash`), /^#w-end$|^#end$/)
    },
  )
})

test('a close button in a form submits it once it is valid and shuts the dialog; an invalid form stays open and sends nothing; a close button with no type only closes', async () => {
  const field: Node = {
    ...node('who', 'field'),
    props: { name: 'name', label: 'Who', required: true },
  }
  const form: Node = node('fm', 'form', [
    field,
    btn('save', { ...CLOSE, type: 'submit' }),
    btn('cancel', CLOSE),
  ])
  await open([opener, dialogOf([form])], async p => {
    // the browser stops a real post: the test counts the submit events and cancels each
    await p.evaluate(
      `window.__sub = 0; document.querySelector('form').addEventListener('submit', e => { e.preventDefault(); window.__sub++ })`,
    )
    const click = (label: string) =>
      p.evaluate(
        `[...document.querySelectorAll('button')].find(b => b.textContent === '${label}').click()`,
      )
    await p.evaluate(`${DLG}.showModal()`)
    await click('save')
    assert.equal(
      await p.evaluate(`${DLG}.open`),
      true,
      'an empty required field keeps the dialog open',
    )
    assert.equal(await p.evaluate(`window.__sub`), 0, 'and sends nothing')
    await p.evaluate(`document.querySelector('input[name=name]').value = 'Ada'`)
    await click('save')
    assert.equal(
      await p.evaluate(`window.__sub`),
      1,
      'a valid form is submitted once',
    )
    assert.equal(
      await p.evaluate(`${DLG}.open`),
      false,
      'and the dialog is shut',
    )
    await p.evaluate(`${DLG}.showModal()`)
    await click('cancel')
    assert.equal(await p.evaluate(`${DLG}.open`), false)
    assert.equal(
      await p.evaluate(`window.__sub`),
      1,
      'a close button with no type closes and submits nothing',
    )
  })
})

/** The dialog's box, and how far the middle of the window is from the middle of it. */
const middle = (p: Page) =>
  p.evaluate<{
    top: number
    left: number
    w: number
    h: number
    off: number
  }>(`(() => {
    const d = ${DLG}, r = d.getBoundingClientRect()
    return { top: r.top, left: r.left, w: r.width, h: r.height,
      off: Math.abs(r.top + r.height / 2 - innerHeight / 2) + Math.abs(r.left + r.width / 2 - innerWidth / 2) }
  })()`)
const px = (n: number, unit: 'px' | '%' = 'px') => ({ n, unit })

test('the browser centres a modal dialog, a tall one too; placing it with inset and move over-constrains a box taller than half the window', async () => {
  const tall = { width: px(300), height: px(480) }
  await open(
    [opener, dialogOf([], tall)],
    async p => {
      await p.evaluate(`${DLG}.showModal()`)
      const m = await middle(p)
      assert.ok(m.off < 0.5, JSON.stringify(m))
    },
    { w: 800, h: 700 },
  )
  await open(
    [
      opener,
      dialogOf([], {
        ...tall,
        inset: { top: px(50, '%') },
        move: { x: px(0), y: px(-50, '%') },
      }),
    ],
    async p => {
      await p.evaluate(`${DLG}.showModal()`)
      const m = await middle(p)
      assert.ok(m.off > 20, `not centred: ${JSON.stringify(m)}`)
    },
    { w: 800, h: 700 },
  )
})

test('the width limit of a modal dialog follows its own font size: 100% less 6px less 2em', async () => {
  for (const size of [16, 20])
    await open(
      [opener, dialogOf([], { width: 'fill', size })],
      async p => {
        await p.evaluate(`${DLG}.showModal()`)
        const m = await middle(p)
        // the window is 400 wide: a `fill` width is held to the limit
        assert.equal(Math.round(m.w), 400 - 6 - 2 * size, JSON.stringify(m))
      },
      { w: 400, h: 600 },
    )
})
