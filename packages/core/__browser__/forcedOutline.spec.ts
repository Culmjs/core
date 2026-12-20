// `outline: "none"` in forced colours, where a ring drawn as a shadow is gone: the browser's own outline has to mark focus.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import type { Node, Style } from '../src/index.ts'
import { node, text } from '../__tests__/kit.ts'
import { openBrowser, type Browser } from '../../tools/src/measure/browser.ts'
import { box, css, openDoc } from './openDoc.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const shadow = [{ x: 0, y: 0, blur: 0, spread: 3, color: '#3b82f6' as const }]
const focus: Style = { focus: { outline: 'none', shadow } }
const field = (id: string, input: string, style: Style): Node => ({
  ...node(id, 'field'),
  props: { name: 'name', label: id, post: id, input },
  style,
})
// in the order Tab reaches them
const nodes: Node[] = [
  {
    ...node('b', 'button'),
    props: { label: 'go', link: { url: 'https://a.example/' } },
    style: {
      base: {
        padding: 10,
        transition: { what: 'all', ms: 1000, ease: 'linear' },
      },
      ...focus,
    },
  },
  node('fm', 'form', [
    field('tx', 'text', focus),
    field('ck', 'checkbox', { base: { appearance: 'none' }, ...focus }),
  ]),
  {
    ...node('d', 'details', [text('dt', 'inside')]),
    props: { summary: 'more' },
    style: { focus: { outline: 'none', summary: { shadow } } },
  },
  {
    ...node('l', 'box', [text('lt', 'card')]),
    props: { link: { url: 'https://b.example/' } },
    style: focus,
  },
  // the dark focus layer alone removes it
  {
    ...node('k', 'button'),
    props: { label: 'dark', link: { url: 'https://c.example/' } },
    style: { darkFocus: { outline: 'none', shadow } },
  },
]
const AT = ['A', 'INPUT', 'INPUT', 'SUMMARY', 'A', 'A']
const ACTIVE = 'document.activeElement'

test('in forced colours a button, a field, a drawn checkbox, a summary and a linked block with outline none show a solid 2 px outline on focus', async () => {
  for (const scheme of ['light', 'dark'] as const)
    await openDoc(browser, nodes, { forced: true, scheme }, async p => {
      assert.equal(
        await p.evaluate(`matchMedia('(forced-colors: active)').matches`),
        true,
      )
      for (const [i, tag] of AT.entries()) {
        await p.tab()
        assert.equal(await p.evaluate(`${ACTIVE}.tagName`), tag)
        const c = await css(p, ACTIVE, [
          'outlineStyle',
          'outlineWidth',
          'outlineColor',
          'boxShadow',
        ])
        assert.equal(c.boxShadow, 'none', 'the ring is gone')
        assert.equal(c.outlineStyle, 'solid', `${tag} ${i} ${scheme}`)
        // the first button's transition is still on its way from the browser's 3 px
        assert.ok(parseFloat(c.outlineWidth!) >= 2, c.outlineWidth)
        assert.doesNotMatch(c.outlineColor!, /, 0\)$/)
      }
    })
})

test('without forced colours none stays none, also while a transition of everything runs, and focus moves no box', async () => {
  await openDoc(browser, nodes, {}, async p => {
    const all = `[...document.querySelectorAll('a,input,summary')]`
    const boxes = () =>
      p.evaluate<string>(
        `JSON.stringify(${all}.map(e => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height] }))`,
      )
    const rest = await boxes()
    for (const tag of AT.slice(0, 5)) {
      await p.tab()
      assert.equal(await p.evaluate(`${ACTIVE}.tagName`), tag)
      assert.equal(
        (await css(p, ACTIVE, ['outlineStyle'])).outlineStyle,
        'none',
      )
      assert.equal(await boxes(), rest)
    }
    assert.ok((await box(p, ACTIVE)).width > 0)
  })
})
