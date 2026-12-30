// A header made of buttons looks as it did, says which link is the open page, and can be skipped from the keyboard.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { node, sampleRegistry, siteWith } from '../__tests__/kit.ts'
import { compilePage, type Node } from '../src/index.ts'
import { openBrowser, type Browser } from '../../tools/src/measure/browser.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const url = 'https://site.culm.invalid/'
const link = (id: string, more: object = {}): Node => ({
  ...node(id, 'button'),
  props: { label: id, link: { page: '/' } },
  ...more,
})

test('the open page is said and looks as it did but for its own `current` layer, and the skip link leads past the header', async () => {
  const doc = siteWith([node('body', 'column')])
  doc.header.children = [
    node('bar', 'row', [
      link('logo'),
      link('nav', { style: { base: {}, current: { opacity: 0.5 } } }),
    ]),
  ]
  const r = compilePage(doc, 'home', {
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
    assert.deepEqual(
      await p.evaluate(
        `[...document.querySelectorAll('header a')].map(a => { const c = getComputedStyle(a); return [a.textContent, a.getAttribute('aria-current'), c.textDecorationLine, c.opacity] })`,
      ),
      [
        ['logo', 'page', 'none', '1'],
        ['nav', 'page', 'none', '0.5'],
      ],
    )
    assert.deepEqual(
      await p.evaluate(
        `(() => { const s = document.querySelector('.s-skip'); s.focus(); return [document.activeElement === s, !!document.querySelector(s.getAttribute('href')).closest('main')] })()`,
      ),
      [true, true],
    )
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
})
