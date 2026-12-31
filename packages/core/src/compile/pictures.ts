import type { Decl, FlowSlot, Node, SiteDocument } from '../document/index.ts'
import { declsOf, WIDTH_LAYERS } from '../document/layers.ts'
import type { Frame, Step } from '../document/motion.ts'
import { hiddenEverywhere } from '../document/names.ts'
import { find, orderedChildren, stepMotions, walk } from '../document/tree.ts'
import { WIDTHS } from '../layout/display.ts'

/** What is known of a picture file: its size, and the `srcset` of the file with the smaller copies kept beside it. */
export type Picture = { width: number; height: number; srcset?: string }

/** How a picture node is written on a published page, worked out from where it stands. */
export type PicturePlan = {
  /**
   * `now`: near the top of the page. `last`: with the page but after its own pictures, for one a visitor reaches with no warning to the
   * browser. `wait`: in a block that scrolls or in a layer, just before a visitor reaches it, which the page's script sees coming.
   * `near`: every other picture, when it comes near the window.
   */
  load: 'now' | 'last' | 'wait' | 'near'
  /** Hidden until a state changes, as in a tab that is closed at first: it opens where the visitor looks. */
  closed: boolean
  /**
   * How the file's size is written, so that it holds the picture's place and moves nothing once the picture is there: `sized` keeps the
   * `width` attribute, `stretched` lets the column set the width (the attribute would stop it), and undefined writes no size.
   */
  fit?: 'sized' | 'stretched'
  /** No block around it is as wide as its content, so the narrower natural width that `sizes` gives a picture on a phone moves nothing. */
  steady: boolean
}

/** The ways a page opens: at each width a style can change, in the light and the dark scheme, and where an `atWidth` holds or not. */
const VIEWS = WIDTHS.flatMap(width =>
  [false, true].flatMap(dark => [false, true].map(at => ({ width, dark, at }))),
)
type View = (typeof VIEWS)[number]

/** Each state with its first value, `name=value`: what a `when` entry finds as the page opens. */
type Opening = ReadonlySet<string>
const openingOf = (w: Node, above: Opening): Opening =>
  w.state?.length || w.live
    ? new Set([
        ...above,
        ...(w.state ?? []).map(s => `${s.name}=${s.initial}`),
        ...(w.live ? ['live=loading'] : []),
      ])
    : above

/**
 * Whether a block is drawn in this view as the page opens: not in a layer or a `details`, and not hidden by its `hide` or its style. The
 * steps are the order `compile/styles.ts` writes the display in, so the last that says wins.
 */
function showsAtOnce(
  w: Node,
  { width, dark, at }: View,
  opening: Opening,
): boolean {
  if (
    w.props?.layer !== undefined ||
    w.kind === 'details' ||
    // the page does not hold it, whatever a state says
    hiddenEverywhere(w)
  )
    return false
  const { style: st, hide } = w
  const base = !!st?.base?.hidden
  let hidden = base || !!hide?.desktop
  if (dark && base && st?.dark?.hidden === false) hidden = false
  // what the nearest width layer so far says
  let above: boolean | undefined
  for (const l of WIDTH_LAYERS.slice(0, WIDTHS.indexOf(width))) {
    // a phone shows again what a wider layout's `hide` took away
    if (l === 'phone' && (hide?.desktop || hide?.tablet)) hidden = false
    const own = st?.[l]?.hidden
    // a layer that shows writes a rule only where the ones above it hide
    if (own || (own === false && (above ?? base))) hidden = own
    // and a phone writes again what they hide, unless only the dark scheme shows it
    else if (l === 'phone' && (above ?? (base && st?.dark?.hidden !== false)))
      hidden = true
    above = own ?? above
    if ((l === 'phone' && hide?.phone) || (l === 'tablet' && hide?.tablet))
      hidden = true
  }
  if (dark && st?.dark?.hidden) hidden = true
  for (const [i, x] of (st?.when ?? []).entries())
    if (opening.has(`${x.state}=${x.is}`) || w.rowLayers?.includes(i))
      hidden = (dark ? x.dark?.hidden : undefined) ?? x.decl?.hidden ?? hidden
  // how wide its block is, is not known here, so an entry that shows or hides counts both ways
  if (st?.atWidth?.some(x => x.decl.hidden !== undefined)) hidden = !at
  return !hidden
}

const EAGER_IN_SECTION = 4

const scrolls = (d: Decl | undefined) =>
  d?.overflow === 'scroll-x' || d?.overflow === 'scroll-y'
/** Whether a block scrolls at a width: the narrowest layer that says. */
const scrollsAt = ({ style: st }: Node, width: View['width']) =>
  scrolls(
    [
      st?.base,
      ...WIDTH_LAYERS.slice(0, WIDTHS.indexOf(width)).map(l => st?.[l]),
    ]
      .filter(d => d?.overflow !== undefined)
      .at(-1),
  )

/**
 * The pictures near the top in one view: the header's, the page's first, and a few of its first section, of which a block that scrolls
 * shows one.
 */
function nearTop(
  root: Node,
  header: Node,
  view: View,
  site: Opening,
  /** The blocks with a picture somewhere in them: no other is looked into. */
  holds: ReadonlySet<Node>,
): Node[] {
  // those of a block that scrolls after its first: they count, and wait
  const behind = new Set<Node>()
  const kids = (w: Node, opening: Opening) =>
    orderedChildren(w).filter(c => showsAtOnce(c, view, openingOf(c, opening)))
  const pictures = (w: Node, above: Opening): Node[] => {
    if (!holds.has(w)) return []
    const opening = openingOf(w, above)
    // a live row's picture has no file until the answer comes
    if (w.kind === 'image') return w.bind?.src ? [] : [w]
    const found = kids(w, opening).flatMap(c => pictures(c, opening))
    if (scrollsAt(w, view.width)) for (const n of found.slice(1)) behind.add(n)
    return found
  }
  // the header's states are the whole site's
  const all = openingOf(header, site)
  const inRoot = openingOf(root, all)
  const shown = (w: Node) => showsAtOnce(w, view, openingOf(w, all))
  const sections = holds.has(root) && shown(root) ? kids(root, inRoot) : []
  const [first] = sections
  return [
    ...(shown(header) ? pictures(header, site) : []),
    ...sections.flatMap(c => pictures(c, inRoot)).slice(0, 1),
    ...(first ? pictures(first, inRoot) : []).slice(0, EAGER_IN_SECTION),
  ].filter(n => !behind.has(n))
}

const shifts = (f: Frame) =>
  !!(f.xPx || f.xPercent || f.yPx || f.yPercent || f.along)

/** The blocks a motion or a state moves, by the block it targets. */
function movedIn(trees: Node[]): Set<Node> {
  const moved = new Set<Node>()
  for (const tree of trees)
    walk(tree, w => {
      if (w.style?.when?.some(x => x.decl?.move)) moved.add(w)
      const targets = stepMotions(w).flatMap((m): Step['target'][] =>
        'steps' in m
          ? m.steps
              .filter(s => shifts(s.from) || shifts(s.to))
              .map(s => s.target)
          : // what an effect moves is known only to its plug-in
            ['self', 'children'],
      )
      for (const t of targets) {
        const at = typeof t === 'object' ? find(w, t.id) : w
        for (const n of (typeof t === 'object' ? t.part : t) === 'children'
          ? (at?.children ?? [])
          : [at])
          if (n) moved.add(n)
      }
    })
  return moved
}

/** The states that something other than a click sets too, so that no press of a visitor announces what they show. */
function unannounced(trees: Node[]): Set<string> {
  const found = new Set(['live'])
  for (const tree of trees)
    walk(tree, w => {
      for (const { on, do: d } of w.on ?? []) {
        const state =
          'set' in d
            ? d.set
            : 'toggle' in d
              ? d.toggle
              : 'step' in d
                ? d.step
                : undefined
        if (state && on !== 'click') found.add(state)
      }
      for (const arm of [w.live?.then ?? [], w.live?.else ?? []].flat())
        if ('show' in arm) found.add(arm.show)
    })
  return found
}

const COLUMNS = new Set(['column', 'list', 'form'])

const isRow = (p: Node): boolean =>
  p.kind === 'row' || declsOf(p.style).some(d => d.direction)

/** Whether its flex parent stretches a picture across; undefined where the layouts differ. */
function stretches(w: Node, p: Node): boolean | undefined {
  const own = (w.slot as FlowSlot).align
  if (own && own !== 'stretch') return false
  // `place` is a side margin: across a column, along a row
  if (w.style?.base?.place && !isRow(p)) return false
  if (declsOf(w.style).some(d => d.place)) return undefined
  const said = declsOf(p.style).flatMap(d => (d.align ? [d.align] : []))
  if (said.every(a => a === 'stretch')) return true
  return p.style?.base?.align && !said.includes('stretch') ? false : undefined
}

/** A block or a grid that leaves a picture its own width. A box is a column at a width where one of its children has an order. */
const leavesWidth = (p: Node): boolean =>
  p.kind === 'table-cell' ||
  (p.kind === 'box' &&
    !p.children?.some(c =>
      WIDTH_LAYERS.some(l => c.style?.[l]?.order !== undefined),
    )) ||
  (p.kind === 'grid' && !declsOf(p.style).some(d => d.align))

const framed = (d: Decl) =>
  d.padding ??
  d.border ??
  d.borderTop ??
  d.borderRight ??
  d.borderBottom ??
  d.borderLeft ??
  d.borderWidth

function fitOf(w: Node, p: Node | undefined): PicturePlan['fit'] {
  const slot = w.slot as FlowSlot
  if (!p || w.placement || slot.grow || slot.basis) return undefined
  const row = isRow(p)
  if (!row && !COLUMNS.has(p.kind) && !leavesWidth(p)) return undefined
  const across = !leavesWidth(p) && stretches(w, p)
  // a stretched picture in a row keeps, in Safari, the height it had before it loaded; and a row may be a column on a phone
  if (row && across !== false) return undefined
  const own = w.style?.base?.width !== undefined
  // Safari gives a stretched picture this high no height at all once it has a size, and in a grid a wrong one
  if (
    across !== false &&
    (!own || p.kind === 'grid') &&
    declsOf(w.style).some(d => d.height === 'fit')
  )
    return undefined
  if (own) return 'sized'
  if (across !== false) return across && 'stretched'
  // its width follows a height or a ratio of the author's, which the attribute would hold; and the attribute counts padding and borders in
  return declsOf(w.style).some(
    d =>
      d.height ??
      d.minHeight ??
      d.maxHeight ??
      d.aspect ??
      d.width ??
      framed(d),
  )
    ? undefined
    : 'sized'
}

/** Whether a block's width is still its container's: false where it shares a row or a cell by its content. */
function steadyIn(w: Node, p: Node): boolean {
  const slot = w.slot as FlowSlot
  if (declsOf(w.style).some(d => d.width === 'fit')) return false
  if (isRow(p))
    return !!slot.grow || !!slot.basis || w.style?.base?.width !== undefined
  if (p.kind === 'grid') return !declsOf(p.style).some(d => d.columns)
  return p.kind === 'box' || COLUMNS.has(p.kind)
}

/** The states, `name=value` as `name:value`, that show a block and that a press sets. */
function opensOf(
  w: Node,
  choices: ReadonlyMap<string, readonly string[]>,
  sudden: ReadonlySet<string>,
): string {
  const found = (w.style?.when ?? []).flatMap(({ state, is, decl, dark }) =>
    sudden.has(state) || state.startsWith('site.')
      ? []
      : (decl?.hidden ?? dark?.hidden) === false
        ? [`${state}:${is}`]
        : decl?.hidden
          ? (choices.get(state) ?? [])
              .filter(v => v !== is)
              .map(v => `${state}:${v}`)
          : [],
  )
  return [...new Set(found)].join(' ')
}

/** What the page's script reads on a block that holds waiting pictures: `data-near` when it scrolls, `data-opens` for the states that show it. */
export type PictureMark = { 'data-near'?: true; 'data-opens'?: string }

/** The plan of every picture of a published page, and the marks of the blocks around them. */
export function planPictures(
  root: Node,
  header: Node,
  footer: Node,
  /** A measured page is read when every picture is there, so none waits. */
  measured: boolean,
  /** The site's values, which a `when` reads as `site.<name>`. */
  values: SiteDocument['values'],
): { plans: Map<Node, PicturePlan>; marks: Map<Node, PictureMark> } {
  const site = new Set(
    (values ?? []).map(
      v => `site.${v.name}=${v.secret ? 'unset' : String(v.initial)}`,
    ),
  )
  const holds = new Set<Node>()
  const seek = (w: Node): boolean => {
    let any = w.kind === 'image'
    for (const c of w.children ?? []) if (seek(c)) any = true
    if (any) holds.add(w)
    return any
  }
  seek(header)
  seek(root)
  const now = new Set(
    VIEWS.flatMap(view => nearTop(root, header, view, site, holds)),
  )
  const trees = [header, root, footer]
  const moved = movedIn(trees)
  const sudden = unannounced(trees)
  const plans = new Map<Node, PicturePlan>()
  const marks = new Map<Node, PictureMark>()
  // the values of each state met so far
  const choices = new Map<string, readonly string[]>()
  // `held`: it opens, scrolls or moves into sight inside another block, which a browser does not look ahead into
  const visit = (
    w: Node,
    p: Node | undefined,
    steady: boolean,
    held: 'last' | 'wait' | undefined,
    clipped: boolean,
    closed: boolean,
    above: Opening,
  ) => {
    const opening = openingOf(w, above)
    const shuts =
      !!w.style?.when?.some(x => x.decl?.hidden !== undefined) &&
      !VIEWS.every(view => showsAtOnce(w, view, opening))
    closed ||= shuts
    for (const s of w.state ?? [])
      choices.set(s.name, s.values === 'on-off' ? ['on', 'off'] : s.values)
    if (clipped && moved.has(w)) held = 'last'
    if (w.kind === 'image')
      plans.set(w, {
        load: measured || now.has(w) ? 'now' : (held ?? 'near'),
        closed,
        fit: fitOf(w, p),
        steady,
      })
    const decls = declsOf(w.style)
    const near = decls.some(scrolls)
    if (near || w.props?.layer !== undefined) held ??= 'wait'
    const opens = shuts ? opensOf(w, choices, sudden) : ''
    if (!measured && (near || opens))
      marks.set(w, {
        ...(near ? { 'data-near': true } : {}),
        ...(opens ? { 'data-opens': opens } : {}),
      })
    clipped ||= decls.some(d => d.overflow === 'clip' || d.clip)
    for (const c of w.children ?? [])
      visit(c, w, steady && steadyIn(c, w), held, clipped, closed, opening)
  }
  for (const tree of trees)
    visit(
      tree,
      undefined,
      true,
      undefined,
      false,
      false,
      openingOf(header, site),
    )
  return { plans, marks }
}

/** When an `img` is fetched. A page whose pictures all wait would leave the ones a visitor opens or slides to blank at first. */
const LOADING: Record<PicturePlan['load'], Record<string, string>> = {
  now: {},
  last: { fetchpriority: 'low', decoding: 'async' },
  wait: { loading: 'lazy', decoding: 'async', fetchpriority: 'low' },
  near: { loading: 'lazy', decoding: 'async' },
}

/** The marks a size read from the file carries: its base rules undo what the attributes would change (see `PicturePlan.fit`). */
const FIT_CLASS = { sized: 's-pic', stretched: 's-pic-w' } as const

/** What the plan and the file add to an `img`, over what the author wrote. `file` is what is known of the file at `src`. */
export function pictureAttrs(
  w: Node,
  plan: PicturePlan,
  src: string | undefined,
  file: Picture | undefined,
): { attrs: Record<string, string | number>; mark?: string } {
  const p = w.props ?? {}
  const [width, height] = [p.width, p.height].map(v =>
    typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : undefined,
  )
  const own = width !== undefined || height !== undefined
  const fit = file && !own ? plan.fit : undefined
  const decls = declsOf(w.style)
  const widths = decls.flatMap(d => (d.width === undefined ? [] : [d.width]))
  const based = w.style?.base?.width !== undefined
  const heights = decls.flatMap(d => (d.height === undefined ? [] : [d.height]))
  // a height in the page's own units, which no file changes
  const tall =
    (height !== undefined || w.style?.base?.height !== undefined) &&
    heights.every(v => typeof v === 'object' && v.unit !== '%')
  // a picture whose width is given moves nothing when `sizes` changes its natural one; any other needs a steady container
  const given =
    (fit === 'sized' || width !== undefined || tall || based) &&
    widths.every(v => typeof v === 'object' && v.unit === 'px')
  const shaped =
    (width !== undefined || based) && w.style?.base?.aspect !== undefined
  // a width and a height are its shape, which the page's CSS says too
  const high =
    fit || tall || shaped || (width !== undefined && height !== undefined)
  const wide =
    width !== undefined || based || (fit && (fit === 'sized' || plan.steady))
  const copies =
    file?.srcset &&
    // these draw it by its natural width, which `sizes` changes
    !decls.some(
      d =>
        d.width === 'fit' ||
        (d.height === 'fit' && fit !== 'sized') ||
        d.maxWidth === 'none',
    ) &&
    !/[?#]/.test(src ?? '') &&
    (given || (plan.steady && (fit || own || based)))
  // drawn at the author's width, or at the wider one a crop to their height needs, unless a style may draw it wider
  const drawn =
    file &&
    width !== undefined &&
    !(w.slot as FlowSlot).grow &&
    !decls.some(
      d => d.width ?? d.minWidth ?? d.height ?? d.minHeight ?? d.aspect,
    )
      ? Math.min(
          file.width,
          Math.ceil(
            Math.max(width, ((height ?? 0) * file.width) / file.height),
          ),
        )
      : file?.width
  return {
    attrs: {
      ...(file && fit ? { width: file.width, height: file.height } : {}),
      ...(file && copies
        ? { srcset: file.srcset!, sizes: `min(100vw, ${drawn}px)` }
        : {}),
      // with no room kept for it, the tab would open flat and jump, and a strip or a dialog would grow as it comes
      ...LOADING[
        (plan.load === 'near' && plan.closed && !high) ||
        (plan.load === 'wait' && !(high && wide))
          ? 'last'
          : plan.load
      ],
    },
    mark: fit && FIT_CLASS[fit],
  }
}
