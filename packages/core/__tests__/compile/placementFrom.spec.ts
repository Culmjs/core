import '../asWritten.ts'
import assert from 'node:assert/strict'
import { withPattern } from '../withPattern.ts'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { compileSurface } from '../../src/compile/index.ts'
import type { Node } from '../../src/document/index.ts'
import { validateSite } from '../../src/validate/index.ts'
import { n, PROFILE, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'
import { node, sampleRegistry, siteWith } from '../kit.ts'
import { compiled, OLD_PLACEMENTS, shape } from './placementFromKit.ts'

const links = { page: (s: string) => s, file: (s: string) => s, form: () => '' }
const found = (...children: Node[]) =>
  validateSite(siteWith(children), sampleRegistry()).map(p => [
    p.nodeId,
    p.path,
    p.message,
  ])
const at = (placement: object) => shape('s', { placement })
/** The css of one shape, cut at the tablet and phone media blocks. */
function rules(placement: object) {
  const css = compiled([at(placement)])
  const t = css.indexOf('@media (max-width: 1024px)'),
    p = css.indexOf('@media (max-width: 600px)')
  return {
    base: css.slice(0, t),
    tablet: css.slice(t, p),
    phone: css.slice(p),
  }
}

// ---- validation

test('from "end" and "start" are accepted on a floating placement, in the base, tablet and phone layers', () => {
  assert.deepEqual(
    found(
      at({ mode: 'behind', x: 8, from: 'end' }),
      shape('b', { placement: { mode: 'front', from: 'start' } }),
      shape('c', {
        placement: {
          mode: 'front',
          tablet: { from: 'end' },
          phone: { mode: 'behind', from: 'end', x: 2 },
        },
      }),
    ),
    [],
  )
})

test('a bad from is refused at placement.from, placement.tablet.from or placement.phone.from', () => {
  const sentence = (where: string) =>
    `Its ${where} is not "start" or "end"; use "end" to place it from the end edge, or leave it out for the start.`
  for (const bad of ['left', 'END', 5, null, true, ['end']])
    assert.deepEqual(
      found(at({ mode: 'behind', from: bad })),
      [['s', 'placement.from', sentence('placement.from')]],
      JSON.stringify(bad),
    )
  assert.deepEqual(found(at({ mode: 'behind', tablet: { from: 'right' } })), [
    ['s', 'placement.tablet.from', sentence('placement.tablet.from')],
  ])
  assert.deepEqual(found(at({ mode: 'behind', phone: { from: 1 } })), [
    ['s', 'placement.phone.from', sentence('placement.phone.from')],
  ])
})

test('a key that is not part of a placement is still refused as a whole', () => {
  const [[id, path, said]] = found(at({ mode: 'behind', side: 'end' })) as [
    [string, string, string],
  ]
  assert.deepEqual([id, path], ['s', 'placement'])
  assert.match(said, /"mode" \(one of "normal", "front", "behind".*"from"/)
})

test('from "end" needs a front or behind placement on every layout, and from "start" lifts it', () => {
  const sentence = (where: string) =>
    `Its ${where} places it from the end edge, but its mode is not front or behind; set mode to front or behind, or set from to "start".`
  assert.deepEqual(found(at({ mode: 'normal', from: 'end' })), [
    ['s', 'placement.from', sentence('placement.from')],
  ])
  assert.ok(
    found(at({ mode: 'wrap-start', from: 'end' })).some(
      f => f[1] === 'placement.from',
    ),
  )
  // a layer that leaves the floating mode keeps the inherited end edge, as it keeps the inherited x
  assert.deepEqual(
    found(at({ mode: 'front', from: 'end', phone: { mode: 'normal' } })),
    [['s', 'placement.phone', sentence('placement.phone')]],
  )
  assert.deepEqual(
    found(at({ mode: 'front', from: 'end', tablet: { mode: 'normal' } })),
    [['s', 'placement.tablet', sentence('placement.tablet')]],
  )
  assert.deepEqual(
    found(
      at({
        mode: 'front',
        from: 'end',
        phone: { mode: 'normal', from: 'start' },
      }),
    ),
    [],
  )
  // a layer that goes floating with the end edge is fine: the desktop one is not floating
  assert.deepEqual(
    found(at({ mode: 'normal', phone: { mode: 'front', from: 'end' } })),
    [],
  )
})

// ---- compile

test('a shape placed from the end edge writes inset-inline-end in place of inset-inline-start', () => {
  const { base } = rules({ mode: 'behind', x: 12, y: 3, from: 'end' })
  assert.match(
    base,
    /position:absolute;z-index:-20000;inset-inline-end:12px;top:3px;width:100%;height:100%/,
  )
  assert.doesNotMatch(base, /inset-inline-start/)
})

test('from "start" writes what a placement with no from writes', () => {
  assert.equal(
    compiled([at({ mode: 'front', x: 5, y: 1, from: 'start' })]),
    compiled([at({ mode: 'front', x: 5, y: 1 })]),
  )
  assert.match(
    compiled([at({ mode: 'front', x: 5, y: 1 })]),
    /z-index:20000;inset-inline-start:5px;top:1px/,
  )
})

test('a layer that changes the edge writes the new one and clears the old one', () => {
  const r = rules({
    mode: 'front',
    x: 4,
    y: 6,
    tablet: { from: 'end' },
  })
  assert.match(r.base, /inset-inline-start:4px;top:6px/)
  assert.doesNotMatch(r.base, /inset-inline-end/)
  assert.match(
    r.tablet,
    /position:absolute;z-index:20000;inset-inline-end:4px;top:6px;[^}]*inset-inline-start:auto/,
  )
  // the phone follows the tablet: the same edge, nothing to clear
  assert.match(r.phone, /inset-inline-end:4px;top:6px/)
  assert.doesNotMatch(r.phone, /inset-inline-start/)
})

test('a layer that goes back to the start edge clears the end edge', () => {
  const r = rules({
    mode: 'front',
    x: 4,
    from: 'end',
    phone: { from: 'start' },
  })
  assert.match(r.base, /inset-inline-end:4px/)
  assert.match(
    r.phone,
    /inset-inline-start:4px;top:0px;[^}]*inset-inline-end:auto/,
  )
})

test('a layer that stops floating clears the end edge as it clears the start edge', () => {
  const r = rules({
    mode: 'front',
    x: 4,
    from: 'end',
    phone: { mode: 'normal', from: 'start', x: 0, y: 0 },
  })
  assert.match(
    r.phone,
    /position:relative;inset-inline-start:auto;inset-inline-end:auto;top:auto/,
  )
  // a start-edge placement that stops floating writes no end edge
  assert.doesNotMatch(
    rules({ mode: 'front', x: 4, phone: { mode: 'normal', x: 0, y: 0 } }).phone,
    /inset-inline-end/,
  )
})

test("a chevron in a button is placed at the button's end edge", () => {
  const css = compiled([
    {
      ...node('btn', 'button'),
      props: { label: 'Next' },
      children: [
        shape('chev', { placement: { mode: 'behind', x: 12, from: 'end' } }),
      ],
    } as Node,
  ])
  assert.match(css, /inset-inline-end:12px;top:0px;width:100%;height:100%/)
})

test('a document that uses none of the new forms compiles byte for byte as at cf12ed2f, but for the rules of one body Task 1.33 shares', () => {
  assert.equal(
    withPattern(compiled()),
    readFileSync(
      new URL('./placementFrom-baseline.cf12ed2f.html.txt', import.meta.url),
      'utf8',
    ),
  )
  assert.ok(OLD_PLACEMENTS.length >= 8)
})

// ---- a surface

test('a surface takes a placement from the end edge as a site does and writes inset-inline-end', () => {
  const doc = surfaceDoc(
    n('c', 'column', {
      children: [
        n('a', 'shape', {
          props: { geometry: { type: 'ellipse' } },
          placement: { mode: 'behind', x: 7, from: 'end' },
        }),
      ],
    }),
  )
  assert.deepEqual(validateSite(doc, surfaceRegistry(), PROFILE), [])
  const r = compileSurface(doc, {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links,
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.match(r.css, /inset-inline-end:7px/)
  assert.doesNotMatch(r.css, /inset-inline-start:7px/)
  const bad = surfaceDoc(
    n('a', 'shape', {
      props: { geometry: { type: 'ellipse' } },
      placement: { mode: 'behind', from: 'left' },
    }),
  )
  assert.deepEqual(
    validateSite(bad, surfaceRegistry(), PROFILE).map(p => [p.nodeId, p.path]),
    [['a', 'placement.from']],
  )
})
