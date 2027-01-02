import { find, walk } from '../document/index.ts'
import { resolveHas } from '../document/has.ts'
import { isObj } from '../document/rules.ts'
import { blockIds, localTarget } from '../document/tree.ts'
import { touched } from '../document/samples.ts'
import type { Node, Problem, PropValue, Run } from '../document/index.ts'
import {
  applyAction,
  dig,
  equal,
  paths,
  PROTO_KEYS,
  partsOf,
  readAction,
  UNSAFE_FIELDS,
} from './actions.ts'
import type { Action, SetAction } from './actions.ts'
import type { Registry } from './registry.ts'

export type SettingType =
  | 'number'
  | 'switch'
  | 'select'
  | 'text'
  | 'textarea'
  | 'color'
  | 'link'
  | 'asset'

export type Setting = {
  key: string
  label: string
  type: SettingType
  min?: number
  max?: number
  options?: { label: string; value: string }[]
  invert?: boolean
  /** Exactly one of `actions` and `fn`. */
  actions?: Action[]
  fn?: string
}

export type SettingFn = {
  read(root: Node): PropValue | undefined
  apply(root: Node, value: PropValue): Node
}

export type BlockLook = {
  id: string
  name: string
  tree: Node
  /** Local ids of nodes below the root that may be absent: `insertBlock` leaves them out, and a `choose` option's `parts` puts them in or takes them out. The tree stays the whole look, the source each part is copied from. */
  optional?: string[]
}

export type BlockDef = {
  id: string
  version: number
  name: string
  category: string
  looks: BlockLook[]
  settings: Setting[]
  /** A short note for a person or an agent on when to use the block; at most 500 characters (UTF-16 code units, as `String.length` counts them). */
  guide?: string
  onInsert?: (lookId: string) => Node
}

export type TreeResult =
  { ok: true; root: Node } | { ok: false; problems: Problem[] }

const fail = (
  code: Problem['code'],
  message: string,
  more: Partial<Problem> = {},
): TreeResult => ({ ok: false, problems: [{ code, message, ...more }] })

/** The first node of a look's tree that lacks a field only the operation `add` fills in, and what it lacks; undefined when every node is whole. */
export function treeLacks(n: unknown, at = 'tree'): string | undefined {
  if (!isObj(n)) return `${at} is not a node`
  const lacks = (['id', 'kind', 'name', 'slot'] as const).filter(k =>
    k === 'slot' ? !isObj(n[k]) : typeof n[k] !== 'string',
  )
  if (lacks.length) return `${at} has no ${lacks.join(', ')}`
  if (n.children === undefined) return undefined
  if (!Array.isArray(n.children)) return `${at}.children is not a list`
  for (const [i, c] of n.children.entries()) {
    const why = treeLacks(c, `${at}.children.${i}`)
    if (why) return why
  }
}
export const TREE_NEEDS =
  'Give every node of a look an id, a kind, a name and a slot ({} when its parent decides the place).'

export function insertBlock(
  registry: Registry,
  blockId: string,
  lookId: string,
  rootId: string,
): TreeResult {
  const block = registry.block(blockId)
  if (!block)
    return fail('UNKNOWN_BLOCK', `No block "${blockId}".`, {
      allowed: registry.blocks().map(b => b.id),
    })
  const look = block.looks.find(l => l.id === lookId)
  if (!look)
    return fail(
      'UNKNOWN_BLOCK',
      `Block "${blockId}" has no look "${lookId}".`,
      {
        allowed: block.looks.map(l => l.id),
      },
    )
  const whole = block.onInsert ? block.onInsert(lookId) : look.tree
  // `use` has checked the look's own tree; one from `onInsert` is first seen here
  const lacks = block.onInsert && treeLacks(whole)
  if (lacks)
    return fail(
      'INVALID_NODE',
      `Block "${blockId}" gives a tree in which ${lacks}. ${TREE_NEEDS}`,
    )
  const tree = look.optional?.length ? without(whole, look.optional) : whole
  const root = blockIds(rootId, tree)
  // `onInsert` is the plug-in's code: only a site accepts a finding
  walk(root, n => void delete n.accept)
  return {
    ok: true,
    root: {
      ...root,
      origin: { block: block.id, version: block.version, look: lookId },
    },
  }
}

/** A copy of `tree` with the nodes of these ids, and what is below them, left out. */
function without(tree: Node, ids: Iterable<string>): Node {
  const gone = new Set(ids)
  const cut = (n: Node): Node => ({
    ...n,
    ...(n.children && {
      children: n.children.filter(c => !gone.has(c.id)).map(cut),
    }),
  })
  return cut(tree)
}

/**
 * The tree with each of the `named` optional parts of `look` put in (when in `present`) or taken out. A part goes where the look has it: after the nearest earlier sibling that is there, or first.
 * A part's own copy leaves out the optional parts below it; a part whose parent is not there waits until the parent is.
 */
function setParts(
  root: Node,
  look: BlockLook,
  named: ReadonlySet<string>,
  present: ReadonlySet<string>,
): Node {
  const out: Node = JSON.parse(JSON.stringify(root))
  const whole = blockIds(root.id, look.tree)
  const prefix = `${root.id}.`
  const optional = (look.optional ?? []).map(p => prefix + p)
  walk(whole, (n, parent) => {
    const name = n.id.slice(prefix.length)
    if (!parent || !named.has(name)) return
    const into = find(out, parent.id)
    const there = find(out, n.id)
    if (!present.has(name)) {
      if (there && into?.children)
        into.children = into.children.filter(c => c.id !== n.id)
      return
    }
    if (there || !into) return
    const before = parent.children!.slice(0, parent.children!.indexOf(n))
    const after = (into.children ?? []).findLastIndex(c =>
      before.some(b => b.id === c.id),
    )
    ;(into.children ??= []).splice(
      after + 1,
      0,
      without(
        n,
        optional.filter(o => o !== n.id),
      ),
    )
  })
  return out
}

const runsText = (v: Run[]) =>
  v.map(r => (r.br ? '\n' : (r.text ?? ''))).join('')

function readOne(
  registry: Registry,
  root: Node,
  s: Setting,
): PropValue | undefined {
  if (s.fn) return registry.settingFn(s.fn)?.read(root)
  const actions = s.actions ?? []
  let v: unknown
  for (const a of actions) if ((v = readAction(root, a)) !== undefined) break
  if (Array.isArray(v) && (s.type === 'text' || s.type === 'textarea'))
    v = runsText(v as Run[])
  // A node that exists but has no value yet still has a reading: a shown switch, a select on "".
  const exists = actions.some(
    a => a.do === 'set' && paths(a.path).some(p => localTarget(root, p)),
  )
  if (s.type === 'switch' && (v !== undefined || exists))
    return !!v !== !!s.invert
  if (s.type === 'select' && v === undefined && exists) return ''
  return v as PropValue | undefined
}

/** Each setting's current value; a setting whose parts this look lacks is left out. */
export function readSettings(
  registry: Registry,
  root: Node,
): Record<string, PropValue | undefined> {
  const block = root.origin && registry.block(root.origin.block)
  const out: Record<string, PropValue | undefined> = {}
  for (const s of block ? block.settings : []) {
    if (PROTO_KEYS.has(s.key)) continue
    const v = readOne(registry, root, s)
    if (v !== undefined) out[s.key] = v
  }
  return out
}

const typeOk = (s: Setting, v: PropValue): boolean =>
  s.type === 'number'
    ? typeof v === 'number' && Number.isFinite(v)
    : s.type === 'switch'
      ? typeof v === 'boolean'
      : s.type === 'select'
        ? typeof v === 'string' && !!s.options?.some(o => o.value === v)
        : s.type === 'link'
          ? typeof v === 'string' ||
            (typeof v === 'object' && v !== null && !Array.isArray(v))
          : typeof v === 'string'

/** A plain string as text runs, each line break a `{ br: true }` run. */
const runsFrom = (text: string): Run[] =>
  text
    .split('\n')
    .flatMap((line, i) => [
      ...(i ? [{ br: true as const }] : []),
      { text: line },
    ])

export function applySetting(
  registry: Registry,
  root: Node,
  key: string,
  value: PropValue,
): TreeResult {
  const nodeId = root.id
  if (!root.origin)
    return fail('INVALID_NODE', 'This node is not a block.', { nodeId })
  const block = registry.block(root.origin.block)
  if (!block)
    return fail('UNKNOWN_BLOCK', `No block "${root.origin.block}".`, {
      nodeId,
      allowed: registry.blocks().map(b => b.id),
    })
  const s = block.settings.find(x => x.key === key)
  if (!s)
    return fail(
      'INVALID_NODE',
      `Block "${block.id}" has no setting "${key}".`,
      {
        nodeId,
        allowed: block.settings.map(x => x.key),
      },
    )
  if (!typeOk(s, value))
    return fail(
      'INVALID_NODE',
      `Setting "${key}" of block "${block.id}" does not accept this value: it takes a ${s.type}.`,
      {
        nodeId,
        path: key,
        ...(s.type === 'select' && { allowed: s.options?.map(o => o.value) }),
      },
    )
  if (!s.fn === !s.actions)
    return fail(
      'INVALID_NODE',
      `Setting "${key}" needs exactly one of actions and fn.`,
      { nodeId },
    )
  const fn = s.fn ? registry.settingFn(s.fn) : undefined
  if (s.fn && !fn)
    return fail(
      'INVALID_NODE',
      `Setting function "${s.fn}" is not registered.`,
      { nodeId },
    )

  const sets = (s.actions ?? []).flatMap(a =>
    a.do === 'set' ? paths(a.path) : [],
  )
  // `plain` is the setting's value after clamping and inversion; only `set` takes it as runs.
  let plain: PropValue = value
  if (typeof plain === 'number')
    plain = Math.round(
      Math.min(s.max ?? Infinity, Math.max(s.min ?? -Infinity, plain)),
    )
  else if (s.type === 'switch') plain = !!plain !== !!s.invert
  let runs = plain
  if (s.type === 'textarea') runs = runsFrom(plain as string)
  else if (typeof plain === 'string' && sets.some(p => p.endsWith('.runs')))
    runs = [{ text: plain }]

  let next: Node
  // What the words are compared with: the tree before the actions write, with the parts the setting put in.
  let before = root
  if (fn)
    try {
      next = fn.apply(JSON.parse(JSON.stringify(root)), runs)
    } catch (e) {
      // plug-in code: its words are cut, and what failed is named
      return fail(
        'INVALID_NODE',
        `The plug-in "${registry.pluginOf(block.id) ?? '?'}" failed on setting "${key}" of block "${block.id}" (its setting function "${s.fn}"): ${String(e instanceof Error ? e.message : e).slice(0, 200)}`,
        { nodeId, path: key },
      )
    }
  else {
    const siblings = { ...readSettings(registry, root), [key]: value }
    next = root
    // Parts first, so a write of this same call can fill a part that was just put in.
    const look = block.looks.find(l => l.id === root.origin!.look)
    for (const a of s.actions!) {
      const parts = look && a.do === 'choose' ? partsOf(a, plain) : undefined
      if (parts) next = setParts(next, look!, parts.named, parts.present)
    }
    before = next
    for (const a of s.actions!)
      next = applyAction(next, a, a.do === 'set' ? runs : plain, siblings)
  }
  // Changing the words of a text is writing in it, whichever action wrote them: a sample becomes the owner's (`sample: false`) and the block's own wording (`chrome`) becomes theirs.
  // Nor does a setting accept a finding: what the site accepted stays, and nothing is added.
  walk(next, n => {
    const was = find(before, n.id)
    if (was?.accept) n.accept = was.accept
    else delete n.accept
    if (
      was &&
      n.props &&
      JSON.stringify(was.props?.runs) !== JSON.stringify(n.props.runs)
    )
      n.props = touched(n.props)
  })
  return { ok: true, root: next }
}

/** A setting target path safe to drop during `isAsInserted`: no prototype/identity fields and no wholesale `style`/`props`/`children`/`repeat` wipes. */
const safeDropPath = (path: string[]): boolean =>
  path.length > 0 &&
  !path.some(k => UNSAFE_FIELDS.has(k)) &&
  path[0] !== 'children' &&
  !(path[0] === 'props' && path.length < 2) &&
  !(path[0] === 'style' && path.length < 3) &&
  !(path[0] === 'repeat' && path.length < 2)

/** Deletes the value at a setting path from a copy of the tree, with the sample marks the setting's write leaves on its node. */
function dropPath(root: Node, target: string): void {
  const hit = localTarget(root, target)
  // a path through an object's prototype would delete from every object of the process; wholesale container wipes would hide arbitrary edits
  if (!hit || !safeDropPath(hit.path)) return
  let o: Record<string, unknown> = hit.node as unknown as Record<
    string,
    unknown
  >
  for (const k of hit.path.slice(0, -1)) {
    if (!Object.hasOwn(o, k)) return
    const next = o[k]
    if (next === null || typeof next !== 'object') return
    o = next as Record<string, unknown>
  }
  const last = hit.path.at(-1)!
  if (Object.hasOwn(o, last)) delete o[last]
  if (hit.path[0] === 'props' && hit.node.props) {
    delete hit.node.props.sample
    delete hit.node.props.chrome
  }
}

const plainRuns = (v: unknown): boolean =>
  Array.isArray(v) &&
  v.every(
    r =>
      isObj(r) &&
      Object.keys(r).length === 1 &&
      (typeof r.text === 'string' || r.br === true),
  )

const scalarOk = (s: Setting, v: unknown): boolean => {
  if (s.type === 'number')
    return (
      typeof v === 'number' &&
      Number.isFinite(v) &&
      (s.min === undefined || v >= s.min) &&
      (s.max === undefined || v <= s.max)
    )
  if (s.type === 'switch') return typeof v === 'boolean'
  if (s.type === 'select')
    return typeof v === 'string' && !!s.options?.some(o => o.value === v)
  if (s.type === 'link') return typeof v === 'string' || isObj(v)
  return typeof v === 'string'
}

/** Whether `v` at `target` could have come from `applySetting` for `s`/`act` (or still equals the fresh shipped `orig`). */
function setValueOk(
  s: Setting,
  act: SetAction,
  target: string,
  v: unknown,
  orig: unknown,
): boolean {
  if (equal(v, orig)) return true
  if (v === undefined)
    return (
      !!act.unsetWhenEmpty &&
      (s.type !== 'select' || !!s.options?.some(o => o.value === ''))
    )
  if (s.type === 'number') {
    const n = act.as
      ? isObj(v) && Object.keys(v).length === 2 && v.unit === act.as.unit
        ? v.n
        : undefined
      : v
    return scalarOk(s, n)
  }
  if (s.type === 'select' && target.endsWith('.runs')) {
    const raw =
      Array.isArray(v) &&
      v.length === 1 &&
      isObj(v[0]) &&
      Object.keys(v[0]).length === 1 &&
      typeof v[0].text === 'string'
        ? v[0].text
        : undefined
    return scalarOk(s, raw)
  }
  if (s.type === 'textarea') return plainRuns(v) || typeof v === 'string'
  if (s.type === 'text' && target.endsWith('.runs')) return plainRuns(v)
  return scalarOk(s, v)
}

/**
 * The fresh copy `made` with what each setting function makes of the value it reads in `root`, so only a change by hand is left to differ.
 * With `same`, a setting that reads alike in both is made too: one put back to its default may have left the default written out.
 * shortcut: one pass in the order of the block's settings, so a function that draws from the value of a later setting, or of one made with `actions`, still differs; seed those values first when a block needs it; `same` makes all such settings or none, so of two that write their default out only one may be put back; try them one by one when a block needs it
 */
function withFnSettings(
  registry: Registry,
  block: BlockDef,
  made: Node,
  root: Node,
  same: boolean,
): Node {
  for (const s of block.settings) {
    if (!s.fn) continue
    try {
      const v = readOne(registry, root, s)
      if (v === undefined) continue
      if (!same && equal(v, readOne(registry, made, s))) continue
      const next = applySetting(registry, made, s.key, v)
      if (next.ok) made = next.root
    } catch {
      // plug-in code that fails, or gives no node, says nothing about the block
    }
  }
  return made
}

/**
 * Whether a block's root is still as `insertBlock` made it: the same look as a fresh expansion of its origin, except for what its settings write, for nodes the block inserted removed or hidden, and for optional parts of its look it holds (a part is compared with the look's copy; any other node added, or any style changed, is false)
 * (the site name, a note, labels, links, shown switches). False when the origin's version is not the block's version, because the old default is not held.
 * `root` is read as the page is drawn from it (its `has` entries merged), so `parent` is the node it sits in, as that tree holds it: the fresh copy is resolved in the same place.
 */
export function isAsInserted(
  registry: Registry,
  root: Node,
  parent: Node | null = null,
): boolean {
  const o = root.origin
  const block = o && registry.block(o.block)
  if (!o || !block || block.version !== o.version) return false
  const fresh = insertBlock(registry, o.block, o.look, root.id)
  if (!fresh.ok) return false
  // An optional part the block holds is compared with the look's own copy of it.
  const look = block.looks.find(l => l.id === o.look)
  const here = (look?.optional ?? []).filter(p => find(root, `${root.id}.${p}`))
  const made = look?.optional?.length
    ? setParts(fresh.root, look, new Set(look.optional), new Set(here))
    : fresh.root
  // most blocks are as the plain copy, and a function may read a part removed by hand as another value: it is asked only when they differ
  if (sameBlock(block, root, made, parent)) return true
  return [false, true].some(same => {
    try {
      const set = withFnSettings(registry, block, made, root, same)
      return set !== made && sameBlock(block, root, set, parent)
    } catch {
      // what plug-in code gave is no tree of nodes
      return false
    }
  })
}

/** Whether `root` is the copy `asMade`, except for what `isAsInserted` lets differ. */
function sameBlock(
  block: BlockDef,
  root: Node,
  asMade: Node,
  parent: Node | null,
): boolean {
  const base = resolveHas(
    asMade,
    parent && {
      ...parent,
      children: parent.children?.map(c => (c === root ? asMade : c)),
    },
  )
  const a: Node = JSON.parse(JSON.stringify(root))
  const b: Node = JSON.parse(JSON.stringify(base))
  // Where the block sits is not how it looks: placing it in a column, row, grid or free area gives its root that parent's slot.
  b.slot = a.slot
  // Nor is a finding the site accepts, nor whose words a text holds: the page is the same with them.
  walk(a, n => void delete n.accept)
  for (const t of [a, b])
    walk(t, n => {
      delete n.props?.sample
      delete n.props?.chrome
    })
  // Validate each setting's current values against its bounds/options on the unmodified trees before dropping any paths.
  const toDrop = new Set<string>()
  for (const s of block.settings)
    for (const act of s.actions ?? []) {
      if (act.do === 'set') {
        for (const t of paths(act.path)) {
          const hit = localTarget(root, t)
          const origHit = localTarget(base, t)
          if (!hit && !origHit) continue
          if (!safeDropPath((hit ?? origHit)!.path)) continue
          if (!hit || setValueOk(s, act, t, dig(hit), dig(origHit)))
            toDrop.add(t)
        }
      } else if (act.do === 'choose') {
        const all = new Set(
          Object.values(act.options).flatMap(x => [
            ...Object.keys(x.write ?? {}),
            ...(x.remove ?? []),
          ]),
        )
        const untouched = [...all].every(t =>
          equal(dig(localTarget(root, t)), dig(localTarget(base, t))),
        )
        const allowedKeys =
          s.type === 'select' && s.options
            ? new Set([...s.options.map(x => x.value), act.default])
            : s.type === 'switch'
              ? new Set(['true', 'false', act.default])
              : undefined
        const matches = Object.entries(act.options).some(([k, opt]) => {
          if (allowedKeys && !allowedKeys.has(k)) return false
          return [...all].every(t => {
            const hit = localTarget(root, t)
            if (!hit) return true
            const want =
              opt.write && Object.hasOwn(opt.write, t)
                ? opt.write[t]
                : undefined
            return equal(dig(hit), want)
          })
        })
        if (untouched || matches)
          for (const t of all) {
            const hit = localTarget(root, t) ?? localTarget(base, t)
            if (hit && safeDropPath(hit.path)) toDrop.add(t)
          }
      } else if (act.do === 'show') {
        for (const n of act.nodes) {
          const t = `${n}.style.base.hidden`
          const hit = localTarget(root, t)
          const origHit = localTarget(base, t)
          if (!hit && !origHit) continue
          if (!safeDropPath((hit ?? origHit)!.path)) continue
          const v = dig(hit)
          if (v === undefined || v === true || equal(v, dig(origHit)))
            toDrop.add(t)
        }
      } else if (act.do === 'filter') {
        for (const id of paths(act.list)) {
          const t = `${id}.repeat.filter`
          const hit = localTarget(root, t)
          const origHit = localTarget(base, t)
          if (!hit && !origHit) continue
          if (!safeDropPath((hit ?? origHit)!.path)) continue
          const v = dig(hit)
          const orig = dig(origHit)
          const ok =
            !hit ||
            equal(v, orig) ||
            (v === undefined && (!act.empty || act.empty === 'remove')) ||
            (isObj(v) &&
              Object.keys(v).length === 2 &&
              v.field === act.field &&
              ((isObj(act.empty) && v.is === act.empty.is) ||
                scalarOk(s, v.is)))
          if (ok) toDrop.add(t)
        }
      }
    }
  for (const t of toDrop) {
    dropPath(a, t)
    dropPath(b, t)
  }
  // Appearance only: a node the block inserted may be removed or hidden (not unhidden if shipped hidden); a node added may not.
  const gone = (n: Node) => {
    n.children = n.children?.filter(c => find(a, c.id))
    n.children?.forEach(gone)
  }
  gone(b)
  walk(a, n => {
    const shipped = find(b, n.id)
    if (
      n.style?.base?.hidden === true &&
      shipped?.style?.base?.hidden !== true
    ) {
      delete n.style.base.hidden
      if (shipped?.style?.base?.hidden === false)
        delete shipped.style.base.hidden
    }
  })
  return JSON.stringify(sorted(a)) === JSON.stringify(sorted(b))
}

/** The same value with every object's keys in order and empty objects left out, so two trees that differ only in that compare equal. */
function sorted(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sorted)
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.entries(v)
        .sort(([x], [y]) => (x < y ? -1 : 1))
        .map(([k, x]) => [k, sorted(x)] as const)
        .filter(
          ([, x]) =>
            !(
              x &&
              typeof x === 'object' &&
              !Array.isArray(x) &&
              !Object.keys(x).length
            ),
        ),
    )
  return v
}
