import type { MotionTarget, Node, Step } from '../document/index.ts'
import { split, type Say } from '../document/motionSteps.ts'
import { isObj, oneOf } from '../document/rules.ts'
import { templateIndex } from '../document/tree.ts'
import {
  isStrokeVectorEffect,
  partPaint,
  type PartPaint,
  type StrokeVectorEffect,
} from '../document/shapePaint.ts'

/** A reference cannot cross into a template which will produce a different id per copy. */
function descendant(owner: Node, id: string): Node | undefined {
  const children = owner.children ?? []
  const end =
    owner.repeat === undefined ? children.length : templateIndex(owner)
  for (let i = 0; i < end; i++) {
    const child = children[i]
    if (child.id === id) return child
    const hit = descendant(child, id)
    if (hit) return hit
  }
}

/** An inserted block's look used local ids before blockIds qualified the stored nodes. */
export function presetTarget(
  owner: Node,
  t: MotionTarget,
  ns?: unknown,
): MotionTarget {
  if (typeof t === 'object' && typeof ns === 'string' && !t.id.includes('.')) {
    const id = `${ns}.${t.id}`
    if (descendant(owner, id)) return { ...t, id }
  }
  return t
}

/** The step of a preset with the ids it names as the inserted block stores them. */
export const presetStep = (owner: Node, s: Step, ns?: unknown): Step => {
  const line = s.path && presetTarget(owner, { id: s.path }, ns)
  return {
    ...s,
    target: presetTarget(owner, s.target, ns),
    ...(typeof line === 'object' && { path: line.id }),
  }
}

/** What is wrong with the line a step follows. */
function lineProblem(owner: Node, s: Step): string | undefined {
  const at = descendant(owner, s.path!)
  const t = s.target
  const line = JSON.stringify(s.path)
  if (!at)
    return `path names ${line}, which is no block inside this one, in the same repeat template.`
  const g: unknown = at.props?.geometry
  if (
    at.kind !== 'instance' &&
    (at.kind !== 'shape' || !isObj(g) || g.type !== 'path')
  )
    return `path names ${line}, which is not a path shape.`
  const hit = typeof t === 'object' ? descendant(owner, t.id) : owner
  const moved =
    t === 'children' || (typeof t === 'object' && t.part === 'children')
      ? (hit?.children ?? [])
      : [hit]
  if (moved.some(n => n && (n === at || descendant(n, s.path!))))
    return `The line ${line} is in the block that moves along it, so it would move too. Put the line beside that block.`
}

/** SVG stroke inherits in a layer. Union and the first subtract part paint with
 * the outer group; the remaining subtract parts paint black, stroke:none, in its mask. */
export function paintedStrokes(
  root: Node,
): Map<Node, StrokeVectorEffect | undefined> {
  const painted = new Map<Node, StrokeVectorEffect | undefined>()
  const visit = (
    n: Node,
    inherited: boolean,
    how: PartPaint,
    inheritedVe?: StrokeVectorEffect,
  ) => {
    const g: unknown = n.props?.geometry
    const group = n.kind === 'shape' && isObj(g) && g.type === 'group'
    const stroke: unknown = n.props?.stroke
    const draws =
      how !== 'cut' &&
      (how === 'own' && isObj(stroke) ? Number(stroke.width) > 0 : inherited)
    const ownVe =
      isObj(stroke) && isStrokeVectorEffect(stroke.vectorEffect)
        ? stroke.vectorEffect
        : undefined
    const ve =
      how === 'cut'
        ? undefined
        : how === 'bare'
          ? inheritedVe
          : (ownVe ?? inheritedVe)
    if (draws) painted.set(n, ve)
    n.children?.forEach((child, i) => {
      visit(
        child,
        group && draws,
        group ? partPaint(g.combine, i, how) : 'own',
        group ? ve : undefined,
      )
    })
  }
  visit(root, false, 'own')
  return painted
}

export function targetProblem(
  owner: Node,
  t: MotionTarget,
  draw: boolean,
  painted?: () => ReadonlyMap<Node, StrokeVectorEffect | undefined>,
): string | undefined {
  const hit = typeof t === 'object' ? descendant(owner, t.id) : owner
  if (!hit)
    return 'The id must name a descendant in this tree and repeat template.'
  // An instance takes its kind, settings and children from the composed tree.
  if (hit.kind === 'instance')
    return painted &&
      (t === 'path' || (typeof t === 'object' && t.part === 'path'))
      ? 'Path geometry must be known on the composed shape.'
      : undefined
  if (oneOf(t, split) && hit.kind !== 'text')
    return 'Only text can be split into lines, words or letters.'
  if (t === 'path' || (typeof t === 'object' && t.part === 'path')) {
    const g: unknown = hit.props?.geometry
    if (hit.kind !== 'shape' || !isObj(g) || g.type !== 'path')
      return 'This target must be a path shape.'
    if (draw && painted) {
      const strokes = painted()
      if (!strokes.has(hit))
        return 'Drawing needs a path with a painted stroke of positive width.'
      if (strokes.get(hit) === 'non-scaling-stroke')
        return 'Drawing a path stroke does not support vectorEffect "non-scaling-stroke"; remove vectorEffect or set it to "none".'
    }
  }
}

export function checkTargets(
  owner: Node,
  steps: Step[],
  say: Say,
  painted?: () => ReadonlyMap<Node, StrokeVectorEffect | undefined>,
) {
  steps.forEach((s, i) => {
    const bad = targetProblem(owner, s.target, 'draw' in s.from, painted)
    if (bad) say(bad, `motion.steps.${i}.target`)
    const off = s.path && lineProblem(owner, s)
    if (off) say(off, `motion.steps.${i}.path`)
  })
}
