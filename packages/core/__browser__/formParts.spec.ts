// What a form and a state do together in Chrome: words that follow a state, questions that follow an answer, what is said and what is sent.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { node, text } from '../__tests__/kit.ts'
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

const button = (id: string, props: object, more: object = {}): Node =>
  ({ ...node(id, 'button'), props, ...more }) as Node
const set = (state: string, to: string) => ({
  on: [{ on: 'click', do: { set: state, to } }],
})

test('a text and a button change their words with a state', async () => {
  const price = text('price', '£12 a month')
  await openDoc(
    browser,
    [
      {
        ...node('offer', 'column', [
          button(
            'yearly',
            { label: 'Yearly' },
            {
              ...set('bill', 'y'),
              style: {
                when: [
                  {
                    state: 'bill',
                    is: 'y',
                    props: { label: 'Yearly, chosen' },
                  },
                ],
              },
            },
          ),
          {
            ...price,
            style: {
              when: [
                {
                  state: 'bill',
                  is: 'y',
                  props: { runs: [{ text: '£120 a year' }] },
                },
              ],
            },
          },
        ]),
        state: [{ name: 'bill', values: ['m', 'y'], initial: 'm' }],
      },
    ],
    {},
    async p => {
      const read = `[document.querySelector('main button').innerText, document.querySelector('main p').innerText]`
      assert.deepEqual(await p.evaluate(read), ['Yearly', '£12 a month'])
      await p.evaluate(`document.querySelector('main button').click()`)
      assert.deepEqual(await p.evaluate(read), [
        'Yearly, chosen',
        '£120 a year',
      ])
    },
  )
})
