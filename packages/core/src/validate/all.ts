/**
 * Every problem of a site at once. A check that finds a problem ends its stage, so a site with three faults took three runs. This runs
 * the same checks, takes each refused value out of a copy, and runs them again until the copy is clean. What is wrong only because of
 * another problem is left out.
 */
import type { Problem } from '../document/index.ts'
import { emptySite } from '../document/empty.ts'
import { isObj } from '../document/rules.ts'
import { retarget } from '../document/tree.ts'
import type { Look, Node, SiteDocument } from '../document/types.ts'
import type { Registry } from '../registry/index.ts'
import { defaultSiteStyles } from '../style/index.ts'
import { own, ownerOf } from './rows.ts'
import { validateSite } from './validate.ts'

type Obj = Record<string, unknown>
type Key = string | number
type Tree = { root: Node; was: Node; component?: Obj }
type At = { tree: Tree; node: Node; up: Node[]; exact: boolean }

/** What the loader already refused. */
export type SetAside = {
  /** Blocks it could not read: each is an empty block with the id. */
  blocks?: ReadonlySet<string>
  /** Uses of a piece with a setting it refused. */
  uses?: ReadonlySet<string>
  /** Names that are missing for a reason already told: a source, a piece. */
  names?: ReadonlySet<string>
}
export type AllProblems = {
  problems: Problem[]
  /** The site without what was refused, when that is a sound site: it can be compiled for what only a compile finds. */
  sound?: SiteDocument
  /** Whether a problem of `sound` is only there because of one already told. */
  follows: (p: Problem) => boolean
}

const ROUNDS = 12
/** What the blocks inside, or the block itself, may lean on. */
const HOLDS = ['repeat', 'state', 'live', 'component']
const GONE = Symbol('gone')
/** What a page must have, as the start of a value no page has. */
const NEEDED: Record<Key, string> = { slug: '/zz', title: 'zz', id: 'zz' }
/** The lists whose entries the rest of a site names, each with the word a problem about a name it lacks has. */
const LISTS: Record<string, RegExp> = {
  'styles.colors': /colour/,
  'styles.text': /text style/,
  'styles.shadows': /shadow/,
  fonts: /font/,
  values: /value|"site\./,
  liveSources: /source/,
  backends: /backend/,
  languages: /language/,
  components: /component/,
  customEffects: /effect/,
}
/** How a problem says that a name is missing. */
const MISSING =
  /the site (does not have|has not declared|lists none)|is not one this site has|is not an? |one of the site's|missing from fonts|The site has no |is defined for this site|colour that is not allowed|^styles\..* has a value that is not allowed/
/** How a problem says that a block is missing, or is not what is asked of it. */
const NO_BLOCK =
  /which is not on this page|which the component does not have|is not a part of the component|must name a descendant|that no field of this form has|cannot take that command|is not a popover or dialog|has no live setting in this tree/
/** What the look and the styles have in place of what is refused. */
const LOOK: Look = {
  id: 'zz',
  name: 'zz',
  family: 'Minimal',
  headingFont: 'sys:sans',
  bodyFont: 'sys:sans',
  brand: '#1f4b8f',
  ink: '#111111',
  bg: '#ffffff',
  dark: 'light',
  corners: 0,
}
const { space } = defaultSiteStyles(LOOK)
const SOUND: Record<string, Obj> = {
  look: { ...LOOK },
  styles: { colors: [], text: [], space, shadows: [] },
}
/** What stands for a style whose own value cannot be read. */
const STAND_IN: Record<string, Obj> = {
  colors: { value: '#808080' },
  text: { decl: {} },
  shadows: { value: 'soft' },
}
/** The styles of a refused list that the site uses, so that what uses them is judged as written. */
function usedStyles(site: unknown, list: string, was: unknown): Obj[] {
  const used = new Set(
    [
      ...JSON.stringify(site).matchAll(
        list === 'text'
          ? /"textStyle":"([a-z0-9-]{1,32})"/g
          : /"style":"([a-z0-9-]{1,32})"/g,
      ),
    ].map(m => m[1]!),
  )
  const found = Array.isArray(was)
    ? was.filter(isObj).filter(x => used.has(String(x.id)))
    : [...used].map(id => ({ id, name: id, ...STAND_IN[list] }))
  return found.slice(0, 32)
}
/** The names a list defines; none when it cannot be read. */
const namesOf = (v: unknown): string[] | undefined =>
  Array.isArray(v)
    ? v.flatMap((x: unknown) =>
        typeof x === 'string'
          ? x
          : isObj(x)
            ? [x.id ?? x.name ?? x.code].filter(k => typeof k === 'string')
            : [],
      )
    : undefined

/** The value at a dotted path, with the keys that lead to it. A key may hold a dot itself, as `<use>.<part>` does. */
function resolve(base: unknown, path: string): Key[] | undefined {
  const segs = path
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean)
  const keys: Key[] = []
  let v = base
  for (let i = 0; i < segs.length;) {
    let n = 1
    let next: Key | undefined
    for (; i + n <= segs.length; n++) {
      const k = segs.slice(i, i + n).join('.')
      if (Array.isArray(v)) {
        const at = /^\d+$/.test(k)
          ? +k
          : v.findIndex(x => isObj(x) && x.id === k)
        if (at >= 0 && at < v.length) next = at
      } else if (isObj(v) && Object.hasOwn(v, k)) next = k
      if (next !== undefined) break
    }
    if (next === undefined) return undefined
    keys.push(next)
    v = (v as Obj)[next]
    i += n
  }
  return keys
}
const valueAt = (base: unknown, keys: Key[]): unknown =>
  keys.reduce((v, k) => (v as Obj | undefined)?.[k], base)

const walkAll = (root: Node, fn: (n: Node, up: Node[]) => void) => {
  const go = (n: Node, up: Node[]): void => {
    fn(n, up)
    if (Array.isArray(n.children))
      for (const c of n.children) if (isObj(c)) go(c as Node, [n, ...up])
  }
  if (isObj(root)) go(root, [])
}

/** Where a problem is. One of the site's styles is at `styles`, and its words say which. */
function pathOf(p: Problem): string {
  if (p.path !== 'styles') return p.path ?? ''
  const m = /^styles\.(\w+)(?: "([^"]+)"|\[(\d+)\])?(?:\.(\w+))?/.exec(
    p.message,
  )
  if (!m) return 'styles'
  const entry = m[2] ?? m[3]
  return ['styles', m[1], entry, ...(m[4] ? ['decl', m[4]] : [])]
    .filter(x => x !== undefined)
    .join('.')
}

/** `first`: the problems a run already found. */
export function allProblems(
  doc: SiteDocument,
  registry: Registry,
  aside: SetAside = {},
  first: Problem[] = validateSite(doc, registry),
): AllProblems {
  // a document can be any JSON at all, and it is never told less than one run tells
  try {
    const all = every(doc, registry, aside, first)
    // nothing left to tell is right only where the loader has told the cause
    const told = [aside.blocks, aside.uses, aside.names].some(x => x?.size)
    if (all.problems.length || !first.length || told) return all
  } catch {
    // told below
  }
  return { problems: first, follows: () => false }
}

function every(
  doc: SiteDocument,
  registry: Registry,
  aside: SetAside,
  first: Problem[],
): AllProblems {
  if (!first.length && !aside.blocks?.size && !aside.uses?.size)
    return { problems: [], sound: doc, follows: () => false }
  const copy = structuredClone(doc)
  const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : [])
  const trees: Tree[] = [
    { root: copy.header, was: doc.header },
    { root: copy.footer, was: doc.footer },
    ...list(copy.pages).map((p, i) => ({
      root: p.root as Node,
      was: list(doc.pages)[i]!.root as Node,
    })),
    ...list(copy.components).map((c, i) => ({
      root: c.root as Node,
      was: list(doc.components)[i]!.root as Node,
      component: c,
    })),
  ]
  const broken = new Set<Node>()
  const halfRead = new Set<Node>()
  for (const t of trees)
    walkAll(t.root, n => {
      if (aside.blocks?.has(n.id)) broken.add(n)
      if (aside.uses?.has(n.id)) halfRead.add(n)
    })
  /** Names of what was taken out, each with the place it was defined at. */
  const names = new Map<string, string>()
  for (const n of aside.names ?? []) names.set(n, '')
  for (const n of aside.blocks ?? []) names.set(n, '')
  const taken = new Set<string>()
  /** The blocks whose `repeat`, `state`, `live` or component was refused. */
  const leaning = new Set<Node>()
  /** Those a child was taken out of. */
  const emptied = new Set<Node>()
  /** Those that lost their `live`. */
  const liveless = new Set<Node>()
  /** Those whose `opens` or `command` was refused. */
  const openless = new Set<Node>()
  /** Those whose `state` was refused. */
  const stateless = new Set<Node>()
  /** Those told to be hidden. */
  const hidden = new Set<Node>()
  /** The blocks of a kind there is not. */
  const kindless = new Set<Node>()
  /** The lists refused whole, each with the names it had when it can be read. */
  const lists = new Map<string, string[] | undefined>()
  /** Where each entry of a shortened list was. */
  const places = new WeakMap<unknown[], number[]>()

  const define = (v: Obj, place: string) => {
    for (const k of ['id', 'name', 'key'])
      if (typeof v[k] === 'string' && !names.has(v[k])) names.set(v[k], place)
  }

  const locate = (p: Problem): At | undefined => {
    if (p.nodeId === undefined) return undefined
    const owner = ownerOf(p)
    const look = owner
      ? [
          ...trees.filter(t => t.root === owner),
          ...trees.filter(t => t.root !== owner),
        ]
      : trees
    const segs = p.nodeId.split('.')
    for (let n = segs.length; n > 0; n--) {
      const id = segs.slice(0, n).join('.')
      for (const tree of look) {
        let hit: At | undefined
        walkAll(tree.root, (node, up) => {
          if (!hit && node.id === id)
            hit = { tree, node, up, exact: n === segs.length }
        })
        if (hit) return hit
      }
    }
    return undefined
  }
  /** What a path is read from: the block, the component for its own lists, or the site. */
  const baseOf = (p: Problem, at: At | undefined): unknown =>
    !at
      ? copy
      : at.tree.component &&
          at.node === at.tree.root &&
          /^(props|variants)\.\d/.test(pathOf(p))
        ? at.tree.component
        : at.node
  // the start of a name the site does not have
  const written = JSON.stringify(doc)
  let stem = 'zz'
  while (written.includes(`"${stem}`)) stem += 'z'
  let made = 0
  const unused = () => stem + made++
  /** The id the site has, for each put in its place. */
  const ids = new Map<string, string>()
  const asWritten = (words: string) =>
    ids.size
      ? words.replace(RegExp(`\\b${stem}\\d+`, 'g'), x => ids.get(x) ?? x)
      : words
  const placeOf = (p: Problem, at: At | undefined, path = said(p, at)) =>
    `${at ? trees.indexOf(at.tree) : ''}|${asWritten(String(at?.node.id ?? ''))}|${path}`
  /** The path as the site has it: a list the copy has shortened counts the entries it lost. */
  const said = (p: Problem, at: At | undefined): string => {
    const path = pathOf(p)
    let v = baseOf(p, at)
    return path
      .split('.')
      .map(k => {
        const own = Array.isArray(v) && /^\d+$/.test(k) ? places.get(v) : null
        v = isObj(v) || Array.isArray(v) ? (v as Obj)[k] : undefined
        return own ? String(own[+k] ?? k) : k
      })
      .join('.')
  }

  const follows = (p: Problem): boolean => {
    const at = locate(p)
    const path = pathOf(p)
    const place = placeOf(p, at)
    if (at) {
      if (broken.has(at.node)) return true
      // an id used twice is so whatever else is wrong with the block
      if (path === 'id') return false
      // nothing can be told of a use when no piece can be read
      if (at.node.kind === 'instance' && lists.has('components')) return true
      // nothing about a block can be told once all its settings were taken out
      if (path !== 'props' && taken.has(placeOf(p, at, 'props'))) return true
      if ([at.node, ...at.up].some(n => liveless.has(n))) {
        // a live form reads its fields by id; a form that is not live posts them by name
        if (
          ['field', 'instance'].includes(at.node.kind) &&
          /^props(\.name)?$/.test(path)
        )
          return true
        if (p.message.includes('"live"')) return true
      }
      const lost = (n: Node, ...keys: string[]) =>
        keys.some(k => taken.has(placeOf(p, { ...at, node: n }, k)))
      // a form sends a field that is there, under a key the site gives it
      const sent = /^live\.send\..+\.field$/.test(path)
        ? valueAt(at.node, resolve(at.node, path) ?? [])
        : undefined
      if (typeof sent === 'string') {
        let form: Node | undefined
        walkAll(at.tree.was, n => (form ??= n.id === at.node.id ? n : form))
        if (JSON.stringify(form)?.includes(`"key":${JSON.stringify(sent)}`))
          return true
      }
      // a field lost its `input`, and the rest of it is for that input
      if (
        /^props\.|\.(appearance|mark)$/.test(path) &&
        (lost(at.node, 'props.input') ||
          (at.node.kind === 'instance' &&
            trees.some(
              (t, i) =>
                t.component?.id === at.node.component &&
                [...taken].some(
                  x => x.startsWith(`${i}|`) && /\|props(\.input)?$/.test(x),
                ),
            )))
      )
        return true
      // a heading may be larger than other words
      if (/^style\..*size$/.test(path) && lost(at.node, 'props.level'))
        return true
      // the rest of a motion is for its effect
      if (/^motion\./.test(path) && lost(at.node, 'motion.gpu')) return true
      // a button that opens nothing now, and a layer nothing opens now
      if (
        openless.has(at.node) &&
        /^props\.openOn$|^style\.expanded/.test(path)
      )
        return true
      if (
        /\.anchor$|^props\.closedBy$/.test(path) &&
        [...taken].some(t => /\|props\.(opens|command)$/.test(t))
      )
        return true
      // what sets a state, or is shown by one, in a block whose `state` was refused
      if (
        /^(on|style)\b/.test(path) &&
        /\bstate\b/.test(p.message) &&
        [at.node, ...at.up].some(n => stateless.has(n))
      )
        return true
      if (path === '' && at.up.some(n => hidden.has(n) || kindless.has(n)))
        return true
      if (/^(tool|style\.when)$/.test(path) && at.up.some(n => broken.has(n)))
        return true
      // what shows a tool's block, or loads it, went with a block
      if (
        /^(tool|acts)$/.test(path) &&
        /hidden on every|No trigger loads/.test(p.message) &&
        (liveless.size ||
          broken.size ||
          lists.size ||
          [...taken].some(t => /\|style\.when\b/.test(t)))
      )
        return true
      // a use lost a setting, so what that setting feeds is empty
      if (halfRead.has(at.node) && /^(set|parts\b.*)?$/.test(path)) return true
      const bare = /^(children|kind|slot|$)/.test(path)
      if (
        bare &&
        (emptied.has(at.node) ||
          (Array.isArray(at.node.children) &&
            at.node.children.some(c => broken.has(c))))
      )
        return true
      const parent = at.up[0]
      if (bare && parent && (broken.has(parent) || kindless.has(parent)))
        return true
    }
    // a tool with nothing to run, or a hover on units nothing splits, once what it needs was taken out of the block
    if (at && /^tool$|\.unitHover$/.test(path)) {
      const block = placeOf(p, at, '')
      // what loads a tool's block may be a trigger anywhere on its page, in the header, the footer or a piece
      const other = (t: string) => {
        const tree = trees[+t.split('|')[0]!]
        return tree !== at.tree && doc.pages.some(p => p.root === tree?.was)
      }
      if (
        [...taken].some(
          t => t.startsWith(block) || (/\|on\b/.test(t) && !other(t)),
        )
      )
        return true
    }
    if (at) {
      /** Something of this tree was taken out, of any block or of `id`. */
      const lost = (keys: RegExp, id?: string) =>
        [...taken].some(t => {
          const [tree, node, key] = t.split('|')
          return (
            trees[+tree!] === at.tree &&
            (id === undefined || node === id) &&
            keys.test(key!)
          )
        })
      // a block it names was in a list of blocks that cannot be read, or lost all its settings
      if (NO_BLOCK.test(p.message) && lost(/^(children|props)$/)) return true
      if (/^motion\b/.test(path) && lost(/^children$/, asWritten(at.node.id)))
        return true
      // a tab list and its panels lean on every tab
      if (
        (path === 'props.tabs' || p.message.startsWith('Each panel needs')) &&
        lost(/^(on\b|children$|props\.(tabs|opens|command)$)/)
      )
        return true
      // a field that lost its name posts under the common one
      if (
        path === 'props.name' &&
        p.message.startsWith('Another field') &&
        lost(/^props(\.(name|post))?$/)
      )
        return true
      // a setting of a piece points at a part that lost what it fills
      const setting: unknown = /^props\.\d+$/.test(path)
        ? valueAt(baseOf(p, at), resolve(baseOf(p, at), path) ?? [])
        : undefined
      if (
        isObj(setting) &&
        typeof setting.part === 'string' &&
        lost(/^props\b/, setting.part)
      )
        return true
    }
    // what the words ask for was in the block, and went with a value beside it
    if (at)
      for (const [said] of p.message.matchAll(/\b(props|style)(\.\w+)+/g))
        if (
          [...taken].some(t => `${placeOf(p, at, said)}.`.startsWith(`${t}.`))
        )
          return true
    for (const t of taken)
      if (
        t === place ||
        place.startsWith(`${t}.`) ||
        t.startsWith(path ? `${place}.` : place)
      )
        return true
    const keys = path ? resolve(baseOf(p, at), path) : undefined
    const value = keys && JSON.stringify(valueAt(baseOf(p, at), keys))
    // a name of a list that was refused whole: it is there, or nobody can tell
    if (MISSING.test(p.message))
      for (const [list, had] of lists)
        if (
          LISTS[list]!.test(p.message) &&
          (!had ||
            had.some(
              x =>
                p.message.split(': ')[0]!.includes(`"${x}"`) ||
                value?.includes(`"${x}"`) ||
                value?.includes(`"site.${x}"`),
            ))
        )
          return true
    // what makes a form static can be what was refused
    if (
      path === 'props.post' &&
      p.message.includes('static form') &&
      at &&
      [at.node, ...at.up].some(n => leaning.has(n))
    )
      return true
    // words that read a row, in a list that has none
    if (at?.up.some(n => leaning.has(n)) && value?.includes('"from":"item"'))
      return true
    if (keys?.length === 2 && keys[0] === 'set' && names.has(String(keys[1])))
      return true
    // the rest of a message lists what there is
    const opening = p.message.split(/[.:] /)[0]!
    for (const [name, from] of names)
      if (
        from !== place &&
        (opening.includes(`"${name}"`) ||
          value?.includes(`"${name}"`) ||
          value?.includes(`"site.${name}"`))
      )
        return true
    return false
  }

  const blank = emptySite('Site', LOOK) as unknown as Obj
  const setAside = ({ tree, node, up }: At): boolean => {
    const parent = up[0]
    if (broken.has(node)) {
      if (node.children) delete node.children
      else if (parent?.children) {
        emptied.add(parent)
        parent.children = parent.children.filter(c => c !== node)
      } else return false
      return true
    }
    broken.add(node)
    names.set(node.id, '')
    // what reacts to a state of the block has none now
    if (Array.isArray(node.state))
      for (const s of node.state) if (isObj(s)) define(s, '')
    const { id, children } = node
    for (const k of Object.keys(node)) delete (node as unknown as Obj)[k]
    Object.assign(node, {
      id,
      kind:
        parent?.kind === 'table'
          ? 'table-row'
          : parent?.kind === 'table-row'
            ? 'table-cell'
            : 'column',
      name: 'Set aside',
      slot: {},
      ...(children && tree && { children }),
    })
    return true
  }
  /** Gives each block but the first with this id one of its own, and what names it in its tree with it. */
  const renameAll = (id: string, among: Tree[], done: Set<string>) => {
    let first = true
    for (const t of among) {
      const moved = new Map<string, string>()
      let kept = false
      walkAll(t.root, w => {
        if (w.id !== id) return
        if (first) {
          first = false
          kept = true
          return
        }
        const name = unused()
        ids.set(name, id)
        // the parts of a block are named after it
        walkAll(w, n => {
          if (n !== w && !String(n.id).startsWith(`${id}.`)) return
          const to = name + n.id.slice(id.length)
          done.add(n.id)
          if (!kept && !moved.has(n.id)) moved.set(n.id, to)
          n.id = to
        })
      })
      if (moved.size)
        walkAll(t.root, n => {
          try {
            retarget(n, moved)
          } catch {
            // a block that cannot be read is told of by its own problem
          }
        })
    }
  }
  /** Takes what a problem refuses out of the copy. False when there is nothing left to take. */
  const take = (
    p: Problem,
    holes: Set<unknown[]>,
    now: Set<string>,
    cut: Set<Node>,
    renamed: Set<string>,
  ): boolean => {
    const at = locate(p)
    // the tree and the page built from it may both have refused one value
    const whole = placeOf(p, at)
    if (now.has(whole)) return true
    now.add(whole)
    const base = baseOf(p, at)
    const path = pathOf(p)
    if (at && (path === 'kind' || path === '')) return setAside(at)
    if (at && path === 'id') {
      if (!p.message.includes('already used')) return setAside(at)
      if (!renamed.has(p.nodeId!))
        renameAll(
          at.node.id,
          at.tree.component ? [at.tree] : trees.filter(t => !t.component),
          renamed,
        )
      return renamed.has(p.nodeId!) || setAside(at)
    }
    // two fields under one name: the settings are sound, so only the name gives way
    if (
      at?.node.kind === 'field' &&
      /^props(\.name)?$/.test(path) &&
      /\bposts? /.test(p.message) &&
      isObj(at.node.props) &&
      !String(at.node.props.post).startsWith(stem)
    ) {
      at.node.props.post = unused()
      return true
    }
    const segs = path.split('.')
    for (let n = segs.length; n > 0; n--) {
      const part = segs.slice(0, n).join('.')
      const keys = resolve(base, part)
      if (!keys) continue
      const key = keys.at(-1)!
      const holder = valueAt(base, keys.slice(0, -1)) as Obj | unknown[]
      const value = (holder as Obj)[key]
      if (value === GONE) return true
      // what a block lacks may be only what the value just taken out of it asked for: the next run tells
      if (at && n < segs.length && cut.has(at.node)) return true
      if (at) cut.add(at.node)
      const place = placeOf(p, at, said({ ...p, path: part }, at))
      taken.add(place)
      if (Array.isArray(holder)) {
        if (isObj(value)) define(value, place)
        if (typeof value === 'string' && part.startsWith('fonts.'))
          names.set(value, place)
        if (!places.has(holder)) places.set(holder, [...holder.keys()])
        holder[key as number] = GONE
        holes.add(holder)
      } else if (!at && SOUND[keys[0]!] && keys.length < 3) {
        // each key that cannot stay gives way alone: a look and its colours are what the rest is judged by
        const sound = SOUND[keys[0]!]!
        const now = copy[keys[0] as 'look'] as unknown
        const next = Object.fromEntries(
          Object.entries(sound).map(([k, v]) => {
            const own = isObj(now) ? now[k] : undefined
            const fits =
              typeof own === typeof v && Array.isArray(own) === Array.isArray(v)
            if (fits && k !== keys[1]) return [k, own]
            return [k, STAND_IN[k] ? usedStyles(copy, k, own) : v]
          }),
        )
        const same = JSON.stringify(next) === JSON.stringify(now)
        ;(copy as unknown as Obj)[keys[0]!] = structuredClone(
          same ? sound : next,
        )
        if (same && JSON.stringify(sound) === JSON.stringify(now)) return false
      } else if (!at && keys.length === 1 && blank[key] !== undefined) {
        if (JSON.stringify(holder[key]) === JSON.stringify(blank[key]))
          return false
        holder[key] = structuredClone(blank[key])
      } else if (!at && keys[0] === 'pages' && NEEDED[key] !== undefined) {
        // a page without one would be taken out whole, with what is wrong in it
        if (holder[key] === NEEDED[key] + taken.size) return false
        holder[key] = NEEDED[key] + taken.size
      } else if (at && part === 'slot') {
        // a block without a slot would be refused, and go with all that is in it
        if (JSON.stringify(value) === '{}') return setAside(at)
        holder[key] = {}
      } else delete holder[key]
      // the two go together
      if (at && /^props\.(opens|command)$/.test(part)) {
        delete (holder as Obj).opens
        delete (holder as Obj).command
      }
      if (at && HOLDS.includes(segs[0]!)) leaning.add(at.node)
      if (at && segs[0] === 'live') {
        liveless.add(at.node)
        walkAll(at.node, n => {
          if (n.kind === 'field' && isObj(n.props)) n.props.post ??= unused()
        })
      }
      return true
    }
    return at ? setAside(at) : false
  }

  const problems: Problem[] = []
  const told = new Set<string>()
  /** Told by the round that runs: one run may say the same of two blocks with one id. */
  let fresh: string[] = []
  const tell = (p: Problem) => {
    const at = locate(p)
    const path = p.path && p.path !== 'styles' ? said(p, at) : p.path
    const message = asWritten(p.message)
    const key = `${placeOf(p, at)}|${message}`
    const nodeId = p.nodeId && asWritten(p.nodeId)
    const plain = `${nodeId}|${path}|${message}`
    if (told.has(key) || (!at?.exact && told.has(plain))) return
    fresh.push(key, plain)
    // a copy: `p` still has to be found in the copy of the site, and what is told is about the site itself
    problems.push({
      ...p,
      message,
      ...(nodeId && { nodeId }),
      ...(path !== undefined && { path }),
    })
    if (at) own(problems, problems.length - 1, at.tree.was)
  }
  let found = first
  // the first run was on the site itself: its trees are the copy's
  const roots = new Map(trees.map(t => [t.was, t.root]))
  found = found.map(p => {
    const root = ownerOf(p)
    if (!root || !roots.has(root)) return p
    const mine = [{ ...p }]
    own(mine, 0, roots.get(root)!)
    return mine[0]!
  })
  let clean = false
  for (let round = 0; round < ROUNDS; round++) {
    if (round) found = validateSite(copy, registry)
    if (!found.length) {
      clean = true
      break
    }
    // what each says is judged before anything is taken out, but for the names of what will be
    const mine = found.filter(p => !follows(p))
    for (const p of found) {
      const at = locate(p)
      const keys = resolve(baseOf(p, at), pathOf(p))
      const v = keys ? valueAt(baseOf(p, at), keys) : undefined
      if (keys)
        for (const d of Array.isArray(v) ? v : [v])
          if (isObj(d) && (Array.isArray(v) || typeof keys.at(-1) === 'number'))
            define(d, placeOf(p, at))
      const path = pathOf(p)
      const field = path.split('.')[0]!
      if (!at)
        for (const list of Object.keys(LISTS))
          if (list === path) lists.set(list, namesOf(v))
          else if (path === 'styles' && list.startsWith('styles.')) {
            const own = isObj(v) ? v[list.slice(7)] : undefined
            if (!Array.isArray(own)) lists.set(list, undefined)
          }
      if (at && field === 'kind') kindless.add(at.node)
      if (at && field === 'hide') hidden.add(at.node)
      if (at && field === 'state') stateless.add(at.node)
      if (at && /^props\.(opens|command)$/.test(pathOf(p)))
        openless.add(at.node)
      if (at && HOLDS.includes(field)) {
        leaning.add(at.node)
        names.set(at.node.id, placeOf(p, at))
      }
    }
    for (const p of mine) if (!follows(p)) tell(p)
    for (const k of fresh) told.add(k)
    fresh = []
    const holes = new Set<unknown[]>()
    const now = new Set<string>()
    const cut = new Set<Node>()
    const renamed = new Set<string>()
    let moved = false
    // an id gives way last: the other problems of its block are found by it
    for (const last of [false, true])
      for (const p of found)
        if ((pathOf(p) === 'id') === last)
          moved = take(p, holes, now, cut, renamed) || moved
    for (const l of holes) {
      const where = places.get(l)!
      places.set(
        l,
        where.filter((_, i) => l[i] !== GONE),
      )
      l.splice(0, l.length, ...l.filter(x => x !== GONE))
    }
    if (!moved) break
  }
  // a fault that hides the rest is no reason to say less than one run says
  if (!clean)
    for (const p of first)
      if (!problems.some(q => q.message === p.message && q.nodeId === p.nodeId))
        problems.push(p)
  return { problems, ...(clean && { sound: copy }), follows }
}
