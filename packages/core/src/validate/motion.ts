import type {
  Code,
  FontRef,
  Frame,
  GpuMotion,
  Look,
  Motion,
  MotionTrigger,
  Node,
  SiteDocument,
  Step,
  StepMotion,
} from '../document/index.ts'
import {
  checkKeys,
  checkSteps,
  hoverOnScript,
  motionTier,
  split,
  type Say,
} from '../document/motionSteps.ts'
import { resolveEffect } from '../registry/effect.ts'
import { resolveHas } from '../document/has.ts'
import { MAX_NODES } from '../document/kinds.ts'
import { isObj } from '../document/rules.ts'
import { dropSamples } from '../document/samples.ts'
import {
  find,
  motionsOf,
  stepMotions,
  templateIndex,
  walk,
} from '../document/tree.ts'
import { declsOf } from '../document/layers.ts'
import { checkColor, colorStyles, hint } from '../style/decl.ts'
import { visualChild } from '../layout/display.ts'
import {
  add,
  addComposed,
  fieldsOf,
  isNum,
  oneOf,
  specOf,
  type Ctx,
  type Entry,
  type Tree,
} from './common.ts'
import { stateIn, type StateScope } from './states.ts'
import { unrollInstances } from './unroll.ts'
import { checkTargets, paintedStrokes, presetStep } from './motionTargets.ts'
import { checkGpuMotion, gpuOwnerProblems } from './gpu.ts'

type Lookup = (
  scope: StateScope,
  name: string,
) => ReturnType<typeof stateIn> | 'cut'
const common = {
  trigger: true,
  pinPx: true,
  startPercent: true,
  endPercent: true,
  scrollFallback: true,
  repeat: true,
  physical: true,
} as const
const sequenceKeys = fieldsOf<Extract<Motion, { steps: Step[] }>>({
  ...common,
  host: true,
  steps: true,
})
const effectKeys = fieldsOf<Extract<Motion, { effect: string }>>({
  ...common,
  effect: true,
  settings: true,
})
const stateKeys = fieldsOf<Exclude<MotionTrigger, string>>({
  state: true,
  is: true,
})

function canPin(
  c: Ctx,
  owner: StateScope,
  lookup: Lookup,
  scheme: Look['dark'],
  layoutOwner: Node,
): boolean | 'cut' {
  const w = owner.w
  if (specOf(c, w.kind)?.role !== 'container') return false
  let found = false
  const many =
    w.repeat && w.repeat.max !== 1
      ? w.children?.[templateIndex(w)]?.id
      : undefined
  for (const child of layoutOwner.children ?? []) {
    const visual = visualChild(child, scheme, name => {
      const st = lookup({ w: child, parent: owner }, name)
      return st === 'cut' ? st : st?.values
    })
    if (visual === 'cut') return 'cut'
    if (!visual) continue
    if (found || child.id === many) return false
    found = true
  }
  return found
}

/** Check the stored program and its authored IDs. State scope and visual children require the composed tree. The style that needs its split is `tree.ts`'s, which a surface runs too. */
export function checkMotion(c: Ctx, e: Entry): void {
  const raw: unknown = e.w.motion
  if (raw === undefined) return
  const list = Array.isArray(raw)
  if (list && (raw.length < 1 || raw.length > 4))
    return add(c, e.w, 'A list of motions has 1 to 4.', 'motion')
  const before = c.out.length
  const shown = (list ? raw : [raw]).map((m: unknown, i) =>
    checkOne(c, e, m, (message, path, code) =>
      add(c, e.w, message, list ? inList(path, i) : path, code),
    ),
  )
  if (list && c.out.length === before)
    checkBeside(e.w, shown as Motion[], (message, path) =>
      add(c, e.w, message, path),
    )
  // Internal composition copy: retain the preset name (its declared tier is a floor)
  // alongside the exact checked steps, so the ordinary ID maps retarget them.
  if (shown.some(m => m && 'effect' in m))
    c.effects.set(e.w, list ? (shown as Motion[]) : (shown[0] as Motion))
}

/** The checks below name a motion `motion`; in a list it is `motion.1`. */
const inList = (path: string, i: number) =>
  path.replace(/^motion/, `motion.${i}`)

/** One motion, alone or of a list. Returns it with the steps of its preset. */
function checkOne(
  c: Ctx,
  e: Entry,
  m: unknown,
  say: (message: string, path: string, code?: Code) => void,
): Motion | undefined {
  if (!isObj(m)) return void say('Motion must be an object.', 'motion')
  if (Object.hasOwn(m, 'gpu')) {
    checkGpuMotion(c, m, say)
    return m as GpuMotion
  }
  const effect = !Object.hasOwn(m, 'steps') && Object.hasOwn(m, 'effect')
  checkKeys(m, effect ? effectKeys : sequenceKeys, 'motion', say)
  const tr = m.trigger
  if (isObj(tr)) {
    checkKeys(tr, stateKeys, 'motion.trigger', say)
    if (typeof tr.state !== 'string')
      say('A state trigger needs a state name.', 'motion.trigger.state')
    else if (typeof tr.is !== 'string')
      say('A state trigger needs a state value.', 'motion.trigger.is')
  } else if (
    !oneOf(tr, ['load', 'enter-view', 'hover', 'press', 'scroll', 'pointer-x'])
  )
    say('This motion trigger is not valid.', 'motion.trigger')
  if (m.pinPx !== undefined && (tr !== 'scroll' || !isNum(m.pinPx, 1, 4000)))
    say(
      'Pinning needs a scroll trigger and a distance of 1 to 4,000 pixels.',
      'motion.pinPx',
    )
  const { startPercent: from = 0, endPercent: to = 100 } = m
  if (m.startPercent !== undefined || m.endPercent !== undefined) {
    const path = `motion.${m.startPercent !== undefined ? 'startPercent' : 'endPercent'}`
    if (tr !== 'scroll' || m.pinPx !== undefined)
      say(
        'startPercent and endPercent need a scroll trigger without pinPx: a pinned scene starts and ends with its pin.',
        path,
      )
    else if (!isNum(from, 0, 100) || !isNum(to, 0, 100) || from >= to)
      say(
        'startPercent and endPercent are numbers from 0 to 100, the start below the end.',
        path,
      )
  }
  if (
    m.scrollFallback !== undefined &&
    (tr !== 'scroll' || m.scrollFallback !== 'timeline')
  )
    say(
      'Only a scroll trigger can use the timeline fallback.',
      'motion.scrollFallback',
    )
  if (m.physical !== undefined && m.physical !== true)
    say('A motion takes physical: true, or leaves it out.', 'motion.physical')
  if (
    m.repeat !== undefined &&
    (m.repeat !== 'loop' || !oneOf(tr, ['load', 'enter-view']))
  )
    say(
      'repeat takes "loop", and only with a load or enter-view trigger.',
      'motion.repeat',
    )
  if (effect) {
    const def =
      typeof m.effect === 'string' ? c.reg.effect(m.effect) : undefined
    const steps = resolveEffect(def, m.settings, say)
    if (steps) {
      // insertBlock has already applied blockIds to the stored look. Reconstruct
      // only that exact namespace mapping, then apply the ordinary owner/template check.
      const own = steps.map(s => presetStep(e.w, s, e.ns))
      checkTargets(e.w, own, say)
      checkColours(c, own, say)
      checkPlayed(e.w, own, say)
      return { ...(m as StepMotion), steps: own }
    }
    return
  }
  const before = c.out.length
  if (m.host !== undefined && m.host !== true)
    say('host must be true when set.', 'motion.host')
  checkSteps(m.steps, say)
  if (c.out.length === before) {
    checkTargets(e.w, m.steps as Step[], say)
    checkColours(c, m.steps as Step[], say)
    checkPlayed(e.w, m.steps as Step[], say)
  }
  return m as StepMotion
}

/** The motions of one block run by their own triggers, but each holds its first or last frame at rest: so no two may move the same thing of a target, and a block has one pin, one shader and one split text. */
function checkBeside(owner: Node, motions: Motion[], say: Say) {
  const taken: [Node | undefined, string][] = []
  const have = new Set<string>()
  motions.forEach((m, i) => {
    const one = (what: string) => {
      if (have.has(what))
        say(
          `Only one motion of a block may have ${what}: the block has one.`,
          `motion.${i}`,
        )
      have.add(what)
    }
    if ('gpu' in m) return one('gpu')
    if (m.pinPx !== undefined) one('pinPx')
    if (!('steps' in m)) return
    if (m.steps.some(s => oneOf(s.target, split))) one('split text')
    const mine = m.steps.map(s =>
      moved(owner, s).map(([n, unit, k]): [Node | undefined, string] => [
        n,
        `${unit} ${WHOLE(k)}`,
      ]),
    )
    mine.forEach((of, j) => {
      const hit = of.find(([n, k]) =>
        taken.some(([o, l]) => o === n && l === k),
      )
      if (hit)
        say(
          `Two motions of this block move the ${hit[1].split(' ')[1]} of ${hit[0] === owner ? 'the block itself' : `"${hit[0]?.id}"`}, and each holds it at rest. Put the steps in one motion, or one of them on a block around it.`,
          `motion.${i}.steps.${j}.target`,
        )
    })
    taken.push(...mine.flat())
  })
}
/** Frame fields that write one property together. */
const WHOLE = (k: string) =>
  /^([xy]P|along)/.test(k) ? 'position' : k.replace(/^(scale|clip).*/, '$1')

/** A filter of the node's own: its `filter` style, a flip's blur, or a shape's shadow, blur or grain. */
function ownFilter(n: Node | undefined): boolean {
  if (!n) return false
  if (
    declsOf(n.style).some(
      d => d.filter !== undefined || (isObj(d.flip) && !!d.flip.blur),
    )
  )
    return true
  const p = n.props
  return (
    n.kind === 'shape' &&
    isObj(p) &&
    (typeof p.shadow === 'string' ||
      (typeof p.blur === 'number' && p.blur > 0) ||
      (typeof p.grain === 'number' && p.grain > 0))
  )
}

/** An animated blur writes `filter`, and its fill keeps it after the motion ends,
 * so it would replace a filter of the target's own for good. Split units are
 * spans of their own and carry no filter, and a path target blurs the path, not
 * the shape. A use's part is judged on the composed tree, where its overrides are
 * merged (`checkComposedMotions`). */
function checkBlur(owner: Node, steps: Step[], say: Say) {
  steps.forEach((s, i) => {
    if (!('blur' in s.from)) return
    const t = s.target
    if (t === 'path' || (typeof t === 'object' && t.part === 'path')) return
    if (stepTargets(owner, s).some(ownFilter))
      say(
        "A blur entrance would replace this node's own filter (its filter style, a flip's blur, or a shape's shadow, blur or grain), and it stays after the motion ends.",
        `motion.steps.${i}.from.blur`,
      )
  })
}

/** Each colour of a step is one that `style` takes, of the site's own. */
function checkColours(c: Ctx, steps: Step[], say: Say) {
  steps.forEach((s, i) => {
    for (const side of ['from', 'to'] as const)
      for (const k of ['color', 'bg'] as const) {
        const v: unknown = s[side][k]
        if (v === undefined) continue
        const colour = checkColor(v)
        const gone =
          colour === undefined
            ? undefined
            : colorStyles(colour).find(
                id => !c.styles.colors.some(x => x.id === id),
              )
        const at = `motion.steps.${i}.${side}.${k}`
        if (colour === undefined)
          say(`${k} has a value that is not allowed; it takes ${hint(k)}.`, at)
        else if (gone !== undefined)
          say(`${k} uses a colour style "${gone}" the site does not have.`, at)
      }
  })
}

/** A wipe writes `clip-path`, so it would undo a shape that the target's style cuts with it; and a colour that a gradient or a picture covers changes unseen. */
function checkCovered(owner: Node, steps: Step[], say: Say) {
  steps.forEach((s, i) => {
    const keys = Object.keys(s.from)
    const wipes = keys.some(k => k.startsWith('clip'))
    if (!wipes && !keys.includes('bg') && !keys.includes('color')) return
    const t = s.target
    if (t === 'path' || (typeof t === 'object' && t.part === 'path')) return
    for (const n of stepTargets(owner, s)) {
      const ds = declsOf(n?.style)
      const name = n === owner ? 'the block itself' : `"${n?.id}"`
      const cut = ds.some(d => d.clip === 'circle' || d.clip === 'blob')
        ? 'clip'
        : ds.some(d => d.cut)
          ? 'cut'
          : undefined
      if (wipes && cut)
        say(
          `This wipe would replace the shape that ${cut} gives ${name}. Put the wipe on a block around it.`,
          `motion.steps.${i}`,
        )
      const over = ds.some(d => d.gradient)
        ? 'gradient'
        : ds.some(d => d.bgImage)
          ? 'picture'
          : undefined
      if (keys.includes('bg') && over)
        say(
          `The ${over} of ${name} covers the colour, so nobody would see bg change.`,
          `motion.steps.${i}`,
        )
      if (keys.includes('color') && ds.some(d => d.textFill))
        say(
          `The textFill of ${name} covers the colour, so nobody would see color change.`,
          `motion.steps.${i}`,
        )
    }
  })
}

/** What a step may not do to its target, on the stored tree and again on the composed one. */
function checkPlayed(owner: Node, steps: Step[], say: Say) {
  checkTogether(owner, steps, say)
  checkAlong(owner, steps, say)
  checkBlur(owner, steps, say)
  checkCovered(owner, steps, say)
  checkFollowMotion(owner, steps, say)
  checkLoopMotion(owner, steps, say)
}

/** The nodes a step moves. Split units are spans of their own. */
const stepTargets = (owner: Node, s: Step): (Node | undefined)[] => {
  const t = s.target
  return t === 'children'
    ? (owner.children ?? [])
    : typeof t === 'object'
      ? t.part === 'children'
        ? (find(owner, t.id)?.children ?? [])
        : [find(owner, t.id)]
      : t === 'self' || t === 'path'
        ? [owner]
        : []
}

/** What a step moves: the node, its path or the kind of split member, and the frame field. */
function moved(owner: Node, s: Step): [Node | undefined, string, string][] {
  const t = s.target
  const part = typeof t === 'object' ? t.part : t
  const unit = part === 'path' || oneOf(part, split) ? part : ''
  return (
    unit && typeof t !== 'object' ? [owner] : stepTargets(owner, s)
  ).flatMap(n =>
    Object.keys(s.from).map((k): [Node | undefined, string, string] => [
      n,
      unit,
      k,
    ]),
  )
}

/** Steps that run together may not animate one property of one target: each writes the whole value. */
function checkTogether(owner: Node, steps: Step[], say: Say) {
  let taken: [Node | undefined, string][] = []
  steps.forEach((s, i) => {
    if (!s.with) taken = []
    const mine = moved(owner, s).map(
      ([n, unit, k]): [Node | undefined, string] => [
        n,
        `${unit} ${k.replace(/^(x|y|scale|clip).*/, '$1')}`,
      ],
    )
    if (mine.some(([n, k]) => taken.some(([m, j]) => m === n && j === k)))
      say(
        'This step runs together with one that animates the same property of the same target. Leave out with, or give one of them another property or target.',
        `motion.steps.${i}.with`,
      )
    taken.push(...mine)
  })
}

/** `along` writes the whole place of its target, so no other step of the motion may move it. */
function checkAlong(owner: Node, steps: Step[], say: Say) {
  const goers = steps.flatMap(s =>
    'along' in s.from ? stepTargets(owner, s) : [],
  )
  if (!goers.length) return
  steps.forEach((s, i) => {
    if (!Object.keys(s.from).some(k => /^[xy]P/.test(k))) return
    const n = stepTargets(owner, s).find(n => goers.includes(n))
    if (n)
      say(
        `along already sets where ${n === owner ? 'the block itself' : `"${n.id}"`} is. Leave the x and y fields out, or put them on a block around it.`,
        `motion.steps.${i}`,
      )
  })
}

/** The individual transform property each frame field animates. */
const FRAME_PROPS: Partial<
  Record<keyof Frame, 'translate' | 'rotate' | 'scale'>
> = {
  xPx: 'translate',
  yPx: 'translate',
  xPercent: 'translate',
  yPercent: 'translate',
  along: 'translate',
  rotateDeg: 'rotate',
  scale: 'scale',
  scaleX: 'scale',
  scaleY: 'scale',
}

/** A motion's fill keeps its last frame after it ends, so a step that animates a translate, rotate or scale a `follow` of its target
 * sets would hold that property still for good. */
function checkFollowMotion(owner: Node, steps: Step[], say: Say) {
  steps.forEach((s, i) => {
    const moved = new Set(
      [s.from, s.to].flatMap(f =>
        isObj(f)
          ? Object.keys(f).flatMap(k => FRAME_PROPS[k as keyof Frame] ?? [])
          : [],
      ),
    )
    if (!moved.size) return
    const clash = stepTargets(owner, s).some(n =>
      declsOf(n?.style).some(
        ({ follow: f }) =>
          isObj(f) &&
          ((moved.has('translate') && (f.x || f.y)) ||
            (moved.has('rotate') && f.rotate) ||
            (moved.has('scale') && f.scale)),
      ),
    )
    if (clash)
      say(
        "This step animates a translate, rotate or scale that the target's follow sets, and a motion keeps its last frame after it ends.",
        `motion.steps.${i}`,
      )
  })
}

/** What a motion step is refused with where its target (`target`) has its own loop. */
const moves = (target: string, loop: string) =>
  `This step moves ${target}, which has animate ${loop}, and a motion would replace or hold what the loop draws: put the ${loop} on a block inside it, or the motion on a block around it.`

/** What a split-unit step is refused with on a text with a shimmer (`unit`: letters, words or lines). */
const splits = (unit: string) =>
  `This step moves the ${unit} of a text with animate shimmer, which paints the letters from the block's background; ${unit} that move by themselves leave it: drop the step or the shimmer, or use a pulse.`

/** What a motion step is refused with where its target (`target`) sets an `edgeFade`, which draws with an `animation` of its own. */
const fades = (target: string) =>
  `This step moves ${target}, which has an edgeFade, and a motion would replace the animation that draws the fade: put the edgeFade on a block inside it, or the motion on a block around it.`

/** Whether a block sets an `edgeFade` on any layer. */
const fading = (n: Node | undefined) =>
  declsOf(n?.style).some(d => d.edgeFade !== undefined)

/** Whether `n` or a block below it sets an `animate` or an `edgeFade`. */
const loops = (n: Node): boolean =>
  isObj(n) &&
  (!!n.style?.base?.animate ||
    fading(n) ||
    (Array.isArray(n.children) && n.children.some(loops)))

/** A motion's `animation` replaces a loop's, and a script's step runs above it, so a step whose target has an `animate` or an `edgeFade` of its own is refused.
 * So is a split-unit step on a text with a shimmer, which paints its letters from the block's background: a unit that moves by itself leaves it and vanishes.
 * A `path` target is another element than the block, and a spin or a pulse on a text shows beside moving units. */
function checkLoopMotion(owner: Node, steps: Step[], say: Say) {
  if (!loops(owner)) return
  steps.forEach((s, i) => {
    const t = s.target
    if (t === 'path' || (typeof t === 'object' && t.part === 'path')) return
    if (
      oneOf(t, split) &&
      owner.kind === 'text' &&
      owner.style?.base?.animate === 'shimmer'
    )
      say(splits(t), `motion.steps.${i}`)
    for (const n of stepTargets(owner, s)) {
      const loop = n?.style?.base?.animate
      const name = n === owner ? 'the block itself' : `"${n?.id}"`
      if (n && loop) say(moves(name, loop), `motion.steps.${i}`)
      if (fading(n)) say(fades(name), `motion.steps.${i}`)
    }
  })
}

/** Recheck slot ancestry, visual children and effective path geometry on the bounded composition
 * after the authored trees (including component cycles) have passed. */
export function checkComposedMotions(
  c: Ctx,
  trees: Tree[],
  fonts: FontRef[],
  scheme: Look['dark'],
  composedArg?: (t: Tree) => { tree: Node; over: boolean },
): void {
  if (!trees.some(t => t.entries.some(e => e.w.motion))) return
  const components = [...c.comps.values()]
  const env = { fonts, styles: c.styles, kinds: c.kinds }
  const compose = (t: Tree) => {
    const budget = { n: 0, over: false }
    // A standalone master has the layout of a use with no settings, overrides or slot content.
    const root: Node = t.comp
      ? {
          kind: 'instance',
          component: t.comp.id,
          id: t.root.id,
          name: t.root.name,
          slot: {},
        }
      : t.root
    const tree = unrollInstances(root, components, env, budget)
    return { tree, over: budget.over }
  }
  // A local declaration never needs the header. If one does, use the very same bounded
  // composition as render; a declaration beyond a cut is not evidence of a site-wide state.
  let header: ReturnType<typeof compose> | undefined
  const composed =
    composedArg ??
    ((t: Tree) => (t === c.header ? (header ??= compose(t)) : compose(t)))
  const memo = new Map<Tree, boolean>()
  const hasMotion = (t: Tree): boolean => {
    if (!memo.has(t))
      memo.set(
        t,
        t.entries.some(
          ({ w }) =>
            w.motion !== undefined ||
            (w.kind === 'instance' &&
              hasMotion(c.compTrees.get(w.component!)!)),
        ),
      )
    return memo.get(t)!
  }
  // The parts and the uses that `unrollInstances` counts in a tree: what is over the limit by them is refused without composing it.
  const counts = new Map<Tree, { parts: number; uses: number }>()
  const count = (t: Tree) => {
    let n = counts.get(t)
    if (n) return n
    n = { parts: 0, uses: 0 }
    for (const { w } of t.entries)
      if (w.kind === 'instance') {
        const of = count(c.compTrees.get(w.component!)!)
        n.parts += of.parts
        n.uses += of.uses + 1
      } else if (t.comp) n.parts++
    counts.set(t, n)
    return n
  }
  for (const t of trees) {
    if (!hasMotion(t)) continue
    const before = c.out.length
    const { parts, uses } = count(t)
    const { tree: whole, over } =
      Math.max(parts, uses) > MAX_NODES
        ? { tree: t.root, over: true }
        : composed(t)
    // the compiler reads each `has` entry merged into the base layer, so what is visible here is read so too
    const tree = resolveHas(whole)
    if (over) {
      add(
        c,
        t.root,
        'The composed tree is too large or deep to check its motion targets.',
        'motion',
        'RESOURCE_LIMIT_EXCEEDED',
      )
      c.site?.own?.(c.out, before, t.origRoot ?? t.root)
      continue
    }
    const authored = new Map(t.entries.map(e => [e.w.id, e.w]))
    const lookup: Lookup = (scope, name) => {
      const local = stateIn(c, t, scope, name, [])
      if (local || (t.which !== 'page' && t.which !== 'footer') || !c.header)
        return local
      const h = composed(c.header)
      // The site wrapper reads only the returned root, including any declarations which survived a cut.
      const site = stateIn(c, t, null, name, h.tree.state ?? [])
      return site ?? (h.over ? 'cut' : undefined)
    }
    const scopes: StateScope[] = []
    let pinView: Map<string, Node> | undefined
    let painted: ReturnType<typeof paintedStrokes> | undefined
    let gpuProblems: Map<Node, string> | undefined
    walk(tree, (w, _parent, depth) => {
      const scope = (scopes[depth] = { w, parent: scopes[depth - 1] ?? null })
      const motions = motionsOf(w)
      const put = (message: string, path: string, code?: Code) =>
        addComposed(c, t, authored, tree, w, message, path, code)
      // a use's override or own motion can bring together what no stored node holds; a stored clash is reported once
      const unique = (say: Say) => (message: string, path: string) => {
        const n = c.out.length
        say(message, path)
        const p = c.out[n]!
        if (
          c.out.findIndex(
            x =>
              x.nodeId === p.nodeId &&
              x.path === p.path &&
              x.message === p.message,
          ) < n
        )
          c.out.pop()
      }
      if (motions.length > 1) checkBeside(w, motions, unique(put))
      for (const [i, m] of motions.entries()) {
        const say = (message: string, path: string, code?: Code) =>
          put(message, Array.isArray(w.motion) ? inList(path, i) : path, code)
        if ('gpu' in m) {
          const issue = (gpuProblems ??= gpuOwnerProblems(tree, scheme)).get(w)
          if (issue) say(issue, 'motion.gpu')
          continue
        }
        const cutHeader = (path: string) =>
          say(
            'The header is too large or deep to establish this motion state.',
            path,
            'RESOURCE_LIMIT_EXCEEDED',
          )
        if (typeof m.trigger === 'object') {
          const st = lookup(scope, m.trigger.state)
          if (st === 'cut') cutHeader('motion.trigger.state')
          else if (!st)
            say(
              'This node does not have a state with that name in scope.',
              'motion.trigger.state',
            )
          else if (!st.values.includes(m.trigger.is))
            say(
              'This is not a value of the declared state.',
              'motion.trigger.is',
            )
        }
        if (m.pinPx !== undefined) {
          // The live compiler infers order/wrapping after it drops samples. Keep the
          // authored scopes and repeat indices, but read layout from the possible live nodes.
          if (!pinView) {
            const live = new Map<string, Node>()
            walk(dropSamples(tree, 'before-data'), n => void live.set(n.id, n))
            pinView = live
          }
          const pin = canPin(c, scope, lookup, scheme, pinView.get(w.id) ?? w)
          if (pin === 'cut') cutHeader('motion.pinPx')
          else if (!pin)
            say(
              'Pinning needs a container with one visual child.',
              'motion.pinPx',
            )
        }
        if ('steps' in m) {
          checkTargets(
            w,
            m.steps,
            say,
            () => (painted ??= paintedStrokes(tree)),
          )
          checkPlayed(w, m.steps, unique(say))
        }
      }
    })
    c.site?.own?.(c.out, before, t.origRoot ?? t.root)
  }
}

/** A block under the linked block `w` whose hover motion runs on the motion script (tier 2) cannot play from the link's keyboard focus (compile/motion.ts): said at the link. Asked of the composed tree, whose effects carry their checked steps. */
export function linkedHover(c: Ctx, w: Node, say: Say): void {
  const first = (n: Node): Node | undefined => {
    for (const k of n.children ?? []) {
      if (
        stepMotions(k).some(
          m =>
            m.trigger === 'hover' &&
            'steps' in m &&
            Array.isArray(m.steps) &&
            m.steps.length &&
            motionTier(
              m,
              'effect' in m && typeof m.effect === 'string'
                ? c.reg.effect(m.effect)?.tier
                : undefined,
              m.steps,
            ) === 2,
        )
      )
        return k
      const deeper = first(k)
      if (deeper) return deeper
    }
  }
  const hit = first(w)
  if (hit) say(hoverOnScript(hit.id), 'props.link')
}

/**
 * The document with the steps of its registered effects written out. Only this private composition/render view has them: the authored entries are kept for
 * diagnostics, and the original document for plug-in rules and callers.
 */
export function withEffects(
  c: Ctx,
  trees: Tree[],
  doc: SiteDocument,
): SiteDocument {
  if (!c.effects.size) return doc
  const project = (w: Node): Node => {
    const motion = c.effects.get(w)
    const children = w.children?.map(project)
    if (!motion && !children?.some((n, i) => n !== w.children![i])) return w
    return { ...w, ...(motion && { motion }), ...(children && { children }) }
  }
  const roots = new Map(trees.map(t => [t.root, project(t.root)]))
  for (const t of trees) t.root = roots.get(t.root)!
  doc = {
    ...doc,
    header: roots.get(doc.header)!,
    footer: roots.get(doc.footer)!,
    pages: doc.pages.map(p => ({ ...p, root: roots.get(p.root)! })),
    components: doc.components.map(comp => ({
      ...comp,
      root: roots.get(comp.root)!,
    })),
  }
  c.comps = new Map(doc.components.map(comp => [comp.id, comp]))
  return doc
}
