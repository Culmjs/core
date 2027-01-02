// A file field in a real browser: how the two ways it is drawn look, and that a chosen file is what its form would send.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import type { Node } from '../src/index.ts'
import { node } from '../__tests__/kit.ts'
import { openBrowser, type Browser } from '../../tools/src/measure/browser.ts'
import { openDoc } from './openDoc.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const form = {
  ...node('fm', 'form', [
    {
      ...node('cv', 'field'),
      props: {
        name: 'name',
        label: 'CV',
        input: 'file',
        post: 'cv',
        required: true,
      },
    } as Node,
    {
      ...node('at', 'field'),
      props: {
        name: 'name',
        placeholder: 'Attach a file',
        input: 'file',
        post: 'at',
        multiple: true,
        icon: 'plus',
      },
      style: {
        base: {
          appearance: 'none',
          maxWidth: { n: 36, unit: 'px' },
          height: { n: 36, unit: 'px' },
          radius: 999,
          bg: '#00ff00',
        },
        hover: { bg: '#ff0000' },
      },
    } as Node,
  ]),
} as Node

test('a file field takes files and its form holds them; drawn as an icon it is one button as large as it looks', async () => {
  await openDoc(browser, [form], {}, async p => {
    const got = JSON.parse(
      await p.evaluate<string>(`(() => {
        const at = document.querySelector('[name=at]'), cv = document.querySelector('[name=cv]')
        const r = at.getBoundingClientRect(), g = at.nextElementSibling.getBoundingClientRect()
        const valid = cv.form.checkValidity()
        const files = (...names) => {
          const t = new DataTransfer()
          for (const n of names) t.items.add(new File(['x'], n))
          return t.files
        }
        cv.files = files('a.txt')
        at.files = files('a.txt', 'b.txt')
        return JSON.stringify({
          size: [r.width, r.height],
          middle: [g.x + g.width / 2 - r.x, g.y + g.height / 2 - r.y],
          hit: [[2, 18], [18, 18], [34, 18]].map(([x, y]) => document.elementFromPoint(r.x + x, r.y + y) === at),
          text: getComputedStyle(at).color,
          valid, then: cv.form.checkValidity(),
          enctype: cv.form.enctype,
          sent: [...new FormData(cv.form)].filter(x => x[1].name).map(x => [x[0], x[1].name]),
        })
      })()`),
    )
    assert.deepEqual(got, {
      size: [36, 36],
      middle: [18, 18],
      hit: [true, true, true],
      text: 'rgba(0, 0, 0, 0)',
      valid: false,
      then: true,
      enctype: 'multipart/form-data',
      sent: [
        ['cv', 'a.txt'],
        ['at', 'a.txt'],
        ['at', 'b.txt'],
      ],
    })
  })
})

test('the icon button keeps its size beside and below its words, and shows none of the words of the browser', async () => {
  const at = (id: string, style: object, more: object = {}) =>
    ({
      ...node(id, 'field'),
      props: {
        name: 'name',
        label: 'Attach a long label here',
        input: 'file',
        post: id,
        icon: 'plus',
        ...more,
      },
      style: { base: { appearance: 'none', ...style } },
    }) as Node
  const sized = { input: { width: 36, height: 36 } }
  await openDoc(
    browser,
    [
      {
        ...node('fm', 'form', [
          at('below', sized),
          at('beside', { ...sized, direction: 'row' }),
          at('off', sized, { disabled: true }),
          at('wide', { maxWidth: { n: 220, unit: 'px' } }),
        ]),
      } as Node,
    ],
    {},
    async p => {
      const got = JSON.parse(
        await p.evaluate<string>(`(() => JSON.stringify(['below','beside','off','wide'].map(k => {
          const i = document.querySelector('[name=' + k + ']'), r = i.getBoundingClientRect(), g = i.nextElementSibling.getBoundingClientRect()
          return [r.width, r.height, g.x + g.width / 2 - r.x, getComputedStyle(i).cursor, getComputedStyle(i, '::file-selector-button').width === getComputedStyle(i).width || i.clientWidth - parseFloat(getComputedStyle(i, '::file-selector-button').width) < 1, i.closest('label').getBoundingClientRect().height < 90]
        })))()`),
      )
      assert.deepEqual(got, [
        [36, 36, 18, 'pointer', true, true],
        [36, 36, 18, 'pointer', true, true],
        [36, 36, 18, 'default', true, true],
        [220, 44, 110, 'pointer', true, true],
      ])
    },
  )
})
