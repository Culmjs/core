// preWrap: a code text whose long line wraps inside a narrow box in Chrome, with its indent and line breaks kept.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Style } from '../src/index.ts'
import { text } from '../__tests__/kit.ts'
import { openBrowser, type Browser } from '../../tools/src/measure/browser.ts'
import { openDoc } from './openDoc.ts'

let browser: Browser
before(async () => {
  const o = await openBrowser()
  assert.ok(o.ok, JSON.stringify(o))
  browser = o.browser
})
after(() => browser?.close())

const WORDS = `if (ready) {\n    return ${'one and then another '.repeat(12)}\n}`
const code = (id: string, style: Style) => ({
  ...text(id, '', { props: { level: 'code', runs: [{ text: WORDS }] } }),
  style,
})

for (const centre of [false, true])
  test(`a long line of code wraps in its box ${centre ? 'under centreMaxWidth' : 'on a plain site'}, and a later layer takes it back`, () =>
    openDoc(
      browser,
      [
        code('wraps', { base: { preWrap: true } }),
        code('back', { base: { preWrap: true }, phone: { preWrap: false } }),
      ],
      { width: 390, centre },
      async p => {
        const [wraps, back] = await p.evaluate<
          { space: string; over: boolean; lines: number }[]
        >(
          `[...document.querySelectorAll('pre')].map(e => ({
            space: getComputedStyle(e.firstElementChild ?? e).whiteSpace,
            over: e.scrollWidth > e.clientWidth + 1,
            lines: Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)),
          }))`,
        )
        assert.equal(wraps!.space, 'pre-wrap')
        assert.equal(wraps!.over, false)
        assert.ok(wraps!.lines > 3, `${wraps!.lines} lines`)
        assert.equal(back!.space, 'pre')
        assert.equal(back!.over, true)
        assert.ok(back!.lines < wraps!.lines)
      },
    ))
