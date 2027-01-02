// `truncate` draws a single-line ellipsis on a long filename across containers while keeping the full DOM text.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Node, Style } from '../src/index.ts'
import { node, text } from '../__tests__/kit.ts'
import { openBrowser, type Browser } from '../../tools/src/measure/browser.ts'
import { css, openDoc } from './openDoc.ts'

let browser: Browser
before(async () => {
  const o = await openBrowser()
  assert.ok(o.ok, JSON.stringify(o))
  browser = o.browser
})
after(() => browser?.close())

const px = (n: number) => ({ n, unit: 'px' }) as const
const file = (k: string) =>
  `${k}_quarterly_budget_reconciliation_2026_final_v2.pdf`
const styled = (n: Node, style: Style): Node => ({ ...n, style })
const trunc = (
  id: string,
  words: string,
  extra?: Style,
  level: 'p' | 'span' = 'p',
) =>
  text(id, words, {
    props: { level, runs: [{ text: words }] },
    style: { base: { truncate: true }, ...extra },
  })
const find = (words: string) =>
  `[...document.querySelectorAll('.s-site :is(p,span)')].find(e => e.textContent === ${JSON.stringify(words)})`

test('long filename renders one-line ellipsis in box, row, column, grid and span while preserving default and clampLines', () => {
  const clamped = 'word '.repeat(40).trim()
  const plain = 'alpha beta gamma delta epsilon zeta eta theta'
  const w180 = { base: { width: px(180) } }
  return openDoc(
    browser,
    [
      styled(node('bx', 'box', [trunc('t1', file('box'))]), w180),
      styled(
        node('rw', 'row', [text('lbl', 'File:'), trunc('t2', file('row'))]),
        { base: { width: px(180), gap: 8 } },
      ),
      styled(node('cl', 'column', [trunc('t3', file('col'))]), {
        base: { width: px(180), align: 'start' },
      }),
      styled(
        {
          ...node('gr', 'grid', [
            node('card', 'column', [trunc('t4', file('grid'))]),
            text('s', 'OK'),
          ]),
          props: { cols: 2 },
        } as Node,
        { base: { width: px(240) } },
      ),
      styled(
        node('sp', 'box', [trunc('t5', file('span'), undefined, 'span')]),
        w180,
      ),
      styled(node('pl', 'box', [text('plain', plain)]), w180),
      styled(
        node('mc', 'box', [
          styled(text('cm', clamped), { base: { clampLines: 2 } }),
        ]),
        w180,
      ),
    ],
    { width: 260, centre: true },
    async p => {
      assert.ok(
        (await p.evaluate<number>(
          'document.documentElement.scrollWidth - innerWidth',
        )) <= 0,
      )
      for (const k of ['box', 'row', 'col', 'grid', 'span']) {
        const el = find(file(k))
        assert.deepEqual(
          await css(p, el, ['textOverflow', 'whiteSpace', 'overflowX']),
          {
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            overflowX: 'hidden',
          },
        )
        const m = await p.evaluate<{
          w: number
          h: number
          sw: number
          cw: number
          txt: string
        }>(
          `(() => { const e = ${el}, r = e.getBoundingClientRect(); return { w: r.width, h: r.height, sw: e.scrollWidth, cw: e.clientWidth, txt: e.textContent } })()`,
        )
        assert.equal(m.txt, file(k))
        assert.ok(
          m.h < 40 && m.w <= 180.5 && m.sw > m.cw + 20,
          `${k}: ${JSON.stringify(m)}`,
        )
      }
      assert.deepEqual(
        await css(p, find(plain), ['whiteSpace', 'textOverflow']),
        { whiteSpace: 'normal', textOverflow: 'clip' },
      )
      assert.equal(
        (await css(p, find(clamped), ['webkitLineClamp'])).webkitLineClamp,
        '2',
      )
    },
  )
})

test('a printed site prints truncated text whole unless print keeps truncate', () =>
  openDoc(
    browser,
    [
      styled(
        node('wrap', 'column', [
          trunc('w', file('whole')),
          trunc('k', file('kept'), { print: { truncate: true } }),
        ]),
        { base: { width: px(160) } },
      ),
    ],
    { width: 718, site: { print: true } },
    async p => {
      const clips = (k: string) =>
        p.evaluate<boolean>(
          `(e => e.scrollWidth > e.clientWidth + 10)(${find(file(k))})`,
        )
      assert.deepEqual(
        [await clips('whole'), await clips('kept')],
        [true, true],
      )
      await p.setPrint(true)
      assert.deepEqual(
        [await clips('whole'), await clips('kept')],
        [false, true],
      )
      assert.deepEqual(
        await css(p, find(file('whole')), [
          'whiteSpace',
          'overflowX',
          'textOverflow',
        ]),
        { whiteSpace: 'normal', overflowX: 'visible', textOverflow: 'clip' },
      )
    },
  ))

test('truncate holds on one line within the limits, whichever layers and entries set them', async () => {
  const words = ' words that must stay on one line, however long they are'
  const on = { truncate: true } as const
  const max = { maxWidth: px(120) }
  const at = (min: number, decl: object) => ({ min, decl })
  // the style, and the width its text ends up with in a container of 200px
  const cases: Record<string, [object, number]> = {
    entrybal: [{ atWidth: [at(130, on)], phone: { balance: true } }, 200],
    entryhyp: [{ atWidth: [at(130, on)], phone: { hyphens: 'auto' } }, 200],
    entrywrap: [
      { atWidth: [at(130, on)], phone: { overflowWrap: 'normal' } },
      200,
    ],
    entrywrap2: [
      {
        base: { overflowWrap: 'anywhere' },
        atWidth: [at(130, on)],
        phone: { overflowWrap: 'normal' },
      },
      200,
    ],
    basebal: [{ base: { ...on, balance: true } }, 200],
    entries: [{ atWidth: [at(150, max), at(130, on)] }, 120],
    phonecut: [{ atWidth: [at(150, max)], phone: on }, 120],
    phonemax: [{ atWidth: [at(130, on)], phone: max }, 120],
    unmet: [{ atWidth: [at(500, max), at(130, on)] }, 200],
  }
  for (const centre of [true, false])
    await openDoc(
      browser,
      Object.entries(cases).map(([k, [style]]) =>
        styled(
          node(`q${k}`, 'box', [
            node(`r${k}`, 'row', [
              text(k, k + words, { style: { base: {}, ...style } as Style }),
            ]),
          ]),
          { base: { width: px(200), queryWidth: true } },
        ),
      ),
      { width: 390, ...(centre && { centre }) },
      async p => {
        const got = await p.evaluate<Record<string, unknown>>(
          `Object.fromEntries([...document.querySelectorAll('.s-site p')].map(e => [e.textContent.split(' ')[0], [Math.round(e.getBoundingClientRect().width), Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)), getComputedStyle(e).textOverflow]]))`,
        )
        assert.deepEqual(
          got,
          Object.fromEntries(
            Object.entries(cases).map(([k, [, w]]) => [k, [w, 1, 'ellipsis']]),
          ),
        )
      },
    )
})

test('a text that truncates only where an entry holds keeps its longest word whole elsewhere', () =>
  openDoc(
    browser,
    [
      styled(
        node('q', 'box', [
          node('r', 'row', [
            text('t', file('long'), {
              style: {
                base: { overflowWrap: 'anywhere' },
                atWidth: [{ min: 500, decl: { truncate: true } }],
                phone: { overflowWrap: 'normal' },
              },
            }),
            text('u', file('beside')),
          ]),
        ]),
        { base: { width: px(200), queryWidth: true } },
      ),
    ],
    { width: 390, centre: true },
    async p =>
      assert.deepEqual(
        await p.evaluate(
          `(e => [e.scrollWidth <= e.clientWidth, e.getBoundingClientRect().width > 300, getComputedStyle(e).textOverflow])(${find(file('long'))})`,
        ),
        [true, true, 'clip'],
      ),
  ))
