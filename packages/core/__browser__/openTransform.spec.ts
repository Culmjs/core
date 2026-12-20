// A width layer that sets part of a transform keeps the part the `open` layer sets.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import type { Node, Style } from '../src/index.ts'
import { node, text } from '../__tests__/kit.ts'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../tools/src/measure/browser.ts'
import { css, hover, openDoc } from './openDoc.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const px = (n: number) => ({ n, unit: 'px' as const })
const down = (n: number) => ({ x: px(0), y: px(n) })
const page = (style: Style): Node[] => [
  {
    ...node('o', 'button'),
    props: { label: 'open', opens: 'd', command: 'show-modal' },
  },
  {
    ...node('d', 'column', [
      text('t', 'Title'),
      {
        ...node('x', 'button'),
        props: { label: 'shut', opens: 'd', command: 'close' },
      },
    ]),
    props: { layer: 'dialog', labelledBy: 't' },
    style,
  },
]
const DIALOG = `document.querySelector('dialog')`
const transform = async (p: Page) =>
  (await css(p, DIALOG, ['transform'])).transform
const settled = (p: Page) =>
  p.evaluate(
    `new Promise(r => requestAnimationFrame(r)).then(() => Promise.all(document.getAnimations({ subtree: true }).map(a => a.finished)))`,
  )
const opened = async (p: Page) => {
  await p.evaluate(`document.querySelector('button').click()`)
  await settled(p)
}

test('a dialog that opens to scale 1 is at scale 1 on a phone whose layer moves it, and at the base transform of that width while it closes', async () => {
  const style: Style = {
    base: {
      scale: 0.95,
      transition: { what: 'all', ms: 120, ease: 'linear', opening: true },
    },
    open: { scale: 1 },
    sm: { move: down(20) },
    phone: { move: down(40) },
  }
  for (const [width, want, shut] of [
    [1200, 'matrix(1, 0, 0, 1, 0, 0)', 'matrix(0.95, 0, 0, 0.95, 0, 0)'],
    [620, 'matrix(1, 0, 0, 1, 0, 20)', 'matrix(0.95, 0, 0, 0.95, 0, 20)'],
    [390, 'matrix(1, 0, 0, 1, 0, 40)', 'matrix(0.95, 0, 0, 0.95, 0, 40)'],
  ] as const)
    await openDoc(browser, page(style), { width }, async p => {
      // it starts from the closed look of that width
      const first = await p.evaluate<string>(
        `(() => { document.querySelector('button').click(); return getComputedStyle(${DIALOG}).transform })()`,
      )
      assert.equal(first, shut, `${width} start`)
      await settled(p)
      assert.equal(await transform(p), want, `${width}`)
    })
})

test('a part the phone layer sets itself still wins over the open one, as the write order says, and a page with no open transform is left alone', async () => {
  for (const [style, want] of [
    [
      { base: { scale: 0.95 }, open: { scale: 1 }, phone: { scale: 0.5 } },
      'matrix(0.5, 0, 0, 0.5, 0, 0)',
    ],
    [
      { base: { scale: 0.95 }, open: { bg: 'bg' }, phone: { move: down(40) } },
      'matrix(0.95, 0, 0, 0.95, 0, 40)',
    ],
  ] as [Style, string][])
    await openDoc(browser, page(style), { width: 390 }, async p => {
      await opened(p)
      await hover(p, DIALOG)
      assert.equal(await transform(p), want)
    })
})
