// A select whose options take a group: the browser reads each run as one optgroup, in a real page.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Node } from '../src/index.ts'
import { node, sampleRegistry, siteWith } from '../__tests__/kit.ts'
import { openBrowser, type Browser } from '../../tools/src/measure/browser.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const url = 'https://site.culm.invalid/'
const field = {
  ...node('f', 'field'),
  props: {
    name: 'name',
    label: 'Food',
    post: 'food',
    input: 'select',
    value: 'c',
    options: [
      { value: 'a', label: 'Apple', group: 'Fruit' },
      { value: 'b', label: 'Banana', group: 'Fruit' },
      { value: 'c', label: 'Carrot', group: 'Veg & roots' },
      { value: 'd', label: 'Water' },
    ],
  },
} as Node

test('a grouped select has one optgroup for each group, its options inside, and an ungrouped option outside', async () => {
  const r = compilePage(siteWith([node('fm', 'form', [field])]), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const p = await browser.newPage()
  try {
    await p.answer(async u =>
      u === url
        ? { type: 'text/html', body: r.html }
        : u === url + 'favicon.ico'
          ? { type: 'image/x-icon', body: '' }
          : undefined,
    )
    assert.ok((await p.goto(url, 15000)).ok)
    const seen = await p.evaluate<unknown>(`(() => {
      const s = document.querySelector('select')
      return {
        groups: [...s.querySelectorAll('optgroup')].map(g => [g.label, [...g.children].map(o => o.value)]),
        outside: [...s.children].filter(c => c.tagName === 'OPTION').map(o => o.value),
        values: [...s.options].map(o => o.value),
        value: s.value,
        pickedGroup: s.selectedOptions[0].parentElement.label,
      }
    })()`)
    assert.deepEqual(seen, {
      groups: [
        ['Fruit', ['a', 'b']],
        ['Veg & roots', ['c']],
      ],
      outside: ['', 'd'],
      values: ['', 'a', 'b', 'c', 'd'],
      value: 'c',
      pickedGroup: 'Veg & roots',
    })
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
})
