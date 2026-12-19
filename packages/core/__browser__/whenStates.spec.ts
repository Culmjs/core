// A `when` entry's own hover, dark and darkHover: they hold while the entry holds, over the block's own layers.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import type { Node, Style } from '../src/index.ts'
import { node, text } from '../__tests__/kit.ts'
import { openBrowser, type Browser } from '../../tools/src/measure/browser.ts'
import { css, hover, openDoc } from './openDoc.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

// each fill its own colour, so the layer that wins can be read
const style: Style = {
  base: { bg: '#010101', padding: 8 },
  hover: { bg: '#020202' },
  dark: { bg: '#030303' },
  darkHover: { bg: '#040404' },
  when: [
    {
      state: 's',
      is: 'on',
      decl: { bg: '#050505' },
      hover: { bg: '#060606', scale: 1.5 },
      dark: { bg: '#070707' },
      darkHover: { bg: '#080808' },
    },
  ],
}
const page = (on: boolean, more: Node[] = []): Node[] => [
  {
    ...node('h', 'column', [
      { ...node('b', 'button'), props: { label: 'go' }, style },
      node('fm', 'form', [
        {
          ...node('f', 'field'),
          props: { name: 'name', label: 'f', post: 'f' },
          style,
        },
        {
          ...node('off', 'field'),
          props: { name: 'name', label: 'off', post: 'off', disabled: true },
          style,
        },
      ]),
      ...more,
    ]),
    state: [{ name: 's', values: 'on-off', initial: on ? 'on' : 'off' }],
  },
]
const rgb = (n: number) => `rgb(${n}, ${n}, ${n})`
const ELS = {
  button: `document.querySelector('button')`,
  field: `document.querySelector('[name=f]')`,
}

for (const [scheme, on, rest, over] of [
  ['light', true, 5, 6],
  ['dark', true, 7, 8],
  ['light', false, 1, 2],
  ['dark', false, 3, 4],
] as const)
  test(`with the state ${on ? 'on' : 'off'} in ${scheme}, a button and a field's control show ${rest} at rest and ${over} under the pointer`, async () => {
    await openDoc(browser, page(on), { scheme }, async p => {
      for (const [name, el] of Object.entries(ELS)) {
        await p.pointer(1199, 799)
        const at = async () =>
          (await css(p, el, ['backgroundColor'])).backgroundColor
        assert.equal(await at(), rgb(rest), `${name} at rest`)
        await hover(p, el)
        assert.equal(await at(), rgb(over), `${name} hovered`)
      }
      // what the entry's hover sets beside paint holds in dark too
      await hover(p, ELS.button)
      assert.equal(
        (await css(p, ELS.button, ['transform'])).transform,
        on ? 'matrix(1.5, 0, 0, 1.5, 0, 0)' : 'none',
      )
      const off = `document.querySelector('[name=off]')`
      await hover(p, off)
      assert.equal(
        (await css(p, off, ['backgroundColor'])).backgroundColor,
        rgb(rest),
        'a disabled field does not answer the pointer',
      )
    })
  })

test('a later entry wins over the states of an earlier one, and a state on the block itself or on the page root reaches them', async () => {
  const box = (id: string, s: Style, more: Partial<Node> = {}): Node => ({
    ...node(id, 'box', [text(`${id}t`, id)]),
    style: { base: { padding: 8 }, ...s },
    ...more,
  })
  const own: Node = box(
    'own',
    { when: [{ state: 'o', is: 'on', decl: {}, dark: { bg: '#070707' } }] },
    { state: [{ name: 'o', values: 'on-off', initial: 'on' }] },
  )
  const twice: Node = box('twice', {
    when: [
      {
        state: 's',
        is: 'on',
        decl: {},
        hover: { bg: '#060606' },
        dark: { bg: '#070707' },
      },
      { state: 's', is: 'on', decl: { bg: '#090909' } },
    ],
  })
  const at = (id: string) =>
    `[...document.querySelectorAll('p')].find(p => p.textContent === '${id}').parentElement`
  await openDoc(
    browser,
    page(true, [own, twice]),
    { scheme: 'dark' },
    async p => {
      const bg = async (id: string) =>
        (await css(p, at(id), ['backgroundColor'])).backgroundColor
      assert.equal(await bg('own'), rgb(7))
      await hover(p, at('twice'))
      assert.equal(await bg('twice'), rgb(9))
    },
  )
})

test('hidden and a drawn mark in the states of an entry', async () => {
  const shown: Node = {
    ...node('sh', 'box', [text('sht', 'shown in dark')]),
    style: {
      base: { hidden: true },
      when: [{ state: 's', is: 'on', decl: {}, dark: { hidden: false } }],
    },
  }
  const tick: Node = {
    ...node('tk', 'field'),
    props: {
      name: 'name',
      label: 'tk',
      post: 'tk',
      input: 'checkbox',
      checked: true,
    },
    style: {
      base: { appearance: 'none' },
      when: [
        {
          state: 's',
          is: 'on',
          decl: {},
          hover: { mark: { color: '#060606' } },
          darkHover: { mark: { color: '#080808' } },
        },
      ],
    },
  }
  const BOX = `[...document.querySelectorAll('p')].find(p => p.textContent === 'shown in dark').parentElement`
  const T = `document.querySelector('[name=tk]')`
  for (const [scheme, display, mark] of [
    ['light', 'none', 6],
    ['dark', 'block', 8],
  ] as const)
    await openDoc(
      browser,
      page(true, [shown, node('fm2', 'form', [tick])]),
      { scheme },
      async p => {
        assert.equal((await css(p, BOX, ['display'])).display, display)
        await hover(p, T)
        assert.equal(
          (await css(p, T, ['backgroundColor'], '::before')).backgroundColor,
          rgb(mark),
        )
      },
    )
})
