// The `expanded` layer of a button: it holds while the popover or dialog the button opens is open, with no script.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import type { Node, Style } from '../src/index.ts'
import { node, text } from '../__tests__/kit.ts'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../tools/src/measure/browser.ts'
import { box, css, hover, openDoc } from './openDoc.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const style: Style = {
  base: { bg: '#010101', color: '#ffffff', padding: 8 },
  hover: { bg: '#020202' },
  expanded: { bg: '#050505' },
}
const opener = (
  id: string,
  opens: string,
  command: string,
  s = style,
): Node => ({
  ...node(id, 'button'),
  props: { label: id, opens, command },
  style: s,
})
const layer = (id: string, kind: string, more: Node[] = []): Node => ({
  ...node(id, 'column', [text(`${id}t`, `in ${id}`), ...more]),
  props: { layer: kind, labelledBy: `${id}t` },
})
const nodes = (s = style): Node[] => [
  opener('one', 'pop', 'toggle-popover', s),
  opener('two', 'pop', 'toggle-popover', s),
  opener('other', 'side', 'show-popover', s),
  opener('modal', 'dlg', 'show-modal', s),
  layer('pop', 'popover-auto'),
  layer('side', 'popover-auto'),
  layer('dlg', 'dialog', [
    {
      ...node('shut', 'button'),
      props: { label: 'shut', opens: 'dlg', command: 'close' },
    },
  ]),
]
const B = (label: string) =>
  `[...document.querySelectorAll('button')].find(b => b.textContent === '${label}')`
const fills = (p: Page) =>
  Promise.all(
    ['one', 'two', 'other', 'modal'].map(async x =>
      (await css(p, B(x), ['backgroundColor'])).backgroundColor!.replace(
        /\D+(\d+).*/,
        '$1',
      ),
    ),
  ).then(x => x.join(' '))
const click = async (p: Page, label: string) => {
  const b = await box(p, B(label))
  await p.pointer(b.x + b.width / 2, b.y + b.height / 2, true)
  await p.pointer(1199, 799)
}
const escape = async (p: Page) => {
  await p.key('Escape', true)
  await p.key('Escape', false)
}

test('each button that opens a layer is lit while it is open, by a click, Escape, a click outside, another popover and a dialog', async () => {
  await openDoc(browser, nodes(), {}, async p => {
    assert.equal(await fills(p), '1 1 1 1')
    await click(p, 'one')
    assert.equal(await fills(p), '5 5 1 1')
    await escape(p)
    assert.equal(await fills(p), '1 1 1 1')
    await click(p, 'two')
    assert.equal(await fills(p), '5 5 1 1')
    // an auto popover closes the other one
    await click(p, 'other')
    assert.equal(await fills(p), '1 1 5 1')
    await p.pointer(1100, 700, true)
    assert.equal(await fills(p), '1 1 1 1')
    await click(p, 'modal')
    assert.equal(await fills(p), '1 1 1 5')
    await click(p, 'shut')
    assert.equal(await fills(p), '1 1 1 1')
  })
})

test('it follows hover and comes before dark, darkHover and the width layers', async () => {
  const full: Style = {
    ...style,
    dark: { bg: '#030303' },
    darkHover: { bg: '#040404' },
  }
  const at = async (p: Page) =>
    (await css(p, B('one'), ['backgroundColor', 'color'])).backgroundColor
  await openDoc(browser, nodes(full), {}, async p => {
    await click(p, 'one')
    await hover(p, B('one'))
    assert.equal(await at(p), 'rgb(5, 5, 5)')
  })
  await openDoc(browser, nodes(full), { scheme: 'dark' }, async p => {
    await click(p, 'one')
    assert.equal(await at(p), 'rgb(3, 3, 3)')
    await hover(p, B('one'))
    assert.equal(await at(p), 'rgb(4, 4, 4)')
  })
  // what dark leaves alone holds in dark
  await openDoc(browser, nodes(), { scheme: 'dark' }, async p => {
    await click(p, 'one')
    assert.equal(await at(p), 'rgb(5, 5, 5)')
  })
  await openDoc(
    browser,
    nodes({ ...style, phone: { bg: '#060606' } }),
    { width: 390 },
    async p => {
      await p.evaluate(`${B('one')}.click()`)
      assert.equal(await at(p), 'rgb(6, 6, 6)')
    },
  )
})

test('a button that opens a popover or a dialog by a click trigger is lit while it is open', async () => {
  const by = (id: string, open: string): Node => ({
    ...node(id, 'button'),
    props: { label: id },
    on: [{ on: 'click', do: { open } }],
    style,
  })
  const at = async (p: Page, id: string) =>
    (await css(p, B(id), ['backgroundColor'])).backgroundColor
  await openDoc(
    browser,
    [
      by('one', 'pop'),
      by('two', 'dlg'),
      layer('pop', 'popover-auto'),
      layer('dlg', 'dialog'),
    ],
    {},
    async p => {
      for (const id of ['one', 'two']) {
        assert.equal(await at(p, id), 'rgb(1, 1, 1)')
        await click(p, id)
        assert.equal(await at(p, id), 'rgb(5, 5, 5)', id)
        await escape(p)
        assert.equal(await at(p, id), 'rgb(1, 1, 1)')
      }
    },
  )
})

test('in rows with one look each button is lit by its own menu alone, which opens under it and not under another', async () => {
  const rows = Array.from({ length: 10 }, (_, i) => [
    opener(`b${i}`, `m${i}`, 'toggle-popover'),
    {
      ...layer(`m${i}`, 'popover-auto'),
      style: { base: { anchor: { side: 'bottom', align: 'start', gap: 4 } } },
    } as Node,
  ]).flat()
  await openDoc(browser, rows, {}, async p => {
    const lit = () =>
      p.evaluate(
        `[...document.querySelectorAll('button')].filter(b => getComputedStyle(b).backgroundColor === 'rgb(5, 5, 5)').map(b => b.textContent).join(' ')`,
      )
    // one class for the buttons and one for the menus
    assert.equal(
      await p.evaluate(
        `new Set([...document.querySelectorAll('button,[popover]')].map(b => b.className)).size`,
      ),
      2,
    )
    for (const i of [0, 4, 9]) {
      await click(p, `b${i}`)
      assert.equal(await lit(), `b${i}`)
      const b = await box(p, B(`b${i}`))
      const m = await box(p, `document.getElementById('w-m${i}')`)
      assert.deepEqual(
        [Math.round(m.x - b.x), Math.round(m.y - b.y - b.height)],
        [0, 4],
        `m${i}`,
      )
      await escape(p)
      assert.equal(await lit(), '')
    }
  })
})
