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
