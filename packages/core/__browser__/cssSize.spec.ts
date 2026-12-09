import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test, { after, before } from 'node:test'
import { featuresDoc, plainDoc } from '../__tests__/compile/cssSize.fixtures.ts'
import { pageOf } from '../__tests__/compile/cssSize.spec.ts'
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

const beta3 = (name: string) =>
  readFileSync(
    new URL(
      `../__tests__/compile/cssSize-${name}.beta3.html.txt`,
      import.meta.url,
    ),
    'utf8',
  )

test('the two pages draw as in beta.3', async () => {
  for (const [name, doc] of [
    ['plain', plainDoc],
    ['features', featuresDoc],
  ] as const) {
    for (const width of [1280, 390]) {
      for (const scheme of ['light', 'dark'] as const) {
        const was = await computedAll(beta3(name), width, scheme)
        const now = await computedAll(pageOf(doc()), width, scheme)
        assert.ok(was.length > 10, `${name}: the page holds elements`)
        assert.deepEqual(now, was, `${name} at ${width} in ${scheme}`)
      }
    }
  }
})
