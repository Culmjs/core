// A textarea's rows, field sizing and resize in a real browser: the box the control draws, whether it grows with its words, and its corner grip.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Node, type Style } from '../src/index.ts'
import { node, sampleRegistry, siteWith } from '../__tests__/kit.ts'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../tools/src/measure/browser.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const url = 'https://site.culm.invalid/'
async function open(
  nodes: Node[],
  run: (p: Page) => Promise<void>,
  centre = false,
) {
  const r = compilePage(
    { ...siteWith(nodes), centreMaxWidth: centre },
    'home',
    {
      registry: sampleRegistry(),
      mode: 'live',
    },
  )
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
    await p.setViewport(1000, 900)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

/** A message field, a textarea; its `post` is its id. */
const area = (id: string, props: object = {}, style?: Style) =>
  ({
    ...node(id, 'field'),
    props: { name: 'message', label: id, post: id, ...props },
    ...(style ? { style } : {}),
  }) as Node
const forms = (...fields: Node[]) => node('fm', 'form', fields)
const AREA = (id: string) => `document.querySelector('textarea[name=${id}]')`
const height = (p: Page, id: string) =>
  p.evaluate<number>(`${AREA(id)}.getBoundingClientRect().height`)
const computed = (p: Page, id: string, k: string) =>
  p.evaluate<string>(`getComputedStyle(${AREA(id)}).${k}`)
const type = (p: Page, id: string, text: string) =>
  p.evaluate<void>(
    `(() => { const t = ${AREA(id)}; t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input', { bubbles: true })) })()`,
  )

test('rows sets how many lines a textarea shows: eight lines draw a box five lines taller than three', async () => {
  await open(
    [forms(area('a'), area('b', { rows: 8 }), area('c', { rows: 1 }))],
    async p => {
      const [a, b, c] = [
        await height(p, 'a'),
        await height(p, 'b'),
        await height(p, 'c'),
      ]
      const line = await p.evaluate<number>(
        `parseFloat(getComputedStyle(${AREA('a')}).lineHeight) || ${AREA('a')}.clientHeight / 3`,
      )
      // the default is three rows; each row adds a line, within a pixel of rounding
      assert.ok(b > a && a >= c, `${a} ${b} ${c}`)
      assert.ok(
        Math.abs(b - a - 5 * line) <= 1.5 * 5,
        `${b - a} vs ${5 * line}`,
      )
      assert.equal(await p.evaluate(`${AREA('b')}.rows`), 8)
    },
  )
})

test('fieldSizing content makes a textarea grow with its words, and one without it keeps its box', async () => {
  await open(
    [
      forms(
        area('g', { rows: 1 }, { base: { fieldSizing: 'content' } }),
        area('s', { rows: 1 }),
      ),
    ],
    async p => {
      assert.equal(await computed(p, 'g', 'fieldSizing'), 'content')
      assert.equal(await computed(p, 's', 'fieldSizing'), 'fixed')
      const [g0, s0] = [await height(p, 'g'), await height(p, 's')]
      const words = Array.from({ length: 8 }, (_, i) => `line ${i}`).join('\n')
      await type(p, 'g', words)
      await type(p, 's', words)
      const [g1, s1] = [await height(p, 'g'), await height(p, 's')]
      assert.ok(g1 > g0 + 40, `grew ${g0} to ${g1}`)
      assert.equal(s1, s0, 'a fixed box keeps its height and scrolls')
      // it shrinks back when the words go
      await type(p, 'g', '')
      assert.equal(await height(p, 'g'), g0)
    },
  )
})

test('resize decides the corner grip of a textarea: the browser draws both by default, none hides it, vertical keeps the height only', async () => {
  await open(
    [
      forms(
        area('d'),
        area('n', {}, { base: { resize: 'none' } }),
        area(
          'v',
          {},
          { base: { resize: 'none' }, hover: { resize: 'vertical' } },
        ),
      ),
    ],
    async p => {
      assert.equal(await computed(p, 'd', 'resize'), 'both')
      assert.equal(await computed(p, 'n', 'resize'), 'none')
      assert.equal(await computed(p, 'v', 'resize'), 'none')
      // a layer of a state follows it: the hovered control takes the grip
      const at = await p.evaluate<{ x: number; y: number }>(
        `(() => { const r = ${AREA('v')}.getBoundingClientRect(); return { x: r.x + 20, y: r.y + 10 } })()`,
      )
      await p.pointer(at.x, at.y)
      assert.equal(await computed(p, 'v', 'resize'), 'vertical')
    },
  )
})

test('under centreMaxWidth a textarea with one row, a minHeight of 64 and fieldSizing content is 64 px empty and grows with its words, as shadcn draws it', async () => {
  await open(
    [
      forms(
        area(
          'k',
          { rows: 1 },
          {
            base: {
              fieldSizing: 'content',
              minHeight: { n: 64, unit: 'px' },
            },
          },
        ),
      ),
    ],
    async p => {
      assert.equal(await height(p, 'k'), 64)
      await type(p, 'k', Array.from({ length: 8 }, () => 'line').join('\n'))
      assert.ok((await height(p, 'k')) > 64)
    },
    true,
  )
})
