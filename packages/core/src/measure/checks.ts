import type {
  CheckId,
  Color,
  FontRef,
  Layout,
  Node,
  Run,
  SiteDocument,
  ShapeGeometry,
} from '../document/index.ts'
import { ADVICE_CHECKS, NEVER_ACCEPTED } from '../document/checkIds.ts'
import type { Problem } from '../document/problems.ts'
import { kindSpec } from '../document/kinds.ts'
import { langOf } from '../document/languages.ts'
import { droppedSampleText } from '../document/names.ts'
import { knowsNumbers } from '../document/numbers.ts'
import { CHAIN } from '../document/layers.ts'
import { isRequired } from '../document/required.ts'
import { onlyScheme } from '../document/scheme.ts'
import { orderedChildren, stepMotions, walk } from '../document/tree.ts'
import { shownAtLayout } from '../document/visibility.ts'
import {
  effectivePlacement,
  flagOf,
  floating,
  wrapping,
} from '../layout/placement.ts'
import { isAsInserted } from '../registry/block.ts'
import { MEASURE_HITS_MAX } from '../registry/limits.ts'
import type { PluginCheckInput, Registry } from '../registry/index.ts'
import { docDesign, resolveColour, withPluginStyles } from './designDoc.ts'
import { SAFE_ID, domId } from '../compile/elementsBase.ts'
import { triggerTargets } from '../compile/elements.ts'
import { rendersButton } from '../compile/elementsText.ts'
import { tabInfo } from '../document/tabs.ts'
import { heldFont, type SiteFonts } from '../style/fonts.ts'
import { withTextStyle } from '../compile/stylesRules.ts'
import { checkSiteStyles, stylesOf } from '../style/siteStyles.ts'
import { refsCover, scriptsIn, textOf } from '../style/scripts.ts'
import { outlineOf } from './outline.ts'
import { shellOf, unrolledTrees } from './unrolled.ts'
import type {
  ContrastRaw,
  RefusedRaw,
  CoveredRaw,
  Finding,
  LayoutRaw,
  MeasuredBox as Box,
  NodeRaw,
} from './types.ts'

/** First values, to be tuned against the agentic tests. Lengths are px; rhythm is a share of the usual gap. */
export const THRESHOLDS = {
  align: 4,
  symmetry: 4,
  rhythm: 0.25,
  emptyBand: 48,
  lineChars: 90,
  tap: 44,
  column: 1120,
  contrastBody: 4.5,
  contrastLarge: 3,
  largePx: 24,
  largeBoldPx: 19,
  shapeParts: 16,
  shapePath: 3000,
  accentHue: 20,
  accentText: 20,
  chroma: 32,
  stripeSide: 2,
  stripeFlat: 3,
  stripeEdge: [3, 12],
  emojiCount: 3,
  /** a button this share of its parent's width, and wider than stretchMin or stretchLabel times its label's width, is stretched */
  stretchShare: 0.8,
  stretchMin: 400,
  stretchLabel: 2.5,
  /** the width of a character, in em, for a label of unknown font */
  charEm: 0.55,
  /** Bare hero: text ink occupies less than this share of the column and no visual extends beyond it by heroOut. */
  heroInk: 0.75,
  heroOut: 0.25,
  /** a visual is at least this share of its section's area; a behind shape covering coverShare of its parent is a background */
  visualArea: 0.04,
  coverShare: 0.9,
  /** a last line shorter than this share of the longest line is an orphan */
  orphanShare: 0.25,
  /** a last line of one word is an orphan below this share */
  loneShare: 0.5,
  /** the least distance from the text of a bleed section to the window edge */
  gutter: 56,
  /** the least such distance when the header keeps the same one */
  sharedGutter: 32,
  /** a page whose paragraphs of 3 lines or more cover this share of its text is long form */
  longForm: 0.7,
  /** the least size of a shape's label as drawn, unless the site's text range starts lower */
  labelPx: 9,
  /** two texts are drawn over one another when their lines share more than this share of the lower one's height */
  textOver: 0.4,
  /** a block painted over a line hides it when it takes more than this share of the line's height */
  textCover: 0.3,
  /** a picture or a drawing is hidden when a solid block takes more than this share of it */
  pictureCover: 0.5,
  /** The share of a control, beside its middle, that a block over it must take to hide it. */
  controlCover: 0.3,
} as const
const T = THRESHOLDS
/** The contrast ratio no plug-in exception lowers, and the smaller side of a tap target in px (WCAG 2.2 AA) an entry without a `floor` keeps; a `floor` goes down to 16. */
const FLOOR = { contrast: 3, tapSide: 24 } as const

/** Whether a finding clears the floor an exception can't go below; an observed value that doesn't read as a number never does. */
export function meetsFloor(
  f: Pick<Finding, 'check' | 'observed'>,
  tapSide: number = FLOOR.tapSide,
): boolean {
  // only the forms the checks write: a finite ratio, and "<w> x <h>" in whole or decimal px
  if (f.check === 'contrast')
    return (
      typeof f.observed === 'number' &&
      Number.isFinite(f.observed) &&
      f.observed >= FLOOR.contrast
    )
  if (f.check !== 'tap-target') return true
  const m =
    typeof f.observed === 'string' &&
    /^(\d+(?:\.\d+)?) x (\d+(?:\.\d+)?)$/.exec(f.observed)
  if (!m) return false
  const w = Number(m[1]),
    h = Number(m[2])
  return Number.isFinite(w) && Number.isFinite(h) && Math.min(w, h) >= tapSide
}

/** The window width each layout is measured at. */
export const WIDTH_OF: Record<Layout, number> = {
  desktop: 1280,
  tablet: 834,
  phone: 390,
}

export const CLASS: Record<CheckId, 1 | 2 | 3> = {
  invalid: 1,
  'off-screen': 2,
  overflow: 2,
  'broken-word': 2,
  'h-scroll': 2,
  overlap: 2,
  contrast: 2,
  'tap-target': 2,
  column: 3,
  alignment: 3,
  symmetry: 3,
  rhythm: 3,
  'empty-band': 3,
  'line-length': 3,
  'heading-order': 3,
  'duplicate-heading': 3,
  'stacked-row': 3,
  'phone-order': 3,
  'shape-covers': 2,
  'shape-complex': 2,
  'raw-colour': 2,
  'unnamed-link': 2,
  'stretched-button': 2,
  'crowded-phone-row': 2,
  'header-edge': 2,
  'hero-bare': 2,
  'orphan-heading': 2,
  'bleed-gutter': 2,
  'all-stacked': 2,
  'no-accent': 2,
  'chrome-as-inserted': 2,
  'side-stripe': 2,
  'gradient-text': 2,
  glow: 2,
  'emoji-icon': 2,
  fonts: 2,
  'motion-refused': 2,
  'small-label': 2,
  'cut-label': 2,
  'cut-layer': 2,
  'chart-label': 2,
  'chart-language': 2,
  'pinned-clip': 2,
}

/** What keeps a shader region or a split text static, by the word the page's script gives, and what to do about it. */
const REFUSED: Record<string, [cause: string, fix: string]> = {
  blend: [
    'a blend mode that can reach it, or a filter of what lies behind over it, could turn a small change of light into a flash',
    'Take the blend mode or that filter off, or put the blend in a block that is a layer of its own and does not hold the shader: one of kind `free` or with `grain`.',
  ],
  form: [
    'a form or a form control lies over it',
    'Move the form out of the region.',
  ],
  size: ['it is less than a pixel high or wide', 'Give it a height.'],
  border: [
    'it has a border, which a custom shader cannot keep clear of',
    'Put the border on a block around the region, or drop it.',
  ],
  covered: [
    'other content covers it',
    'Move what covers it, or put the shader on that block.',
  ],
  around: [
    'its own style or a block around it clips, rounds, fades, moves, filters, layers or paints over it',
    'Take border radius, opacity, transform, filter, overflow, z-index, sticky or fixed position and background off the region and the blocks around it.',
  ],
  over: [
    'another block overlaps it',
    'Space the two blocks apart, or put the second one inside the region.',
  ],
  inside: [
    'a block in it cannot be drawn above the shader: one that is placed freely, transformed, faded, shadowed, split into words or letters, laid out in rows and columns at once, or bare text',
    'Keep the region to one row or one column of plain blocks, with no motion that splits text.',
  ],
  content: [
    'none of its text or pictures is in sight',
    'Put a text or a loaded picture in the region, clear of anything that covers it.',
  ],
  page: [
    'the page has 2,000 elements or more',
    'Put the shader on a shorter page.',
  ],
  joined: [
    'its letters are joined, and joined letters are never taken apart',
    'Target "words".',
  ],
  against: [
    'some of it runs against the direction of the page, which keeps it whole',
    'Target "words" when it is a single word, else "self" or "children".',
  ],
  split: [
    'its lines, words or letters would not stay in place when taken apart at this width',
    'Target "self" or "children", split the text into shorter ones, or give it a little more room.',
  ],
}

/** The advice that goes with each class 2 finding. */
export const FIX: Partial<Record<CheckId, string>> = {
  'off-screen': 'Let it wrap, or give it a smaller width on phone.',
  overflow: 'Let its row wrap, or shrink it to fit its parent.',
  'broken-word': 'Give the column more room, or use a smaller size on phone.',
  'h-scroll': 'Find the widest block at this width and let it wrap or shrink.',
  overlap: 'Space the two blocks apart, or place one behind.',
  'tap-target': 'Give it at least 44 px each way, with padding.',
  contrast: 'Use a site colour with more contrast, or change the background.',
  'shape-covers': 'Place the shape behind, or move it off the text.',
  'shape-complex': 'Use a preset geometry or fewer parts.',
  'raw-colour': 'Use a site colour by name, so dark mode follows.',
  'unnamed-link':
    'Give the picture an alt, or the button or icon a label, that says where the link goes.',
  'stretched-button':
    'Set its slot align to start or center, or its width to fit, so it is as wide as its label.',
  'header-edge':
    'Give it the side padding of the sections, or hold its content in a centred column with their max width.',
  'hero-bare':
    'Give the hero a visual on its empty side: an image, shapes placed on that side, or a split into two columns.',
  'orphan-heading':
    'Set balance on the heading, or change its max width or its words, so the last line holds more than one word.',
  'bleed-gutter':
    'Hold the content in an inner column of max width 1120, centred, or give the section at least 56 px of side padding.',
  'all-stacked':
    'Set one section as two columns: a grid with the heading beside its text, or text beside an image or a shape.',
  'no-accent':
    'Use the brand colour once below the hero: on a large heading, a divider, a short bar above a heading, or a button.',
  'chrome-as-inserted': 'Edit the block, or remove it.',
  'side-stripe':
    "Drop the one-sided border: tint the block's background, or give it a full hairline border.",
  'gradient-text':
    'Set the text in one site colour; for emphasis use weight or size, or a shape behind it.',
  glow: 'Use a shadow with an offset, such as soft, or none.',
  'emoji-icon': 'Use the icon kind or a small shape in its place, or drop it.',
  fonts:
    'Name a font that has the script with setFonts ({google:"Name"}); a held font is fetched again with the subsets the text needs, replacing its files. If a held file already has the script, give its entry in font.json a `range` that holds it instead.',
  'small-label':
    'Give the label a larger size, hold the drawing in a box with overflow scroll-x and a min width on phone, or show a second drawing with a narrower view on phone (a chart takes phone: {"view": [360, 240]}).',
  'cut-label':
    'Move the label inward, set its anchor to the side it is near, or make the view wider.',
  'chart-label':
    'Give the chart a label with what it shows and its main numbers, such as "Bar chart: tickets fell from 11 in February to 0 in May".',
  'chart-language':
    'If that is right for your readers, keep it with "accept" on the chart. If not, leave the numbers out ("grid": false; on a donut, no labels) and write them in a text beside the chart.',
  'cut-layer':
    'Place the layer inside the block that cuts it, or let that block show what passes its edge (overflow visible).',
  'pinned-clip':
    'Give the block overflow scroll-x, with scrollbar none if no bar should show: the scene plays the same, and without motion a visitor can scroll it.',
}

/** Whether a finding makes `culm check` fail: class 1 or 2, not advice, not allowed by a plug-in and not accepted by its node. */
export const failsCheck = (
  f: Pick<Finding, 'class' | 'advice' | 'allowedBy' | 'accepted'>,
): boolean =>
  f.class < 3 && !f.advice && !f.allowedBy && f.accepted === undefined

/** A finding's identity across runs. A `fonts` finding also names its script (`observed`), so one node's two scripts are two findings. */
export function findingKey(
  f: Pick<Finding, 'check' | 'page' | 'nodes' | 'width' | 'theme' | 'dir'> &
    Partial<Pick<Finding, 'observed'>>,
): string {
  return [
    f.check,
    f.page,
    [...f.nodes].sort().join(','),
    f.width,
    f.theme,
    f.dir,
    ...(f.check === 'fonts' ? [f.observed] : []),
  ].join('|')
}

/** The usual gap: the median of at least 3 gaps, and only from 8 px; null when there is no usual gap to compare with. */
const usualGap = (gaps: number[]) => {
  const usual =
    gaps.length >= 3
      ? [...gaps].sort((a, b) => a - b)[Math.floor((gaps.length - 1) / 2)]
      : 0
  return usual >= 8 ? usual : null
}

const px = (n: number) => Math.round(n)
/** A size that must reach a least one, in whole px: 23.6 is not 24. */
const floor = (n: number) => Math.floor(n)
const right = (b: Box) => b.x + b.w
const bottom = (b: Box) => b.y + b.h
/** Boxes that share more than a pixel vertically sit side by side. */
const besideV = (a: Box, b: Box) =>
  Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y) > 1
const words = (runs: unknown) =>
  (Array.isArray(runs) ? (runs as Run[]) : [])
    .map(r => r.text || (r.bind ? ` {${r.bind.from}.${r.bind.field}} ` : ''))
    .join('')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}{}.]+/gu, ' ')
    .trim()

type Input = {
  revision: number
  page: string
  dir: 'ltr' | 'rtl'
  layouts: LayoutRaw[]
  contrast: ContrastRaw[]
  /** the shader regions and split texts the page left static, with motion on */
  refused?: RefusedRaw[]
  /** the texts a block taken out of the flow is painted over */
  covered?: CoveredRaw[]
  /** the page, its header and footer are read from this, with component instances unrolled */
  doc: SiteDocument
  registry: Registry
  loaded: { fonts: boolean; assets: boolean }
  /** the fonts the folder holds, as `readHeld` reads them; without them no held font is known to cover a script */
  fonts?: SiteFonts
  /** the scheme the layouts were measured in; default light */
  theme?: 'light' | 'dark'
  /** the page's compile problems: each becomes one class 1 finding, check 'invalid' */
  problems?: Problem[]
  /** the state the page was put in, and how a message says it (`with "menu" open`); absent for the page as it opens. No plug-in is asked about it: its probe saw the page as it opens. */
  state?: { token: string; words: string }
  /** each plug-in's probe output for this page, per measured width, by plug-in name */
  pluginProbe?: Record<
    string,
    { layout: Layout; width: number; data: unknown }[]
  >
  /** called when a plug-in's `checks` throws or returns something that is not a list; its hits are lost, the rest of the findings stand. `namespace` is the one the plug-in had when its checks ran. */
  onPluginError?: (plugin: string, message: string, namespace: string) => void
}

/** How a finding is pushed: the check id, class, cell, nodes, observed, expected, message, then the cause and fix. */
type Push = (
  check: string,
  cls: 1 | 2 | 3,
  cell: { width: number; theme: 'light' | 'dark' },
  nodes: string[],
  observed: number | string,
  expected: string,
  message: string,
  cause?: string,
  fix?: string,
) => unknown

// What `found` hands a plug-in is a projection of Finding: this fails to compile when the two drift apart.
/** @internal */
export type FoundMatchesFinding = Assert<
  Pick<
    Finding,
    'check' | 'nodes' | 'width' | 'theme' | 'class'
  > extends PluginCheckInput['found'][number]
    ? true
    : false
>
type Assert<T extends true> = T

/**
 * The design checks over one page in one direction (one call, its three layouts). The outline gives the structure; `root` is read only for
 * what the outline leaves out: a Free child's front/behind layering, a row's direction and a heading's words.
 * Geometry is measured in one theme only, `theme`; contrast findings carry the theme and width they were measured at.
 */
export function runChecks(input: Input): Finding[] {
  const { layouts, contrast, doc, revision, page, dir, loaded } = input
  const theme = input.theme ?? 'light'
  const out: Finding[] = []
  const trees = unrolledTrees(doc, page, input.registry)
  // A page that is not in the document has no tree of its own: an empty one stands in, so the header and footer are still read.
  const known = doc.pages.some(p => p.id === page)
  const root: Node = known
    ? trees[0]!
    : { id: page, kind: 'column', name: page, slot: {} }
  const outline = {
    nodes: [root, ...(known ? trees.slice(1) : trees)].flatMap(
      t => outlineOf(t, input.registry).nodes,
    ),
  }
  const info = new Map(outline.nodes.map(n => [n.id, n]))
  const kids = new Map<string, string[]>()
  for (const n of outline.nodes)
    if (n.parent) kids.set(n.parent, [...(kids.get(n.parent) ?? []), n.id])
  const widgets = new Map<string, Node>()
  for (const t of trees) walk(t, w => widgets.set(w.id, w))
  const sections = kids.get(root.id) ?? []

  const { state } = input
  /** A message that does not say the state where it says the layout says it at its end. */
  const inState = (message: string) =>
    !state || message.includes(state.words)
      ? message
      : `${message.replace(/\.$/, '')} (${state.words}).`

  const push: Push = (
    check,
    cls,
    cell,
    nodes,
    observed,
    expected,
    message,
    cause,
    fix = FIX[check as CheckId],
  ) =>
    out.push({
      page,
      ...cell,
      dir,
      check,
      class: cls,
      revision,
      nodes,
      ...((ADVICE_CHECKS as readonly string[]).includes(check)
        ? { advice: true as const }
        : {}),
      state: state?.token ?? 'default',
      fonts: loaded.fonts,
      assets: loaded.assets,
      observed,
      expected,
      ...(cause ? { cause } : {}),
      ...(fix ? { fix } : {}),
      message: inState(message),
      key: findingKey({ check, page, nodes, ...cell, dir, observed }),
    })

  // Centred on purpose: the block's style places or aligns it in the centre, or its parent centres its children.
  const declOn = (id: string, l: Layout) => {
    const st = widgets.get(id)?.style
    return Object.assign({}, ...CHAIN[l].toReversed().map(x => st?.[x]))
  }
  // A row's children sit along it, so its `justify` centres them across and its `align` only up and down. A row stacks on phone unless it is a nav
  // or breadcrumb or says its direction in `phone`, `sm` or `md`.
  const rowOn = (id: string, l: Layout) => {
    const w = widgets.get(id)
    if (
      w?.kind === 'row' &&
      l === 'phone' &&
      !['nav', 'breadcrumb'].includes(String(w.props?.as)) &&
      !(['phone', 'sm', 'md'] as const).some(v => w.style?.[v]?.direction) &&
      !doc.centreMaxWidth
    )
      return false
    return (
      (declOn(id, l).direction ?? (w?.kind === 'row' ? 'row' : 'column')) ===
      'row'
    )
  }
  const centredOn = (id: string, parent: string, l: Layout) => {
    const d = declOn(id, l)
    const p = declOn(parent, l)
    const slot = widgets.get(id)?.slot as { align?: string } | undefined
    return (
      d.place === 'center' ||
      d.textAlign === 'center' ||
      slot?.align === 'center' ||
      (rowOn(parent, l) ? p.justify : p.align) === 'center'
    )
  }
  /** The words a block shows, for one whose words come from data. */
  const shows = (id: string) =>
    input.layouts.flatMap(l => l.nodes).find(n => n.id === id && n.text?.said)
      ?.text?.said
  const label = (id: string) => {
    const n = info.get(id)
    if (!n) return `"${id}"`
    const kind = `${n.kind[0].toUpperCase()}${n.kind.slice(1)}`
    // a name nobody chose for this block is said by its words, or with its id
    const unnamed = n.name === kindSpec(n.kind, input.registry.kinds())?.label
    if (!unnamed && !doc.components.some(c => c.name === n.name))
      return `${kind} "${n.name}"`
    const p = widgets.get(id)?.props as
      | { runs?: { text?: unknown }[]; label?: unknown; alt?: unknown }
      | undefined
    const words = Array.isArray(p?.runs)
      ? p.runs.map(r => r.text ?? '').join('')
      : (p?.label ?? p?.alt)
    return typeof words === 'string' && words.trim()
      ? `${kind} "${words.trim().slice(0, 40)}"`
      : `${kind} "${shows(id) ?? n.name}" (id "${id}")`
  }
  const ancestors = (id: string) => {
    const a: string[] = []
    for (let p = info.get(id)?.parent; p; p = info.get(p)?.parent) a.push(p)
    return a
  }
  /** The top-level section a block is or sits in. */
  const sectionOf = (id: string) =>
    [id, ...ancestors(id)].find(a => info.get(a)?.parent === root.id) ?? id

  // Compile problems have no cell of their own; they sit at the desktop width in the theme measured.
  for (const p of input.problems ?? [])
    push(
      'invalid',
      1,
      { width: WIDTH_OF.desktop, theme },
      p.nodeId ? [p.nodeId] : [],
      p.code,
      'no compile problems',
      p.message,
    )

  // Shapes: document-only findings, at 1280 light like `invalid`.
  const docCell = { width: WIDTH_OF.desktop, theme }
  // with one scheme there is no other for a # colour to follow
  const oneScheme = onlyScheme(doc) !== undefined
  const isHex = (c: unknown) => typeof c === 'string' && c.startsWith('#')
  for (const w of widgets.values()) {
    if (w.kind !== 'shape') continue
    const { fill, stroke, marks } = (w.props ?? {}) as Record<string, unknown>
    const paintColors = (p: unknown): unknown[] => {
      if (!p || typeof p !== 'object') return [p]
      const o = p as {
        from?: unknown
        to?: unknown
        stops?: { color?: unknown }[]
      }
      return [
        o.from,
        o.to,
        ...(Array.isArray(o.stops) ? o.stops.map(s => s.color) : []),
      ]
    }
    const paints = [...paintColors(fill)]
    const lines = [(stroke as { color?: unknown } | undefined)?.color]
    if (Array.isArray(marks))
      for (const m of marks)
        if (m && typeof m === 'object') {
          const mk = m as { fill?: unknown; stroke?: { color?: unknown } }
          paints.push(...paintColors(mk.fill))
          lines.push(mk.stroke?.color)
        }
    if (!oneScheme && [...paints, ...lines].some(isHex))
      push(
        'raw-colour',
        2,
        docCell,
        [w.id],
        'a # colour',
        'site colours by name',
        `${label(w.id)} is painted with a # colour, which does not follow dark mode.`,
      )
    // Only a root shape: a part belongs to its root's count.
    if (info.get(info.get(w.id)?.parent ?? '')?.kind === 'shape') continue
    let parts = 0
    let path = 0
    walk(w, d => {
      if (d === w) return
      parts++
    })
    walk(w, d => {
      const g = d.props?.geometry as { type?: string; d?: unknown } | undefined
      if (g?.type === 'path' && typeof g.d === 'string') path += g.d.length
    })
    if (parts > T.shapeParts || path > T.shapePath)
      push(
        'shape-complex',
        2,
        docCell,
        [w.id],
        parts > T.shapeParts ? parts : path,
        `at most ${T.shapeParts} parts and ${T.shapePath} characters of path`,
        `${label(w.id)} has ${parts} parts and ${path} characters of path data.`,
      )
  }

  // A bound alt or label comes from the data.
  const blank = (w: Node, prop: string) =>
    !w.bind?.[prop] &&
    !(typeof w.props?.[prop] === 'string' && w.props[prop].trim())

  // Charts: one finding for a page, which names those that do not accept it, or all of them when each does.
  const chartOf = (w: Node) => {
    const g = w.props?.geometry as
      Partial<Extract<ShapeGeometry, { type: 'chart' }>> | undefined
    return w.kind === 'shape' && g?.type === 'chart' ? g : undefined
  }
  const pushCharts = (
    check: 'chart-label' | 'chart-language',
    found: Node[],
    observed: string,
    expected: string,
    say: (one: boolean, names: string) => string,
  ) => {
    const open = found.filter(w => w.accept?.[check] === undefined)
    const ids = (open.length ? open : found).map(w => w.id)
    if (ids.length)
      push(
        check,
        2,
        docCell,
        ids,
        observed,
        expected,
        say(ids.length === 1, ids.map(label).join(', ')),
      )
  }
  pushCharts(
    'chart-label',
    [...widgets.values()].filter(w => chartOf(w) && blank(w, 'label')),
    'no label',
    'a label that says what the chart shows',
    (one, names) =>
      `${names} ${one ? 'is a chart' : 'are charts'} with no label, so a screen reader does not say what ${one ? 'it shows' : 'they show'}. Where the text beside a chart already says it, write "accept": {"chart-label": "<why>"} on the chart.`,
  )
  // a spark writes no numbers
  const lang = langOf(doc, doc.pages.find(p => p.id === page) ?? {})
  if (!knowsNumbers(lang))
    pushCharts(
      'chart-language',
      [...widgets.values()].filter(w => {
        const g = chartOf(w)
        return g?.chart === 'donut'
          ? g.labels?.some(Boolean)
          : g && g.chart !== 'spark' && g.grid !== false
      }),
      lang,
      'a language whose numbers Culm knows',
      (one, names) =>
        `${names} ${one ? 'writes its' : 'write their'} numbers as English does (21,000 and 33.3%): Culm does not know how "${lang}", the language of the page, writes them.`,
    )

  // Links a screen reader announces with no name: document-only, like the shapes.
  for (const w of widgets.values()) {
    const linked =
      (!!w.props?.link && typeof w.props.link === 'object') || !!w.bind?.link
    const unnamed =
      w.kind === 'image'
        ? linked && blank(w, 'alt')
        : w.kind === 'icon'
          ? linked && blank(w, 'label') && blank(w, 'tip')
          : w.kind === 'button' &&
            w.props?.iconOnly === true &&
            !!w.props.icon &&
            blank(w, 'label')
    if (unnamed)
      push(
        'unnamed-link',
        2,
        docCell,
        [w.id],
        'no name',
        'a name for the link',
        `${label(w.id)} has no name for a screen reader, which says only "link" or "button"${w.kind === 'icon' ? ", or the icon's id" : ''}.`,
      )
  }

  // Text in a script that the font it is set in declares no face for (a `range` in font.json; a face with none is read as latin, as the file is not opened): the browser may then use another font. A node is set in the font it names, else its role's (a heading's, a button's with a label font), else its parent's; a site with system fonts only has none to miss.
  const own = (r: FontRef) =>
    r.startsWith('cat:') || !!heldFont(r, input.fonts)?.font
  if (doc.fonts.some(own)) {
    const { headingFont, bodyFont, labelFont } = doc.look
    const said = new Map<string, string[]>()
    // the styles the stylesheet is written from: a site with none has the defaults, whose title and heading set the heading font
    const pluginColors = input.registry.styles().colors
    const cleanStyles =
      doc.styles === undefined
        ? undefined
        : checkSiteStyles(
            doc.styles,
            pluginColors.length
              ? new Set(pluginColors.map(c => c.id))
              : undefined,
          ).styles
    const styled = { styles: stylesOf({ styles: cleanStyles, look: doc.look }) }
    const targets = triggerTargets(...trees)
    const read = (
      n: Node,
      inherited: FontRef,
      parent: Node | null,
      ctx: { tabs: ReturnType<typeof tabInfo>; inForm: boolean },
    ) => {
      // the font the block is set in: its base layer over its text style, as the compiler merges them, else its label font; a state's font (hover, focus, when) is not
      const base = n.style?.base
      const eff = withTextStyle(
        { ...n, style: base && { base } },
        styled.styles.text,
      ).base
      const set = eff?.font ?? (eff?.label && labelFont ? labelFont : undefined)
      const role = /^h[1-6]$/.test(String(n.props?.level))
        ? headingFont
        : n.kind === 'button' &&
            labelFont &&
            rendersButton(n, { ...ctx, targets })
          ? labelFont
          : inherited
      // code text with no font of its own is set in the system monospace, which is not the site's to cover; its runs' styles are not drawn
      const code = n.kind === 'text' && n.props?.level === 'code'
      const block = set ?? (code ? undefined : role)
      const runs = Array.isArray(n.props?.runs) ? (n.props.runs as Run[]) : []
      // each run in the font that sets it, the rest of the block's text in the block's; adjacent runs in one font are read as one text, so a mark split from its letter still composes, parted by a font change, a line break or a math run (MathML is drawn between them)
      const texts: [string, FontRef | undefined][] = [
        [textOf({ ...n, props: { ...n.props, runs: [] } }), block],
      ]
      let last: [string, FontRef | undefined] | undefined
      for (const r of runs) {
        const f = (!code && r?.style?.font) || block
        if (r?.br || r?.math)
          last = undefined // an empty math run draws nothing between its neighbours
        else if (last && last[1] === f) last[0] += r?.text ?? ''
        else texts.push((last = [r?.text ?? '', f]))
      }
      for (const [t, f] of texts)
        if (f && own(f))
          for (const s of scriptsIn(t))
            if (!refsCover([f], input.fonts, s) && !said.get(s)?.includes(n.id))
              said.set(s, [...(said.get(s) ?? []), n.id])
      const inner = { ...ctx, inForm: ctx.inForm || n.kind === 'form' }
      // children inherit the block's own font, not its runs' or marks'
      const down = base?.font ?? (base?.label && labelFont ? labelFont : role)
      for (const c of n.children ?? []) read(c, down, n, inner)
    }
    for (const t of trees)
      read(t, bodyFont, null, {
        tabs: tabInfo(t, id => (SAFE_ID.test(id) ? domId(id) : undefined)),
        inForm: false,
      })
    for (const [s, ids] of said)
      push(
        'fonts',
        2,
        docCell,
        ids,
        s,
        `a font that declares a face for ${s}`,
        `${ids.length === 1 ? label(ids[0]!) : `${ids.length} blocks`} hold${ids.length === 1 ? 's' : ''} ${s} text, and the font it is set in declares no face (\`range\` in \`font.json\`) for it, so the browser may use another font.`,
      )
  }

  // The design findings of the document. `chrome-as-inserted` waits until the layouts are read.
  const design = docDesign(doc, page, trees, input.registry, label)
  const pushDoc = (h: (typeof design)[number]) =>
    push(
      h.check,
      CLASS[h.check],
      docCell,
      h.nodes,
      h.observed,
      h.expected,
      h.message,
    )
  for (const h of design) if (h.check !== 'chrome-as-inserted') pushDoc(h)

  for (const r of input.refused ?? []) {
    const [cause, fix] = REFUSED[r.reason]!
    const text = r.reason === 'split'
    push(
      'motion-refused',
      2,
      { width: r.width, theme: 'light' },
      [r.id],
      r.by && r.by !== r.id ? `${r.reason} ${r.by}` : r.reason,
      text ? 'text that splits' : 'a shader that paints',
      `${label(r.id)} ${text ? 'is not split, so it does not move' : 'shows its flat background, not its shader'}: ${cause}${r.by && r.by !== r.id ? ` (${label(r.by)})` : ''}.`,
      undefined,
      fix,
    )
  }

  for (const c of contrast) {
    const seen = Math.floor(c.ratio * 10) / 10 // never rounds up to the threshold
    const need = c.large ? T.contrastLarge : T.contrastBody
    if (c.ratio < need)
      push(
        'contrast',
        2,
        { width: c.width, theme: c.scheme },
        [c.id],
        seen,
        `at least ${need}:1`,
        `${label(c.id)} has ${c.said ? `the text "${c.said}"` : 'text'} at ${seen}:1 in the ${c.scheme} scheme${c.sampled ? ' (sampled over a picture or gradient)' : ''}; ${c.large ? 'large' : 'body'} text needs ${need}:1.`,
      )
  }

  // the heading pairs the visual pass reported on desktop
  const byPosition = new Set<string>()
  for (const L of layouts) {
    const on = `on ${L.layout}${state ? ` ${state.words}` : ''}`
    const cell = { width: WIDTH_OF[L.layout], theme }
    const add = (
      check: CheckId,
      nodes: string[],
      observed: number | string,
      expected: string,
      message: string,
      cause?: string,
    ) =>
      push(check, CLASS[check], cell, nodes, observed, expected, message, cause)
    const at = new Map(L.nodes.map(n => [n.id, n]))
    const shown = (id: string) => at.get(id)?.box ?? null
    const shownKids = (id: string) => (kids.get(id) ?? []).filter(k => shown(k))

    const wide = new Set(L.wide.map(x => x.id))
    for (const { id, by, in: layer } of L.wide) {
      if (ancestors(id).some(a => wide.has(a))) continue // the outermost block past the edge is the one to fix
      add(
        'off-screen',
        [id],
        by,
        layer === undefined
          ? `the block ends within the ${L.width} px window`
          : 'the block ends within the layer it is in',
        `${label(id)} is ${px(shown(id)?.w ?? 0)} px wide ${on} (${by} past ${layer === undefined ? 'the screen' : label(layer)}).`,
      )
    }
    if (L.docWidth > L.width)
      add(
        'h-scroll',
        [],
        px(L.docWidth - L.width),
        `the page is at most ${L.width} px wide`,
        `The page is ${px(L.docWidth)} px wide ${on}, ${px(L.docWidth - L.width)} more than the ${L.width} px window, so it scrolls sideways.`,
      )

    for (const n of L.nodes) {
      const parent = info.get(n.id)?.parent
      const p = parent ? at.get(parent) : undefined
      if (!n.box || !p?.box || n.fixedOrSticky || wide.has(n.id)) continue
      // Only what a person can see: the box as every clipping or scrolling ancestor cuts it.
      let x0 = n.box.x
      let x1 = right(n.box)
      for (const a of ancestors(n.id)) {
        const c = at.get(a)
        if (!c?.box || !(c.clip || c.scroll)) continue
        x0 = Math.max(x0, c.box.x)
        x1 = Math.min(x1, right(c.box))
      }
      if (x1 <= x0) continue
      const by = Math.max(p.box.x - x0, x1 - right(p.box))
      // Pulled out by its own margin, as a close button is to line its cross up with an edge, it only stands in the padding of the surface
      // around: nobody sees the edge of a parent that paints none.
      const surface = [parent!, ...ancestors(parent!)].find(a => {
        const c = at.get(a)
        return c && (c.bg || c.clip || c.scroll || c.fixedOrSticky)
      })
      const s = surface === parent ? undefined : at.get(surface ?? '')?.box
      if (
        s &&
        n.pull &&
        p.box.x - n.box.x <= n.pull[0] + 1 &&
        right(n.box) - right(p.box) <= n.pull[1] + 1 &&
        n.box.x >= s.x - 1 &&
        right(n.box) <= right(s) + 1
      )
        continue
      if (by > 1)
        add(
          'overflow',
          [n.id],
          px(by),
          'a block reaches at most 1 px past its parent',
          `${label(n.id)} reaches ${px(by)} px past ${label(parent!)} ${on}.`,
        )
    }

    const empty = (n?: NodeRaw) =>
      !!n?.box && n.box.h > T.emptyBand && !n.visible
    // A section waiting for content: a list, or a block shown only with the site's data, that the page drew nothing for (a fresh site's Awards or Timeline).
    // What depends on an item is left out: a list's rows are measured as the list.
    const byData = (d: Node) =>
      d.repeat
        ? typeof d.repeat.source === 'string' || d.repeat.source.from !== 'item'
        : !!d.showIf && d.showIf.from !== 'item'
    const waiting = (id: string) => {
      let found = false
      const w = widgets.get(sectionOf(id))
      if (w)
        walk(w, d => {
          if (byData(d) && !at.get(d.id)?.box?.h) found = true
        })
      return found
    }
    for (const n of L.nodes) {
      // Only the outermost empty block is named.
      if (!empty(n) || empty(at.get(info.get(n.id)?.parent ?? ''))) continue
      const nothing = `a block taller than ${T.emptyBand} px shows something`
      if (waiting(n.id))
        add(
          'empty-band',
          [n.id],
          px(n.box!.h),
          nothing,
          `${label(n.id)} is ${px(n.box!.h)} px tall ${on} with nothing visible in it (no items yet).`,
          'no items yet',
        )
      else
        add(
          'empty-band',
          [n.id],
          px(n.box!.h),
          nothing,
          `${label(n.id)} is ${px(n.box!.h)} px tall ${on} with nothing visible in it.`,
        )
    }

    if (L.layout === 'phone')
      for (const n of L.nodes) {
        if (n.box && n.tap && (n.tap.w < T.tap || n.tap.h < T.tap))
          add(
            'tap-target',
            [n.id],
            `${floor(n.tap.w)} x ${floor(n.tap.h)}`,
            `at least ${T.tap} x ${T.tap} px`,
            `${label(n.id)} is ${floor(n.tap.w)} x ${floor(n.tap.h)} px ${on}; a tap target needs ${T.tap} x ${T.tap}.`,
          )
      }

    if (L.layout === 'desktop')
      for (const n of L.nodes) {
        if (n.box && n.text && n.text.longest > T.lineChars)
          add(
            'line-length',
            [n.id],
            n.text.longest,
            `at most ${T.lineChars} characters per line`,
            `${label(n.id)} has lines of ${n.text.longest} characters ${on}; about ${T.lineChars} is the most that reads well.`,
          )
      }

    // A front shape over a required text. Only a text has a box here: a shape's `label` is not text.
    for (const [id, w] of widgets) {
      const sb = w.kind === 'shape' ? shown(id) : null
      if (!sb || effectivePlacement(w, flagOf(L.layout)).mode !== 'front')
        continue
      for (const n of L.nodes) {
        const tb = n.box
        if (!tb || !n.text) continue
        if (
          ![n.id, ...ancestors(n.id)].some((a, idx, chain) => {
            const x = widgets.get(a)
            if (!x) return false
            const form = chain
              .slice(idx + 1)
              .map(f => widgets.get(f))
              .find(f => f?.kind === 'form')
            return isRequired(x, form)
          })
        )
          continue
        const mw = Math.min(right(sb), right(tb)) - Math.max(sb.x, tb.x)
        const mh = Math.min(bottom(sb), bottom(tb)) - Math.max(sb.y, tb.y)
        if (mw > 1 && mh > 1)
          add(
            'shape-covers',
            [id, n.id],
            `${px(mw)} x ${px(mh)}`,
            'a front shape does not meet required text',
            `${label(id)} is in front of ${label(n.id)}, required text, by ${px(mw)} x ${px(mh)} px ${on}.`,
          )
      }
    }

    /** What a block draws: each line of its text, and with `textOnly` false each block in it that shows something else. */
    const drawn = (id: string, textOnly: boolean): Box[] => {
      const n = at.get(id)
      if (!n?.box) return []
      const below = shownKids(id)
      const own = n.text
        ? (n.text.rects?.map(([x, y, w, h]) => ({ x, y, w, h })) ?? [n.box])
        : !textOnly && !below.length && n.visible
          ? [n.box]
          : []
      return [...own, ...below.flatMap(k => drawn(k, textOnly))]
    }

    // The edge a line of text starts from: the left on a ltr page, the right on a rtl one.
    const start = (b: Box) => (dir === 'rtl' ? right(b) : b.x)
    // Siblings: overlap, alignment, symmetry and stacked rows.
    for (const [parent, ids] of kids) {
      if (widgets.get(parent)?.kind === 'shape') continue
      // A block with no width or no height paints nothing to line up (an empty menu, say).
      const boxes = ids.flatMap(id =>
        shown(id)?.w && shown(id)?.h
          ? [{ id, box: shown(id)!, raw: at.get(id)! }]
          : [],
      )
      const pBox = shown(parent)
      const layered = (id: string) =>
        at.get(id)!.fixedOrSticky ||
        (widgets.has(id) && floating(widgets.get(id)!, flagOf(L.layout)))
      // Taken out of the flow by its style: over its siblings on purpose, unless its words land on theirs or it hides them.
      const absolute = (id: string) =>
        declOn(id, L.layout).position === 'absolute'
      // A block's box spans the float its words go round, and every column its words run through: what it draws is judged, line by line.
      const columns = declOn(parent, L.layout).textColumns !== undefined
      const floats = (id: string) =>
        (declOn(id, L.layout).float ?? 'none') !== 'none' ||
        (widgets.has(id) && wrapping(widgets.get(id)!, flagOf(L.layout)))
      // Lines go round a float's box: a drop cap set tight has letters taller than that, with nothing drawn there.
      const seen = (x: { id: string; box: Box }, textOnly: boolean) => {
        const all = drawn(x.id, textOnly)
        if (!floats(x.id)) return all
        return all.map(d => {
          const y = Math.max(d.y, x.box.y)
          return { ...d, y, h: Math.min(bottom(d), bottom(x.box)) - y }
        })
      }
      const holds = (root: string, id: string): boolean =>
        root === id || shownKids(root).some(k => holds(k, id))
      const hides = (x: string, y: string) =>
        input.covered?.some(
          v => v.width === L.width && holds(x, v.by) && holds(y, v.id),
        )
      boxes.forEach((a, i) => {
        for (const c of boxes.slice(i + 1)) {
          // a union of a list's rows spans every row, so it meets its siblings' unions without anything overlapping
          if (layered(a.id) || layered(c.id) || a.raw.merged || c.raw.merged)
            continue
          const w =
            Math.min(right(a.box), right(c.box)) - Math.max(a.box.x, c.box.x)
          const h =
            Math.min(bottom(a.box), bottom(c.box)) - Math.max(a.box.y, c.box.y)
          if (!(w > 1 && h > 1)) continue
          const over = absolute(a.id) || absolute(c.id)
          if (over || columns || floats(a.id) || floats(c.id)) {
            const mine = seen(a, over)
            const theirs = seen(c, over)
            if (
              !(over && (hides(a.id, c.id) || hides(c.id, a.id))) &&
              !mine.some(x =>
                theirs.some(
                  y =>
                    Math.min(right(x), right(y)) - Math.max(x.x, y.x) > 1 &&
                    Math.min(bottom(x), bottom(y)) - Math.max(x.y, y.y) >
                      (over ? T.textOver * Math.min(x.h, y.h) : 1),
                ),
              )
            )
              continue
          }
          add(
            'overlap',
            [a.id, c.id],
            `${px(w)} x ${px(h)}`,
            'sibling blocks overlap by at most 1 px in each direction, unless layered or fixed',
            `${label(a.id)} and ${label(c.id)} overlap by ${px(w)} x ${px(h)} px ${on}.`,
          )
        }
      })
      if (!pBox || !boxes.length) continue
      const stacked = boxes.every((a, i) =>
        boxes.slice(i + 1).every(c => !besideV(a.box, c.box)),
      )
      if (stacked) {
        const margins = boxes.map(k => ({
          ...k,
          l: k.box.x - pBox.x,
          r: right(pBox) - right(k.box),
        }))
        const centred = (m: { id: string }) => centredOn(m.id, parent, L.layout)
        for (const m of margins) {
          if (centred(m) && Math.abs(m.l - m.r) > T.symmetry)
            add(
              'symmetry',
              [m.id],
              px(Math.abs(m.l - m.r)),
              `margins within ${T.symmetry} px of each other`,
              `${label(m.id)} is centred with margins ${px(m.l)} and ${px(m.r)} px ${on}.`,
            )
        }
        const lefts = margins.filter(m => !centred(m))
        if (parent !== root.id && lefts.length > 1) {
          const count = new Map<number, number>()
          for (const m of lefts)
            count.set(px(start(m.box)), (count.get(px(start(m.box))) ?? 0) + 1)
          const edge = [...count].reduce((best, e) =>
            e[1] > best[1] ? e : best,
          )[0]
          const ref = lefts.find(m => px(start(m.box)) === edge)!
          const off = lefts.filter(m => Math.abs(start(m.box) - edge) > T.align)
          if (off.length)
            add(
              'alignment',
              [ref.id, ...off.map(m => m.id)],
              px(Math.max(...off.map(m => Math.abs(start(m.box) - edge)))),
              `${dir === 'rtl' ? 'right' : 'left'} edges within ${T.align} px of the usual edge (${edge} px)`,
              `In ${label(parent)} ${on}, ${off.map(m => `${label(m.id)} starts at ${px(start(m.box))} px`).join(', ')} while ${label(ref.id)} starts at ${edge} px.`,
            )
        }
      } else {
        // A row of equal items (same kind and name) should have equal widths.
        const same = boxes.filter(
          k =>
            info.get(k.id)?.kind === info.get(boxes[0].id)?.kind &&
            info.get(k.id)?.name === info.get(boxes[0].id)?.name,
        )
        const ws = same.map(k => k.box.w)
        if (
          same.length === boxes.length &&
          boxes.length > 1 &&
          Math.max(...ws) - Math.min(...ws) > T.symmetry
        )
          add(
            'symmetry',
            same.map(k => k.id),
            px(Math.max(...ws) - Math.min(...ws)),
            `widths within ${T.symmetry} px of each other`,
            `The ${same.length} "${info.get(same[0].id)!.name}" items in ${label(parent)} are ${px(Math.min(...ws))} to ${px(Math.max(...ws))} px wide ${on}.`,
          )
      }
      if (
        L.layout === 'desktop' &&
        info.get(parent)?.kind === 'row' &&
        boxes.length > 1 &&
        boxes.every(k => k.box.w >= pBox.w - T.align)
      )
        add(
          'stacked-row',
          [parent],
          boxes.length,
          'the blocks of a row do not each take its full width',
          `${label(parent)} has ${boxes.length} blocks that each take its full width ${on}, so it reads as a column.`,
        )
    }

    // Top-level sections: rhythm and the main column, read from each section's content, not its full-width outer box.
    // The main column: 1120 px, or the page area when that is narrower (a tablet, a phone, a page beside a side header).
    const column = Math.min(T.column, shown(root.id)?.w ?? L.width)
    const contentOf = (id: string) => {
      // Down through transparent wrappers wider than the main column with one child to the first box that is not, or a branch.
      let n = at.get(id)!
      for (
        let k = shownKids(n.id);
        n.bg === null &&
        !n.clip &&
        n.box!.w > column + T.align &&
        k.length === 1;
        k = shownKids(n.id)
      )
        n = at.get(k[0])!
      // Full-bleed: the section paints a background or clips at full width.
      return { box: n.box!, bleed: n.bg !== null || n.clip }
    }
    const inkOf = (id: string): Box | null => {
      // The visible content: leaves that show something and blocks that paint a background, without their padding around it.
      const k = shownKids(id)
      const n = at.get(id)!
      if (n.bg !== null || (!k.length && n.visible)) return n.box
      return k.map(inkOf).reduce<Box | null>(
        (u, b) =>
          !b
            ? u
            : !u
              ? b
              : {
                  x: Math.min(u.x, b.x),
                  y: Math.min(u.y, b.y),
                  w: Math.max(right(u), right(b)) - Math.min(u.x, b.x),
                  h: Math.max(bottom(u), bottom(b)) - Math.min(u.y, b.y),
                },
        null,
      )
    }
    // A see-through full-width column holding several blocks is only a wrapper: the blocks in it are the page's sections.
    const flat = (id: string): string[] => {
      const n = at.get(id)
      const k = shownKids(id)
      return n?.box &&
        widgets.get(id)?.kind === 'column' &&
        n.bg === null &&
        !n.clip &&
        n.box.w > column + T.align &&
        k.length > 1
        ? k.flatMap(flat)
        : [id]
    }
    const secs = sections
      .flatMap(flat)
      .filter(id => shown(id))
      .map(id => ({ id, ...contentOf(id), ink: inkOf(id) }))
      .sort((a, c) => shown(a.id)!.y - shown(c.id)!.y)
    const inked = secs.filter(s => s.ink)
    const gaps = inked
      .slice(1)
      .map((c, i) => ({ a: inked[i], c, g: c.ink!.y - bottom(inked[i].ink!) }))
      .filter(x => x.g >= 0 && !x.a.bleed && !x.c.bleed)
    const usual = usualGap(gaps.map(x => x.g))
    if (usual !== null) {
      for (const { a, c, g } of gaps) {
        if (Math.abs(g - usual) > T.rhythm * usual)
          add(
            'rhythm',
            [a.id, c.id],
            px(g),
            `within ${T.rhythm * 100}% of the usual gap (${px(usual)} px)`,
            `The gap between ${label(a.id)} and ${label(c.id)} is ${px(g)} px ${on}; the others are about ${px(usual)} px.`,
          )
      }
    }
    for (const s of secs) {
      // A section that shows nothing has no column to judge.
      if (!s.bleed && s.ink && Math.abs(s.box.w - column) > T.align)
        add(
          'column',
          [s.id],
          px(s.box.w),
          `${px(column)} px, within ${T.align} px`,
          `${label(s.id)} has content ${px(s.box.w)} px wide ${on}; the page's main column is ${px(column)} px.`,
        )
    }

    // Text ink: the union of the boxes of a block and its descendants that carry text or are images. `inkOf` takes a whole painted block.
    const union = (u: Box | null, b: Box | null): Box | null =>
      !b
        ? u
        : !u
          ? b
          : {
              x: Math.min(u.x, b.x),
              y: Math.min(u.y, b.y),
              w: Math.max(right(u), right(b)) - Math.min(u.x, b.x),
              h: Math.max(bottom(u), bottom(b)) - Math.min(u.y, b.y),
            }
    // `edge` reads where content starts: a picture that touches a side of the window bleeds, and starts nothing.
    // `marks` also counts a shape or icon, so a logo before the brand starts the header's ink.
    // A window-wide band or a floating block is decoration, not a mark.
    const textInk = (id: string, edge = false, marks = false): Box | null => {
      const n = at.get(id)
      const kind = info.get(id)?.kind
      const w = widgets.get(id)
      // a floating block takes what it holds with it: no mark below it counts either
      const floats = !!w && floating(w, flagOf(L.layout))
      const mark =
        marks &&
        (kind === 'shape' || kind === 'icon') &&
        !floats &&
        (n?.box?.w ?? 0) < L.width
      const picture =
        kind === 'image' &&
        !!n?.box &&
        (!edge || (!floats && n.box.x > 1 && right(n.box) < L.width - 1))
      let own = n?.box && (n.text || picture || mark) ? n.box : null
      // A button's ink is its label and padding, however far it is stretched: fixing stretched-button must not change what hero-bare reads.
      // The label is its letters as drawn: an estimate from its length is off by the font's width, enough to make a centred header look off centre.
      if (own && info.get(id)?.kind === 'button') {
        const t = n?.text
        const label =
          t?.x0 !== undefined && t.x1 !== undefined
            ? t.x1 - t.x0
            : String(widgets.get(id)?.props?.label ?? '').length *
              T.charEm *
              (t?.size ?? 16)
        const w = Math.min(own.w, label + own.h)
        own = { ...own, w, x: dir === 'rtl' ? right(own) - w : own.x }
      }
      const ink = (kids.get(id) ?? []).reduce<Box | null>(
        (u, k) => union(u, textInk(k, edge, marks && !floats)),
        own,
      )
      // a scrolling block shows only what is inside its box
      const c = n?.scroll ? n.box : null
      if (!ink || !c) return ink
      const x = Math.max(ink.x, c.x)
      const y = Math.max(ink.y, c.y)
      const x1 = Math.min(right(ink), right(c))
      const y1 = Math.min(bottom(ink), bottom(c))
      return x1 > x && y1 > y ? { x, y, w: x1 - x, h: y1 - y } : null
    }
    const area = (b: Box) => b.w * b.h
    /** Where a block's content starts as the eye reads it: `textInk`, or the painted card around it when that stands inside the window. */
    const cardInk = (id: string, marks = false): Box | null => {
      const n = at.get(id)
      const w = widgets.get(id)
      if (!n?.box || (w && floating(w, flagOf(L.layout)))) return null
      const card =
        (n.bg !== null || !!declOn(id, L.layout).border) &&
        n.box.x > 1 &&
        right(n.box) < L.width - 1
      if (card) return n.box
      const below = shownKids(id)
      return below.length
        ? below.reduce<Box | null>((u, k) => union(u, cardInk(k, marks)), null)
        : textInk(id, true, marks)
    }
    /** Whether a motion on a block, one around it or one it holds moves something sideways. */
    const slides = (id: string) =>
      [id, ...ancestors(id), ...(kids.get(id) ?? [])].some(x =>
        /"(xP(x|ercent)|along)"/.test(
          JSON.stringify(widgets.get(x)?.motion ?? ''),
        ),
      )
    /** The words of a block, less a run of blocks that a visitor sees go by: one that scrolls (a rail), or that a block clips and a motion moves (a marquee). */
    const gutterInk = (
      id: string,
      inScroll = false,
      inClip = false,
      top = true,
    ): Box | null => {
      const n = at.get(id)
      if (!n?.box) return null
      const cuts = !!n.scroll || (n.clip && slides(id))
      const ink = shownKids(id).reduce<Box | null>(
        (u, k) =>
          union(
            u,
            gutterInk(k, inScroll || !!n.scroll, inClip || n.clip, false),
          ),
        n.text ? n.box : null,
      )
      if (!ink) return null
      const past = (x0: number, x1: number) =>
        ink.x < x0 - 1 || right(ink) > x1 + 1
      return (!top && cuts && past(n.box.x, right(n.box))) ||
        ((inScroll || (inClip && slides(id))) &&
          rowOn(id, L.layout) &&
          past(0, L.width))
        ? null
        : ink
    }

    // Use rendered siblings, not just a row's declared direction. A nested
    // heading can be constrained by a grandparent; report the editable row.
    if (L.layout === 'phone')
      for (const n of L.nodes) {
        if (!n.box || !n.text || n.merged) continue
        const node = widgets.get(n.id)
        const button =
          node?.kind === 'button' &&
          typeof node.props?.label === 'string' &&
          node.props.label.length <= 48 &&
          n.text.lines >= 3
        const heading =
          node?.kind === 'text' &&
          /^h[12]$/.test(n.tag) &&
          n.text.lines >= 2 &&
          !((node.props?.runs ?? []) as Run[]).some(
            r => r.br || r.text?.includes('\n'),
          )
        if (!button && !heading) continue
        let child = n.id
        for (const parent of ancestors(n.id)) {
          const container = widgets.get(parent),
            p = shown(parent),
            c = shown(child)
          const siblings = shownKids(parent).filter(id => id !== child)
          if (
            container?.props?.as === 'nav' ||
            container?.props?.as === 'breadcrumb'
          )
            break
          if (
            p &&
            c &&
            (container?.kind === 'row' || container?.kind === 'grid') &&
            n.box.w < p.w * 0.72 &&
            siblings.some(id => {
              const s = at.get(id),
                box = s?.box
              if (
                !box ||
                !besideV(c, box) ||
                !(right(c) <= box.x + 1 || right(box) <= c.x + 1)
              )
                return false
              if (button) return true
              const w = widgets.get(id)
              return (
                w?.kind === 'text' &&
                !!s?.text &&
                s.text.size <= 18 &&
                !/\d{1,2}:\d{2}/.test(
                  ((w.props?.runs ?? []) as Run[])
                    .map(r => r.text ?? '')
                    .join(''),
                )
              )
            })
          ) {
            const edit =
              container.kind === 'grid'
                ? { props: { phoneCols: 1 } }
                : { phone: { direction: 'column', align: 'start' } }
            push(
              'crowded-phone-row',
              2,
              cell,
              [n.id, parent],
              px(n.box.w),
              'enough room for the phone label or heading',
              `At ${L.width}px ${label(n.id)} is ${px(n.box.w)}px wide and wraps to ${n.text.lines} lines beside another item in ${label(parent)}.`,
              parent,
              `Stack the constraining parent on phone: ${JSON.stringify({ op: 'update', id: parent, ...edit })}`,
            )
            break
          }
          child = parent
        }
      }

    // Buttons stretched across their parent, at desktop and tablet.
    if (L.layout !== 'phone')
      for (const n of L.nodes) {
        const parent = info.get(n.id)?.parent
        const p = parent ? shown(parent) : null
        if (!n.tap || !n.box || !p || info.get(n.id)?.kind !== 'button')
          continue
        if (
          ancestors(n.id).some(
            a =>
              info.get(a)?.kind === 'form' ||
              // a row of a menu fills its column, also where the side header folds to a bar
              widgets.get(a)?.style?.base?.side !== undefined,
          )
        )
          continue
        const chars = String(widgets.get(n.id)?.props?.label ?? '').length
        const label2 = T.stretchLabel * chars * T.charEm * (n.text?.size ?? 16)
        if (
          n.tap.w >= T.stretchShare * p.w &&
          n.tap.w >= Math.max(T.stretchMin, label2)
        )
          add(
            'stretched-button',
            [n.id],
            px(n.tap.w),
            `a button narrower than ${T.stretchShare * 100}% of its parent, or than ${px(Math.max(T.stretchMin, label2))} px`,
            `${label(n.id)} is ${px(n.tap.w)} px wide ${on} for a ${chars}-character label, across its parent.`,
          )
      }

    // A word split across two lines.
    for (const n of L.nodes)
      if (n.box && n.text?.broken)
        add(
          'broken-word',
          [n.id],
          'split',
          'every word on one line',
          `${label(n.id)} has a word split across two lines ${on}.`,
        )

    // A shape's labels, at the size and in the frame the page draws them.
    const least = Math.min(T.labelPx, doc.styles?.textRange?.min ?? T.labelPx)
    for (const n of L.nodes) {
      if (!n.box) continue
      if (n.smallLabel && n.smallLabel.size < least)
        add(
          'small-label',
          [n.id],
          n.smallLabel.size,
          `a label drawn at ${least} px or more`,
          `${label(n.id)} draws its label "${n.smallLabel.said}" at ${n.smallLabel.size} px ${on}: a drawing's labels shrink with it.`,
        )
      if (n.cutLabel)
        add(
          'cut-label',
          [n.id],
          n.cutLabel.by,
          'every label inside its drawing',
          `${label(n.id)} cuts ${n.cutLabel.by} px off its label "${n.cutLabel.said}" ${on}, at the side of its view.`,
        )
      if (n.cut)
        add(
          'cut-layer',
          [n.id],
          n.cut,
          'the words of a layer inside the block that clips it',
          `${label(n.id)} is in a layer placed over the page, and ${n.cut} px of its words are cut off ${on} by a block that clips.`,
        )
    }

    // A pinned row runs past its block, and the block lets nobody scroll it when motion is off.
    const runsSideways = (id: string) =>
      [id, ...ancestors(id)].some(x => {
        const w = widgets.get(x)
        return (
          w &&
          stepMotions(w).some(
            m => m.pinPx && /"(xP(x|ercent)|along)"/.test(JSON.stringify(m)),
          )
        )
      })
    const past = (id: string, b: Box): boolean =>
      (kids.get(id) ?? []).some(k => {
        const box = at.get(k)?.visible && at.get(k)!.box
        return (
          (!!box &&
            box.w > 0 &&
            (box.x >= right(b) - 1 || right(box) <= b.x + 1)) ||
          past(k, b)
        )
      })
    for (const n of L.nodes)
      if (
        n.box &&
        n.clip &&
        !n.scroll &&
        runsSideways(n.id) &&
        past(n.id, n.box)
      )
        add(
          'pinned-clip',
          [n.id],
          'overflow clip',
          'a row a visitor can scroll when motion is off',
          `Without motion, what ${label(n.id)} holds past its side cannot be reached ${on}: a pinned scene moves it into view, and its overflow is clip.`,
        )

    // Headings that end on a lone word.
    for (const n of L.nodes) {
      if (!n.box || !n.text || !/^h[12]$/.test(n.tag) || n.text.lines < 2)
        continue
      const runs = (widgets.get(n.id)?.props?.runs ?? []) as Run[]
      const said = runs
        .map(r => r.text ?? '')
        .join('')
        .replace(/\s+/g, ' ')
      // a word that fills half of the longest line is a line of its own, not a leftover
      const lone =
        n.text.last < T.loneShare * n.text.longest &&
        !runs.some(r => r.bind) &&
        !said.slice(-n.text.last).trim().includes(' ')
      // two or three words the browser has balanced already have no better break
      if (
        declOn(n.id, L.layout).balance === true &&
        said.trim().split(' ').length <= 3
      )
        continue
      if (n.text.last < T.orphanShare * n.text.longest || lone)
        add(
          'orphan-heading',
          [n.id],
          n.text.last,
          `a last line of at least ${T.orphanShare * 100}% of the longest, and more than one word`,
          `${label(n.id)} ends on a last line of ${n.text.last} characters (longest line ${n.text.longest}) ${on}.`,
        )
    }

    // The header and the footer start where the sections' text starts.
    if (L.layout !== 'phone') {
      const usualOf = (inkIn: (id: string) => Box | null) => {
        const count = new Map<number, number>()
        for (const s of secs) {
          const ink = inkIn(s.id)
          if (ink)
            count.set(px(start(ink)), (count.get(px(start(ink))) ?? 0) + 1)
        }
        return [...count].reduce<[number, number] | null>(
          (best, e) => (!best || e[1] > best[1] ? e : best),
          null,
        )
      }
      const usualEdge = usualOf(id => textInk(id, true))
      const usualCard = usualOf(id => cardInk(id))
      if (usualEdge && usualEdge[1] >= 2)
        for (const id of [doc.header?.id, doc.footer?.id]) {
          const ink = id ? textInk(id, true, true) : null
          if (!id || !ink) continue
          const at0 = start(ink)
          // Centred on purpose: equal margins, and the text starts inside the sections' edge (a full-width bar that starts outside it is not centred).
          const inside =
            dir === 'rtl'
              ? at0 <= usualEdge[0] + T.align
              : at0 >= usualEdge[0] - T.align
          if (inside && Math.abs(ink.x - (L.width - right(ink))) <= T.symmetry)
            continue
          const card = cardInk(id, true)
          const lined = [usualEdge, usualCard].some(
            e =>
              !!e &&
              e[1] >= 2 &&
              [ink, card].some(
                b => !!b && Math.abs(start(b) - e[0]) <= T.align,
              ),
          )
          if (!lined)
            add(
              'header-edge',
              [id],
              px(at0),
              `its text starts within ${T.align} px of the sections' (${usualEdge[0]} px)`,
              `${label(id)} has its text start at ${px(at0)} px ${on} while the page's sections start at ${usualEdge[0]} px.`,
            )
        }
    }

    if (L.layout !== 'desktop') continue

    // The hero: its text and nothing beside it.
    const hero = secs[0]
    const inside = (id: string): string[] =>
      (kids.get(id) ?? []).flatMap(k => [k, ...inside(k)])
    const heroNodes = hero ? inside(hero.id) : []
    const heroInk = hero ? textInk(hero.id) : null
    if (
      hero &&
      heroInk &&
      L.nodes.some(n => n.tag === 'h1' && n.box && heroNodes.includes(n.id)) &&
      // a sign-in or sign-up page is a form, not a hero
      !heroNodes.some(id => widgets.get(id)?.kind === 'form' && shown(id))
    ) {
      const sbox = shown(hero.id)!
      const visual = heroNodes.some(id => {
        const v = shown(id)
        const w0 = widgets.get(id)
        if (!v || !w0) return false
        const k = w0.kind as string
        if (!['image', 'video', 'embed', 'shape'].includes(k)) return false
        const pBox = shown(info.get(id)?.parent ?? '')
        if (
          k === 'shape' &&
          effectivePlacement(w0, flagOf(L.layout)).mode === 'behind' &&
          (w0.props?.geometry as { type?: string } | undefined)?.type !==
            'group' &&
          !(Array.isArray(w0.props?.marks) && w0.props.marks.length) &&
          pBox &&
          area(v) >= T.coverShare * area(pBox)
        )
          return false
        if (area(v) < T.visualArea * area(sbox)) return false
        const overlap = Math.max(
          0,
          Math.min(right(v), right(heroInk)) - Math.max(v.x, heroInk.x),
        )
        return v.w - overlap >= T.heroOut * column
      })
      const share = heroInk.w / column
      if (
        share < T.heroInk &&
        !visual &&
        !(declOn(hero.id, 'desktop') as { bgImage?: unknown }).bgImage
      )
        add(
          'hero-bare',
          [hero.id],
          `${Math.round(share * 100)}%`,
          `the hero's text fills ${T.heroInk * 100}% of the column, or a visual sits beside it`,
          `${label(hero.id)} has its text in ${Math.round(share * 100)}% of the ${px(column)} px column ${on} and nothing on the rest of its width.`,
        )
    }

    // A full-bleed section whose text runs near the window edge.
    for (const s of secs) {
      const ends = [s.box.x <= 1, right(s.box) >= L.width - 1]
      const ink =
        s.bleed && s.box.w > column + T.align && ends.includes(true)
          ? gutterInk(s.id)
          : null
      if (!ink) continue
      const gutter = Math.min(
        ends[0] ? ink.x : Infinity,
        ends[1] ? L.width - right(ink) : Infinity,
      )
      // a narrower gutter the header keeps too is the site's own
      const head = doc.header ? textInk(doc.header.id, true, true) : null
      const shared =
        gutter >= T.sharedGutter &&
        !!head &&
        Math.abs(Math.min(head.x, L.width - right(head)) - gutter) <= T.align
      // in whole pixels, as the message says it: 55.9 is not under 56
      if (Math.round(gutter) < T.gutter && !shared)
        add(
          'bleed-gutter',
          [s.id],
          px(gutter),
          `text at least ${T.gutter} px from the window edge`,
          `${label(s.id)} paints to the window edge and its text is ${px(gutter)} px from it ${on}.`,
        )
    }

    // A page of one column.
    const pageIds = new Set([root.id, ...inside(root.id)])
    const texts = L.nodes.filter(n => n.box && n.text && pageIds.has(n.id))
    const inkArea = texts.reduce((a, n) => a + area(n.box!), 0)
    const longs = texts
      .filter(n => n.tag === 'p' && n.text!.lines >= 3)
      .reduce((a, n) => a + area(n.box!), 0)
    const counted = (pid: string) =>
      shownKids(pid).filter(
        k =>
          shown(k)!.w &&
          shown(k)!.h &&
          // a shape in the flow counts as a block beside text once it is big enough to be a visual, not a bar
          (info.get(k)?.kind !== 'shape' ||
            area(shown(k)!) >=
              T.visualArea * area(shown(sectionOf(k)) ?? shown(k)!)) &&
          // a sticky block still has its place beside the others
          (!at.get(k)!.fixedOrSticky ||
            declOn(k, L.layout).position === 'sticky') &&
          !(widgets.has(k) && floating(widgets.get(k)!, flagOf(L.layout))),
      )
    const sideBySide = [...pageIds].some(pid => {
      const k = counted(pid)
      const pw = widgets.get(pid)
      if (
        k.length < 2 ||
        info.get(pid)?.kind === 'menu' ||
        (pw?.kind === 'row' &&
          ['nav', 'breadcrumb'].includes(String(pw.props?.as))) ||
        k.every(c => info.get(c)?.kind === 'button')
      )
        return false
      return k.some((a, i) =>
        k.slice(i + 1).some(c => {
          const x = shown(a)!
          const y = shown(c)!
          return (
            besideV(x, y) &&
            Math.min(right(x), right(y)) - Math.max(x.x, y.x) <= 1
          )
        }),
      )
    })
    if (
      secs.length >= 2 &&
      !sideBySide &&
      !(inkArea && longs >= T.longForm * inkArea)
    )
      add(
        'all-stacked',
        [root.id],
        secs.length,
        'one section with two blocks side by side',
        `All ${secs.length} sections of the page are one column ${on}; no two blocks sit side by side.`,
      )

    // Headings in reading order on desktop.
    const heads = L.nodes
      .filter(n => n.box && /^h[1-6]$/.test(n.tag))
      .sort(
        (a, c) =>
          a.box!.y - c.box!.y ||
          (dir === 'rtl' ? start(c.box!) - start(a.box!) : a.box!.x - c.box!.x),
      )
    heads.forEach((h, i) => {
      const prev = heads[i - 1]
      if (prev && Number(h.tag[1]) > Number(prev.tag[1]) + 1) {
        if (L.layout === 'desktop') byPosition.add(`${prev.id},${h.id}`)
        add(
          'heading-order',
          [prev.id, h.id],
          `${prev.tag} then ${h.tag}`,
          'a heading is at most one level below the one before it',
          `${label(h.id)} is an ${h.tag} right after the ${prev.tag} ${label(prev.id)}; a level is skipped.`,
        )
      }
    })
    const h1 = heads.filter(h => h.tag === 'h1')
    if (h1.length > 1)
      add(
        'heading-order',
        h1.map(h => h.id),
        h1.length,
        'one h1 on the page',
        `The page has ${h1.length} h1 headings; it should have one.`,
      )
    heads.forEach((h, i) => {
      const prev = heads[i - 1]
      const said = words(widgets.get(h.id)?.props?.runs)
      if (prev && said && said === words(widgets.get(prev.id)?.props?.runs))
        add(
          'duplicate-heading',
          [prev.id, h.id],
          said,
          'consecutive headings say different words',
          `${label(prev.id)} and ${label(h.id)} say the same words one after another.`,
        )
    })
    // A heading and the block after it on desktop should stay together on phone.
    if (layouts.some(x => x.layout === 'phone'))
      for (const h of heads) {
        const n = info.get(h.id)
        const sibs = n?.parent
          ? kids.get(n.parent)!.map(id => info.get(id)!)
          : []
        const next = (l: Layout) =>
          n?.order[l] == null
            ? undefined
            : sibs.find(s => s.order[l] === n.order[l]! + 1)
        const content = next('desktop')
        if (
          content &&
          content.order.phone !== null &&
          n!.order.phone !== null &&
          next('phone')?.id !== content.id
        )
          push(
            'phone-order',
            3,
            { width: WIDTH_OF.phone, theme },
            [h.id, content.id],
            next('phone')?.id ?? 'none',
            `the block after the heading on desktop (${content.id}) follows it on phone`,
            `On phone, ${label(h.id)} no longer comes right before ${label(content.id)} as it does on desktop.`,
          )
      }
  }
  // Headings in document order (the order a screen reader reads: header, page, footer; a dialog or popover is its own outline), once, on desktop.
  if (layouts.some(x => x.layout === 'desktop')) {
    const read: Node[] = []
    const collect = (w: Node) => {
      if (!shownAtLayout(w, 'desktop') || w.props?.layer !== undefined) return
      if (
        w.kind === 'text' &&
        /^h[1-6]$/.test(String(w.props?.level)) &&
        !droppedSampleText(w)
      )
        read.push(w)
      orderedChildren(w).forEach(collect)
    }
    // header, page, footer in document order; with no header the list is [page, footer] and needs no reordering
    for (const t of known && doc.header
      ? [trees[1], trees[0], trees[2]]
      : trees)
      if (t) collect(t)
    read.forEach((h, i) => {
      const prev = read[i - 1]
      const [a, b] = [prev, h].map(x => String(x?.props?.level))
      if (
        prev &&
        Number(b[1]) > Number(a[1]) + 1 &&
        !byPosition.has(`${prev.id},${h.id}`)
      )
        push(
          'heading-order',
          CLASS['heading-order'],
          { width: WIDTH_OF.desktop, theme },
          [prev.id, h.id],
          `${a} then ${b} in page order`,
          'a heading is at most one level below the one before it',
          `${label(h.id)} is an ${b} right after the ${a} ${label(prev.id)} in page order; a level is skipped.`,
        )
    })
  }
  // The overlap rule: a header or footer that fails header-edge is told about that, not also that it is as inserted.
  for (const h of design)
    if (
      h.check === 'chrome-as-inserted' &&
      !out.some(f => f.check === 'header-edge' && f.nodes[0] === h.nodes[0])
    )
      pushDoc(h)
  pluginChecks(input, trees, out, push)
  allowByPlugin(out, trees, input.registry)
  for (const f of out) {
    const why = acceptedBy(f, widgets)
    if (why !== undefined) f.accepted = why
  }
  return out
}

const shortText = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.length <= max

/**
 * Runs each plug-in's `checks` and pushes the hits that survive: its rule is declared, its nodes are ids of the trees (at most 50), its width is one
 * the profile measures, its theme is light or dark, `observed` is a finite number or short text. `message` and `expected` are cut, not refused.
 * A plug-in that throws (in `checks` or in a hit's getter) or returns no list loses its hits, and `onPluginError` hears of it; the others still run.
 * Only the first MEASURE_HITS_MAX hits that survive are kept, and a longer list is reported too.
 */
function pluginChecks(input: Input, trees: Node[], out: Finding[], push: Push) {
  const { registry, doc, page, dir } = input
  const measures = input.state ? [] : registry.measures()
  if (!measures.length) return
  const ids = new Set<string>()
  for (const t of trees) walk(t, n => ids.add(n.id))
  const widths = Object.values(WIDTH_OF)
  // the styled document, so a plug-in's own colour ids resolve as they do for core's design checks
  const styled = withPluginStyles(doc, registry)
  // core's findings only: one plug-in does not see another's
  const found = out.map(({ check, nodes, width, theme, class: cls }) => ({
    check,
    nodes: [...nodes],
    width,
    theme,
    class: cls,
  }))
  for (const { plugin, namespace, measure } of measures) {
    // kept apart and pushed only when every hit was read: a getter that throws loses the plug-in's hits, as a throwing checks does
    const kept: Parameters<Push>[] = []
    let valid = 0
    try {
      const hits: unknown = measure.checks({
        page,
        dir,
        doc: structuredClone(doc),
        trees: structuredClone(trees),
        look: structuredClone(doc.look),
        colour: (c: Color, theme) =>
          theme === 'light' || theme === 'dark'
            ? resolveColour(c, styled, theme)
            : null,
        probe: input.pluginProbe?.[plugin] ?? [],
        found: structuredClone(found),
      })
      if (!Array.isArray(hits)) {
        input.onPluginError?.(
          plugin,
          'its checks did not return a list.',
          namespace,
        )
        continue
      }
      for (const h of hits as unknown[]) {
        if (typeof h !== 'object' || h === null) continue
        const { rule, nodes, width, theme, observed, expected, message } =
          h as Record<string, unknown>
        const declared =
          typeof rule === 'string' && Object.hasOwn(measure.rules, rule)
            ? measure.rules[rule]
            : undefined
        if (!declared) continue
        if (
          !Array.isArray(nodes) ||
          nodes.length > 50 ||
          !nodes.every(n => typeof n === 'string' && ids.has(n))
        )
          continue
        const w = width === undefined ? WIDTH_OF.desktop : width
        if (typeof w !== 'number' || !widths.includes(w)) continue
        const t = theme === undefined ? (input.theme ?? 'light') : theme
        if (t !== 'light' && t !== 'dark') continue
        if (
          !(typeof observed === 'number'
            ? Number.isFinite(observed)
            : shortText(observed, 200)) ||
          typeof expected !== 'string' ||
          typeof message !== 'string'
        )
          continue
        if (valid++ < MEASURE_HITS_MAX)
          kept.push([
            `${namespace}.${rule as string}`,
            declared.class,
            { width: w, theme: t },
            [...(nodes as string[])],
            observed as number | string,
            expected.slice(0, 200),
            message.slice(0, 500),
            undefined,
            declared.fix,
          ])
      }
    } catch (e) {
      input.onPluginError?.(
        plugin,
        (e instanceof Error ? e.message : String(e)).slice(0, 500),
        namespace,
      )
      continue
    }
    // the count is of hits that passed, so entries core drops do not use up the cap
    if (valid > MEASURE_HITS_MAX)
      input.onPluginError?.(
        plugin,
        `its checks returned ${valid} hits; only the first ${MEASURE_HITS_MAX} were kept.`,
        namespace,
      )
    for (const k of kept) push(...k)
  }
}

/** The checks about one block against another: either of the two may accept it. Every other finding needs the word of each block it names. */
const BETWEEN = ['overlap', 'shape-covers', 'crowded-phone-row']

/** The reason the blocks of a finding give for keeping it. None for a check no node may accept, nor for text under 3:1 or a target under 24 px, which some visitors cannot use. */
function acceptedBy(f: Finding, nodes: ReadonlyMap<string, Node>) {
  if (Object.hasOwn(NEVER_ACCEPTED, f.check) || !meetsFloor(f)) return undefined
  const said = f.nodes.map(id => nodes.get(id)?.accept?.[f.check as CheckId])
  if (!BETWEEN.includes(f.check) && said.includes(undefined)) return undefined
  return said.find(x => x !== undefined)
}

/**
 * Marks the findings a plug-in allows: every node the finding names lies in a block of the same plug-in (below the nearest node with an
 * origin), its `rule` and `part` match an entry of `registry.allowed` for that node's block, and each block's root is still as inserted.
 * Class 1 never. Two floors: a `contrast` finding is allowed only at 3:1 or more, a `tap-target` one only when its
 * smaller side is 24 px or more (WCAG 2.2 AA) unless the entry that covers it sets a lower `floor` (16 to 24), so a site edit that makes the text or the target worse than the plug-in drew it is a finding.
 */
function allowByPlugin(out: Finding[], trees: Node[], registry: Registry) {
  const rootOf = new Map<string, Node>()
  const parentOf = new Map<Node, Node>()
  const mark = (n: Node, r?: Node, p?: Node) => {
    const root = n.origin ? n : r
    if (root) rootOf.set(n.id, root)
    if (n.origin && p) parentOf.set(n, p)
    for (const c of n.children ?? []) mark(c, root, n)
  }
  // the roots are siblings, as `unrolledTrees` makes them
  const shell = shellOf(trees)
  for (const t of trees) mark(t, undefined, shell)
  const asIs = new Map<Node, boolean>()
  const covered = (id: string, f: Finding) => {
    const root = rootOf.get(id)
    const block = root?.origin?.block
    const by = block && registry.pluginOf(block)
    if (!root || !by) return undefined
    const hit = registry
      .allowed(block)
      .some(
        a =>
          a.rule === f.check &&
          (a.part === undefined ||
            (a.part === '$root'
              ? id === root.id
              : id === `${root.id}.${a.part}`)) &&
          meetsFloor(f, a.floor),
      )
    if (!hit) return undefined
    if (!asIs.has(root))
      asIs.set(root, isAsInserted(registry, root, parentOf.get(root)))
    return asIs.get(root) ? by : undefined
  }
  for (const f of out) {
    if (f.class === 1 || !f.nodes.length) continue
    const by = f.nodes.map(id => covered(id, f))
    if (by[0] && by.every(x => x === by[0])) f.allowedBy = by[0]
  }
}
