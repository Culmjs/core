import type { CheckId } from './checkIds.ts'
import type { CodePart } from './codeLanguages.ts'
import type { LookFamily } from './lookFamilies.ts'
import type { Backend, Grant, Live, LiveSource, SiteValue } from './app.ts'
import type { Motion } from './motion.ts'
import type { ShaderSettings } from './shader/types.ts'
import type { StrokeCap, StrokeJoin, StrokeVectorEffect } from './shapePaint.ts'

export type Look = {
  id: string
  name: string
  family: LookFamily
  brand: string
  ink: string
  bg: string
  headingFont: FontRef
  bodyFont: FontRef
  corners: number
  dark: 'auto' | 'light' | 'dark'
  // Optional tokens: absent means today's behaviour.
  /** A second colour; text on it uses ink. */
  accent?: `#${string}`
  /** The page background in the dark scheme. Absent: #16151b on a light look, `bg` on a dark one. */
  darkBg?: `#${string}`
  /** The text colour in the dark scheme. Absent: #ecebf0 on a light look, `ink` on a dark one. */
  darkInk?: `#${string}`
  /** The brand colour in the dark scheme. Absent: the brand mixed 45% toward white on a light look, `brand` on a dark one. */
  darkBrand?: `#${string}`
  /** Dates, venues, menus, buttons. */
  labelFont?: FontRef
  /** Absent: a hairline in the line colour. */
  edge?: { width: 1 | 2 | 3; color?: `#${string}` }
  shadow?:
    | 'soft'
    | 'hard'
    | 'inflated'
    | 'glow'
    | 'pixel'
    | 'bevel'
    | 'press'
    | 'gloss'
    | 'glitch'
  /** CSS only, no image files. */
  texture?:
    | 'dots'
    | 'grain'
    | 'ruled'
    | 'scanlines'
    | 'wash'
    | 'chrome'
    | 'linen'
    | 'halftone'
    | 'grid'
    | 'graph'
    | 'margin'
    | 'stars'
    | 'waves'
    | 'horizon'
    | 'sky'
    | 'aurora'
    | 'spotlight'
    | 'stripes'
  /** How strong the texture's marks are, in percent (2 to 30). Absent: the texture's own strength. */
  textureStrength?: number
  labelCase?: 'caps'
  /** Headings in capitals. Absent: as typed. */
  headingCase?: 'caps'
  /** All text a little thinner on a Mac (`-webkit-font-smoothing`); other systems draw it as before. Absent: the browser's own. */
  fontSmoothing?: 'antialiased'
  /** 100 to 900 in steps of 100. Absent: the browser's bold. */
  headingWeight?: number
  /** Letter spacing of headings in em (-0.1 to 0.3). Absent: normal. */
  headingTracking?: number
  /** Absent: calm. */
  typeScale?: 'compact' | 'large' | 'poster'
  /** Absent: follow the corners. */
  buttonShape?: 'pill'
  /** Values for the colours and shadows of plug-ins, by their ids (a plug-in's look sets its own, `<namespace>-…`). A site style with the same id still wins; a plug-in's own value is the fallback. */
  styles?: {
    colors?: {
      id: string
      value: `#${string}`
      darkValue?: `#${string}`
    }[]
    shadows?: { id: string; value: SiteShadowValue }[]
  }
  /** Set when the person made this look or reworked a library look's colours, fonts or tokens (the Look screen compares them on save). Blocks then take their first look. */
  custom?: true
}

export type CoreKind =
  | 'free'
  | 'box'
  | 'row'
  | 'column'
  | 'grid'
  | 'list'
  | 'table'
  | 'table-row'
  | 'table-cell'
  | 'text'
  | 'image'
  | 'icon'
  | 'button'
  | 'divider'
  | 'video'
  | 'menu'
  | 'form'
  | 'field'
  | 'details'
  | 'embed'
  | 'island'
  | 'instance'
  | 'shape'
/** A core kind, or the name of a kind a plug-in adds. */
export type Kind = CoreKind | (string & {})
export type Size =
  'fit' | 'fill' | { n: number; unit: 'px' | '%' | 'ch' | 'vh' | 'vw' }
/** A maximum: a size, `none` (no maximum), or the parent's width less a whole number of px (0 to 2000), which is `calc(100% - npx)`. */
export type MaxSize = Size | 'none' | { fillLess: number }
/** top, right, bottom, left */
export type SideBorder = {
  width: number
  color: Color
  style?: 'solid' | 'dashed' | 'dotted' | 'double'
}
export type Box4 = number | [number, number, number, number]
/** One box-shadow layer, written out. */
export type ShadowLayerValue = {
  x: number
  y: number
  blur: number
  spread: number
  color: Color
}
/** A layer of a shadow list: written out, or naming a site shadow. A list holds 1 to 4. */
export type ShadowLayer = ShadowLayerValue | { style: string }
/** What a site shadow holds: a named shadow, one layer, or a list of 1 to 4 layers (none naming a site shadow). */
export type SiteShadowValue =
  'soft' | 'strong' | ShadowLayerValue | ShadowLayerValue[]

export type Color =
  | `#${string}`
  | 'brand'
  | 'ink'
  | 'bg'
  | 'muted'
  | 'line'
  // Look-token hooks the look's accent, falling back to brand, and the text colour on it.
  | 'accent'
  | 'on-accent'
  // The panel colours of a dark box (a terminal): the darker of the look ink and background, and the other one. Unlike ink on bg, they keep a dark look dark.
  | 'deep'
  | 'on-deep'
  // A soft tint for callouts: 12% of the accent over the background, so it follows every Look and stays readable behind ink.
  | 'accentSoft'
  | { style: string }
  // A site colour at an alpha from 0 to 1, and a mix of two site colours, the second at a percentage from 0 to 100: both are written as color-mix in oklab.
  | { style: string; alpha: number }
  | { mix: [{ style: string }, { style: string }, number] }
/** A length in px, or a named step of the site's spacing scale. */
export type Space =
  number | { step: keyof SiteStyles['space'] } | { n: number; unit: '%' }
export type SpaceBox = Space | [Space, Space, Space, Space]
/** Named colours, text styles, spacing steps and shadows kept on the site; every style field can point at them. */
export type SiteStyles = {
  colors: {
    id: string
    name: string
    value: `#${string}`
    /** The colour in the dark scheme. Absent: the value, lightened as the brand is when the look's background is light. */
    darkValue?: `#${string}`
  }[]
  text: {
    id: string
    name: string
    decl: Pick<
      Decl,
      | 'font'
      | 'size'
      | 'fluidSize'
      | 'weight'
      | 'lineHeight'
      | 'letterSpacing'
      | 'upper'
      | 'color'
    >
  }[]
  space: {
    xs: number
    s: number
    m: number
    l: number
    xl: number
    '2xl': number
  }
  shadows: {
    id: string
    name: string
    value: SiteShadowValue
  }[]
  /** How the links in the words of every text look; a block's own `links` wins for what is inside it. */
  links?: Decl['links']
  /** Site styles › Motion: absent is Smooth; "off" leaves the default motion out. A block's own motion stays either way. */
  motion?: 'off'
  /** The allowed text size in px: every text size in the document lies inside it. Absent: no size rule. */
  textRange?: {
    min: number
    max: number
    /** Opt-in H1/H2 display scale, with tighter default leading and tracking. */ displayMax?: number
  }
  /** The colours of the code texts that name a `language`; a part left out has a default that reads on the ground of its block. */
  code?: Partial<Record<CodePart, Color>>
}
/** The colours and shadows a plug-in ships. Every id starts with `<namespace>-`; a site may use them like its own, and a site style with the same id wins. */
export type PluginStyles = {
  namespace: string
  colors?: SiteStyles['colors']
  shadows?: SiteStyles['shadows']
}
/**
 * A check rule a plug-in's own blocks may break. `block` names one block of the plug-in (absent: every block of it); `part` names one node
 * below the block's root, the id after `<root id>.` (absent: every node of the block). `contrast` names both. `floor` (`tap-target` only,
 * 16 to 24, default 24) is the least smaller side in px the entry covers; the 16 px lower bound is the one no entry goes under.
 */
/** A core check id, or a plug-in's `<namespace>.<rule>`. */
export type PluginAllow = {
  rule: CheckId | `${string}.${string}`
  block?: string
  part?: string
  floor?: number
}
/** a FileRef id */
export type AssetId = string
export type FontRef =
  `sys:${'sans' | 'serif' | 'mono'}` | `cat:${string}` | `up:${string}`

export type Edges<T> = { top?: T; right?: T; bottom?: T; left?: T }
export type Track =
  | 'fit'
  | { fr: number }
  | { n: number; unit: 'px' | '%' }
  | { min: Size; max: Size }
export type Point9 =
  | 'top-left'
  | 'top'
  | 'top-right'
  | 'left'
  | 'center'
  | 'right'
  | 'bottom-left'
  | 'bottom'
  | 'bottom-right'
export type Blend =
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'color-burn'
  | 'difference'
export type Ease =
  'smooth' | 'out' | 'in-out' | 'spring' | 'linear' | 'sine' | 'ease'
export type Edge = 'top' | 'right' | 'bottom' | 'left'

export type Decl = Partial<{
  width: Size
  minWidth: Size
  maxWidth: MaxSize
  height: Size
  minHeight: Size
  maxHeight: MaxSize
  aspect: number
  padding: SpaceBox
  margin: SpaceBox
  place: 'start' | 'center' | 'end'
  gap: Space
  // A grid only: the room between its rows, where it differs from `gap`.
  rowGap: Space
  direction: 'row' | 'column'
  wrap: boolean
  justify: 'start' | 'center' | 'end' | 'between' | 'around'
  align: 'start' | 'center' | 'end' | 'stretch' | 'baseline'
  bg: Color
  /** The dim behind a dialog layer (its `::backdrop`): a colour, or `none` for no dim. Base layer only; the dialog's own rule is untouched. */
  backdrop: Color | 'none'
  /** A popover layer opens against the button that opens it: the side of the button, where along it, the gap and, if wanted, the layer's width from the button's. The base layer and the width layers (tablet, md, sm, phone) only; the layer's own rules are written by compile/styles.ts. */
  anchor: {
    side: 'bottom' | 'top' | 'start' | 'end'
    align?: 'start' | 'center' | 'end'
    gap?: number
    width?: 'button' | 'min-button'
  }
  /** Inside a popover layer with an `anchor`: the block sits on the edge of the layer that faces the button, level with the button, also after the browser moved the layer to the other side. Base layer only; its rule is written by compile/anchor.ts. */
  arrow: true
  bgImage: AssetId
  /** A fill painted only inside the border, so a border with an alpha shows the page through it and not the fill. */
  bgClip: 'padding'
  color: Color
  border: {
    width: number
    style?: 'solid' | 'dashed' | 'dotted' | 'double'
    color: Color
    sides?: ('top' | 'right' | 'bottom' | 'left')[]
  }
  borderTop: SideBorder
  borderRight: SideBorder
  borderBottom: SideBorder
  borderLeft: SideBorder
  borderWidth: number | [number, number, number, number]
  borderColor: Color
  radius: Box4 | { n: Box4; unit: '%' }
  shadow:
    'soft' | 'strong' | ShadowLayerValue | { style: string } | ShadowLayer[]
  // Button, icon, field and details only, in the `focus` and `darkFocus` layers only (a details writes it on its summary). The focus mark: `none` removes the outline, but in forced colours (and validation then wants a ring that draws on the applied style); a colour alone recolours the outline the element has; `width` (1 to 64) draws it `solid`; `offset` is px.
  outline: 'none' | { color: Color; width?: number; offset?: number }
  // Details only. The summary's own look: padding, corners, a background, a text colour, an underline, a shadow (the ring), a gap (only where the summary is a row: an icon or a drawn marker) and a transition (no `opening`). Written on the `<summary>`; in `hover` and `focus` it follows the summary's own state (the other keys of `hover` keep the whole item). Not in `darkHover` or `darkFocus`.
  summary: {
    padding?: SpaceBox
    radius?: Box4 | { n: Box4; unit: '%' }
    bg?: Color
    color?: Color
    underline?: boolean
    shadow?:
      'soft' | 'strong' | ShadowLayerValue | { style: string } | ShadowLayer[]
    /** The room between the words and the marker or icon, as a container's `gap`; only where the summary is a row (an icon or a drawn marker). */
    gap?: Space
    /** As a node's `transition`, without `opening`: the summary's colours and ring fade (`colour`, `paint` or `all`; the other `what` values play nothing on a summary and are refused). An underline appears at once. */
    transition?: {
      what: 'colour' | 'paint' | 'all'
      ms: number
      ease: Ease
      delay?: number
    }
  }
  // Details only. The colour of the marker: the drawn plus, chevron or end chevron, or the browser's own marker. Not with `marker: "none"`.
  markerColor: Color
  // Button only. The width and height of its icon, in px (4 to 128); absent, the icon is 1em.
  iconSize: number
  // `shape` absent: linear. A radial gradient ignores `angle` and sits at `at` (absent: centre). A stop's `alpha` (0 to 1, absent: 1) fades its colour to transparent, so a token colour can melt away.
  gradient: {
    angle: number
    stops: { color: Color; at: number; alpha?: number }[]
    shape?: 'linear' | 'radial'
    at?: Point9
  }
  blur: number
  opacity: number
  font: FontRef
  size: number
  weight: number
  lineHeight: number
  letterSpacing: number
  italic: boolean
  underline: boolean
  upper: boolean
  textAlign: 'start' | 'center' | 'end' | 'justify'
  strike: boolean
  underlineColor: Color
  underlineOffset: number
  baseline: 'super' | 'sub'
  // `tabular`: every digit as wide as the next, so numbers stand in columns.
  figures: 'tabular' | 'normal'
  smallCaps: boolean
  nowrap: boolean
  textShadow: { x: number; y: number; blur: number; color: Color }
  // Text and button only. Outlined lettering; `hollow` (absent: true) leaves the fill see-through.
  textStroke: { width: number; color: Color; hollow?: boolean }
  // Text and button only. A gradient painted into the letters, `from` (at `fromAlpha`, 0 to 1) to `to` (at `toAlpha`, 0 to 1); the plain `color` where the browser cannot or forced colours are on.
  textFill: {
    from: Color
    to: Color
    angle: number
    fromAlpha?: number
    toAlpha?: number
  }
  // Text and button only. One line that scales to the width of its parent (CSS only, a close estimate from the number of characters).
  fitWidth: boolean
  // Box, row, column, grid, free and form, base layer only. The block becomes a width container that the blocks inside it ask about with `atWidth` (a named inline-size container, `s-q`). With no `width` in base it fills its parent; `fit` is refused.
  queryWidth: true
  // Containers only (box, row, column, grid, free). `grain`: a fine noise over the fill (0 to 1).
  grain: number
  // Containers only. A looping pulse of `ms` (600 to 4000): `ping`, a halo in the block's text colour that grows and fades; `beat`, a swell. CSS only; still for reduced motion.
  pulse: { kind: 'ping' | 'beat'; ms: number }
  // The footer's top block only, live pages only. The footer is pinned to the bottom of the window behind the page, which scrolls away to uncover it (CSS only).
  reveal: boolean
  // The header's top blocks only, live pages only. At 901 px and wider, or past the width layer `foldOn` names, the header is a left column of this many px (160 to 480) beside the page and footer; narrower it stays a bar on top (CSS only).
  side: number | { width: number; foldOn: 'phone' | 'sm' | 'md' | 'tablet' }
  order: number
  float: 'start' | 'end'
  sticky: 'top'
  pin: 'top' | 'bottom'
  // `scroll`: both ways.
  overflow: 'visible' | 'clip' | 'scroll-x' | 'scroll-y' | 'scroll'
  snap: boolean
  // A scrolling block (any kind that takes `overflow`). The scrollbar is hidden (`none`) or thin.
  scrollbar: 'none' | 'thin'
  // Reserves room for a classic scrollbar so content width does not shift when overflow starts (`stable`), or restores the default (`auto`).
  scrollbarGutter: 'stable' | 'auto'
  // px kept clear at each edge of the scrollport when the block scrolls to a snap point or a link.
  scrollPadding: number
  // A horizontal scroll that reaches the block's end does not carry on to the page (a back swipe); `overflow: scroll-y` already does this for vertical.
  // `auto` lets the page scroll on at every end, also where `overflow` would hold it.
  overscroll: 'contain' | 'auto'
  // A row that scrolls along its inline axis fades each end only while there is more to scroll to (scroll-driven, so no script). Not with `mask`, `fade`, `pulse`, `appearAfter`, `animate` or a `motion` that moves the block.
  edgeFade: boolean
  hidden: boolean
  position: 'relative' | 'absolute' | 'fixed' | 'sticky'
  /** `start` and `end` follow the reading direction; `left` and `right` do not. One inset takes one pair or the other. */
  inset: Edges<Size> & { start?: Size; end?: Size }
  z: number
  /** On a right-to-left page `x` is turned around, unless the block has an `inset` left or right, or `physical` is set. */
  move: { x: Size; y: Size; physical?: true }
  rotate: number
  scale: number
  skew: { x: number; y: number }
  origin: Point9
  // Mirrors the block (scale -1) across the x and/or y axis, with an optional blur in px: a reflection.
  flip: { x?: boolean; y?: boolean; blur?: number }
  columns: Track[]
  rows: Track[]
  areas: string[][]
  filter: {
    brightness?: number
    contrast?: number
    saturate?: number
    grayscale?: number
    hue?: number
  }
  backdropBlur: number
  blend: Blend
  clip: 'circle' | 'pill' | 'arch' | 'blob'
  /** `start` and `end` follow the reading direction. */
  fade: Edge | 'start' | 'end'
  // A fade of the block's own pixels: `edge` is the side that melts away ("radial": the whole rim), over `strength` percent (5 to 100) of the block. Wins over `fade`.
  mask: { edge: Edge | 'radial'; strength: number }
  // Cut corners (clip-path): `chamfer` slants them, `notch` bites a square out. `size` in px; `corners` (absent: all four) from tl, tr, br, bl.
  cut: {
    shape: 'chamfer' | 'notch'
    size: number
    corners?: ('tl' | 'tr' | 'br' | 'bl')[]
  }
  // Appears only once the page has scrolled this many viewport heights (10 to 400), where the browser supports scroll-driven animation; elsewhere, and for reduced motion, always shown.
  appearAfter: number
  fluidSize: { min: number; max: number; vw?: number }
  // A number keeps the gap and the rule of an earlier layer.
  textColumns: number | { count: number; gap?: Space; rule?: SideBorder }
  // A block inside text columns that is not split between two of them (or two printed sheets).
  keepWhole: true
  // A block inside text columns that goes across all of them.
  spanColumns: true
  // The first line set in, in em.
  indent: number
  // `auto` divides long words at a line's end by the rules of the text's language, where the browser has them (none has any for Persian or Arabic), and evens the last lines.
  hyphens: 'auto' | 'manual'
  clampLines: number
  // Text only. Keeps a single line and ends overflowing words with an ellipsis; full text stays in the DOM.
  truncate: boolean
  // Text only. The first letter stands as tall as this many lines; `none` takes it back in a later layer. In a script whose letters join there is none.
  dropCap: { lines: number; color?: Color; font?: FontRef } | 'none'
  // Text only. An opening quote mark at the start stands outside the edge, so the first word starts at it.
  hangQuotes: boolean
  // Text only. `anywhere` breaks an overlong word (such as a URL) that would overflow its line, also under `centreMaxWidth`; `normal` keeps words whole.
  overflowWrap: 'anywhere' | 'normal'
  // Text only. Long lines wrap, and the spaces and line breaks of the words stay, as code in a narrow box needs.
  preWrap: boolean
  balance: boolean
  transition: {
    what: 'colour' | 'paint' | 'transform' | 'opacity' | 'size' | 'all'
    ms: number
    ease: Ease
    delay?: number
    /** Plays the transition as the block opens, shows, closes or hides (base layer only; a layer, a details or a block a state shows and hides). */
    opening?: true
  }
  // Base layer only. A loop that plays for as long as the page is open: `spin` (1 s, a full turn), `pulse` (2 s, to half opacity and back), `shimmer` (2 s, a highlight sweeps the letters; a text or a button only). CSS only; still for reduced motion, the editor and a measured page. Not with `pulse`, `appearAfter` or `textFill` on the same block.
  animate: 'pulse' | 'spin' | 'shimmer'
  fit: 'cover' | 'contain'
  focus: { x: number; y: number }
  cursor:
    | 'default'
    | 'pointer'
    | 'text'
    | 'grab'
    | 'move'
    | 'not-allowed'
    | 'zoom-in'
    | 'help'
    | 'crosshair'
  // `none`: a drag or a double click selects none of the words in the block, as in a menu. `text`: a block inside one takes its words back (`auto` there is still none).
  userSelect: 'none' | 'text' | 'auto'
  // `none`: a click or a tap goes to what lies behind the block, and so in every block in it that sets no `auto` of its own. The keyboard still reaches a link or a control.
  pointerEvents: 'none' | 'auto'
  // Look-token hooks label type (dates, venues, menu entries) and a card or button frame from the look.
  label: true
  surface: 'card' | 'button'
  // How the links in the words of the texts inside look, at rest and under a pointer or the keyboard. `inherit` is the colour of the words round the link. A run's own style wins; a button, a linked block and a menu keep their own.
  links: {
    color?: Color | 'inherit'
    underline?: boolean
    hover?: { color?: Color | 'inherit'; underline?: boolean }
  }
  // Menu only. How the links of a menu answer a pointer or the keyboard: a background, a text colour, corners, an underline, a lift in px (up is negative), and how long the change takes. `pill` gives every link room and fully round corners, so the background has a shape to fill.
  linkHover: {
    bg?: Color
    color?: Color
    radius?: number
    underline?: boolean
    pill?: boolean
    lift?: number
    ms?: number
  }
  // Field only. The control's own paint: a background, a text colour (also the tick colour of a checkbox or radio), an edge colour and corners (0 to 999 px); a checkbox, radio, switch or range also takes its size (a range's track), in whole px from 4 to 96 (a switch's height, 8 to 96); any other field takes `size`, the control's own text size in px (8 to 240), kept at 16 px or more on a phone. The field's other styles stay on its label.
  input: {
    bg?: Color
    color?: Color
    border?: Color
    radius?: number
    width?: number
    height?: number
    size?: number
    weight?: number
  }
  // Radio fields only. The words of the question (the `legend`), apart from its choices.
  legend: {
    size?: number
    weight?: number
    color?: Color
    font?: FontRef
    lineHeight?: number
    letterSpacing?: number
  }
  // Text, email, password, search and number fields and a message (not a date, checkbox, radio, switch, range or select). The colour of the placeholder, in every layer a field takes: the pseudo-element is its own class on the control. The text is the field's `props.placeholder`.
  placeholder: Color
  // A field's control and a button. The colour scheme the browser draws its own parts in (a date's picker, a number's spin buttons, a link's focus ring): `light` or `dark` whatever the page's, or `normal`, the browser's default (light unless the page has a `color-scheme` meta); leave it unset to follow the page.
  colorScheme: 'light' | 'dark' | 'normal'
  // A field's control: a text, email, password, search, number, date, time, message or select field (not a checkbox, radio, switch or range). `content` sizes the control to its text, so a message field grows with its words and a text field with the field's `width: "fit"` widens with them; the control's own `minHeight` and `maxHeight` bound it.
  fieldSizing: 'content'
  // A message field drawn as a textarea: whether its corner grip shows. `none` hides it, `vertical` lets a person drag its height only.
  resize: 'none' | 'vertical'
  // Checkbox, radio, switch, range and select fields, base layer only. `none` draws a tick control or a range from its own style: its `bg`, `border`, `radius`, `shadow` and focus ring paint on the control, not on the row (a switch is always drawn); on a range the control is the track and `mark` is the thumb; on a select it drops the browser's arrow.
  appearance: 'none'
  // Checkbox, radio, switch and range fields, and a select with an icon. What a drawn control shows when it is on: the check (checkbox), the dot (radio) or the thumb (switch), in a colour and a size in px (4 to 64); the thumb of a drawn range, always; on a select, the colour and size (default 16) of its icon.
  mark: { color?: Color; size?: number }
  // Text only, base layer only, on a text whose motion splits it into letters or words. Each unit (the letters, or the words when there are no letters) is lifted by `yPx` (-40 to 40, up is negative) and takes `color` while the pointer is over it (CSS only, on devices that hover).
  unitHover: { yPx: number; color?: Color }
  // `spotlight`, on a container: a soft radial glow of `color` at `strength` (0.05 to 1) and `size` px, centred on the pointer (on the middle without it).
  spotlight: { size: number; color: Color; strength: number }
  // `follow`, on a block inside a container with `track`: it moves by `x` and `y` px (-200 to 200) and turns by `rotate` degrees (-180 to 180) as the pointer goes from the middle of that container to its edge, and grows by `scale` (-0.9 to 2) while the pointer is inside. `lag` (0 to 1) eases it after the pointer. At least one of x, y, rotate and scale is not 0.
  follow: {
    x?: number
    y?: number
    rotate?: number
    scale?: number
    lag?: number
  }
}>
/** A state a block holds: on or off, or one of a list. Names and values match `^[a-z0-9-]{1,32}$`; `"on-off"` has the values `on` and `off`. */
export type StateDecl = {
  name: string
  values: string[] | 'on-off'
  initial: string
  /** The id of a field, or of a block with fields, inside the block that holds the state: its value follows what is chosen there, or whether it is right. */
  follows?: string
  /** After this many ms (3000 to 60000) any other value goes back to `initial`; setting it again starts the time again. */
  lasts?: number
}
/** `scroll` takes `progress` only; `change` goes on a field and changes or clears a site value, or reloads a live node. */
export type TriggerEvent =
  | 'click'
  | 'hover'
  | 'enter-view'
  | 'leave-view'
  | 'submit'
  | 'scroll'
  | 'change'
export type TriggerDo =
  // `valid`: on a click in a form, only when the fields of the form that show are right
  | { set: string; to: string; valid?: true }
  | { toggle: string }
  | { step: string; by: 1 | -1; over: string[]; valid?: true }
  | { scrollTo: string }
  | { goTo: Link }
  | { open: string }
  | { close: string }
  | { play: string }
  | { pause: string }
  // `to` may be a field of the row the button is in
  | { value: string; to: string | number | boolean | Ref }
  | { value: string; from: string }
  | { value: string; by: 1 | -1 }
  | { clear: string }
  | { load: string }
  // The list tools (scripts/toolsHost.ts, loaded only on a page that uses one). `copy` puts the words of a node on the clipboard ("address": the
  // page's own address); `progress` (on scroll) sizes this node's width to how far the reader is through a node or the "page"; `filter` shows the
  // rows of a repeating list whose `tag` includes this button's `tag` (none: all of them); `more` shows the next `chunk` rows of a repeating list;
  // `turn` moves a repeating list one row forward or back, wrapping (with no `chunk`, it scrolls the strip by one row).
  | { copy: string }
  | { progress: string }
  | { filter: string }
  // or, by the data of the row: a button that keeps the rows whose `field` is `is` (none: all of them), or a field whose value they are compared
  // with (its `change`): a search reads up to 8 fields, or all the words of the row; `bound` holds a number, a range or a date to be the least or the most
  | {
      filter: string
      field?: string | string[]
      is?: string | number | boolean
      bound?: 'min' | 'max'
    }
  // puts the rows in the order of a field: one way (`dir`), or up and then down with each press; a select (its `change`) names the field in its options
  | { sort: string; field?: string; dir?: 'asc' | 'desc' }
  | { more: string }
  | { turn: string; by: 1 | -1 }
  // `scheme` makes the site light, dark or automatic (the visitor's own setting), or flips it, and remembers the choice.
  | { scheme: 'light' | 'dark' | 'auto' | 'toggle' }
/** "When this, do that": compiles to `data-s-on` entries and, for click on open/close, the browser's own command attributes. */
export type Trigger = { on: TriggerEvent; do: TriggerDo }
/**
 * A layer that applies while a state held by this block or an ancestor has the value `is`, or a site value (`site.<name>`), or a field of
 * the row the block is in (`item.<field>`, where `is` may also be a number or a boolean). `hover`, `dark` and `darkHover` hold on top of `decl` (which may
 * be empty) while the block is hovered, in the dark scheme, or both: each takes what the layer of its name takes.
 */
export type When = {
  state: string
  is: string | number | boolean
  /** May be left out beside `props`. */
  decl?: Decl
  hover?: Decl
  dark?: Decl
  darkHover?: Decl
  /** What the block says while the entry holds: other words on a text (`runs`) or a button (`label`). */
  props?: {
    disabled?: boolean
    current?: boolean
    label?: string
    runs?: Run[]
  }
}

/** A layer that applies while the nearest block above with `queryWidth` is at least `min` px wide (120 to 2000, a whole number). Later entries win. */
export type AtWidth = { min: number; decl: Decl }
/** A layer that applies while this block has, in the tree, a direct child (`child`), an earlier sibling (`before`) or a later sibling (`after`) of that kind; a node hidden on its base layer does not count. Merged over the base layer when compiled. */
export type Has = (
  | { child: string; before?: never; after?: never }
  | { before: string; child?: never; after?: never }
  | { after: string; child?: never; before?: never }
) & { decl: Decl }

export type Style = {
  when?: When[]
  /** 1 to 4 width layers that follow the nearest block above with `queryWidth`, after the state layers and before `tablet`. */
  atWidth?: AtWidth[]
  /** 1 to 8 layers that follow this block's siblings and children, merged over `base`. */
  has?: Has[]
  base?: Decl
  tablet?: Decl
  /** Up to 767 px (Tailwind's `md:` starts at 768), after `tablet`. Every decl but `z` and `clampLines`. */
  md?: Decl
  /** Up to 639 px (Tailwind's `sm:` starts at 640), after `md`. Every decl but `z` and `clampLines`. */
  sm?: Decl
  phone?: Decl
  hover?: Decl
  pressed?: Decl
  focus?: Decl
  current?: Decl
  open?: Decl
  /** While the popover or dialog a button opens (by `props.opens` and its command, or a click trigger) is open: a button's layer, after `hover` and before `dark`. */
  expanded?: Decl
  checked?: Decl
  invalid?: Decl
  dark?: Decl
  /** The hover layer in the dark scheme, written after `dark` so a paint `dark` sets can still change on hover. Paint only (`DARK_STATE_STYLES`); anything else goes in `hover`, which applies in dark too. */
  darkHover?: Decl
  /** The focus layer in the dark scheme, after `darkHover`: paint only, and `outline`. */
  darkFocus?: Decl
  /** While the block or anything inside it has focus (`:focus-within`): a container's layer, paint only (`DARK_STATE_STYLES`), written after the dark layers so it applies in both schemes. */
  focusWithin?: Decl
  /** While `disabled` is on (a field's control, a button, a text, a row, column, box or grid): paint and `opacity` only (`DISABLED_STYLES`), written after every state layer and both dark ones, so it wins for what it sets in either scheme. */
  disabled?: Decl
  /** The printed page (`@media print`), written after every other layer. What it has no use for (a transition, a pin) is refused. */
  print?: Decl
}

/** The named layers of a style: everything but the lists (`when`, `atWidth` and `has`). */
export type StyleLayer = Exclude<keyof Style, 'when' | 'atWidth' | 'has'>

export type Box = { x: number; y: number; w: number; h: number; z: number }
export type FreeSlot = Box & { tablet?: Box; phone?: Box }
export type Layout = 'desktop' | 'tablet' | 'phone'
export type FlowSlot = {
  grow?: number
  basis?: Size
  align?: 'start' | 'center' | 'end' | 'stretch'
}
export type GridSlot = { cols?: number; rows?: number }
/** A shape inside a group: its box in the group's `view` units. */
export type ShapeSlot = { x: number; y: number; w: number; h: number }
export type Slot =
  FreeSlot | FlowSlot | GridSlot | ShapeSlot | Record<string, never> | IntoSlot
/** On a child of a component use: the key of the slot property it goes in, the first one when left out, beside what the part it lands in takes. */
export type IntoSlot = (FlowSlot | GridSlot | Record<never, never>) & {
  into: string
}

/** How many rows of a list, a table or a grid of the page show, or how many it has: only a text run reads it. */
export type CountRef = { from: 'list'; list: string; field: 'shown' | 'total' }
/** `outer: 0` (or omitted) is the current item; 1 is its enclosing item. `site` reads from the values the caller supplies, by dotted field name. */
/** `value` reads a site value by name. */
export type Ref = {
  from: 'item' | 'site' | 'value'
  field: string
  outer?: number
}
export type ItemCollectionRef = { from: 'item'; field: string; outer?: number }
export type Repeat = {
  source: string | ItemCollectionRef
  /** A row passes when its field equals `is` (or, for a plain list of values, holds it). `of` takes the value from a field of the enclosing row instead; `is` is then only the fallback. */
  filter?: { field: string; is: string | boolean | number; of?: Ref }
  /** The opposite of `filter`: a row whose field equals `is` is left out. Works with `filter`, which is applied first. */
  exclude?: { field: string; is: string | boolean | number; of?: Ref }
  sort?: { field: string; dir: 'asc' | 'desc' }
  max?: number
  /** The first rows left out, after sorting: a list that shows the first row large and a second one the rest. */
  skip?: number
  group?: { field: string; dir?: 'asc' | 'desc' }
  marker?:
    | 'none'
    | 'disc'
    | 'circle'
    | 'square'
    | 'decimal'
    | 'decimal-leading-zero'
    | 'lower-roman'
    | 'upper-roman'
    | 'lower-alpha'
    | 'persian'
    | 'arabic-indic'
}

export type Link =
  { page: string } | { file: string } | { url: string } | { email: string }
/** One choice of a field that is a `select` or a `radio`: `value` is what it posts, `label` what the visitor reads. */
export type FieldOption = { value: string; label: string }

export type Run = {
  /** `{ br: true }` is a line break and has no other field */
  br?: true
  text?: string
  /** Set by `expand` on a run whose text came from a field, so the editor's canvas can draw it as a chip. Never stored, and never written to the live page. */
  fromData?: true
  /** Set by `expand` on a link that leads off the site (an external post), so the page marks it `rel="noopener nofollow ugc"`. Never stored. */
  external?: true
  bind?: Ref | CountRef
  link?: Link
  /** resolves to a URL for the run's link */
  bindHref?: Ref
  /** MathML from temml, checked by validation */
  math?: string
  /** Code among words: a `<code>` in the page, backticks in the Markdown twin. Not in a code text, whose runs are all code. */
  code?: true
  /** The language of these words, where it is not the page's: a screen reader reads them in it. */
  lang?: string
  /** The dark-mode `#rrggbb` of a code run; the light colour is `style.color`. */
  dark?: string
  style?: Pick<
    Decl,
    | 'weight'
    | 'italic'
    | 'underline'
    | 'upper'
    | 'color'
    | 'size'
    | 'font'
    | 'letterSpacing'
    | 'bg'
    | 'radius'
    | 'strike'
    | 'baseline'
    | 'figures'
    | 'smallCaps'
    | 'underlineColor'
    | 'underlineOffset'
    | 'nowrap'
  >
}
export type Pattern = {
  tile?:
    | 'dots'
    | 'grid'
    | 'lines'
    | 'diagonal'
    | 'cross'
    | 'rings'
    | 'checks'
    | 'waves'
    | 'hexagons'
    | 'triangles'
    | 'zigzag'
    | 'scales'
    | 'topography'
    | 'circuit'
    | 'molecules'
    | 'cubes'
    | 'sparkles'
  color: 'brand' | 'ink' | 'gradient'
  /** 0-100 */
  strength: number
  /** tile size in px, 4-96 */
  size?: number
  fade?: 'left' | 'right' | 'bottom'
  cursor?: 'glow' | 'cells'
  /** The side where the tile is densest: the marks fade out towards the opposite side along the whole box. */
  density?: 'top' | 'right' | 'bottom' | 'left'
  /** The tiles drift along an axis, one tile per cycle, forever; still for reduced motion. Not for rings. */
  drift?: 'x' | 'y' | 'xy'
  /** One drift cycle, 4000 to 120000 ms, a whole number (absent: 30000). */
  driftMs?: number
}
/** The settings of a page-script effect : a small object of plain values. */
export type FxValue = {
  [k: string]: string | number | boolean | string[] | undefined
}
/** A single stop in a shape gradient. `at` is 0 to 100. */
export type ShapeStop = { color: Color; at: number; alpha?: number }
/** What a shape draws (props.geometry). Absent optional fields take the defaults the compiler states. `view` is the proportion (rect, ellipse, line) or the drawing's own size (path, group, scene, chart, diagram, contours, stamp). */
export type ShapeGeometry =
  | {
      type: 'rect'
      radius?: number | [number, number, number, number]
      view?: [number, number]
    }
  | { type: 'ellipse'; view?: [number, number] }
  | { type: 'polygon'; sides: number; rotate?: number }
  | { type: 'star'; points: number; inner: number; rotate?: number }
  | {
      type: 'line'
      from: [number, number]
      to: [number, number]
      view?: [number, number]
    }
  | { type: 'blob'; seed: number; smooth?: number; points?: number }
  | { type: 'path'; d: string; view?: [number, number] }
  | {
      type: 'group'
      view?: [number, number]
      combine?: 'layer' | 'union' | 'subtract'
    }
  | { type: 'scene'; view?: [number, number] }
  | {
      type: 'curve'
      points: [number, number][]
      closed?: boolean
      tension?: number
      view?: [number, number]
    }
  | {
      type: 'arc'
      cx?: number
      cy?: number
      r?: number
      inner?: number
      start: number
      end: number
      view?: [number, number]
    }
  | {
      type: 'wave'
      y?: number
      amp: number
      freq: number
      phase?: number
      closeBottom?: boolean
      view?: [number, number]
    }
  | {
      type: 'chart'
      chart: 'bar' | 'line' | 'area' | 'spark' | 'donut'
      series: { name?: string; values: number[]; color?: Color }[]
      labels?: string[]
      view?: [number, number]
      grid?: boolean
      legend?: boolean
      /** A donut's slices, in order. */
      colors?: Color[]
      /** The ends of the axis. One left out follows from the values. Not on a donut. */
      min?: number
      max?: number
      /** How the figures of the axis are written. The digits and the marks follow the page's language. A bar, line or area chart. */
      format?: { currency?: string; unit?: string }
      /** Which side the first value stands at. Absent: the page's direction. */
      dir?: 'ltr' | 'rtl'
      /** The chart drawn again in a narrower view, shown up to 600 px in place of the first. */
      phone?: { view: [number, number] }
    }
  | {
      type: 'diagram'
      dir?: 'LR' | 'TB'
      nodes: {
        id: string
        label: string
        sub?: string
        col?: number
        row?: number
        fill?: Color
      }[]
      edges: [string, string, string?][]
      view?: [number, number]
    }
  | {
      type: 'contours'
      seed: number
      bands?: number
      scale?: number
      view?: [number, number]
    }
  | {
      type: 'stamp'
      text: string
      center?: string
      rings?: 1 | 2
      teeth?: number
      rotate?: number
      view?: [number, number]
    }
export type ShapePaint =
  | Color
  | {
      from?: Color
      to?: Color
      stops?: ShapeStop[]
      angle?: number
      radial?: [number, number, number]
    }
  | 'none'
export type { StrokeCap, StrokeJoin, StrokeVectorEffect }
export type ShapeStroke = {
  color: Color
  width: number
  dash?: [number, number]
  cap?: StrokeCap
  join?: StrokeJoin
  vectorEffect?: StrokeVectorEffect
}
export type MarkRepeat = {
  count: number
  step?: [number, number]
  rotate?: number | [number, number, number]
  scale?: number
  opacity?: [number, number]
}
export type SceneMark = {
  rect?: [number, number, number, number, number?]
  circle?: [number, number, number]
  ellipse?: [number, number, number, number]
  line?: [number, number, number, number]
  curve?: {
    points: [number, number][]
    closed?: boolean
    tension?: number
  }
  arc?: {
    cx: number
    cy: number
    r: number
    inner?: number
    start: number
    end: number
  }
  wave?: {
    y?: number
    amp: number
    freq: number
    phase?: number
    closeBottom?: boolean
  }
  grid?: { cols: number; rows: number }
  path?: string
  label?: string
  at?: [number, number]
  anchor?: 'start' | 'middle' | 'end'
  size?: number
  weight?: number
  font?: FontRef
  fill?: ShapePaint
  stroke?: ShapeStroke
  opacity?: number
  blur?: number
  rotate?: number | [number, number, number]
  repeat?: MarkRepeat
}
export type PropValue =
  | ShapeGeometry
  | ShapePaint
  | ShapeStroke
  | SceneMark[]
  | string
  | number
  | boolean
  | string[]
  | number[]
  | Run[]
  | Link
  | Pattern
  | FxValue
  | Color
  | { [key: string]: PropValue }
export type Props = Record<string, PropValue>

export type PlacementMode =
  'normal' | 'front' | 'behind' | 'wrap-start' | 'wrap-end'
export type PlacementValue = {
  mode: PlacementMode
  x?: number
  y?: number
  /** The edge `x` counts from, in the reading direction: `start` (the default) or `end`. Front and behind only. */
  from?: 'start' | 'end'
}
/** Pixel offsets and `from` apply only to front/behind. Phone overrides inherit omitted values. */
export type Placement = PlacementValue & {
  tablet?: Partial<PlacementValue>
  phone?: Partial<PlacementValue>
}
export type ControlField =
  | 'text'
  | 'label'
  | 'link'
  | 'asset'
  | 'alt'
  | 'fallback'
  | 'summary'
  | 'icon'
  | 'opens'
  | 'color'
  | 'background'
  | 'fontSize'
  | 'gap'
  | 'padding'
  | 'hidden'
  | 'limit'

/** A node offered to agents as a tool. */
export type Tool = {
  name: string
  description: string
  /** Form tools only. Absent: the form submits when the tool is called. */
  confirm?: 'visitor'
  /** A live form, or a trigger-loaded node. A call also answers the node's visible text, or the 1 to 8 site values named here that its `then` (its `else`, when it failed) has just stored. Beside `confirm` the call stays open until the visitor has sent the form, at most 5 minutes. */
  returns?: 'text' | string[]
  /** A trigger-loaded node that only reads: 1 to 12 questions the tool asks beside its form's fields. Each answer is sent under its `key` with that one request, in place of a `send` entry of the same name. */
  fields?: ToolField[]
}
/** An act an island offers: its name in the island's own list, or that name with another name and description on this page, and the state or site value it is offered for. */
export type Offered =
  | string
  | {
      act: string
      name?: string
      description?: string
      when?: { state: string; is: string }
    }
/** A question of a tool's own: the props of a `field` node, with the same meaning. */
export type ToolField = {
  key: string
  label: string
  description?: string
  /** Absent: `text`. */
  input?: 'text' | 'email' | 'number' | 'date' | 'time' | 'select' | 'switch'
  required?: boolean
  options?: FieldOption[]
  min?: number | string
  max?: number | string
  step?: number
}
/** Absent from a site: tools are off. */
export type Agents = { tools: true }

/** What sending a runtime surface's form asks the host to do. A site refuses it. */
export type SurfaceAction = {
  name: string
  description: string
  /** What a press of the button carries: 1 to 200 characters. A field and a state report their own value. */
  value?: string
  /** On a button in a repeated row: it moves its row, by a drag, the arrow keys or two presses. */
  moves?: 'row'
}
/** What a host lets a runtime surface hold and how it is laid out: given to validation, never stored in the document. */
export type SurfaceProfile = {
  kinds: string[]
  blocks: string[]
  layout: 'desktop' | 'tablet' | 'phone'
  elements: number
  depth: number
  /** Ids of the components (package pieces) the surface may hold and draw as instances. Absent: none. */
  pieces?: string[]
  /** Names of the islands the surface may hold, each registered with `drawn: "host"` and drawn by the page that mounts it. Absent: none. */
  islands?: string[]
}

export type Node = {
  id: string
  kind: Kind
  name: string
  slot: Slot
  props?: Props
  style?: Style
  children?: Node[]
  repeat?: Repeat
  /** On a popover or a dialog outside every list: the source whose rows open it. The blocks inside read the row whose button did (`from: "item"`). */
  each?: string
  bind?: Record<string, Ref>
  /** The block shows when this field has a value. A missing value, null, '', false, 0 and [] are not a value; any other, `{}` and '0' included, is. Item, site and value references follow the same rule. */
  showIf?: Ref
  /** More fields besides `showIf`: the block shows when `showIf` or ANY of these has a value, by the same rule (2 to 8 fields). With none set, it is always shown. */
  showIfAny?: Ref[]
  hide?: { desktop?: true; tablet?: true; phone?: true }
  /** Editor only: can't be picked or dragged on the canvas. The compiler ignores it. */
  locked?: true
  origin?: { block: string; version: number; look: string }
  placement?: Placement
  /** Instance only: the Component it follows, the values it sets, and its changes to single parts. `bind` maps component props to data; `children` fill the slot. */
  component?: string
  set?: Record<string, PropValue>
  overrides?: Record<string, UseOverride>
  state?: StateDecl[]
  on?: Trigger[]
  /** One motion, or a list of 1 to 4 that each run by their own trigger. */
  motion?: Motion | Motion[]
  /** Fetches from a live source in the browser and shows the answer. Holds the state `live`: loading, sending (a form's POST), ready, empty or error. */
  live?: Live
  tool?: Tool
  /** In-page island only: the acts it declares that the page offers. */
  acts?: Offered[]
  /**
   * This node must stay in the site: it is not hidden, and operations refuse to remove it. A `form` and a `field` count as required unless marked `false`.
   * Unrelated to the `required` setting of a `field` node (in `props`), which makes the input mandatory for a visitor. Both can be present.
   */
  required?: boolean
  /** Findings of `culm check` this block keeps on purpose, by check, each with the reason: `{ "gradient-text": "The wordmark is a gradient." }`. Never written to the page. */
  accept?: Partial<Record<CheckId, string>>
  /** Runtime surfaces only. */
  action?: SurfaceAction
  /** Set by `expand` on a block of a row: the places in `style.when` of the layers that hold for that row. Never stored. */
  rowLayers?: number[]
  /** Set by `expand` on a published copy of a row's button: the site values its click sets from the row. Never stored. */
  rowSets?: string[]
  /** Set by `expand` on a block that repeats: how many rows it has. Never stored. */
  repeated?: { count: number; sort?: Repeat['sort'] }
  /** Set by `expand` on a published copy of a row: the row, and the name of its source. Never stored. */
  rowOf?: { row: Record<string, unknown>; source?: string }
}

/** A change to one part of a component: used by looks, and by an instance for its own overrides. */
export type Override = Pick<Node, 'style' | 'props' | 'hide'>
/** What an instance changes of one part: its `on` takes the place of the part's list, and its `tool` of the part's tool. An empty list, or null, removes it. */
export type UseOverride = Override & { on?: Trigger[]; tool?: Tool | null }
export type ComponentProp = {
  key: string
  label: string
  type:
    | 'text'
    | 'image'
    | 'link'
    | 'toggle'
    | 'choice'
    | 'slot'
    | 'color'
    | 'number'
  /** The master part the prop writes to (the container for a slot). */
  part?: string
  field?: ControlField
  /** In place of `field`: the key of a setting of the piece that `part` uses, which the value is handed to. */
  setting?: string
  /** Text and link only: the one run of the part's text this property sets or binds, so a line with several runs can have several properties. */
  run?: number
  /** Choice only: the looks. The default is `default`, or the first. */
  options?: string[]
  default?: PropValue
}
/** One master tree with properties and looks; part ids are plain, and an instance unrolls them as `<instanceId>.<partId>`. */
export type Component = {
  id: string
  name: string
  root: Node
  props: ComponentProp[]
  variants: { when: Record<string, string>; patch: Record<string, Override> }[]
}

export type Page = {
  id: string
  title: string
  slug: string
  icon: string
  /** The words of its menu entries, 1 to 60 characters; `title` when unset. The `<title>`, breadcrumbs and llms.txt keep `title`. */
  navLabel?: string
  /** The heading it stands under in a menu of `groups`, 1 to 60 characters. */
  group?: string
  /** `false` keeps the page out of the site's search. */
  search?: boolean
  /** How long a visitor's browser keeps this page: `false` never, `true` checked with the host before each use, a number of seconds without asking. The site's `cache` when unset. */
  cache?: boolean | number
  /** `true` names the outside hosts the page links to, so a browser looks them up before a click; `false` tells it to look none up. The site's `dnsPrefetch` when unset. */
  dnsPrefetch?: boolean
  /** What the page is about, 1 to 300 characters: its `description` for a search engine and on a share card. */
  description?: string
  /** The picture of the page's share card: a file of the site, or an `https:` address. A file needs the site's `url`. */
  image?: string
  /** Structured data (schema.org), each object written as one JSON-LD script. */
  jsonLd?: Record<string, unknown> | Record<string, unknown>[]
  /** The browser's title is the page's `title` alone, without the name of the site after it. */
  titleOnly?: true
  /** The data source this page is made from, one page for each row: `slug` (which must), `title`, `description`, `image` and `jsonLd` may name fields of the row (`/articles/{slug}`), and its blocks read the row as a list's do (`from: "item"`). No menu lists the pages. */
  each?: string
  /** The language it is written in, a code of the site's `languages`; the first of them when unset. */
  lang?: string
  /** The id of the page it is a translation of: the two are named to search engines and in a `languages` menu as one page in two languages. */
  translationOf?: string
  /** The page a host serves for an address the site does not have, written to `404.html`. */
  notFound?: true
  on: boolean
  inMenu: boolean
  inFooter: boolean
  root: Node
}

/** `text` is short for one plain run; `set` is for a use of a piece. */
export type LanguageChange = Override & {
  text?: string
  set?: Record<string, PropValue>
}

export type Language = {
  code: string
  /** Its name in itself (`فارسی`), 1 to 40 characters, which a `languages` menu shows; the code when unset. */
  name?: string
  dir?: 'rtl'
  /** What this language changes in the header and the footer, by the id of a block there, or `<use>.<part>` for a part of a piece. */
  overrides?: Record<string, LanguageChange>
  /** The words a page in this language shows for its menus and links; a word left out stays English. */
  labels?: {
    siteMenu?: string
    footerMenu?: string
    menu?: string
    languages?: string
    breadcrumb?: string
    /** The names of the menus of `groups` and of `page`, and the words before the two links of `next`. */
    pages?: string
    onThisPage?: string
    previous?: string
    next?: string
    /** The words of a search: before the number of hits, when there is none, and when the index does not load. */
    searchCount?: string
    searchNone?: string
    searchFailed?: string
    skip?: string
    /** The hidden label of a form's trap field, which only a screen reader that ignores `aria-hidden` or a robot reads. */
    trap?: string
    /** What a browser says at a field left empty, and at one filled in wrongly; the browser's own words, in the visitor's language, when unset. */
    missing?: string
    wrong?: string
    /** What a date field says of a day that is not one of its `days`; `{days}` is where their names go. */
    wrongDay?: string
    /** The cookie prompt of a site that loads a vendor script: its region's name, its sentence (ending where the vendors' names follow), and the two buttons. */
    consent?: string
    consentText?: string
    accept?: string
    decline?: string
  }
}

/** Site-owned fragment data. Execution and review permissions belong to the host. */
export type CustomEffect = {
  name: string
  source: string
  settings: ShaderSettings
}

export type SiteDocument = {
  schemaVersion: number
  name: string
  pages: Page[]
  header: Node
  footer: Node
  components: Component[]
  customEffects?: CustomEffect[]
  fonts: FontRef[]
  styles?: SiteStyles
  look: Look
  languages?: Language[]
  /** True: a block with a max width and no slot align of its own centres in its parent (like `margin-inline:auto`). Absent: it sits at the start, as sites made before it do. */
  centreMaxWidth?: boolean | 'all'
  /** The web services the pages may call. Only a person declares one. */
  backends?: Backend[]
  /** Where remote files may come from. With no `img`, images may come from any `https:` address. */
  origins?: { img?: string[] }
  /** Values that outlive a page view (a sign-in token, a chosen filter). */
  values?: SiteValue[]
  /** The requests the pages may make, each to a declared backend. */
  liveSources?: LiveSource[]
  /** The live sources each framed island may read. Only a person writes these (the folder's `site.json`). */
  grants?: Grant[]
  /**
   * `swap`: a link to another page of the site replaces the page body without a reload. `prefetch`: a browser with speculation rules
   * (Chrome, Edge) fetches that page as the link is pressed, before the click is done, and then loads it as usual.
   */
  navigation?: 'swap' | 'prefetch'
  /** How long a visitor's browser keeps a page that sets no `cache` of its own. Unset: the host decides. */
  cache?: boolean | number
  /** The `dnsPrefetch` of a page that sets none of its own. Unset: the browser decides. */
  dnsPrefetch?: boolean
  /** `false` writes each mail address as it is, in the links and the words. Absent or true: a page holds it in two parts, which its script joins, so a program that reads the file does not collect it. */
  hideEmails?: boolean
  /** The page prints well: a white ground, light colours, no buttons, menus, videos or embeds, folds open. A block says otherwise in its `print` layer. */
  print?: boolean
  /** Where the site is published, as `https://example.org`: with it each page names its full address and the build writes `sitemap.xml`. */
  url?: string
  /** Old addresses of pages, each with its new one: `/guide/setup` to a page of the site, with or without a section (`/api/storage#limits`), or to an `https:` address. */
  redirects?: Record<string, string>
  agents?: Agents
}
