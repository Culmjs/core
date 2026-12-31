import { searchOf } from './search.ts'
import {
  split,
  type GpuMotion,
  type Motion,
  type Step,
  type StepMotion,
} from './motion.ts'
import type { Component, FreeSlot, Kind, Node, Run, Slot } from './types.ts'
import { isObj, oneOf } from './rules.ts'
import { TOOL_TARGETS, toolWord } from './listTools.ts'
import { runLists } from './whenProps.ts'

const s = (w: Node) => w.slot as FreeSlot

type At = { x: number; y: number }

/** Splits children into runs along one axis wherever nothing crosses the gap. */
export function runs(ws: Node[], at: 'x' | 'y', size: 'w' | 'h'): Node[][] {
  const out: Node[][] = []
  let end = -Infinity
  for (const p of [...ws].sort((a, b) => s(a)[at] - s(b)[at])) {
    if (!out.length || s(p)[at] >= end) out.push([])
    out[out.length - 1].push(p)
    end = Math.max(end, s(p)[at] + s(p)[size])
  }
  return out
}

/** Reading order for a Free area's children: an XY cut, so a left column reads before a photo on the right. */
export function groupOrder(children: Node[]): Node[] {
  if (children.length < 2) return children
  for (const [at, size] of [
    ['y', 'h'],
    ['x', 'w'],
  ] as const) {
    const parts = runs(children, at, size)
    if (parts.length > 1) return parts.flatMap(groupOrder)
  }
  return [...children].sort((a, b) => s(a).y - s(b).y || s(a).x - s(b).x)
}

/** The compiler and an editor's reading-order view share Free's spatial ordering. */
export const orderedChildren = (w: Node): Node[] =>
  w.kind === 'free' ? groupOrder(w.children ?? []) : (w.children ?? [])

export function walk(
  root: Node,
  fn: (w: Node, parent: Node | null, depth: number) => void,
): void {
  const go = (w: Node, p: Node | null, d: number) => {
    fn(w, p, d)
    for (const c of w.children ?? []) go(c, w, d + 1)
  }
  go(root, null, 0)
}

export function find(root: Node, id: string): Node | undefined {
  let hit: Node | undefined
  walk(root, w => {
    if (!hit && w.id === id) hit = w
  })
  return hit
}

/** The closest block root supplies the local namespace of an inserted look. */
export function walkBlocks(
  root: Node,
  fn: (w: Node, namespace?: string) => void,
  inherited?: string,
) {
  const visit = (w: Node, ns?: string) => {
    if (w.origin) ns = w.id
    fn(w, ns)
    w.children?.forEach(child => visit(child, ns))
  }
  visit(root, inherited)
}

export function parentOf(root: Node, id: string): Node | undefined {
  let hit: Node | undefined
  walk(root, (w, p) => {
    if (!hit && p && w.id === id) hit = p
  })
  return hit
}

export function count(root: Node): number {
  let n = 0
  walk(root, () => n++)
  return n
}

/** The tree with `next` in place of its node `at`. Only the nodes on the way to it are new: the others are those of `root`, which is not touched. */
function swap(root: Node, at: Node, next: Node): Node | undefined {
  if (root === at) return next
  for (const [i, c] of (root.children ?? []).entries()) {
    const kid = swap(c, at, next)
    if (kid) return { ...root, children: root.children!.with(i, kid) }
  }
  return undefined
}
/** The tree with other children in its node `p`. */
const within = (root: Node, p: Node, children: Node[]): Node =>
  swap(root, p, { ...p, children })!

export const replace = (root: Node, id: string, w: Node): Node => {
  if (root.id === id) return structuredClone(w)
  const p = parentOf(root, id)!
  const i = p.children!.findIndex(x => x.id === id)
  return within(root, p, p.children!.with(i, structuredClone(w)))
}

export const remove = (root: Node, id: string): Node => {
  const p = parentOf(root, id)
  return p
    ? within(
        root,
        p,
        p.children!.filter(x => x.id !== id),
      )
    : root
}

const put = (root: Node, parentId: string, index: number, w: Node): Node => {
  const p = find(root, parentId)!
  return within(root, p, (p.children ?? []).toSpliced(index, 0, w))
}

export const insert = (
  root: Node,
  parentId: string,
  index: number,
  w: Node,
): Node => put(root, parentId, index, structuredClone(w))

export function move(
  root: Node,
  id: string,
  parentId: string,
  index: number,
  at?: At,
): Node {
  const w = find(root, id)!
  const parent = find(root, parentId)!
  // A reorder inside one parent (no `at`) keeps the slot; compared before the node leaves.
  const same = at === undefined && parentOf(root, id)?.id === parentId
  const moved = {
    ...structuredClone(w),
    slot: same
      ? structuredClone(w.slot)
      : at
        ? slotFor(parent.kind, w, at)
        : slotIn(parent.kind, w),
  }
  // Index counts positions after the node leaves its old place.
  return put(remove(root, id), parentId, index, moved)
}

const FLOW = ['grow', 'basis', 'align']
/** The keys of a slot each kind of parent takes; every other kind takes none. */
export const SLOT_KEYS: Record<string, string[] | undefined> = {
  free: ['x', 'y', 'w', 'h', 'z', 'tablet', 'phone'],
  row: FLOW,
  column: FLOW,
  list: FLOW,
  form: FLOW,
  grid: ['cols', 'rows'],
}
/** The slot of `w` under a parent of this kind: the usual one, with what `w` has that means the same there. */
export const slotIn = (parentKind: Kind, w: Node): Slot => ({
  ...slotFor(parentKind, w),
  ...Object.fromEntries(
    Object.entries(w.slot).filter(([k]) => SLOT_KEYS[parentKind]?.includes(k)),
  ),
})

export function slotFor(parentKind: Kind, w: Node, at?: At): Slot {
  switch (parentKind) {
    case 'free': {
      const cur = (w.slot as { w?: number }).w
      return { x: at?.x ?? 0, y: at?.y ?? 0, w: cur ?? 6, h: 4, z: 0 }
    }
    case 'row':
    case 'column':
      return { grow: 0, align: 'stretch' }
    case 'grid':
      return { cols: 1, rows: 1 }
    default:
      return {}
  }
}

/** A table repeats its last row; other repeats copy the first child. */
export const templateIndex = (w: Node): number =>
  w.kind === 'table' ? (w.children?.length ?? 0) - 1 : 0

/** Whether a block's children are drawn as list items: a list's, and those of a grid that repeats. */
export const drawsItems = (w: Node): boolean =>
  w.kind === 'list' ||
  (w.kind === 'grid' && (w.repeat !== undefined || w.repeated !== undefined))

/** A copy of plain JSON that shares nothing, not even an object `v` holds twice, and leaves undefined values out as JSON does. */
export function copyJson<T>(v: T): T {
  if (typeof v !== 'object' || v === null) return v
  if (Array.isArray(v)) return v.map(copyJson) as T
  const out: Record<string, unknown> = {}
  for (const [k, x] of Object.entries(v)) {
    if (x === undefined) continue
    // a plain write of this name would set the prototype
    if (k === '__proto__')
      Object.defineProperty(out, k, {
        value: copyJson(x),
        enumerable: true,
        configurable: true,
        writable: true,
      })
    else out[k] = copyJson(x)
  }
  return out as T
}

/** Names every descendant `<rootId>.<localId>`, gives the root `rootId`, and rewrites internal references. */
export function blockIds(rootId: string, w: Node): Node {
  // Not structuredClone: it keeps a style object that several nodes share as one object, so a hide switch written through
  // one node would hide them all. Nodes are plain JSON.
  const copy = copyJson(w)
  const local = new Map<string, string>([[w.id, rootId]])
  walk(copy, (x, p) => {
    if (p) local.set(x.id, `${rootId}.${x.id}`)
  })
  walk(copy, (x, p) => {
    x.id = p ? local.get(x.id)! : rootId
    retarget(x, local)
  })
  return copy
}

/** "title.props.level" -> the block's `title` node and the path ["props", "level"]; "$root.showIf" -> the block's own root. null if it isn't under the root. */
export function localTarget(
  blockRoot: Node,
  target: string,
): { node: Node; path: string[] } | null {
  const [local, ...path] = target.split('.')
  const node =
    local === '$root' ? blockRoot : find(blockRoot, `${blockRoot.id}.${local}`)
  return node ? { node, path } : null
}

/** The actions that name a node by id. A list tool's own word (`copy: "address"`, `progress: "page"`) names none. */
export const TARGET_KEYS = [
  'scrollTo',
  'open',
  'close',
  'play',
  'pause',
  ...TOOL_TARGETS,
] as const
const named = (o: Record<string, unknown>, k: string) =>
  typeof o[k] === 'string' && !toolWord(k, o[k])
/** The block a trigger's action points at, if it points at one. */
export const targetOf = (d: unknown): string | undefined => {
  const o = (d ?? {}) as Record<string, unknown>
  const k = TARGET_KEYS.find(x => named(o, x))
  return k ? (o[k] as string) : undefined
}

/** The motions of a node: one, or its list. What is no object is left out, so a tree that was not checked can be read too. */
export const motionsOf = (w: { motion?: unknown }): Motion[] =>
  (Array.isArray(w.motion) ? w.motion : [w.motion]).filter(isObj) as Motion[]

/** The motions with steps, and the shader, of a checked node. */
export const stepMotions = (w: { motion?: unknown }): StepMotion[] =>
  motionsOf(w).filter((m): m is StepMotion => !('gpu' in m))
/** Whether a motion of the node splits its text into lines, words or letters. */
export const splitsText = (w: { motion?: unknown }): boolean =>
  stepMotions(w).some(
    m => 'steps' in m && m.steps.some(s => oneOf(s.target, split)),
  )
export const gpuMotion = (w: { motion?: unknown }): GpuMotion | undefined =>
  motionsOf(w).find((m): m is GpuMotion => 'gpu' in m)

/** The same form, one or a list, with each motion replaced. */
export const mapMotions = (
  m: Motion | Motion[],
  f: (m: Motion) => Motion,
): Motion | Motion[] => (Array.isArray(m) ? m.map(f) : f(m))

/** Points internal references (`props.opens`, `props.labelledBy`, a state's `follows`, `#id` links, trigger actions, and motion targets) at new ids, and those a use gives its parts in `set` and `overrides`. */
export function retarget(w: Node, ids: ReadonlyMap<string, string>): void {
  const swapHash = (v: unknown) => {
    if (isObj(v) && typeof v.url === 'string' && v.url.startsWith('#')) {
      const target = v.url.slice(1)
      // `#top` is HTML's reserved "top of the document", whatever the block names its nodes
      if (target !== 'top' && ids.has(target)) v.url = `#${ids.get(target)!}`
    }
  }
  if (w.props) {
    for (const k of ['opens', 'labelledBy'] as const) {
      const cur = w.props[k]
      if (typeof cur === 'string' && ids.has(cur)) w.props[k] = ids.get(cur)!
    }
    // the field a search list reads
    const search = searchOf(w)
    if (search && ids.has(search.field))
      w.props.search = { ...search, field: ids.get(search.field)! }
    swapHash(w.props.link)
    swapHash(w.props.viewAll)
  }
  // a list of states is shared between copies, so the one that points elsewhere is a new one
  if (
    Array.isArray(w.state) &&
    w.state.some(s => ids.has(s?.follows as string))
  )
    w.state = w.state.map(s =>
      ids.has(s?.follows as string)
        ? { ...s, follows: ids.get(s.follows!)! }
        : s,
    )
  for (const [, runs] of runLists(w))
    for (const r of runs)
      if (isObj(r)) {
        if ('link' in r) swapHash(r.link)
        // the list a count reads
        const b: unknown = (r as Run).bind
        if (isObj(b) && typeof b.list === 'string' && ids.has(b.list))
          (r as Run).bind = { ...b, list: ids.get(b.list) } as never
      }
  for (const t of Array.isArray(w.on) ? w.on : []) {
    const d = t?.do as Record<string, unknown> | undefined
    for (const k of TARGET_KEYS)
      if (d && named(d, k) && ids.has(d[k] as string))
        d[k] = ids.get(d[k] as string)
    if (d) swapHash(d.goTo)
    // a live node a trigger reloads
    if (d && typeof d.load === 'string' && ids.has(d.load))
      d.load = ids.get(d.load)
  }
  // a text in `set` may be words: `insertBlock` follows the ones its piece hands to a target
  if (isObj(w.set)) Object.values(w.set).forEach(swapHash)
  if (isObj(w.overrides))
    for (const o of Object.values(w.overrides))
      if (isObj(o)) retarget(o as unknown as Node, ids)
  for (const m of stepMotions(w))
    if ('steps' in m && Array.isArray(m.steps))
      for (const step of m.steps) {
        const t = step?.target
        if (t && typeof t === 'object' && ids.has(t.id)) t.id = ids.get(t.id)!
        if (step?.path && ids.has(step.path)) step.path = ids.get(step.path)!
      }
}

/** The ids a step names, each with where it stands in the step. */
export function stepRefs(s: Step): [id: string, at: string[]][] {
  const t: unknown = s.target
  return [
    ...(isObj(t) && typeof t.id === 'string'
      ? [[t.id, ['target', 'id']] as [string, string[]]]
      : []),
    ...(typeof s.path === 'string'
      ? [[s.path, ['path']] as [string, string[]]]
      : []),
  ]
}

export function refsTo(root: Node, id: string): Node[] {
  const out: Node[] = []
  walk(root, w => {
    if (
      w.props?.opens === id ||
      w.props?.labelledBy === id ||
      searchOf(w)?.field === id ||
      (Array.isArray(w.state) && w.state.some(s => s?.follows === id)) ||
      (Array.isArray(w.on) && w.on.some(t => targetOf(t?.do) === id))
    )
      out.push(w)
  })
  return out
}

/**
 * A part of a component: a plain part id, or `<nestedInstanceId>.<partId>` through the component nested there.
 * Save and render both resolve overrides with this, so what one accepts the other applies. Cycles stop it; there is no depth cap.
 */
export function resolvePart(
  components: ReadonlyMap<string, Component>,
  c: Component,
  id: string,
): Node | undefined {
  const seen = new Set<string>()
  for (;;) {
    seen.add(c.id)
    const i = id.indexOf('.'),
      x = find(c.root, i < 0 ? id : id.slice(0, i))
    if (i < 0 || !x) return x
    const inner =
      x.kind === 'instance' ? components.get(x.component as string) : undefined
    if (!inner || seen.has(inner.id)) return undefined
    c = inner
    id = id.slice(i + 1)
  }
}
