// What the text and layout forms of beta.11 come to in Chrome.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Node } from '../src/index.ts'
import { node, text } from '../__tests__/kit.ts'
import { openBrowser, type Browser } from '../../tools/src/measure/browser.ts'
import { box, css, openDoc } from './openDoc.ts'

let browser: Browser
before(async () => {
  const o = await openBrowser()
  assert.ok(o.ok, JSON.stringify(o))
  browser = o.browser
})
after(() => browser?.close())

const px = (n: number) => ({ n, unit: 'px' }) as const
/** The text of the page that starts with these words. */
const at = (words: string) =>
  `[...document.querySelectorAll('.s-site :is(p,h1,h2,h3)')].find(e => e.textContent.startsWith(${JSON.stringify(words)}))`
const styled = (n: Node, base: object, more: object = {}): Node =>
  ({ ...n, style: { base, ...more } }) as Node
const LONG =
  'Internationalisation notwithstanding, extraordinarily uncharacteristic misunderstandings characteristically accompany incomprehensibly disproportionate responsibilities.'

test('hyphens on a container make its justified text shorter, and a heading spans the columns with a rule between them', () =>
  openDoc(
    browser,
    [
      styled(node('a', 'box', [text('ta', `One ${LONG}`)]), {
        width: px(230),
        textAlign: 'justify',
      }),
      styled(node('b', 'box', [text('tb', `Two ${LONG}`)]), {
        width: px(230),
        textAlign: 'justify',
        hyphens: 'auto',
      }),
      styled(
        node('c', 'box', [
          styled(text('head', 'Across'), { spanColumns: true }),
          text('tc', `Three ${LONG} ${LONG} ${LONG}`),
        ]),
        {
          width: px(640),
          textColumns: { count: 2, gap: 40, rule: { width: 2, color: 'ink' } },
        },
      ),
    ],
    { centre: true },
    async p => {
      const [plain, cut] = [await box(p, at('One')), await box(p, at('Two'))]
      assert.ok(cut.height < plain.height, `${cut.height} < ${plain.height}`)
      assert.equal((await box(p, at('Across'))).width, 640)
      const c = await css(p, `${at('Three')}.parentElement`, [
        'columnCount',
        'columnGap',
        'columnRuleWidth',
      ])
      assert.deepEqual(c, {
        columnCount: '2',
        columnGap: '40px',
        columnRuleWidth: '2px',
      })
    },
  ))

test('overflow scroll pans both ways inside its box', () =>
  openDoc(
    browser,
    [
      styled(
        node('s', 'box', [
          styled(text('in', 'Wide'), { width: px(900), height: px(700) }),
        ]),
        { width: px(300), height: px(200), overflow: 'scroll' },
      ),
    ],
    {},
    async p => {
      const got = await p.evaluate<number[]>(
        `(() => { const e = ${at('Wide')}.parentElement; e.scrollTo(100, 120); return [e.scrollLeft, e.scrollTop] })()`,
      )
      assert.deepEqual(got, [100, 120])
    },
  ))

test('a Persian and an Arabic list count in their own digits', () =>
  openDoc(
    browser,
    [
      ...(['persian', 'arabic-indic'] as const).map(
        (marker, i) =>
          ({
            ...node(`l${i}`, 'list', [
              node(`r${i}`, 'box', [text(`t${i}`, `Item ${i}`)]),
            ]),
            props: { marker },
          }) as Node,
      ),
    ],
    {},
    async p => {
      // the width of the drawn number is that of the digit in the page's font
      const drawn = await p.evaluate<[string, number, number][]>(
        `[...document.querySelectorAll('ol')].map((ol, i) => {
          const li = ol.firstElementChild, s = document.createElement('span')
          const c = getComputedStyle(li, '::before')
          s.style.cssText = 'position:absolute;white-space:pre'; s.textContent = ['۱.', '١.'][i]
          li.append(s)
          return [c.content.match(/persian|arabic-indic/)[0], parseFloat(c.width), s.getBoundingClientRect().width]
        })`,
      )
      assert.deepEqual(
        drawn.map(d => d[0]),
        ['persian', 'arabic-indic'],
      )
      for (const [m, a, b] of drawn)
        assert.ok(Math.abs(a - b) < 1, `${m} ${a} ${b}`)
    },
  ))
