// Native time form fields in Chrome: labelling, values, invalid 24:00 handling, optional/required submit payload, constraints, server validation, and no calendar script.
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

const field = (id: string, props: object, style?: object): Node =>
  ({
    ...node(id, 'field'),
    props: { label: id, post: id, ...props },
    ...(style && { style }),
  }) as Node
const button = (id: string, props: object): Node =>
  ({ ...node(id, 'button'), props }) as Node
const form = (children: Node[], more: object = {}): Node =>
  ({
    ...node('fm', 'form', [
      ...children,
      button('go', { label: 'Send', type: 'submit' }),
    ]),
    props: { formId: 'F' },
    ...more,
  }) as Node
const q = (name: string) => `document.querySelector('[name=${name}]')`
const watch = `addEventListener('submit', e => { e.preventDefault(); window.sent = Object.fromEntries(new FormData(e.target)) })`
const send = `(window.sent = undefined, document.querySelector('[type=submit]').click(), window.sent)`

test('a labelled time field accepts 09:05 and 23:59, empties invalid 24:00, allows empty optional submit, and loads no calendar script', async () => {
  await openDoc(
    browser,
    [
      form([
        field('start', { input: 'time', label: 'Start time', value: '09:05' }),
        field('end', { input: 'time', label: 'End time' }),
        field('count', { input: 'number', label: 'Count', value: '2' }),
        field('day', { input: 'date', label: 'Day', value: '2026-12-17' }),
      ]),
    ],
    {},
    async p => {
      await p.evaluate(watch)
      // native label association and attributes, with no date calendar markup or scripts
      assert.deepEqual(
        await p.evaluate(`(() => {
          const i = ${q('start')};
          const l = i.closest('label');
          return {
            type: i.type,
            name: i.name,
            value: i.value,
            labelled: l !== null && l.control === i && i.labels[0] === l,
            labelText: l.textContent.trim(),
            hasCalAttr: i.hasAttribute('data-cal') || i.hasAttribute('data-day'),
            calNodes: document.querySelectorAll('.s-cal').length,
            hasCalScript: !!document._Z,
            hasDayScript: !!document._K,
          }
        })()`),
        {
          type: 'time',
          name: 'start',
          value: '09:05',
          labelled: true,
          labelText: 'Start time',
          hasCalAttr: false,
          calNodes: 0,
          hasCalScript: false,
          hasDayScript: false,
        },
      )

      // initial submit: start=09:05, optional end='', number and date unchanged
      assert.deepEqual(await p.evaluate(send), {
        form: 'F',
        website: '',
        start: '09:05',
        end: '',
        count: '2',
        day: '2026-12-17',
      })

      // 23:59 is accepted and sent in the native payload
      await p.evaluate(`${q('end')}.value = '23:59'`)
      assert.equal(await p.evaluate(`${q('end')}.checkValidity()`), true)
      assert.deepEqual(await p.evaluate(send), {
        form: 'F',
        website: '',
        start: '09:05',
        end: '23:59',
        count: '2',
        day: '2026-12-17',
      })

      // invalid 24:00 is emptied by the browser, and optional field stays valid with empty payload
      await p.evaluate(`${q('end')}.value = '24:00'`)
      assert.deepEqual(
        await p.evaluate(`[${q('end')}.value, ${q('end')}.checkValidity()]`),
        ['', true],
      )
      assert.deepEqual(await p.evaluate(send), {
        form: 'F',
        website: '',
        start: '09:05',
        end: '',
        count: '2',
        day: '2026-12-17',
      })

      // form reset returns start to 09:05 and end to empty
      await p.evaluate(`${q('start')}.value = '14:30'`)
      assert.equal(await p.evaluate(`${q('start')}.value`), '14:30')
      await p.evaluate(`document.querySelector('form').reset()`)
      assert.deepEqual(
        await p.evaluate(`[${q('start')}.value, ${q('end')}.value]`),
        ['09:05', ''],
      )
    },
  )
})

test('a time input in Chromium keeps the valid values Culm accepts and empties the invalid values Culm refuses', async () => {
  await openDoc(
    browser,
    [form([field('at', { input: 'time', label: 'Time' })])],
    {},
    async p => {
      const kept = (v: string) =>
        p.evaluate<string>(
          `(() => { const i = document.createElement('input'); i.type = 'time'; i.setAttribute('value', ${JSON.stringify(v)}); return i.value })()`,
        )
      for (const v of ['00:00', '09:05', '23:59', '09:05:30', '09:05:30.250'])
        assert.equal(await kept(v), v, JSON.stringify(v))
      for (const v of [
        '24:00',
        '25:00',
        '09:60',
        '9:05',
        '09:5',
        '09:05:60',
        '09:05Z',
        '09:05.5',
        ' 09:05',
        'today',
        '2026-12-17',
        'abc',
        '',
      ])
        assert.equal(await kept(v), '', JSON.stringify(v))
    },
  )
})

test('required, min, max and step constraints hold on browser validation and defer under validate: server', async () => {
  await openDoc(
    browser,
    [
      form([
        field('at', {
          input: 'time',
          label: 'Meeting time',
          required: true,
          min: '09:05',
          max: '23:59',
          step: 900,
        }),
      ]),
    ],
    {},
    async p => {
      await p.evaluate(watch)
      // empty required field blocks native submit
      assert.equal(await p.evaluate(`${q('at')}.validity.valueMissing`), true)
      assert.equal(await p.evaluate(send), undefined)

      // invalid 24:00 empties the required field and still blocks submit
      await p.evaluate(`${q('at')}.value = '24:00'`)
      assert.equal(await p.evaluate(`${q('at')}.validity.valueMissing`), true)
      assert.equal(await p.evaluate(send), undefined)

      // below min blocks submit
      await p.evaluate(`${q('at')}.value = '09:00'`)
      assert.equal(await p.evaluate(`${q('at')}.validity.rangeUnderflow`), true)
      assert.equal(await p.evaluate(send), undefined)

      // off 15-minute step (900s from 09:05) blocks submit
      await p.evaluate(`${q('at')}.value = '09:10'`)
      assert.equal(await p.evaluate(`${q('at')}.validity.stepMismatch`), true)
      assert.equal(await p.evaluate(send), undefined)

      // on step within range submits natively
      await p.evaluate(`${q('at')}.value = '09:20'`)
      assert.equal(await p.evaluate(`${q('at')}.checkValidity()`), true)
      assert.deepEqual(await p.evaluate(send), {
        form: 'F',
        website: '',
        at: '09:20',
      })
    },
  )

  // validate: server writes novalidate so the form submits to the server even while empty
  await openDoc(
    browser,
    [
      form(
        [
          field('at', {
            input: 'time',
            label: 'Server-checked time',
            required: true,
            min: '09:05',
            max: '23:59',
          }),
        ],
        { props: { formId: 'F', validate: 'server' } },
      ),
    ],
    {},
    async p => {
      await p.evaluate(watch)
      assert.equal(
        await p.evaluate(`document.querySelector('form').noValidate`),
        true,
      )
      assert.deepEqual(await p.evaluate(send), {
        form: 'F',
        website: '',
        at: '',
      })
    },
  )
})

test('a date field with a Persian calendar beside a time field leaves the time input native', async () => {
  await openDoc(
    browser,
    [
      form([
        field('day', {
          input: 'date',
          label: 'Day',
          calendar: 'persian',
          value: '2026-03-21',
        }),
        field('at', { input: 'time', label: 'Time', value: '09:05' }),
      ]),
    ],
    { site: { languages: [{ code: 'fa', dir: 'rtl' }] } },
    async p => {
      await p.evaluate(watch)
      assert.deepEqual(
        await p.evaluate(`(() => {
          const day = ${q('day')};
          const at = ${q('at')};
          return {
            calGroups: document.querySelectorAll('.s-cal').length,
            dayHidden: day.style.display === 'none',
            timeType: at.type,
            timeVisible: at.checkVisibility(),
            timeValue: at.value,
          }
        })()`),
        {
          calGroups: 1,
          dayHidden: true,
          timeType: 'time',
          timeVisible: true,
          timeValue: '09:05',
        },
      )
      assert.deepEqual(await p.evaluate(send), {
        form: 'F',
        website: '',
        day: '2026-03-21',
        at: '09:05',
      })
    },
  )
})
