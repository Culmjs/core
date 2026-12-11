import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import {
  beta3,
  BETA5,
  PAGES,
  pageOf,
} from '../__tests__/compile/cssSize.fixtures.ts'
import { openBrowser, type Browser } from '../../tools/src/measure/browser.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const url = 'https://site.culm.invalid/'

/** Every computed property of every element under `body`, and of its `::before` and `::after`, in document order. */
async function computedAll(
  html: string,
  width: number,
  scheme: 'light' | 'dark',
  open?: string,
): Promise<Record<string, string>[]> {
  const p = await browser.newPage()
  try {
    await p.answer(async u =>
      u === url ? { type: 'text/html', body: html } : undefined,
    )
    await p.setScripts(false)
    await p.setViewport(width, 900)
    await p.setScheme(scheme)
    assert.ok((await p.goto(url, 15000)).ok)
    // what a script brings to the page: an open layer, the rows of a list
    if (open) await p.evaluate(`(() => { ${open} })()`)
    return JSON.parse(
      await p.evaluate<string>(`JSON.stringify([...document.body.querySelectorAll('*')].map((el, i) => {
        const out = { '': el.tagName + '#' + i }
        for (const pseudo of ['', '::before', '::after']) {
          const cs = getComputedStyle(el, pseudo || null)
          for (let k = 0; k < cs.length; k++) out[pseudo + cs[k]] = cs.getPropertyValue(cs[k])
        }
        return out
      }))`),
    )
  } finally {
    await p.close()
  }
}

test('every page draws as in beta.3', async () => {
  for (const [name, page] of Object.entries(PAGES)) {
    const open = 'open' in page ? page.open : undefined
    for (const width of [1280, 390]) {
      for (const scheme of ['light', 'dark'] as const) {
        const was = await computedAll(BETA5(beta3(name)), width, scheme, open)
        const now = await computedAll(
          pageOf(page.doc(), page.mode),
          width,
          scheme,
          open,
        )
        assert.ok(was.length > 10, `${name}: the page holds elements`)
        assert.deepEqual(now, was, `${name} at ${width} in ${scheme}`)
      }
    }
  }
})
