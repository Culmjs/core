// A details' summary in a real browser: its icon on the first line, its gap read back, and its ring fading in (Task 1.39).
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, defaultSiteStyles, type Node } from '../src/index.ts'
import { LOOK, sampleRegistry, siteWith } from '../__tests__/kit.ts'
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
const ONE = 'Is it accessible?'
const LONG =
  'Is it accessible, and does it follow the WAI-ARIA pattern for an accordion, with every trigger reachable by keyboard and every panel announced by a screen reader, even when this question wraps?'
const RING = [{ x: 0, y: 0, blur: 0, spread: 3, color: 'brand' as const }]
const item = (id: string, summary: string, props: object, style: object) =>
  ({
    id,
    kind: 'details',
    name: id,
    slot: {},
    props: { summary, ...props },
    style,
    children: [
      {
        id: `${id}a`,
        kind: 'text',
        name: id,
        slot: {},
        props: { level: 'p', runs: [{ text: 'Yes.' }] },
      },
    ],
  }) as Node
const ICON = { name: 'chevron-down', size: 16, turn: true }
const TRANS = { what: 'all', ms: 400, ease: 'linear' }
const FOCUS = { outline: 'none', summary: { shadow: RING } }
const items = [
  // 0 one line, 1 three lines
  ...[ONE, LONG].map((s, i) =>
    item(
      `i${i}`,
      s,
      { marker: 'none', markerMs: 200, summaryIcon: ICON },
      {
        base: {
          maxWidth: { n: 340, unit: 'px' },
          summary: { gap: 16, transition: TRANS },
        },
        focus: FOCUS,
      },
    ),
  ),
  // 2 a drawn marker, 3 the end marker the base sheet draws, 4 the native marker with no gap
  item('pl', ONE, { marker: 'plus' }, { base: { summary: { gap: 24 } } }),
  item(
    'en',
    ONE,
    { marker: 'chevron-end' },
    { base: { summary: { gap: 24 } } },
  ),
  item('na', ONE, {}, {}),
  // 5 an end chevron beside an icon, a tight line
  item(
    'ei',
    ONE,
    { marker: 'chevron-end', summaryIcon: ICON },
    { base: { size: 40, lineHeight: 1 } },
  ),
]

async function open(
  width: number,
  run: (p: Page) => Promise<void>,
  reduced = false,
) {
  const r = compilePage(
    siteWith(items, { styles: defaultSiteStyles(LOOK) }),
    'home',
    { registry: sampleRegistry(), mode: 'live' },
  )
  assert.ok(r.ok, JSON.stringify(r.problems))
  const files = new Map((r.assets ?? []).map(a => [url + a.path, a.content]))
  const p = await browser.newPage()
  try {
    await p.answer(async u =>
      u === url
        ? { type: 'text/html', body: r.html }
        : files.has(u)
          ? { type: 'text/javascript', body: files.get(u)! }
          : u === url + 'favicon.ico'
            ? { type: 'image/x-icon', body: '' }
            : undefined,
    )
    await p.setViewport(width, 900)
    await p.setScheme('light')
    await p.setReducedMotion(reduced)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}
const SUM = (i: number) =>
  `document.querySelectorAll('details')[${i}].firstElementChild`
const css = (p: Page, sel: string, prop: string) =>
  p.evaluate<string>(`getComputedStyle(${sel}).${prop}`)

for (const width of [390, 1280])
  test(`at ${width} px the icon's centre is on the first line's centre, for one line and for three`, async () => {
    await open(width, async p => {
      const lines = [] as number[]
      for (const i of [0, 1]) {
        const [first, icon, count] = JSON.parse(
          await p.evaluate<string>(
            `(() => { const s = ${SUM(i)}; const r = document.createRange(); r.selectNodeContents(s.firstChild); const f = r.getClientRects()[0]; const g = s.querySelector('.s-si').getBoundingClientRect(); const lines = new Set([...r.getClientRects()].map(x => Math.round(x.top))).size; return JSON.stringify([f.top + f.height / 2, g.top + g.height / 2, lines]) })()`,
          ),
        ) as [number, number, number]
        assert.ok(
          Math.abs(first - icon) <= 0.5,
          `item ${i}: first line ${first}, icon ${icon}`,
        )
        lines.push(count)
      }
      assert.equal(lines[0], 1)
      assert.ok(lines[1]! >= 3, `the long question wraps to ${lines[1]} lines`)
    })
  })

test('the gap reads back on an icon, a drawn marker and the end marker; the native marker is untouched', async () => {
  await open(1280, async p => {
    assert.equal(await css(p, SUM(0), 'columnGap'), '16px')
    assert.equal(await css(p, SUM(1), 'columnGap'), '16px')
    assert.equal(await css(p, SUM(2), 'columnGap'), '24px')
    assert.equal(await css(p, SUM(3), 'columnGap'), '24px')
    assert.equal(await css(p, SUM(4), 'display'), 'list-item')
    // the gap is the room between the words and the icon
    const room = await p.evaluate<number>(
      `(() => { const s = ${SUM(0)}; const r = document.createRange(); r.selectNodeContents(s.firstChild); const t = r.getBoundingClientRect(); const g = s.querySelector('.s-si').getBoundingClientRect(); return g.left - t.right })()`,
    )
    assert.ok(room >= 16, `the icon is ${room}px from the words`)
  })
})

test('the ring fades: half way through the transition it is part of the way in, and the icon turns on smooth', async () => {
  await open(1280, async p => {
    assert.equal(
      await css(
        p,
        `${SUM(0)}.querySelector('.s-si')`,
        'transitionTimingFunction',
      ),
      'cubic-bezier(0.4, 0, 0.2, 1)',
    )
    assert.equal(
      await css(p, `${SUM(0)}.querySelector('.s-si')`, 'transitionDuration'),
      '0.2s',
    )
    assert.equal(await css(p, SUM(0), 'transitionDuration'), '0.4s')
    await p.evaluate(`document.querySelector('body').focus()`)
    await p.tab()
    const half = JSON.parse(
      await p.evaluate<string>(
        `(() => { const s = ${SUM(0)}; const a = s.getAnimations().find(x => x.transitionProperty === 'box-shadow'); if (!a) return JSON.stringify({ none: s.matches(':focus-visible') }); a.pause(); a.currentTime = 200; return JSON.stringify({ shadow: getComputedStyle(s).boxShadow }) })()`,
      ),
    ) as { shadow?: string; none?: boolean }
    assert.ok(
      half.shadow,
      `no box-shadow transition is running: ${JSON.stringify(half)}`,
    )
    // 3 px of spread at the end, a half of it (or of its alpha) at half the time
    const m = /rgba?\(([^)]*)\) 0px 0px 0px ([\d.]+)px/.exec(half.shadow!)
    assert.ok(m, half.shadow)
    const alpha =
      m![1]!.split(',').length === 4 ? Number(m![1]!.split(',')[3]) : 1
    assert.ok(
      (Number(m![2]) > 0.1 && Number(m![2]) < 2.9) ||
        (alpha > 0.1 && alpha < 0.9),
      `part way: ${half.shadow}`,
    )
  })
})

test('with reduced motion asked for, the summary does not fade', async () => {
  await open(
    1280,
    async p => {
      assert.equal(await css(p, SUM(0), 'transitionDuration'), '0s')
      assert.equal(
        await css(p, `${SUM(0)}.querySelector('.s-si')`, 'transitionDuration'),
        '0s',
      )
    },
    true,
  )
})

test('an end chevron beside an icon keeps the icon centred on a tight line', async () => {
  await open(1280, async p => {
    const off = await p.evaluate<number>(
      `(() => { const s = document.querySelectorAll('details')[5].firstElementChild.getBoundingClientRect(); const g = document.querySelectorAll('details')[5].querySelector('.s-si').getBoundingClientRect(); return (g.top + g.height / 2) - (s.top + s.height / 2) })()`,
    )
    assert.ok(Math.abs(off) <= 0.5, `the icon is ${off}px off the row's centre`)
  })
})
