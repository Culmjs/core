// Which words take another colour in print, where a state gives a block its fill or its words their colour.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { printInk } from '../../src/compile/printInk.ts'
import type { Decl, Look, Node, Style } from '../../src/index.ts'
import { LOOK, node, text } from '../kit.ts'

const NAVY = '#112233'
const LOST: Style = { base: { bg: NAVY }, print: { bg: '#ffffff' } }
const DROPPED = [
  [
    '',
    'background:none!important;outline:var(--s-pf) solid var(--s-ink)!important;outline-offset:-2px!important',
  ],
]
const INK = [['', 'color:var(--s-ink)!important']]
const on = (is: string, decl: Decl, more = {}) => ({
  state: 'plan',
  is,
  decl,
  ...more,
})
const styled = (n: Node, style: Style, more: Partial<Node> = {}): Node => ({
  ...n,
  ...more,
  style,
})
const inks = (tree: Node, look: Partial<Look> = {}) =>
  Object.fromEntries(
    printInk(
      tree,
      { ...LOOK, dark: 'light', ...look },
      { colors: [], text: [] },
    ).rules,
  )

test('layers of one state hold together, whichever block names a value', () => {
  // the card is dark only for `pro`, its words light for all but `free`: `team` is the look that does not read
  const card = (more: Style['when']) =>
    styled(
      node('card', 'box', [
        styled(text('t', 'Plan'), {
          base: { color: '#ffffff' },
          when: [on('free', { color: NAVY })],
        }),
      ]),
      { base: { bg: NAVY }, when: more },
    )
  assert.deepEqual(inks(card([on('free', { bg: '#ffffff' })])), {})
  // no colour of the page makes these white words on white any worse, so their author chose them
  assert.deepEqual(inks(card([on('team', { bg: '#ffffff' })])), {})
})

test('a state that a block inside declares again is another state', () => {
  const tree = (state?: Node['state']) =>
    styled(
      node('l', 'box', [
        styled(
          node('band', 'box', [
            {
              ...node('in', 'box', [
                styled(text('t', 'Plan'), {
                  base: { color: '#333333' },
                  when: [on('pro', { color: '#ffffff' })],
                }),
              ]),
              ...(state && { state }),
            },
          ]),
          { when: [on('pro', { bg: NAVY })] },
        ),
      ]),
      LOST,
    )
  assert.deepEqual(inks(tree()), {})
  assert.deepEqual(
    inks(tree([{ name: 'plan', values: ['free', 'pro'], initial: 'free' }])),
    { band: DROPPED, t: INK },
  )
})

test('a look that hides the block is not read, and a layer of its own state is', () => {
  const lost = (style: Style) =>
    inks(styled(node('l', 'box', [styled(text('t', 'Plan'), style)]), LOST))
  const hidden: Decl = { hidden: true, color: '#ffffff' }
  assert.deepEqual(
    lost({
      base: hidden,
      when: [on('pro', { hidden: false, color: NAVY })],
    }),
    {},
  )
  assert.deepEqual(
    lost({ base: { color: NAVY }, current: { color: '#ffffff' } }),
    { t: INK },
  )
})

test('only the nearest fill that no colour goes with is left out', () => {
  const words = styled(text('t', 'Plan'), { base: { color: '#ffffff' } })
  const outer = (fill: Decl) =>
    styled(
      node('outer', 'box', [
        styled(node('card', 'box', [words, { ...words, id: 'u' }]), {
          when: [on('pro', { bg: NAVY })],
        }),
      ]),
      { when: [on('team', fill)] },
    )
  const lost = (fill: Decl) => styled(node('l', 'box', [outer(fill)]), LOST)
  assert.deepEqual(inks(lost({ bg: '#6699cc' })), {
    card: DROPPED,
    t: INK,
    u: INK,
  })
  assert.deepEqual(inks(lost({ bg: NAVY })), {
    card: DROPPED,
    outer: DROPPED,
    t: INK,
    u: INK,
  })
})

test('a site that is only dark is read with the dark part of an entry', () => {
  const tree = styled(
    node('l', 'box', [
      styled(text('t', 'Plan'), {
        base: { color: '#777777' },
        when: [on('pro', { color: '#777777' }, { dark: { color: '#ffffff' } })],
      }),
    ]),
    LOST,
  )
  const dark = { dark: 'dark' } as const
  assert.notEqual(inks(tree, dark).t, undefined)
  assert.equal(inks(tree).t, undefined)
})

test('a first letter, an edge, clear words, a veil, a gradient and a fixed bar are read for what they are', () => {
  const lost = (n: Node) => inks(styled(node('l', 'box', [n]), LOST))
  const words = (base: Decl) => styled(text('t', 'Plan'), { base })
  assert.deepEqual(
    lost(words({ color: NAVY, dropCap: { lines: 3, color: '#ffffff' } })),
    { t: [['::first-letter', 'color:var(--s-ink)!important']] },
  )
  assert.match(
    lost(words({ color: NAVY, textStroke: { width: 1, color: '#ffffff' } }))
      .t![0]![1],
    /text-stroke-color:currentcolor/,
  )
  const over = (children: Node[]) =>
    inks(
      node('hero', 'box', [
        { ...node('v', 'video'), placement: { mode: 'behind', x: 0, y: 0 } },
        ...children,
      ]),
    )
  assert.deepEqual(over([words({ color: NAVY })]), {})
  assert.deepEqual(over([words({ color: '#11223355' })]), { t: INK })
  // a veil that is dark enough prints, and white words read on it without the film
  const veil = (alpha: number): Node =>
    styled(
      node('veil', 'box'),
      {
        base: {
          gradient: {
            angle: 0,
            stops: [
              { color: NAVY, alpha, at: 0 },
              { color: NAVY, alpha, at: 100 },
            ],
          },
        },
      },
      { placement: { mode: 'behind', x: 0, y: 0 } },
    )
  assert.deepEqual(over([veil(0.9), words({ color: '#ffffff' })]), {})
  assert.deepEqual(over([veil(0.2), words({ color: '#ffffff' })]), { t: INK })
  const half: Style = {
    base: { bg: NAVY },
    print: {
      gradient: {
        angle: 0,
        stops: [
          { color: NAVY, at: 0 },
          { color: '#99aabb', at: 100 },
        ],
      },
    },
  }
  assert.notDeepEqual(
    inks(styled(node('l', 'box', [words({ color: '#ffffff' })]), half)),
    {},
  )
  // a bar that is not printed is no ground of the words beside it, whose pale colour their author chose
  const bar = styled(node('bar', 'box', [text('b', 'Bar')]), {
    base: { position: 'fixed', z: 5, bg: NAVY },
  })
  assert.deepEqual(
    inks(node('l', 'box', [bar, words({ color: '#cccccc' })])),
    {},
  )
})

test('letters that a state fills with light colours are dark in print where their ground is not printed', () => {
  const got = inks(
    styled(
      node('l', 'box', [
        styled(text('t', 'Plan'), {
          base: { color: NAVY },
          when: [
            {
              state: 'plan',
              is: 'pro',
              decl: {
                textFill: { angle: 0, from: '#ffffff', to: '#eeeeee' },
              },
            },
          ],
        } as Style),
      ]),
      LOST,
    ),
  )
  assert.match(JSON.stringify(got), /text-fill-color:currentcolor/)
})

test('a shader gives words no ground on a printed page, alone or in a list after another motion', () => {
  const shader = { trigger: 'enter-view', gpu: 'contours' }
  const rise = {
    trigger: 'load',
    steps: [
      { target: 'self', from: { yPx: 9 }, to: { yPx: 0 }, durationMs: 300 },
    ],
  }
  const rules = (motion: unknown) =>
    inks({
      ...node('b', 'box', [
        styled(text('t', 'White'), { base: { color: '#ffffff' } }),
      ]),
      motion,
    } as Node).t
  assert.deepEqual(rules(shader), [['', 'color:var(--s-ink)!important']])
  assert.deepEqual(rules([rise, shader]), rules(shader))
  assert.equal(rules(rise), undefined)
})

test('code of a dark site is judged by the colour it has in dark', () => {
  const code = (dark: string) =>
    inks(
      styled(
        node('band', 'box', [
          {
            ...text('t', ''),
            props: {
              level: 'code',
              runs: [{ text: 'const', style: { color: '#8a2482' }, dark }],
            },
          },
        ]),
        LOST,
      ),
      { dark: 'dark', ink: '#111111', bg: '#ffffff', darkInk: '#111111' },
    ).t
  assert.deepEqual(code('#eeabe6')?.at(-1), [' *', 'color:inherit!important'])
  assert.equal(code('#8a2482'), undefined)
})
