// A small set of printed pages, drawn by Chrome and read from the picture: every text of a page is on it once, on nothing else, and can be read.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Look, Node, Step, Style } from '../src/index.ts'
import { contrast } from '../src/style/colors.ts'
import { LOOK, node } from '../__tests__/kit.ts'
import { decodePng } from '../../tools/src/measure/png.ts'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../tools/src/measure/browser.ts'
import { box, openDoc } from './openDoc.ts'

let browser: Browser
before(async () => {
  const o = await openBrowser()
  assert.ok(o.ok, JSON.stringify(o))
  browser = o.browser
})
after(() => browser?.close())

const px = (n: number) => ({ n, unit: 'px' }) as const
const NAVY = '#112233'
const WHITE = '#ffffff'
/** Large and heavy, so that the middle of a stroke is in the colour of the words. */
const say = (
  id: string,
  words: string,
  base: Style['base'] = {},
  more: Partial<Style> = {},
): Node => ({
  ...node(id, 'text'),
  props: { level: 'h2', runs: [{ text: words }] },
  style: { base: { size: 28, weight: 700, ...base }, ...more },
})
const block = (
  id: string,
  kind: string,
  style: Style,
  children: Node[],
  more: Partial<Node> = {},
): Node => ({ ...node(id, kind as Node['kind'], children), style, ...more })
const plan = [{ name: 'plan', values: ['one', 'two', 'three'], initial: 'one' }]
const step = (
  target: Step['target'],
  from: Step['from'],
  to: Step['to'],
): Step => ({ target, from, to, durationMs: 300 })
const scroll = (steps: Step[], more: object = {}) =>
  ({ motion: { trigger: 'scroll', steps, ...more } }) as Partial<Node>
const video: Node = {
  ...node('vid', 'video'),
  props: { assetId: 'film' },
  placement: { mode: 'behind', x: 0, y: 0 },
} as Node
const scheme = (to: 'light' | 'dark' | 'auto'): Node =>
  ({
    ...node('turn', 'button'),
    props: { label: 'Turn' },
    on: [{ on: 'click', do: { scheme: to } }],
  }) as Node
const press = async (p: Page) => {
  const b = await box(p, `document.querySelector('.s-site button')`)
  await p.pointer(b.x + b.width / 2, b.y + b.height / 2, true)
}

type Seen = { words: string; x: number; y: number; w: number; h: number }
/** Every text the page holds, and the name of each panel, with its place. */
const places = `(() => {
  const out = []
  const w = document.createTreeWalker(document.querySelector('.s-site'), NodeFilter.SHOW_TEXT)
  for (let n; (n = w.nextNode()); ) {
    const words = n.data.trim()
    if (!words || n.parentElement.closest('button,script,style')) continue
    if (!n.parentElement.checkVisibility({ opacityProperty: true })) continue
    const r = document.createRange()
    r.selectNodeContents(n)
    const b = r.getBoundingClientRect()
    if (b.width) out.push({ words, x: b.x + scrollX, y: b.y + scrollY, w: b.width, h: b.height })
  }
  for (const e of document.querySelectorAll('[data-tab]')) {
    const b = e.getBoundingClientRect(), c = getComputedStyle(e), s = getComputedStyle(e, '::before')
    if (s.content !== 'none' && b.width) out.push({ words: e.dataset.tab, x: b.x + scrollX + parseFloat(c.paddingLeft), y: b.y + scrollY + parseFloat(c.paddingTop), w: parseFloat(s.width), h: parseFloat(s.height) })
  }
  return out
})()`

/** Asks the sheet stood up and on its side for the words, each once, apart from the others and at 4.5 to 1 or more. */
const prints = async (
  nodes: Node[],
  want: string[],
  o: {
    look?: Partial<Look>
    scheme?: 'light' | 'dark'
    act?: (p: Page) => Promise<void>
  } = {},
) => {
  for (const width of [718, 1047])
    await openDoc(
      browser,
      nodes,
      {
        site: { print: true, look: { ...LOOK, dark: 'light', ...o.look } },
        ...(o.scheme && { scheme: o.scheme }),
      },
      async p => {
        await o.act?.(p)
        await p.setViewport(width, 1000)
        await p.setPrint(true)
        await p.evaluate(
          `new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`,
        )
        const seen = await p.evaluate<Seen[]>(places)
        const at = (s: Seen) => `${s.words} at ${width}`
        assert.deepEqual(seen.map(s => s.words).sort(), [...want].sort())
        const h = await p.evaluate<number>(
          `document.documentElement.scrollHeight`,
        )
        const sheet = decodePng(await p.screenshot({ x: 0, y: 0, w: width, h }))
        for (const [i, a] of seen.entries()) {
          assert.ok(
            a.x >= -1 && a.x + a.w <= width + 1 && a.y >= -1 && a.y + a.h <= h,
            `${at(a)} is off the sheet`,
          )
          for (const b of seen.slice(i + 1))
            assert.ok(
              Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) < 2 ||
                Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) < 2,
              `${at(a)} lies over ${b.words}`,
            )
          const count = new Map<string, number>()
          for (let y = Math.ceil(a.y); y < a.y + a.h - 1; y++)
            for (let x = Math.ceil(a.x); x < a.x + a.w - 1; x++) {
              const k = (y * sheet.width + x) * 4
              const hex = `#${Buffer.from(sheet.rgba.subarray(k, k + 3)).toString('hex')}`
              count.set(hex, (count.get(hex) ?? 0) + 1)
            }
          const [ground] = [...count].sort((x, y) => y[1] - x[1])[0]!
          const best = Math.max(
            ...[...count.keys()].map(c => contrast(c, ground)),
          )
          assert.ok(best >= 4.5, `${at(a)} reads at ${best.toFixed(1)} to 1`)
        }
      },
    )
}

test('tabs whose panels fade, on a dark band', () => {
  const fades = (id: string, is: string, inside: Node[]): Node =>
    block(
      id,
      'column',
      {
        base: {
          hidden: true,
          opacity: 0,
          transition: { what: 'opacity', ms: 300, ease: 'out', opening: true },
        },
        when: [{ state: 'plan', is, decl: { hidden: false, opacity: 1 } }],
      },
      inside,
      { props: { tabs: 'panel' } },
    )
  const tab = (id: string, label: string, to: string): Node =>
    ({
      ...node(id, 'button'),
      props: { label, tabs: 'tab' },
      on: [{ on: 'click', do: { set: 'plan', to } }],
    }) as Node
  return prints(
    [
      block(
        'band',
        'column',
        { base: { bg: '#3a2215', padding: 20 } },
        [
          block(
            'bar',
            'row',
            {},
            [tab('ta', 'Dawn', 'one'), tab('tb', 'Noon', 'two')],
            { props: { tabs: 'list' } },
          ),
          fades('pa', 'one', [say('a', 'Shade in the yard', { color: WHITE })]),
          fades('pb', 'two', [
            // a block inside comes in with its panel
            say(
              'b',
              'Down to the cellar',
              { color: WHITE, opacity: 0 },
              { when: [{ state: 'plan', is: 'two', decl: { opacity: 1 } }] },
            ),
          ]),
        ],
        { state: plan },
      ),
    ],
    ['Dawn', 'Noon', 'Shade in the yard', 'Down to the cellar'],
  )
})

test('a pinned scene, whose words come one after the other', () =>
  prints(
    [
      say('b4', 'Before'),
      block(
        'pin',
        'box',
        {},
        [
          block(
            'stage',
            'column',
            { base: { height: { n: 100, unit: 'vh' } } },
            [say('one', 'First'), say('two', 'Second')],
          ),
        ],
        scroll(
          [
            step({ id: 'one' }, { opacity: 0.2 }, { opacity: 1 }),
            step(
              { id: 'two' },
              { opacity: 0, yPx: 40 },
              { opacity: 1, yPx: 0 },
            ),
          ],
          { pinPx: 1500 },
        ),
      ),
      say('aft', 'After'),
    ],
    ['Before', 'First', 'Second', 'After'],
  ))

test('a pinned row that moves sideways', () => {
  const names = [
    'Slide one',
    'Slide two',
    'Slide three',
    'Slide four',
    'Slide five',
  ]
  return prints(
    [
      block(
        'pin',
        'box',
        {},
        [
          block(
            'stage',
            'box',
            { base: { height: px(400), overflow: 'clip' } },
            [
              block(
                'strip',
                'row',
                { base: { width: px(2000) } },
                names.map((words, i) =>
                  block(
                    `s${'abcde'[i]}`,
                    'box',
                    {
                      base: { width: px(400), height: px(300), bg: '#eeeeee' },
                    },
                    [say(`t${'abcde'[i]}`, words)],
                  ),
                ),
              ),
            ],
          ),
        ],
        scroll([step({ id: 'strip' }, { xPx: 0 }, { xPx: -1282 })], {
          pinPx: 1282,
        }),
      ),
      say('aft', 'After'),
    ],
    [...names, 'After'],
  )
})

test('words whose motion takes them away, moves them on or never ends, and a set of which one is left', () =>
  prints(
    [
      {
        ...say('hero', 'The title'),
        ...scroll([step('self', { opacity: 1 }, { opacity: 0 })]),
      },
      {
        ...say('drift', 'Drifts up'),
        ...scroll([step('self', { yPx: 0 }, { yPx: -26 })]),
      },
      {
        ...say('both', 'Comes and goes'),
        ...scroll([
          step('self', { opacity: 0 }, { opacity: 1 }),
          step('self', { opacity: 1 }, { opacity: 0 }),
        ]),
      },
      {
        ...say('loop', 'Never ends'),
        motion: {
          trigger: 'load',
          repeat: 'loop',
          steps: [step('self', { opacity: 1 }, { opacity: 0 })],
        },
      } as Node,
      {
        ...say('grow', 'Grows'),
        ...scroll([step('self', { scale: 1 }, { scale: 2.1 })]),
      },
      say('end', 'The end'),
    ],
    [
      'The title',
      'Drifts up',
      'Comes and goes',
      'Never ends',
      'Grows',
      'The end',
    ],
  ))

test('a card that is chosen, on a ground that is not printed', () =>
  prints(
    [
      block(
        'hero',
        'column',
        { base: { padding: 20, gap: 12 } },
        [
          video,
          ...['one', 'two'].map(is =>
            block(
              `card${is}`,
              'box',
              {
                base: { padding: 16 },
                when: [{ state: 'plan', is, decl: { bg: NAVY } }],
              },
              [say(`c${is}`, `Plan ${is}`, { color: WHITE })],
            ),
          ),
        ],
        { state: plan },
      ),
    ],
    ['Plan one', 'Plan two'],
  ))

test('words over a video, with a colour of their own on a narrow window', () =>
  prints(
    [
      block('hero', 'column', { base: { padding: 20 } }, [
        video,
        say('w', 'Over a film', { color: WHITE }),
        say(
          't',
          'Dark when narrow',
          { color: WHITE },
          { tablet: { color: 'ink' } },
        ),
      ]),
    ],
    ['Over a film', 'Dark when narrow'],
  ))

test('a page that is dark, and one whose button the visitor pressed', async () => {
  const nodes = (to: 'light' | 'dark' | 'auto') => [
    scheme(to),
    say('p', 'Plain'),
    block('hero', 'column', { base: { padding: 20 } }, [
      video,
      say('w', 'Over a film', { color: WHITE }),
    ]),
  ]
  const words = ['Plain', 'Over a film']
  await prints(nodes('light'), words, { look: { dark: 'dark' } })
  await prints(nodes('light'), words, { look: { dark: 'dark' }, act: press })
  for (const scheme of ['light', 'dark'] as const)
    await prints(nodes('auto'), words, {
      look: { dark: 'dark' },
      scheme,
      act: press,
    })
  await prints(nodes('dark'), words, { look: { dark: 'light' }, act: press })
  await prints(nodes('dark'), words, { look: { dark: 'auto' }, act: press })
})

test('covers that a motion opens: what they cover is on the sheet', () => {
  const zero = { n: 0, unit: 'px' } as const
  const full = { top: zero, right: zero, bottom: zero, left: zero }
  const over = { position: 'absolute', inset: full, bg: NAVY } as const
  const opened = (
    id: string,
    words: string,
    cover: Node,
    to: [Step['from'], Step['to']],
  ) =>
    block(
      id,
      'box',
      { base: { position: 'relative', overflow: 'clip' } },
      [say(`${id}t`, words), cover],
      scroll([step({ id: cover.id }, ...to)]),
    )
  const cover = (id: string) => block(id, 'box', { base: over }, [])
  return prints(
    [
      opened('a', 'Under a wipe', cover('ca'), [{ scaleX: 1 }, { scaleX: 0 }]),
      opened('b', 'Under a fade', cover('cb'), [
        { opacity: 1 },
        { opacity: 0 },
      ]),
      opened('c', 'Under a slide', cover('cc'), [
        { xPercent: 0 },
        { xPercent: 100 },
      ]),
      opened(
        'd',
        'Under a cover in front',
        block(
          'cd',
          'box',
          { base: { bg: NAVY, width: 'fill', height: 'fill' } },
          [],
          { placement: { mode: 'front', x: 0, y: 0 } },
        ),
        [{ scaleX: 1 }, { scaleX: 0 }],
      ),
      block(
        'e',
        'box',
        {},
        [
          block('es', 'box', { base: { position: 'relative' } }, [
            say('et', 'Under a cover in a pinned scene'),
            cover('ce'),
          ]),
        ],
        scroll([step({ id: 'ce' }, { opacity: 1 }, { opacity: 0 })], {
          pinPx: 900,
        }),
      ),
      // a ground under its words is no cover, though it goes too
      block(
        'f',
        'box',
        { base: { position: 'relative' } },
        [
          cover('cf'),
          say('ft', 'Over a ground that goes', {
            color: WHITE,
            position: 'relative',
          }),
        ],
        scroll([step({ id: 'cf' }, { opacity: 1 }, { opacity: 0 })]),
      ),
      say('end', 'The end'),
    ],
    [
      'Under a wipe',
      'Under a fade',
      'Under a slide',
      'Under a cover in front',
      'Under a cover in a pinned scene',
      'Over a ground that goes',
      'The end',
    ],
  )
})

test('two captions in one place by a margin, of which the last is left', () =>
  prints(
    [
      block(
        'pin',
        'box',
        {},
        [
          block('stage', 'column', {}, [
            say('one', 'First caption'),
            say('two', 'Second caption', { margin: [-45, 0, 0, 0] }),
          ]),
        ],
        scroll(
          [
            step({ id: 'one' }, { opacity: 1 }, { opacity: 0 }),
            step({ id: 'two' }, { opacity: 0 }, { opacity: 1 }),
          ],
          { pinPx: 900 },
        ),
      ),
    ],
    ['Second caption'],
  ))

test('a panel whose entry and width layer set the same colour', () =>
  prints(
    [
      block(
        'set',
        'column',
        {},
        [
          block(
            'bar',
            'row',
            {},
            ['one', 'two'].map(
              to =>
                ({
                  ...node(`t${to}`, 'button'),
                  props: { label: `Tab ${to}`, tabs: 'tab' },
                  on: [{ on: 'click', do: { set: 'plan', to } }],
                }) as Node,
            ),
            { props: { tabs: 'list' } },
          ),
          ...['one', 'two'].map(is =>
            block(
              `p${is}`,
              'column',
              {
                base: { hidden: true, color: '#111111' },
                tablet: { color: '#ffeecc' },
                when: [
                  {
                    state: 'plan',
                    is,
                    decl: { hidden: false, bg: NAVY, color: WHITE },
                  },
                ],
              },
              [say(`w${is}`, `Panel ${is}`)],
              { props: { tabs: 'panel' } },
            ),
          ),
        ],
        { state: plan },
      ),
    ],
    ['Tab one', 'Tab two', 'Panel one', 'Panel two'],
  ))

test('words that leave are on the sheet where what they lie over is not all covered', () => {
  const zero = { n: 0, unit: 'px' } as const
  return prints(
    [
      // a section drawn up over the end of the one before it
      block('s1', 'column', { base: { padding: 40 } }, [
        say('s1t', 'A first section with a good many words'),
      ]),
      block(
        's2',
        'column',
        {
          base: {
            bg: NAVY,
            padding: 40,
            width: 'fill',
            minHeight: { n: 100, unit: 'vh' },
            margin: [-24, 0, 0, 0],
          },
        },
        [say('s2t', 'A second section', { color: WHITE })],
        scroll([step('self', { opacity: 1 }, { opacity: 0 })]),
      ),
      // two captions that do not touch
      block(
        'pin',
        'box',
        {},
        [
          block('stage', 'column', {}, [
            say('c1', 'Above', { padding: [0, 0, 40, 0] }),
            say('c2', 'Below', { margin: [-24, 0, 0, 0] }),
          ]),
        ],
        scroll(
          [
            step({ id: 'c1' }, { opacity: 1 }, { opacity: 0 }),
            step({ id: 'c2' }, { opacity: 0 }, { opacity: 1 }),
          ],
          { pinPx: 900 },
        ),
      ),
      // a title over a title for phones
      block(
        'hero',
        'box',
        { base: { position: 'relative', minHeight: px(120) } },
        [
          say(
            'h1',
            'The title for phones',
            { hidden: true },
            { phone: { hidden: false } },
          ),
          block(
            'h2',
            'column',
            {
              base: {
                position: 'absolute',
                inset: { top: zero, right: zero, bottom: zero, left: zero },
                bg: NAVY,
              },
            },
            [say('h2t', 'The title', { color: WHITE })],
          ),
        ],
        scroll([step({ id: 'h2' }, { opacity: 1 }, { opacity: 0 })]),
      ),
    ],
    [
      'A first section with a good many words',
      'A second section',
      'Above',
      'Below',
      'The title',
    ],
  )
})

test('cards and captions in one place, which their author lays out for a printed page', () => {
  const zero = { n: 0, unit: 'px' } as const
  const inset = { top: zero, right: zero, bottom: zero, left: zero }
  const laid = { print: { position: 'relative' } } as const
  const card = (id: string, words: string) =>
    block(
      id,
      'box',
      { base: { position: 'absolute', inset, bg: NAVY, padding: 20 }, ...laid },
      [say(`${id}t`, words, { color: WHITE })],
    )
  const caption = (id: string, words: string) =>
    say(id, words, { position: 'absolute', inset }, laid)
  const deck = (id: string, kids: Node[], steps: Step[]) =>
    block(
      id,
      'box',
      { base: { position: 'relative', minHeight: px(120) } },
      kids,
      scroll(steps),
    )
  return prints(
    [
      deck(
        'deck',
        [card('k1', 'The card below'), card('k2', 'The card above')],
        [step({ id: 'k2' }, { opacity: 1 }, { opacity: 0 })],
      ),
      deck(
        'caps',
        [caption('p1', 'Caption one'), caption('p2', 'Caption two')],
        [
          step({ id: 'p1' }, { opacity: 1 }, { opacity: 0 }),
          step({ id: 'p2' }, { opacity: 0 }, { opacity: 1 }),
        ],
      ),
      block(
        'lines',
        'column',
        {},
        [
          say('l1', 'Line one', { size: 28 }),
          say(
            'l2',
            'Line two',
            { size: 28, margin: [-45, 0, 0, 0] },
            { print: { margin: 0 } },
          ),
        ],
        scroll([
          step({ id: 'l1' }, { opacity: 1 }, { opacity: 0 }),
          step({ id: 'l2' }, { opacity: 0 }, { opacity: 1 }),
        ]),
      ),
    ],
    [
      'The card below',
      'The card above',
      'Caption one',
      'Caption two',
      'Line one',
      'Line two',
    ],
  )
})

test('words that a motion wipes in, lifts by their height, unfolds, takes along a line or keeps moving', () => {
  const plays = (steps: Step[], more: object = {}) => ({
    trigger: 'enter-view',
    // over before the sheet is read, and on the script: the sheet itself stops what plays in CSS
    steps: steps.map(s => ({ ...s, durationMs: 1 })),
    ...more,
  })
  const line: Node = {
    ...node('way', 'shape'),
    props: {
      geometry: { type: 'path', view: [300, 40], d: 'M0 0L300 40' },
      fill: 'none',
      stroke: { color: 'brand', width: 2 },
    },
    style: { base: { width: px(300), height: px(40) } },
  } as Node
  const moved = (id: string, words: string, motion: unknown): Node =>
    ({ ...say(id, words), motion }) as Node
  return prints(
    [
      moved(
        'm1',
        'Wiped in',
        plays([step('self', { clipRight: 100 }, { clipRight: 0 })]),
      ),
      moved(
        'm2',
        'Wiped away',
        plays([step('self', { clipTop: 0 }, { clipTop: 100 })]),
      ),
      moved(
        'm3',
        'Lifted',
        plays([step('self', { yPercent: 100 }, { yPercent: -150 })]),
      ),
      moved(
        'm4',
        'Unfolded',
        plays([step('self', { scaleY: 0 }, { scaleY: 1 })]),
      ),
      moved(
        'm5',
        'Folded',
        plays([step('self', { scaleY: 1 }, { scaleY: 0 })]),
      ),
      moved('m6', 'Fades in and floats', [
        plays([step('self', { opacity: 0 }, { opacity: 1 })]),
        plays([step('self', { yPx: 0 }, { yPx: -60 })], {
          repeat: 'loop',
        }),
      ]),
      block('road', 'column', {}, [line, say('car', 'On its way')], {
        motion: plays([
          { ...step({ id: 'car' }, { along: 0 }, { along: 1 }), path: 'way' },
        ]),
      } as Partial<Node>),
    ],
    [
      'Wiped in',
      'Wiped away',
      'Lifted',
      'Unfolded',
      'Folded',
      'Fades in and floats',
      'On its way',
    ],
  )
})

test('words and grounds whose colour a motion changes', () => {
  const turns = (steps: Step[]) =>
    ({
      motion: {
        trigger: 'enter-view',
        steps: steps.map(s => ({ ...s, durationMs: 1 })),
      },
    }) as Partial<Node>
  return prints(
    [
      // both change: the words read on the new ground only
      block(
        'c1',
        'box',
        { base: { padding: 20 } },
        [say('c1t', 'Light on dark')],
        turns([
          step('self', { bg: WHITE }, { bg: NAVY }),
          {
            ...step({ id: 'c1t' }, { color: NAVY }, { color: WHITE }),
            with: 'previous',
          },
        ]),
      ),
      // the film behind them is not printed
      block('c2', 'box', { base: { position: 'relative', padding: 20 } }, [
        video,
        {
          ...say('c2t', 'White on a film', { color: NAVY }),
          ...turns([step('self', { color: NAVY }, { color: WHITE })]),
        },
      ]),
      block('c3', 'box', { base: { position: 'relative', padding: 20 } }, [
        { ...video, id: 'vid2' },
        {
          ...say('c3t', 'Words by words', { color: WHITE }),
          ...turns([step('words', { color: NAVY }, { color: WHITE })]),
        },
      ]),
      // played in CSS, which the sheet stops
      block('c4', 'box', { base: { bg: NAVY, padding: 20 } }, [
        {
          ...say('c4t', 'Turned white'),
          motion: {
            trigger: 'load',
            steps: [step('self', { color: 'ink' }, { color: WHITE })],
          },
        },
      ]),
    ],
    [
      'Light on dark',
      'White on a film',
      'Words',
      'by',
      'words',
      'Turned white',
    ],
  )
})

/** A block with motions that are over before the sheet is read, and one of them that may repeat. */
const moving = (
  n: Node,
  steps: Step[],
  loop?: Step[],
  trigger: 'enter-view' | 'load' = 'enter-view',
): Node => {
  const over = { trigger, steps: steps.map(s => ({ ...s, durationMs: 1 })) }
  return {
    ...n,
    motion: loop ? [over, { trigger, steps: loop, repeat: 'loop' }] : over,
  } as Node
}
const PALE = '#eeeeee' as const

test('a motion that ends and one that repeats, each with a colour of one block', () =>
  prints(
    (['enter-view', 'load'] as const).flatMap((on, i) => [
      moving(
        block(`c${i}`, 'box', { base: { bg: PALE, padding: 20 } }, [
          say(`c${i}t`, `Colour repeats ${i}`),
        ]),
        [step('self', { bg: WHITE }, { bg: NAVY })],
        [step('self', { color: WHITE }, { color: '#ffeecc' })],
        on,
      ),
      moving(
        block(`k${i}`, 'box', { base: { bg: PALE, padding: 20 } }, [
          say(`k${i}t`, `Ground repeats ${i}`),
        ]),
        [step('self', { color: NAVY }, { color: WHITE })],
        [step('self', { bg: NAVY }, { bg: '#334455' })],
        on,
      ),
    ]),
    [
      'Colour repeats 0',
      'Ground repeats 0',
      'Colour repeats 1',
      'Ground repeats 1',
    ],
  ))

test('letters that are a gradient, with a ground from a motion, from print or none', () => {
  const dark = { textFill: { angle: 0, from: NAVY, to: '#224466' } } as const
  const pale = { textFill: { angle: 0, from: PALE, to: WHITE } } as const
  const film = (id: string, n: Node) =>
    block(id, 'box', { base: { position: 'relative', padding: 20 } }, [
      { ...video, id: `${id}v` },
      n,
    ])
  const turns = [step('self', { bg: WHITE }, { bg: NAVY })]
  return prints(
    [
      say('f1', 'No ground', dark),
      film('g2', say('f2', 'Pale on a film', pale)),
      say('f3', 'Dark in print', dark, { print: { bg: NAVY } }),
      say('f4', 'Pale in print', pale, { print: { bg: NAVY } }),
      moving(say('f5', 'Turns dark', dark), turns),
      // the ground of this motion shows inside the letters only
      film('g6', moving(say('f6', 'Pale on a turn', pale), turns)),
      moving(say('f7', 'Of its own', { ...dark, bg: WHITE }), turns),
      moving(say('f8', 'Pale of its own', { ...pale, bg: WHITE }), turns),
    ],
    [
      'No ground',
      'Pale on a film',
      'Dark in print',
      'Pale in print',
      'Turns dark',
      'Pale on a turn',
      'Of its own',
      'Pale of its own',
    ],
  )
})

test('the colour that print gives, a chosen card and the light look of a dark site hold beside a motion', async () => {
  await prints(
    [
      block('d1', 'box', { base: { bg: PALE, padding: 20 } }, [
        moving(
          say('d1t', 'Red in print', {}, { print: { color: '#aa0000' } }),
          [step('self', { color: NAVY }, { color: WHITE })],
        ),
      ]),
      block(
        'd2',
        'box',
        {},
        [
          moving(
            block(
              'd2c',
              'box',
              {
                base: { padding: 20, bg: PALE },
                when: [
                  {
                    state: 'plan',
                    is: 'one',
                    decl: { bg: NAVY, color: WHITE },
                  },
                ],
              },
              [say('d2t', 'Chosen')],
            ),
            [step('self', { bg: '#dddddd' }, { bg: PALE })],
          ),
        ],
        { state: plan },
      ),
    ],
    ['Red in print', 'Chosen'],
  )
  await prints(
    [
      scheme('light'),
      block('d3', 'box', { base: { position: 'relative', padding: 20 } }, [
        video,
        moving(say('d3t', 'White over a film'), [
          step('self', { color: 'muted' }, { color: WHITE }),
        ]),
      ]),
    ],
    ['White over a film'],
    { look: { dark: 'dark' }, act: press },
  )
})

test('words that read only on the ground a motion leaves, where the sheet has another or none', () => {
  const turns = [step('self', { bg: WHITE }, { bg: NAVY })]
  const clear = {
    angle: 0,
    from: NAVY,
    to: NAVY,
    fromAlpha: 0,
    toAlpha: 0,
  } as const
  return prints(
    [
      moving(
        block('m1', 'box', { base: { padding: 20 }, print: { bg: WHITE } }, [
          say('m1t', 'White in print', { color: WHITE }),
        ]),
        turns,
      ),
      moving(say('m2', 'Ground in the letters', { textFill: clear }), turns),
    ],
    ['White in print', 'Ground in the letters'],
  )
})
