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

test('a pressed toggle turns on and off, and Escape does not undo it', async () => {
  await openDoc(
    browser,
    [
      {
        ...node('row', 'row', [
          {
            ...node('ack', 'button'),
            props: { label: 'Acknowledge', pressed: false },
            style: { base: {}, current: { bg: '#112233' } },
            on: [{ on: 'click', do: { toggle: 'ack' } }],
          },
        ]),
        state: [{ name: 'ack', values: 'on-off', initial: 'off' }],
      },
    ],
    {},
    async p => {
      const now = () =>
        p.evaluate(
          `(b => [b.getAttribute('aria-pressed'), b.getAttribute('aria-expanded'), getComputedStyle(b).backgroundColor === 'rgb(17, 34, 51)'])(document.querySelector('main button'))`,
        )
      const key = async (k: 'Enter' | 'Escape') => {
        await p.key(k, true)
        await p.key(k, false)
      }
      assert.deepEqual(await now(), ['false', null, false])
      await p.evaluate(`document.querySelector('main button').focus()`)
      await key('Enter')
      assert.deepEqual(await now(), ['true', null, true])
      await key('Escape')
      assert.deepEqual(await now(), ['true', null, true])
      await key('Enter')
      assert.deepEqual(await now(), ['false', null, false])
    },
  )
})

test('pressed buttons that set a site value follow it: a click, a clear, and a value kept from the last visit', async () => {
  const to = (id: string, v: string): Node => ({
    ...node(id.toLowerCase(), 'button'),
    props: { label: id, pressed: false },
    on: [{ on: 'click', do: { value: 'status', to: v } }],
  })
  await openDoc(
    browser,
    [
      to('All', 'all'),
      to('Late', 'late: 1'),
      {
        ...node('reset', 'button'),
        props: { label: 'Reset' },
        on: [{ on: 'click', do: { clear: 'status' } }],
      },
    ],
    {
      site: {
        values: [{ name: 'status', type: 'text', initial: 'all', keep: 'tab' }],
      },
    },
    async p => {
      const click = (w: string) =>
        p.evaluate(
          `[...document.querySelectorAll('main button')].find(b => b.textContent === '${w}').click()`,
        )
      const start = { All: 'true', Late: 'false', Reset: null }
      const late = { All: 'false', Late: 'true', Reset: null }
      assert.deepEqual(await p.evaluate(read), start)
      await click('Late')
      assert.deepEqual(await p.evaluate(read), late)
      assert.ok((await p.goto('https://site.culm.invalid/', 15000)).ok)
      assert.deepEqual(await p.evaluate(read), late)
      await click('Reset')
      assert.deepEqual(await p.evaluate(read), start)
    },
  )
})

test('buttons side by side that set a site value say which is chosen with nothing written, and follow it', async () => {
  const to = (id: string, word: string): Node => ({
    ...node(id, 'button'),
    props: { label: id },
    on: [{ on: 'click', do: { value: 'show', to: word } }],
  })
  await openDoc(
    browser,
    [node('r', 'row', [to('all', ''), to('late', 'late')])],
    {
      site: {
        values: [{ name: 'show', type: 'text', initial: '', keep: 'view' }],
      },
    },
    async p => {
      assert.deepEqual(await p.evaluate(read), { all: 'true', late: 'false' })
      await p.evaluate(`document.querySelectorAll('main button')[1].click()`)
      await p.evaluate(`new Promise(ok => setTimeout(ok, 50))`)
      assert.deepEqual(await p.evaluate(read), { all: 'false', late: 'true' })
    },
  )
})
