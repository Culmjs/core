import { drawsItems } from '../document/tree.ts'
import {
  KINDS,
  walk,
  type KindSpec,
  type Box,
  type Decl,
  type FlowSlot,
  type FreeSlot,
  type GridSlot,
  type Look,
  type Node,
  type Pattern,
  type Run,
  type SiteStyles,
} from '../document/index.ts'
import { itemStateOk, setsFromRow, siteStateOk } from '../document/app.ts'
import type { SiteParts } from './siteParts.ts'
import { joinsFirst } from '../document/names.ts'
import { tabsOf } from '../document/tabs.ts'
import { gpuMotion } from '../document/tree.ts'
import { EMBEDS } from '../document/embed.ts'
import { checkIconSize } from '../document/icons.ts'
import {
  LAYERS,
  STYLE_GROUPS,
  containerDir,
  isLinked,
  scrolls as scrollsSome,
  isOff,
  openedBy,
  opensOnHover,
  specFor,
} from '../document/kinds.ts'
import {
  ENDS,
  foldsOn,
  scrollsBy,
  whenDecls,
  WIDTH_LAYERS,
  type WhenPart,
  type WidthLayer,
} from '../document/layers.ts'
import {
  FIELD_INPUT,
  labelKeys,
  fieldIcon,
  tickOf,
} from '../style/openingPlan.ts'
import { openingPlan } from '../style/openingPlan.ts'
import {
  effectivePlacement,
  floating,
  wrapping,
  type LayoutFlag,
} from '../layout/placement.ts'
import { effectiveFreeBoxes, phoneBoxes } from '../layout/phone.ts'
import {
  childLayoutDisplay,
  listDisplay,
  orderedBox,
} from '../layout/display.ts'
import { checkSiteStyles } from '../style/index.ts'
import { resolveStyles } from '../style/resolveStyles.ts'
import {
  checkColor,
  checkStyle,
  colorCss,
  declCss,
  declsOf,
  escapeCss,
  isClear,
  STATE_NAME,
  stateNameOk,
  type StyleCtx,
} from '../style/decl.ts'
import { stylesOf } from '../style/siteStyles.ts'
import { SITE_HEX, lookCss } from '../style/look.ts'

import { SAFE_ID, domId } from './elementsBase.ts'
import { markColours } from './tickMark.ts'
import { shareRules, type RuleItem } from './shareRules.ts'
import { shapeRefs } from './elementsShape.ts'
import { ANCHORED } from './anchor.ts'
import {
  OPEN,
  held,
  holdRules,
  lateRules,
  slideRules,
  starting,
  type Late,
} from './opening.ts'
import {
  DENSITY,
  drifting,
  driftMs,
  FADE,
  patternBackground,
} from './stylesPatterns.ts'
import {
  CODE_HEX,
  type classNames,
  codeRunKey,
  FLEX,
  EDGE_FADE,
  GRAIN,
  KIND_AFTER,
  MARKED_SEL,
  KIND_CSS,
  MARKERS,
  ON_CONTROL,
  PRESSED_SEL,
  SELECTED_SEL,
  PSEUDO,
  STATE_SEL,
  TF,
  LOOPS,
  offScreen,
  SHIMMER_DARK,
  PULSES,
  TIP_CSS,
  VARIANTS,
  cols,
  currentMarkRules,
  detailsRules,
  dropdownRules,
  divideRules,
  turnedAt,
  turnedLines,
  isRow,
  fitSize,
  linkHoverRules,
  unitHoverRules,
  markerRules,
  mirror,
  pageStyle,
  n,
  fin,
  posInt,
  SLOT_ALIGN,
  checkedDecl,
  ownOf,
  FLIP,
  noRules,
  OWN,
  hasOwnBox,
  pick,
  place,
  rowRules,
  withTextStyle,
  wordsOf,
  dropCapCss,
  HANG_QUOTES,
  selectBox,
  underArrow,
  type CompileKind,
  type Extra,
  type Rules,
  type Variant,
} from './stylesRules.ts'

import type { Follow } from '../document/follows.ts'
import { wordings } from '../document/whenProps.ts'

const DISPLAY = /^[a-z]+(-[a-z]+)*( [a-z]+(-[a-z]+)*)?$/
/** A plug-in kind's display value, written only if it is a display keyword (or two); anything else is `block`. The plug-in is outside code. */
const displayOf = (spec: KindSpec, w: Node) => {
  const d = spec.display(w)
  return typeof d === 'string' && DISPLAY.test(d) ? d : 'block'
}

/**
 * The class-name start for a node id: `p<id>-`, with `.` written `_` and `~` written `-`. An id holds only [a-z0-9], `.` and `~`; any other
 * character is a bug in the caller. The leading `p` and the `-c`, `-k` and `-s` that follow keep names apart from each other and from unprefixed ones.
 */
const classStart = (p: string) => {
  if (p === '') return ''
  if (!/^[a-z0-9.~]+$/.test(p))
    throw new RangeError(
      `compileStyles: prefix ${JSON.stringify(p)} is not a node id`,
    )
  return `p${p.replace(/\./g, '_').replace(/~/g, '-')}-`
}

/** Where a rule of an `on` list sits relative to the class: after a details' summary, on the control's `::before`, on the thumb of a range in either vendor's pseudo-element, or on its placeholder. */
/** How the place of a `when` layer on a field of the row is tested: `data-row` lists those that hold. */
const ROW = '[data-row'
const ON = {
  summary: '>summary',
  mark: '::before',
  thumbWk: '::-webkit-slider-thumb',
  thumbMz: '::-moz-range-thumb',
  ph: '::placeholder',
  legend: '>legend',
} as const
/** The compile kinds of a field's own wrapper (its label or, for a radio group, its fieldset). */
const FIELD_WRAPS = new Set<CompileKind>([
  'field',
  'field-row',
  'field-group',
  'field-legend',
  'field-pick',
])
const CENTRED = new Set<string>([
  'box',
  'row',
  'column',
  'grid',
  'free',
  'form',
  'list',
])
/** The site's `centreMaxWidth`: `true` centres the containers, `all` every kind. */
export type Centre = boolean | 'all'
const centres = (on: Centre | undefined, w: Node) =>
  on === 'all' || (!!on && CENTRED.has(w.kind))
/** The kinds that are centred at their own width; any other is as wide as its parent up to its max width. */
const OWN_WIDTH = new Set<string>(['image', 'button', 'icon'])
/** `centreMaxWidth`: a block with a max width and no slot align of its own sits in the middle of its parent's cross axis (a column's width, a block's width), unless that parent sets an align of its own. */
function centred(on: Centre | undefined, w: Node, p: Node | null): boolean {
  if (
    !centres(on, w) ||
    (w.style?.base?.maxWidth ?? 'none') === 'none' ||
    // its place is its button's
    ANCHORED.some(l => w.style?.[l]?.anchor)
  )
    return false
  // `stretch` is what every added block carries (the default of a flow slot), so it is no choice; start, center and end are
  const own = (w.slot as { align?: unknown }).align
  if (own !== undefined && own !== 'stretch') return false
  if (!p) return true
  const base = p.style?.base
  return (
    p.kind === 'column' &&
    base?.direction !== 'row' &&
    (base?.align === undefined || base.align === 'stretch')
  )
}

/** A row that stacks on a phone by itself: no nav, no direction of its own there, and not under `centreMaxWidth`. */
const foldsAlone = (w: Node, centre: Centre | undefined): boolean =>
  w.kind === 'row' &&
  !centre &&
  w.props?.as !== 'nav' &&
  w.props?.as !== 'breadcrumb' &&
  !(['md', 'sm', 'phone'] as const).some(v => w.style?.[v]?.direction)

/** Whether a block, or one inside it, scrolls sideways. A code text does by itself; under `centreMaxWidth` containment already keeps its line out of the track. */
const scrolls = (w: Node, centre: Centre | undefined): boolean =>
  declsOf(w.style ?? {}).some(
    d => d.overflow === 'scroll-x' || d.overflow === 'scroll',
  ) ||
  (!centre && w.kind === 'text' && w.props?.level === 'code') ||
  !!w.children?.some(c => scrolls(c, centre))

/** Whether a block, or one inside it, truncates a single line with an ellipsis. */
const truncates = (w: Node): boolean =>
  declsOf(w.style ?? {}).some(d => d.truncate === true) ||
  !!w.children?.some(truncates)

/** What lets go of the edges a dialog or a popover is held to (the browser centres it with a margin on every side and holds it to every edge): the side across from a place or an edge the author names. */
const letGo = (d: Decl | undefined, base: Decl | undefined): string[] => {
  const { place: at, margin, inset } = d ?? {}
  const own = { ...base?.inset, ...inset }
  return [
    ...((at === 'start' || at === 'end') &&
    margin === undefined &&
    base?.margin === undefined
      ? [`margin-inline-${at}:0`]
      : []),
    ...(
      [
        ['left', 'right'],
        ['top', 'bottom'],
      ] as const
    ).flatMap(([a, b]) =>
      inset && !own[a] !== !own[b] ? [`${own[a] ? b : a}:auto`] : [],
    ),
  ]
}

/** Whether a layer is to drop the 44 px a control is tall at least: a height the author sets is the height, unless a wider layer sets a least height (one of the same layer is written after). */
const dropsFloor = (st: NonNullable<Node['style']>, v: Variant): boolean =>
  v === 'base' ||
  !(
    [
      'base',
      ...WIDTH_LAYERS.slice(
        0,
        Math.max(0, WIDTH_LAYERS.indexOf(v as WidthLayer)),
      ),
    ] as const
  ).some(l => st[l]?.minHeight !== undefined)

/** `centreMaxWidth`: the only child of a row that has a max width and no slot align or grow of its own sits in the middle of the row. */
function lone(on: Centre | undefined, w: Node, p: Node | null): boolean {
  if (!centres(on, w) || p?.kind !== 'row' || p.children?.length !== 1)
    return false
  if ((w.style?.base?.maxWidth ?? 'none') === 'none') return false
  const s = w.slot as { align?: unknown; grow?: unknown }
  return (
    (s.align === undefined || s.align === 'stretch') &&
    !s.grow &&
    p.style?.base?.direction !== 'column'
  )
}

/** Declarations without the ones an equal one further on writes over. A `;` in quotes (a file's address) ends none. */
function lastOf(parts: string[]): string[] {
  const later = new Set<string>()
  return parts
    .toReversed()
    .flatMap(part => {
      if (!part) return [part]
      const own = part
        .split(part.includes('"') ? /;(?=(?:[^"]*"[^"]*")*[^"]*$)/ : ';')
        .toReversed()
        .filter(d => !later.has(d) && later.add(d))
      return own.length ? [own.toReversed().join(';')] : []
    })
    .toReversed()
}

export function prepareStyles(
  t: Node,
  ctx: {
    look: Look
    /** The site's `centreMaxWidth`: a block with a max width and no slot align of its own centres in its parent. */
    centre?: Centre
    /** A document's own page: a shadow root registers no properties, so a surface keeps the estimate of `fitWidth`. */
    exactFit?: boolean
    /** The site's `print`: what a printed page cannot use is left out, unless the block's own `print` layer says so. */
    print?: boolean
    /** The colours motions leave blocks in on a printed page, by node id. */
    moved?: ReadonlyMap<string, Decl>
    mode: 'edit' | 'live'
    /** Live output that holds still: a measured site page (a surface plays its own). */
    still?: boolean
    style: StyleCtx
    styles?: SiteStyles
    /** The colours and shadows the registry's plug-ins ship; the site's own styles win. */
    plugin?: Pick<SiteStyles, 'colors' | 'shadows'>
    dir?: 'rtl'
    prefix?: string
    /** The buttons that say by themselves whether they are the chosen one (`choiceInfo`, `valueChoices`). */
    chosen?: () => ReadonlySet<string>
    /** Where a state that follows a choice has its values (`followIn`). */
    follow?: Follow
    /** Names each class (`classNames`), for a surface; without it a class is named by its place. */
    named?: ReturnType<typeof classNames>
    /** The kinds a registry's plug-ins add; a node of one is styled like any other node. */
    kinds?: ReadonlyMap<string, KindSpec>
    /** What only a site draws; absent on a surface. */
    parts?: SiteParts
  },
) {
  const classOf = new Map<string, string>()
  // pulse and drift play on a live page, never in the editor or under a measure
  const moves = ctx.mode === 'live' && !ctx.still
  const prefix = classStart(ctx.prefix ?? '')
  // A class rule names a look font by the look's variable, which holds the same stack; the look block itself keeps `ctx.style`, or it would write `--s-head:var(--s-head)`.
  const { headingFont, bodyFont, labelFont } = ctx.look
  const pageRtl = ctx.dir === 'rtl'
  const pageDeclStyle: StyleCtx = {
    ...ctx.style,
    rtl: pageRtl,
    fontFamily: ref => {
      const stack = ctx.style.fontFamily(ref)
      return stack === undefined
        ? stack
        : ref === headingFont
          ? 'var(--s-head)'
          : ref === bodyFont
            ? 'var(--s-body)'
            : labelFont !== undefined && ref === labelFont
              ? 'var(--s-label)'
              : stack
    },
  }
  const rtlDeclStyle: StyleCtx = pageRtl
    ? pageDeclStyle
    : { ...pageDeclStyle, rtl: true }
  const ltrDeclStyle: StyleCtx = pageRtl
    ? { ...pageDeclStyle, rtl: false }
    : pageDeclStyle
  // Stored values are checked again here, as at save: a site's styles that fail fall back to the defaults, and a block's style that fails writes nothing.
  const pluginStyles = ctx.plugin ?? { colors: [], shadows: [] }
  const pluginColors = new Set(pluginStyles.colors.map(c => c.id))
  // on a page that marks its own links the current layer also follows a part being read
  let marksLinks = false
  walk(t, w => {
    marksLinks ||= !!ctx.parts && w.props?.current === 'auto'
  })
  /** The layers a link or a submit opens on hover: it names its layer by `data-hover` and not by `commandfor`. */
  const hoverLinks = new Set<string>()
  let linkStyle = ctx.styles?.links !== undefined
  const siteStyles = resolveStyles(
    stylesOf({
      styles: checkSiteStyles(stylesOf(ctx), pluginColors).styles,
      look: ctx.look,
    }),
    ctx.look,
    pluginStyles,
  )
  const textStyles = siteStyles.text
  const print =
    ctx.print && ctx.mode === 'live'
      ? ctx.parts?.sitePrint(t, ctx.look, siteStyles, pageDeclStyle, ctx.moved)
      : undefined
  // `extra` writes more base rules for the class, right after its own; its `key` puts what they depend on in the dedup key.
  const classes = new Map<
    string,
    {
      cls: string
      kind: CompileKind
      r: Record<Variant, string>
      inline?: Partial<Record<Variant, string>>
      extra?: Extra
      /** The current layer's selector tail, on a control that marks its own state. */
      marked?: string
      /** The ids of the layers the class's buttons open, for its `expanded` layer. */
      opens: Set<string>
      /** A details' summary rule of each layer, written right after the layer's own rule. */
      sum?: Record<Variant, string>
    }
  >()
  const byKind = new Map<CompileKind, string[]>()
  // a code text's colours (Shiki's light one and the dark one): one class per pair the page uses, so a token costs a class name and not an inline style
  const codeColors = new Map<
    string,
    { cls: string; light?: string; dark?: string }
  >()
  // blocks that use grain, textFill and fitWidth: each is one shared rule at the end, so a page pays for it once
  const iconSized: string[] = []
  const grainy: string[] = [],
    filled: string[] = [],
    capped: string[] = [],
    wrapped: string[] = [],
    // the textFill blocks that have a fill of their own on any layer, or clip it (bgClip)
    boxed: string[] = [],
    fitted: string[] = []
  /** The lines sized by a hidden copy of their words: `true` where the copy is an element of its own. */
  const fits = new Map<string, boolean>()
  let shader = false
  let edgeFaded = false
  let hyphenated = false
  let hung = false
  // blocks that appear after scrolling, a pinned footer, any tooltip, and any link back to the top of the page: also shared rules
  const appearing = new Map<number, string[]>(),
    revealed: string[] = [],
    // each header column with its width and the narrowest window it stands in
    sided: { id: string; w: number; min: number }[] = []
  // the kinds of the page's disabled nodes
  const offKinds = new Set<string>()
  const tails = new Map(STATE_SEL)
  const off = ctx.mode === 'edit' ? '[data-off]' : ':disabled'
  // a press that takes its row is stopped while a write is on its way, and always on a link whose row has no value: the rows script says so
  let rowed = false
  if (ctx.mode === 'live')
    walk(t, w => {
      rowed ||=
        w.each !== undefined ||
        w.rowSets !== undefined ||
        (w.kind === 'button' && setsFromRow(w))
    })
  const offSel = (k: CompileKind) =>
    k === 'button' && rowed
      ? ':is(:disabled,[aria-disabled=true])'
      : k === 'button' || ON_CONTROL.has(k)
        ? off
        : FIELD_WRAPS.has(k)
          ? `:has(${off})`
          : '[data-off]'
  // a hover or press look, on a page that holds a disabled node of the kind, leaves that node out: the class may be an enabled one's too
  const answers = (v: Variant, k: CompileKind) => {
    const own = tails.get(v)!
    return offKinds.has(FIELD_WRAPS.has(k) || ON_CONTROL.has(k) ? 'field' : k)
      ? `${own.slice(0, -1)}:not(${offSel(k)}))`
      : own
  }
  let tips = false,
    toTop = false
  // the spotlight blocks
  const spotty: string[] = []
  // the drawn tick controls (a switch is a drawn one), which forced colours give back to the browser
  const drawnTicks: { id: string; sw: boolean }[] = []
  // the drawn ranges, which forced colours give back to the browser as well
  const drawnRanges: string[] = []
  // the classes' owners that remove their focus outline, which forced colours put back: a shadow ring is not drawn there
  const unringed: { id: string; tail: string }[] = []
  // the pulsing blocks, and the pulses they use (one set of keyframes per kind)
  const pulsing: string[] = [],
    pulseKinds = new Set<'ping' | 'beat'>()
  // the blocks that loop (`animate`), by loop: written once per page like the pulses
  const looping = new Map<keyof typeof LOOPS, string[]>()
  // the drifting patterns, and the blocks held to the window
  const drifts: string[] = [],
    fixtures: string[] = []
  // a scheme action on any node: the visitor can switch a light-look page to dark
  let schemed = false
  const boxes = new Map<string, Map<string, Box>>()
  const desktopBoxes = new Map<string, Map<string, Box>>()
  const tabletBoxes = new Map<string, Map<string, Box>>()

  /** The layers placed against their opener: DOM id to node id (`nameAnchors`). */
  const anchors = new Map<string, string>()
  const add = (
    id: string,
    kind: CompileKind,
    rules: Rules,
    extra?: Extra,
    marked?: string,
    sum?: Record<Variant, string>,
    opens?: string,
  ) => {
    const r = {} as Record<Variant, string>
    for (const v of VARIANTS) {
      if (rules[v].length) rules[v] = lastOf(rules[v])
      r[v] = rules[v].join(';')
    }
    const defaults = Object.hasOwn(KIND_CSS, kind)
    if (!defaults && !extra && !sum && VARIANTS.every(v => !r[v])) return
    // Kind is part of the key so each class gets one kind's defaults.
    const key = JSON.stringify([
      kind,
      ...VARIANTS.map(v => r[v]),
      extra?.key ?? '',
      // only a class that has a current layer differs by it
      marked !== undefined && !!r.current && marked,
      ...(sum ? [sum] : []),
    ])
    let e = classes.get(key)
    if (!e) {
      e = {
        cls: ctx.named?.('c', key) ?? `${prefix}c${classes.size.toString(36)}`,
        kind,
        r,
        extra,
        marked: r.current ? marked : undefined,
        sum,
        opens: new Set(),
      }
      // Keep explicit show/restore declarations in their original cascade positions.
      // An actual inline motion target can opt into an atomic box at these points.
      for (const v of VARIANTS)
        if (rules[v].includes('display:inline'))
          (e.inline ??= {})[v] = rules[v]
            .map(d => (d === 'display:inline' ? INLINE_DISPLAY : d))
            .join(';')
      classes.set(key, e)
      if (defaults) byKind.set(kind, [...(byKind.get(kind) ?? []), e.cls])
    }
    if (r.expanded && opens) e.opens.add(opens)
    classOf.set(id, e.cls)
  }

  const styleNode = (w: Node, p: Node | null, rtl: boolean) => {
    const declStyle = rtl ? rtlDeclStyle : ltrDeclStyle
    const link = isLinked(w)
    const spec = specFor(w.kind, link, ctx.kinds, scrollsSome(w.style))
    // a kind the core does not know (a plug-in's) has no defaults here: it writes no rules
    if (!spec) return
    const r = noRules()
    linkStyle ||= declsOf(w.style).some(d => d?.links)
    // the editor draws no shader
    shader ||= ctx.mode !== 'edit' && !!gpuMotion(w)
    const props = w.props ?? {}
    const checked =
      checkStyle(
        w.kind,
        withTextStyle(w, textStyles),
        siteStyles,
        ctx.kinds,
        link,
        // a `has` or a change may have stopped the scrolling: its focus layer is then left out below, not the whole style
        true,
      ).style ?? {}
    const st = pageStyle(checked, rtl) ?? {}
    // a disabled block, field or button answers no pointer: no hover or press look (`answers`), no lifting letters and no hand
    if (isOff(w) || (w.kind === 'field' && props.disabled === true)) {
      offKinds.add(
        w.kind === 'text' && props.level === 'code' ? 'code' : w.kind,
      )
      delete st.base?.unitHover
      for (const d of declsOf(st)) if (d.cursor === 'pointer') delete d.cursor
    }
    // a first letter cut from a word whose letters join would break the word (measure/silent.ts says so)
    if (joinsFirst(wordsOf(w))) for (const d of declsOf(st)) delete d.dropCap
    // one line, sized for words nobody knows yet, would run out of the window: such a text wraps
    if (ctx.parts?.wordsLater(w)) for (const d of declsOf(st)) delete d.fitWidth
    // the canvas is a screen, and a click on it picks a block
    if (ctx.mode === 'edit') {
      delete st.print
      for (const d of declsOf(st)) delete d.pointerEvents
    }
    // the layer a button opens; its `expanded` layer has nothing to follow without one
    const opens = ctx.parts && openedBy(w).find(id => SAFE_ID.test(id))
    if (ctx.parts && opens && opensOnHover(w)) hoverLinks.add(opens)
    if (opens === undefined) delete st.expanded
    if (w.kind === 'free') {
      r.base.push(cols(n(props.cols, 24)))
      boxes.set(w.id, phoneBoxes(w))
      desktopBoxes.set(w.id, effectiveFreeBoxes(w))
      tabletBoxes.set(w.id, effectiveFreeBoxes(w, 'tablet'))
      if (w.children?.some(child => floating(child) || floating(child, true))) {
        for (const layout of [false, 'tablet', true] as const) {
          const geometry = (
            layout === true ? boxes : layout ? tabletBoxes : desktopBoxes
          ).get(w.id)!
          const rows = Math.max(
            1,
            ...[...geometry.values()].map(b => fin(b.y) + fin(b.h)),
          )
          // Absolute grid children cannot create the row tracks their area references.
          const rule = `grid-template-rows:${w.children.some(child => floating(child, layout)) ? `repeat(${rows},minmax(24px,auto))` : 'none'}`
          if (layout === true) r.phone.push(rule)
          else if (layout === false) r.base.push(rule)
          else if (!r.base.includes(rule)) r.tablet.push(rule)
        }
      }
    }
    if (w.kind === 'grid') {
      // a column that holds a sideways scroller or a truncated text may be narrower than its content, or nothing would scroll or truncate
      const whole = ctx.centre && !scrolls(w, true) && !truncates(w)
      r.base.push(cols(n(props.cols, 1), whole))
      // the same count keeps the widths the author gave the columns
      const same = (n: unknown) => !!st.base?.columns && n === props.cols
      if (posInt(props.tabletCols) && !same(props.tabletCols))
        r.tablet.push(cols(props.tabletCols as number, whole))
      if (posInt(props.phoneCols)) {
        if (!same(props.phoneCols))
          r.phone.push(cols(props.phoneCols as number, whole))
        // the tablet's count would carry down to the phone
        else if (posInt(props.tabletCols) && !same(props.tabletCols))
          r.phone.push(declCss(pick(st.base, ['columns']), declStyle, true))
      }
    }
    // a form's own button is 44 px tall at least (style/baseCss.ts): a height the author sets is the height. Written for every button, so that buttons of one look share one rule
    if (w.kind === 'button')
      for (const v of VARIANTS)
        if (st[v]?.height !== undefined && dropsFloor(st, v))
          r[v].push('min-height:0')
    const marker =
      w.kind === 'list' ? (props.marker ?? w.repeat?.marker) : undefined
    const start = Number.isInteger(props.start)
      ? (props.start as number)
      : undefined
    const reversed = props.reversed === true
    // `expand` runs before compiling, so the children are the real items.
    const count = w.children?.length ?? 0
    // `ctx.parts`: a surface takes no embed, layer, site value or open page, so its client needs none of this (scripts/build-client.ts)
    const embed =
      ctx.parts &&
      w.kind === 'embed' &&
      typeof props.provider === 'string' &&
      Object.hasOwn(EMBEDS, props.provider)
        ? EMBEDS[props.provider]
        : undefined
    // A form has no frame until a host's script adds one, so it is a compact link until then (the frame's height is the `more` rule below).
    if (ctx.parts && embed?.h)
      r.base.push(
        `aspect-ratio:auto;${embed.form ? 'min-height:120px' : `height:${embed.h}px`}`,
      )
    if (
      w.kind === 'image' &&
      typeof props.fit === 'string' &&
      KINDS.image.props.fit.options?.includes(props.fit)
    )
      r.base.push(`object-fit:${props.fit}`)
    // room for the markers inside the list's own box; a padding of the author's is written after
    if (w.kind === 'grid' && drawsItems(w))
      r.base.push('margin:0;padding:0;list-style:none')
    if (w.kind === 'list' && MARKERS.has(marker))
      r.base.push('padding-inline-start:1.5em')
    // a linked block is an `a`: it keeps the text colour, takes no underline, and a box is block as a div is (a row and a column are flex already)
    if (link)
      r.base.push(
        `${w.kind === 'box' ? 'display:block;' : ''}color:inherit;text-decoration:none`,
      )
    // a width container is as wide as its content, which is nothing, where its parent does not stretch it: with no width it fills what its margins leave (two older names of `stretch`, then its own); a width of another layer or of a placement is written after
    const h = st.base?.height
    // an `aspect` beside a height of its own is a width too
    const ratio =
      st.base?.aspect !== undefined && typeof h === 'object' && h.unit !== '%'
    if (st.base?.queryWidth && st.base.width === undefined && !ratio)
      r.base.push(
        'width:-moz-available;width:-webkit-fill-available;width:stretch',
      )
    // what a row does on a phone by itself: a nav or breadcrumb wraps, any other stacks (CSS keeps a flex row a row; under `centreMaxWidth` only a layer that asks folds it). A layer that ends below 768 px and names the key means a phone too; `tablet` does not count
    const navRow = props.as === 'nav' || props.as === 'breadcrumb'
    const phoneKey =
      w.kind !== 'row'
        ? undefined
        : navRow
          ? ('wrap' as const)
          : ctx.centre
            ? undefined
            : ('direction' as const)
    const ownPhone =
      !!phoneKey &&
      // a nav's own `phone` value is written after the built-in one
      (st.md?.[phoneKey] !== undefined ||
        st.sm?.[phoneKey] !== undefined ||
        (!navRow && !!st.phone?.direction))
    const folds = foldsAlone(w, ctx.centre)
    if (phoneKey && !ownPhone)
      r.phone.push(navRow ? 'flex-wrap:wrap' : 'flex-direction:column')
    const layered =
      typeof props.layer === 'string' && LAYERS.includes(props.layer)
    if (layered) for (const v of VARIANTS) r[v].push(...letGo(st[v], st.base))
    // where the centred button's reset goes, before the author's declarations; -1 for none
    let resetAt = -1
    if (ctx.centre && w.kind === 'button') {
      // a button centres its label; an author's paint wins over the form button's line and weight
      r.base.push('justify-content:center')
      if (st.base?.bg !== undefined || st.base?.color !== undefined)
        resetAt = r.base.length
    }
    const isCode = w.kind === 'text' && props.level === 'code'
    // an inline span ignores overflow and text-overflow until it is a box of its own
    if (
      w.kind === 'text' &&
      props.level === 'span' &&
      declsOf(st).some(d => d.truncate === true)
    )
      r.base.push('display:inline-block;vertical-align:bottom')
    // a code line scrolls inside its own box: without this its width reaches the page, from a grid track or a flex item alike
    const entries = [
      ...(Array.isArray(st.when) ? st.when : []).flatMap(x =>
        whenDecls(x).map(([, d]) => d),
      ),
      ...(Array.isArray(st.atWidth) ? st.atWidth : []).map(x => x.decl),
    ]
    const widths = [st.base, st.tablet, st.md, st.sm, st.phone, ...entries]
      .map(x => x?.width)
      .filter(v => v !== undefined)
    if (ctx.centre && isCode)
      r.base.push(
        // containment keeps the longest line out of a grid track's min-content and the box's own min width (so no `min-width:0`), but would zero the size `fit` works from; the node's width rules come after this one and win, and with no base width it fills
        widths.includes('fit')
          ? 'min-width:0;max-width:100%'
          : !widths.length
            ? 'min-width:0;contain:inline-size;width:100%'
            : `${st.base?.width ? '' : 'width:100%;'}${widths.every(v => v === 'fill') ? '' : 'max-width:100%;'}contain:inline-size`,
      )
    const pattern = props.pattern as Pattern | undefined
    if (pattern && w.kind !== 'free')
      r.base.push('position:relative;isolation:isolate')

    if (p?.kind === 'free') {
      const here = place(
        desktopBoxes.get(p.id)!.get(w.id) ?? (w.slot as FreeSlot),
      )
      if (here) r.base.push(here)
      const tb = tabletBoxes.get(p.id)!.get(w.id)
      if (tb && place(tb) !== here) {
        r.tablet.push(place(tb))
      }
      const b = boxes.get(p.id)!.get(w.id)
      if (b) {
        r.phone.push(place(b))
      } else if (!w.hide?.phone) r.phone.push('display:none')
    } else if (p && FLEX.has(p.kind)) {
      const f = w.slot as FlowSlot
      // under `centreMaxWidth` a text item never shrinks below its longest word, unless it opts into breaking them
      // (a code text under `centreMaxWidth` and a truncated text set their own min-width)
      if (!(ctx.centre && isCode) && !st.base?.truncate)
        r.base.push(
          ctx.centre &&
            w.kind === 'text' &&
            st.base?.overflowWrap !== 'anywhere'
            ? 'min-width:min-content'
            : 'min-width:0',
        )
      const grow = Number.isFinite(f.grow) && f.grow! >= 0 ? f.grow : undefined
      const basis = f.basis
        ? declCss(checkedDecl({ width: f.basis }), declStyle)
        : ''
      // `flex:0 1 auto` is the initial value, and no rule of lower weight sets `flex` on a node element (`main`, the one base rule with `flex`, is not a node)
      if (grow || basis)
        r.base.push(
          `flex:${grow ?? 0} 1 ${basis ? basis.slice('width:'.length) : '0%'}`,
        )
      // a row that folds to a column has no width left to share: a child sizes by its content or its height, not from 0 or from a basis that was a width
      if ((basis || (ctx.centre && grow)) && isRow(p)) {
        let folded = false
        for (const v of WIDTH_LAYERS) {
          const to =
            p.style?.[v]?.direction ??
            (v === 'phone' && foldsAlone(p, ctx.centre) ? 'column' : undefined)
          if (to === undefined || (to === 'column') === folded) continue
          folded = !folded
          // a narrower layer that is a row again shares its width as the base does
          r[v].push(
            `flex-basis:${folded ? 'auto' : basis ? basis.slice('width:'.length) : '0%'}`,
          )
        }
      }
      const wd = w.style?.base?.width
      if (typeof wd === 'object') {
        // in a row that scrolls sideways a share of the width would shrink to fit, and the row never scroll
        const rail = isRow(p) && p.style?.base?.overflow === 'scroll-x'
        if (wd.unit === 'px' || rail) r.base.push('flex-shrink:0')
        // with nothing to shrink it, a `fit` basis would draw the block as wide as its longest line, not its width
        if (wd.unit !== 'px' && rail && f.basis === 'fit')
          r.base.push('flex-basis:auto')
      }
      if (lone(ctx.centre, w, p))
        // a lone block with a max width in a row sits in the middle of the row's main axis (a header's inner row)
        r.base.push('margin-inline:auto')
      if (centred(ctx.centre, w, p))
        // a web block is as wide as its parent up to its max width, so the width is the parent's unless one is set
        r.base.push(
          w.style?.base?.width === undefined && !OWN_WIDTH.has(w.kind)
            ? 'align-self:center;width:100%'
            : 'align-self:center',
        )
      // `stretch` is what every added block carries and CSS calls `auto`: under `centreMaxWidth`, or in a parent with an align of its own, it writes nothing, so the parent's align decides
      else if (
        f.align &&
        SLOT_ALIGN.includes(f.align) &&
        !(
          f.align === 'stretch' &&
          (ctx.centre ||
            declsOf(p.style ?? {}).some(
              d => d.align !== undefined && d.align !== 'stretch',
            ))
        )
      )
        r.base.push(`align-self:${f.align}`)
    } else if (p?.kind === 'box' && centred(ctx.centre, w, null)) {
      // a block parent: the same as `margin-inline:auto`, which a button's inline box does not take
      r.base.push(
        w.kind === 'button'
          ? 'display:flex;width:fit-content;margin-inline:auto'
          : 'margin-inline:auto',
      )
    } else if (p?.kind === 'grid') {
      const g = w.slot as GridSlot
      const [gc, gr] = [posInt(g.cols), posInt(g.rows)]
      // an `fr` track is as wide as its content at least, and a height the row stretches makes one through the ratio
      if (
        (w.style?.base?.aspect !== undefined ||
          scrolls(w, ctx.centre) ||
          (truncates(w) && !st.base?.truncate) ||
          (w.kind === 'text' &&
            !isCode &&
            st.base?.overflowWrap === 'anywhere')) &&
        !st.base?.minWidth
      )
        r.base.push('min-width:0')
      if (gc) r.base.push(`grid-column:span ${gc}`)
      if (gr) r.base.push(`grid-row:span ${gr}`)
      const pc = posInt(p.props?.phoneCols)
      const tc = posInt(p.props?.tabletCols)
      if (gc && tc && gc > tc) r.tablet.push(`grid-column:span ${tc}`)
      if (gc && pc && gc > pc) r.phone.push(`grid-column:span ${pc}`)
      // A tablet cap would otherwise carry down to a phone with more columns than the tablet.
      else if (gc && pc && tc && gc > tc) r.phone.push(`grid-column:span ${gc}`)
    }
    for (const v of [
      'base',
      'tablet',
      'md',
      'sm',
      'hover',
      'dark',
      'phone',
    ] as const)
      if (p?.style?.[v]?.snap) r[v].push('scroll-snap-align:start')
    // a stop does nothing until its scroller snaps, so a parent that snaps in an entry needs no rule of that entry here; one that scrolls in base is the scroller, or an outer one would stop at them
    if (
      !p?.style?.base?.snap &&
      scrollsBy(p?.style?.base) &&
      [p?.style?.when, p?.style?.atWidth].some(
        l =>
          Array.isArray(l) && l.some(x => whenDecls(x).some(([, d]) => d.snap)),
      )
    )
      r.base.push('scroll-snap-align:start')

    if (w.hide?.desktop || w.hide?.tablet)
      r.phone.push(`display:${displayOf(spec, w)}`)
    // A field's paint and sizing belong to its control; a native tick box is 1.25em, so its row or group takes them all. A drawn one (a switch, or `appearance: none`) takes its own paint, like any control.
    const { tick, drawn: drawnTick } =
      w.kind === 'field' ? tickOf(props, st) : { tick: false, drawn: false }
    const ticked = tick
    const drawn = drawnTick
    // a range is drawn from its own style by `appearance: none`, its thumb by `mark`
    const range = w.kind === 'field' && props.input === 'range'
    const rdrawn = range && st.base?.appearance === 'none'
    // a details' summary and outline are written on the summary, not on the item
    const keysOf =
      w.kind === 'field'
        ? labelKeys(props, st)
        : w.kind === 'details'
          ? spec.styles.filter(k => k !== 'summary' && k !== 'outline')
          : spec.styles
    const sumCss = Object.fromEntries(VARIANTS.map(v => [v, ''])) as Record<
      Variant,
      string
    >
    // Where a `when` layer applies: a site value reads from the page root, where the live script mirrors it as `data-v-<name>`. A name or value that fails the grammar writes nothing, even if a tree skipped the save check.
    // A field of the row: `data-row` on the block lists the places of the entries that hold, so rows share one class and no value of theirs is in the CSS.
    const whenAt = (x: NonNullable<typeof st.when>[number]) => {
      const site = !!ctx.parts && siteStateOk(x?.state)
      const state: unknown = x?.state
      if (itemStateOk(state))
        return { site, at: `[data-row~="${st.when!.indexOf(x)}"]` }
      return !x ||
        !(stateNameOk(x.state) || site) ||
        !STATE_NAME.test(String(x.is))
        ? undefined
        : {
            site,
            at: site
              ? `:where(:root[data-v-${x.state.slice(5)}="${x.is}"])`
              : (ctx.follow?.at.get(w.id)?.get(`${x.state}=${x.is}`) ??
                `[data-s-${x.state}="${x.is}"]`),
          }
    }
    // `:where()` keeps both forms at 0,1,0: the block inside the holder, and the holder itself; a site value is the root's, so only the descendant form exists.
    const whenSels = (
      at: string,
      site: boolean,
      cls: string,
      // an entry's own hover, dark and darkHover say the two forms in one selector, which is shorter with a tail after it
      part: WhenPart = 'decl',
    ) =>
      at.startsWith(ROW)
        ? [`.${cls}:where(${at})`]
        : site
          ? [`${at} .${cls}`]
          : part === 'decl'
            ? [`:where(${at}) .${cls}`, `.${cls}:where(${at})`]
            : [`.${cls}:where(${at},${at} *)`]
    // a field's control is at most two elements inside the block that carries `data-row`, and never inside another that does
    const partAt = (at: string) =>
      at.startsWith(ROW) ? `${at}>*,${at}>:not([data-row])>*` : at
    // each declaration of each entry, with what it is written over: the base, and the parts of its own entry before it
    const whenParts = (Array.isArray(st.when) ? st.when : []).flatMap(x => {
      const where = whenAt(x)
      return where
        ? whenDecls(x).map(([part, d], i, all) => ({
            ...where,
            part,
            d,
            under: Object.assign(
              {},
              st.base,
              ...all.slice(0, i).map(([, u]) => u),
            ) as Decl,
          }))
        : []
    })
    // a rule of one part, written from the selector of its block: `hover` leaves a disabled node out as the hover layer does, and the scheme is tested on the block itself, so a holder that is the page root still matches
    const partRule = (
      part: WhenPart,
      k: CompileKind,
      sels: string[],
      tail: string,
      write: (sels: string[]) => string,
    ) => {
      const over = part === 'hover' || part === 'darkHover'
      const at = (scheme?: string) =>
        sels.map(
          s =>
            `${s}${scheme ? `:where(.s-site.s-scheme-${scheme} *)` : ''}${
              // a summary's hover is its own
              !over
                ? tail
                : tail === ON.summary
                  ? `${tail}${answers('hover', k)}`
                  : `${answers('hover', k)}${tail}`
            }`,
        )
      return part === 'dark' || part === 'darkHover'
        ? `${write(at('dark'))}@media (prefers-color-scheme: dark){${write(at('auto'))}}`
        : write(at())
    }
    // `transition.opening` (docs/overview.md), as `openingPlan` decides it: the one answer validation refuses by.
    // Only on a live page: the editor draws the open look at once (a layer is drawn open in place), with nothing playing.
    const plan =
      ctx.mode === 'live' && st.base?.transition?.opening
        ? openingPlan(w.kind, props, st, spec.styles)
        : undefined
    const opening = plan?.plays ? st.base!.transition : undefined
    const isLayer = !!ctx.parts && !!plan?.plays && plan.layer
    // the looks a block opens to (each with where it applies) and what each starts from
    const looks = plan?.plays
      ? plan.looks.flatMap(l => {
          const where =
            l.when === undefined ? undefined : whenAt(st.when![l.when]!)
          // the dark part of an entry is of its open look too, so what it alone changes fades as well
          const dark = l.when === undefined ? undefined : st.when![l.when]!.dark
          return l.when === undefined || where
            ? [{ decl: dark ? { ...l.decl, ...dark } : l.decl, sel: where }]
            : []
        })
      : []
    const plays = !!opening && looks.length > 0
    // a layer that sets its own `transition` holds `display` (and `overlay`) in its own property list
    const holds =
      plays && !isLayer
        ? (css: string) => held(css, false)
        : plays
          ? (css: string) => held(css, true)
          : undefined
    // a layer writes a `transition-property` of its own with a `transition` or a `follow` that has a `lag`
    const ownList = (d: Decl) => !!(d.transition || d.follow?.lag)
    const ownTransition =
      plays && declsOf(st).some(d => d !== st.base && ownList(d))
    const hasBox = !!st.base?.textFill && hasOwnBox(st)
    if (print?.bare(w.id)) r.base.push('--s-pf:0px')
    const letsOn = declsOf(st).some(d => d.overscroll === 'auto')
    // not the value of a block around this one
    if (letsOn) r.base.push('--s-os:initial')
    const cuts = w.kind === 'text' && truncates(w)
    const limits = (['minWidth', 'maxWidth'] as const).filter(
      k => cuts && declsOf(st).some(d => d[k] !== undefined),
    )
    const floors = cuts && declsOf(st).some(d => d.overflowWrap === 'normal')
    // which layers and entries hold at once is known only in the browser, so on a text that truncates in any of them none may undo another:
    // `balance` and `hyphens` set how lines break and not whether they do, and `truncate` reads the limits the others set
    const ownCss = (d: Decl, over: boolean) => {
      let css = declCss(d, declStyle, over)
      // an `overflow` holds the scroll unless some layer that applies with it says `auto`
      if (letsOn)
        css = css
          .replace(
            /(^|;)overscroll-behavior:contain/,
            '$1overscroll-behavior:var(--s-os,contain)',
          )
          .replace(
            /(^|;)overscroll-behavior-x:(\w+)/,
            (all, at: string, v: string) =>
              `${at}--s-os:${v === 'auto' ? v : 'initial'}${at ? all : `;${all}`}`,
          )
      if (!cuts) return css
      css = css.replace(
        /(^|;)text-wrap:(\w+)/g,
        (_, at: string, v: string) =>
          `${at}text-wrap-style:${v === 'wrap' ? 'auto' : v}`,
      )
      // the floor that `overflowWrap: "normal"` brings back (`beside`) is none while the text is cut
      if (floors && d.truncate !== undefined)
        css += `;--s-ww:${d.truncate ? '0px' : 'initial'}`
      for (const k of limits) {
        const [name, none, held] =
          k === 'minWidth'
            ? ['min-width', '0', '--s-tn']
            : ['max-width', '100%', '--s-tx']
        if (d[k] !== undefined)
          css += `;${held}:${declCss({ [k]: d[k] }, declStyle).slice(name.length + 1)}`
        else if (d.truncate)
          css = css.replace(`;${name}:${none}`, `;${name}:var(${held},${none})`)
      }
      return css
    }
    // the css of a layer or an entry, with a divider's border kept to its top edge (an hr draws it twice as thick, and a `sides` list has no meaning there)
    const layerCss = (d: Decl, over: boolean) => {
      // a textFill block's own picture and clip are handed to its shared rule (below), which draws them under the letters' gradient
      if (hasBox) {
        // what the letters are where they cannot be the gradient: the author's colour, else the gradient's first one, chosen for this fill
        const { from, to } = d.textFill ?? {}
        const plain =
          // the block's own colour: one that its site text style brings was not chosen for this fill
          w.style?.base?.color !== undefined
            ? undefined
            : over && d.color !== undefined
              ? 'currentcolor'
              : from && colorCss(isClear(from) ? to! : from)
        return [
          ownCss(d, over)
            .replace(/(^|;)background-image:/, '$1--s-fi:')
            .replace(/(^|;)background-clip:/, '$1--s-bc:'),
          plain && `--s-tc:${plain}`,
        ]
          .filter(Boolean)
          .join(';')
      }
      if (w.kind !== 'divider') return ownCss(d, over)
      const border = d.border && { ...d.border, sides: undefined }
      return ownCss(border ? { ...d, border } : d, over).replace(
        /(^|;)border:/,
        '$1border:0;border-top:',
      )
    }
    // what a layer after base inherits
    const underOf = (v: Variant): Decl =>
      Object.assign(
        {},
        st.base,
        ...(v === 'print'
          ? [st.tablet, st.md]
          : WIDTH_LAYERS.slice(
              0,
              Math.max(0, (WIDTH_LAYERS as readonly string[]).indexOf(v)),
            ).map(l => st[l])),
      )
    // the css of a layer after base or an entry: without the ellipsis, the block's own `nowrap`, `preWrap` and `overflow` hold again
    const overCss = (d: Decl, under: Decl = {}) =>
      layerCss(
        w.kind !== 'text'
          ? d
          : {
              ...(d.truncate === false &&
                pick(under, ['nowrap', 'preWrap', 'overflow'])),
              // both write `white-space`: with one taken back, the other holds again
              ...(d.preWrap === false && under.nowrap && { nowrap: true }),
              ...(d.nowrap === false && under.preWrap && { preWrap: true }),
              ...d,
            },
        true,
      )
    const floor = (v: string) => `min-width:${floors ? `var(--s-ww,${v})` : v}`
    // what a layer or an entry of the block writes beside its declarations; `under` is what it inherits, and base has none
    const beside = (d: Decl | undefined, under?: Decl): string[] => {
      const ta = w.kind === 'button' ? d?.textAlign : undefined
      const wrap =
        under &&
        w.kind === 'text' &&
        !isCode &&
        under.minWidth === undefined &&
        d?.minWidth === undefined &&
        !(d?.truncate ?? under.truncate)
          ? d?.overflowWrap
          : undefined
      return [
        // A menu that scrolls sideways (tabs) stays on one line: `wrap` can only turn wrapping on, and a menu wraps by default.
        w.kind === 'menu' &&
          (d?.overflow === 'scroll-x' || d?.overflow === 'scroll') &&
          'flex-wrap:nowrap',
        // a field in a row has its words centred on its control; back to a column, the label stretches again
        w.kind === 'field' &&
          d?.direction &&
          `align-items:${d.direction === 'row' ? 'center' : 'normal'}`,
        // A button lays its label out as a flex item, so its text alignment moves the label unless `justify` places it.
        ta &&
          d?.justify === undefined &&
          `justify-content:${ta === 'center' ? 'center' : ta === 'end' ? 'flex-end' : 'flex-start'}`,
        // a text that opts into breaking overlong words in a later layer also drops the flex/grid min-content floor unless it sets a minWidth of its own
        wrap &&
          (ctx.centre && p && FLEX.has(p.kind)
            ? wrap === 'anywhere'
              ? 'min-width:0'
              : floor('min-content')
            : p?.kind === 'grid'
              ? wrap === 'anywhere'
                ? 'min-width:0'
                : floor('auto')
              : undefined),
      ].filter(x => typeof x === 'string')
    }
    const aligns = (d: Decl | undefined) =>
      d?.align !== undefined || d?.direction !== undefined
    const listCss = (list: NonNullable<ReturnType<typeof listDisplay>>) =>
      list.display === 'grid'
        ? `display:grid;grid-template-columns:minmax(0,max-content);justify-content:${list.align};align-items:start`
        : 'display:flex;align-items:' + list.align
    for (const v of VARIANTS) {
      if (!st[v] || !OWN(spec, v)) continue
      const d = pick(st[v], keysOf)
      // The three layouts write z-index themselves, below.
      if (v === 'base' || (WIDTH_LAYERS as readonly string[]).includes(v))
        delete d.z
      // Dark's hiding is written late (see `Extra.dark`), after the tablet and phone display restores that would otherwise show it again.
      if (v === 'dark' || v === 'print') delete d.hidden
      // A transform is one declaration, so a layer that sets any part restates the parts it inherits (state layers and dark take base; a width layer takes base then each wider width layer).
      if (v !== 'base' && TF.some(k => d[k] !== undefined)) {
        // a printed page is as wide as a tablet, and narrower than `md` ends
        const wide =
          v === 'print' ? 2 : (WIDTH_LAYERS as readonly string[]).indexOf(v)
        const from = [
          st.base,
          ...(wide < 0 ? [] : WIDTH_LAYERS.slice(0, wide).map(l => st[l])),
        ]
        Object.assign(d, ...from.map(x => pick(x, TF)), pick(st[v], TF))
      }
      const under = v === 'base' ? undefined : underOf(v)
      let s = under ? overCss(d, under) : layerCss(d, false)
      if (print) s = print.mark(w.id, s, d, v)
      if (v !== 'base' && ownList(d) && holds) s = holds(s)
      if (s) r[v].push(s)
      if (w.kind === 'details')
        sumCss[v] = declCss(
          pick(st[v], ['outline', 'summary']),
          declStyle,
          v !== 'base',
        )
      r[v].push(...beside(st[v], under))
    }
    if (resetAt >= 0) {
      // only what the author leaves unset: a full `border:` shorthand or a `font-weight:` of the author's own would be doubled
      const own = r.base.join(';')
      const reset = [
        !/(^|;)border:/.test(own) && 'border:0',
        !/(^|;)font-weight:/.test(own) && 'font-weight:inherit',
      ].filter(Boolean)
      if (reset.length) r.base.splice(resetAt, 0, reset.join(';'))
    }
    if (st.base?.fitWidth) {
      const exact = ctx.exactFit
        ? ctx.parts?.fitExact(w, st, shader, ctx)
        : undefined
      r.base.push(
        fitSize(
          wordsOf(w).length,
          !!st.base.upper ||
            (/[A-Z]/.test(wordsOf(w)) &&
              wordsOf(w) === wordsOf(w).toUpperCase()),
          !!exact,
        ),
      )
      fitted.push(w.id)
      if (ctx.parts && exact) {
        fits.set(w.id, exact.element)
        for (const [v, css] of exact.track) r[v].push(css)
      }
    }
    // A list (or a repeating column) laid out as a column and aligned centre or end moves its rows as one block: they share the widest row's width and
    // left edge, instead of each row shrinking to its own text and sitting at its own place (a ragged left edge). One grid column sized to the widest
    // row, never wider than the list, does that; a layout that drops the alignment goes back to the flex column.
    for (const v of ['base', 'tablet', 'md', 'sm', 'phone'] as const) {
      // a band written only where it aligns or lays out the list itself
      if ((v === 'md' || v === 'sm') && !aligns(st[v])) continue
      const list = listDisplay(w, v, st)
      if (list) r[v].push(listCss(list))
    }
    // Explicit wrapping establishes a block formatting context, even inside an authored flex/grid group.
    for (const layout of [false, 'tablet', true] as const) {
      const phone = layout === true,
        tablet = layout === 'tablet'
      const target = phone ? r.phone : tablet ? r.tablet : r.base
      // The layout above has already written its rules and the cascade carries them down, so below desktop only differences are written.
      const prev: LayoutFlag = phone ? 'tablet' : false
      const geo = phone ? boxes : tablet ? tabletBoxes : desktopBoxes
      const size = (k: 'width' | 'height') =>
        (phone
          ? (st.phone?.[k] ?? st.sm?.[k] ?? st.md?.[k] ?? st.tablet?.[k])
          : tablet
            ? st.tablet?.[k]
            : undefined) ?? st.base?.[k]
      if (
        w.children?.some(c => floating(c, layout) && (!tablet || !floating(c)))
      )
        target.push('position:relative;isolation:isolate')
      const display = childLayoutDisplay(w, layout)
      if (display === 'ordered')
        target.push('display:flex;flex-direction:column')
      if (display === 'wrap') target.push('display:flow-root')
      if (display === 'restore') target.push(`display:${displayOf(spec, w)}`)
      if (!p || (tablet && !w.placement?.tablet)) continue
      const placement = effectivePlacement(w, layout),
        mode = placement.mode
      // the edge `x` counts from, written logically so a right-to-left page mirrors it
      const edge = (l: LayoutFlag) =>
        effectivePlacement(w, l).from === 'end' ? 'end' : 'start'
      const other = (e: 'start' | 'end') => (e === 'end' ? 'start' : 'end')
      if (mode === 'front' || mode === 'behind') {
        const z = p.kind === 'free' ? fin(geo.get(p.id)?.get(w.id)?.z) : 0
        target.push(
          `position:absolute;z-index:${(mode === 'front' ? 20000 : -20000) + z};inset-inline-${edge(layout)}:${fin(placement.x)}px;top:${fin(placement.y)}px`,
        )
        // a layer that moves the edge clears the one the layer above wrote
        if (layout && floating(w, prev) && edge(layout) !== edge(prev))
          target.push(`inset-inline-${other(edge(layout))}:auto`)
        if (
          (p.kind === 'free' && !['image', 'video'].includes(w.kind)) ||
          w.kind === 'shape'
        ) {
          if (!size('width')) target.push('width:100%')
          if (!size('height')) target.push('height:100%')
        }
      } else if (mode === 'wrap-start' || mode === 'wrap-end') {
        target.push(
          `position:relative;float:${mode === 'wrap-start' ? 'inline-start' : 'inline-end'};max-width:100%`,
        )
        if (!size('width')) target.push('width:40%')
      }
      if (layout && mode !== effectivePlacement(w, prev).mode) {
        if (!floating(w, layout))
          target.push(
            `position:relative;inset-inline-start:auto;${floating(w, prev) && edge(prev) === 'end' ? 'inset-inline-end:auto;' : ''}top:auto;z-index:${p.kind === 'free' ? fin(geo.get(p.id)?.get(w.id)?.z) : 'auto'}`,
          )
        if (
          floating(w, prev) &&
          !floating(w, layout) &&
          ((p.kind === 'free' && !['image', 'video'].includes(w.kind)) ||
            w.kind === 'shape')
        )
          target.push(
            `width:${declCss({ width: size('width') ?? 'fill' }, declStyle).slice(6)};height:${declCss({ height: size('height') ?? 'fit' }, declStyle).slice(7)}`,
          )
        if (!wrapping(w, layout)) {
          target.push('float:none')
          if (wrapping(w, prev) && !size('width')) target.push('width:auto')
        }
      }
    }
    // A box orders its children by CSS only as a flex column: in a band where one of them has its own order, it is one.
    for (const v of ['md', 'sm'] as const)
      if (
        w.kind === 'box' &&
        w.children?.some(c => c.style?.[v]?.order !== undefined)
      )
        r[v].push('display:flex;flex-direction:column')
    // `z` adds to the z-index written above for Free slots and front/behind blocks; with none, it is the z-index and needs a position.
    if (
      VARIANTS.some(v => st[v]?.z !== undefined) ||
      whenParts.some(x => x.part !== 'decl' && x.d.z !== undefined)
    ) {
      const zOf = (l: LayoutFlag) =>
        l === true
          ? (st.phone?.z ?? st.tablet?.z ?? st.base?.z)
          : l === 'tablet'
            ? (st.tablet?.z ?? st.base?.z)
            : st.base?.z
      const zBase = (l: LayoutFlag) => {
        const mode = effectivePlacement(w, l).mode
        const slot =
          p?.kind === 'free'
            ? ((l === true
                ? boxes
                : l === 'tablet'
                  ? tabletBoxes
                  : desktopBoxes
              )
                .get(p.id)
                ?.get(w.id) ??
              (l === 'tablet' ? desktopBoxes.get(p.id)?.get(w.id) : undefined))
            : undefined
        return mode === 'front' || mode === 'behind'
          ? (mode === 'front' ? 20000 : -20000) + fin(slot?.z)
          : slot
            ? fin(slot.z)
            : undefined
      }
      if (
        zBase(false) === undefined &&
        !VARIANTS.some(v => st[v]?.position || st[v]?.sticky || st[v]?.pin)
      )
        r.base.push('position:relative')
      // A layout that has its own slot or placement rewrites z-index, so each of those gets the sum again.
      let prev: number | undefined
      for (const l of [false, 'tablet', true] as const) {
        if (![st.base, st.tablet, st.phone].some(x => x?.z !== undefined)) break
        const [b, zz] = [zBase(l), zOf(l)]
        const total = zz === undefined ? b : (b ?? 0) + zz
        if (total !== undefined && (b !== undefined || prev !== total))
          (l === true ? r.phone : l === 'tablet' ? r.tablet : r.base).push(
            `z-index:${total}`,
          )
        prev = total
      }
    }
    // Print shows or hides whatever another layer, a state or the kind says, so its display is `!important`.
    const printed = print?.block(w, st, keysOf, layerCss)
    if (printed) r.print.push(...printed.rules)
    if (st.print?.hidden ?? printed?.hidden)
      r.print.push('display:none!important')
    else if (
      printed?.panel ||
      (st.print?.hidden === false &&
        (w.hide || declsOf(st).some(d => d.hidden)))
    )
      r.print.push(
        `display:${
          r.base
            .findLast(x => x.startsWith('display:') && x !== 'display:none')
            ?.slice(8)
            .split(';')[0] ?? displayOf(spec, w)
        }!important`,
      )
    // Visibility wins over wrapping's display changes, including inherited phone visibility.
    if (st.base?.hidden) r.base.push('display:none')
    // Hidden in the base and shown in dark (the dark half of a light/dark pair): the dark layer restates the display.
    if (st.base?.hidden && st.dark?.hidden === false)
      r.dark.push(`display:${displayOf(spec, w)}`)
    // What hides the block at a width layer: the nearest layer at or above it that says (tablet, md, sm, phone: widest first).
    const hiddenAt = (v: (typeof WIDTH_LAYERS)[number]) =>
      WIDTH_LAYERS.slice(0, WIDTH_LAYERS.indexOf(v) + 1)
        .reverse()
        .map(l => st[l]?.hidden)
        .find(h => h !== undefined)
    // Hidden in the base and shown on tablet (or in md, or in sm, after a layer above that hides): the layer restates the display, and the layers inside its range inherit it.
    // It goes first, so the layout's own display (an ordered box, a wrapping child) wins; else it restates the base layout's display.
    for (const [v, above] of [
      ['tablet', undefined],
      ['md', 'tablet'],
      ['sm', 'md'],
    ] as const)
      if (
        st[v]?.hidden === false &&
        (above ? (hiddenAt(above) ?? st.base?.hidden) : st.base?.hidden)
      ) {
        const own = r.base.findLast(
          x => x.startsWith('display:') && x !== 'display:none',
        )
        r[v].unshift(
          w.children?.some(c => wrapping(c, 'tablet'))
            ? 'display:flow-root'
            : (own ?? `display:${displayOf(spec, w)}`),
        )
      }
    // A band's own display (an ordered box, an aligned list) would show a block that its layers hide: the hiding is written after it.
    for (const v of ['md', 'sm'] as const)
      if (
        (hiddenAt(v) ??
          (st.dark?.hidden === false ? undefined : st.base?.hidden)) &&
        r[v].some(x => /(^|;)display:(?!none)/.test(x))
      )
        r[v].push('display:none')
    // (the base rule already hides it at every width, so no phone copy that would beat the dark show rule)
    if (
      st.phone?.hidden ??
      (hiddenAt('sm') !== undefined
        ? hiddenAt('sm')
        : st.dark?.hidden === false
          ? undefined
          : st.base?.hidden)
    )
      r.phone.push('display:none')
    else if (st.phone?.hidden === false && (hiddenAt('sm') ?? st.base?.hidden))
      r.phone.push(
        `display:${w.children?.some(c => wrapping(c, true)) ? 'flow-root' : orderedBox(w, true) ? 'flex' : displayOf(spec, w)}`,
      )
    // The editor shows a layer in place, but a pinned one that a click opens (the phone menu's sheet, the full-screen menu) would sit open over the
    // canvas in every view; it stays out of the canvas until a visitor opens it. Its contents are still in the Layers tree.
    if (ctx.mode === 'edit' && props.layer === 'popover-auto' && st.base?.pin)
      r.base.push('display:none')
    if (w.hide?.desktop) r.base.push('display:none')
    if (w.hide?.tablet) r.tablet.push('display:none')
    if (w.hide?.phone) r.phone.push('display:none')
    // whether a state, dark or another entry places a button's label: the alignment an entry brings is then written before every layer (`aligned`), so the author's `justify` wins from each of them
    const placed =
      w.kind === 'button' &&
      (entries.some(d => d.justify !== undefined) ||
        VARIANTS.some(
          v =>
            v !== 'base' &&
            !(WIDTH_LAYERS as readonly string[]).includes(v) &&
            st[v]?.justify !== undefined,
        ))
    const withBeside = (css: string, d: Decl, under: Decl | undefined) =>
      [
        css,
        // the base's `justify` places the label, as a width layer's own would
        ...(placed
          ? []
          : beside({ ...d, justify: d.justify ?? under?.justify }, under)),
      ]
        .filter(Boolean)
        .join(';')
    const divided =
      props.divide === true &&
      ['row', 'column', 'grid', 'list'].includes(w.kind)
    // A direct container child whose explicit props.dir opposes this container's resolves border-inline-start on its outer edge; pin to the parent's start edge only when mixed.
    const divideSide: 'left' | 'right' | undefined =
      divided &&
      (w.children ?? []).some(c => {
        const cd = containerDir(c)
        return cd !== undefined && (cd === 'rtl') !== rtl
      })
        ? rtl
          ? 'right'
          : 'left'
        : undefined
    // the side a divided block's lines take where an entry turns it
    const turnOf = (d: Decl) =>
      props.divide === true && w.kind !== 'grid' && d.direction
        ? d.direction === 'row'
          ? ('x' as const)
          : ('y' as const)
        : undefined
    // Layers that react to a state.
    const whenRules = (
      keys: readonly (keyof Decl)[],
      shows: boolean,
      // what the keys are written on, for the selector of a disabled one
      k: CompileKind = 'field-control',
    ): {
      at: string
      css: string
      late?: true
      turn?: 'x' | 'y'
      site?: true
      on?: keyof typeof ON
      part?: WhenPart
      k?: CompileKind
    }[] =>
      whenParts.flatMap(x => {
        const { part, under } = x
        const at = shows ? x.at : partAt(x.at)
        const own = {
          ...(x.site && { site: true as const }),
          ...(part !== 'decl' && { part, k }),
        }
        const d = pick(x.d, keys)
        if (part === 'decl') delete d.z
        const vis = shows ? d.hidden : undefined
        delete d.hidden
        // Like a state layer, a layer that sets part of a transform restates the parts it inherits from base.
        if (TF.some(k => d[k] !== undefined))
          Object.assign(d, pick(under, TF), pick(x.d, TF))
        let css = overCss(d, under)
        if (ownList(d) && holds) css = holds(css)
        // a switch's thumb follows its track's height here too (see `--s-mh` in the control's rules)
        if (props.input === 'switch' && d.input?.height !== undefined)
          css += `${css ? ';' : ''}--s-mh:${d.input.height - 4}px`
        if (shows) css = withBeside(css, x.d, under)
        if (shows && print) css = print.mark(w.id, css, x.d)
        if (shows && layered && part === 'decl')
          css = [...letGo(x.d, st.base), css].filter(Boolean).join(';')
        const turn = shows && turnOf(x.d)
        // Showing and hiding go after the phone block, so a state hides or shows on every layout.
        const sum =
          w.kind === 'details'
            ? declCss(pick(x.d, ['summary']), declStyle, true)
            : ''
        return [
          ...(css ? [{ at, css, ...own, ...(turn && { turn }) }] : []),
          ...(sum ? [{ at, css: sum, on: 'summary' as const, ...own }] : []),
          ...(vis === undefined
            ? []
            : [
                {
                  at,
                  css: vis ? 'display:none' : `display:${displayOf(spec, w)}`,
                  late: true as const,
                  ...own,
                },
              ]),
        ]
      })
    const whens = whenRules(keysOf, true, isCode ? 'code' : w.kind)
    // a row that a state folds takes the basis from its blocks, as one a width folds does
    if (p && isRow(p) && (w.slot as FlowSlot).basis)
      for (const x of Array.isArray(p.style?.when) ? p.style.when : []) {
        const where = x?.decl?.direction === 'column' && whenAt(x)
        if (where)
          whens.push({
            at: where.at,
            css: 'flex-basis:auto',
            ...(where.site && { site: true }),
          })
      }
    // `atWidth`: one `@container` rule per entry, after every state layer (the `when` slot) and before the width layers of the viewport.
    const ats0 = Array.isArray(st.atWidth) ? st.atWidth : []
    // what an entry inherits: the base, and each earlier entry that holds wherever it does
    const underAt = (i: number): Decl =>
      Object.assign(
        {},
        st.base,
        ...ats0
          .slice(0, i)
          .filter(x => x.min <= ats0[i]!.min)
          .map(x => x.decl),
      )
    // whether an entry, or an earlier one that holds wherever it does, shows the block
    const shows = (i: number) =>
      ats0
        .slice(0, i + 1)
        .filter(x => x.min <= ats0[i]!.min && x.decl.hidden !== undefined)
        .at(-1)?.decl.hidden === false
    // the layout of a list at one width where an entry holds: what its values would come to on the base, with the width layers after them as they are
    const listAt = (i: number, v: 'base' | WidthLayer) => {
      const at = { ...st, base: { ...underAt(i), ...ats0[i]!.decl } }
      const down = ['base', ...WIDTH_LAYERS] as const
      const chain = down.slice(0, down.indexOf(v) + 1).reverse()
      const near = <T>(of: (l: (typeof down)[number]) => T | undefined) =>
        chain.map(of).find(x => x !== undefined)
      const grid = (l: (typeof down)[number]) => {
        const list = listDisplay(w, l, at)
        return list?.display === 'grid' ? list : undefined
      }
      const list = grid(v)
      const align = near(l => at[l]?.align) ?? 'stretch'
      // a list hidden there stays so: its rows are placed for whichever display shows it later, and no display is written
      const hidden =
        (!shows(i) && near(l => at[l]?.hidden)) ||
        (v === 'phone'
          ? w.hide?.phone
          : w.hide?.desktop || (v !== 'base' && w.hide?.tablet))
      const placed = list
        ? hidden
          ? `grid-template-columns:minmax(0,max-content);justify-content:${align};align-items:${align}`
          : listCss(list)
        : `${hidden ? '' : 'display:flex;'}align-items:${align};${
            // as on the base, a list that stops being a grid keeps the grid's side
            near(l =>
              grid(l)
                ? `justify-content:${grid(l)!.align}`
                : declCss(pick(at[l], ['justify']), declStyle) || undefined,
            ) ?? 'justify-content:normal'
          }`
      // nothing to write where no layer, nor an earlier entry, made the list a grid
      const turned =
        list ||
        listDisplay(w, v, at) ||
        [v, 'base' as const].some(
          l => listDisplay(w, l, st)?.display === 'grid',
        ) ||
        ats0.slice(0, i).some(x => aligns(x.decl))
      return { css: turned ? placed : '', display: list ? 'grid' : 'flex' }
    }
    const isList = w.kind === 'list' || (w.kind === 'column' && !!w.repeat)
    const atRules = (
      keys: readonly (keyof Decl)[],
      on?: Exclude<keyof typeof ON, 'summary'>,
      own = false,
    ): {
      min: number
      css: string
      on?: keyof typeof ON
      turn?: 'x' | 'y'
    }[] =>
      ats0.flatMap((x, i) => {
        const d = pick(x.decl, keys)
        delete d.hidden
        // an entry that sets part of a transform restates the parts it inherits
        if (TF.some(k => d[k] !== undefined))
          Object.assign(d, pick(underAt(i), TF), pick(x.decl, TF))
        let css = overCss(d, underAt(i))
        if (ownList(d) && holds) css = holds(css)
        // a switch's thumb follows its track's height here too (see `--s-mh` in the control's rules)
        if (props.input === 'switch' && d.input?.height !== undefined)
          css += `${css ? ';' : ''}--s-mh:${d.input.height - 4}px`
        if (own) css = withBeside(css, x.decl, underAt(i))
        if (own && layered)
          css = [...letGo(x.decl, underAt(i)), css].filter(Boolean).join(';')
        if (own && isList && (aligns(x.decl) || x.decl.justify !== undefined))
          css = [css, listAt(i, 'base').css].filter(Boolean).join(';')
        const turn = own && turnOf(x.decl)
        const sum =
          w.kind === 'details' && !on
            ? declCss(pick(x.decl, ['summary']), declStyle, true)
            : ''
        return [
          ...(css
            ? [{ min: x.min, css, ...(on && { on }), ...(turn && { turn }) }]
            : []),
          ...(sum ? [{ min: x.min, css: sum, on: 'summary' as const }] : []),
        ]
      })
    const atFn = (list: ReturnType<typeof atRules>) =>
      list.length
        ? (cls: string) =>
            list
              .map(
                x =>
                  `@container s-q (min-width:${x.min}px){.${cls}${x.on ? ON[x.on] : ''}{${x.css}}${x.turn ? turnedLines(`.${cls}`, x.turn, divideSide) : ''}}`,
              )
              .join('')
        : undefined
    const ats = atRules(keysOf, undefined, true)
    // the phone's own fold or wrap follows the entries, so an entry that names the key says it again after it
    const refold: NonNullable<Extra['refold']> =
      phoneKey && !ownPhone && st.phone?.[phoneKey] === undefined
        ? ats0.flatMap(x => {
            const css = declCss(pick(x.decl, [phoneKey]), declStyle, true)
            return css
              ? [{ v: 'phone', min: x.min, css, turn: turnOf(x.decl) }]
              : []
          })
        : []
    // a width layer lays a list out again after the entries, so each says there what its own values come to
    if (isList)
      for (const v of WIDTH_LAYERS)
        if (
          aligns(st[v]) ||
          st[v]?.hidden === false ||
          v === 'tablet' ||
          v === 'phone'
        )
          ats0.forEach((x, i) => {
            const css = aligns(x.decl) && listAt(i, v).css
            if (css) refold.push({ v, min: x.min, css })
          })
    const aligned = (cls: string) =>
      [
        ...whenParts.map(x => ({
          d: { ...x.d, justify: x.d.justify ?? x.under.justify },
          write: (css: string) =>
            partRule(
              x.part,
              'button',
              // a site value's selector weighs more than a layer's, so it gives its weight up here
              ctx.parts && x.site
                ? [`:where(${x.at}) .${cls}`]
                : whenSels(x.at, false, cls, x.part),
              '',
              sels => `${sels.join(',')}{${css}}`,
            ),
        })),
        ...ats0.map((x, i) => ({
          d: { ...underAt(i), ...x.decl, textAlign: x.decl.textAlign },
          write: (css: string) =>
            `@container s-q (min-width:${x.min}px){.${cls}{${css}}}`,
        })),
      ]
        .map(x => {
          const css = beside(x.d).join(';')
          return css && x.write(css)
        })
        .join('')
    // Like a `when` layer, an entry that shows or hides the block goes after the phone block, so it wins on every layout.
    const atVis: { min: number; css: string; max?: number }[] = ats0.flatMap(
      (x, i) => {
        const v = pick(x.decl, keysOf).hidden
        // a list that an earlier entry shows takes its layout from this one
        if (v === undefined && !(isList && aligns(x.decl) && shows(i)))
          return []
        const { min } = x
        if (v) return [{ min, css: 'display:none' }]
        if (!isList) return [{ min, css: `display:${displayOf(spec, w)}` }]
        // a list is shown in the layout it has at each width
        const shown = (['base', ...WIDTH_LAYERS] as const).map(
          v => [v, listAt(i, v).display] as const,
        )
        return shown.flatMap(([v, display], k) =>
          k && display === shown[k - 1]![1]
            ? []
            : [
                {
                  min,
                  css: `display:${display}`,
                  ...(v !== 'base' && { max: ENDS[v] }),
                },
              ],
        )
      },
    )
    const whenFn = (list: typeof whens, late: boolean) => {
      const own = list.filter(x => !!x.late === late)
      return own.length
        ? (cls: string, motionInline = false) =>
            own
              .map(x => {
                const css =
                  motionInline && x.css === 'display:inline'
                    ? INLINE_DISPLAY
                    : x.css
                return partRule(
                  x.part ?? 'decl',
                  x.k ?? w.kind,
                  whenSels(x.at, !!x.site, cls, x.part),
                  x.on ? ON[x.on] : '',
                  at =>
                    `${at.join(',')}{${css}}${x.turn ? at.map(a => turnedLines(a, x.turn!, divideSide)).join('') : ''}`,
                )
              })
              .join('')
        : undefined
    }
    // a breadcrumb draws its "/" between items, so a screen reader does not say "slash"; hidden items are not in the page, so no stray slash
    const slashes = w.kind === 'row' && props.as === 'breadcrumb'
    const currentMark =
      w.kind === 'menu' &&
      (props.currentMark === 'arrow' ||
        props.currentMark === 'brackets' ||
        props.currentMark === 'dot')
        ? props.currentMark
        : undefined
    const rows = w.kind === 'menu' && props.rows === 'lines'
    const own0 = MARKERS.has(marker)
      ? {
          key: `${marker}|${start}|${reversed}|${count}${rtl ? '|rtl' : ''}`,
          rules: markerRules(
            marker as string,
            start,
            reversed,
            count,
            prefix,
            rtl,
          ),
        }
      : currentMark
        ? {
            key: `mark|${currentMark}|${rtl}`,
            rules: currentMarkRules(currentMark, rtl),
          }
        : slashes
          ? {
              key: 'slashes',
              rules: (cls: string) =>
                `.${cls}>:not([data-cm-m])+:not([data-cm-m])::before{content:"/";content:"/" / "";display:inline-block;margin-inline-end:8px;color:var(--s-muted)}`,
            }
          : undefined
    const own1 = rows
      ? {
          key: `${own0?.key ?? ''}|rows`,
          rules: (cls: string) => (own0?.rules(cls) ?? '') + rowRules(cls),
        }
      : own0
    // `numbers: on` counts the entries 01, 02 ... before each link; the number has no spoken alternative, so a screen reader hears the page names only.
    const own2 =
      w.kind === 'menu' && props.numbers === 'on'
        ? {
            key: `${own1?.key ?? ''}|numbers`,
            rules: (cls: string) =>
              (own1?.rules(cls) ?? '') +
              `.${cls}{counter-reset:n}.${cls} a{counter-increment:n}.${cls} a::before{content:counter(n,decimal-leading-zero);content:counter(n,decimal-leading-zero) / "";margin-inline-end:.6em;font-size:.7em;vertical-align:.3em;opacity:.8}`,
          }
        : own1
    // `links: inherit`, or a colour of the menu's own, makes the entries wear the menu's text colour, so a menu on a dark bar reads (the links are the brand colour otherwise).
    const own3 =
      w.kind === 'menu' &&
      (props.links === 'inherit' || ctx.centre || st.base?.color !== undefined)
        ? {
            key: `${own2?.key ?? ''}|inherit|${ctx.centre && !st.base?.underline}`,
            rules: (cls: string) =>
              (own2?.rules(cls) ?? '') +
              `.${cls} a{color:inherit}` +
              // CSS gives the open page's link no underline; one is written only when the menu asks (`underline`)
              (ctx.centre && !st.base?.underline
                ? `.${cls} a[aria-current=page]{text-decoration:none}`
                : ''),
          }
        : own2
    const own4 =
      w.kind === 'menu' && props.icons === 'on'
        ? {
            key: `${own3?.key ?? ''}|icons`,
            rules: (cls: string) =>
              (own3?.rules(cls) ?? '') +
              `.${cls} a{display:inline-flex;flex-direction:column;align-items:center;gap:3px}.${cls} a svg{width:1.5em;height:1.5em}`,
          }
        : own3
    const own = own4
    const which = w.kind === 'menu' ? String(props.which) : ''
    const listed =
      ctx.parts && Object.hasOwn(ctx.parts.PAGE_MENU_BASE, which)
        ? ctx.parts
        : undefined
    if (ctx.parts && listed) r.base.unshift(listed.PAGE_MENU_BASE[which])
    // More rules written for the class: a details marker or fold, a menu's dropdown and its links' hover, each keyed by what it depends on.
    const more: { key: string; rules: (cls: string) => string }[] = []
    let relined: ((cls: string) => string) | undefined
    let late: Late | undefined
    if (ctx.parts && listed)
      more.push({
        key: `menu|${which}|${rtl}`,
        rules: listed.pageMenuRules(which, rtl),
      })
    if (placed && aligned(''))
      more.push({ key: `aligned|${aligned('')}`, rules: aligned })
    // the words of a `when` entry in place of the block's own, each wording in a span: a later entry wins
    const worded = wordings(w).flatMap(({ i }, k) => {
      const where = whenAt(st.when![i]!)
      return where ? [{ ...where, k: k + 1 }] : []
    })
    if (worded.length)
      more.push({
        key: `words|${JSON.stringify(worded)}`,
        rules: cls =>
          `.${cls} .s-w:not(.s-w0){display:none}` +
          worded
            .map(({ at, site, k }) => {
              const to = (tail: string) =>
                whenSels(at, site, cls)
                  .map(s => `${s} .s-w${tail}`)
                  .join(',')
              return `${to(`:not(.s-w${k})`)}{display:none}${to(`.s-w${k}`)}{display:inline}`
            })
            .join(''),
      })
    // the browser gives `code` a font of its own, so the block's would not reach the words
    if (isCode)
      more.push({
        key: 'code|font',
        rules: cls => `.${cls}>code{font-family:inherit}`,
      })
    // a framed radio group's legend sits in its top border: a little room each side keeps the line off its words. With no frame it starts where any label does.
    // A legend is no item of the group's flex, so the group's gap does not follow it: it takes the same gap before an empty item of its own.
    if (w.kind === 'field' && props.input === 'radio' && !!props.label) {
      const framed =
        !drawn &&
        declsOf(st).some(
          d =>
            d.surface ||
            d.border ||
            d.borderTop ||
            d.borderRight ||
            d.borderBottom ||
            d.borderLeft,
        )
      more.push({
        key: `legend|${framed}`,
        rules: cls =>
          `.${cls}>legend{padding:0${framed ? ' .25em' : ''};display:grid;gap:inherit}.${cls}>legend::after{content:""}`,
      })
    }
    // the icon of a button reads `--s-bi` where any layer sets `iconSize`, and is 1em where none has
    if (w.kind === 'button' && declsOf(st).some(d => d.iconSize !== undefined))
      iconSized.push(w.id)
    if (w.kind === 'details') {
      const mk =
        props.marker === 'plus' || props.marker === 'chevron'
          ? props.marker
          : undefined
      const ms =
        typeof props.markerMs === 'number' &&
        Number.isInteger(props.markerMs) &&
        props.markerMs >= 0 &&
        props.markerMs <= 1000
          ? props.markerMs
          : 0
      const fold =
        foldsOn(props.foldOn) || props.foldOn === 'never'
          ? props.foldOn
          : undefined
      const slide = opening
      // a fold is written after the slide and wins over it, so a details with one keeps its slide beside it
      if (slide && !fold)
        late = classes => slideRules(classes, slide, undefined, plays)
      // a `markerColor` in any layer, and an icon after the summary's words
      const mc = declsOf(st).some(d => d.markerColor !== undefined)
      const si = props.summaryIcon
      const icon =
        si && typeof si === 'object'
          ? {
              turn: (si as { turn?: unknown }).turn === true,
              color: checkColor((si as { color?: unknown }).color),
              size: checkIconSize((si as { size?: unknown }).size),
            }
          : undefined
      const sg = declsOf(st).some(d => d.summary?.gap !== undefined)
      if (mk || fold || slide || mc || icon)
        more.push({
          key: `details|${mk}|${ms}|${fold}${slide ? `|${JSON.stringify(slide)}` : ''}${mc ? `|mc|${props.marker}` : ''}${icon ? `|icon|${JSON.stringify(icon)}|${props.marker}` : ''}${sg ? '|sg' : ''}`,
          rules: detailsRules(mk, ms, fold, fold && slide, {
            markerColor: mc,
            marker: props.marker,
            icon,
            gap: sg,
          }),
        })
    }
    if (
      w.kind === 'menu' &&
      (props.as === 'dropdown' || foldsOn(props.foldOn))
    ) {
      const fold = foldsOn(props.foldOn) ? props.foldOn : undefined
      const toggle =
        fold && ['icon', 'box', 'outline'].includes(props.toggle as string)
          ? (props.toggle as string)
          : undefined
      const turned = !!fold && (!!listed || declsOf(st).some(d => d.direction))
      more.push({
        key: `${fold ? `dropdown|${fold}` : 'dropdown'}${toggle ? `|${toggle}` : ''}${turned ? '|turned' : ''}`,
        rules: dropdownRules(fold, toggle, turned),
      })
    }
    // `divide`: a line where the items touch, laid out as each layer lays the container out
    if (divided) {
      type Down = 'base' | (typeof WIDTH_LAYERS)[number]
      const dir = (v: Down) =>
        (v === 'base'
          ? undefined
          : WIDTH_LAYERS.slice(0, WIDTH_LAYERS.indexOf(v) + 1)
              .reverse()
              .map(l => st[l]?.direction)
              .find(x => x !== undefined)) ??
        st.base?.direction ??
        (w.kind === 'row' ? 'row' : 'column')
      // the column counts are those of the layouts (`tabletCols`, `phoneCols`): md and sm keep the tablet's until the phone's
      const colsAt = (v: Down) =>
        (v === 'phone'
          ? (posInt(props.phoneCols) ?? posInt(props.tabletCols))
          : v === 'base'
            ? undefined
            : posInt(props.tabletCols)) ?? n(props.cols, 1)
      const sig = (v: Down) =>
        w.kind === 'grid'
          ? `g${colsAt(v)}`
          : // a Row folds on a phone unless the site keeps CSS semantics
            v === 'phone' && folds
            ? 'y'
            : dir(v) === 'row'
              ? 'x'
              : 'y'
      const sigs: [string, string, string, string, string] = [
        sig('base'),
        sig('tablet'),
        sig('md'),
        sig('sm'),
        sig('phone'),
      ]
      more.push({
        key: `divide|${sigs.join(',')}${divideSide ? `|${divideSide}` : ''}`,
        rules: divideRules(sigs, divideSide),
      })
      // the lines of an entry that turns the block come later, so a width layer that lays it out writes its own again after them
      if (entries.some(turnOf))
        relined = cls =>
          WIDTH_LAYERS.map((v, i) =>
            st[v]?.direction ||
            (v === 'phone' && (folds || sigs[i + 1] !== sigs[i]))
              ? turnedAt(v, `.${cls}`, sigs[i + 1]!, divideSide)
              : '',
          ).join('') +
          refold
            .map(x =>
              x.turn
                ? `@media (max-width:600px){@container s-q (min-width:${x.min}px){${turnedLines(`.${cls}`, x.turn, divideSide)}}}`
                : '',
            )
            .join('')
    }
    // an icon's width and height size the glyph, not just the box round it
    if (
      ctx.centre &&
      w.kind === 'icon' &&
      (st.base?.width !== undefined || st.base?.height !== undefined)
    )
      more.push({
        key: 'icon-fill',
        rules: cls => `.${cls}>svg{width:100%;height:100%}`,
      })
    if (ctx.parts && embed?.form && embed.h)
      more.push({
        key: `embed-form|${embed.h}`,
        // zero specificity, so a height the author set on the embed still wins
        rules: cls => `:where(.${cls}:has(iframe)){height:${embed.h}px}`,
      })
    const lh =
      w.kind === 'menu' ? declsOf(st).flatMap(d => d.linkHover ?? []) : []
    if (lh.length)
      more.push({
        key: `linkhover|${lh.some(x => x.radius !== undefined || x.pill)}|${lh.some(x => x.pill)}|${lh.some(x => x.lift !== undefined)}|${lh.some(x => x.ms !== undefined)}|${lh.some(x => x.bg)}|${lh.some(x => x.color)}|${lh.some(x => x.underline !== undefined)}`,
        rules: linkHoverRules(lh),
      })
    const uh = w.kind === 'text' ? st.base?.unitHover : undefined
    if (uh)
      more.push({
        key: `unithover|${!!uh.color}`,
        rules: unitHoverRules(!!uh.color),
      })
    for (const x of [print?.ink(w.id), printed?.more]) if (x) more.push(x)
    const ownAll = more.reduce<typeof own>(
      (acc, x) => ({
        key: `${acc?.key ?? ''}|${x.key}`,
        rules: (cls: string) => (acc?.rules(cls) ?? '') + x.rules(cls),
      }),
      own,
    )
    // the transition's hold goes right after the base rule, so a layer that sets its own `transition` wins over it; the starting rules go with the `when` layers
    const hold =
      plays && opening
        ? (cls: string) =>
            ctx.parts && isLayer
              ? ctx.parts.holdLayer(cls, opening, ownTransition)
              : holdRules(cls, opening)
        : undefined
    // a dialog's `::backdrop`: its `backdrop` fill, and a fade that follows the plan above (the one judge of whether `opening` plays); the editor draws a layer in place, which has none
    const dialog = ctx.parts && ctx.mode === 'live' && props.layer === 'dialog'
    const dim = dialog ? st.base?.backdrop : undefined
    const fade = dialog && plays
    const light = (id: string) => {
      const v = siteStyles.colors.find(c => c.id === id)?.value
      return v && SITE_HEX.test(v) ? v : undefined
    }
    const backdrop =
      ctx.parts && dim !== undefined
        ? (cls: string) => ctx.parts!.backdropFill(cls, dim, light)
        : undefined
    if (ctx.parts && fade) late = ctx.parts.backdropFade
    // the editor draws a layer in place, so it writes no anchor
    const anchored =
      ctx.mode === 'live'
        ? ctx.parts?.anchored(
            w,
            st,
            !!ratio || !!st.base?.queryWidth,
            declStyle,
          )
        : undefined
    if (anchored) anchors.set(domId(w.id), w.id)
    const arrow =
      ctx.mode === 'live' && st.base?.arrow ? ctx.parts?.arrowRule : undefined
    // the starting rules of the looks, for the keys a block restates, written for the selectors `at` gives each look
    const startRules =
      (
        keys: readonly (keyof Decl)[],
        at: (l: (typeof looks)[number], cls: string) => string[],
      ) =>
      (cls: string) =>
        looks
          .map(l => {
            const sels = at(l, cls)
            const light = starting(st.base, l.decl, keys, declStyle)
            // in the dark scheme the block starts from the dark layer's value where it sets one
            const dark = starting(st.base, l.decl, keys, declStyle, st.dark)
            // the scheme is tested on the block's own compound, so a holder that is the page root or the `.s-site` wrapper itself still matches
            const scheme = (name: string) =>
              `@starting-style{${sels.map(x => `${x}:where(.s-site.s-scheme-${name} *)`).join(',')}{${dark}}}`
            return (
              (light && sels.length
                ? `@starting-style{${sels.join(',')}{${light}}}`
                : '') +
              (dark && dark !== light && sels.length
                ? `${scheme('dark')}@media (prefers-color-scheme: dark){${scheme('auto')}}`
                : '')
            )
          })
          .join('')
    const openCss = plays
      ? startRules(keysOf, (l, cls) =>
          l.sel ? whenSels(l.sel.at, l.sel.site, cls) : [`.${cls}${OPEN}`],
        )
      : undefined
    // a field's control starts from its size keys where a state shows the field (a field is no layer); the holder is the field or one above it, so the control is its descendant
    const ctlOpenCss =
      plays && w.kind === 'field' && !ticked
        ? startRules(FIELD_INPUT, (l, cls) =>
            l.sel
              ? whenSels(partAt(l.sel.at), l.sel.site, cls).slice(0, 1)
              : [],
          )
        : undefined
    // a transform is one declaration, so a width layer that sets part of one would take the `open` layer's part too: the open look is written again in that layer's block, the parts the layer sets last, as the write order has it
    const openAt: NonNullable<Extra['openAt']> = {}
    const turns = (d: Decl | undefined) => TF.some(k => d?.[k] !== undefined)
    if (turns(st.open))
      for (const [i, v] of WIDTH_LAYERS.entries()) {
        if (!turns(st[v])) continue
        const wide = WIDTH_LAYERS.slice(0, i + 1).map(l => pick(st[l], TF))
        const from = declCss(
          Object.assign(pick(st.base, TF), ...wide),
          declStyle,
          true,
        )
        const css = declCss(
          Object.assign(pick(st.base, TF), pick(st.open, TF), ...wide),
          declStyle,
          true,
        )
        // only where the layer's own rule replaces a part of the open look: one that writes no part `open` has (an `origin` alone) leaves it
        const own = new Map(from.split(';').map(x => [x.split(':')[0], x]))
        const lost = css.split(';').some(x => {
          const was = own.get(x.split(':')[0])
          return was !== undefined && was !== x
        })
        if (lost) openAt[v] = { css, from: isLayer ? from : '' }
      }
    const reopened = Object.keys(openAt).length > 0
    const extra: Extra | undefined =
      reopened ||
      ownAll ||
      whens.length ||
      ats.length ||
      atVis.length ||
      st.dark?.hidden ||
      hold ||
      backdrop ||
      late ||
      anchored ||
      arrow
        ? {
            key: `${ownAll?.key ?? ''}|${JSON.stringify(whens)}|${!!st.dark?.hidden}${hold ? `|${hold('')}${openCss?.('')}` : ''}${backdrop ? `|${backdrop('')}` : ''}${late ? `|${late([''])}` : ''}${anchored ? `|${anchored.key}` : ''}${arrow ? '|arrow' : ''}${ats.length ? `|${JSON.stringify(ats)}` : ''}${atVis.length ? `|${JSON.stringify(atVis)}` : ''}${reopened ? `|${JSON.stringify(openAt)}` : ''}${refold.length ? `|${JSON.stringify(refold)}` : ''}`,
            ...(reopened && { openAt }),
            ...(refold.length && { refold }),
            ...(late && { late }),
            dark: !!st.dark?.hidden,
            restoresInline:
              whens.some(x => x.late && x.css === 'display:inline') ||
              atVis.some(x => x.css === 'display:inline'),
            base:
              ownAll || hold || backdrop || anchored || arrow
                ? (cls: string) =>
                    (ownAll?.rules(cls) ?? '') +
                    (hold?.(cls) ?? '') +
                    (backdrop?.(cls) ?? '') +
                    (anchored?.base(cls) ?? '') +
                    (arrow?.(cls) ?? '')
                : undefined,
            when:
              openCss || whenFn(whens, false) || ats.length
                ? (cls: string) =>
                    (whenFn(whens, false)?.(cls) ?? '') +
                    (openCss?.(cls) ?? '') +
                    (atFn(ats)?.(cls) ?? '') +
                    (relined?.(cls) ?? '')
                : undefined,
            tablet: anchored?.tablet,
            md: anchored?.md,
            sm: anchored?.sm,
            phone: anchored?.phone,
            show:
              whenFn(whens, true) || atVis.length
                ? (cls: string, motionInline = false) =>
                    (whenFn(whens, true)?.(cls, motionInline) ?? '') +
                    atVis
                      .map(
                        x =>
                          `${x.max ? `@media (max-width:${x.max}px){` : ''}@container s-q (min-width:${x.min}px){.${cls}{${motionInline && x.css === 'display:inline' ? INLINE_DISPLAY : x.css}}}${x.max ? '}' : ''}`,
                      )
                      .join('')
                : undefined,
          }
        : undefined
    if (isCode)
      for (const run of (Array.isArray(props.runs)
        ? props.runs
        : []) as Run[]) {
        const light = run?.style
            ? declCss(checkedDecl(run.style), declStyle)
            : undefined,
          dark =
            typeof run?.dark === 'string' && CODE_HEX.test(run.dark)
              ? run.dark
              : undefined
        const key = codeRunKey(run)
        if ((light || dark) && !codeColors.has(key)) {
          const cls =
            ctx.named?.('k', key) ?? `${prefix}k${codeColors.size.toString(36)}`
          codeColors.set(key, { cls, light, dark })
          classOf.set(key, cls)
        }
      }
    // A picture with both sizes keeps their ratio when its column is narrower than its `width`: without this the `height` attribute holds while max-width clamps the width. Written first, so a height or aspect style on the node wins; a `height` alone is left to the attribute.
    const [pw, ph] = [props.width, props.height].map(v =>
      typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0,
    )
    if (w.kind === 'image' && pw > 0 && ph > 0)
      r.base.unshift(`height:auto;aspect-ratio:${pw}/${ph}`)
    const schemes = !!w.on?.some(t => 'scheme' in t.do)
    if (schemes) schemed = true
    add(
      w.id,
      isCode
        ? 'code'
        : w.kind === 'field' &&
            (props.input === 'checkbox' || props.input === 'switch')
          ? 'field-row'
          : w.kind === 'field' && props.input === 'radio'
            ? 'field-group'
            : w.kind,
      r,
      extra,
      // a filter or scheme button the tools script marks aria-pressed, a button with `pressed`, a tab the states script marks aria-selected
      w.kind !== 'button'
        ? marksLinks && w.kind === 'text'
          ? MARKED_SEL
          : undefined
        : schemes ||
            props.pressed !== undefined ||
            w.action?.moves ||
            w.on?.some(t => 'filter' in t.do || 'dir' in t.do) ||
            (st.current && ctx.chosen?.().has(w.id))
          ? PRESSED_SEL
          : tabsOf(w) === 'tab'
            ? SELECTED_SEL
            : marksLinks
              ? MARKED_SEL
              : undefined,
      VARIANTS.some(v => sumCss[v]) ? sumCss : undefined,
      opens,
    )
    if ([st.focus, st.darkFocus].some(d => d?.outline === 'none'))
      unringed.push({
        id: w.kind === 'field' ? `${w.id}:control` : w.id,
        tail: w.kind === 'details' ? '>summary' : '',
      })
    const decls = declsOf(st)
    if (decls.some(d => d.grain !== undefined)) grainy.push(w.id)
    if (decls.some(d => d.edgeFade)) edgeFaded = true
    if (decls.some(d => d.hyphens)) hyphenated = true
    if (decls.some(d => d.dropCap)) capped.push(w.id)
    if (decls.some(d => d.overflowWrap !== undefined)) wrapped.push(w.id)
    hung ||= decls.some(d => d.hangQuotes !== undefined)
    if (st.base?.textFill) (hasBox ? boxed : filled).push(w.id)
    if (ctx.parts && ctx.mode === 'live') {
      if (st.base?.appearAfter !== undefined)
        appearing.set(st.base.appearAfter, [
          ...(appearing.get(st.base.appearAfter) ?? []),
          w.id,
        ])
      if (st.base?.reveal) revealed.push(w.id)
      const side = st.base?.side
      if (side !== undefined)
        sided.push(
          typeof side === 'number'
            ? { id: w.id, w: side, min: 901 }
            : { id: w.id, w: side.width, min: ENDS[side.foldOn] + 1 },
        )
    }
    if (
      ((typeof props.tip === 'string' && props.tip) || w.bind?.tip) &&
      Object.hasOwn(spec.props, 'tip')
    )
      tips = true
    if (decls.some(d => d.spotlight)) spotty.push(w.id)
    if (decls.some(d => d.pin || d.position === 'fixed')) fixtures.push(w.id)
    const pulses = decls.flatMap(d => d.pulse ?? [])
    if (pulses.length && moves) {
      pulsing.push(w.id)
      for (const x of pulses) pulseKinds.add(x.kind)
    }
    const loop = st.base?.animate
    if (loop && moves && Object.hasOwn(LOOPS, loop))
      looping.set(loop, [...(looping.get(loop) ?? []), w.id])
    const goesTop = (l: unknown) =>
      !!l && typeof l === 'object' && (l as { url?: unknown }).url === '#top'
    if (
      goesTop(props.link) ||
      goesTop(props.viewAll) ||
      (Array.isArray(props.runs) &&
        (props.runs as Run[]).some(r => goesTop(r?.link)))
    )
      toTop = true

    if (w.kind === 'field') {
      const control = noRules()
      if (props.input === 'radio') {
        // a radio's own gap, between its dot and its words, follows the field's `gap` on base and the width layers
        const opt = noRules()
        for (const v of ['base', ...WIDTH_LAYERS] as const) {
          const s = declCss(pick(st[v], ['gap']), declStyle, v !== 'base')
          if (s) opt[v].push(s)
        }
        // the words of the choices beside a bolder question
        for (const v of VARIANTS) {
          const weight = st[v]?.input?.weight
          if (weight) opt[v].push(`font-weight:${weight}`)
        }
        add(`${w.id}:opt`, 'field-opt', opt)
      }
      // A transition is written on the label and on the control: each has its own properties that change (the label's box, the control's paint). A loop is the label's only: the control sits inside it, and a pulse on both would multiply.
      const motion = STYLE_GROUPS.MOTION.filter(k => k !== 'animate')
      const ctlKeys = (
        drawn
          ? [
              ...STYLE_GROUPS.PAINT,
              'input',
              'outline',
              'colorScheme',
              ...motion,
            ]
          : ticked
            ? ['input', 'outline', 'colorScheme', ...motion]
            : [
                ...STYLE_GROUPS.PAINT,
                'nowrap',
                ...FIELD_INPUT,
                'input',
                'outline',
                'colorScheme',
                'fieldSizing',
                'resize',
                ...motion,
                // a select drops the browser's arrow with it, a range its native track
                ...(props.input === 'select' || range || props.input === 'file'
                  ? ['appearance']
                  : []),
              ]
      ) as (keyof Decl)[]
      const icon = fieldIcon(props)
      const isSwitch = props.input === 'switch'
      // in a row the control takes the width the words leave (its own `width:100%` would shorten them); back to a column it is the size it was. A select's icon holder is the label's item, not the select.
      // a row whose control has its own `input.width` (a range) keeps it: `flex:1 1 0%` would override it. The width and the direction cascade base, tablet, md, sm, phone, so each layer takes only what reaches it; a state layer's width never does.
      const flexAt: Partial<Record<Variant, string>> = {}
      let dir: string | undefined
      let own = false
      for (const v of ['base', ...WIDTH_LAYERS] as const) {
        const d = st[v]?.direction
        const sets = st[v]?.input?.width !== undefined
        const was = own
        own = own || sets
        flexAt[v] =
          d === 'row'
            ? own
              ? 'flex:0 0 auto'
              : 'flex:1 1 0%'
            : d === 'column'
              ? 'flex:0 1 auto'
              : dir === 'row' && sets && !was
                ? 'flex:0 0 auto'
                : ''
        dir = d ?? dir
      }
      const flexOf = (v: Variant) => flexAt[v] ?? ''
      // the handles of one range lie in a holder, and that is the label's item
      const many = range && Array.isArray(props.value)
      if (many) {
        const holder = noRules()
        for (const v of VARIANTS)
          if (OWN(spec, v) && flexOf(v)) holder[v].push(flexOf(v))
        add(`${w.id}:many`, 'field-many', holder)
      }
      for (const v of VARIANTS) {
        if (!OWN(spec, v)) continue
        if (!icon && !many && !ticked && flexOf(v)) control[v].push(flexOf(v))
        // a drawn radio is a circle until the author's own corners say otherwise
        if (drawn && v === 'base' && props.input === 'radio')
          control.base.push('border-radius:50%')
        // an author's background and no line of its own: no border, as in a reset stylesheet
        if (
          !ticked &&
          !range &&
          ctx.centre &&
          v === 'base' &&
          st.base?.bg !== undefined &&
          st.base?.input?.border === undefined &&
          !STYLE_GROUPS.PAINT.some(
            k => k.startsWith('border') && st.base?.[k] !== undefined,
          )
        )
          control[v].push('border:0')
        if (
          !ticked &&
          !range &&
          v === 'base' &&
          st.base?.height !== undefined &&
          dropsFloor(st, v)
        )
          control[v].push('min-height:0')
        if (
          !ticked &&
          !range &&
          st[v]?.input?.height !== undefined &&
          dropsFloor(st, v)
        )
          control[v].push('min-height:0')
        // small caps are the label's: what a person types is drawn as it is
        if (!ticked && !range && st[v]?.smallCaps)
          control[v].push('font-variant-caps:normal')
        const d = pick(st[v], ctlKeys)
        const s = declCss(d, declStyle, v !== 'base')
        // room for the icon at the end of the text, ahead of the author's own padding
        if (icon && v === 'base' && props.input !== 'file')
          control.base.push(
            'padding-inline-end:calc(.8em + 14px + var(--s-mk,16px))',
          )
        if (s) control[v].push(s)
        // the thumb is the track's height less its edge and padding unless `mark.size` says (`--s-mh`, read by the thumb's rule)
        if (isSwitch && d.input?.height !== undefined)
          control[v].push(`--s-mh:${d.input.height - 4}px`)
      }
      // a control size is a variable each layer sets (`input.size`), so the control's font-size reads whichever layer applies; the phone keeps the floor of 16px whatever a layer says, and what no layer sets is the control as it was
      if (
        !ticked &&
        !range &&
        declsOf(st).some(d => d.input?.size !== undefined)
      ) {
        control.base.push('font-size:var(--s-fs,max(16px,1em))')
        control.phone.push('font-size:max(16px,var(--s-fs,1em))')
      }
      const arrowed =
        w.props?.input === 'select' &&
        !declsOf(st).some(d => d.appearance !== undefined)
      if (arrowed) {
        for (const v of VARIANTS)
          control[v] = control[v].map(x => underArrow(x, rtl))
        control.base.unshift(selectBox(rtl))
      }
      // a range that stands up: the field's `height` is its length, 10em without one; its own track is as thick as a flat one
      if (range && props.orientation === 'vertical') {
        control.base.unshift(
          `writing-mode:vertical-lr;direction:rtl;width:${rdrawn ? '.375em' : 'fit-content'};height:10em`,
        )
      }
      // A field's paint reacts to states on its control.
      const cw = whenRules(ctlKeys, false)
      const ca = atRules(ctlKeys)
      const cs = ctlOpenCss?.('')
      add(
        `${w.id}:control`,
        drawn
          ? isSwitch
            ? 'field-switch'
            : 'field-tick'
          : ticked
            ? 'field-check'
            : range
              ? rdrawn
                ? 'field-slider'
                : 'field-range'
              : 'field-control',
        control,
        cw.length || ca.length || cs
          ? {
              key: JSON.stringify([
                cw,
                ca,
                cs ?? '',
                arrowed,
                ...(arrowed && rtl !== pageRtl ? [rtl] : []),
              ]),
              when: (cls: string) => {
                const css =
                  (whenFn(cw, false)?.(cls) ?? '') +
                  (atFn(ca)?.(cls) ?? '') +
                  (ctlOpenCss?.(cls) ?? '')
                return arrowed ? underArrow(css, rtl) : css
              },
            }
          : undefined,
      )
      // the placeholder is the control's `::placeholder`, a class of its own so each layer, state and `when` is written by the one machinery
      // the question of a radio group is written the same way, from the group's own class
      const legend =
        props.input === 'radio' && declsOf(st).some(d => d.legend !== undefined)
      if (
        legend ||
        (!ticked &&
          !range &&
          props.input !== 'select' &&
          (!!props.placeholder ||
            declsOf(st).some(d => d.placeholder !== undefined)))
      ) {
        const on: 'legend' | 'ph' = legend ? 'legend' : 'ph'
        const kind = `field-${on}` as const
        const keys = [legend ? 'legend' : 'placeholder'] as const
        const ph = noRules()
        for (const v of VARIANTS) {
          if (!OWN(spec, v)) continue
          const s = declCss(pick(st[v], keys), declStyle, v !== 'base')
          if (s) ph[v].push(s)
        }
        const pw = whenRules(keys, false, kind).map(x => ({ ...x, on }))
        const pa = atRules(keys, on)
        add(
          `${w.id}:${on}`,
          kind,
          ph,
          pw.length || pa.length
            ? {
                key: pa.length ? JSON.stringify([pw, pa]) : JSON.stringify(pw),
                when: (cls: string) =>
                  (whenFn(pw, false)?.(cls) ?? '') + (atFn(pa)?.(cls) ?? ''),
              }
            : undefined,
        )
      }
      if (icon) {
        // the icon is an svg beside the select (a select has no `::before`), in a holder of its own: the `mark` colour is the holder's text colour, which the icon draws in, and its size is `--s-mk`
        const holder = noRules()
        const asColour = (css: string) =>
          css.replace('background-color:', 'color:')
        for (const v of VARIANTS) {
          if (!OWN(spec, v)) continue
          const s = asColour(
            declCss(pick(st[v], ['mark']), declStyle, v !== 'base'),
          )
          if (s) holder[v].push(s)
          if (flexOf(v)) holder[v].push(flexOf(v))
          // the icon stands in the middle of the button, so the holder is as wide as it
          if (props.input === 'file' && st[v]?.input?.width !== undefined)
            holder[v].push('width:fit-content')
        }
        const fits = <T extends { css: string }>(rules: T[]) =>
          rules.flatMap(x =>
            /(^|;)width:/.test(x.css) ? { ...x, css: 'width:fit-content' } : [],
          )
        const sized: 'input'[] = props.input === 'file' ? ['input'] : []
        const hw = [
          ...whenRules(['mark'], false, 'field-pick').map(x => ({
            ...x,
            css: asColour(x.css),
          })),
          ...fits(whenRules(sized, false, 'field-pick')),
        ]
        const ha = [
          ...atRules(['mark']).map(x => ({ ...x, css: asColour(x.css) })),
          ...fits(atRules(sized)),
        ]
        add(
          `${w.id}:icon`,
          'field-pick',
          holder,
          hw.length || ha.length
            ? {
                key: ha.length ? JSON.stringify([hw, ha]) : JSON.stringify(hw),
                when: (cls: string) =>
                  (whenFn(hw, false)?.(cls) ?? '') + (atFn(ha)?.(cls) ?? ''),
              }
            : undefined,
        )
      }
      if (drawn) {
        // the check, dot or thumb is the control's `::before`, with a class of its own so each layer of `mark` is written by the one machinery
        const mark = noRules()
        const own = props.input === 'radio' ? 'brand' : 'bg'
        const seen = markColours(st, own, ctx.look, siteStyles.colors)
        // written before every layer of the author's, so a `mark.color` in any of them wins; a fill of the base goes with its mark, one of `checked` only while ticked
        const onTick =
          st.checked?.bg || st.checked?.input?.bg ? ':where(:checked)' : ''
        const colour = (c: 'bg' | 'brand' | 'ink' | undefined) =>
          c ? declCss({ mark: { color: c } }, declStyle) : ''
        const [light, dark] = [colour(seen.light), colour(seen.dark)]
        if (light && !onTick) mark.base.push(light)
        // the same for the fill of a `when` entry: it is the checked one while the entry holds, in dark too unless its own `dark` says
        const fillOf = (d: Decl | undefined) => d?.input?.bg ?? d?.bg
        let moved = !!(light || dark)
        const onEntries = (Array.isArray(st.when) ? st.when : []).flatMap(x => {
          const where = whenAt(x)
          const [fill, inDark] = [fillOf(x.decl), fillOf(x.dark)]
          if (!where || (!fill && !inDark)) return []
          const at = markColours(
            {
              ...st,
              ...(fill && { checked: { mark: st.checked?.mark, bg: fill } }),
              dark: {
                mark: st.dark?.mark,
                bg: inDark ?? fill ?? fillOf(st.dark),
              } as Decl,
            },
            own,
            ctx.look,
            siteStyles.colors,
          )
          const rest = at.light ?? own
          // a mark that a rule before this one moved is said again, also where it is the kind's own
          const says: { part: WhenPart; c: typeof rest }[] = []
          if (fill && (moved || at.light)) says.push({ part: 'decl', c: rest })
          if (at.dark || (moved && !fill))
            says.push({ part: 'dark', c: at.dark ?? rest })
          moved ||= says.length > 0
          return says.map(
            ({ part, c }) =>
              (cls: string) =>
                partRule(
                  part,
                  'field-control',
                  where.site
                    ? [`:where(${where.at}) .${cls}`]
                    : whenSels(partAt(where.at), false, cls, 'hover'),
                  ON.mark,
                  sels => `${sels.join(',')}{${colour(c)}}`,
                ),
          )
        })
        const chosen = (cls: string) => {
          const inDark = (scheme: string) =>
            `:where(.s-site.s-scheme-${scheme}) .${cls}::before{${dark}}`
          return (
            (light && onTick ? `.${cls}${onTick}::before{${light}}` : '') +
            (dark
              ? `${inDark('dark')}@media (prefers-color-scheme: dark){${inDark('auto')}}`
              : '') +
            onEntries.map(x => x(cls)).join('')
          )
        }
        for (const v of VARIANTS) {
          if (!OWN(spec, v)) continue
          const s = declCss(pick(st[v], ['mark']), declStyle, v !== 'base')
          if (s) mark[v].push(s)
        }
        const mw = whenRules(['mark'], false).map(x => ({
          ...x,
          on: 'mark' as const,
        }))
        const ma = atRules(['mark'], 'mark')
        // the thumb slides with the node's transition, only where the visitor has not asked for less motion: the page's own reduced-motion rule matches `*`, which is never a pseudo-element
        const slide = isSwitch ? st.base?.transition : undefined
        add(
          `${w.id}:mark`,
          isSwitch
            ? 'field-thumb'
            : props.input === 'radio'
              ? 'field-dot'
              : 'field-mark',
          mark,
          mw.length || ma.length || slide || chosen('')
            ? {
                key: `${
                  ma.length
                    ? JSON.stringify([mw, slide, ma])
                    : JSON.stringify([mw, slide])
                }${chosen('')}`,
                when:
                  mw.length || ma.length
                    ? (cls: string) =>
                        (whenFn(mw, false)?.(cls) ?? '') +
                        (atFn(ma)?.(cls) ?? '')
                    : undefined,
                base: slide
                  ? (cls: string) =>
                      `${chosen(cls)}@media (prefers-reduced-motion: no-preference){.${cls}::before{${declCss({ transition: slide }, declStyle).replace(/transition-property:[^;]*/, `transition-property:${slide.what === 'all' ? 'all' : 'margin-inline-start,background-color'}`)}}}`
                  : chosen,
              }
            : undefined,
        )
        drawnTicks.push({ id: w.id, sw: isSwitch })
      }
      if (rdrawn) {
        // the thumb has no element, only a pseudo-element for each vendor, so it is two classes (the input carries both) written by the one machinery
        const mw = whenRules(['mark'], false)
        for (const [id, kind, on] of [
          [`${w.id}:mark`, 'field-rthumb', 'thumbWk'],
          [`${w.id}:mark2`, 'field-gthumb', 'thumbMz'],
        ] as const) {
          const mark = noRules()
          for (const v of VARIANTS) {
            if (!OWN(spec, v)) continue
            const s = declCss(pick(st[v], ['mark']), declStyle, v !== 'base')
            if (s) mark[v].push(s)
          }
          const own = mw.map(x => ({ ...x, on }))
          const ma = atRules(['mark'], on)
          add(
            id,
            kind,
            mark,
            own.length || ma.length
              ? {
                  key: ma.length
                    ? JSON.stringify([own, ma])
                    : JSON.stringify(own),
                  when: (cls: string) =>
                    (whenFn(own, false)?.(cls) ?? '') + (atFn(ma)?.(cls) ?? ''),
                }
              : undefined,
          )
        }
        drawnRanges.push(w.id)
      }
    }

    if (pattern) {
      const fade = ownOf(
        FADE,
        (rtl ? ownOf(FLIP, pattern.fade) : undefined) ?? pattern.fade,
      )
      const base = [
        'position:absolute;inset:0;pointer-events:none;z-index:-1',
        `background:${patternBackground(pattern, ctx.look.brand, ctx.look.ink)}`,
      ]
      if (fade) base.push(`-webkit-mask-image:${fade};mask-image:${fade}`)
      // a density runs the whole length of the box, from nearly clear to full strength at the dense side; it takes the place of a fade
      const dense = ownOf(
        DENSITY,
        rtl
          ? (ownOf(FLIP, pattern.density) ?? pattern.density)
          : pattern.density,
      )
      if (dense)
        base.push(
          `-webkit-mask-image:linear-gradient(${dense},rgb(0 0 0/.06),#000);mask-image:linear-gradient(${dense},rgb(0 0 0/.06),#000)`,
        )
      // a drift moves the tiles by one tile per cycle, never for reduced motion
      const drift = moves
        ? drifting(pattern, ctx.look.brand, ctx.look.ink)
        : undefined
      if (drift) {
        base[1] = `background:${drift.bg}`
        drifts.push(`${w.id}:pattern`)
      }
      const ms = driftMs(pattern)
      add(
        `${w.id}:pattern`,
        'pattern',
        { ...noRules(), base },
        drift
          ? {
              key: `drift|${drift.from}|${drift.to}|${ms}`,
              base: cls =>
                `@media (prefers-reduced-motion: no-preference){@keyframes s-dr-${cls}{from{background-position:${drift.from}}to{background-position:${drift.to}}}.${cls}{animation:s-dr-${cls} ${ms}ms linear infinite}}`,
            }
          : undefined,
      )
    }
    if (
      w.kind === 'text' &&
      Array.isArray(props.runs) &&
      props.level !== 'code'
    ) {
      ;(props.runs as Run[]).forEach((run, i) => {
        const safe = run?.style && checkedDecl(run.style)
        const rs = rtl ? mirror(safe) : safe
        const s =
          rs &&
          declCss(pick(rs, [...STYLE_GROUPS.TYPE, 'bg', 'radius']), declStyle)
        // An explicit phone Text setting wins over only the same run-level typography.
        const override =
          safe &&
          declCss(
            pick(
              st.phone,
              Object.keys(safe).filter(key =>
                STYLE_GROUPS.TYPE.includes(key as keyof Decl),
              ) as (keyof Decl)[],
            ),
            declStyle,
            true,
          )
        const ink = print?.ink(`${w.id}:run${i}`)
        if (s || override || ink)
          add(
            `${w.id}:run${i}`,
            'run',
            {
              ...noRules(),
              base: s ? [s] : [],
              phone: override ? [override] : [],
            },
            ink && { key: ink.key, base: ink.rules },
          )
      })
    }
  }
  const visit = (w: Node, p: Node | null, inheritedRtl: boolean) => {
    const ownDir = containerDir(w)
    const rtl = ownDir ? ownDir === 'rtl' : inheritedRtl
    styleNode(w, p, rtl)
    for (const c of w.children ?? []) visit(c, w, rtl)
  }
  visit(t, null, pageRtl)

  const all = [...classes.values()]
  const clsOf = (ids: string[]) => [
    ...new Set(ids.flatMap(i => classOf.get(i) ?? [])),
  ]
  // Classes are needed to render the elements. Finish the sheet once the page
  // knows which of those elements actually received transform motion.
  // The write order below is `WRITE_ORDER` (document/layers.ts), which validate/focusMark.ts reads the cascade from.
  // the nodes whose elements carry each class: an element carries the classes of one node only (`id` or `id:<part>`), so two classes with no node in common share no element. A code colour is alone on its run's element and is no rule of `all`
  const nodesOf = new Map<string, Set<string>>()
  for (const [id, cls] of classOf) {
    if (codeColors.has(id)) continue
    const s = nodesOf.get(cls)
    if (s) s.add(id.split(':')[0]!)
    else nodesOf.set(cls, new Set([id.split(':')[0]!]))
  }
  const nodes = (cls: string) => nodesOf.get(cls) ?? [cls]
  const openItems = (
    cls: string,
    sel: string,
    open: { css: string; from: string } | undefined,
  ): RuleItem[] =>
    open
      ? [
          { cls, tmpl: `${sel}${OPEN}`, body: open.css },
          ...(open.from
            ? [
                {
                  cls,
                  tmpl: `${sel}${OPEN}`,
                  body: open.from,
                  at: ['@starting-style'],
                },
              ]
            : []),
        ]
      : []
  const lates = lateRules(all)
  const textOf = (
    cls: string,
    write: ((cls: string) => string) | undefined,
  ): RuleItem =>
    write ? { classes: [cls], write: list => list.map(write).join('') } : ''
  function emit(inline?: ReadonlySet<string>, hostAlpha = false) {
    // `summary` is the selector of a details' summary rule for the layer, written right after the layer's own rule
    const rules = (
      v: Variant,
      sel: (
        c: string,
        kind: CompileKind,
        marked?: string,
        opens?: ReadonlySet<string>,
      ) => string,
      summary?: (c: string) => string,
    ) => {
      const items = all.flatMap((e): RuleItem[] => [
        ...(e.r[v]
          ? [
              {
                cls: e.cls,
                tmpl: `${sel('\0', e.kind, e.marked, e.opens)}${PSEUDO[e.kind] ?? ''}`,
                body: (inline?.has(e.cls) && e.inline?.[v]) || e.r[v],
              },
            ]
          : []),
        ...(summary && e.sum?.[v]
          ? [{ cls: e.cls, tmpl: summary('\0'), body: e.sum[v] }]
          : []),
        ...(e.extra?.refold ?? [])
          .filter(x => x.v === v)
          .map(x => ({
            cls: e.cls,
            tmpl: sel('\0', e.kind),
            body: x.css,
            at: [`@container s-q (min-width:${x.min}px)`],
          })),
        ...openItems(e.cls, sel('\0', e.kind, e.marked), e.extra?.openAt?.[v]),
        v === 'base' ||
        v === 'tablet' ||
        v === 'md' ||
        v === 'sm' ||
        v === 'phone'
          ? textOf(e.cls, e.extra?.[v])
          : '',
        (v === 'base' && lates.get(e.cls)) || '',
      ])
      return shareRules(items, nodes)
    }
    // Every variant selector weighs 0,1,0 like the base, so source order decides: base, the states, dark, tablet, phone.
    let css = ''
    for (const [k, cs] of byKind)
      css += `${cs.map(c => `.${c}${PSEUDO[k] ?? ''}`).join(',')}{${KIND_CSS[k]}}${KIND_AFTER[k]?.(cs) ?? ''}`
    // one rule for every class, here before their own rules, which would else not stand together and share a list
    if (iconSized.length)
      css += `${clsOf(iconSized)
        .map(c => `.${c}>.s-bi`)
        .join(',')}{width:var(--s-bi,1em);height:var(--s-bi,1em)}`
    // grain sits in a ::before under the content (the block becomes its own stacking context, positioned unless something else positions it: `:where` has no weight)
    if (grainy.length) {
      const g = clsOf(grainy)
      css += `:where(${g.map(c => `.${c}`).join(',')}){position:relative;isolation:isolate}${g.map(c => `.${c}::before`).join(',')}{content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;border-radius:inherit;background:${GRAIN};mix-blend-mode:overlay;opacity:var(--s-grain,0)}`
    }
    if (edgeFaded) css += EDGE_FADE
    if (hung) css += HANG_QUOTES
    if (capped.length) {
      const c = clsOf(capped)
        .map(x => `.${x}::first-letter`)
        .join(',')
      css += dropCapCss(c)
    }
    // inner links and spans of a text that sets `overflowWrap` inherit it over the zero-weight site default
    const ws = clsOf(wrapped)
    if (ws.length)
      css += `${ws.map(c => `.${c} :where(a,span)`).join(',')}{overflow-wrap:inherit}`
    // the base sheet gives every button the hand; no weight, so a cursor the author chooses wins (the editor disables every button)
    if (offKinds.has('button') && ctx.mode !== 'edit')
      css += ':where(.s-site button:disabled){cursor:default}'
    // the parent of a line that fits its width measures it
    if (fitted.length)
      css += `:has(${clsOf(fitted)
        .map(c => `>.${c}`)
        .join(',')}){container-type:inline-size}`
    if (fits.size) css += ctx.parts!.FIT_CSS
    // a details' summary: the state is the summary's own, except `open`, which is the item's
    const summaryOf = (v: Variant, c: string) =>
      v === 'open'
        ? `.${c}${tails.get(v)}>summary`
        : `.${c}>summary${v === 'hover' || v === 'focus' ? tails.get(v) : ''}`
    css += rules(
      'base',
      c => `.${c}`,
      c => summaryOf('base', c),
    )
    // A menu's current layer styles its current link, the one place a menu renders aria-current.
    // A Form field's wrapper is never focused itself: its focus layer applies while the control inside has focus.
    // A details' focus layer applies while its summary has focus; the summary's own rule is written on the summary.
    const stateSel = (
      v: Variant,
      c: string,
      k: CompileKind,
      marked?: string,
    ) =>
      v === 'current' && k === 'menu'
        ? // the link rule `.c a{color:inherit}` weighs (0,1,1): the current layer must weigh more, not follow it
          `.${c} a[aria-current="page"]`
        : v === 'current' && marked
          ? `.${c}${marked}`
          : // a tick box's or radio group's wrapper is never `:checked` or `:user-invalid` itself; a select's `option` always is `:checked`
            (v === 'checked' || v === 'invalid') &&
              (k === 'field-row' || k === 'field-group' || k === 'field-legend')
            ? `.${c}:where(:has(input${tails.get(v)!.slice(7, -1)}))`
            : // a text field's label is never invalid itself: its control inside is
              v === 'invalid' && (k === 'field' || k === 'field-pick')
              ? `.${c}:where(:has(:user-invalid,[aria-invalid=true]))`
              : (v === 'focus' && FIELD_WRAPS.has(k)) || v === 'focusWithin'
                ? `.${c}:where(:focus-within)`
                : v === 'focus' && k === 'details'
                  ? `.${c}:where(:has(>summary:focus-visible))`
                  : v === 'hover' || v === 'pressed'
                    ? `.${c}${answers(v, k)}`
                    : `.${c}${tails.get(v)}`
    for (const [v] of STATE_SEL)
      css += rules(
        v,
        // `expanded` reads the layer the button opens, wherever it sits in the page, with no weight beside the class; where buttons of one class open several, each is told by its own
        ctx.parts && v === 'expanded'
          ? (c, _k, _p, opens) =>
              [...(opens ?? [])]
                .map(
                  id =>
                    `:where(:root:has(#${domId(id).replace(/[.~]/g, '\\$&')}${OPEN})) .${c}${opens!.size > 1 ? `:where([commandfor="${domId(id)}"]${hoverLinks.has(id) ? `,[data-hover="${domId(id)}"]` : ''})` : ''}`,
                )
                .join(',')
          : (c, k, p) => stateSel(v, c, k, p),
        c => summaryOf(v, c),
      )
    // A layer for the dark scheme: the saved scheme's selector, then the system's under its media query.
    const darkRules = (
      v: Variant,
      tail: (c: string, k: CompileKind) => string,
      summary?: (c: string) => string,
    ) => {
      const under = (scheme: string) => (c: string, k: CompileKind) =>
        `:where(.s-site.s-scheme-${scheme}) ${tail(c, k)}`
      const saved = rules(
        v,
        under('dark'),
        summary && (c => `:where(.s-site.s-scheme-dark) ${summary(c)}`),
      )
      return saved
        ? saved +
            `@media (prefers-color-scheme: dark){${rules(
              v,
              under('auto'),
              summary && (c => `:where(.s-site.s-scheme-auto) ${summary(c)}`),
            )}}`
        : ''
    }
    css += darkRules(
      'dark',
      c => `.${c}`,
      c => summaryOf('dark', c),
    )
    // After `dark`, hover then focus, with the state selectors of the light layers: a property `dark` sets can still change on hover or focus.
    css += darkRules('darkHover', (c, k) => stateSel('hover', c, k))
    css += darkRules(
      'darkFocus',
      (c, k) => stateSel('focus', c, k),
      c => summaryOf('focus', c),
    )
    // A container's own state: the block or anything inside it has focus. After both dark layers, so it holds in either scheme; only the disabled layer follows.
    css += rules('focusWithin', (c, k) => stateSel('focusWithin', c, k))
    // After every state layer and both dark ones, so a disabled look wins in either scheme. A control and a button are `:disabled`, a field's label and a tick field's row or group hold one, and a text or a block carries the marker; the editor writes `disabled` on every control and button, so there the layer follows the marker alone.
    css += rules('disabled', (c, k) => `.${c}:where(${offSel(k)})`)
    if (codeColors.size) {
      const all = [...codeColors.values()]
      css += all
        .filter(c => c.light)
        .map(c => `.${c.cls}{${c.light}}`)
        .join('')
      const sel = (scheme: string) =>
        all
          .filter(c => c.dark)
          .map(
            c =>
              `:where(.s-site.s-scheme-${scheme}) .${c.cls}{color:${c.dark}}`,
          )
          .join('')
      css += `${sel('dark')}@media (prefers-color-scheme: dark){${sel('auto')}}`
    }
    // Layers that react to a state come after every state layer and before the tablet and phone blocks.
    css += shareRules(
      all.map(e => textOf(e.cls, e.extra?.when)),
      nodes,
    )
    const tablet = rules(
      'tablet',
      c => `:where(.s-site--live) .${c}`,
      c => `:where(.s-site--live) .${c}>summary`,
    )
    // A word is never split across lines: `anywhere` and `break-word` break "Permissions" in a narrow track, so the word stays whole and a word too wide for its box overflows (the overflow and off-screen checks report it).
    if (ctx.centre)
      // `manual` is what a text has anyway: written on the text itself it would keep a container's `hyphens` from it
      css += `:where(.s-site) :where(p,h1,h2,h3,h4,h5,h6,span,a,li,td,th){overflow-wrap:normal;word-break:normal${hyphenated ? '' : ';hyphens:manual'}}`
    if (tablet) css += `@media (max-width: 1024px){${tablet}}`
    // md and sm end below Tailwind's `md:` and `sm:` (768 and 640 px): 767 and 639, a whole number as the surface's width answer reads (`forLayout`).
    for (const [v, width] of [
      ['md', 767],
      ['sm', 639],
    ] as const) {
      const band = rules(
        v,
        c => `:where(.s-site--live) .${c}`,
        c => `:where(.s-site--live) .${c}>summary`,
      )
      if (band) css += `@media (max-width: ${width}px){${band}}`
    }
    const phone = rules(
      'phone',
      c => `:where(.s-site--live) .${c}`,
      c => `:where(.s-site--live) .${c}>summary`,
    )
    if (phone) css += `@media (max-width: 600px){${phone}}`
    if (ctx.mode === 'edit') css += ctx.parts?.editorWidths(rules) ?? ''
    // A dark layer that hides follows the tablet and phone blocks too: they restore display at the same weight.
    const darkHid = all.filter(e => e.extra?.dark)
    if (darkHid.length) {
      const hide = (scheme: string) =>
        shareRules(
          darkHid.map(e => ({
            cls: e.cls,
            tmpl: `:where(.s-site.s-scheme-${scheme}) .\0`,
            body: 'display:none',
          })),
          nodes,
        )
      css += `${hide('dark')}@media (prefers-color-scheme: dark){${hide('auto')}}`
    }
    // A state that shows or hides a block wins on every layout, so it follows the phone blocks.
    css += shareRules(
      all.map(e => {
        const show = e.extra?.show
        return textOf(e.cls, show && (cls => show(cls, inline?.has(e.cls))))
      }),
      nodes,
    )
    const onPrint = rules(
      'print',
      c => `.${c}`,
      c => summaryOf('base', c),
    )
    if (onPrint) css += `@media print{${onPrint}}`
    // textFill: the gradient (--s-tf, set by the block's layers) is painted into the letters only where the browser can clip a background to text and forced colours are off; elsewhere the plain colour shows. Last, so a colour set by any layer, state or width does not undo the transparent fill. Only a fill set on the base layer paints (a layer alone would leave the letters with nothing to show).
    if (filled.length)
      css += `@supports ((-webkit-background-clip:text) or (background-clip:text)){@media (forced-colors:none){${clsOf(
        filled,
      )
        .map(c => `.${c}`)
        .join(
          ',',
        )}{background-image:var(--s-tf);-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent}}}`
    // With a fill of its own, the block clips only the gradient to its letters and keeps the fill as the layer under it. Firefox clips every layer as the last one, so it would draw the gradient as a box over the words: it keeps the fill and plain letters (--s-tc). The colour stays set, so an icon and a line in `currentColor` still show.
    if (boxed.length) {
      const sel = clsOf(boxed)
        .map(c => `.${c}`)
        .join(',')
      css += `${sel}{background-image:var(--s-fi,none);background-clip:var(--s-bc,border-box)}@media (forced-colors:none){${sel}{-webkit-text-fill-color:var(--s-tc,currentcolor)}}@supports ((-webkit-background-clip:text) or (background-clip:text)) and (not (-moz-appearance:none)){@media (forced-colors:none){${sel}{background-image:var(--s-tf),var(--s-fi,none);-webkit-background-clip:text,var(--s-bc,border-box);background-clip:text,var(--s-bc,border-box);-webkit-text-fill-color:transparent}}}`
    }
    css +=
      ctx.parts?.scrollRules({
        appearing,
        revealed,
        sided,
        spotty,
        classOf,
        clsOf,
        faded: hostAlpha,
      }) ?? ''
    // pulse: the animation is --s-pu, set by the block's layers; it plays, with the keyframes of the kinds the page uses, only for visitors who have not asked for less motion. --s-pu does not inherit, so a block that pulses only on another layer (hover, phone) never plays the pulse of a block around it.
    const pulseClasses = new Set(clsOf(pulsing))
    if (pulsing.length)
      css += `@property --s-pu{syntax:"*";inherits:false}@media (prefers-reduced-motion: no-preference){${[
        ...pulseKinds,
      ]
        .map(k => PULSES[k])
        .join('')}${clsOf(pulsing)
        .map(c => `.${c}`)
        .join(',')}{animation:var(--s-pu)}}`
    css += ctx.parts?.appearPulses(appearing, pulseClasses, clsOf) ?? ''
    // animate: each loop's keyframes and rule are written once, for the blocks that use it, only for visitors who have not asked for less motion. A shimmer paints the letters, so its rule holds only where the browser can clip a background to text and mix colours, and forced colours are off; elsewhere the plain colour shows.
    const used = (Object.keys(LOOPS) as (keyof typeof LOOPS)[]).filter(k =>
      looping.has(k),
    )
    const rule = (k: keyof typeof LOOPS) =>
      `${clsOf(looping.get(k)!)
        .map(c => `.${c}`)
        .join(',')}{${LOOPS[k].anim}}`
    if (used.length)
      css += `@media (prefers-reduced-motion: no-preference){${used.map(k => LOOPS[k].frames).join('')}${used
        .filter(k => k !== 'shimmer')
        .map(rule)
        .join('')}}`
    // in dark the band is shadcn's brighter one, inside the light rule's guards, only on a page that has a dark scheme or a scheme button; a browser without relative colour keeps the light band
    if (looping.has('shimmer')) {
      const dark = (scheme: string) =>
        `${clsOf(looping.get('shimmer')!)
          .map(c => `:where(.s-site.s-scheme-${scheme}) .${c}`)
          .join(',')}{${SHIMMER_DARK}}`
      css += `@supports ((-webkit-background-clip:text) or (background-clip:text)) and (color:color-mix(in oklab,red,red)){@media (forced-colors:none){@media (prefers-reduced-motion: no-preference){${rule('shimmer')}${
        ctx.look.dark !== 'light' || schemed
          ? `@supports (color:oklch(from red l c h)){${dark('dark')}@media (prefers-color-scheme: dark){${dark('auto')}}}`
          : ''
      }}}}`
    }
    // these loops repaint in every frame, so on a site they wait while they are more than half a window away. `appearAfter` puts a second animation on its block, which must not wait.
    const late = new Set([...appearing.values()].flat())
    const waits = [
      ...drifts,
      ...(looping.get('shimmer') ?? []),
      ...pulsing.filter(id => !late.has(id)),
    ]
    if (ctx.parts && waits.length)
      css += offScreen(clsOf(waits), clsOf(fixtures))
    // forced colours: a drawn control gives the browser's own, system-coloured one back (its paint is overridden there, and a mark painted as a background can vanish); a switch is a plain box again
    if (drawnTicks.length) {
      const all = clsOf(drawnTicks.map(t => `${t.id}:control`))
      const marks = clsOf(drawnTicks.map(t => `${t.id}:mark`))
      const sw = clsOf(drawnTicks.filter(t => t.sw).map(t => `${t.id}:control`))
      css += `@media (forced-colors:active){${all.map(c => `.${c}`).join(',')}{appearance:auto;-webkit-appearance:auto}${sw.length ? `${sw.map(c => `.${c}`).join(',')}{width:1.25em;height:1.25em;padding:0}` : ''}${marks.map(c => `.${c}::before`).join(',')}{display:none}}`
    }
    if (drawnRanges.length)
      css += `@media (forced-colors:active){${clsOf(
        drawnRanges.map(id => `${id}:control`),
      )
        .map(c => `.${c}`)
        .join(',')}{appearance:auto;-webkit-appearance:auto}}`
    // not `outline:2px solid transparent` in the node's own rule: a transition of everything would draw it on its way to transparent
    if (unringed.length)
      css += `@media (forced-colors:active){${[
        ...new Set(
          unringed.map(u => `.${classOf.get(u.id)}${u.tail}:focus-visible`),
        ),
      ].join(',')}{outline:2px solid}}`
    // tooltips: the words are in data-tip; the bubble shows on hover and keyboard focus, and eases in only for visitors who have not asked for less motion
    if (tips) css += TIP_CSS
    if (toTop && ctx.mode === 'live')
      css +=
        '@media (prefers-reduced-motion: no-preference){html{scroll-behavior:smooth}}'
    // Reduced motion always turns motion off; only pages that use a transition carry the rule.
    if (css.includes('transition-property:'))
      css +=
        '@media (prefers-reduced-motion: reduce){:where(.s-site) *{transition:none!important}}'
    const own = escapeCss(css)
    // A shape writes its paint inline and a motion its colours in its keyframes, so the site colours and shadows they point at are named here for the look's variables.
    let inlineRefs = ''
    walk(t, w => {
      if (w.kind === 'shape' && w.props) inlineRefs += shapeRefs(w.props)
      inlineRefs += ctx.parts?.motionRefs(w) ?? ''
    })
    return {
      css:
        lookCss(ctx.look, siteStyles, css + inlineRefs, ctx.style.fontFamily) +
        own,
      rules: own,
    }
  }
  return {
    sheet: emit,
    anchors,
    classOf,
    linkStyle,
    fits,
    appearByClass: new Map(
      [...appearing].flatMap(([vh, ids]) =>
        clsOf(ids).map(cls => [cls, vh] as const),
      ),
    ),
    sideClasses: new Map(sided.map(s => [classOf.get(s.id)!, s.min])),
    pulseClasses: new Set(clsOf(pulsing)),
    inlineRestores: new Set(
      all.filter(e => e.inline || e.extra?.restoresInline).map(e => e.cls),
    ),
    scheme: ctx.look.dark,
  }
}

const INLINE_DISPLAY = 'display:var(--cm-inline,inline)'
