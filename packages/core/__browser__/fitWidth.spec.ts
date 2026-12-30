// `fitWidth` fills its line in Chrome, whatever the face, the tracking, the width or the motion.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  createRegistry,
  type Motion,
  type Node,
  type Style,
} from '../src/index.ts'
import { LOOK, node, text } from '../__tests__/kit.ts'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../tools/src/measure/browser.ts'
import { openDoc } from './openDoc.ts'

let browser: Browser
before(async () => {
  const o = await openBrowser()
  assert.ok(o.ok, JSON.stringify(o))
  browser = o.browser
})
after(() => browser?.close())

const fit = (id: string, words: string, base: object, more: object = {}) =>
  ({
    ...text(id, words, { props: { level: 'h1', runs: [{ text: words }] } }),
    style: { base: { fitWidth: true, ...base } } as Style,
    ...more,
  }) as Node
/** How much of the parent's width the words take, and whether the page scrolls sideways. */
const share = (p: Page, words: string) =>
  p.evaluate<{ share: number; over: number }>(
    `(() => { const h = [...document.querySelectorAll('h1,a,button')].find(e => e.textContent.trim() === ${JSON.stringify(words)}); const r = document.createRange(); r.selectNodeContents(h); const b = h.getBoundingClientRect(), s = getComputedStyle(h); const w = b.width - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) - parseFloat(s.borderLeftWidth) - parseFloat(s.borderRightWidth); const line = h.querySelector('span span'); const q = document.createRange(); q.selectNodeContents(line ?? h); return { share: q.getBoundingClientRect().width / w, over: document.documentElement.scrollWidth - innerWidth } })()`,
  )

for (const width of [320, 768, 1440])
  test(`the words fill the line and never pass it at ${width}`, () =>
    openDoc(
      browser,
      [
        fit('a', 'UNDERTOW', { font: 'sys:sans' }),
        fit('b', 'Illicit little lilt', { font: 'sys:serif' }),
        fit('c', 'WIDE MONO', { font: 'sys:mono', letterSpacing: 0.045 }),
        fit('d', 'Tight words', { letterSpacing: -0.05 }),
        {
          ...node('row', 'column', [fit('e', 'Centred', {})]),
          style: { base: { align: 'center' } },
        } as Node,
        fit('f', 'Half as wide', {
          width: { n: 50, unit: '%' },
          padding: [0, 20, 0, 20],
        }),
        {
          ...node('b1', 'button'),
          props: { label: 'Press here', link: { url: 'https://example.org' } },
          style: { base: { fitWidth: true, padding: 16, font: 'sys:serif' } },
        } as Node,
      ],
      { width, site: { look: { ...LOOK, headingTracking: -0.03 } } },
      async p => {
        for (const words of [
          'UNDERTOW',
          'Illicit little lilt',
          'WIDE MONO',
          'Tight words',
          'Centred',
          'Half as wide',
          'Press here',
        ]) {
          const r = await share(p, words)
          assert.ok(
            // macOS spaces its own font by size, so its copy is a little wide there; Linux rounds the letters, which is half a pixel at 320
            r.share > (words === 'UNDERTOW' ? 0.97 : 0.99) && r.share <= 1.002,
            `${words} at ${width}: ${r.share}`,
          )
          assert.ok(r.over <= 0, `${words} at ${width}: ${r.over} px over`)
        }
      },
    ))

test('a width, a hidden layer and the tracking of a container still count', () =>
  openDoc(
    browser,
    [
      {
        ...node('c', 'column', [
          fit('h', 'Half', { width: { n: 50, unit: '%' } }),
          {
            ...fit('g', 'Gone', {}),
            style: { base: { fitWidth: true }, phone: { hidden: true } },
          } as Node,
        ]),
        style: { base: { letterSpacing: 0.2 } },
      } as Node,
    ],
    { width: 320 },
    async p =>
      assert.deepEqual(
        await p.evaluate(
          `[...document.querySelectorAll('[data-fit]')].map(h => [h.offsetWidth / h.parentElement.clientWidth, getComputedStyle(h).display, getComputedStyle(h.querySelector('span span')).letterSpacing])`,
        ),
        [
          [0.5, 'flex', '3px'],
          [0, 'none', '3px'],
        ],
      ),
  ))

test('letters that rise one by one still fill the line', () =>
  openDoc(
    browser,
    [
      fit(
        'a',
        'UNDERTOW',
        {},
        {
          motion: {
            trigger: 'load',
            steps: [
              {
                target: 'letters',
                from: { opacity: 0 },
                to: { opacity: 1 },
                durationMs: 50,
                staggerMs: 10,
              },
            ],
          } as Motion,
        },
      ),
    ],
    { width: 1000 },
    async p => {
      await new Promise(r => setTimeout(r, 600))
      const r = await share(p, 'UNDERTOW')
      assert.ok(r.share > 0.99 && r.share <= 1.001, `${r.share}`)
      assert.equal(
        await p.evaluate(
          `document.querySelector('[data-cm-refused]') === null`,
        ),
        true,
      )
    },
  ))

test('a browser without relative colours shows the words once, below a shader too', () =>
  openDoc(
    browser,
    [
      {
        ...node('sh', 'box', [fit('t', 'Illicit lilt', {})]),
        motion: { trigger: 'enter-view', gpu: 'contours' },
      } as Node,
    ],
    { width: 1000, registry: createRegistry({ gpu: { enabled: true } }) },
    async p => {
      const copies = () =>
        p.evaluate<string[]>(
          `[...document.querySelectorAll('h1 [aria-hidden]')].map(e => { const s = getComputedStyle(e); return s.display === 'none' || s.visibility === 'hidden' ? 'unseen' : 'seen' })`,
        )
      assert.deepEqual(await copies(), ['unseen'])
      const cut = await p.evaluate<number>(
        `(() => { let n = 0; for (const sheet of document.styleSheets) for (let i = sheet.cssRules.length; i--; ) if (sheet.cssRules[i].cssText.startsWith('@supports') && sheet.cssRules[i].conditionText.includes('from red')) { sheet.deleteRule(i); n++ } return n })()`,
      )
      assert.equal(cut, 1)
      assert.deepEqual(await copies(), ['unseen'])
    },
  ))

test('a value that comes in the browser is never cut: its line wraps, and one the build knows still fits', () => {
  const value = 'S-2027-0042 for the evening train to the coast'
  return openDoc(
    browser,
    [
      fit('a', 'UNDERTOW', { font: 'sys:serif' }),
      {
        ...fit('b', '', {}),
        props: {
          level: 'h1',
          runs: [
            { text: 'Code: ' },
            { text: '', bind: { from: 'value', field: 'code' } },
          ],
        },
      } as Node,
    ],
    {
      width: 390,
      site: {
        values: [{ name: 'code', type: 'text', initial: '', keep: 'view' }],
      },
    },
    async p => {
      const seen = await p.evaluate<[string, number, number, number]>(
        `(() => { const e = document.querySelector('[data-v-text=code]'), h = e.closest('h1'); e.textContent = ${JSON.stringify(value)}; const r = document.createRange(); r.selectNodeContents(h); const b = r.getBoundingClientRect(); return [h.textContent, b.left, b.right, parseFloat(getComputedStyle(h).fontSize)] })()`,
      )
      assert.equal(seen[0], `Code: ${value}`)
      assert.ok(seen[1] >= 0 && seen[2] <= 390, JSON.stringify(seen))
      assert.ok(seen[3] >= 16, JSON.stringify(seen))
      assert.ok((await share(p, 'UNDERTOW')).share > 0.99)
    },
  )
})
