// What a disabled button, field, text and block do under the pointer: nothing, but for their tooltip.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import type { Node, Style } from '../src/index.ts'
import { node, text } from '../__tests__/kit.ts'
import { openBrowser, type Browser } from '../../tools/src/measure/browser.ts'
import { box, css, hover, openDoc } from './openDoc.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const style: Style = {
  base: { bg: '#112233', cursor: 'pointer', padding: 8 },
  hover: { bg: '#00ff00', scale: 1.1 },
  darkHover: { bg: '#00aa00' },
  disabled: { opacity: 0.5 },
}
const pressed: Style = { pressed: { bg: '#0000ff', scale: 0.5 } }
const things = (disabled: boolean): Node[] => [
  {
    ...node('b', 'button'),
    props: { label: 'go', disabled, tip: 'why' },
    style: { ...style, ...pressed },
  },
  text('t', 'words', {
    props: { level: 'p', runs: [{ text: 'words' }], disabled },
    style,
  }),
  { ...node('g', 'row', [text('gt', 'in')]), props: { disabled }, style },
  node('fm', 'form', [
    {
      ...node('f', 'field'),
      props: { name: 'name', label: 'f', post: 'f', disabled },
      style,
    },
    {
      ...node('s', 'field'),
      props: {
        name: 'name',
        label: 's',
        post: 's',
        input: 'switch',
        disabled,
      },
      style,
    },
  ]),
]
const ELS = {
  button: `document.querySelector('button')`,
  text: `document.querySelector('main p')`,
  block: `document.querySelectorAll('main p')[1].parentElement`,
  'field label': `document.querySelector('[name=f]').closest('label')`,
  'field control': `document.querySelector('[name=f]')`,
  switch: `document.querySelector('[name=s]')`,
}
const KEYS = ['backgroundColor', 'transform']

for (const scheme of ['light', 'dark'] as const)
  test(`a disabled button, text, block, field and switch look the same under the pointer as at rest, with no hand, in ${scheme}`, async () => {
    await openDoc(browser, things(true), { scheme }, async p => {
      for (const [name, el] of Object.entries(ELS)) {
        await p.pointer(1199, 799)
        const rest = await css(p, el, KEYS)
        await hover(p, el)
        assert.equal(await p.evaluate(`${el}.matches(':hover')`), true, name)
        assert.deepEqual(await css(p, el, KEYS), rest, name)
        assert.notEqual((await css(p, el, ['cursor'])).cursor, 'pointer', name)
      }
      const b = await box(p, ELS.button)
      const rest = await css(p, ELS.button, KEYS)
      await p.pointer(b.x + 5, b.y + 5, true)
      assert.deepEqual(await css(p, ELS.button, KEYS), rest)
      // the tooltip says why it is off, so it still shows
      await hover(p, ELS.button)
      assert.equal(
        (await css(p, ELS.button, ['visibility'], '::after')).visibility,
        'visible',
      )
    })
    // the same blocks enabled answer
    await openDoc(browser, things(false), { scheme }, async p => {
      for (const [name, el] of Object.entries(ELS)) {
        await p.pointer(1199, 799)
        const rest = await css(p, el, KEYS)
        await hover(p, el)
        assert.notDeepEqual(await css(p, el, KEYS), rest, name)
      }
      assert.equal((await css(p, ELS.button, ['cursor'])).cursor, 'pointer')
    })
  })

test('a cursor an author chooses for a disabled button stays, and one beside it that is enabled keeps the hand', async () => {
  const b = (id: string, disabled: boolean, cursor?: 'not-allowed'): Node => ({
    ...node(id, 'button'),
    props: { label: id, disabled },
    ...(cursor ? { style: { base: { cursor } } } : {}),
  })
  const at = (i: number) => `document.querySelectorAll('button')[${i}]`
  await openDoc(
    browser,
    [b('a', true, 'not-allowed'), b('b', true), b('c', false)],
    {},
    async p => {
      const cursor = async (i: number) =>
        (await css(p, at(i), ['cursor'])).cursor
      assert.deepEqual(
        [await cursor(0), await cursor(1), await cursor(2)],
        ['not-allowed', 'default', 'pointer'],
      )
    },
  )
})
