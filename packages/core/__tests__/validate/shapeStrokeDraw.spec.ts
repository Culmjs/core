import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compilePage,
  validateSite,
  type Component,
  type Motion,
  type Node,
  type ShapeStroke,
  type Step,
} from '../../src/index.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'

const reg = sampleRegistry()
const SLOT = { x: 0, y: 0, w: 100, h: 100 }
const PATH = { type: 'path' as const, d: 'M10 10H90', view: [100, 20] }
const COMPOUND = {
  type: 'path' as const,
  d: 'M10 5H90 M10 15H90',
  view: [100, 20],
}
const NON_SCALING_MSG =
  'Drawing a path stroke does not support vectorEffect "non-scaling-stroke"; remove vectorEffect or set it to "none".'
const NO_STROKE_MSG =
  'Drawing needs a path with a painted stroke of positive width.'

const drawMotion = (target: Step['target'] = 'path'): Motion => ({
  trigger: 'load',
  steps: [{ target, from: { draw: 0 }, to: { draw: 1 }, durationMs: 300 }],
})

const pathShape = (
  id: string,
  stroke?: ShapeStroke,
  more: Partial<Node> = {},
  geometry: typeof PATH = PATH,
): Node => ({
  ...node(id, 'shape'),
  props: { geometry, fill: 'none', ...(stroke ? { stroke } : {}) },
  ...more,
})

const part = (id: string, stroke?: ShapeStroke): Node =>
  pathShape(id, stroke, { slot: SLOT })

const groupShape = (
  id: string,
  combine: 'layer' | 'union' | 'subtract',
  children: Node[],
  stroke?: ShapeStroke,
  more: Partial<Node> = {},
): Node => ({
  ...node(id, 'shape', children),
  props: {
    geometry: { type: 'group', combine, view: [100, 100] },
    fill: 'none',
    ...(stroke ? { stroke } : {}),
  },
  ...more,
})

const check = (nodes: Node[], components?: Component[]) =>
  validateSite(siteWith(nodes, components && { components }), reg).map(p => [
    p.nodeId,
    p.path,
    p.message,
  ])

test('draw motion refuses direct and owned non-scaling-stroke paths', () => {
  const ns: ShapeStroke = {
    color: 'ink',
    width: 4,
    cap: 'butt',
    vectorEffect: 'non-scaling-stroke',
  }

  assert.deepEqual(
    check([pathShape('line', ns, { motion: drawMotion('path') })]),
    [['line', 'motion.steps.0.target', NON_SCALING_MSG]],
  )
  assert.deepEqual(
    check([pathShape('multi', ns, { motion: drawMotion('path') }, COMPOUND)]),
    [['multi', 'motion.steps.0.target', NON_SCALING_MSG]],
  )
  assert.deepEqual(
    check([
      {
        ...node('owner', 'box', [pathShape('line', ns)]),
        motion: drawMotion({ id: 'line', part: 'path' }),
      },
    ]),
    [['owner', 'motion.steps.0.target', NON_SCALING_MSG]],
  )
  // Zero-width stroke keeps the existing positive-width refusal.
  assert.deepEqual(
    check([pathShape('zero', { ...ns, width: 0 }, { motion: drawMotion() })]),
    [['zero', 'motion.steps.0.target', NO_STROKE_MSG]],
  )
})

test('draw motion respects group paint rules and component overrides', () => {
  const ns: ShapeStroke = {
    color: 'ink',
    width: 2,
    vectorEffect: 'non-scaling-stroke',
  }
  const nsZero: ShapeStroke = { ...ns, width: 0 }
  const plain: ShapeStroke = { color: 'ink', width: 2 }
  const brand: ShapeStroke = { color: 'brand', width: 3 }
  const none: ShapeStroke = { color: 'brand', width: 3, vectorEffect: 'none' }
  const m = { motion: drawMotion({ id: 'p', part: 'path' }) }

  // layer: child inherits group non-scaling-stroke unless overridden to none
  assert.deepEqual(check([groupShape('g', 'layer', [part('p')], ns, m)]), [
    ['g', 'motion.steps.0.target', NON_SCALING_MSG],
  ])
  assert.deepEqual(
    check([groupShape('g', 'layer', [part('p', brand)], ns, m)]),
    [['g', 'motion.steps.0.target', NON_SCALING_MSG]],
  )
  assert.deepEqual(
    check([groupShape('g', 'layer', [part('p', brand)], nsZero, m)]),
    [['g', 'motion.steps.0.target', NON_SCALING_MSG]],
  )
  assert.deepEqual(
    check([groupShape('g', 'layer', [part('p', none)], ns, m)]),
    [],
  )
  assert.deepEqual(
    check([groupShape('g', 'layer', [part('p', ns)], plain, m)]),
    [['g', 'motion.steps.0.target', NON_SCALING_MSG]],
  )

  // union: outer paint rules, ignoring child overrides and nested layers
  assert.deepEqual(
    check([groupShape('g', 'union', [part('p', none)], ns, m)]),
    [['g', 'motion.steps.0.target', NON_SCALING_MSG]],
  )
  const s = { slot: SLOT }
  const inner = groupShape('inner', 'layer', [part('p', none)], none, s)
  assert.deepEqual(check([groupShape('g', 'union', [inner], ns, m)]), [
    ['g', 'motion.steps.0.target', NON_SCALING_MSG],
  ])
  assert.deepEqual(
    check([groupShape('g', 'union', [part('p', ns)], plain, m)]),
    [],
  )

  // subtract: subject takes outer paint; mask cutter stays unstroked
  const cutter = part('cut', ns)
  const drawCut = { motion: drawMotion({ id: 'cut', part: 'path' }) }
  assert.deepEqual(
    check([groupShape('g', 'subtract', [part('p', none), cutter], ns, m)]),
    [['g', 'motion.steps.0.target', NON_SCALING_MSG]],
  )
  assert.deepEqual(
    check([groupShape('g', 'subtract', [part('p', ns), cutter], plain, m)]),
    [],
  )
  assert.deepEqual(
    check([groupShape('g', 'subtract', [part('p'), cutter], ns, drawCut)]),
    [['g', 'motion.steps.0.target', NO_STROKE_MSG]],
  )

  // Component instance override toggles effective vectorEffect on composed tree
  const master = (id: string, stroke: ShapeStroke): Component => ({
    id,
    name: id,
    root: pathShape('glyph', stroke),
    props: [],
    variants: [],
  })
  const inst = (component: string, override: ShapeStroke): Node => ({
    ...node('mark', 'instance'),
    component,
    overrides: { glyph: { props: { stroke: override } } },
  })
  const ownerOf = (child: Node): Node => ({
    ...node('owner', 'box', [child]),
    motion: drawMotion({ id: 'mark', part: 'path' }),
  })
  assert.deepEqual(
    check([ownerOf(inst('plaincomp', ns))], [master('plaincomp', plain)]),
    [['owner', 'motion.steps.0.target', NON_SCALING_MSG]],
  )
  assert.deepEqual(
    check([ownerOf(inst('nscomp', none))], [master('nscomp', ns)]),
    [],
  )
})

test('ordinary draw, along, non-draw motions and non-scaling shapes stay allowed', () => {
  const ns: ShapeStroke = {
    color: 'ink',
    width: 3,
    dash: [6, 3],
    cap: 'round',
    join: 'bevel',
    vectorEffect: 'non-scaling-stroke',
  }

  // Ordinary draw with default or explicit vectorEffect: none stays valid
  const ordinary = pathShape(
    'plain',
    { color: 'ink', width: 2, cap: 'round', join: 'round', dash: [4, 2] },
    { motion: drawMotion('path') },
  )
  const explicitNone = pathShape(
    'none',
    { color: 'ink', width: 2, vectorEffect: 'none' },
    { motion: drawMotion('path') },
  )
  assert.deepEqual(check([ordinary, explicitNone]), [])
  const compiled = compilePage(siteWith([ordinary]), 'home', { registry: reg })
  assert.ok(compiled.ok, JSON.stringify(!compiled.ok && compiled.problems))
  assert.match(compiled.html, /stroke-linecap:round;stroke-linejoin:round/)
  assert.doesNotMatch(compiled.html, /vector-effect/)

  // along and non-draw motions on a non-scaling-stroke path stay valid
  const alongAndFade: Node = {
    ...node('flight', 'column', [pathShape('track', ns), text('dot', 'o')]),
    motion: {
      trigger: 'load',
      steps: [
        {
          target: { id: 'dot' },
          path: 'track',
          from: { along: 0 },
          to: { along: 1 },
          durationMs: 300,
        },
        {
          target: { id: 'track', part: 'path' },
          from: { opacity: 0 },
          to: { opacity: 1 },
          durationMs: 300,
        },
      ],
    },
  }
  const selfFade = pathShape('fade', ns, {
    motion: {
      trigger: 'load',
      steps: [
        {
          target: 'self',
          from: { opacity: 0 },
          to: { opacity: 1 },
          durationMs: 300,
        },
      ],
    },
  })
  const sceneMark: Node = {
    ...node('sc', 'shape'),
    props: {
      geometry: { type: 'scene', view: [100, 100] },
      marks: [{ path: 'M10 10L90 90', stroke: ns }],
    },
  }
  const groupControl = groupShape('grp', 'layer', [part('gp')], ns)
  assert.deepEqual(check([alongAndFade, selfFade, sceneMark, groupControl]), [])
})
