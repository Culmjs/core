import { SEARCH_KEYS, searchOf } from '../document/search.ts'
import { SEARCH_ROW } from './search.ts'
import { CHECK_IDS, NEVER_ACCEPTED } from '../document/checkIds.ts'
import type { CheckId } from '../document/checkIds.ts'
import { CODE_NAMES } from '../document/codeLanguages.ts'
import { LANG_RE } from '../document/languages.ts'
import { runLists, WHEN_PROPS } from '../document/whenProps.ts'
import {
  KINDS,
  MAX_NODES,
  type Code,
  type Component,
  type Decl,
  type Kind,
  type Node,
  type Problem,
  type PropField,
  type SiteDocument,
  type SiteStyles,
  type Style,
} from '../document/index.ts'
import { holdsSignIn, itemStateOk, nameOk, usedAlone } from '../document/app.ts'
import { EMBEDS, embedIdOk } from '../document/embed.ts'
import { ICONS } from '../document/icons.ts'
import { isTextarea } from '../document/tools.ts'
import {
  DIR_CONTAINERS,
  ID_RE,
  SHAPE_LIMITS,
  WEEKDAYS,
  isLinked,
  isOff,
  opensOnHover,
} from '../document/kinds.ts'
import { expandMarks, MAX_MARKS, tooNarrow } from '../document/scene.ts'
import {
  STROKE_CAPS,
  STROKE_JOINS,
  STROKE_VECTOR_EFFECTS,
} from '../document/shapePaint.ts'
import { drawsItems, motionsOf, templateIndex, walk } from '../document/tree.ts'
import { intoOf, landed } from '../document/components.ts'
import { unrollInstances } from './unroll.ts'
import {
  isObj,
  DETAILS_NAME,
  SLUG_RE,
  UNSAFE_FIELDS,
  hasControl,
  shown,
  urlOk,
} from '../document/rules.ts'
import {
  PLACEMENT_EDGES,
  PLACEMENT_MODES,
  effectivePlacement,
} from '../layout/placement.ts'
import { effectiveFreeBoxes } from '../layout/phone.ts'
import { type Registry } from '../registry/index.ts'
import { HOST_LIMITS } from '../registry/limits.ts'
import { checkSiteStyles } from '../style/index.ts'
import { resolveStyles } from '../style/resolveStyles.ts'
import {
  checkColor,
  colorStyles,
  checkSize,
  checkStyle,
  declsOf,
  styleNamed,
  hint,
} from '../style/decl.ts'
import { declPaths, whenDecls, WIDTH_LAYERS } from '../document/layers.ts'
import { isFontRef } from '../style/fonts.ts'
import { stylesOf } from '../style/siteStyles.ts'
import {
  add,
  addComposed,
  givesOpens,
  bad,
  choices,
  fieldsOf,
  idOf,
  innerFirst,
  isInt,
  isNum,
  isStr,
  oneOf,
  only,
  OTHER_LIST,
  OTHER_ROW,
  otherRow,
  sheetBad,
  placeOf,
  specOf,
  toldBefore,
  type Bad,
  type Checks,
  type Ctx,
  type Entry,
  type Obj,
  type Refs,
  type TCtx,
  type Schema,
  type Tree,
  type Which,
} from './common.ts'
import { checkComposedQuery } from './query.ts'
import { checkFocusMarks } from './focusMark.ts'
import { checkAnimates } from './animate.ts'
import { declFonts } from '../style/fonts.ts'
import { checkLettering } from './lettering.ts'
import { checkSummaries, checkSummary } from './summary.ts'
import { checkDisabled, closesBar, OPEN_BAR } from './disabled.ts'
import { checkLinked } from './linked.ts'
import { checkLayerDecls, checkLayerOnly, checkOpenings } from './opening.ts'
import { checkIsland, islandBad } from './islands.ts'
import {
  checkCurrentButton,
  currentProblem,
  checkStates,
  checkTabs,
  claimProblems,
  heldBad,
  listRead,
  listReadSaid,
  stateWordProblems,
  tagProblems,
  triggerBad,
  type StateScope,
} from './states.ts'
import { checkData, refsFor, rowOf, RUN_BIND } from './data.ts'
import { UNIT_HOVER } from './surface.ts'
import {
  appScope,
  checkComposedLive,
  checkLive,
  checkVariantWhen,
  whenBad,
} from './live.ts'
import {
  componentBad,
  cyclicComponents,
  instanceBad,
  partsOf,
  slotPart,
} from './components.ts'

// `rowLayers`, `rowSets`, `repeated` and `rowOf` are `expand`'s own, so a stored node may not hold them
export const NODE_KEYS = fieldsOf<
  Omit<Node, 'rowLayers' | 'rowSets' | 'repeated' | 'rowOf'>
>({
  id: true,
  kind: true,
  name: true,
  slot: true,
  props: true,
  style: true,
  children: true,
  repeat: true,
  each: true,
  bind: true,
  showIf: true,
  showIfAny: true,
  hide: true,
  locked: true,
  origin: true,
  placement: true,
  component: true,
  set: true,
  overrides: true,
  state: true,
  on: true,
  motion: true,
  live: true,
  // these two only let the key through; their values are not checked here
  tool: true,
  acts: true,
  // only lets the key through; Task 6 checks its value and the rules
  required: true,
  accept: true,
  // only lets the key through; validate/surface.ts judges it, and a site refuses it
  action: true,
})

export const EMAIL_RE = /^[^\s?&#<>"']+@[^\s?&#<>"']+$/
export const emailOk = (v: string) => !hasControl(v) && EMAIL_RE.test(v)

export const MATH_TAGS = new Set(
  'math semantics annotation mrow mi mn mo ms mtext mspace msup msub msubsup mfrac msqrt mroot mover munder munderover mtable mtr mtd mstyle mpadded mphantom menclose mmultiscripts mprescripts none'.split(
    ' ',
  ),
)
export const MATH_ATTRS = new Set(
  'display mathvariant stretchy fence separator lspace rspace accent accentunder columnalign rowspacing columnspacing displaystyle scriptlevel width height depth linethickness encoding class xmlns notation minsize maxsize largeop form movablelimits'.split(
    ' ',
  ),
)
export const MATH_TAG =
  /^<(\/?)([A-Za-z][A-Za-z0-9]*)((?:\s+[A-Za-z]+=(?:"[^"<>]*"|'[^'<>]*'))*)\s*(\/?)>/
/** MathML from temml: every `<` opens an allow-listed element with allow-listed, quoted attributes, so no script, handler, link or style gets through. */
export function mathOk(v: unknown): boolean {
  if (typeof v !== 'string' || v.length > 20_000) return false
  for (let i = v.indexOf('<'); i >= 0; i = v.indexOf('<', i + 1)) {
    const m = MATH_TAG.exec(v.slice(i, i + 2000))
    if (!m || !MATH_TAGS.has(m[2])) return false
    if (m[1] && m[3]) return false
    for (const a of m[3].matchAll(/\s([A-Za-z]+)=/g))
      if (!MATH_ATTRS.has(a[1])) return false
  }
  return true
}

export const RUN_KEYS = [
  'text',
  'bind',
  'link',
  'bindHref',
  'style',
  'math',
  'dark',
  'code',
  'lang',
]
export const RUN_STYLE = [
  'weight',
  'italic',
  'underline',
  'upper',
  'color',
  'size',
  'font',
  'letterSpacing',
  'bg',
  'radius',
  'strike',
  'baseline',
  'figures',
  'smallCaps',
  'underlineColor',
  'underlineOffset',
  'nowrap',
]
export const TILES = [
  'dots',
  'grid',
  'lines',
  'diagonal',
  'cross',
  'rings',
  'checks',
  'waves',
  'hexagons',
  'triangles',
  'zigzag',
  'scales',
  'topography',
  'circuit',
  'molecules',
  'cubes',
  'sparkles',
]
export const CODE_RUNS = 4000
export const CODE_CHARS = 100_000
export const isHex6 = (v: unknown) =>
  typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)

/** The shape of a count: how many rows of a list show, or how many it has. Which list is judged with the tree. */
const countOk = (r: Obj) =>
  only(r, ['from', 'list', 'field']) &&
  isStr(r.list) &&
  oneOf(r.field, ['shown', 'total'])

/** Walks one tree without recursing, stopping at the node limit and the registry's depth limit; null if the tree is not made of nodes. */
export function collect(
  c: Ctx,
  root: unknown,
  which: Which,
  comp?: Component,
  /** The fields of the row a page is made from. */
  row?: Schema,
): Tree | null {
  const say = (code: Code, message: string, nodeId?: string, path?: string) =>
    void c.out.push({
      code,
      message,
      ...(nodeId === undefined ? {} : { nodeId }),
      ...(path === undefined ? {} : { path }),
    })
  if (!isObj(root)) {
    say('INVALID_NODE', 'The tree is not made of nodes.')
    return null
  }
  const depth = c.reg.limits.depth
  const entries: Entry[] = []
  const stack: Entry[] = [
    {
      w: root as unknown as Node,
      parent: null,
      depth: 1,
      items: row ? [row] : [],
    },
  ]
  while (stack.length) {
    const e = stack.pop()!
    if (e.depth > depth) {
      say(
        'RESOURCE_LIMIT_EXCEEDED',
        `This layout is nested more than ${depth} deep.${c.site ? ` Nest fewer blocks, or raise limits.depth in culm.json (createRegistry({ limits }) for a host), ${HOST_LIMITS.depth.to} at most.` : ''}`,
        idOf(e.w),
      )
      return null
    }
    // a sheet and what is in it read the row that opened it
    const sheet = isStr(e.w.each) ? c.reg.source(e.w.each)?.fields : undefined
    if (sheet) e.items = [sheet, ...e.items]
    entries.push(e)
    const ch = (e.w as { children?: unknown }).children
    if (ch === undefined) continue
    if (!Array.isArray(ch)) {
      say('INVALID_NODE', 'Its children must be a list.', idOf(e.w), 'children')
      return null
    }
    if (entries.length + stack.length + ch.length > MAX_NODES) {
      say(
        'RESOURCE_LIMIT_EXCEEDED',
        `A tree can hold ${MAX_NODES.toLocaleString('en')} nodes.`,
        idOf(root),
      )
      return null
    }
    // A repeating node's template sees the row it repeats over; in a table that is the last child, so the header rows keep the outer context.
    const row = searchOf(e.w)
      ? SEARCH_ROW
      : isObj(e.w.repeat)
        ? rowOf(c, e.w.repeat, e.items, true)
        : undefined
    const at = templateIndex(e.w)
    for (let i = ch.length - 1; i >= 0; i--) {
      if (!isObj(ch[i])) {
        say(
          'INVALID_NODE',
          'A child is not a node.',
          idOf(e.w),
          `children.${i}`,
        )
        return null
      }
      stack.push({
        w: ch[i] as Node,
        parent: e,
        depth: e.depth + 1,
        items: row && i === at ? [row, ...e.items] : e.items,
      })
    }
  }
  return {
    which,
    root: root as unknown as Node,
    origRoot: root as unknown as Node,
    entries,
    comp,
  }
}

export function checkTrees(
  doc: SiteDocument,
  reg: Registry,
  out: Problem[],
  gpuSettings: Ctx['gpuSettings'],
  site: Ctx['site'],
) {
  const look = doc.look
  const pluginStyles = reg.styles()
  const pluginColors = new Set(pluginStyles.colors.map(c => c.id))
  let styles: SiteStyles
  try {
    styles = resolveStyles(
      stylesOf({
        styles: checkSiteStyles(doc.styles, pluginColors).styles,
        look,
      }),
      look,
      pluginStyles,
    )
  } catch {
    styles = {
      colors: [],
      text: [],
      space: { xs: 4, s: 8, m: 12, l: 20, xl: 32, '2xl': 48 },
      shadows: [],
    }
  }
  const c: Ctx = {
    reg,
    site,
    centre: !!doc.centreMaxWidth,
    effects: new Map(),
    gpuSettings,
    kinds: reg.kinds(),
    styles,
    fonts: new Set(doc.fonts),
    app: appScope(doc),
    out,
    pages: [],
    comps: new Map(),
    compTrees: new Map(),
    cyclic: new Set(),
    layerMemo: new Map(),
    signIn: root => {
      const page = doc.pages.find(
        p => isObj(p) && isObj(p.root) && p.root.id === root.id,
      )
      return site?.hasSignIn
        ? site.hasSignIn(doc, page)
        : holdsSignIn(doc, page ? [page.root] : doc.pages.map(p => p.root))
    },
    stateMemo: new Map(),
    partMemo: new Map(),
  }
  const trees: Tree[] = []
  const take = (t: Tree | null) => void (t && trees.push(t))
  c.header = collect(c, doc.header, 'header') ?? undefined
  c.footer = collect(c, doc.footer, 'footer') ?? undefined
  take(c.header ?? null)
  take(c.footer ?? null)
  for (const p of doc.pages) {
    const t = collect(
      c,
      p.root,
      'page',
      undefined,
      typeof p.each === 'string' ? reg.source(p.each)?.fields : undefined,
    )
    take(t)
    if (t) {
      t.page = p.id
      c.pages.push(t)
    }
  }
  for (const comp of doc.components) {
    if (!isObj(comp)) continue
    const t = collect(c, comp.root, 'component', comp)
    take(t)
    if (t && typeof comp.id === 'string' && !c.comps.has(comp.id)) {
      c.comps.set(comp.id, comp)
      c.compTrees.set(comp.id, t)
    }
  }
  c.searched = new Set(
    trees
      .flatMap(t => t.entries)
      .flatMap(e => {
        const f = searchOf(e.w)?.field
        return typeof f === 'string' ? [f, f.split('.').at(-1)!] : []
      }),
  )
  c.cyclic = cyclicComponents([...c.comps.values()])
  const seen = new Map<string, Tree>()
  for (const t of trees)
    checkTree(c, t, t.which === 'component' ? new Map() : seen)
  if (out.length) return
  // before the forms are judged with their fields, which are not in the form they seem to be in
  out.push(...(c.site?.nestedForms?.(doc) ?? []))
  if (out.length) return
  doc = c.site?.withEffects?.(c, trees, doc) ?? doc
  const components = [...c.comps.values()]
  const env = { fonts: doc.fonts, styles: c.styles, kinds: c.kinds }
  const compMemo = new Map<Tree, { tree: Node; over: boolean }>()
  const composed = (t: Tree) => {
    let hit = compMemo.get(t)
    if (!hit) {
      const budget = { n: 0, over: false }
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
      hit = { tree, over: budget.over }
      compMemo.set(t, hit)
    }
    return hit
  }
  checkComposedTrees(c, trees, composed, components)
  c.site?.checkComposedDialogs?.(c, trees, composed, components, env)
  c.site?.checkComposedMotions?.(c, trees, doc.fonts, doc.look.dark, composed)
  checkComposedLive(c, trees, composed)
  checkFocusMarks(c, trees, composed, components)
  checkSummaries(c, trees, composed)
  checkOpenings(c, trees, composed, components)
  checkAnimates(c, trees, composed, components)
  checkLettering(c, trees, composed, components)
  checkLayerDecls(c, trees, composed, components)
  checkLinked(c, trees, composed, components)
  checkDisabled(c, trees, composed, components)
  c.site?.checkComposedRows?.(c, trees, composed)
  c.site?.checkComposedLayers?.(c, trees, composed)
  c.site?.checkHeadingAnchors?.(c, trees, composed, doc)
  c.site?.checkPageMenus?.(c, trees, doc)
  c.site?.checkSearch?.(c, trees, composed)
  c.site?.checkFollows?.(c, trees, composed, components)
  c.site?.checkComposedStarts?.(c, trees, composed, components)
  checkComposedQuery(c, trees, composed, components)
  c.site?.checkTools?.(c, trees, doc, reg)
  return doc
}

export const an = (label: string) =>
  `${/^[aeiou]/i.test(label) ? 'an' : 'a'} ${label.toLowerCase()}`
const textStyleBad = (c: Ctx, id: unknown) =>
  `Its text style ${choices([id])} is not one this site has: ${choices(c.styles.text.map(x => x.id))}.`

/** A shape's shadow names a site shadow; it feeds `drop-shadow()`, which takes one layer. */
function shapeShadowProblem(
  c: Ctx,
  pr: Record<string, unknown>,
): string | undefined {
  if (typeof pr.shadow !== 'string') return undefined
  const sh = c.styles.shadows.find(x => x.id === pr.shadow)
  if (!sh)
    return `Its shadow ${choices([pr.shadow])} is not one this site has: ${choices(c.styles.shadows.map(x => x.id))}.`
  return Array.isArray(sh.value) && sh.value.length > 1
    ? `Its shadow has ${sh.value.length} layers; a shape takes a one-layer shadow.`
    : undefined
}

function checkComposedTrees(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
  components: Component[],
) {
  const badVariantTags = new Set<string>()
  // a part whose own master or a variant patch is already refused for current, so its use is not told again
  const badCurrent = new Set<string>()
  // the same for a submit or a link the compiler would drop, told once in the master or the variant
  const badSubmit = new Set<string>()
  const badLink = new Set<string>()
  const badOpenOn = new Set<string>()
  // a part an inner use already left with an icon size and no icon
  const badIcon = new Set<string>()
  // state words, by place and sentence: one part can clash in several
  const badWords = new Set<string>()
  for (const comp of components)
    for (const { w } of c.compTrees.get(comp.id)?.entries ?? []) {
      if (currentProblem(w)) badCurrent.add(`${comp.id}|${w.id}`)
      if (submitDropped(w, undefined)) badSubmit.add(`${comp.id}|${w.id}`)
      if (linkDropped(w)) badLink.add(`${comp.id}|${w.id}`)
      if (openOnDropped(w)) badOpenOn.add(`${comp.id}|${w.id}`)
    }
  for (const comp of components) {
    const ct = c.compTrees.get(comp.id)
    if (!ct || !comp.variants.length) continue
    const before = c.out.length
    let parts: Map<string, Node> | undefined
    const entryOf = new Map(ct.entries.map(e => [e.w, e]))
    const holders = ct.entries.filter(e => e.w.state?.length)
    comp.variants.forEach((v, vi) => {
      if (!isObj(v) || !isObj(v.patch)) return
      // a look can give a block a word that a state below it uses
      const told = new Set<string>()
      for (const e of holders)
        for (let a = e.parent; a; a = a.parent) {
          const id = a.w.id
          const props = Object.hasOwn(v.patch, id)
            ? v.patch[id]!.props
            : undefined
          if (!props) continue
          const above = { w: { ...a.w, props }, parent: null }
          for (const { name } of e.w.state!) {
            const msg = heldBad({ w: e.w, parent: above }, name)
            if (!msg) continue
            badWords.add(`${comp.id}|${e.w.id}|${msg}`)
            const path = `variants.${vi}.patch.${id.slice(0, 40)}.props.${name}`
            if (!told.has(path)) add(c, ct.root, msg, path)
            told.add(path)
          }
        }
      for (const [partId, o] of Object.entries(v.patch)) {
        if (
          !isObj(o) ||
          !isObj(o.props) ||
          ![
            'tag',
            'done',
            'busy',
            'chunk',
            'current',
            'type',
            'link',
            'command',
            'opens',
            'openOn',
            'tabs',
          ].some(k => (o.props as Record<string, unknown>)[k] !== undefined)
        )
          continue
        const part = (parts ??= partsOf(c, comp)).get(partId)
        if (!part) continue
        const patched = {
          ...part,
          props: { ...(isObj(part.props) ? part.props : {}), ...o.props },
        }
        const where = (path: string) =>
          `variants.${vi}.patch.${partId.slice(0, 40)}.${path}`
        if (o.props.tag !== undefined)
          tagProblems(patched, (msg, path) => {
            badVariantTags.add(`${comp.id}|${partId}`)
            add(c, ct.root, msg, where(path))
          })
        claimProblems(
          c,
          ct,
          {
            w: patched,
            parent: entryOf.get(part)?.parent ?? null,
          },
          (msg, path) => {
            badWords.add(`${comp.id}|${partId}|${msg}`)
            add(c, ct.root, msg, where(path))
          },
        )
        const m =
          o.props.current === undefined ? undefined : currentProblem(patched)
        if (m && !currentProblem(part)) {
          badCurrent.add(`${comp.id}|${partId}`)
          add(c, ct.root, m, where('props.current'))
        }
        if (
          submitDropped(patched, undefined) &&
          !submitDropped(part, undefined)
        ) {
          badSubmit.add(`${comp.id}|${partId}`)
          add(c, ct.root, SUBMIT_ONLY, where('props.type'))
        }
        if (linkDropped(patched) && !linkDropped(part)) {
          badLink.add(`${comp.id}|${partId}`)
          add(c, ct.root, LINK_COMMAND, where('props.link'))
        }
        if (openOnDropped(patched) && !openOnDropped(part)) {
          badOpenOn.add(`${comp.id}|${partId}`)
          add(c, ct.root, OPEN_ON, where('props.openOn'))
        }
      }
    })
    c.site?.own?.(c.out, before, ct.origRoot ?? ct.root)
  }
  if (!trees.some(t => t.entries.some(e => e.w.kind === 'instance'))) return
  const hdr = c.header ? composed(c.header).tree : undefined
  const ftr = c.footer ? composed(c.footer).tree : undefined
  const hasDynamicComp = [...c.comps.values()].some(
    comp =>
      comp.variants.length > 0 ||
      comp.props.length > 0 ||
      (c.compTrees.get(comp.id)?.entries ?? []).some(({ w }) => {
        const pr = isObj(w.props) ? w.props : {}
        return (
          w.kind === 'free' ||
          w.kind === 'embed' ||
          w.kind === 'island' ||
          pr.tag !== undefined ||
          pr.done !== undefined ||
          pr.busy !== undefined ||
          pr.chunk !== undefined ||
          w.state !== undefined ||
          (isObj(w.bind) && w.bind.tag !== undefined) ||
          (w.kind === 'button' &&
            Array.isArray(w.on) &&
            w.on.some(
              x =>
                isObj(x) && isObj(x.do) && ('filter' in x.do || 'copy' in x.do),
            )) ||
          (w.kind === 'shape' &&
            (pr.shadow !== undefined ||
              (isObj(pr.geometry) &&
                'type' in pr.geometry &&
                pr.geometry.type === 'group'))) ||
          (w.kind === 'text' && pr.textStyle !== undefined) ||
          (w.kind === 'details' && pr.name !== undefined) ||
          (w.kind === 'button' && pr.opens !== undefined) ||
          (w.kind === 'button' && pr.type === 'submit') ||
          (w.kind === 'instance' && w.overrides !== undefined) ||
          declsOf(w.style).some(d => d?.reveal || d?.side !== undefined)
        )
      }),
  )
  // components first, so a nested override is told at its inner use before the page use of that component
  for (const t of innerFirst(c, trees)) {
    if (!t.entries.some(e => e.w.kind === 'instance')) continue
    const hasOverrides = t.entries.some(
      ({ w }) =>
        w.kind === 'instance' &&
        (w.set !== undefined || w.overrides !== undefined),
    )
    if (!hasDynamicComp && !hasOverrides) continue
    const { tree, over } = composed(t)
    const authored = new Map(t.entries.map(e => [e.w.id, e.w]))
    if (over) continue
    const before = c.out.length
    const targets = new Map<string, Node>()
    for (const r of t.which === 'component'
      ? [tree]
      : [tree, hdr, ftr].filter((x): x is Node => !!x))
      walk(r, x => void targets.set(x.id, x))
    // the parts a use of this tree gives an `on`: a trigger is judged with what is around it, which only the composed tree has
    const given = new Set<string>()
    const ids = new Set<string>()
    walk(tree, x => void ids.add(x.id))
    for (const { w } of t.entries)
      for (const [part, o] of Object.entries(
        w.kind === 'instance' ? (w.overrides ?? {}) : {},
      )) {
        if (!Array.isArray(o?.on)) continue
        const use = t.comp && w !== t.root ? `${tree.id}.${w.id}` : w.id
        let at = `${use}.${part}`
        while (!ids.has(at) && at.length > use.length)
          at = at.slice(0, at.lastIndexOf('.'))
        given.add(at)
      }
    const here = new Map<string, Node>()
    if (given.size) walk(tree, x => void here.set(x.id, x))
    const parentMap = new Map<Node, Node | null>()
    const scopes = new Map<Node, StateScope>()
    walk(tree, (w, parent) => {
      parentMap.set(w, parent)
      const say = (message: string, path?: string, code?: Code) =>
        addComposed(c, t, authored, tree, w, message, path, code)
      const pr = isObj(w.props) ? w.props : {}
      const gt = isObj(pr.geometry)
        ? (pr.geometry as { type?: unknown; combine?: unknown })
        : undefined
      if (
        w.kind === 'shape' &&
        gt?.type === 'group' &&
        gt.combine === 'subtract'
      )
        for (const cutter of (w.children ?? []).slice(1))
          if (cutter.motion !== undefined)
            addComposed(
              c,
              t,
              authored,
              tree,
              cutter,
              'A mask cutter part in a subtract shape cannot carry motion.',
              'motion',
            )
      if (w.kind === 'free')
        for (const l of ['desktop', 'tablet', 'phone'] as const)
          try {
            effectiveFreeBoxes(w, l)
          } catch {
            say(
              "There is no room for these blocks within the layout's 1,000 rows.",
            )
            break
          }
      if (w.kind === 'shape') {
        const m = shapeShadowProblem(c, pr)
        if (m) say(m, 'props.shadow')
      }
      if (
        w.kind === 'text' &&
        pr.textStyle !== undefined &&
        !c.styles.text.some(x => x.id === pr.textStyle)
      )
        say(textStyleBad(c, pr.textStyle), 'props.textStyle')
      if (
        w.kind === 'details' &&
        pr.name !== undefined &&
        !(typeof pr.name === 'string' && DETAILS_NAME.test(pr.name))
      )
        say(
          'Its name must be 1 to 32 lowercase letters, digits and dashes.',
          'props.name',
        )
      if (
        w.kind === 'embed' &&
        typeof pr.provider === 'string' &&
        Object.hasOwn(EMBEDS, pr.provider) &&
        typeof pr.id === 'string' &&
        !embedIdOk(pr.provider, pr.id)
      )
        say('Its id is not a valid id for that provider.', 'props.id')
      // a field a use or a look changed is checked with its form, as an authored one is
      if (w.kind === 'field' && authored.get(w.id)?.kind !== 'field') {
        const up = (x: Node | null): Entry | null =>
          x && ({ w: x, parent: up(parentMap.get(x) ?? null) } as Entry)
        checkField({ w, parent: up(parent) } as Entry, say)
        c.site?.checkRangeHandles?.(w, say)
        c.site?.checkFileField?.(w, say)
      }
      // an island a component use put together: the use may have changed which island a part names, how it runs or what it is set to
      if (w.kind === 'island') {
        const fromComp = authored.get(w.id)?.kind !== 'island'
        if (fromComp)
          islandBad(
            c,
            w,
            say,
            (f, v, k) => propBad(c, f, v, k, () => 'ok'),
            ({ code, message, path, ...more }) => {
              addComposed(c, t, authored, tree, w, message, path, code)
              Object.assign(c.out.at(-1)!, more)
            },
            t,
          )
        for (let a = parent; a; a = parentMap.get(a) ?? null)
          if (
            a.kind === 'island' &&
            (fromComp || authored.get(a.id)?.kind !== 'island')
          ) {
            say("An island cannot sit inside another island's fallback.")
            break
          }
      }
      if (
        w.kind === 'button' &&
        typeof pr.opens === 'string' &&
        (typeof pr.command === 'string' || opensOnHover(w))
      ) {
        const hover = opensOnHover(w)
        const target = targets.get(pr.opens)
        const layer = isObj(target?.props) ? target.props.layer : undefined
        if (!target)
          say(
            'It points at a node that is not in this tree, the header or the footer.',
            'props.opens',
          )
        else if (
          pr.command === 'show-modal' || pr.command === 'close'
            ? layer !== 'dialog'
            : !(layer === 'popover-auto' || layer === 'popover-manual')
        )
          say(
            hover
              ? HOVER_TARGET
              : 'It points at a node that cannot take that command.',
            hover || givesOpens(c, t, authored, tree, w)
              ? 'props.opens'
              : 'props.command',
          )
      }
      const scope = { w, parent: (parent && scopes.get(parent)) ?? null }
      scopes.set(w, scope)
      if (given.has(w.id)) {
        const at = { ...t, targets, here, closers: new Set<unknown>() }
        w.on?.forEach((trig, i) => {
          const m = triggerBad(c, at, scope as Entry, trig)
          const read = m ? undefined : listRead(c, at, trig)
          if (read) say(listReadSaid(read), `on.${i}.do`)
          else if (typeof m === 'string') say(m, `on.${i}`)
          else if (m)
            say(m.message, m.path ? `on.${i}.${m.path}` : `on.${i}`, m.code)
        })
      }
      // a use can bring a setting under a state, or a state under a setting, on blocks the page wrote too
      stateWordProblems(
        c,
        t,
        scope,
        (msg, path) => {
          const at = placeOf(c, t, authored, tree, w)
          const key = (k?: string) => k && `${k}|${msg}`
          if (!toldBefore(badWords, { used: key(at.used), own: key(at.own) }))
            say(msg, path)
        },
        hdr?.state ?? [],
      )
      const from = authored.get(w.id)
      // a use, a set value or a look can bring a second of the effects that share the ::after, or a bad/multi-word tag
      if (!from || from.kind === 'instance') {
        checkAfterEffects(w, say)
        const at = placeOf(c, t, authored, tree, w)
        let iconTold: boolean | undefined
        checkIconSize(w, (msg, path) => {
          iconTold ??= toldBefore(badIcon, at)
          if (!iconTold) say(msg, path)
        })
        let tagTold: boolean | undefined
        tagProblems(w, (msg, path) => {
          tagTold ??= toldBefore(badVariantTags, at)
          if (!tagTold) say(msg, path)
        })
        const cur = currentProblem(w)
        if (cur && !toldBefore(badCurrent, at)) say(cur, 'props.current')
        // a use, a variant or a set value can bring a submit or a link the compiler drops; the composed tree sees the form a component's own tree cannot
        let fm: boolean | undefined =
          t.which === 'component' ? undefined : false
        for (let a = parent; a; a = parentMap.get(a) ?? null)
          if (a.kind === 'form') fm = true
        if (submitDropped(w, fm) && !toldBefore(badSubmit, at))
          say(SUBMIT_ONLY, 'props.type')
        if (linkDropped(w) && !toldBefore(badLink, at))
          say(LINK_COMMAND, 'props.link')
        if (openOnDropped(w) && !toldBefore(badOpenOn, at))
          say(OPEN_ON, 'props.openOn')
      }
      if (w.style !== undefined) {
        // a use's override can add the follow or the pulse to a part that holds the other
        if (
          (!from || from.kind === 'instance') &&
          declsOf(w.style).some(d => d?.follow?.scale) &&
          beats(w.style)
        )
          say(BEAT_FOLLOW, 'style')
        if (
          declsOf(w.style).some(d => d?.reveal) &&
          !(t.which === 'footer' && !parent)
        )
          say("Reveal belongs on the footer's top block only.", 'style')
        if (
          declsOf(w.style).some(d => d?.side !== undefined) &&
          !(t.which === 'header' && (!parent || parent === tree))
        )
          say("Side belongs on the header's top blocks only.", 'style')
      }
    })
    c.site?.own?.(c.out, before, t.origRoot ?? t.root)
  }
}

export function checkTree(c: Ctx, t0: Tree, seen: Map<string, Tree>) {
  const before = c.out.length
  const targets = new Map<string, Node>()
  for (const x of t0.which === 'component' ? [t0] : [t0, c.header, c.footer])
    for (const e of x?.entries ?? []) targets.set(e.w.id, e.w)
  const closers = new Set<unknown>()
  for (const e of t0.entries) {
    if (closesBar(e.w) && !isOff(e.w)) closers.add(e.w.props!.opens)
  }
  const here = new Map(t0.entries.map(e => [e.w.id, e.w]))
  const t: TCtx = { ...t0, targets, closers, here }
  for (const e of t.entries) checkId(c, t0, e, seen)
  for (const e of t.entries) checkNode(c, t, e)
  checkTabs(c, t)
  checkCurrentButton(c, t)
  if (t.comp) checkVariantWhen(c, t.root, t.comp.variants, t.comp.id)
  if (t.comp)
    for (const b of componentBad(c, t))
      c.out.push({
        code: 'INVALID_NODE',
        message: b.message,
        nodeId: idOf(t.root),
        ...(b.path === undefined ? {} : { path: b.path }),
      })
  if (c.out.length === before)
    for (const e of t.entries)
      if (e.w.kind === 'free')
        for (const l of ['desktop', 'tablet', 'phone'] as const)
          try {
            effectiveFreeBoxes(e.w, l)
          } catch {
            c.out.push({
              code: 'INVALID_NODE',
              message:
                "There is no room for these blocks within the layout's 1,000 rows.",
              nodeId: idOf(e.w),
            })
            break
          }
  c.site?.own?.(c.out, before, t0.root)
}

export function checkId(c: Ctx, t: Tree, e: Entry, seen: Map<string, Tree>) {
  const { w } = e
  // A node with an origin starts a block: its descendants are named `<rootId>.<localId>`.
  const root =
    w.origin !== undefined && typeof w.id === 'string' && ID_RE.test(w.id)
  e.ns = root ? w.id : e.parent?.ns
  const id = w.id as unknown
  const ok = (() => {
    if (typeof id !== 'string') return false
    const [a, b, ...more] = id.split('.')
    return b === undefined
      ? ID_RE.test(a)
      : !more.length && a === e.ns && ID_RE.test(a) && ID_RE.test(b)
  })()
  if (!ok)
    add(
      c,
      w,
      `Its id "${idOf(w) ?? '?'}" must be 1 to 20 lowercase letters and digits.`,
      'id',
    )
  else if (seen.has(id as string)) {
    const first = seen.get(id as string)!
    add(
      c,
      w,
      t.comp
        ? `Its id "${idOf(w)}" is already used by another node of this component: give one of them another id.`
        : `Its id "${idOf(w)}" is already used by another node, in ${first === t ? 'the same tree' : first.page === undefined ? `the ${first.which}` : `page "${first.page.slice(0, 40)}"`}. An id is used once across the header, the footer and every page: give one of them another id.`,
      'id',
    )
  } else seen.set(id as string, t)
}

/** Where a node sits: what goes in an instance's slot sits in the slot part, so that part's kind decides what fits. */
export function placedIn(c: Ctx, e: Entry): Node | null {
  const p = e.parent?.w
  if (p?.kind !== 'instance') return p ?? null
  const comp = c.comps.get(p.component as string)
  return (comp && slotPart(c, comp, e.w)) || p
}
export const hideOk = (h: unknown) =>
  isObj(h) &&
  Object.keys(h).every(
    k => (k === 'phone' || k === 'tablet' || k === 'desktop') && h[k] === true,
  )
export const sizeOk = (v: unknown) =>
  checkSize(v) !== undefined &&
  (typeof v === 'string' || (isObj(v) && only(v, ['n', 'unit'])))

export function boxBad(b: unknown, cols: number): string | null {
  if (!isObj(b) || !only(b, ['x', 'y', 'w', 'h', 'z']))
    return 'has a position that is not a box.'
  if (!isInt(b.x, 0, cols - 1) || !isInt(b.w, 1, cols) || b.x + b.w > cols)
    return 'has a position outside the columns of its layout.'
  if (!isInt(b.y, 0, 999) || !isInt(b.h, 1, 200) || !isInt(b.z, -9999, 9999))
    return 'has a position with a row or layer that is out of range.'
  return null
}

export function slotBad(
  w: Node,
  parent: { kind: Kind; props?: unknown } | null,
): string | null {
  const s = w.slot as unknown
  if (!isObj(s))
    return `has no slot, which says where it sits: write "slot": ${parent?.kind === 'free' ? '{ "x": 0, "y": 0, "w": 1, "h": 1, "z": 0 }, in columns and rows of the free layout' : parent?.kind === 'shape' ? '{ "x": 0, "y": 0, "w": 1, "h": 1 }, in the units of its group' : '{} for the usual place'}.`
  if (!parent)
    return Object.keys(s).length
      ? 'is the top of the tree and cannot have a position.'
      : null
  const keys = Object.keys(s)
  switch (parent.kind) {
    case 'free': {
      const pc = isObj(parent.props) ? parent.props.cols : undefined
      const cols = isInt(pc, 1, 24) ? pc : 24
      if (
        keys.some(
          k => !['x', 'y', 'w', 'h', 'z', 'tablet', 'phone'].includes(k),
        )
      )
        return `has a slot key a free layout does not take: ${choices(keys.filter(k => !['x', 'y', 'w', 'h', 'z', 'tablet', 'phone'].includes(k)))}. It takes "x", "y", "w", "h", "z", "tablet" and "phone".`
      const { tablet, phone, ...desktop } = s
      return (
        boxBad(desktop, cols) ??
        (tablet === undefined ? null : boxBad(tablet, cols)) ??
        (phone === undefined ? null : boxBad(phone, cols))
      )
    }
    case 'row':
    case 'column':
    case 'list':
    case 'form':
      if (keys.some(k => !['grow', 'basis', 'align'].includes(k)))
        return `has a slot key a ${parent.kind} does not take: ${choices(keys.filter(k => !['grow', 'basis', 'align'].includes(k)))}. It takes "grow", "basis" and "align".`
      if (s.grow !== undefined && !isNum(s.grow, 0, 12))
        return 'has a grow value outside 0 to 12.'
      if (s.basis !== undefined && !sizeOk(s.basis))
        return `has a slot basis that is not a size. It takes ${hint('width')}.`
      if (
        s.align !== undefined &&
        !oneOf(s.align, ['start', 'center', 'end', 'stretch'])
      )
        return 'has a slot align that is not "start", "center", "end" or "stretch".'
      return null
    case 'grid':
      if (keys.some(k => !['cols', 'rows'].includes(k)))
        return `has a slot key a grid does not take: ${choices(keys.filter(k => !['cols', 'rows'].includes(k)))}. It takes "cols" (1 to 12) and "rows" (1 to 6), how many cells it spans.`
      if (
        (s.cols !== undefined && !isInt(s.cols, 1, 12)) ||
        (s.rows !== undefined && !isInt(s.rows, 1, 6))
      )
        return 'has a slot that spans too much: cols is a whole number from 1 to 12, and rows from 1 to 6.'
      return null
    case 'shape':
      return keys.length === 4 &&
        only(s, ['x', 'y', 'w', 'h']) &&
        isNum(s.x, -10000, 10000) &&
        isNum(s.y, -10000, 10000) &&
        isNum(s.w, 0, 10000) &&
        s.w > 0 &&
        isNum(s.h, 0, 10000) &&
        s.h > 0
        ? null
        : 'must sit in its group by x, y, w and h.'
    default:
      return keys.length
        ? `has a slot with ${choices(keys)}, but its parent places children by order: leave the slot empty.`
        : null
  }
}

export function linkBad(v: unknown): string | null {
  const shape =
    'has a link that is not a page, file, web address or email. A link is exactly one of { "page": "/about" }, { "url": "https://…" }, { "email": "name@example.org" } or { "file": "<file id>" }.'
  if (!isObj(v) || Object.keys(v).length !== 1) return shape
  if (Object.hasOwn(v, 'page'))
    return isStr(v.page) && SLUG_RE.test(v.page)
      ? null
      : 'links to a page address that is not valid. It is the address of the page, its slug and not its id, with a slash in front: { "page": "/about" }.'
  if (Object.hasOwn(v, 'file'))
    return isStr(v.file) && v.file
      ? null
      : 'links to a file that is not named: { "file": "<file id>" }.'
  if (Object.hasOwn(v, 'url'))
    return isStr(v.url, 2000) && urlOk(v.url)
      ? null
      : 'has a web address that is not allowed.'
  if (Object.hasOwn(v, 'email'))
    return isStr(v.email) && emailOk(v.email)
      ? null
      : 'has an email address that is not valid.'
  return shape
}

/** The problems with a style, each with the path of its field. */
export function styleBad(
  c: Checks,
  kind: Kind,
  style: unknown,
  /** The node carries a `link` (see `specFor`). */
  linked = false,
  /** The part a change is for scrolls by its own style. */
  scrolling = false,
): { message: string; path: string }[] {
  const r = checkStyle(kind, style, c.styles, c.kinds, linked, scrolling)
  const out = r.problems.map(p => ({
    message: `Its ${p}.`,
    path: /^style(?:\.[A-Za-z0-9_]+|\[\d+\])*/.exec(p)?.[0] ?? 'style',
  }))
  // `opening` is the base layer's: the decl's own check does not know which layer it is in
  for (const [path, d] of declPaths(r.style))
    if (path !== 'style.base' && d.transition?.opening)
      out.push({
        message:
          'Its transition opening applies on the base layer only: move it to base.',
        path: `${path}.transition`,
      })
  for (const f of declsOf(r.style).flatMap(declFonts)) {
    if (!f.startsWith('sys:') && !c.fonts.has(f))
      out.push({
        message: `Its style uses the font ${choices([f])}, which the site does not have: it takes ${choices(['sys:sans', 'sys:serif', 'sys:mono', ...c.fonts].filter((x, i, a) => a.indexOf(x) === i))}.`,
        path: 'style',
      })
  }
  return out
}

/** Path data: commands, numbers and separators only, so nothing typed can close the element or add an attribute. */
const PATH_RE = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\s-]+$/
const pair = (v: unknown, lo: number, hi: number): v is [number, number] =>
  Array.isArray(v) && v.length === 2 && v.every(x => isNum(x, lo, hi))
/** A size in drawing units (1 to 10,000 each way). */
const viewOk = (v: unknown) => v === undefined || pair(v, 1, 10000)

/** What each geometry takes, for the refusal of one that is not right. */
const GEOMETRY: Record<string, string> = {
  rect: 'radius? (0 to 9999, or four of them), view?',
  ellipse: 'view?',
  polygon: 'sides (3 to 12), rotate? (-360 to 360)',
  star: 'points (3 to 24), inner (0.1 to 0.95), rotate? (-360 to 360)',
  line: 'from and to ([x, y], each 0 to 100), view?',
  blob: 'seed (a whole number from 0), smooth? (0 to 1), points? (3 to 12)',
  path: `d (SVG path data of at most ${SHAPE_LIMITS.path} characters), view?`,
  group: 'view?, combine? ("layer", "union" or "subtract")',
  scene: 'view?',
  curve:
    'points (2 to 128 of [x, y]), closed? (true or false), tension? (0 to 1), view?',
  arc: 'start and end (-720 to 720), cx?, cy?, r? (0.5 to 10000), inner? (0 to 10000), view?',
  wave: 'amp (0 to 5000), freq (0.1 to 64), phase? (-100 to 100), y?, closeBottom? (true or false), view?',
  chart:
    'chart ("bar", "line", "area", "spark" or "donut"), series (1 to 8 of {"name"?, "values": 1 to 64 numbers, "color"?}), labels? (at most 64 texts), grid?, legend?, colors? (a donut only), min?, max? (numbers, not on a donut), format? ({"currency"?: three capital letters, "unit"?: 1 to 12 characters}), dir? ("ltr" or "rtl"), phone? ({"view": [width, height]}), view?',
  diagram:
    'nodes (1 to 32 of {"id", "label", "sub"?, "col"?, "row"?, "fill"?}), edges (at most 64 of [from id, to id, label?]), dir? ("LR" or "TB"), view?',
  contours:
    'seed (a whole number from 0), bands? (2 to 24), scale? (0.25 to 4), view?',
  stamp:
    'text (1 to 120 characters), center? (at most 40), rings? (1 or 2), teeth? (8 to 64), rotate? (-360 to 360), view?',
}
const wrongGeometry = (type: string) =>
  `is not valid for its type. A ${type} takes ${GEOMETRY[type]}${GEOMETRY[type]!.includes('view?') ? '; view is [width, height]' : ''}.`

/** The problem with a shape's geometry, or null. Each geometry names its own keys; any other is refused. */
export function geometryBad(v: unknown): string | null {
  if (!isObj(v) || typeof v.type !== 'string')
    return 'is not a geometry with a type.'
  const keys = (...k: string[]) => only(v, ['type', ...k])
  const ok = (good: boolean) => (good ? null : wrongGeometry(v.type as string))
  switch (v.type) {
    case 'rect':
      return ok(
        keys('radius', 'view') &&
          viewOk(v.view) &&
          (v.radius === undefined ||
            isNum(v.radius, 0, 9999) ||
            (Array.isArray(v.radius) &&
              v.radius.length === 4 &&
              v.radius.every(x => isNum(x, 0, 9999)))),
      )
    case 'ellipse':
      return ok(keys('view') && viewOk(v.view))
    case 'polygon':
      return ok(
        keys('sides', 'rotate') &&
          isInt(v.sides, 3, 12) &&
          (v.rotate === undefined || isNum(v.rotate, -360, 360)),
      )
    case 'star':
      return ok(
        keys('points', 'inner', 'rotate') &&
          isInt(v.points, 3, 24) &&
          isNum(v.inner, 0.1, 0.95) &&
          (v.rotate === undefined || isNum(v.rotate, -360, 360)),
      )
    case 'line':
      return ok(
        keys('from', 'to', 'view') &&
          pair(v.from, 0, 100) &&
          pair(v.to, 0, 100) &&
          viewOk(v.view),
      )
    case 'blob':
      return ok(
        keys('seed', 'smooth', 'points') &&
          isInt(v.seed, 0, 2147483647) &&
          (v.smooth === undefined || isNum(v.smooth, 0, 1)) &&
          (v.points === undefined || isInt(v.points, 3, 12)),
      )
    case 'path':
      return ok(
        keys('d', 'view') &&
          typeof v.d === 'string' &&
          v.d.length <= SHAPE_LIMITS.path &&
          PATH_RE.test(v.d) &&
          viewOk(v.view),
      )
    case 'group':
      return ok(
        keys('view', 'combine') &&
          viewOk(v.view) &&
          (v.combine === undefined ||
            oneOf(v.combine, ['layer', 'union', 'subtract'])),
      )
    case 'scene':
      return ok(keys('view') && viewOk(v.view))
    case 'curve':
      return ok(
        keys('points', 'closed', 'tension', 'view') &&
          Array.isArray(v.points) &&
          v.points.length >= 2 &&
          v.points.length <= 128 &&
          v.points.every(p => pair(p, -10000, 10000)) &&
          (v.closed === undefined || typeof v.closed === 'boolean') &&
          (v.tension === undefined || isNum(v.tension, 0, 1)) &&
          viewOk(v.view),
      )
    case 'arc':
      return ok(
        keys('cx', 'cy', 'r', 'inner', 'start', 'end', 'view') &&
          isNum(v.start, -720, 720) &&
          isNum(v.end, -720, 720) &&
          (v.cx === undefined || isNum(v.cx, -10000, 10000)) &&
          (v.cy === undefined || isNum(v.cy, -10000, 10000)) &&
          (v.r === undefined || isNum(v.r, 0.5, 10000)) &&
          (v.inner === undefined || isNum(v.inner, 0, 10000)) &&
          viewOk(v.view),
      )
    case 'wave':
      return ok(
        keys('y', 'amp', 'freq', 'phase', 'closeBottom', 'view') &&
          (v.y === undefined || isNum(v.y, -10000, 10000)) &&
          isNum(v.amp, 0, 5000) &&
          isNum(v.freq, 0.1, 64) &&
          (v.phase === undefined || isNum(v.phase, -100, 100)) &&
          (v.closeBottom === undefined || typeof v.closeBottom === 'boolean') &&
          viewOk(v.view),
      )
    case 'chart': {
      if (!(
        keys(
          'chart',
          'series',
          'labels',
          'view',
          'grid',
          'legend',
          'colors',
          'min',
          'max',
          'format',
          'dir',
          'phone',
        ) &&
        oneOf(v.chart, ['bar', 'line', 'area', 'spark', 'donut']) &&
        Array.isArray(v.series) &&
        v.series.length >= 1 &&
        v.series.length <= 8 &&
        v.series.every(
          s =>
            isObj(s) &&
            only(s, ['name', 'values', 'color']) &&
            (s.name === undefined || isStr(s.name, 40)) &&
            Array.isArray(s.values) &&
            s.values.length >= 1 &&
            s.values.length <= 64 &&
            s.values.every(x => isNum(x, -1e9, 1e9)),
        ) &&
        (v.labels === undefined ||
          (Array.isArray(v.labels) &&
            v.labels.length <= 64 &&
            v.labels.every(l => isStr(l, 40)))) &&
        (v.grid === undefined || typeof v.grid === 'boolean') &&
        (v.legend === undefined || typeof v.legend === 'boolean') &&
        (v.min === undefined || isNum(v.min, -1e9, 1e9)) &&
        (v.max === undefined || isNum(v.max, -1e9, 1e9)) &&
        (v.dir === undefined || oneOf(v.dir, ['ltr', 'rtl'])) &&
        (v.format === undefined ||
          (isObj(v.format) &&
            only(v.format, ['currency', 'unit']) &&
            (v.format.currency === undefined ||
              (isStr(v.format.currency) &&
                /^[A-Z]{3}$/.test(v.format.currency))) &&
            (v.format.unit === undefined ||
              (isStr(v.format.unit, 12) && v.format.unit !== '')))) &&
        viewOk(v.view)
      ))
        return wrongGeometry(v.type)
      if (
        v.phone !== undefined &&
        !(
          isObj(v.phone) &&
          only(v.phone, ['view']) &&
          pair(v.phone.view, 1, 10000)
        )
      )
        return 'has a phone that is not { "view": [width, height] }.'
      if (v.chart === 'donut' && v.series.length > 1)
        return 'is a donut with more than one series, and a donut draws one: put every value in the first series, and its name in labels.'
      if (v.colors !== undefined) {
        if (v.chart !== 'donut')
          return 'has colors, which only a donut takes: set color on each series.'
        if (
          !Array.isArray(v.colors) ||
          v.colors.length > 64 ||
          v.colors.some(x => checkColor(x) === undefined)
        )
          return 'names a slice colour that is not allowed.'
        if (
          v.colors.length < (v.series[0] as { values: unknown[] }).values.length
        )
          return 'has fewer colors than values: give a donut one colour for each slice.'
      }
      for (const s of v.series)
        if (
          isObj(s) &&
          s.color !== undefined &&
          checkColor(s.color) === undefined
        )
          return 'names a chart series colour that is not allowed.'
      if (v.format !== undefined) {
        if (v.chart === 'donut' || v.chart === 'spark')
          return 'has a format, which only the axis of a bar, line or area chart uses.'
        if (v.grid === false)
          return 'has a format, and "grid": false, which leaves out the numbers it is for: take one of the two out.'
        const { currency, unit } = v.format as Record<string, unknown>
        if (currency === undefined && unit === undefined)
          return 'has an empty format: give it a currency, a unit or both.'
      }
      if (v.min !== undefined || v.max !== undefined) {
        const { min = -Infinity, max = Infinity } = v as {
          min?: number
          max?: number
        }
        if (v.chart === 'donut')
          return 'has a min or a max, which a donut does not draw.'
        if (min >= max) return 'has a min that is not below its max.'
        if (tooNarrow(min, max))
          return 'has a min and a max too close to tell apart on an axis: leave one of them out, or give the values in a smaller unit.'
        if (v.chart === 'bar' && (min > 0 || max < 0))
          return 'is a bar chart whose axis leaves out 0, so its bars would lie about their size: use a line, or a min of 0 or less and a max of 0 or more.'
        const out = (v.series as { values: number[] }[])
          .flatMap(s => s.values)
          .find(x => x < min || x > max)
        if (out !== undefined)
          return `has the value ${out}, which is outside its min and max: widen the range or leave the end out.`
      }
      return null
    }
    case 'diagram': {
      if (
        !keys('dir', 'nodes', 'edges', 'view') ||
        (v.dir !== undefined && !oneOf(v.dir, ['LR', 'TB'])) ||
        !Array.isArray(v.nodes) ||
        v.nodes.length < 1 ||
        v.nodes.length > 32 ||
        !Array.isArray(v.edges) ||
        v.edges.length > 64 ||
        !viewOk(v.view)
      )
        return wrongGeometry(v.type)
      const ids = new Set<string>()
      for (const n of v.nodes) {
        if (
          !isObj(n) ||
          !only(n, ['id', 'label', 'sub', 'col', 'row', 'fill']) ||
          typeof n.id !== 'string' ||
          !/^[a-zA-Z0-9_-]{1,24}$/.test(n.id) ||
          ids.has(n.id) ||
          typeof n.label !== 'string' ||
          n.label.length < 1 ||
          n.label.length > 60 ||
          (n.sub !== undefined && !isStr(n.sub, 60)) ||
          (n.col !== undefined && !isInt(n.col, 0, 31)) ||
          (n.row !== undefined && !isInt(n.row, 0, 31))
        )
          return wrongGeometry(v.type)
        if (n.fill !== undefined && checkColor(n.fill) === undefined)
          return 'names a diagram node fill colour that is not allowed.'
        ids.add(n.id)
      }
      for (const e of v.edges) {
        if (
          !Array.isArray(e) ||
          e.length < 2 ||
          e.length > 3 ||
          typeof e[0] !== 'string' ||
          typeof e[1] !== 'string' ||
          (e[2] !== undefined && !isStr(e[2], 40))
        )
          return wrongGeometry(v.type)
        if (!ids.has(e[0]) || !ids.has(e[1]))
          return `has an edge pointing at an unknown node; allowed: ${[...ids].join(', ')}.`
      }
      return null
    }
    case 'contours':
      return ok(
        keys('seed', 'bands', 'scale', 'view') &&
          isInt(v.seed, 0, 2147483647) &&
          (v.bands === undefined || isInt(v.bands, 2, 24)) &&
          (v.scale === undefined || isNum(v.scale, 0.25, 4)) &&
          viewOk(v.view),
      )
    case 'stamp':
      return ok(
        keys('text', 'center', 'rings', 'teeth', 'rotate', 'view') &&
          typeof v.text === 'string' &&
          v.text.length >= 1 &&
          v.text.length <= 120 &&
          (v.center === undefined || isStr(v.center, 40)) &&
          (v.rings === undefined || v.rings === 1 || v.rings === 2) &&
          (v.teeth === undefined || isInt(v.teeth, 8, 64)) &&
          (v.rotate === undefined || isNum(v.rotate, -360, 360)) &&
          viewOk(v.view),
      )
    default:
      return 'has a type that is not a shape geometry.'
  }
}

const colorBad = (c: Checks, v: unknown): boolean => {
  const k = checkColor(v)
  return (
    k === undefined ||
    (typeof k === 'object' &&
      colorStyles(k).some(id => !c.styles.colors.some(x => x.id === id)))
  )
}

const CURRENT = 'currentColor'

const paintBad = (c: Checks, v: unknown): string | null => {
  if (v === 'none') return null
  if (isObj(v) && !Object.hasOwn(v, 'style') && !Object.hasOwn(v, 'mix')) {
    const radialOk =
      v.radial === undefined ||
      (Array.isArray(v.radial) &&
        v.radial.length === 3 &&
        isNum(v.radial[0], 0, 100) &&
        isNum(v.radial[1], 0, 100) &&
        isNum(v.radial[2], 0.01, 200))
    const stopsOk =
      Array.isArray(v.stops) &&
      v.stops.length >= 2 &&
      v.stops.length <= 12 &&
      v.stops.every(
        s =>
          isObj(s) &&
          only(s, ['color', 'at', 'alpha']) &&
          !colorBad(c, s.color) &&
          isNum(s.at, 0, 100) &&
          (s.alpha === undefined || isNum(s.alpha, 0, 1)),
      )
    const twoOk =
      v.stops === undefined && !colorBad(c, v.from) && !colorBad(c, v.to)
    if (
      only(v, ['from', 'to', 'stops', 'angle', 'radial']) &&
      (stopsOk || twoOk) &&
      (v.angle === undefined || isNum(v.angle, 0, 360)) &&
      radialOk
    )
      return null
    return JSON.stringify(v).includes('"currentColor"')
      ? 'is a gradient with a colour of "currentColor"; only a whole fill or stroke follows the text colour, so name a site colour or a #rrggbb in each stop.'
      : 'is not a valid gradient; it takes {"from":<colour>,"to":<colour>,"angle"?:0 to 360,"radial"?:[cx,cy,r]} or {"stops":[...]}, for example {"from":"brand","to":"ink","angle":135}'
  }
  return colorBad(c, v)
    ? 'is not a paint; it takes a site colour name, a #rrggbb colour, "currentColor" (the text colour around the shape), a gradient or "none", for example "brand", "#1f2937", {"from":"brand","to":"ink","angle":135}, "currentColor" or "none"'
    : null
}

const strokeBad = (c: Checks, v: unknown): boolean =>
  !(
    isObj(v) &&
    only(v, ['color', 'width', 'dash', 'cap', 'join', 'vectorEffect']) &&
    !colorBad(c, v.color) &&
    isNum(v.width, 0, 200) &&
    (v.dash === undefined || pair(v.dash, 0, 1000)) &&
    (v.cap === undefined || oneOf(v.cap, STROKE_CAPS)) &&
    (v.join === undefined || oneOf(v.join, STROKE_JOINS)) &&
    (v.vectorEffect === undefined ||
      oneOf(v.vectorEffect, STROKE_VECTOR_EFFECTS))
  )

const MARK_SHAPES = [
  'rect',
  'circle',
  'ellipse',
  'line',
  'curve',
  'arc',
  'wave',
  'grid',
  'path',
  'label',
] as const
const MARK_KEYS = [
  ...MARK_SHAPES,
  'at',
  'anchor',
  'size',
  'weight',
  'font',
  'fill',
  'stroke',
  'opacity',
  'blur',
  'rotate',
  'repeat',
]

/** What each key of a mark takes, for the refusal of one that is not right. */
const MARK: Record<string, string> = {
  rect: '[x, y, width, height, radius?]',
  circle: '[cx, cy, r], with r above 0',
  ellipse: '[cx, cy, rx, ry]',
  line: '[x1, y1, x2, y2]',
  curve: 'points (2 to 128 of [x, y]), closed? and tension? 0 to 1',
  arc: 'cx, cy, r 0.5 to 10000, start and end -720 to 720, and inner? 0 to 10000',
  wave: 'amp 0 to 5000, freq 0.1 to 64, phase? -100 to 100, y? and closeBottom?',
  grid: 'cols and rows, each 1 to 64',
  label: 'a text of at most 200 characters',
  'at coordinate': '[x, y]',
  anchor: '"start", "middle" or "end"',
  'text size': 'a number from 4 to 400',
  'font weight': 'a whole number from 100 to 900',
  stroke:
    'color, width 0 to 200, dash? [on, off], cap? "butt" | "round" | "square", join? "miter" | "round" | "bevel" and vectorEffect? "none" | "non-scaling-stroke"',
  opacity: 'a number from 0 to 1',
  blur: 'a number from 0 to 40',
  rotate: 'degrees from -360 to 360, or [degrees, x, y]',
  repeat:
    'count 2 to 64, step? [x, y], rotate?, scale? 0.1 to 4 and opacity? [from, to]',
}
const markBad = (i: number, key: string) =>
  bad(`mark ${i} has an invalid ${key}. It takes ${MARK[key]}.`)

function marksBad(c: Checks, v: unknown): Bad | null {
  if (!Array.isArray(v) || v.length > 64)
    return bad('must be a list of at most 64 marks.')
  for (let i = 0; i < v.length; i++) {
    const m = v[i]
    if (!isObj(m) || !only(m, MARK_KEYS))
      return bad(
        `has an invalid mark at index ${i}. A mark is one of ${MARK_SHAPES.join(', ')}, with ${MARK_KEYS.slice(MARK_SHAPES.length).join(', ')}.`,
      )
    const kinds = MARK_SHAPES.filter(k => m[k] !== undefined)
    if (kinds.length !== 1)
      return bad(
        `mark ${i} must name exactly one primitive or label: ${MARK_SHAPES.join(', ')}.`,
      )
    if (
      m.rect !== undefined &&
      (!Array.isArray(m.rect) ||
        m.rect.length < 4 ||
        m.rect.length > 5 ||
        !m.rect.every(x => isNum(x, -10000, 10000)))
    )
      return markBad(i, 'rect')
    if (
      m.circle !== undefined &&
      (!Array.isArray(m.circle) ||
        m.circle.length !== 3 ||
        !m.circle.every(x => isNum(x, -10000, 10000)) ||
        (m.circle[2] as number) <= 0)
    )
      return markBad(i, 'circle')
    if (
      m.ellipse !== undefined &&
      (!Array.isArray(m.ellipse) ||
        m.ellipse.length !== 4 ||
        !m.ellipse.every(x => isNum(x, -10000, 10000)))
    )
      return markBad(i, 'ellipse')
    if (
      m.line !== undefined &&
      (!Array.isArray(m.line) ||
        m.line.length !== 4 ||
        !m.line.every(x => isNum(x, -10000, 10000)))
    )
      return markBad(i, 'line')
    if (
      m.curve !== undefined &&
      (!isObj(m.curve) ||
        !only(m.curve, ['points', 'closed', 'tension']) ||
        !Array.isArray(m.curve.points) ||
        m.curve.points.length < 2 ||
        m.curve.points.length > 128 ||
        !m.curve.points.every(p => pair(p, -10000, 10000)) ||
        (m.curve.closed !== undefined && typeof m.curve.closed !== 'boolean') ||
        (m.curve.tension !== undefined && !isNum(m.curve.tension, 0, 1)))
    )
      return markBad(i, 'curve')
    if (
      m.arc !== undefined &&
      (!isObj(m.arc) ||
        !only(m.arc, ['cx', 'cy', 'r', 'inner', 'start', 'end']) ||
        !isNum(m.arc.cx, -10000, 10000) ||
        !isNum(m.arc.cy, -10000, 10000) ||
        !isNum(m.arc.r, 0.5, 10000) ||
        (m.arc.inner !== undefined && !isNum(m.arc.inner, 0, 10000)) ||
        !isNum(m.arc.start, -720, 720) ||
        !isNum(m.arc.end, -720, 720))
    )
      return markBad(i, 'arc')
    if (
      m.wave !== undefined &&
      (!isObj(m.wave) ||
        !only(m.wave, ['y', 'amp', 'freq', 'phase', 'closeBottom']) ||
        (m.wave.y !== undefined && !isNum(m.wave.y, -10000, 10000)) ||
        !isNum(m.wave.amp, 0, 5000) ||
        !isNum(m.wave.freq, 0.1, 64) ||
        (m.wave.phase !== undefined && !isNum(m.wave.phase, -100, 100)) ||
        (m.wave.closeBottom !== undefined &&
          typeof m.wave.closeBottom !== 'boolean'))
    )
      return markBad(i, 'wave')
    if (
      m.grid !== undefined &&
      (!isObj(m.grid) ||
        !only(m.grid, ['cols', 'rows']) ||
        !isInt(m.grid.cols, 1, 64) ||
        !isInt(m.grid.rows, 1, 64))
    )
      return markBad(i, 'grid')
    if (
      m.path !== undefined &&
      (typeof m.path !== 'string' ||
        m.path.length > SHAPE_LIMITS.path ||
        !PATH_RE.test(m.path))
    )
      return bad(`mark ${i} has invalid path data.`)
    if (m.label !== undefined && !isStr(m.label, 200))
      return markBad(i, 'label')
    if (m.at !== undefined && !pair(m.at, -10000, 10000))
      return markBad(i, 'at coordinate')
    if (m.anchor !== undefined && !oneOf(m.anchor, ['start', 'middle', 'end']))
      return markBad(i, 'anchor')
    if (m.size !== undefined && !isNum(m.size, 4, 400))
      return markBad(i, 'text size')
    if (m.weight !== undefined && !isInt(m.weight, 100, 900))
      return markBad(i, 'font weight')
    if (
      m.font !== undefined &&
      (!isFontRef(m.font) ||
        (!m.font.startsWith('sys:') && !c.fonts.has(m.font)))
    )
      return bad(`mark ${i} names a font the site does not have.`)
    if (m.fill === CURRENT)
      return bad(
        `mark ${i} cannot be filled "currentColor"; only the shape's own fill and stroke follow the text colour, so give the mark a colour or leave its fill out to take the shape's.`,
      )
    if (isObj(m.stroke) && m.stroke.color === CURRENT)
      return bad(
        `mark ${i} cannot be stroked "currentColor"; only the shape's own fill and stroke follow the text colour, so give the mark a colour or leave its stroke out to take the shape's.`,
      )
    if (m.fill !== undefined) {
      const pb = paintBad(c, m.fill)
      if (pb) return bad(`mark ${i} ${pb}`)
    }
    if (m.stroke !== undefined && strokeBad(c, m.stroke))
      return markBad(i, 'stroke')
    if (m.opacity !== undefined && !isNum(m.opacity, 0, 1))
      return markBad(i, 'opacity')
    if (m.blur !== undefined && !isNum(m.blur, 0, 40)) return markBad(i, 'blur')
    if (
      m.rotate !== undefined &&
      !isNum(m.rotate, -360, 360) &&
      !(
        Array.isArray(m.rotate) &&
        m.rotate.length === 3 &&
        m.rotate.every(x => isNum(x, -10000, 10000))
      )
    )
      return markBad(i, 'rotate')
    if (m.repeat !== undefined) {
      const r = m.repeat
      if (
        !isObj(r) ||
        !only(r, ['count', 'step', 'rotate', 'scale', 'opacity']) ||
        !isInt(r.count, 2, 64) ||
        (r.step !== undefined && !pair(r.step, -10000, 10000)) ||
        (r.scale !== undefined && !isNum(r.scale, 0.1, 4)) ||
        (r.opacity !== undefined && !pair(r.opacity, 0, 1)) ||
        (r.rotate !== undefined &&
          !isNum(r.rotate, -360, 360) &&
          !(
            Array.isArray(r.rotate) &&
            r.rotate.length === 3 &&
            r.rotate.every(x => isNum(x, -10000, 10000))
          ))
      )
        return markBad(i, 'repeat')
    }
  }
  const expanded = expandMarks(v as never, [100, 100])
  if (expanded.over)
    return bad(`expands beyond ${MAX_MARKS} marks.`, 'RESOURCE_LIMIT_EXCEEDED')
  return null
}

/** The bounds of a number setting, in words. */
const span = ({ min, max }: PropField) =>
  min !== undefined && max !== undefined
    ? ` from ${min} to ${max}`
    : min !== undefined
      ? ` of ${min} or more`
      : max !== undefined
        ? ` of ${max} or less`
        : ''

export function propBad(
  c: Checks,
  f: PropField,
  v: unknown,
  key: string,
  refs: Refs,
  code = false,
): Bad | null {
  switch (f.type) {
    case 'number':
      return isNum(v, f.min ?? -Infinity, f.max ?? Infinity) &&
        (!f.int || Number.isInteger(v))
        ? null
        : bad(`is not ${f.int ? 'a whole number' : 'a number'}${span(f)}.`)
    case 'switch':
      return typeof v === 'boolean' || f.or?.includes(v as string)
        ? null
        : bad(
            f.or
              ? `must be on, off or ${choices(f.or)}.`
              : 'must be on or off.',
          )
    case 'select':
      return typeof v === 'string' && f.options?.includes(v)
        ? null
        : bad(`is not one of the choices: ${choices(f.options ?? [])}.`)
    case 'url':
      return typeof v === 'string' && urlOk(v)
        ? null
        : bad('is not an allowed web address.')
    case 'text':
    case 'textarea':
      if (typeof v !== 'string') return bad('is not text.')
      if (v.length > (f.maxLength ?? 5000))
        return bad(
          `has ${v.length} characters; it takes ${f.maxLength ?? 5000} at most.`,
        )
      return v.length < (f.minLength ?? 0)
        ? bad(
            v
              ? `needs at least ${f.minLength} characters.`
              : 'is empty: write its words.',
          )
        : null
    case 'addresses':
      return [v].flat().length > 0 &&
        [v].flat().length <= (f.max ?? 1) &&
        [v]
          .flat()
          .every(
            x => typeof x === 'string' && /^\/(?!\/)[^\s?#]{0,199}$/.test(x),
          )
        ? null
        : bad(
            `is not an address of the site, such as "/docs", or a list of 1 to ${f.max ?? 1} of them.`,
          )
    case 'search':
      return !isObj(v) || !only(v, ['field', 'max', 'under', 'keys'])
        ? bad(
            'is not an object of "field" and, as wanted, "max", "under" and "keys".',
          )
        : typeof v.field !== 'string' || !v.field
          ? bad('has no field: name the search or text field it reads.')
          : v.max !== undefined && !isInt(v.max, 1, 50)
            ? bad('has a max that is not a whole number from 1 to 50.')
            : v.keys !== undefined &&
                !(
                  Array.isArray(v.keys) &&
                  v.keys.length > 0 &&
                  new Set(v.keys).size === v.keys.length &&
                  v.keys.every(k => oneOf(k, SEARCH_KEYS))
                )
              ? bad(`has keys that are not a list of ${choices(SEARCH_KEYS)}.`)
              : v.under === undefined
                ? null
                : propBad(c, { type: 'addresses', max: 20 }, v.under, key, refs)
    case 'levels':
      return Array.isArray(v) &&
        v.length > 0 &&
        new Set(v).size === v.length &&
        v.every(x => isInt(x, 2, 6))
        ? null
        : bad('is not a list of heading levels from 2 to 6, each once.')
    case 'date':
      return typeof v === 'string' && !Number.isNaN(Date.parse(v))
        ? null
        : bad('is not a date.')
    case 'id':
      return typeof v === 'string' && v.length > 0 && v.length <= 100
        ? null
        : bad('is not a valid id.')
    case 'asset':
      return isStr(v) && v ? null : bad('does not name a file.')
    case 'link': {
      const m = linkBad(v)
      return m ? bad(m) : null
    }
    case 'pattern':
      return isObj(v) &&
        only(v, [
          'tile',
          'color',
          'strength',
          'size',
          'fade',
          'cursor',
          'density',
          'drift',
          'driftMs',
        ]) &&
        oneOf(v.color, ['brand', 'ink', 'gradient']) &&
        isNum(v.strength, 0, 100) &&
        (v.size === undefined || isNum(v.size, 4, 96)) &&
        (v.tile === undefined || oneOf(v.tile, TILES)) &&
        (v.fade === undefined || oneOf(v.fade, ['left', 'right', 'bottom'])) &&
        (v.cursor === undefined || oneOf(v.cursor, ['glow', 'cells'])) &&
        (v.density === undefined ||
          oneOf(v.density, ['top', 'right', 'bottom', 'left'])) &&
        (v.drift === undefined ||
          (oneOf(v.drift, ['x', 'y', 'xy']) && v.tile !== 'rings')) &&
        (v.driftMs === undefined || isInt(v.driftMs, 4000, 120000))
        ? null
        : bad('is not a valid pattern.')
    case 'geometry': {
      const m = geometryBad(v)
      if (m) return bad(m)
      if (isObj(v) && v.type === 'chart' && Array.isArray(v.series)) {
        for (const s of v.series)
          if (isObj(s) && s.color !== undefined && colorBad(c, s.color))
            return bad('names a chart series colour that is not allowed.')
        if (Array.isArray(v.colors) && v.colors.some(x => colorBad(c, x)))
          return bad('names a slice colour that is not allowed.')
      }
      if (isObj(v) && v.type === 'diagram' && Array.isArray(v.nodes)) {
        for (const n of v.nodes)
          if (isObj(n) && n.fill !== undefined && colorBad(c, n.fill))
            return bad('names a diagram node fill colour that is not allowed.')
      }
      return null
    }
    case 'paint': {
      // only a shape's own fill follows the text colour: a mark, a gradient stop and a series name theirs
      const m = v === CURRENT ? null : paintBad(c, v)
      return m ? bad(m) : null
    }
    case 'stroke':
      return !strokeBad(
        c,
        isObj(v) && v.color === CURRENT ? { ...v, color: 'ink' } : v,
      )
        ? null
        : bad(
            'is not a valid stroke; it takes {"color":<colour or "currentColor">,"width":0 to 200,"dash"?:[on,off],"cap"?:"butt"|"round"|"square","join"?:"miter"|"round"|"bevel","vectorEffect"?:"none"|"non-scaling-stroke"}, for example {"color":"ink","width":2}',
          )
    case 'marks':
      return marksBad(c, v)
    case 'track':
      return v === true || v === 'page' ? null : bad('is not true or "page".')
    case 'order':
      return v === 'asc' ||
        v === 'desc' ||
        (isObj(v) &&
          only(v, ['value', 'asc', 'desc']) &&
          isStr(v.value) &&
          (v.asc !== undefined || v.desc !== undefined) &&
          [v.asc, v.desc].every(x => x === undefined || isStr(x)))
        ? null
        : bad(
            'is "asc", "desc", or { "value", "asc", "desc" }: a site value, and the text it has when this column is sorted that way, at least one of the two.',
          )
    case 'record':
      return isObj(v) &&
        Object.keys(v).length <= 32 &&
        Object.keys(v).every(k => !UNSAFE_FIELDS.includes(k))
        ? null
        : bad('is not an object of at most 32 settings.')
    case 'options': {
      if (!(
        Array.isArray(v) &&
        v.length > 0 &&
        v.length <= 50 &&
        v.every(
          o =>
            isObj(o) &&
            only(o, ['value', 'label', 'group']) &&
            isStr(o.value) &&
            /^[\w .-]{1,64}$/u.test(o.value) &&
            isStr(o.label, 80) &&
            o.label &&
            (o.group === undefined || (isStr(o.group, 80) && o.group)),
        ) &&
        new Set(v.map(o => o.value)).size === v.length
      ))
        return bad(
          'is not 1 to 50 { "value", "label" } choices: values different, of A-Z a-z 0-9 _ . - or a space (1 to 64), labels 1 to 80 characters, and an optional "group" of 1 to 80 characters.',
        )
      // a group is one <optgroup>: its options are written together
      const seen = new Set<string>()
      let last: unknown
      for (const { group } of v as { group?: string }[]) {
        if (group !== last && group !== undefined && seen.has(group))
          return bad(
            `has the group "${group}" in two places: write the options of one group next to each other.`,
          )
        if (group !== undefined) seen.add(group)
        last = group
      }
      return null
    }
    case 'bound':
      return boundOk(v)
        ? null
        : bad('is not a number, a YYYY-MM-DD date or an HH:MM time.')
    case 'days': {
      const list = Array.isArray(v) ? (v as unknown[]) : []
      if (list.some(d => !oneOf(d, WEEKDAYS)))
        return bad(
          'has a day it does not know. Days are mon, tue, wed, thu, fri, sat and sun.',
        )
      return list.length > 0 &&
        list.length < 7 &&
        new Set(list).size === list.length
        ? null
        : bad('is not a choice of days. Name 1 to 6 days, or leave days out.')
    }
    case 'scalar':
      // a range with a handle for each
      if (Array.isArray(v))
        return v.length > 1 && v.length < 11 && [...v].every(Number.isFinite)
          ? null
          : bad('is a list, which takes 2 to 10 numbers.')
      return (typeof v === 'number' && Number.isFinite(v)) ||
        (typeof v === 'string' && v.length <= (f.maxLength ?? 5000))
        ? null
        : bad(
            typeof v === 'string'
              ? `has ${v.length} characters; it takes ${f.maxLength ?? 5000} at most.`
              : 'is not text or a number.',
          )
    case 'list':
      return listBad(c, f, v, key, refs, code)
    default:
      return bad('has a type this site does not know.')
  }
}

const boundOk = (v: unknown) =>
  typeof v === 'number'
    ? Number.isFinite(v)
    : v === 'today' || isDay(v) || isTime(v)
/** A day of the calendar, written YYYY-MM-DD. */
const isDay = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^\d{4}-\d\d-\d\d$/.test(v) &&
  // `toJSON` is null for a month or day no date has, where `toISOString` throws
  !!new Date(`${v}T00:00:00Z`).toJSON()?.startsWith(v)
/** A time of day, written HH:MM, HH:MM:SS or HH:MM:SS.sss (24-hour, 00:00 to 23:59:59.999). */
const isTime = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?$/.test(v)
/** Milliseconds since midnight for a valid time string. */
const timeMs = (v: string): number => {
  const [hms, frac = ''] = v.split('.')
  const [h, m, s = '0'] = hms!.split(':')
  return (
    ((Number(h) * 60 + Number(m)) * 60 + Number(s)) * 1000 +
    Number(frac.padEnd(3, '0'))
  )
}

const TICK_MARK =
  'Its mark is drawn only when the control is: set style.base.appearance to "none", or make the input a switch.'
const RANGE_MARK =
  'Its mark is the thumb, drawn only when the control is: set style.base.appearance to "none".'
const RANGE_CHECKED_MARK =
  'A range has no checked state, so its thumb has no checked look: remove style.checked.mark.'
const SELECT_MARK =
  'Its mark is drawn only when the field has an icon: set props.icon, or remove mark.'
const BUTTON_ICON_SIZE =
  "Its iconSize sizes the button's icon, and it has none: set props.icon, or remove iconSize."
const SELECT_CHECKED_MARK =
  'A select or a file field has no checked state, so its icon has no checked look: remove style.checked.mark.'
const PLACEHOLDER_ONLY =
  'Its placeholder applies to a text, email, password, search, number or message field only: remove it, or set input to one of them.'
const SIZING_ONLY =
  'Its fieldSizing applies to a text, email, password, search, number, date, time, message or select field only: remove it, or set input to one of them.'
const RESIZE_ONLY =
  'Its resize applies to a message field drawn as a textarea only: remove it, or make the field a message with no input but text.'
const ROWS_ONLY =
  'Only a message field drawn as a textarea takes rows. Remove rows, or make it one: props.name "message", with no input but "text".'
const WEIGHT_ONLY =
  'Its input.weight is the weight of what a person types or picks: a checkbox, switch or range has no such text. Set weight on the field.'
const SIZE_ONLY =
  'Its input.size applies to a text, email, password, search, number, date, time, message or select field only: remove it, or set input to one of them.'
/** `appearance`, `mark` and the size of `input` belong to a checkbox, a radio, a switch or a range; a select takes `appearance`, and a `mark` (the colour and size of its icon) with an icon. A checkbox, radio or range takes a mark only when `appearance` is `none`: the browser's own box and slider draw no mark. */
function checkTickStyle(
  style: unknown,
  p: Record<string, unknown>,
  say: (message: string, path?: string) => void,
) {
  if (!isObj(style)) return
  const tick =
    p.input === 'checkbox' || p.input === 'radio' || p.input === 'switch'
  const drawn =
    p.input === 'switch' ||
    (isObj(style.base) && style.base.appearance === 'none')
  const pick = p.input === 'select'
  const range = p.input === 'range'
  const file = p.input === 'file'
  const layers: [string, unknown][] = declPaths(style as Style)
  const only = (k: string) =>
    k === 'appearance'
      ? 'Its appearance applies to a checkbox, radio, switch, range or select field, or to a file field with an icon: remove it, or set input to one of them.'
      : 'Its mark applies to a checkbox, radio, switch or range field, or to a select or a file field with an icon: remove it, or set input to one of them.'
  for (const [at, d] of layers) {
    if (!isObj(d)) continue
    for (const k of ['appearance', 'mark'])
      if (d[k] !== undefined) {
        if (pick || file) {
          if (k === 'mark' && at === 'style.checked')
            say(SELECT_CHECKED_MARK, `${at}.mark`)
          else if (k === 'mark' && p.icon === undefined)
            say(SELECT_MARK, `${at}.mark`)
        } else if (range) {
          if (k === 'mark' && at === 'style.checked')
            say(RANGE_CHECKED_MARK, `${at}.mark`)
          else if (k === 'mark' && !drawn) say(RANGE_MARK, `${at}.mark`)
        } else if (!tick) say(only(k), `${at}.${k}`)
        else if (k === 'mark' && !drawn) say(TICK_MARK, `${at}.mark`)
      }
    if (isObj(d.input))
      for (const k of ['width', 'height'])
        // `width` past 96 px is a text control's: a tick box or a slider's track is never that wide
        if (
          (tick || range) &&
          typeof d.input[k] === 'number' &&
          d.input[k] > 96
        )
          say(
            `Its input.${k} is over 96 px, the most this field takes.`,
            `${at}.input.${k}`,
          )
        else if (k === 'width' && d.input[k] !== undefined && pick && p.icon)
          say(
            'A select with an icon takes no input.width: set maxWidth on the field.',
            `${at}.input.width`,
          )
    if (
      isObj(d.input) &&
      d.input.weight !== undefined &&
      ((tick && p.input !== 'radio') || range)
    )
      say(WEIGHT_ONLY, `${at}.input.weight`)
    // a tick box and a slider are sized in em, so a text size would resize them
    if (isObj(d.input) && d.input.size !== undefined && (tick || range))
      say(SIZE_ONLY, `${at}.input.size`)
    // a tick box and a slider have no text to size to, and only a textarea has a grip
    if (d.fieldSizing !== undefined && (tick || range || file))
      say(SIZING_ONLY, `${at}.fieldSizing`)
    if (d.resize !== undefined && !isTextarea(p))
      say(RESIZE_ONLY, `${at}.resize`)
    if (d.legend !== undefined && p.input !== 'radio')
      say(
        'legend styles the question of a radio: on this field use size.',
        `${at}.legend`,
      )
    // a select, a date, a time, a tick box and a slider show no placeholder
    if (
      d.placeholder !== undefined &&
      (tick ||
        range ||
        pick ||
        file ||
        p.input === 'date' ||
        p.input === 'time')
    )
      say(PLACEHOLDER_ONLY, `${at}.placeholder`)
    // a switch's thumb is its track's height less 4 px
    const h = isObj(d.input) ? d.input.height : undefined
    if (p.input === 'switch' && typeof h === 'number' && h >= 4 && h < 8)
      say(
        'Its input.height is below 8, and a switch draws its thumb 4 px smaller than the track: use 8 to 96.',
        `${at}.input.height`,
      )
  }
}

/** `direction` puts a field's words beside its control. It is for a field whose label sits above its control, and it changes with the width, never with a state: the control's own size is written with it, and no state layer writes that. */
function checkFieldDirection(
  style: unknown,
  p: Record<string, unknown>,
  say: (message: string, path?: string) => void,
) {
  if (!isObj(style)) return
  const above = !['checkbox', 'radio', 'switch'].includes(p.input as string)
  // the dark layers of a state and the disabled layer refuse it already, as they refuse any layout key
  const layers: [string, unknown][] = [
    ...[
      'base',
      ...WIDTH_LAYERS,
      'hover',
      'focus',
      'checked',
      'invalid',
      'dark',
    ].map(k => [`style.${k}`, style[k]] as [string, unknown]),
    ...(Array.isArray(style.when) ? style.when : []).flatMap((x, i) =>
      whenDecls(x).map(([k, d]): [string, unknown] => [
        `style.when[${i}].${k}`,
        d,
      ]),
    ),
    ...(['atWidth', 'has'] as const).flatMap(k =>
      (Array.isArray(style[k]) ? (style[k] as unknown[]) : []).map(
        (x, i) =>
          [`style.${k}[${i}].decl`, isObj(x) ? x.decl : undefined] as [
            string,
            unknown,
          ],
      ),
    ),
  ]
  for (const [at, d] of layers) {
    if (!isObj(d)) continue
    if (
      p.orientation === 'vertical' &&
      isObj(d.input) &&
      d.input.height !== undefined
    )
      say(
        'The track of a vertical range is as thick as its input.width and as long as the height of the field: use one of them in place of input.height.',
        `${at}.input.height`,
      )
    if (d.direction === undefined) continue
    if (p.orientation === 'vertical')
      say(
        'A vertical range stands below its label: remove its direction, or its orientation.',
        `${at}.direction`,
      )
    else if (!above)
      say(
        'Its direction applies to a field whose label sits above its control (text, number, date, time, message, select or range): remove it, or change the input.',
        `${at}.direction`,
      )
    // a `has` entry that matches is the base layer
    else if (
      !at.startsWith('style.has') &&
      !['style.base', ...WIDTH_LAYERS.map(l => `style.${l}`)].includes(at)
    )
      say(
        'Its direction applies on the base layer and the width layers (tablet, md, sm, phone) only: a field changes direction with the width, not with a state.',
        `${at}.direction`,
      )
  }
}

/** What a field's `input` allows beside it: choices for a select or radio, min and max for a number, date or time, and a step for a number (for a date, a whole number of days; for a time, seconds). The names a static form posts are checked on the composed page (`postNameProblems`). */
function checkField(e: Entry, say: (message: string, path?: string) => void) {
  const w = e.w
  const p = isObj(w.props) ? w.props : {}
  if (
    (p.input === 'select' || p.input === 'radio') ===
    (p.options === undefined)
  )
    say(
      'Only a select or radio field has options, and it needs them.',
      'props.options',
    )
  else if (
    p.input === 'radio' &&
    Array.isArray(p.options) &&
    (p.options as unknown[]).some(o => isObj(o) && o.group !== undefined)
  )
    say(
      'Only a select groups its options: remove the group from the options of a radio field.',
      'props.options',
    )
  const fitsBound = (k: string, v: unknown) =>
    p.input === 'number' || p.input === 'range'
      ? typeof v === 'number' && Number.isFinite(v)
      : p.input === 'date'
        ? k === 'step'
          ? typeof v === 'number' && Number.isFinite(v)
          : isDay(v)
        : p.input === 'time'
          ? k === 'step'
            ? typeof v === 'number' && Number.isFinite(v)
            : isTime(v)
          : false
  if (p.input !== 'date')
    for (const k of ['min', 'max'] as const)
      if (p[k] === 'today')
        say('Only a date field can start today.', `props.${k}`)
  if (p.calendar !== undefined && p.input !== 'date')
    say('Only a date field takes a calendar.', 'props.calendar')
  for (const k of ['fileTypes', 'multiple'])
    if (p[k] !== undefined && p.input !== 'file')
      say(`Only a file field takes ${k}.`, `props.${k}`)
  if (p.days !== undefined && p.input !== 'date')
    say('Only a date field takes days.', 'props.days')
  else if (Array.isArray(p.days) && typeof p.value === 'string') {
    const day = WEEKDAYS[new Date(p.value).getUTCDay()]
    if (day && !(p.days as unknown[]).includes(day))
      say(`Its value is a ${day}, which its days leave out.`, 'props.value')
  }
  for (const k of ['min', 'max', 'step'])
    if (p[k] === 'today' && k !== 'step') continue
    else if (boundOk(p[k]) && !fitsBound(k, p[k]))
      say(`Its ${k} does not fit its input.`, `props.${k}`)
  if (
    fitsBound('min', p.min) &&
    fitsBound('max', p.max) &&
    (p.input === 'time'
      ? timeMs(p.min as string) > timeMs(p.max as string)
      : (p.min as number | string) > (p.max as number | string))
  )
    say('Its min is above its max.', 'props.min')
  // a range with one bound runs to the other's default, 0 or 100
  else if (
    p.input === 'range' &&
    p.max === undefined &&
    typeof p.min === 'number' &&
    p.min > 100
  )
    say(
      'Its min is above its max, which is 100 when it sets none: set max, or lower min.',
      'props.min',
    )
  else if (
    p.input === 'range' &&
    p.min === undefined &&
    typeof p.max === 'number' &&
    p.max < 0
  )
    say(
      'Its max is below its min, which is 0 when it sets none: set min, or raise max.',
      'props.max',
    )
  if ((p.step as number) <= 0) say('Its step is not above 0.', 'props.step')
  // a date's step is in days
  else if (
    p.input === 'date' &&
    typeof p.step === 'number' &&
    boundOk(p.step) &&
    !Number.isInteger(p.step)
  )
    say('Its step is a whole number of days.', 'props.step')
  const choice = p.input === 'radio' || p.input === 'select'
  if (p.checked !== undefined && p.input !== 'checkbox' && p.input !== 'switch')
    say(
      choice
        ? 'A radio or a select field names the choice it starts with in value, not checked: use value, and remove checked.'
        : 'Only a checkbox or a switch field takes checked. Remove checked, or make the input a checkbox or a switch.',
      'props.checked',
    )
  if (
    p.dir !== undefined &&
    oneOf(p.input, ['checkbox', 'radio', 'switch', 'range'])
  )
    say(
      'This control has no text of its own: set the direction on its block.',
      'props.dir',
    )
  if (typeof p.rows === 'number' && !isTextarea(p)) say(ROWS_ONLY, 'props.rows')
  checkTickStyle(w.style, p, say)
  checkFieldDirection(w.style, p, say)
  // a value that is no text is refused with every other prop's type
  if (typeof p.icon === 'string') {
    const base = isObj(w.style) && isObj(w.style.base) ? w.style.base : {}
    if (p.input !== 'select' && p.input !== 'file')
      say(
        'Only a select or a file field takes icon. Remove icon, or make the input one of them.',
        'props.icon',
      )
    else if (!Object.hasOwn(ICONS, p.icon))
      say(
        'Its icon is not an icon core has: use a name from its icon table, for example "chevron-down".',
        'props.icon',
      )
    else if (base.appearance !== 'none')
      say(
        'Its icon would be drawn beside the browser\'s own arrow or button: set style.base.appearance to "none", or remove icon.',
        'props.icon',
      )
  }
  if (
    typeof p.autocomplete === 'string' &&
    !/^[a-z][a-z0-9-]*( [a-z][a-z0-9-]*){0,4}$/.test(p.autocomplete)
  )
    say(
      'Its autocomplete is not made of HTML\'s words for it, in lower case with one space between, for example "tel" or "shipping postal-code".',
      'props.autocomplete',
    )
  if (
    p.autocomplete !== undefined &&
    oneOf(p.input, ['checkbox', 'radio', 'switch', 'file'])
  )
    say(
      'A checkbox, a radio, a switch or a file field takes no autocomplete: a browser fills in only what is typed or picked from a select. Remove autocomplete.',
      'props.autocomplete',
    )
  if (typeof p.value === 'string' && p.value.length > 500 && !isTextarea(p))
    say(
      'Its value is longer than 500 characters: only a message field starts with more, up to 5,000.',
      'props.value',
    )
  if (p.orientation !== undefined && p.input !== 'range')
    say('Only a range field takes an orientation.', 'props.orientation')
  if (p.value !== undefined && !Array.isArray(p.value)) {
    if (p.input === 'range') {
      if (typeof p.value === 'string')
        say(
          'A range field takes value as a number, the position it starts at: write it without quotes, for example 50.',
          'props.value',
        )
      else if (typeof p.value === 'number' && Number.isFinite(p.value)) {
        // a range with no bounds runs from 0 to 100
        const [lo, hi] = [p.min, p.max].map((b, i) =>
          typeof b === 'number' ? b : i ? 100 : 0,
        )
        if (p.value < lo!) say('Its value is below its min.', 'props.value')
        else if (p.value > hi!)
          say('Its value is above its max.', 'props.value')
      }
    } else if (
      p.input === 'password' ||
      p.input === 'checkbox' ||
      p.input === 'switch'
    )
      say(
        'A password, a checkbox or a switch field takes no value. Remove value, or for a checkbox or a switch use checked.',
        'props.value',
      )
    else if (typeof p.value === 'number')
      say(
        choice
          ? 'A radio or a select field takes value as the text of the option it starts on: write it in quotes.'
          : 'A text, email, search, number, date, time or message field takes value as text, what it starts with: write it in quotes.',
        'props.value',
      )
    // a browser empties a value it cannot read (HTML's valid floating-point number: no plus sign, no spaces, no hex, no bare dot), so a number or a date that does not parse is refused here
    else if (
      p.input === 'number' &&
      typeof p.value === 'string' &&
      // an empty text is an empty field: how a patch empties one
      p.value !== '' &&
      !(
        /^-?(\d+|\d*\.\d+)([eE][+-]?\d+)?$/.test(p.value) &&
        Number.isFinite(Number(p.value))
      )
    )
      say(
        'Its value is not a number: a number field starts with a number written as text, for example "3.5".',
        'props.value',
      )
    else if (
      p.input === 'date' &&
      typeof p.value === 'string' &&
      p.value !== '' &&
      !isDay(p.value)
    )
      say(
        'Its value is not a day: a date field starts on a day written YYYY-MM-DD, for example "2026-12-17".',
        'props.value',
      )
    else if (
      p.input === 'time' &&
      typeof p.value === 'string' &&
      p.value !== '' &&
      !isTime(p.value)
    )
      say(
        'Its value is not a time: a time field starts at a time written HH:MM, for example "09:05".',
        'props.value',
      )
    else if (typeof p.value === 'string' && Array.isArray(p.options)) {
      const values = (p.options as unknown[]).flatMap(o =>
        isObj(o) && typeof o.value === 'string' ? [o.value] : [],
      )
      if (values.length && !values.includes(p.value))
        say(
          `Its value is not one of its options. It takes one of: ${values
            .slice(0, 10)
            .map(v => `"${v}"`)
            .join(
              ', ',
            )}${values.length > 10 ? `, and ${values.length - 10} more` : ''}.`,
          'props.value',
        )
    }
  }
}

const QUESTION_INPUTS = [
  'text',
  'email',
  'number',
  'date',
  'time',
  'select',
  'switch',
]
const QUESTION_KEYS =
  'key label description input required options min max step'.split(' ')

/** The questions of a tool's own: each is checked as a `field` with those props is. */
function checkQuestions(
  c: Ctx,
  fields: unknown,
  say: (message: string, path?: string) => void,
) {
  if (!Array.isArray(fields) || !fields.length || fields.length > 12)
    return say(
      "A tool's fields is a list of 1 to 12 questions of its own.",
      'tool.fields',
    )
  const { props } = specOf(c, 'field')!
  const keys = new Set<unknown>()
  fields.forEach((f: unknown, n) => {
    const at = `tool.fields.${n}`
    if (!isObj(f) || !only(f, QUESTION_KEYS))
      return say(
        'A question of a tool is { key, label } and, as wanted, description, input, required, options, min, max and step.',
        at,
      )
    if (!nameOk(f.key))
      return say(
        'Its key is missing or is not a name: it is what the answer is sent as.',
        `${at}.key`,
      )
    if (keys.has(f.key))
      return say(`Two of its questions have the key "${f.key}".`, `${at}.key`)
    keys.add(f.key)
    if (typeof f.label !== 'string' || !f.label.trim())
      return say('Its label is missing: it says what is asked.', `${at}.label`)
    if (f.input !== undefined && !QUESTION_INPUTS.includes(f.input as string)) {
      say(`Its input is not one of ${choices(QUESTION_INPUTS)}.`, `${at}.input`)
      c.out.at(-1)!.allowed = [...QUESTION_INPUTS]
      return
    }
    for (const [k, v] of Object.entries(f)) {
      const bad = propBad(c, props[k]!, v, k, () => 'ok')
      if (bad) return say(`Its ${k} ${bad.message}`, `${at}.${k}`)
    }
    checkField({ w: { props: f } } as unknown as Entry, (message, path) =>
      say(message, path?.replace('props', at)),
    )
  })
}

export function listBad(
  c: Checks,
  f: PropField,
  v: unknown,
  key: string,
  refs: Refs,
  code: boolean,
): Bad | null {
  if (
    !Array.isArray(v) ||
    v.length > (code && key === 'runs' ? CODE_RUNS : (f.max ?? 1000))
  )
    return bad(
      Array.isArray(v)
        ? `has ${v.length} items; it takes ${code && key === 'runs' ? CODE_RUNS : (f.max ?? 1000)} at most.`
        : 'is not a list.',
    )
  if (f.options)
    return v.length &&
      new Set(v).size === v.length &&
      v.every(x => oneOf(x, f.options!))
      ? null
      : bad(`is not a list of its choices, each once: ${choices(f.options)}.`)
  if (key !== 'runs')
    return v.every(x => isStr(x))
      ? null
      : bad('has an item that is not short text.')
  let chars = 0
  for (const r of v) {
    if (isObj(r) && r.br !== undefined) {
      if (r.br !== true || Object.keys(r).length !== 1)
        return bad('has a line break with other fields.')
      continue
    }
    if (
      !isObj(r) ||
      !only(r, RUN_KEYS) ||
      (typeof r.text !== 'string' && r.math === undefined)
    )
      return bad(
        'has an item that is not a text run. A run is { "text": "…" } with optional link, bind or style; a line break is { "br": true }.',
      )
    if (r.math !== undefined && (r.text !== undefined || !mathOk(r.math)))
      return bad(
        'has a run of maths that is not plain MathML, or that also has text.',
      )
    if (r.dark !== undefined && (!code || !isHex6(r.dark)))
      return bad(
        'has a dark colour that is not a #rrggbb colour on a code text.',
      )
    if (r.math !== undefined && code) return bad('has maths in a code text.')
    if (
      r.code !== undefined &&
      (r.code !== true || code || r.math !== undefined)
    )
      return bad(
        'has a run whose code is not true, or that is in a code text or holds maths. Give code: true to a run of words, or leave it out.',
      )
    if (
      r.lang !== undefined &&
      (typeof r.lang !== 'string' ||
        !LANG_RE.test(r.lang) ||
        code ||
        r.math !== undefined)
    )
      return bad(
        'has a run whose lang is not a language code such as "fa" or "en-GB", or that is in a code text or holds maths.',
      )
    chars +=
      (typeof r.text === 'string' ? r.text.length : 0) +
      (typeof r.math === 'string' ? r.math.length : 0)
    if (r.link !== undefined) {
      const lp = linkBad(r.link)
      if (lp) return bad(`has a run that ${lp}`)
    }
    for (const ref of [r.bind, r.bindHref]) {
      if (ref === undefined) continue
      if (isObj(ref) && ref.from === 'list') {
        if (ref === r.bindHref || code || !countOk(ref))
          return bad(
            'has a count that is not allowed. A run of a text counts rows with {"text":"","bind":{"from":"list","list":"<id>","field":"shown"}}, or "total".',
          )
        continue
      }
      const k = refs(ref)
      if (k === 'shape')
        return bad(
          `has a run bound to data in a way that is not allowed. ${RUN_BIND}`,
        )
      if (k === 'unknown')
        return bad(
          `has a run bound to data that does not exist. ${refs.missing?.(ref) ?? ''}`.trimEnd(),
          'UNKNOWN_SOURCE',
        )
      if (k === 'secret')
        return bad(
          'has a run bound to a secret value, which a page never shows.',
          'POLICY_VIOLATION',
        )
    }
    if (r.style !== undefined) {
      if (!isObj(r.style))
        return bad(
          `has a run style that is not an object. It takes ${choices(RUN_STYLE)}.`,
        )
      const odd = Object.keys(r.style).find(k => !RUN_STYLE.includes(k))
      if (odd !== undefined)
        return bad(
          `has a run style with a key a run does not take: ${shown(odd.slice(0, 40)).slice(0, 40)}. It takes ${choices(RUN_STYLE)}.`,
        )
      const [wrong] = checkStyle('text', { base: r.style }, c.styles).problems
      if (wrong)
        return bad(`has a run whose ${wrong.replace(/^style\.base/, 'style')}.`)
      const font = r.style.font
      if (
        typeof font === 'string' &&
        !font.startsWith('sys:') &&
        !c.fonts.has(font)
      )
        return bad('has a run that uses a font the site does not have.')
    }
  }
  return chars <= (code ? CODE_CHARS : (f.maxLength ?? 5000))
    ? null
    : bad(
        `has ${chars} characters; it takes ${code ? CODE_CHARS : (f.maxLength ?? 5000)} at most.`,
      )
}

export function checkNode(c: Ctx, t: TCtx, e: Entry) {
  const { w } = e
  const say = (message: string, path?: string, code?: Code) =>
    add(c, w, message, path, code)
  for (const k of Object.keys(w))
    if (!NODE_KEYS.has(k))
      say(`It has a field this version does not know: ${k.slice(0, 40)}.`, k)
  const spec = specOf(c, w.kind)
  if (!spec) {
    c.out.push({
      code: 'UNKNOWN_KIND',
      message: `Its kind "${typeof w.kind === 'string' ? w.kind.slice(0, 40) : '?'}" is not one this site knows.`,
      nodeId: idOf(w),
      path: 'kind',
      allowed: [...Object.keys(KINDS), ...c.kinds.keys()],
    })
    return
  }
  if (typeof w.name !== 'string' || w.name.length > 100)
    say('Its name must be text of at most 100 characters.', 'name')
  if (w.required !== undefined) {
    if (typeof w.required !== 'boolean')
      say('Its required mark must be true or false.', 'required')
    else if (!w.required && w.kind !== 'form' && w.kind !== 'field')
      say(
        'Only a form or a field can be marked not required; on any other kind the mark has no effect.',
        'required',
      )
  }
  if (w.accept !== undefined) {
    const allowed = CHECK_IDS.filter(x => !NEVER_ACCEPTED[x])
    if (w.kind === 'instance')
      say(
        'A component use accepts no findings; write accept on a part inside the component.',
        'accept',
      )
    else if (!isObj(w.accept) || !Object.keys(w.accept).length)
      say(
        'Its accept must be an object of finding names, each with a reason, such as { "gradient-text": "The wordmark is a gradient." }.',
        'accept',
      )
    else
      for (const [k, v] of Object.entries(w.accept))
        if (!(allowed as string[]).includes(k))
          c.out.push({
            code: 'INVALID_NODE',
            message: Object.hasOwn(NEVER_ACCEPTED, k)
              ? `Its accept names "${k}", which cannot be accepted: ${NEVER_ACCEPTED[k as CheckId]}.`
              : `Its accept names "${k.slice(0, 40)}", which is not a finding of culm check.`,
            nodeId: w.id,
            path: 'accept',
            allowed,
          })
        else if (
          typeof v !== 'string' ||
          !v.trim() ||
          v.length > 200 ||
          hasControl(v)
        )
          say(
            `Its accept needs a reason for "${k}": one line of 1 to 200 characters.`,
            `accept.${k}`,
          )
  }
  const refs = refsFor(e.items, c.app.values)
  if (w.kind === 'instance') {
    const ib = instanceBad(c, e, refs, t.comp)
    if (ib) say(ib.message, ib.path, ib.code)
  } else if (
    w.component !== undefined ||
    w.set !== undefined ||
    w.overrides !== undefined
  )
    say('Only a component use can name a component.', 'component')

  // Where it sits.
  const parent = placedIn(c, e)
  const pspec = parent && specOf(c, parent.kind)
  // An instance sits where its master's top block would (following nested root instances, with a cycle guard).
  let as: Kind | undefined
  /** The node a use stands for. */
  let drawn = w
  if (w.kind === 'instance') {
    const visited = new Set<string>()
    let cur: Node | undefined = w
    while (cur?.kind === 'instance' && typeof cur.component === 'string') {
      if (visited.has(cur.component)) break
      visited.add(cur.component)
      cur = c.comps.get(cur.component)?.root
    }
    as = cur && cur !== w ? cur.kind : undefined
    if (cur) drawn = cur
  }
  const aspec = (as && specOf(c, as)) || spec
  const akind = as && specOf(c, as) ? as : w.kind
  // The top block of a page, header or footer has no parent to check it, so it must be a container that fits anywhere a box does (a component's root is checked where its instance lands).
  if (
    !parent &&
    t.which !== 'component' &&
    (aspec.role !== 'container' ||
      (aspec.parents !== 'any' && !aspec.parents.includes('box')))
  )
    say(`The top block of a page, header or footer cannot be \`${akind}\`.`)
  if (parent && pspec) {
    if (aspec.parents !== 'any' && !aspec.parents.includes(parent.kind))
      say(
        `A ${aspec.label.toLowerCase()} cannot go inside ${an(pspec.label)}. It goes inside ${choices(aspec.parents)}.`,
      )
    if (akind === 'field' && parent.kind !== 'form') {
      let x: Entry | null = e.parent
      while (x && x.w.kind !== 'form') x = x.parent
      if (!x) {
        // a part of a component is named by its use: `<use>.<part>`
        if (!c.searched?.has(w.id) && !usedAlone(w) && !usedAlone(drawn))
          say(
            c.site
              ? 'Nothing uses this field: put it in a form, name it in a search list, or give it a change trigger.'
              : 'Nothing uses this field: put it in a form, or give it an action.',
          )
        if (isObj(drawn.props) && drawn.props.post !== undefined)
          say(
            'Nothing posts this field: remove post, or put it in a form.',
            'props.post',
          )
      }
    }
    if (pspec.children?.kinds && !pspec.children.kinds.includes(akind)) {
      let up = akind === 'form' ? e.parent : null
      while (up && up.w.kind !== 'form') up = up.parent
      // or the slot it is given to is itself a form
      const form =
        up?.w ?? (akind === 'form' && parent.kind === 'form' ? parent : null)
      const { kinds } = pspec.children
      // a table holds rows, and a row only cells: said here, so the next write is not refused for it
      const inner =
        kinds.length === 1 && kinds[0] !== parent.kind
          ? specOf(c, kinds[0])?.children?.kinds
          : undefined
      say(
        `A ${pspec.label.toLowerCase()} cannot hold ${an(aspec.label)}. It holds ${choices(kinds)}${inner ? `, which holds ${choices(inner)}` : ''}${form ? `.${as ? ` The piece ${choices([w.component])} is a form.` : ''} Move it outside the form ${choices([form.id])}${up ? '' : ` of the piece ${choices([e.parent?.w.component])}`}` : kinds.includes('box') && (aspec.parents === 'any' || aspec.parents.includes('box')) ? `: put the ${aspec.label.toLowerCase()} in a box` : ''}.`,
        'kind',
      )
      // a surface narrows these to the kinds its profile has
      c.out.at(-1)!.allowed = [...pspec.children.kinds]
    }
  }
  const into = intoOf(w)
  if (into !== undefined) {
    const use = e.parent?.w
    const comp =
      use?.kind === 'instance'
        ? c.comps.get(use.component as string)
        : undefined
    const slots = (comp?.props ?? []).filter(p => p.type === 'slot')
    if (use?.kind !== 'instance')
      say(
        'Its slot has "into", which only a child of a piece use takes. Remove it.',
        'slot.into',
      )
    else if (slots.length && !slots.some(p => p.key === into))
      say(
        `Its slot has "into": ${choices([into])}, which is no slot of "${comp!.name.slice(0, 40)}". Its slots are ${choices(slots.map(p => p.key))}.`,
        'slot.into',
      )
  }
  const sp = slotBad(
    landed(w),
    parent && (pspec ? parent : { ...parent, kind: 'box' }),
  )
  if (sp) say(`It ${sp}`, 'slot')

  // Children.
  const count = w.children?.length ?? 0
  // A leaf holds only what its `children` names (a shape's parts); a leaf with no `children` holds nothing.
  if (spec.role === 'leaf' && count && !spec.children)
    say('It cannot hold other nodes.', 'children')
  if (w.kind === 'shape') {
    const gt =
      isObj(w.props) && isObj(w.props.geometry)
        ? (w.props.geometry as { type?: unknown }).type
        : undefined
    if (gt === 'group' ? count < 1 : count)
      say(
        gt === 'group'
          ? 'A group must hold 1 to 32 shapes.'
          : 'Only a group holds shapes.',
        'children',
      )
    if (
      gt === 'group' &&
      (w.props!.geometry as { combine?: unknown }).combine === 'subtract'
    )
      for (const cutter of (w.children ?? []).slice(1))
        if (cutter.motion !== undefined)
          add(
            c,
            cutter,
            'A mask cutter part in a subtract shape cannot carry motion.',
            'motion',
          )
    if (e.parent?.w.kind === 'button')
      for (const layout of [false, 'tablet', true] as const)
        if (effectivePlacement(w, layout).mode !== 'behind') {
          say('A shape in a button is placed behind.', 'placement')
          break
        }
    if (e.parent?.w.kind === 'shape') {
      if (w.style !== undefined)
        say('A shape in a group has no style.', 'style')
      if (w.placement !== undefined)
        say('A shape in a group has no placement.', 'placement')
      let up = 0
      for (let x: Entry | null = e; x?.w.kind === 'shape'; x = x.parent) up++
      if (up > SHAPE_LIMITS.depth)
        say(`Shapes go at most ${SHAPE_LIMITS.depth} deep.`, 'children')
    }
  }
  if (searchOf(w) && count !== 1)
    say('A search list has one child, the row.', 'children')
  if (w.kind === 'text' && isObj(w.props) && Array.isArray(w.props.runs))
    for (const r of w.props.runs) {
      const b: unknown = isObj(r) ? (r as Obj).bind : undefined
      if (!isObj(b) || b.from !== 'list') continue
      const list = t.targets.get(b.list as string)
      if (
        !list ||
        !['list', 'table', 'grid'].includes(list.kind) ||
        list.repeat === undefined ||
        list.live !== undefined
      )
        say(
          'A count reads a list, a table or a grid of this page that repeats its rows, not a live one.',
          'props.runs',
        )
      else if (otherRow(c, t, e, list.id)) say(OTHER_LIST, 'props.runs')
    }
  const sorted: unknown = isObj(w.props) ? w.props.sorted : undefined
  if (w.kind === 'table-cell' && sorted !== undefined) {
    const row = parent
    const table = e.parent?.parent?.w
    if (t.which !== 'component' || table)
      if (table?.props?.header !== true || table.children?.[0] !== row)
        say(
          'Only a cell of the header row of a table says how the table is sorted: remove sorted, or give the table header.',
          'props.sorted',
        )
    walk(w, k => {
      if (Array.isArray(k.on) && k.on.some(x => isObj(x?.do) && 'sort' in x.do))
        say(
          "This cell's own sort button already says the order: remove sorted.",
          'props.sorted',
        )
    })
    if (isObj(sorted) && typeof sorted.value === 'string') {
      const v = c.app.values.get(sorted.value)
      if (v?.type !== 'text' || v.secret)
        say(
          `Its sorted follows "${sorted.value.slice(0, 40)}", which is not a text value of the site that a page may show.`,
          'props.sorted',
        )
    }
  }
  if (w.kind === 'list' && w.repeat !== undefined && count > 1)
    say('A repeating list must hold exactly 1 node.', 'children')
  if (w.kind === 'grid' && w.repeat !== undefined) {
    const item = KINDS.list.children!.kinds!
    const kid = w.children?.[0]
    // a use is judged by what its component draws
    const drawn =
      kid?.kind === 'instance'
        ? c.comps.get(kid.component as string)?.root.kind
        : kid?.kind
    if (count !== 1 || (drawn !== 'instance' && !item.includes(drawn!)))
      say(
        `A repeating grid holds exactly 1 node, ${choices(item)}: put what it repeats in one.`,
        'children',
      )
    if (parent && drawsItems(parent))
      say(
        'A grid that repeats is a list of its own, so it cannot be the item of another: put it in a box.',
        'repeat',
      )
  }
  if (spec.children && (count < spec.children.min || count > spec.children.max))
    say(
      spec.children.min === spec.children.max
        ? `It must hold exactly ${spec.children.min} node${spec.children.min === 1 ? '' : 's'}.`
        : `It must hold between ${spec.children.min} and ${spec.children.max} nodes.`,
      'children',
    )

  // Props.
  const props = w.props as unknown
  if (props !== undefined && !isObj(props))
    say('Its settings are not an object.', 'props')
  else {
    const pr = props ?? {}
    for (const [k, v] of Object.entries(pr)) {
      const f = Object.hasOwn(spec.props, k) ? spec.props[k] : undefined
      if (!f) {
        const near = Object.keys(spec.props).find(
          x => x.toLowerCase() === k.toLowerCase(),
        )
        // a form's or field's `label` style is how a label looks, not its words
        const style = k === 'label' ? undefined : styleNamed(k, spec.styles)
        say(
          `It has a setting ${choices([k])} that this kind does not have.${near ? ` Write "${near}".` : style ? ` "${style}" is a style: write it in style.base.` : ''}`,
          `props.${shown(k.slice(0, 40)).slice(0, 40)}`,
        )
        continue
      }
      const p = propBad(
        c,
        f,
        v,
        k,
        refs,
        w.kind === 'text' && pr.level === 'code',
      )
      if (k === 'language' && w.kind === 'text') {
        const own = !p
          ? pr.level !== 'code'
            ? '"language" is for a text with the level "code".'
            : Array.isArray(pr.runs) &&
                pr.runs.some(r => isObj(r) && (r.style ?? r.dark) !== undefined)
              ? 'The text has a language and colours of its own: keep one.'
              : ''
          : `The language ${choices([String(v)])} is not known. Known: ${CODE_NAMES.join(', ')}.`
        if (own) say(own, 'props.language', p?.code)
        continue
      }
      // a details' summaryIcon has its own sentences (validate/summary.ts)
      if (p && !(w.kind === 'details' && k === 'summaryIcon'))
        say(`Its ${k} ${p.message}`, `props.${k}`, p.code)
      else if (
        k === 'lang' &&
        (w.kind === 'text' || w.kind === 'button') &&
        !LANG_RE.test(String(v))
      )
        say(
          'Its lang must be a language code, such as "fa" or "en-GB".',
          'props.lang',
        )
    }
    for (const [k, f] of Object.entries(spec.props))
      if (f.required && pr[k] === undefined)
        say(
          `Its ${k} is missing${f.options ? `: it is one of ${choices(f.options)}` : ''}.`,
          `props.${k}`,
        )
    if (w.kind === 'shape') {
      const m = shapeShadowProblem(c, pr)
      if (m) say(m, 'props.shadow')
    }
    if (w.kind === 'text' && pr.visuallyHidden === true) {
      if (
        runLists(w).some(([, runs]) =>
          runs.some(
            r => isObj(r) && (r.link !== undefined || r.bindHref !== undefined),
          ),
        ) ||
        (isObj(w.bind) && w.bind.link !== undefined)
      )
        say(
          'A keyboard would land on a link nobody sees: show the text.',
          'props.visuallyHidden',
        )
      if (w.motion !== undefined)
        say('Nobody sees this text move: remove the motion.', 'motion')
    }
    if (pr.announce === true && pr.alert === true)
      say(
        'One block is either announced or an alert: remove one.',
        'props.announce',
      )
    if (pr.role !== undefined && oneOf(w.kind, DIR_CONTAINERS)) {
      const has =
        pr.as !== undefined && pr.as !== 'div'
          ? 'as'
          : isLinked(w)
            ? 'link'
            : ((['tabs', 'alert'] as const).find(k => pr[k]) ??
              (pr.layer === 'dialog'
                ? 'layer'
                : drawsItems(w)
                  ? 'repeat'
                  : parent && drawsItems(parent)
                    ? 'its list'
                    : // a status is read out already
                      pr.role === 'status' && pr.announce === true
                      ? 'announce'
                      : undefined))
      if (has)
        say(
          `Its role would take the place of what ${has} makes it for a screen reader: remove the role, or put it on a block around or inside this one.`,
          'props.role',
        )
    }
    if (w.kind === 'field') {
      checkField(e, say)
      c.site?.checkRangeHandles?.(w, say)
      c.site?.checkFileField?.(w, say)
    }
    checkSettings(c, t, e, pr, say)
  }
  // a surface refuses any tool, and its client leaves this out
  if (c.site && isObj(w.tool) && w.tool.fields !== undefined)
    checkQuestions(c, w.tool.fields, say)

  checkAfterEffects(w, say)

  // Style.
  const ts = isObj(props) ? props.textStyle : undefined
  if (
    w.kind === 'text' &&
    ts !== undefined &&
    !c.styles.text.some(x => x.id === ts)
  )
    say(textStyleBad(c, ts), 'props.textStyle')
  if (w.style !== undefined) {
    const sb = styleBad(c, w.kind, w.style, isLinked(w))
    if (
      !sb.length &&
      declsOf(w.style).some(d => d?.reveal) &&
      !(t.which === 'footer' && !e.parent)
    )
      say("Reveal belongs on the footer's top block only.", 'style')
    if (
      !sb.length &&
      declsOf(w.style).some(d => d?.side !== undefined) &&
      !(t.which === 'header' && !e.parent?.parent)
    )
      say("Side belongs on the header's top blocks only.", 'style')
    for (const b of sb) say(b.message, b.path)
    if (!sb.length) checkFollowStyle(t, e, say)
    if (!sb.length) checkWhenProps(c, e, say, refs)
    // A layer reacts only to a state this node or a node around it holds, and only to a value that state has.
    if (!sb.length && Array.isArray(w.style.when))
      for (const x of w.style.when) {
        const m = whenBad(c, t, e, x)
        if (m)
          c.out.push({
            code: 'INVALID_NODE',
            message: m.message,
            nodeId: idOf(w),
            path: 'style.when',
            ...(m.allowed ? { allowed: m.allowed } : {}),
          })
      }
  }

  checkStates(c, t, e, say)
  checkLive(c, t, e, say)
  checkIsland(c, t, e, say, (f, v, k) => propBad(c, f, v, k, refs))
  c.site?.checkMotion?.(c, e)
  unitHoverSplit(c, e)

  checkData(c, e, spec, refs, say)

  // hide, locked, origin, placement.
  if (w.hide !== undefined && !hideOk(w.hide))
    say(
      'Its hide is not one or more of { "desktop": true, "tablet": true, "phone": true }.',
      'hide',
    )
  if (w.locked !== undefined && (w.locked as unknown) !== true)
    say('Its lock setting is not valid.', 'locked')
  const o = w.origin as unknown
  if (
    o !== undefined &&
    !(
      isObj(o) &&
      only(o, ['block', 'version', 'look']) &&
      isStr(o.block) &&
      isNum(o.version, 0, 1e9) &&
      isStr(o.look)
    )
  )
    say('Its origin is not valid.', 'origin')
  else if (isObj(o) && !c.reg.block(o.block as string))
    say(
      `Its block "${(o.block as string).slice(0, 40)}" is not one a plug-in provides.`,
      'origin.block',
      'UNKNOWN_BLOCK',
    )
  checkPlacement(w, parent, say)
}

/** The layers of a style with their paths: the states, then each `when`, `atWidth` and `has` entry's decl. */
const styleLayers = (st: unknown): [string, unknown][] => declPaths(st as Style)

/** An `iconSize` on a button that draws no icon, on the node as written or as a use composes it. */
function checkIconSize(w: Node, say: (message: string, path?: string) => void) {
  if (w.kind !== 'button' || typeof w.props?.icon === 'string') return
  for (const [at, d] of declPaths(w.style))
    if (d.iconSize !== undefined) say(BUTTON_ICON_SIZE, `${at}.iconSize`)
}

/** A tip, a spotlight (in any layer) and a pattern that follows the pointer each draw in the node's `::after`, so a node takes one of them. */
function checkAfterEffects(
  w: Node,
  say: (message: string, path?: string) => void,
) {
  const pr = isObj(w.props) ? w.props : {}
  const spot = styleLayers(w.style).find(
    ([, d]) => isObj(d) && d.spotlight !== undefined,
  )
  const effects = [
    (typeof pr.tip === 'string' && pr.tip !== '' && 'props.tip') ||
      (isObj(w.bind) && w.bind.tip !== undefined && 'bind.tip'),
    spot && `${spot[0]}.spotlight`,
    isObj(pr.pattern) &&
      (pr.pattern as Obj).cursor !== undefined &&
      'props.pattern',
  ].filter(Boolean)
  if (effects.length > 1)
    say(
      'A tip, a spotlight and a pattern that follows the pointer each use the same layer of a block: it can have only one.',
      effects[0] as string,
    )
}

/**
 * A `follow` reads where the pointer is from the nearest container with `track` around it, so it needs one. A component is checked
 * where it is used, so a follow in one passes: without a tracked container around the use it stands still. A `beat` pulse animates
 * the `scale` a follow would set, so the two are not combined.
 */
function checkFollowStyle(
  t: TCtx,
  e: Entry,
  say: (message: string, path?: string) => void,
) {
  const st = e.w.style
  if (!isObj(st)) return
  const layers = styleLayers(st)
  const follows = layers.filter(([, d]) => isObj(d) && isObj(d.follow))
  if (!follows.length) return
  const own = isObj(e.w.props) ? e.w.props.track : undefined
  if (own === true || own === 'page')
    return say(
      'A follow cannot be on the container with track itself; put it on a block inside it.',
      `${follows[0][0]}.follow`,
    )
  let tracked = t.which === 'component'
  for (let a = e.parent; a && !tracked; a = a.parent) {
    const tr = isObj(a.w.props) ? a.w.props.track : undefined
    // a block in a component use's slot: the container around it may be in the component
    tracked = tr === true || tr === 'page' || a.w.kind === 'instance'
  }
  if (!tracked)
    say(
      'A follow needs a container with track around it, which says where the pointer is.',
      `${follows[0][0]}.follow`,
    )
  const scaled = follows.find(([, d]) => (d as Decl).follow!.scale)
  if (scaled && beats(st as Style)) say(BEAT_FOLLOW, `${scaled[0]}.follow`)
}

const SUBMIT_ONLY =
  'Only a button in a form takes type "submit": one with no link, tab or click action, and no command but close. Remove type, or put the button in a form.'
const inForm = (e: Entry) => {
  for (let a = e.parent; a; a = a.parent) if (a.w.kind === 'form') return true
  return false
}
const LINK_COMMAND =
  'A button with a command cannot also have a link, unless the command is close.'
/** A `type: "submit"` the compiler would drop: a link, a tab, a click action, a command but close, or no form (`inForm` undefined: a component's own tree, which cannot see the form its use sits in). */
const submitDropped = (w: Node, inForm: boolean | undefined) => {
  const pr = isObj(w.props) ? w.props : {}
  return (
    w.kind === 'button' &&
    pr.type === 'submit' &&
    (pr.link !== undefined ||
      pr.tabs === 'tab' ||
      (pr.command !== undefined && pr.command !== 'close') ||
      (Array.isArray(w.on) &&
        w.on.some(x => isObj(x) && x.on === 'click' && isObj(x.do))) ||
      inForm === false)
  )
}
/** A link the compiler would drop: only a close button follows its link. */
const linkDropped = (w: Node) => {
  const pr = isObj(w.props) ? w.props : {}
  return (
    w.kind === 'button' &&
    typeof pr.opens === 'string' &&
    typeof pr.command === 'string' &&
    pr.link !== undefined &&
    pr.command !== 'close'
  )
}

/** An `openOn` with nothing to open: it goes beside a command that shows a popover, or beside `opens` on a link or a submit. A bad value has the sentence of a select. */
const openOnDropped = (w: Node) => {
  const pr = isObj(w.props) ? w.props : {}
  return (
    w.kind === 'button' &&
    pr.openOn === 'hover' &&
    !(
      typeof pr.opens === 'string' &&
      (pr.command === 'toggle-popover' || pr.command === 'show-popover')
    ) &&
    !opensOnHover(w)
  )
}
const OPEN_ON =
  'Its openOn opens a popover, and this button has none to open: give it opens and the command toggle-popover or show-popover, or give it a link beside its opens, or remove openOn.'

const HOVER_TARGET =
  'A link or a submit button opens a popover on hover, and this node is none: give it the layer popover-auto or popover-manual.'

const BEAT_FOLLOW =
  'A follow with a scale cannot go with a beat pulse: the pulse animates the same scale.'
const beats = (st: Style) => declsOf(st).some(d => d?.pulse?.kind === 'beat')

/** Rules that tie settings together: layers, details, buttons. */
export function checkSettings(
  c: Ctx,
  t: TCtx,
  e: Entry,
  pr: Obj,
  say: (message: string, path?: string, code?: Code) => void,
) {
  const { w } = e
  const parent = e.parent?.w
  if (
    w.kind === 'details' &&
    pr.name !== undefined &&
    !(typeof pr.name === 'string' && DETAILS_NAME.test(pr.name))
  )
    say(
      'Its name must be 1 to 32 lowercase letters, digits and dashes.',
      'props.name',
    )
  if (pr.open === true && w.kind !== 'details') {
    if (pr.layer !== 'popover-manual')
      say('Open on load needs a manual popover.', 'props.open')
    else if (!t.closers.has(w.id)) say(OPEN_BAR, 'props.open')
  }
  if (pr.layer !== undefined && pr.open === true)
    for (let a: Entry | null = e; a; a = a.parent)
      if (a.w.repeat !== undefined) {
        say("A layer inside a list can't start open.", 'props.open')
        break
      }
  if (pr.layer === 'dialog') c.site?.checkRawDialog?.(c, t, w, say)
  // a part of a component may be given its layer by an instance; the composed pass judges it there
  const spec = t.which === 'component' ? undefined : specOf(c, w.kind)
  if (spec) checkLayerOnly(w, spec, say)
  if (pr.layer === 'dialog' && parent && drawsItems(parent))
    say(
      'Nest the dialog inside the list item; a direct list child must render as li.',
      'props.layer',
    )
  if (
    w.kind === 'embed' &&
    typeof pr.provider === 'string' &&
    Object.hasOwn(EMBEDS, pr.provider) &&
    typeof pr.id === 'string' &&
    !embedIdOk(pr.provider, pr.id)
  )
    say('Its id is not a valid id for that provider.', 'props.id')
  if (w.kind === 'details' && typeof pr.summary !== 'string')
    say('Its summary is missing.', 'props.summary')
  checkSummary(c, w, pr, say)
  if (w.kind === 'button') {
    if (
      pr.label === undefined &&
      !(isObj(w.bind) && w.bind.label !== undefined)
    )
      say('Its label is missing.', 'props.label')
    checkIconSize(w, say)
    // a submit button is written only for a button in a form with no link, tab or click action, and no command but close; any other would be dropped
    // a component's own tree cannot see the form its instance sits in, so it is judged without the form here; each use is held to the form in checkComposedTrees
    if (submitDropped(w, t.which === 'component' ? undefined : inForm(e)))
      say(SUBMIT_ONLY, 'props.type')
    if (openOnDropped(w)) say(OPEN_ON, 'props.openOn')
    const hover = opensOnHover(w)
    // a piece may leave the target to a setting: each use is held to giving it
    const asked =
      pr.command !== undefined &&
      t.comp?.props.some(
        p => isObj(p) && p.field === 'opens' && p.part === w.id,
      )
    if (
      !hover &&
      !asked &&
      (pr.command === undefined) !== (pr.opens === undefined)
    )
      say('Its command and its target go together.', 'props.command')
    else if (
      typeof pr.opens === 'string' &&
      (hover || typeof pr.command === 'string')
    ) {
      // a close button follows its link too: the states script shuts the dialog, the browser follows the link
      if (linkDropped(w)) say(LINK_COMMAND, 'props.link')
      const target = t.targets.get(pr.opens)
      const layer = isObj(target?.props) ? target.props.layer : undefined
      if (!target)
        say(
          'It points at a node that is not in this tree, the header or the footer.',
          'props.opens',
        )
      else if (
        pr.command === 'show-modal' || pr.command === 'close'
          ? layer !== 'dialog'
          : !(layer === 'popover-auto' || layer === 'popover-manual')
      )
        say(
          hover
            ? HOVER_TARGET
            : 'It points at a node that cannot take that command.',
          hover ? 'props.opens' : 'props.command',
        )
      else if (otherRow(c, t, e, pr.opens)) say(OTHER_ROW, 'props.opens')
      else if (pr.command !== 'close' && pr.command !== 'hide-popover') {
        const no = sheetBad(t, e, pr.opens)
        if (no) say(no, 'props.opens')
        else if (pr.openOn === 'hover' && t.targets.get(pr.opens)?.each)
          say(
            `"${pr.opens.slice(0, 40)}" is filled from the row when its button is pressed, so it does not open on hover: remove openOn, or put a popover of its own in the row.`,
            'props.openOn',
          )
      }
    }
  }
}

export function checkPlacement(
  w: Node,
  parent: Node | null,
  say: (message: string, path?: string, code?: Code) => void,
) {
  const placement = w.placement as unknown
  if (placement === undefined) return
  const valid = (v: unknown, partial = false) =>
    isObj(v) &&
    only(
      v,
      partial
        ? ['mode', 'x', 'y', 'from']
        : ['mode', 'x', 'y', 'from', 'tablet', 'phone'],
    ) &&
    ((partial && v.mode === undefined) || oneOf(v.mode, PLACEMENT_MODES)) &&
    (v.x === undefined || isNum(v.x, -2000, 2000)) &&
    (v.y === undefined || isNum(v.y, -2000, 2000)) &&
    (v.from === undefined || oneOf(v.from, PLACEMENT_EDGES))
  const p = placement as Obj
  // a bad `from` is named at its own path; the rest of a bad placement is one sentence at `placement`
  let badFrom = false
  for (const [v, where] of isObj(p)
    ? ([
        [p, 'placement'],
        [p.tablet, 'placement.tablet'],
        [p.phone, 'placement.phone'],
      ] as const)
    : [])
    if (isObj(v) && v.from !== undefined && !oneOf(v.from, PLACEMENT_EDGES)) {
      badFrom = true
      say(
        `Its ${where}.from is not "start" or "end"; use "end" to place it from the end edge, or leave it out for the start.`,
        `${where}.from`,
      )
    }
  if (badFrom) return
  if (
    !parent ||
    !valid(p) ||
    (p.tablet !== undefined && !valid(p.tablet, true)) ||
    (p.phone !== undefined && !valid(p.phone, true))
  )
    return say(
      `Its placement is not valid: it takes "mode" (one of ${choices(PLACEMENT_MODES)}), "x" and "y" from -2000 to 2000, "from", and the same in "tablet" and "phone".`,
      'placement',
    )
  for (const layout of [false, 'tablet', true] as const) {
    const v = effectivePlacement(w, layout)
    if (v.mode !== 'front' && v.mode !== 'behind' && (v.x || v.y))
      say('Only floating placement can have offsets.', 'placement')
    // reported where a layer sets the mode or the edge, not again on the layers that only inherit them
    const own = layout === false ? p : layout === 'tablet' ? p.tablet : p.phone
    if (
      v.from === 'end' &&
      v.mode !== 'front' &&
      v.mode !== 'behind' &&
      (layout === false || (isObj(own) && (own.mode ?? own.from) !== undefined))
    ) {
      const where =
        layout === false
          ? 'placement'
          : `placement.${layout === true ? 'phone' : 'tablet'}`
      const sets = isObj(own) && own.from !== undefined
      say(
        `Its ${where}${sets ? '.from' : ''} places it from the end edge, but its mode is not front or behind; set mode to front or behind, or set from to "start".`,
        `${where}${sets ? '.from' : ''}`,
      )
    }
    if (
      v.mode.startsWith('wrap-') &&
      (!(w.kind === 'image' || w.kind === 'video') ||
        !['box', 'row', 'column', 'grid', 'table-cell', 'details'].includes(
          parent.kind,
        ))
    )
      say('Wrap text needs media inside a content group.', 'placement')
  }
}

/** The words a `when` entry puts in place of a block's own: only what the kind takes, each held to the checks of the prop it replaces. */
function checkWhenProps(
  c: Ctx,
  e: Entry,
  say: (message: string, path?: string) => void,
  refs: Refs,
): void {
  const { w } = e
  const p = isObj(w.props) ? w.props : {}
  const bind = isObj(w.bind) ? w.bind : {}
  const all = Object.keys(WHEN_PROPS)
  for (const [i, x] of (w.style?.when ?? []).entries())
    for (const [k, v] of Object.entries(x.props ?? {})) {
      const at = `style.when[${i}].props.${k}`
      const kinds = Object.hasOwn(WHEN_PROPS, k) ? WHEN_PROPS[k] : undefined
      if (itemStateOk(x.state))
        say(
          `A when entry on a field of the row changes the style only: bind ${k.slice(0, 40)} to the field, or show one of two blocks with hidden.`,
          at,
        )
      else if (!kinds)
        say(
          `A when entry can change ${all.slice(0, -1).join(', ')} and ${all.at(-1)}, not "${k.slice(0, 40)}".`,
          at,
        )
      else if (!kinds.includes(w.kind))
        say(`A ${w.kind} takes no "${k}" in a when entry.`, at)
      else if (k === 'current' && typeof v !== 'boolean')
        say('A when entry sets current to true or false.', at)
      else if (
        k === 'current' &&
        currentProblem({ ...w, props: { ...p, current: v } })
      )
        say(currentProblem({ ...w, props: { ...p, current: v } })!, at)
      else if (
        k === 'disabled' &&
        w.kind === 'button' &&
        (p.link !== undefined || bind.link !== undefined)
      )
        say('A link cannot be disabled: hide it, or use a button.', at)
      else if ((k === 'disabled' || k === 'current') && bind[k] !== undefined)
        say(`Both bind and a when entry set ${k}: keep one.`, at)
      else if (
        k === 'runs' &&
        ([p.runs, v].some(
          l =>
            Array.isArray(l) &&
            l.some((r: unknown) => isObj(r) && (r.bind || r.bindHref)),
        ) ||
          bind.text !== undefined ||
          splitsText(c, w, ['lines', 'words', 'letters']))
      )
        say(
          'These words come from data (or are split by motion), so a when entry cannot replace them: use two texts.',
          at,
        )
      else if (
        k === 'label' &&
        (p.done !== undefined ||
          p.busy !== undefined ||
          bind.label !== undefined)
      )
        say(
          'The script rewrites this label, so a when entry cannot: remove done and busy, or use two buttons.',
          at,
        )
      else {
        const wrong = propBad(
          c,
          KINDS[w.kind as keyof typeof KINDS].props[k]!,
          v,
          k,
          refs,
          p.level === 'code',
        )
        if (wrong) say(`Its ${k} ${wrong.message}`, at)
      }
    }
}

/** The units a per-unit hover styles exist only once a motion splits the text. A surface runs this too: it has no rule of its own for `unitHover`. */
function unitHoverSplit(c: Ctx, e: Entry): void {
  const st: unknown = e.w.style
  if (!isObj(st) || !isObj(st.base) || st.base.unitHover === undefined) return
  if (!splitsText(c, e.w, ['letters', 'words']))
    add(c, e.w, UNIT_HOVER, 'style.base.unitHover')
}

/** Whether a step of the text's motion, its own or its effect's, targets one of these units of it. */
function splitsText(c: Ctx, w: Node, units: string[]): boolean {
  return motionsOf({ motion: c.effects.get(w) ?? w.motion }).some(
    m =>
      'steps' in m &&
      Array.isArray(m.steps) &&
      m.steps.some(s => isObj(s) && oneOf(s.target, units)),
  )
}
