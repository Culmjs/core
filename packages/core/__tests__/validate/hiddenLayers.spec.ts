import assert from 'node:assert/strict'
import test from 'node:test'
import { compilePage, createRegistry, validateSite } from '../../src/index.ts'
import type { Motion, Node, Style } from '../../src/index.ts'
import { shownAtLayout } from '../../src/document/visibility.ts'
import { node, siteWith, text } from '../kit.ts'

const reg = createRegistry({ gpu: { enabled: true } })
const pin = {
  trigger: 'scroll',
  pinPx: 100,
  steps: [
    {
      target: 'self',
      from: { opacity: 0 },
      to: { opacity: 1 },
      durationMs: 300,
    },
  ],
} as unknown as Motion
const styled = (w: Node, style: Style) => ({ ...w, style })
/** A column that asks its container, so a block inside may have `atWidth`, with a motion and its children. */
const said = (motion: Motion, children: Node[], extra = {}) =>
  validateSite(
    siteWith(
      [
        {
          ...node('around', 'box', [
            { ...node('hero', 'column', children), motion },
          ]),
          style: { base: { queryWidth: true } },
        },
      ],
      extra,
    ),
    reg,
  ).map(p => [p.nodeId, p.path, p.message])
const at = (hidden: boolean): Style => ({
  atWidth: [{ min: 120, decl: { hidden } }],
})
const beside = (hidden: boolean): Style => ({
  has: [{ before: 'text', decl: { hidden } }],
})
const off = { base: { hidden: true } }

test('a pin counts a child that an atWidth entry, a has entry, md or sm shows', () => {
  const two = [
    [
      'hero',
      'motion.pinPx',
      'Pinning needs a container with one visual child.',
    ],
  ]
  const a = text('a', 'A')
  const b = text('b', 'B')
  assert.deepEqual(said(pin, [a, styled(b, off)]), [])
  for (const more of [
    at(false),
    beside(false),
    { md: { hidden: false }, phone: { hidden: true } },
    { sm: { hidden: false }, phone: { hidden: true } },
  ])
    assert.deepEqual(
      said(pin, [a, styled(b, { ...off, ...more })]),
      two,
      JSON.stringify(more),
    )
  // a has entry that hides the second child leaves one
  assert.deepEqual(said(pin, [a, styled(b, beside(true))]), [])
})

test('a GPU effect needs content that no atWidth or has entry, md or sm takes away', () => {
  const gpu = { trigger: 'enter-view', gpu: 'mist' } as Motion
  const effects = {
    customEffects: [
      {
        name: 'mist',
        source: 'vec4 shade(vec2 uv){return vec4(1.0);}',
        settings: {},
      },
    ],
  }
  const bare = [
    [
      'hero',
      'motion.gpu',
      'A GPU effect needs a layout container with real static content on every layout and scheme where it is shown.',
    ],
  ]
  const t = text('title', 'Real heading')
  const line = node('line', 'divider')
  const ask = (style?: Style) =>
    said(gpu, [line, style ? styled(t, style) : t], effects)
  assert.deepEqual(ask(), [])
  for (const style of [
    off,
    at(true),
    { has: [{ before: 'divider', decl: { hidden: true } }] },
    { md: { hidden: true }, phone: { hidden: false } },
    { sm: { hidden: true }, phone: { hidden: false } },
  ] as Style[])
    assert.deepEqual(ask(style), bare, JSON.stringify(style))
})

test('a block that only md, sm or an atWidth entry shows can be seen, so a header with it is drawn', () => {
  const only = (style: Style) =>
    shownAtLayout(
      { ...node('x', 'box'), style: { ...off, ...style } },
      'tablet',
    )
  assert.equal(only({}), false)
  assert.equal(only({ md: { hidden: false }, phone: { hidden: true } }), true)
  assert.equal(only({ sm: { hidden: false }, phone: { hidden: true } }), true)
  assert.equal(only(at(false)), true)
  const doc = siteWith([text('t', 'Page')])
  doc.header = {
    ...node('hd', 'row', [text('name', 'Only between 601 and 767 px')]),
    style: { ...off, md: { hidden: false }, phone: { hidden: true } },
  }
  const r = compilePage(doc, 'home', { registry: reg, mode: 'live' })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.match(r.html, /Only between 601 and 767 px/)
})
