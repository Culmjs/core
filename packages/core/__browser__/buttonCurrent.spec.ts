// A button with `current: true` is aria-current="page" and its `current` layer paints it, in a real browser.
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
const btn = (id: string, props: Record<string, unknown>): Node => ({
  ...node(id, 'button'),
  props: { label: id, ...props },
  style: {
    base: { bg: '#00ff00' },
    current: { bg: '#ff0000' },
  },
})

for (const scheme of ['light', 'dark'] as const)
  test(`a current button, linked or not, is aria-current="page" and takes its current layer; one that is not stays as at rest, in ${scheme}`, async () => {
    const page: Node = node('page', 'row', [
      btn('here', { current: true, link: { url: '/a' } }),
      btn('there', { link: { url: '/b' } }),
      btn('plain', { current: true }),
      btn('off', { current: false }),
    ])
    const r = compilePage(siteWith([page]), 'home', {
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
      await p.setViewport(800, 400)
      await p.setScheme(scheme)
      assert.ok((await p.goto(url, 15000)).ok)
      const read = JSON.parse(
        await p.evaluate<string>(`JSON.stringify(
          [...document.querySelectorAll('main a, main button, main span')]
            .filter(e => ['here', 'there', 'plain', 'off'].includes(e.textContent))
            .map(e => [e.textContent, e.getAttribute('aria-current'), getComputedStyle(e).backgroundColor]))`),
      ) as [string, string | null, string][]
      assert.deepEqual(read, [
        ['here', 'page', 'rgb(255, 0, 0)'],
        ['there', null, 'rgb(0, 255, 0)'],
        ['plain', 'page', 'rgb(255, 0, 0)'],
        ['off', null, 'rgb(0, 255, 0)'],
      ])
      assert.deepEqual(p.errors, [])
    } finally {
      await p.close()
    }
  })
