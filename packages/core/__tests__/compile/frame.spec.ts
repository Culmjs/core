import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compileFrame, type Node } from '../../src/index.ts'
import { LOOK, node, sampleRegistry, text } from '../kit.ts'

const reg = sampleRegistry()
const shape = (props: Record<string, unknown>, id = 's'): Node => ({
  id,
  kind: 'shape',
  name: id,
  slot: {},
  props: props as never,
})

test('compileFrame svg output restores XML camelCase tags and attributes without touching text content', () => {
  const n = shape({
    geometry: { type: 'scene', view: [240, 240] },
    blur: 3,
    grain: 0.5,
    marks: [
      {
        rect: [0, 0, 240, 240, 8],
        fill: {
          radial: [0.5, 0.5, 0.7],
          stops: [
            { color: 'brand', at: 0, alpha: 0.8 },
            { color: 'accent', at: 100 },
          ],
        },
      },
      {
        ellipse: [120, 120, 60, 40],
        fill: { from: 'brand', to: 'ink', angle: 45 },
      },
      { label: 'lineargradient stddeviation', at: [120, 120] },
    ],
  })
  const res = compileFrame(
    { node: n, width: 240, height: 240, look: LOOK, format: 'svg' },
    { registry: reg },
  )
  assert.equal(res.ok, true)
  if (!res.ok) return
  const svg = res.svg!
  // Exact XML-case tags and attributes
  assert.match(svg, /<radialGradient\b/)
  assert.match(svg, /<\/radialGradient>/)
  assert.match(svg, /<linearGradient\b/)
  assert.match(svg, /<\/linearGradient>/)
  assert.match(svg, /<feGaussianBlur\b[^>]* stdDeviation="3"/)
  assert.match(
    svg,
    /<feTurbulence\b[^>]* baseFrequency="0\.85"[^>]* numOctaves="3"/,
  )
  assert.match(svg, /<feColorMatrix\b/)
  assert.match(svg, /<feComposite\b/)
  assert.match(svg, /<feBlend\b/)
  // No broken HTML5-lowercased XML tags or attributes left behind
  assert.doesNotMatch(
    svg,
    /<\/?(?:lineargradient|radialgradient|fegaussianblur|feturbulence|fecolormatrix|fecomposite|feblend)\b/,
  )
  assert.doesNotMatch(
    svg,
    / (?:stddeviation|basefrequency|numoctaves|startoffset)=/,
  )
  // Author text content mentioning lowercase SVG names stays verbatim
  assert.match(svg, />lineargradient stddeviation<\/text>/)
  // Look tokens resolved (including accent falling back to brand when look.accent is unset)
  assert.doesNotMatch(svg, /var\(--s-/)
})

test('compileFrame svg output restores textPath and startOffset on stamp shapes', () => {
  const stamp = shape({
    geometry: {
      type: 'stamp',
      text: 'CULM CORE',
      center: '2026',
    },
  })
  const res = compileFrame(
    { node: stamp, width: 200, height: 200, look: LOOK, format: 'svg' },
    { registry: reg },
  )
  assert.equal(res.ok, true)
  if (!res.ok) return
  assert.match(res.svg!, /<textPath\b[^>]* startOffset="50%"/)
  assert.match(res.svg!, /<\/textPath>/)
  assert.doesNotMatch(res.svg!, /<\/?textpath\b| startoffset=/)
})

test('compileFrame avoids id collision when input node or descendant uses id "homeroot"', () => {
  const direct = compileFrame(
    {
      node: shape({ geometry: { type: 'ellipse' } }, 'homeroot'),
      width: 120,
      height: 120,
      format: 'svg',
    },
    { registry: reg },
  )
  assert.equal(direct.ok, true, JSON.stringify(!direct.ok && direct.problems))
  if (direct.ok) assert.notEqual(direct.doc.pages[0]!.root.id, 'homeroot')

  const nested = compileFrame(
    {
      node: node('outer', 'column', [text('homeroot', 'Hello')]),
      width: 320,
      height: 200,
      format: 'html',
    },
    { registry: reg },
  )
  assert.equal(nested.ok, true, JSON.stringify(!nested.ok && nested.problems))
  if (nested.ok) {
    assert.notEqual(nested.doc.pages[0]!.root.id, 'homeroot')
    assert.match(nested.html!, /Hello/)
  }
})

test('compileFrame rejects null or non-object node cleanly instead of throwing', () => {
  for (const bad of [null, undefined, 'shape', 42]) {
    const res = compileFrame(
      { node: bad as never, width: 200, height: 200, format: 'svg' },
      { registry: reg },
    )
    assert.equal(res.ok, false)
    if (!res.ok) assert.equal(res.problems[0]!.code, 'INVALID_DOCUMENT')
  }
})

test('compileFrame svg: a label that opens a var() it never closes renders at once, and tokens still resolve', () => {
  // 28 fill characters took the old pattern about 4 s and doubled with each one more; a finite size so a regression fails and does not hang.
  const label = 'var(--s-a,' + 'a'.repeat(28) + '(('
  const started = performance.now()
  const res = compileFrame(
    {
      node: shape({
        geometry: { type: 'scene', view: [200, 200] },
        label,
        marks: [
          { rect: [0, 0, 50, 50], fill: 'brand' },
          {
            label: 'Chart colours use var(--s-brand, with a fallback',
            at: [5, 5],
          },
        ],
      }),
      width: 200,
      height: 200,
      look: LOOK,
      format: 'svg',
    },
    { registry: reg },
  )
  const took = performance.now() - started
  assert.equal(res.ok, true, JSON.stringify(!res.ok && res.problems))
  if (!res.ok) return
  assert.ok(took < 1500, `render took ${Math.round(took)} ms`)
  assert.ok(res.svg!.includes(label))
  assert.ok(res.svg!.includes('var(--s-brand, with a fallback'))
  assert.doesNotMatch(res.svg!, /fill="var\(/)
})

test('compileFrame takes every size it states, up to 4096, as a page frame and as an svg', () => {
  const dot = shape({
    geometry: { type: 'scene', view: [240, 240] },
    marks: [{ rect: [0, 0, 240, 240, 8], fill: 'brand' }],
  })
  for (const [width, height] of [
    [2001, 500],
    [500, 2001],
    [4096, 4096],
  ] as const) {
    const html = compileFrame(
      { node: text('t', 'hi'), width, height, look: LOOK },
      { registry: reg },
    )
    assert.equal(html.ok, true, JSON.stringify(!html.ok && html.problems))
    if (!html.ok) return
    assert.deepEqual([html.width, html.height], [width, height])
    // the frame is that size in the page: its root box, not only the window around it
    const sized = [...html.html!.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(
      m =>
        m[2]!.includes(`width:${width}px`) &&
        m[2]!.includes(`height:${height}px`),
    )
    assert.ok(
      sized.some(m => !m[1]!.includes('html')),
      `no rule sizes the frame root to ${width}x${height}`,
    )
    const svg = compileFrame(
      { node: dot, width, height, look: LOOK, format: 'svg' },
      { registry: reg },
    )
    assert.equal(svg.ok, true, JSON.stringify(!svg.ok && svg.problems))
    if (!svg.ok) return
    assert.match(
      svg.svg!,
      new RegExp(`^<svg [^>]*width="${width}" height="${height}"`),
    )
  }
  const over = compileFrame(
    { node: text('t', 'hi'), width: 4097, height: 100, look: LOOK },
    { registry: reg },
  )
  assert.equal(over.ok, false)
})

// recorded from the parent commit, before the lift
const PLAIN_DOT_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" aria-hidden="true" style="--s-ar:1/1;fill:#2255aa"><ellipse cx="50%" cy="50%" rx="50%" ry="50%"></ellipse></svg>'

test('compileFrame lifts a node from a grid and lets a follow stand in a frame of its own', () => {
  const dot = (extra: Partial<Node> = {}): Node => ({
    ...shape({ geometry: { type: 'ellipse' }, fill: 'brand' }, 'dot'),
    ...extra,
  })
  const frame = (n: Node) =>
    compileFrame(
      { node: n, width: 200, height: 200, look: LOOK, format: 'svg' },
      { registry: reg },
    )
  const gridChild = frame(dot({ slot: { cols: 2 } }))
  assert.equal(
    gridChild.ok,
    true,
    JSON.stringify(!gridChild.ok && gridChild.problems),
  )
  const held = { state: [{ name: 's', values: 'on-off', initial: 'off' }] }
  for (const extra of [
    { style: { base: { follow: { x: 10 } } } },
    { style: { hover: { follow: { x: 10 } } } },
    {
      ...held,
      style: { when: [{ state: 's', is: 'on', decl: { follow: { x: 10 } } }] },
    },
  ] as Partial<Node>[]) {
    const f = frame(dot(extra))
    assert.equal(f.ok, true, JSON.stringify(!f.ok && f.problems))
  }
  // a node with neither compiles to the same bytes as before the change
  const plain = frame(dot())
  assert.equal(plain.ok && plain.svg, PLAIN_DOT_SVG)
})

test('compileFrame takes an absent style layer, and leaves a malformed one to validation', () => {
  const frame = (style: unknown) =>
    compileFrame(
      {
        node: { ...text('t', 'x'), style: style as Node['style'] },
        width: 100,
        height: 100,
        look: LOOK,
      },
      { registry: reg },
    )
  assert.equal(frame({ base: undefined }).ok, true)
  for (const [style, path] of [
    [{ base: null }, 'style.base'],
    [{ when: 5 }, 'style.when'],
    [{ when: [null] }, 'style.when[0]'],
  ] as const) {
    const f = frame(style)
    assert.deepEqual(
      !f.ok && f.problems.map(p => [p.code, p.nodeId, p.path]),
      [['INVALID_NODE', 't', path]],
      JSON.stringify(style),
    )
  }
})
