import { landed } from '../document/components.ts'
import { canonicalJson } from '../document/hash.ts'
import { STATES, WHEN_PARTS, whenDecls } from '../document/layers.ts'
import { ID_RE, MAX_DEPTH, kindSpec } from '../document/kinds.ts'
import { requiredRefs } from '../document/required.ts'
import { UNSAFE_FIELDS, choices, isObj } from '../document/rules.ts'
import { touched } from '../document/samples.ts'
import {
  find,
  insert,
  move as moveNode,
  parentOf,
  remove as removeNode,
  replace as replaceNode,
  SLOT_KEYS,
  slotFor,
  slotIn,
  walk,
} from '../document/tree.ts'
import { an } from '../validate/tree.ts'
import type { Layout, Node, SiteDocument } from '../document/index.ts'
import type { Registry } from '../registry/index.ts'
import { nextIds } from './ids.ts'
import { rootOf, trees, withRoot } from './trees.ts'
import { refuse } from './types.ts'
import type {
  NodeRef,
  OpFn,
  OpResult,
  ResetOp,
  SetActionOp,
  TreeRef,
} from './types.ts'

type Refusal = Extract<OpResult, { ok: false }>
type Target = { tree: TreeRef; root: Node; node: Node }
type Fields = Record<string, unknown>

const WHEN_LAYERS = WHEN_PARTS.filter(k => k !== 'decl')
const LAYOUTS: readonly Layout[] = ['desktop', 'tablet', 'phone']
export const bad = (message: string, more: Parameters<typeof refuse>[2] = {}) =>
  refuse('INVALID_OPERATION', message, more)
export const isRefusal = (v: unknown): v is Refusal =>
  isObj(v) && v.ok === false && 'problems' in v

/** How deeply an operation value may nest before it is refused as too deep to check. */
const SAFE_DEPTH = 32

/**
 * How deeply a node an `add` carries may nest: `SAFE_DEPTH`, plus two (a node and its `children` list) for each level the registry's
 * depth ceiling is above the default, so a subtree as deep as the host allows can be checked.
 */
const safeTreeDepth = (registry: Registry) =>
  SAFE_DEPTH + 2 * (registry.limits.depth - MAX_DEPTH)

/** The path of the first key from `UNSAFE_FIELDS` anywhere in `v`, or of a value nested deeper than `deepest` (`deep`), else undefined. */
function unsafePath(
  v: unknown,
  path: string,
  deepest: number,
  depth = 0,
): { path: string; deep: boolean } | undefined {
  if (typeof v !== 'object' || v === null) return undefined
  if (depth > deepest) return { path, deep: true }
  for (const [k, x] of Object.entries(v)) {
    const p = `${path}.${k}`
    if (UNSAFE_FIELDS.includes(k)) return { path: p, deep: false }
    const hit = unsafePath(x, p, deepest, depth + 1)
    if (hit) return hit
  }
  return undefined
}

/** A refusal when any of the named fields of the operation holds an unsafe key, or is nested deeper than `deepest` to check. */
export function checkSafe(
  o: Fields,
  id: string | undefined,
  keys: string[],
  deepest = SAFE_DEPTH,
) {
  for (const k of keys) {
    const hit = unsafePath(o[k], k, deepest)
    if (hit)
      return bad(
        hit.deep
          ? `"${hit.path}" is nested too deep.`
          : `"${hit.path}" is not an allowed key.`,
        { nodeId: id, path: hit.path },
      )
  }
  return undefined
}

/** The root of the tree an operation names, or the refusal. */
const treeRoot = (doc: SiteDocument, o: Fields): Node | Refusal =>
  rootOf(doc, o.tree as TreeRef) ?? bad('No such tree.', { path: 'tree' })

/** The words for a parent, page or component an operation names: left out or no text, or not on the site. */
export const noSuch = (what: 'parent' | 'page' | 'component', id: unknown) =>
  typeof id === 'string'
    ? `No ${what} "${id.slice(0, 40)}".`
    : `The operation needs "${what}", the id of a ${what === 'parent' ? 'block' : what}, as a text.`

/** The refusal for an id that is not one, at `path`. */
export const badId = (id: unknown, path: string) => {
  const nodeId = typeof id === 'string' ? id.slice(0, 40) : undefined
  return bad(
    `${choices([id])} is not a valid id: write 1 to 20 lower-case letters or digits.`,
    { nodeId, path },
  )
}

/** The refusal for an index outside 0 to `max`, the number of children, about `nodeId`. */
export const badIndex = (nodeId: string, max: number) =>
  bad(
    `The index must be a whole number from 0 to ${max}, the number of children there.`,
    { nodeId, path: 'index' },
  )

/** The tree and the node of an operation, or the refusal. Everything on `o` is untrusted. */
export function at(doc: SiteDocument, o: Fields): Target | Refusal {
  const root = treeRoot(doc, o)
  if (isRefusal(root)) return root
  if (typeof o.id !== 'string')
    return bad('The id must be a string.', { path: 'id' })
  const node = find(root, o.id)
  if (!node) return bad(`No node "${o.id}".`, { nodeId: o.id, path: 'id' })
  return { tree: o.tree as TreeRef, root, node }
}

export const ref = (tree: TreeRef, id: string): NodeRef => ({ tree, id })

/** Replaces the target node by what `make` returns (or refuses with what it returns). */
function edit(
  doc: SiteDocument,
  op: object,
  make: (n: Node, o: Fields) => Node | Refusal,
): OpResult {
  const o = op as Fields
  const t = at(doc, o)
  if (isRefusal(t)) return t
  const n = make(t.node, o)
  if (isRefusal(n)) return n
  return {
    ok: true,
    doc: withRoot(doc, t.tree, replaceNode(t.root, t.node.id, n)),
    created: [],
    changed: [ref(t.tree, t.node.id)],
  }
}

/** `n` without `key`, or with `key` set to `v` (null deletes). */
const put = <K extends keyof Node>(
  n: Node,
  key: K,
  v: Node[K] | null,
): Node => {
  const out = { ...n } as Fields
  if (v === null) delete out[key]
  else out[key] = v
  return out as Node
}

/** Whole numbers from 0 to `max`. */
export const indexOk = (v: unknown, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max

/** Applies `entries` to a copy of `base`: null deletes. Keys were checked by the caller. */
export function merge(base: object | undefined, entries: object): Fields {
  const out: Fields = { ...base }
  for (const [k, v] of Object.entries(entries))
    if (v === null) delete out[k]
    else out[k] = v
  return out
}

/** Ids already in the id space of a tree: a component has its own; header, footer and pages share one. */
export function usedIds(doc: SiteDocument, tree: TreeRef, root: Node) {
  const used = new Set<string>()
  const component = isObj(tree) && 'component' in tree
  for (const t of trees(doc))
    if (component === (typeof t.tree === 'object' && 'component' in t.tree))
      if (!component || t.root === root) walk(t.root, w => used.add(w.id))
  return used
}

// ---- add

/**
 * The node an operation carries, checked for its shape, with an id, a slot and a name at every level, and its ids in document order.
 * `used`: the ids it may not take. `held`: the nodes a `replace` takes away, whose ids are free again; it cannot say `required`.
 */
function newNode(
  doc: SiteDocument,
  registry: Registry,
  tree: TreeRef,
  raw: Fields,
  parentKind: Node['kind'],
  used: ReadonlySet<string>,
  held?: ReadonlyMap<string, Node>,
): { node: Node; ids: string[] } | Refusal {
  // Shape and given ids, in document order.
  const given = new Set<string>()
  let missing = 0
  let problem: Refusal | undefined
  const check = (n: unknown, at = 'node'): void => {
    if (problem) return
    const mark =
      isObj(n) && isObj(n.props)
        ? MARKS.find(k => Object.hasOwn(n.props as object, k))
        : undefined
    if (mark) {
      problem = bad(
        `The ${mark} mark cannot be set by an operation; only inserting a block writes it.`,
        { path: `${at}.props.${mark}` },
      )
      return
    }
    if (isObj(n) && Object.hasOwn(n, 'origin')) {
      problem = bad(
        'The origin tag cannot be set by an operation; only inserting a block writes it.',
        { path: `${at}.origin` },
      )
      return
    }
    if (held && isObj(n) && Object.hasOwn(n, 'required')) {
      problem = bad(
        'A replacement cannot set required: a block that keeps its id and kind keeps its mark.',
        { path: `${at}.required` },
      )
      return
    }
    if (!isObj(n) || typeof n.kind !== 'string') {
      problem = bad('A node needs a kind.', { path: at })
      return
    }
    if (n.children !== undefined && !Array.isArray(n.children)) {
      problem = bad('children must be a list.', { path: `${at}.children` })
      return
    }
    // null and a missing key are both "not given", and are filled in below
    if (n.name != null && typeof n.name !== 'string') {
      problem = bad('name must be a string.', { path: `${at}.name` })
      return
    }
    if (n.slot != null && !isObj(n.slot)) {
      problem = bad('slot must be an object.', { path: `${at}.slot` })
      return
    }
    if (n.id === undefined) missing++
    else if (typeof n.id !== 'string' || !(ID_RE.test(n.id) || held?.has(n.id)))
      problem = badId(n.id, `${at}.id`)
    else if (used.has(n.id) || given.has(n.id))
      problem = bad(`The id "${n.id}" is already used.`, {
        nodeId: n.id,
        path: `${at}.id`,
      })
    else given.add(n.id)
    ;((n.children as unknown[] | undefined) ?? []).forEach((c, i) =>
      check(c, `${at}.children.${i}`),
    )
  }
  check(raw)
  if (problem) return problem

  const fresh = nextIds(doc, tree, missing + given.size)
    .filter(id => !given.has(id))
    .slice(0, missing)
  const ids: string[] = []
  const build = (n: Fields, parentKind: Node['kind']): Node => {
    const id = (n.id as string | undefined) ?? fresh.shift()!
    ids.push(id)
    const kind = n.kind as string
    const slot = isObj(n.slot)
      ? n.slot
      : slotFor(parentKind, { slot: {} } as Node)
    const out: Fields = {
      ...n,
      id,
      kind,
      slot,
      name: typeof n.name === 'string' ? n.name : labelOf(kind, registry),
    }
    if (Array.isArray(n.children))
      out.children = n.children.map(c => build(c as Fields, kind))
    return out as Node
  }
  return { node: build(raw, parentKind), ids }
}

const labelOf = (kind: string, registry: Registry) =>
  kindSpec(kind, registry.kinds())?.label ?? kind

export const add: OpFn<'add'> = (doc, registry, op) => {
  const o = op as unknown as Fields
  const root = treeRoot(doc, o)
  if (isRefusal(root)) return root
  const parent = typeof o.parent === 'string' ? find(root, o.parent) : undefined
  if (!parent)
    return bad(noSuch('parent', o.parent), {
      nodeId: typeof o.parent === 'string' ? o.parent : undefined,
      path: 'parent',
    })
  if (!indexOk(o.index, parent.children?.length ?? 0))
    return badIndex(parent.id, parent.children?.length ?? 0)
  if (!isObj(o.node))
    return bad('The node must be an object.', { path: 'node' })
  const unsafe = checkSafe(o, undefined, ['node'], safeTreeDepth(registry))
  if (unsafe) return unsafe

  const made = newNode(
    doc,
    registry,
    o.tree as TreeRef,
    o.node,
    parent.kind,
    usedIds(doc, o.tree as TreeRef, root),
  )
  if (isRefusal(made)) return made
  return {
    ok: true,
    doc: withRoot(
      doc,
      o.tree as TreeRef,
      insert(root, parent.id, o.index, made.node),
    ),
    created: made.ids.map(id => ref(o.tree as TreeRef, id)),
    changed: [ref(o.tree as TreeRef, parent.id)],
  }
}

// ---- remove

/** The first node that was required in `before` and is not in `after` (same tree, same id), or undefined. */
export function lostRequired(
  before: SiteDocument,
  after: SiteDocument,
  explicitOnly?: boolean,
): NodeRef | undefined {
  const key = (r: NodeRef) => `${JSON.stringify(r.tree)}|${r.id}`
  const kept = new Set(requiredRefs(after, explicitOnly).map(key))
  return requiredRefs(before, explicitOnly).find(r => !kept.has(key(r)))
}

/** The refusal for a batch that changes a `required` mark of a surface. */
export const markRefusal = (id: string) =>
  refuse(
    'POLICY_VIOLATION',
    `A surface batch cannot set "required" on "${id}".`,
    { nodeId: id, rule: 'surface.required' },
  )

/** The refusal for a change that would lose a node that was required. A surface, which has no operation that releases one, gives its document after the change. */
export const requiredRefusal = (lost: NodeRef, surface?: SiteDocument) =>
  surface
    ? find(rootOf(surface, lost.tree)!, lost.id)
      ? markRefusal(lost.id)
      : keepRefusal(lost.id)
    : refuse(
        'POLICY_VIOLATION',
        `"${lost.id}" must stay in the site${typeof lost.tree === 'object' && 'component' in lost.tree ? ` (in component "${lost.tree.component}")` : ''}. Release it first: the op setRequired with required: false, or keep={false} on it in JSX.`,
        { nodeId: lost.id, rule: 'required' },
      )
const keepRefusal = (id: string) =>
  refuse(
    'POLICY_VIOLATION',
    `"${id}" must stay on this surface. Keep a block with this id and kind.`,
    { nodeId: id, rule: 'surface.required' },
  )

/** Provenance marks: only inserting a block writes them. */
export const MARKS = ['sample', 'chrome'] as const

export const remove: OpFn<'remove'> = (doc, _registry, op, ctx) => {
  const t = at(doc, op as unknown as Fields)
  if (isRefusal(t)) return t
  if (t.root.id === t.node.id)
    return bad('The root of a tree cannot be removed.', { nodeId: t.node.id })
  const parent = parentOf(t.root, t.node.id)!
  const result = withRoot(doc, t.tree, removeNode(t.root, t.node.id))
  const lost = lostRequired(doc, result, ctx?.surface)
  if (lost) return requiredRefusal(lost, ctx?.surface ? result : undefined)
  return {
    ok: true,
    doc: result,
    created: [],
    changed: [ref(t.tree, parent.id)],
  }
}

// ---- replace

/** What a person saw when they accepted a finding on a block: its kind, words and style, and those of what is in it. */
const seen = (n: Node): unknown[] => [
  n.kind,
  ...[n.props, n.style, n.bind, n.component, n.set, n.overrides].map(
    v => v ?? {},
  ),
  (n.children ?? []).map(seen),
]

/** Another block in the place of `id`, under the same id. Its children, its slot and its name stay unless the new node gives them. */
export const replace: OpFn<'replace'> = (doc, registry, op, ctx) => {
  const o = op as unknown as Fields
  const t = at(doc, o)
  if (isRefusal(t)) return t
  const was = t.node
  const id = was.id
  const given = o.node
  if (!isObj(given))
    return bad('The node must be an object.', { nodeId: id, path: 'node' })
  const unsafe = checkSafe(o, id, ['node'], safeTreeDepth(registry))
  if (unsafe) return unsafe
  if (given.id !== undefined && given.id !== id)
    return bad(`The block keeps its id "${id}": leave the id of node out.`, {
      nodeId: id,
      path: 'node.id',
    })
  const kids = given.children === undefined ? (was.children ?? []) : []
  const used = usedIds(doc, t.tree, t.root)
  const held = new Map<string, Node>()
  walk(kids.length ? { ...was, children: [] } : was, w => {
    used.delete(w.id)
    held.set(w.id, w)
  })
  const made = newNode(
    doc,
    registry,
    t.tree,
    {
      ...given,
      id,
      slot: given.slot ?? was.slot,
      // the word for its old kind is no name of its own
      name:
        given.name ??
        (was.name === labelOf(was.kind, registry) ? undefined : was.name),
    },
    was.kind,
    used,
    held,
  )
  if (isRefusal(made)) return made
  const { node } = made
  const spec = kindSpec(node.kind, registry.kinds())
  if (
    spec?.role === 'leaf' &&
    !kids.every(c => spec.children?.kinds?.includes(c.kind))
  )
    return bad(
      `${an(spec.label).replace('a', 'A')} cannot hold the ${kids.length === 1 ? 'block' : `${kids.length} blocks`} in "${id}". Give "children": [] to drop ${kids.length === 1 ? 'it' : 'them'}.`,
      { nodeId: id, path: 'node.children' },
    )
  walk(node, w => {
    const old = held.get(w.id)
    if (old?.required !== undefined && old.kind === w.kind)
      w.required = old.required
    // `null` is how a write says that none stays
    if (w.accept === null) delete w.accept
    // the reason was given for the block as it was; children that stay are in neither of the two here
    else if (
      w.accept === undefined &&
      old?.accept &&
      canonicalJson(seen(old)) === canonicalJson(seen(w))
    )
      w.accept = old.accept
  })
  if (kids.length) {
    // a row and a column place their children alike; under another kind a child keeps what that one takes
    node.children = kids.map(c =>
      SLOT_KEYS[was.kind]?.join() !== SLOT_KEYS[node.kind]?.join()
        ? { ...c, slot: slotIn(node.kind, c) }
        : node.kind === 'instance'
          ? c
          : landed(c),
    )
  }
  const result = withRoot(doc, t.tree, replaceNode(t.root, id, node))
  const lost = lostRequired(doc, result, ctx?.surface)
  if (lost) return ctx?.surface ? keepRefusal(lost.id) : requiredRefusal(lost)
  const ids: NodeRef[] = []
  walk(node, w => ids.push(ref(t.tree, w.id)))
  return { ok: true, doc: result, created: ids, changed: [] }
}

// ---- move

export const move: OpFn<'move'> = (doc, _registry, op) => {
  const o = op as unknown as Fields
  const t = at(doc, o)
  if (isRefusal(t)) return t
  const id = t.node.id
  if (t.root.id === id)
    return bad('The root of a tree cannot be moved.', { nodeId: id })
  const parent =
    typeof o.parent === 'string' ? find(t.root, o.parent) : undefined
  if (!parent)
    return bad(noSuch('parent', o.parent), {
      nodeId: id,
      path: 'parent',
    })
  if (find(t.node, parent.id))
    return bad('A node cannot move into itself.', {
      nodeId: id,
      path: 'parent',
    })
  const siblings = parent.children?.filter(c => c.id !== id).length ?? 0
  if (!indexOk(o.index, siblings)) return badIndex(id, siblings)
  if (o.slot !== undefined && !isObj(o.slot))
    return bad('The slot must be an object.', { nodeId: id, path: 'slot' })
  const unsafe = checkSafe(o, id, ['slot'])
  if (unsafe) return unsafe
  let root = moveNode(t.root, id, parent.id, o.index)
  if (o.slot !== undefined)
    root = replaceNode(root, id, {
      ...find(root, id)!,
      slot: o.slot as Node['slot'],
    })
  return {
    ok: true,
    doc: withRoot(doc, t.tree, root),
    created: [],
    changed: [ref(t.tree, id)],
  }
}

// ---- settings of one node

export const setProps: OpFn<'setProps'> = (doc, _registry, op) =>
  edit(doc, op, (n, o) => {
    if (!isObj(o.props))
      return bad('props must be an object.', { nodeId: n.id, path: 'props' })
    if (o.name !== undefined && typeof o.name !== 'string')
      return bad('name must be a string.', { nodeId: n.id, path: 'name' })
    const unsafe = checkSafe(o, n.id, ['props'])
    if (unsafe) return unsafe
    const mark = MARKS.find(k => Object.hasOwn(o.props as object, k))
    if (mark)
      return bad(
        `The ${mark} mark cannot be set by an operation; only inserting a block writes it.`,
        { nodeId: n.id, path: `props.${mark}` },
      )
    // Only words the owner writes make a sample or a block's own wording theirs (the rule `bind.ts` and `applySetting` follow): a rename or another setting leaves the marks, and the live page as it was.
    const words = ['runs', 'label', 'summary'].some(k =>
      Object.hasOwn(o.props as object, k),
    )
    const was = { ...n.props }
    const props = merge(words ? touched(was) : was, o.props) as Node['props']
    const named = typeof o.name === 'string' ? { ...n, name: o.name } : n
    return Object.keys(props!).length
      ? { ...named, props }
      : put(named, 'props', null)
  })

export const setText: OpFn<'setText'> = (doc, registry, op) =>
  edit(doc, op, (n, o) => {
    if (typeof o.text !== 'string')
      return bad('text must be a string.', { nodeId: n.id, path: 'text' })
    if (!kindSpec(n.kind, registry.kinds())?.props.runs)
      return bad(`A ${n.kind} has no text to set.`, {
        nodeId: n.id,
        allowed: [],
      })
    return { ...n, props: touched({ ...n.props, runs: [{ text: o.text }] }) }
  })

export const setStyle: OpFn<'setStyle'> = (doc, _registry, op) =>
  edit(doc, op, (n, o) => {
    const id = n.id
    const l = o.layer
    if (l === 'atWidth' || l === 'has') {
      if (o.decl !== undefined || (o.list !== null && !Array.isArray(o.list)))
        return bad(`"${l}" is written whole, as "list".`, {
          nodeId: id,
          path: o.decl !== undefined ? 'decl' : 'list',
        })
      const unsafe = checkSafe(o, id, ['list'])
      if (unsafe) return unsafe
      const style = merge(n.style, {
        [l]: (o.list as unknown[] | null)?.length ? o.list : null,
      })
      return put(n, 'style', Object.keys(style).length ? style : null)
    }
    if (o.list !== undefined)
      return bad('Only "atWidth" and "has" take a list.', {
        nodeId: id,
        path: 'list',
      })
    const when =
      isObj(l) &&
      isObj(l.when) &&
      typeof l.when.state === 'string' &&
      ['string', 'number', 'boolean'].includes(typeof l.when.is)
        ? { state: l.when.state, is: l.when.is }
        : undefined
    const name =
      typeof l === 'string' && (STATES as readonly string[]).includes(l)
        ? l
        : undefined
    // the declaration of the entry the op writes: its own `decl`, or the layer named beside the state
    const named = when && isObj(l) && isObj(l.when) ? l.when.layer : undefined
    const part = named ?? 'decl'
    if (named !== undefined && !WHEN_LAYERS.includes(named as 'hover'))
      return bad('A when entry has no such layer.', {
        nodeId: id,
        path: 'layer.when.layer',
        allowed: [...WHEN_LAYERS],
      })
    if (!when && !name)
      return bad('Unknown style layer.', {
        nodeId: id,
        path: 'layer',
        allowed: [...STATES, 'atWidth', 'has'],
      })
    if (o.props !== undefined && (!when || named !== undefined))
      return bad(
        'props goes with a when entry: layer is { "when": { "state", "is" } }.',
        { nodeId: id, path: 'props' },
      )
    if (o.props !== undefined && o.props !== null && !isObj(o.props))
      return bad('props must be an object, or null to remove it.', {
        nodeId: id,
        path: 'props',
      })
    if (!isObj(o.decl) && !(o.decl === undefined && o.props !== undefined))
      return bad('decl must be an object.', { nodeId: id, path: 'decl' })
    const unsafe = checkSafe(o, id, ['decl', 'props'])
    if (unsafe) return unsafe
    const style: Fields = { ...n.style }
    if (name) {
      const decl = merge(style[name] as object | undefined, o.decl ?? {})
      if (Object.keys(decl).length) style[name] = decl
      else delete style[name]
    } else {
      const list = ((style.when as Fields[] | undefined) ?? []).slice()
      const i = list.findIndex(
        w => w.state === when!.state && w.is === when!.is,
      )
      const decl = merge(
        list[i]?.[part as string] as object | undefined,
        o.decl ?? {},
      )
      const props =
        o.props === null
          ? {}
          : merge(list[i]?.props as object | undefined, o.props ?? {})
      const entry: Fields = {
        ...when,
        decl: {},
        ...list[i],
        [part as string]: decl,
        props,
      }
      if (!Object.keys(props).length) delete entry.props
      if (part !== 'decl' && !Object.keys(decl).length)
        delete entry[part as string]
      // an entry that sets nothing is none
      if (
        !entry.props &&
        whenDecls(entry).every(([, d]) => !Object.keys(d).length)
      )
        list.splice(i < 0 ? list.length : i, 1)
      else if (i < 0) list.push(entry)
      else list[i] = entry
      if (list.length) style.when = list
      else delete style.when
    }
    return Object.keys(style).length
      ? { ...n, style: style as Node['style'] }
      : put(n, 'style', null)
  })

export const setHidden: OpFn<'setHidden'> = (doc, _registry, op) =>
  edit(doc, op, (n, o) => {
    if (
      typeof o.layout !== 'string' ||
      !(LAYOUTS as readonly string[]).includes(o.layout)
    )
      return bad('Unknown layout.', {
        nodeId: n.id,
        path: 'layout',
        allowed: LAYOUTS,
      })
    if (typeof o.hidden !== 'boolean')
      return bad('hidden must be true or false.', {
        nodeId: n.id,
        path: 'hidden',
      })
    const hide: Fields = { ...n.hide }
    if (o.hidden) hide[o.layout] = true
    else delete hide[o.layout]
    return Object.keys(hide).length
      ? { ...n, hide: hide as Node['hide'] }
      : put(n, 'hide', null)
  })

export const setSlot: OpFn<'setSlot'> = (doc, _registry, op) =>
  edit(doc, op, (n, o) => {
    if (o.slot === undefined && o.placement === undefined)
      return bad('Give a slot, a placement, or both.', { nodeId: n.id })
    if (o.slot !== undefined && !isObj(o.slot))
      return bad('slot must be an object.', { nodeId: n.id, path: 'slot' })
    if (
      o.placement !== undefined &&
      o.placement !== null &&
      !isObj(o.placement)
    )
      return bad('placement must be an object or null.', {
        nodeId: n.id,
        path: 'placement',
      })
    const unsafe = checkSafe(o, n.id, ['slot', 'placement'])
    if (unsafe) return unsafe
    const out =
      o.slot === undefined ? n : { ...n, slot: o.slot as Node['slot'] }
    return o.placement === undefined
      ? out
      : put(out, 'placement', o.placement as Node['placement'] | null)
  })

export const setRequired: OpFn<'setRequired'> = (doc, _registry, op) =>
  edit(doc, op, (n, o) =>
    o.required === true || o.required === false || o.required === null
      ? put(n, 'required', o.required)
      : bad('required must be true, false or null.', {
          nodeId: n.id,
          path: 'required',
        }),
  )

/** Replaces each given field of the node by the value (null deletes it); `fields` says which values are well formed. */
const setFields =
  (fields: Record<string, (v: unknown) => boolean>) =>
  (n: Node, o: Fields): Node | Refusal => {
    const given = Object.keys(fields).filter(k => o[k] !== undefined)
    if (!given.length)
      return bad(`Give at least one of ${Object.keys(fields).join(', ')}.`, {
        nodeId: n.id,
      })
    for (const k of given)
      if (o[k] !== null && !fields[k](o[k]))
        return bad(`${k} has the wrong shape.`, { nodeId: n.id, path: k })
    const unsafe = checkSafe(o, n.id, given)
    if (unsafe) return unsafe
    let out = n
    for (const k of given) out = put(out, k as keyof Node, o[k] as never)
    return out
  }

const list = (v: unknown) => Array.isArray(v)
const isText = (v: unknown) => typeof v === 'string'

export const bindData: OpFn<'bindData'> = (doc, _registry, op) =>
  edit(
    doc,
    op,
    setFields({
      repeat: isObj,
      each: isText,
      bind: isObj,
      showIf: isObj,
      showIfAny: list,
    }),
  )

export const setStates: OpFn<'setStates'> = (doc, _registry, op) =>
  edit(doc, op, setFields({ state: list, on: list }))

export const setMotion: OpFn<'setMotion'> = (doc, _registry, op) =>
  edit(
    doc,
    op,
    setFields({ motion: v => isObj(v) || (Array.isArray(v) && v.length > 0) }),
  )

export const setLive: OpFn<'setLive'> = (doc, _registry, op) =>
  edit(doc, op, setFields({ live: isObj }))

export const setTool: OpFn<'setTool'> = (doc, _registry, op) =>
  edit(doc, op, setFields({ tool: isObj }))

export const setActs: OpFn<'setActs'> = (doc, _registry, op) =>
  edit(doc, op, setFields({ acts: list }))

export const setAction = (
  doc: SiteDocument,
  _registry: Registry,
  op: SetActionOp,
): OpResult => edit(doc, op, setFields({ action: isObj }))

/** Its shape only: what is drawn, so which rows there are, is known after the batch. */
export const reset = (
  doc: SiteDocument,
  _registry: Registry,
  op: ResetOp,
): OpResult => {
  const root = treeRoot(doc, op)
  if (isRefusal(root)) return root
  for (const k of ['id', 'row'] as const)
    if (typeof op[k] !== 'string' && (k === 'id' || op[k] !== undefined))
      return bad(`The ${k} must be a string.`, { path: k })
  return { ok: true, doc, created: [], changed: [] }
}
