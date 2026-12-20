// A field's label beside its control (direction row) and the gap between them, in a real browser.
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
const OPTS = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta' },
]
async function open(
  nodes: Node[],
  width: number,
  run: (p: Page) => Promise<void>,
) {
  const r = compilePage(siteWith(nodes), 'home', {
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
    await p.setViewport(width, 900)
    await p.setScheme('light')
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

const LABEL = 'Email address of the person'
const field = (id: string, style: Style, props: object = {}) =>
  ({
    ...node(id, 'field'),
    props: { name: 'name', label: LABEL, post: id, ...props },
    style,
  }) as Node
const forms = (...fields: Node[]) => node('fm', 'form', fields)
type Box = { x: number; y: number; w: number; h: number; lines: number }
/** The box of a field's words (its text node), of its control, and of its label, in px. */
const boxes = (p: Page, name: string) =>
  p.evaluate<{ words: Box; control: Box; label: Box }>(`(() => {
    const c = document.querySelector('[name=${name}]')
    const l = c.closest('label')
    const r = document.createRange()
    r.selectNodeContents(l.firstChild)
    const box = e => ({ x: e.x, y: e.y, w: e.width, h: e.height })
    return {
      words: { ...box(r.getBoundingClientRect()), lines: r.getClientRects().length },
      control: box(c.getBoundingClientRect()),
      label: box(l.getBoundingClientRect()),
    }
  })()`)
const near = (a: number, b: number, why: string) =>
  assert.ok(Math.abs(a - b) <= 1, `${why}: ${a} vs ${b}`)

const KINDS = [
  ['a text field', {}],
  ['a textarea', { name: 'message' }],
  ['a select', { input: 'select', options: OPTS }],
] as const

for (const [what, props] of KINDS)
  test(`a row field puts the words before the control, centred on it, and the control takes the rest of the line: ${what}`, async () => {
    await open(
      [forms(field('t', { base: { direction: 'row', gap: 12 } }, props))],
      800,
      async p => {
        const b = await boxes(p, 't')
        // one line of words, never shortened for the control
        assert.equal(b.words.lines, 1)
        near(
          b.control.x,
          b.words.x + b.words.w + 12,
          'the gap is beside the words',
        )
        near(
          b.control.x + b.control.w,
          b.label.x + b.label.w,
          'the control reaches the end',
        )
        // beside, not below
        assert.ok(b.control.y < b.words.y + b.words.h, JSON.stringify(b))
        near(
          b.words.y + b.words.h / 2,
          b.control.y + b.control.h / 2,
          'centred',
        )
      },
    )
  })

test('a click on the words of a row field focuses its control, with no script', async () => {
  await open(
    [forms(field('t', { base: { direction: 'row' } }))],
    800,
    async p => {
      const b = await boxes(p, 't')
      assert.equal(
        await p.evaluate<string>(`document.activeElement?.name ?? ''`),
        '',
      )
      await p.pointer(
        b.words.x + b.words.w / 2,
        b.words.y + b.words.h / 2,
        true,
      )
      assert.equal(
        await p.evaluate<string>(`document.activeElement?.name ?? ''`),
        't',
      )
    },
  )
})

test('a column field takes its gap between the words and the control below them', async () => {
  await open(
    [
      forms(
        field('a', { base: { gap: 0 } }),
        field('b', { base: { gap: 12 } }),
      ),
    ],
    800,
    async p => {
      const [a, b] = [await boxes(p, 'a'), await boxes(p, 'b')]
      // the words are the same two boxes; the control sits 12 px further down
      near(
        b.control.y - b.label.y - (a.control.y - a.label.y),
        12,
        'the gap is below the words',
      )
      assert.ok(a.control.y >= a.words.y + a.words.h - 1, JSON.stringify(a))
      near(b.control.x, b.label.x, 'the control starts at the label')
    },
  )
})

test('a phone layer that says column stacks a row field on a narrow page, and a wide page keeps the row', async () => {
  const style = {
    base: { direction: 'row', gap: 12 },
    phone: { direction: 'column' },
  } as Style
  await open([forms(field('t', style))], 800, async p => {
    const b = await boxes(p, 't')
    assert.ok(b.control.x > b.words.x + b.words.w, JSON.stringify(b))
  })
  await open([forms(field('t', style))], 400, async p => {
    const b = await boxes(p, 't')
    assert.ok(b.control.y >= b.words.y + b.words.h - 1, JSON.stringify(b))
    near(b.control.x, b.label.x, 'under the words, not beside them')
    near(b.control.w, b.label.w, 'full width on the phone')
  })
})
