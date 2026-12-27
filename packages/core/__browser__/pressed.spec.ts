// The buttons that are the choices of one state say which is chosen, before and after a press.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { node } from '../__tests__/kit.ts'
import type { Node } from '../src/index.ts'
import { openBrowser, type Browser } from '../../tools/src/measure/browser.ts'
import { openDoc } from './openDoc.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const set = (id: string, state: string, to: string): Node => ({
  ...node(id.toLowerCase(), 'button'),
  props: { label: id },
  on: [{ on: 'click', do: { set: state, to } }],
})
const held = (id: string, values: string[], ...children: Node[]): Node => ({
  ...node(id, 'column', children),
  state: [{ name: id, values, initial: values[0]! }],
})
const read = `Object.fromEntries([...document.querySelectorAll('main button')].map(b => [b.textContent, b.getAttribute('aria-pressed')]))`

test('a segmented switch announces the chosen button; a choice with no start, and the steps of a wizard, say what is true', async () => {
  await openDoc(
    browser,
    [
      held(
        'bill',
        ['monthly', 'yearly'],
        node('seg', 'row', [
          set('Monthly', 'bill', 'monthly'),
          set('Yearly', 'bill', 'yearly'),
        ]),
      ),
      held(
        'tint',
        ['none', 'red', 'blue'],
        node('sw', 'row', [
          set('Red', 'tint', 'red'),
          set('Blue', 'tint', 'blue'),
        ]),
      ),
      held(
        'step',
        ['one', 'two', 'three'],
        set('Next', 'step', 'two'),
        node('mid', 'row', [
          set('Back', 'step', 'one'),
          set('On', 'step', 'three'),
        ]),
      ),
    ],
    {},
    async p => {
      assert.deepEqual(await p.evaluate(read), {
        Monthly: 'true',
        Yearly: 'false',
        Red: 'false',
        Blue: 'false',
        Next: null,
        Back: null,
        On: null,
      })
      await p.evaluate(
        `for (const b of document.querySelectorAll('main button')) if (/Yearly|Blue|Next/.test(b.textContent)) b.click()`,
      )
      assert.deepEqual(await p.evaluate(read), {
        Monthly: 'false',
        Yearly: 'true',
        Red: 'false',
        Blue: 'true',
        Next: null,
        Back: null,
        On: null,
      })
    },
  )
})

test('the names of a state do not matter, and a click that also clears another state leaves the choice said', async () => {
  const two = (id: string, state: string): Node => ({
    ...set(id, state, id.toLowerCase()),
    on: [
      { on: 'click', do: { set: state, to: id.toLowerCase() } },
      { on: 'click', do: { set: 'size', to: 'none' } },
    ],
  })
  await openDoc(
    browser,
    [
      held(
        'filter',
        ['all', 'open'],
        set('All', 'filter', 'all'),
        set('Open', 'filter', 'open'),
      ),
      held(
        'scheme',
        ['warm', 'cold'],
        set('Warm', 'scheme', 'warm'),
        set('Cold', 'scheme', 'cold'),
      ),
      {
        ...held(
          'colour',
          ['rust', 'moss'],
          two('Rust', 'colour'),
          two('Moss', 'colour'),
          set('S', 'size', 's'),
        ),
        state: [
          { name: 'colour', values: ['rust', 'moss'], initial: 'rust' },
          { name: 'size', values: ['none', 's'], initial: 'none' },
        ],
      },
    ],
    {},
    async p => {
      await p.evaluate(
        `for (const w of ['Open', 'Cold', 'Moss', 'S']) [...document.querySelectorAll('main button')].find(b => b.textContent === w).click()`,
      )
      assert.deepEqual(await p.evaluate(read), {
        All: 'false',
        Open: 'true',
        Warm: 'false',
        Cold: 'true',
        Rust: 'false',
        Moss: 'true',
        S: null,
      })
    },
  )
})
