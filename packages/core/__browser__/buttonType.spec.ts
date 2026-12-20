// A button with `type: "button"` in a form does not submit it when clicked; its plain sibling does, in a real browser.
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
})

test('clicking a type: "button" button in a form sends no submit event, and clicking its plain sibling sends one', async () => {
  const page: Node = node('page', 'form', [
    btn('clear', { type: 'button' }),
    btn('send', {}),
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
    assert.ok((await p.goto(url, 15000)).ok)
    const read = JSON.parse(
      await p.evaluate<string>(`(() => {
        const f = document.querySelector('main form')
        let n = 0
        f.addEventListener('submit', e => { e.preventDefault(); n++ })
        const by = t => [...f.querySelectorAll('button')].find(b => b.textContent == t)
        by('clear').click()
        const afterClear = n
        by('send').click()
        return JSON.stringify([by('clear').type, by('send').type, afterClear, n])
      })()`),
    )
    assert.deepEqual(read, ['button', 'submit', 0, 1])
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
})
