import {
  type Box,
  type Decl,
  type Kind,
  type KindSpec,
  type Node,
  type Run,
  type Style,
  type SiteStyles,
} from '../document/index.ts'
import {
  ENDS,
  LIGHT_STATES,
  WIDTH_LAYERS,
  declPaths,
  declsOf,
  whenDecls,
  type WidthLayer,
} from '../document/layers.ts'
import { shortHash } from '../document/hash.ts'
import { ICONS } from '../document/icons.ts'
import { STYLE_GROUPS, takesLayer } from '../document/kinds.ts'
import { isObj } from '../document/rules.ts'
import { wordings, type WordRun } from '../document/whenProps.ts'
import { EASES, PROPS, colorCss } from '../style/decl.ts'
import { slideRules, type Late, type Opening } from './opening.ts'

/** A select whose `appearance` the site leaves alone: WebKit gives its own menu neither height nor room, so the box is Culm's in every browser, and so is the arrow (two halves of a triangle in the text colour). */
const ARROW =
  'linear-gradient(45deg,transparent 50%,currentColor 50%),linear-gradient(135deg,currentColor 50%,transparent 50%)'
export const selectBox = (rtl: boolean): string => {
  const [a, b] = rtl
    ? ['.8em', '1.15em']
    : ['calc(100% - 1.15em)', 'calc(100% - .8em)']
  // the third of each list is the author's own background, which `underArrow` puts after the arrow
  return `appearance:none;padding-inline-end:2.4em;background-image:${ARROW};background-size:.35em .35em,.35em .35em,auto;background-repeat:no-repeat,no-repeat,repeat;background-position:${a} 55%,${b} 55%,0 0`
}
/** What an author writes on such a select, in any layer, with the arrow kept over the background and its room kept beside the padding. */
export const underArrow = (css: string, rtl: boolean): string =>
  css
    .replace(/background-image:(none(?=[;}]|$))?/g, (_, none) =>
      none ? `background-image:${ARROW}` : `background-image:${ARROW},`,
    )
    .replace(
      /background-size:(?!\.35em)/g,
      'background-size:.35em .35em,.35em .35em,',
    )
    .replace(/(^|[;{])padding:([^;}]+)/g, (all, _, v: string) => {
      const p = v.split(' ')
      const end = p[rtl ? 3 : 1] ?? p[1] ?? p[0]!
      return `${all};padding-inline-end:calc(${end === '0' ? '0px' : end} + 1.6em)`
    })

/** Defaults for each kind, written once for the classes of that kind. Only kinds the page uses are written. */
export type CompileKind =
  | Kind
  | 'field-control'
  | 'field-check'
  | 'field-tick'
  | 'field-switch'
  | 'field-mark'
  | 'field-dot'
  | 'field-thumb'
  | 'field-range'
  | 'field-slider'
  | 'field-rthumb'
  | 'field-gthumb'
  | 'field-ph'
  | 'field-legend'
  | 'field-pick'
  | 'pattern'
  | 'run'
  | 'code'
/** lucide `check` as a mask: the shape of a drawn checkbox's mark, painted in the mark's colour. */
const CHECK_MASK = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E${ICONS.check.replace(/"/g, "'").replace(/</g, '%3C').replace(/>/g, '%3E')}%3C/svg%3E") center/contain no-repeat`
/** The thumb of a drawn range: a ring in the brand colour round the page's own, `mark.color` painting the fill and `mark.size` the width and height. */
const THUMB =
  '-webkit-appearance:none;appearance:none;box-sizing:border-box;width:var(--s-mk,1em);height:var(--s-mk,1em);border-radius:50%;background-color:var(--s-bg);border:2px solid var(--s-brand)'
/** The mark's size is `--s-mk` (the `mark` decl) or the kind's own; the thumb also follows the track's height (`--s-mh`, written by the control's `input.height`). */
const MARK_SIZE = 'width:var(--s-mk,.75em);height:var(--s-mk,.75em)'
export const KIND_CSS: Partial<Record<CompileKind, string>> = {
  free: 'display:grid;grid-auto-rows:minmax(24px,auto);position:relative;isolation:isolate',
  row: 'display:flex',
  column: 'display:flex;flex-direction:column',
  list: 'display:flex;flex-direction:column;margin:0;padding:0;list-style:none',
  grid: 'display:grid',
  form: 'display:flex;flex-direction:column;gap:10px',
  field: 'display:flex;flex-direction:column;gap:4px',
  // the control's edge is all that marks it on the page, so it is half ink (3:1 or more against the page, where `--s-line` is about 1.3:1); under 16px iOS zooms the page when the control takes focus
  'field-control':
    'box-sizing:border-box;width:100%;min-width:0;max-width:100%;min-height:44px;padding:.6em .8em;border:1px solid color-mix(in srgb,var(--s-ink) 50%,var(--s-bg));border-radius:var(--s-radius,6px);background-color:var(--s-bg);color:var(--s-ink);font:inherit;font-size:max(16px,1em);letter-spacing:inherit;text-align:inherit;text-transform:inherit;text-decoration:inherit',
  // a checkbox's label is a row; a radio group is a fieldset without its frame
  'field-row': 'display:flex;align-items:center;gap:.6em',
  'field-group':
    'display:flex;flex-direction:column;gap:6px;min-width:0;margin:0;padding:0;border:0',
  // one choice of a radio group: its radio and its words in a row
  'field-opt': 'display:flex;align-items:center;gap:.6em',
  // the tick box of a checkbox or radio: its own size, tinted by the brand (or by `input.color`)
  'field-check':
    'flex:none;box-sizing:border-box;width:1.25em;height:1.25em;margin:0;accent-color:var(--s-brand)',
  // a drawn checkbox or radio (`appearance: none`): the same box, with nothing of the browser's but a quiet edge (the control's own, see `KIND_AFTER` for its ticked look), laid out so its mark sits in the middle
  'field-tick':
    'flex:none;box-sizing:border-box;width:1.25em;height:1.25em;margin:0;appearance:none;-webkit-appearance:none;display:grid;place-content:center;border:1px solid color-mix(in srgb,var(--s-ink) 50%,var(--s-bg))',
  // a switch: a track the thumb slides along; the paint is the author's, with a quiet one while they set none
  'field-switch':
    'flex:none;box-sizing:border-box;display:flex;align-items:center;width:2em;height:1.15em;margin:0;padding:1px;appearance:none;-webkit-appearance:none;border:1px solid color-mix(in srgb,var(--s-ink) 50%,var(--s-bg));border-radius:999px;background-color:color-mix(in srgb,var(--s-ink) 20%,var(--s-bg))',
  // the `::before` of a drawn control: a check, a dot or a thumb (see `PSEUDO`, and `KIND_AFTER` for the rule that shows it)
  'field-mark': `content:"";${MARK_SIZE};background-color:var(--s-bg);-webkit-mask:${CHECK_MASK};mask:${CHECK_MASK};visibility:hidden`,
  'field-dot': `content:"";${MARK_SIZE};border-radius:50%;background-color:var(--s-brand);visibility:hidden`,
  'field-thumb':
    'content:"";--s-mz:var(--s-mk,var(--s-mh,calc(1.15em - 4px)));width:var(--s-mz);height:var(--s-mz);flex:none;border-radius:50%;background-color:var(--s-bg);margin-inline-start:0',
  // a range: the browser's own slider, tinted by the brand (or by `input.color`), in the width of its row
  'field-range':
    'box-sizing:border-box;width:100%;min-width:0;margin:0;accent-color:var(--s-brand)',
  // a drawn range (`appearance: none`): the control is the track, a quiet one unless the author paints it; its thumb is `field-rthumb` and `field-gthumb`
  'field-slider':
    'box-sizing:border-box;width:100%;min-width:0;height:.375em;margin:0;padding:0;appearance:none;-webkit-appearance:none;border:0;border-radius:999px;background-color:color-mix(in srgb,var(--s-ink) 20%,var(--s-bg))',
  // the thumb of a drawn range, once for each vendor: a selector list with a pseudo-element a browser does not know is dropped whole, so the two cannot share a rule
  'field-rthumb': THUMB,
  'field-gthumb': THUMB,
  // the placeholder of a text control, a class of its own on the control: the text's own colour, quieter, so it reads on a light and a dark control (the browser's grey does not); Firefox draws a placeholder at half strength unless told otherwise
  'field-ph': 'opacity:1;color:color-mix(in srgb,currentColor 70%,transparent)',
  // the holder of a select and its icon: the icon is placed against it, and takes its text colour (a quiet half ink unless a `mark` says)
  'field-pick':
    'position:relative;display:flex;align-items:center;color:color-mix(in srgb,var(--s-ink) 50%,var(--s-bg))',
  menu: 'display:flex;flex-wrap:wrap;gap:16px',
  table: 'border-collapse:collapse',
  image: 'display:block',
  video: 'display:block',
  embed:
    'display:block;position:relative;width:100%;aspect-ratio:16/9;overflow:hidden',
  icon: 'display:inline-flex;align-items:center;justify-content:center;color:inherit;text-decoration:none',
  button: 'display:inline-flex;align-items:center;text-decoration:none',
  // a text at level code: the look's own corners, scrolling sideways instead of wrapping; code reads left to right in a right-to-left page
  code: 'font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;overflow-x:auto;padding:16px;border-radius:var(--s-radius);margin:0;direction:ltr;unicode-bidi:isolate',
  // the aspect ratio is --s-ar (set from the geometry); a width, height or aspect style on the node wins
  shape: 'display:block;width:100%;height:auto;aspect-ratio:var(--s-ar,auto)',
  divider: 'border:0;border-top:1px solid var(--s-line);margin:0',
}
/** The kinds whose rules are written on the control's `::before`. */
export const PSEUDO: Partial<Record<CompileKind, string>> = {
  'field-mark': '::before',
  'field-dot': '::before',
  'field-thumb': '::before',
  'field-rthumb': '::-webkit-slider-thumb',
  'field-gthumb': '::-moz-range-thumb',
  'field-ph': '::placeholder',
  'field-legend': '>legend',
}
/** The kinds of a field's control element (a rule of a state it is in, not its row's): the native box, a drawn one, a switch, and their marks. */
export const ON_CONTROL = new Set<CompileKind>([
  'field-control',
  'field-check',
  'field-tick',
  'field-switch',
  'field-mark',
  'field-dot',
  'field-thumb',
  'field-range',
  'field-slider',
  'field-rthumb',
  'field-gthumb',
  'field-ph',
])
/** What follows a kind's rule once per page, for the classes that use it: a control shows its mark and a switch moves its thumb while it is `:checked`. */
export const KIND_AFTER: Partial<
  Record<CompileKind, (classes: string[]) => string>
> = {
  // a checkbox fills with the brand when ticked, a radio draws its brand dot and only its edge changes
  'field-tick': cs =>
    `${cs.map(c => `.${c}:where([type=checkbox]:checked)`).join(',')}{background-color:var(--s-brand);border-color:var(--s-brand)}${cs.map(c => `.${c}:where([type=radio]:checked)`).join(',')}{border-color:var(--s-brand)}`,
  'field-switch': cs =>
    `${cs.map(c => `.${c}:where(:checked)`).join(',')}{background-color:var(--s-brand);border-color:var(--s-brand)}`,
  'field-mark': cs =>
    `${cs.map(c => `.${c}:where(:checked)::before`).join(',')}{visibility:visible}`,
  'field-dot': cs =>
    `${cs.map(c => `.${c}:where(:checked)::before`).join(',')}{visibility:visible}`,
  'field-thumb': cs =>
    `${cs.map(c => `.${c}:where(:checked)::before`).join(',')}{margin-inline-start:calc(100% - var(--s-mz))}`,
  // the icon sits at the inline end of its select, 16 px unless `mark.size` says, and lets the click through to the select
  'field-pick': cs =>
    `${cs.map(c => `.${c}>svg`).join(',')}{position:absolute;inset-inline-end:14px;width:var(--s-mk,16px);height:var(--s-mk,16px);pointer-events:none}`,
}
export const CODE_HEX = /^#[0-9a-f]{6}$/i
/** What a run of code is drawn with: runs with the same look share a class. */
export const codeRunKey = (r: Run): string =>
  `code:${JSON.stringify(isObj(r?.style) ? r.style : null)}|${typeof r?.dark === 'string' ? r.dark : ''}`
export const FLEX = new Set<Kind>(['row', 'column', 'list', 'form'])
export const VARIANTS = [
  'base',
  'tablet',
  'md',
  'sm',
  'hover',
  'pressed',
  'focus',
  'current',
  'open',
  'expanded',
  'checked',
  'invalid',
  'dark',
  'darkHover',
  'darkFocus',
  'focusWithin',
  'disabled',
  'phone',
  'print',
] as const
export type Variant = (typeof VARIANTS)[number]
export type Rules = Record<Variant, string[]>
export const noRules = (): Rules =>
  Object.fromEntries(VARIANTS.map(v => [v, []])) as unknown as Rules
const STATE_TAIL: Record<(typeof LIGHT_STATES)[number], string> = {
  hover: ':where(:hover)',
  pressed: ':where(:active)',
  focus: ':where(:focus-visible)',
  current: ':where([aria-current="page"])',
  open: ':where([open], :popover-open)',
  // another element's state, which no tail of the button's can say: compile/styles.ts writes the whole selector
  expanded: '',
  checked: ':where(:checked)',
  invalid: ':where(:user-invalid,[aria-invalid=true])',
}
/** Selector tails for the state layers, in output order (`LIGHT_STATES`, the order validation reads the cascade in). All weigh 0,1,0 like the base. */
export const STATE_SEL: readonly [Variant, string][] = LIGHT_STATES.map(v => [
  v,
  STATE_TAIL[v],
])
/** The current layer of a filter or scheme button and of one with `pressed`: it also shows while the button is pressed (`aria-pressed`). */
export const PRESSED_SEL = ':where([aria-current="page"],[aria-pressed="true"])'
/** The current layer of a tab: it also shows while the tab's panel is the open one (the states script sets `aria-selected`). */
export const SELECTED_SEL =
  ':where([aria-current="page"],[aria-selected="true"])'
/** The current layer on a page with `current: "auto"`: a link of the open page, of the part being read, or the text that holds it. */
export const MARKED_SEL = ':where([aria-current],:has([aria-current]))'
/** Added to a page that uses the list tools only: the ring a busy button shows, and the end cue of a `turn` button. */
/** The line that says how many hits a search has takes no room before it says anything, and is there for a screen reader to watch. */
export const SEARCH_CSS = '.s-q{margin:0}.s-q:empty{position:absolute}'
export const TOOLS_CSS =
  '[aria-busy=true][data-s-busy]::before{content:"";display:inline-block;width:12px;height:12px;margin-inline-end:8px;vertical-align:-1px;border:2px solid var(--s-line);border-top-color:var(--s-brand);border-radius:50%;animation:s-spin .7s linear infinite}' +
  '[data-s-on*=":turn:"][aria-disabled=true]{opacity:.35;cursor:default}' +
  '@keyframes s-spin{to{transform:rotate(360deg)}}@media (prefers-reduced-motion: reduce){[aria-busy=true][data-s-busy]::before{animation:none}}'
/** A layer every kind has, or one the kind lists in `states`; checkStyle refuses the rest at save. */
export const OWN = (spec: KindSpec, v: Variant) =>
  v === 'base' ||
  v === 'tablet' ||
  v === 'md' ||
  v === 'sm' ||
  v === 'phone' ||
  v === 'print' ||
  v === 'hover' ||
  v === 'dark' ||
  v === 'darkHover' ||
  takesLayer(spec, v)

/** More rules for a class, besides its own; `key` puts what they depend on in the dedup key. `base` follows the class's base rule, `when` sits after the state layers. */
export type Extra = {
  key: string
  restoresInline?: boolean
  /** The dark layer hides the block: its `display:none` is written after the tablet and phone blocks. */
  dark?: boolean
  /** The `atWidth` entries that outlast what a width layer lays out by itself (a row's fold on a phone, an aligned list), written after it in the layer's block. */
  refold?: { v: Variant; min: number; css: string; turn?: 'x' | 'y' }[]
  /** What a width layer that sets part of a transform writes for the open look, and what that look starts from there, right after the layer's own rule. */
  openAt?: Partial<Record<Variant, { css: string; from: string }>>
  base?: (cls: string) => string
  /** Written after `base`, once for the classes that write the same (`lateRules`). */
  late?: Late
  when?: (cls: string) => string
  /** Written in the width layers' media blocks, right after the class's own rule of that layer. */
  tablet?: (cls: string) => string
  md?: (cls: string) => string
  sm?: (cls: string) => string
  phone?: (cls: string) => string
  show?: (cls: string, motionInline?: boolean) => string
}
/** A text style sits under the block's own base: its declarations apply, and the block's own values win. A missing style is ignored. */
export function withTextStyle(
  w: Node,
  styles: SiteStyles['text'],
): NonNullable<Node['style']> {
  const ts =
    w.kind === 'text' && typeof w.props?.textStyle === 'string'
      ? styles.find(x => x.id === w.props!.textStyle)
      : undefined
  if (!ts) return w.style ?? {}
  const own = w.style?.base
  const { fluidSize, ...decl } = ts.decl
  return {
    ...w.style,
    // `fluidSize` is written after `size`: the text style's would win over the block's own size
    base: {
      ...decl,
      ...(fluidSize && own?.size === undefined && { fluidSize }),
      ...own,
    },
  }
}

/** Whether a `textFill` block has a fill of its own on any layer, or clips it: then the fill is drawn in its box, and not inside the letters only. */
export const hasOwnBox = (st: Style): boolean =>
  declsOf(st).some(d =>
    (['bg', 'gradient', 'bgImage', 'bgClip'] as const).some(
      k => d[k] !== undefined,
    ),
  )
export const pick = (
  d: Decl | undefined,
  keys: readonly (keyof Decl)[],
): Decl =>
  Object.fromEntries(
    keys.filter(k => d?.[k] !== undefined).map(k => [k, d![k]]),
  )
export const TF = STYLE_GROUPS.TRANSFORM
/** A number that is safe to write: finite, else the fallback. */
export const fin = (v: unknown, d = 0): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : d
/** An integer of at least 1, or undefined. */
export const posInt = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v >= 1 ? v : undefined
export const boxOk = (b: unknown): b is Box =>
  typeof b === 'object' &&
  b !== null &&
  ['x', 'y', 'w', 'h', 'z'].every(k =>
    Number.isFinite((b as Record<string, unknown>)[k]),
  )
/** The grid area of a box; nothing when a number is not finite. */
export const place = (b: unknown) =>
  boxOk(b)
    ? `grid-column:${b.x + 1} / span ${b.w};grid-row:${b.y + 1} / span ${b.h};z-index:${b.z}`
    : ''
/** `whole`: a track is at least as wide as its longest word, so a word is never split. */
export const cols = (n: number, whole = false) =>
  `grid-template-columns:repeat(${n},minmax(${whole ? 'min-content' : '0'},1fr))`
export const n = (v: unknown, d: number) => posInt(v) ?? d
/** The own entry of a table for a key, or undefined (a key such as `constructor` reads nothing). */
export const ownOf = <T>(o: Record<string, T>, k: unknown): T | undefined =>
  typeof k === 'string' && Object.hasOwn(o, k) ? o[k] : undefined
export const FLIP: Record<string, string> = { left: 'right', right: 'left' }
/** A declaration set reduced to the properties and values the style checks accept. */
export const checkedDecl = (d: Decl | undefined): Decl => {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(d ?? {})) {
    if (!Object.hasOwn(PROPS, k)) continue
    const ok = PROPS[k as keyof Decl].check(v)
    if (ok !== undefined) out[k] = ok
  }
  return out as Decl
}
export const SLOT_ALIGN = ['start', 'center', 'end', 'stretch']

/**
 * Items are flex, block or grid boxes, never list items, so a marker is drawn as a counter in `::before`.
 * The counter is named after the class, never after author text.
 */
// Only these reach CSS; any other value, `none` included, writes no counter.
export const MARKERS = new Set<unknown>([
  'disc',
  'circle',
  'square',
  'decimal',
  'decimal-leading-zero',
  'lower-roman',
  'upper-roman',
  'lower-alpha',
  'persian',
  'arabic-indic',
])
export const markerRules =
  (
    m: string,
    start: number | undefined,
    reversed: boolean,
    count: number,
    prefix: string,
  ) =>
  (cls: string) => {
    const s = `${prefix}s${cls.slice(prefix.length + 1)}`
    const BULLETS: Record<string, string> = {
      disc: '"\\2022"',
      circle: '"\\25E6"',
      square: '"\\25AA"',
    }
    // a leading-zero number (01) is set apart by a space, not a full stop
    const content =
      BULLETS[m] ??
      (m === 'decimal-leading-zero'
        ? `counter(${s},${m})`
        : `counter(${s},${m}) ". "`)
    // Bullet glyphs draw about 45% smaller than the browser's native disc. The origin keeps them on the first line's middle.
    const grow =
      m in BULLETS ? ';transform:scale(1.45);transform-origin:100% 50%' : ''
    // As in HTML, `start` is the first item's number. The counter steps before each item, so it is reset one
    // step back. A reversed list with no `start` begins at the item count.
    const reset = reversed
      ? `${s} ${(start ?? count) + 1}`
      : `${s} ${(start ?? 1) - 1}`
    const step = reversed
      ? `;counter-increment:${s} -1`
      : `;counter-increment:${s}`
    return (
      `.${cls}{counter-reset:${reset}}.${cls}>*{position:relative${step}}` +
      `.${cls}>*::before{position:absolute;inset-inline-end:100%;padding-inline-end:.4em;white-space:nowrap;content:${content}${grow}}`
    )
  }

/**
 * The open page's entry in a menu (`currentMark`): bold with an arrow before it, or with brackets round it. The marks are generated content,
 * given an empty alternative so a screen reader hears the entry (which has aria-current="page") and not the glyphs. The arrow turns around on a right-to-left page.
 */
export const currentMarkRules =
  (mark: string, rtl: boolean) => (cls: string) => {
    const a = `.${cls} a[aria-current=page]`
    const glyph = (side: 'before' | 'after', c: string) =>
      `${a}::${side}{content:"${c}";content:"${c}" / ""}`
    // The dot hangs in the margin, so the entries keep one left edge.
    const dot = `${a}{position:relative}${a}::before{content:"";position:absolute;inset-inline-start:var(--dot-x,-11px);top:50%;width:6px;height:6px;margin-top:-3px;border-radius:50%;background:currentColor}`
    return (
      `${a}{text-decoration:none;font-weight:700}` +
      (mark === 'arrow'
        ? glyph('before', rtl ? '\\2190\\a0' : '\\2192\\a0')
        : mark === 'dot'
          ? dot
          : glyph('before', '[\\a0') + glyph('after', '\\a0]'))
    )
  }
/** `rows: lines` on a menu: each entry is its own row with a rule under it, the last without one. */
export const rowRules = (cls: string) =>
  `.${cls}{--dot-x:2px}.${cls} a{display:block;padding-block:13px;padding-inline:16px 0;border-bottom:1px solid var(--s-line)}.${cls} a:last-child{border-bottom:0}`

/** Fine film grain: grey noise from the browser's own turbulence filter, no file. Blended with `overlay` over the box's fill, so it takes the colour of the box. */
export const GRAIN = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.8' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`
/** What an `edgeFade` (style/decl.ts) animates: the two fade lengths as registered properties and their keyframes, once for a page. Under `@supports`, so a browser with no scroll timelines shows no fade (its mask is then invalid and drops). */
export const EDGE_FADE =
  '@supports (animation-timeline:scroll()){@property --s-efs{syntax:"<length-percentage>";inherits:false;initial-value:0px}@property --s-efe{syntax:"<length-percentage>";inherits:false;initial-value:0px}@keyframes s-ef-s{from{--s-efs:0px}to{--s-efs:min(12%,40px)}}@keyframes s-ef-e{from{--s-efe:min(12%,40px)}to{--s-efe:0px}}}'
/** The two pulses (`pulse` in style/decl.ts names them; the animation shorthand lives in --s-pu). A halo takes the block's text colour. */
export const PULSES = {
  ping: '@keyframes s-ping{0%{box-shadow:0 0 0 0 color-mix(in srgb,currentColor 55%,transparent)}75%,100%{box-shadow:0 0 0 10px transparent}}',
  beat: '@keyframes s-beat{0%,100%{scale:1;opacity:1}50%{scale:1.2;opacity:.65}}',
}
/** The three `animate` loops: their keyframes and what a block writes to play one (the `sine` ease of a transition is the curve of the pulse). */
export const LOOPS = {
  spin: {
    frames: '@keyframes s-lp-spin{to{rotate:360deg}}',
    anim: 'animation:s-lp-spin 1s linear infinite',
  },
  pulse: {
    frames: '@keyframes s-lp-pulse{50%{opacity:.5}}',
    anim: 'animation:s-lp-pulse 2s cubic-bezier(0.4,0,0.6,1) infinite',
  },
  shimmer: {
    frames:
      '@keyframes s-lp-shimmer{from{background-position:100% 0}to{background-position:0 0}}',
    // a highlight band (the light one; SHIMMER_DARK is its dark twin), its ends the block's own colour, that crosses the letters from left to right
    anim: 'background-image:linear-gradient(110deg,currentColor calc(50% - 3ch - 40px),color-mix(in oklab,currentColor 60%,transparent) calc(50% - 1.5ch - 20px),color-mix(in oklab,currentColor 20%,transparent) 50%,color-mix(in oklab,currentColor 60%,transparent) calc(50% + 1.5ch + 20px),currentColor calc(50% + 3ch + 40px));background-size:calc(200% + 6ch + 80px) 100%;background-repeat:no-repeat;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;animation:s-lp-shimmer 2s linear infinite',
  },
}
/** A shimmer's band in the dark scheme: shadcn's brighter centre (the letters' colour lifted to at least .8 lightness and 0.4 more opaque) in the same stops as the light band. */
const DARK_HI =
  'oklch(from currentColor max(0.8, calc(l + 0.4)) c h / calc(alpha + 0.4))'
const DARK_MID = `color-mix(in oklch,${DARK_HI},currentColor 50%)`
export const SHIMMER_DARK = `background-image:linear-gradient(110deg,currentColor calc(50% - 3ch - 40px),${DARK_MID} calc(50% - 1.5ch - 20px),${DARK_HI} 50%,${DARK_MID} calc(50% + 1.5ch + 20px),currentColor calc(50% + 3ch + 40px))`
/**
 * The first letter of the texts with a `dropCap`: `sel` is their `::first-letter`. The block's layers set --s-di (the lines) and --s-df, and with no --s-di
 * every value here is invalid, which leaves the letter as it was. An em there is the text's own, whatever the lines. Firefox has no `initial-letter`: a float as tall as the lines, its numbers tuned there.
 */
export const dropCapCss = (sel: string) =>
  `${sel}{-webkit-initial-letter:var(--s-di);initial-letter:var(--s-di);margin-inline-end:calc(.1em*var(--s-di));color:var(--s-dc,inherit);font-family:var(--s-dt,inherit)}@supports not ((initial-letter:3) or (-webkit-initial-letter:3)){${sel}{float:var(--s-df);font-size:calc(((var(--s-di) - 1)*1lh + .7em)/.7);line-height:calc(.62 + 0*var(--s-di));margin-inline-end:calc(.06em + 0em*var(--s-di));margin-block-start:calc(.09em + 0em*var(--s-di))}}`
/** The mark that opens a text with `hangQuotes`: with no width of its own it stands outside the edge. */
export const HANG_QUOTES =
  '.s-hq{display:inline-flex;width:var(--s-hq,auto);justify-content:flex-end}'
/** The words a text or button shows, after bound data was filled in (expand), for sizing a line to its parent: the longest of them where a `when` entry has words of its own. */
export const wordsOf = (w: Node) => {
  const all: string[] = []
  const add = (runs: WordRun[], at = 0) =>
    runs.forEach(r => {
      const i = at + (r?.w ?? 0)
      all[i] = (all[i] ?? '') + (r?.text ?? '')
    })
  if (w.kind === 'button') all.push(String(w.props?.label ?? ''))
  else if (Array.isArray(w.props?.runs)) add(w.props.runs as WordRun[])
  for (const x of wordings(w))
    if (x.label !== undefined) all.push(x.label)
    else add(x.runs!, all.length)
  return all.reduce((a, b) => (b.length > a.length ? b : a), '')
}
/**
 * `fitWidth`: one line that spans its parent, with CSS only. The parent is a size container (the `:has(>.cls)` rule in compileStyles) and the size is
 * 100cqw over the line's width in em, which is the number of characters times an average advance: 0.56em suits mixed-case sans type and 0.68em
 * capitals. An estimate, for a line `fitsExactly` leaves out and a browser without `FIT_CSS`. The vw line first is for a browser without container units, which drops the second.
 * The parent must have a width of its own (a block, Fill): a container shrinks to nothing when its width comes from its content.
 */
export const fitSize = (chars: number, caps: boolean, exact = false) => {
  const k = Math.round((caps ? 0.68 : 0.56) * Math.max(1, chars) * 100) / 100
  return `${exact ? `--s-f0:calc(33cqw / ${k});` : ''}font-size:clamp(8px,calc(100vw / ${k}),1000px);font-size:clamp(8px,calc(100cqw / ${k}),1000px)`
}

/** The run styles that leave a line as wide as it was. */
const SAME_WIDTH = [
  'color',
  'underline',
  'underlineColor',
  'underlineOffset',
  'strike',
]
/**
 * Whether one hidden copy of the words, all in the block's own type, is as wide as the line: not where a run has type of its own or words a script
 * writes (a site value, a hidden mail address), where the line has something beside its words, or where another layer sets a size of its own.
 */
export const fitsExactly = (w: Node, st: Style): boolean => {
  const p = w.props ?? {}
  const { base } = st
  return (
    !!base?.fitWidth &&
    wordsOf(w).trim() !== '' &&
    // one copy cannot stand for the words of each state
    !wordings(w).length &&
    !base.indent &&
    !base.clampLines &&
    !base.spotlight &&
    !base.unitHover &&
    !declPaths(st).some(
      ([at, d]) =>
        d.hangQuotes ||
        // an entry of `when`, `atWidth` or `has`
        (at.includes('[') && d.letterSpacing !== undefined) ||
        (at !== 'style.base' &&
          (d.size !== undefined || d.fluidSize !== undefined)),
    ) &&
    (w.kind === 'button'
      ? !p.icon && !p.tip && !p.done && !p.busy && !w.children?.length
      : p.level !== 'code' &&
        (p.runs as Run[]).every(
          r =>
            typeof r.text === 'string' &&
            !r.br &&
            !r.math &&
            !r.code &&
            !r.bind &&
            !(r.link && 'email' in r.link) &&
            !(r.link && 'url' in r.link && /^mailto:/i.test(r.link.url)) &&
            Object.keys(r.style ?? {}).every(k => SAME_WIDTH.includes(k)),
        ))
  )
}
/**
 * A line `fitsExactly` passes: its words stand once more in a hidden `::after`, and what the copy leaves of the line gives its width, so the size is the
 * copy's size times line over copy (a ratio of two lengths is the tangent of their angle). The copy has a third of the estimated size (`--s-f0`): room
 * for a face three times as wide, and near enough to the real size for a face whose letters get narrower as they grow. `--s-ls` is the tracking, in em,
 * worked out at each size. Below a shader the copy is an element, as the shader host refuses a region with a pseudo-element. Relative colours came with or after everything used here; without them the estimate stands and the copy is not shown.
 */
export const FIT_CSS =
  '@property --s-f0{syntax:"<length>";inherits:true;initial-value:8px}@property --s-f1{syntax:"<length>";inherits:true;initial-value:0px}@property --s-f2{syntax:"<length>";inherits:true;initial-value:0px}[data-fit]>[aria-hidden]{display:none}@supports (color:rgb(from red r g b)){[data-fit]{display:flex;width:100%;container-type:inline-size}[data-fit]:not([data-fit=""])::after{content:attr(data-fit);content:attr(data-fit)/""}[data-fit]::after,[data-fit]>[aria-hidden]{visibility:hidden;font-size:var(--s-f0);letter-spacing:var(--s-ls,inherit)}[data-fit]>[aria-hidden]{display:block}[data-fit]>:first-child{flex:1 0 0;min-width:0;container-type:inline-size;--s-f1:100cqi}[data-fit]>:first-child>span{display:block;--s-f2:100cqi;width:var(--s-f1);font-size:clamp(8px,var(--s-f0)*tan(atan2(var(--s-f1),var(--s-f1) - var(--s-f2))),1000px);letter-spacing:var(--s-ls,inherit)}}'

/** Whether a block lays its children side by side: a row, or a column whose base says so. */
export const isRow = (w: Node): boolean =>
  (w.style?.base?.direction ?? w.kind) === 'row'

/** Declarations written so that they win over a state, a width or an animation. */
export const important = (css: string) =>
  css.replace(/;(?![^()]*\))|$/g, m => `!important${m}`)

/** A details marker drawn in CSS: a plus that turns to a cross, or a chevron that turns over, at the end of the summary. `slide` (the details' `transition.opening`) slides the content's height, before the fold rules so a fold wins. `foldOn` keeps the content shown (and the summary inert) where the browser can show a closed details' content: past the end of the width layer it names, everywhere for "never". */
export const detailsRules =
  (
    marker: 'plus' | 'chevron' | undefined,
    ms: number,
    fold: WidthLayer | 'never' | undefined,
    slide?: Opening,
    more: SummaryMore = {},
  ) =>
  (cls: string) => {
    const t = ms
      ? `;transition-property:transform;transition-duration:${ms}ms`
      : ''
    const bare = `.${cls}>summary{list-style:none}.${cls}>summary::-webkit-details-marker{display:none}`
    // a layer's `summary.gap` (same weight, written earlier) must win, so the default drops to zero weight where one is set
    const flex = more.gap
      ? `.${cls}>summary{display:flex;justify-content:space-between;align-items:center}:where(.${cls})>summary{gap:.5em}`
      : `.${cls}>summary{display:flex;justify-content:space-between;align-items:center;gap:.5em}`
    // `--s-mc` is the marker's colour where a layer sets `markerColor`; without it each marker keeps its own
    const mc = more.markerColor
    let css = ''
    if (marker)
      css +=
        `${bare}${flex}` +
        (marker === 'plus'
          ? `.${cls}>summary::after{content:"+";flex:none;${mc ? 'color:var(--s-mc,currentColor);' : ''}font-weight:300;font-size:1.4em;line-height:1${t}}.${cls}[open]>summary::after{transform:rotate(45deg)}`
          : `.${cls}>summary::after{content:"";flex:none;width:.5em;height:.5em;margin-inline-end:.2em;border:solid ${mc ? 'var(--s-mc,currentColor)' : 'currentColor'};border-width:0 2px 2px 0;transform:rotate(45deg)${t}}.${cls}[open]>summary::after{transform:rotate(225deg)}`)
    // the native marker, and the end marker the base sheet draws
    if (mc && !marker && more.marker === 'chevron-end')
      css += `.${cls}.s-mk-end>summary::after{color:var(--s-mc,var(--s-brand))}`
    else if (
      mc &&
      !marker &&
      (more.marker === undefined || more.marker === 'default')
    )
      css += `.${cls}>summary::marker{color:var(--s-mc,currentColor)}`
    const icon = more.icon
    if (icon) {
      // an icon after the words: the summary is a flex row, so the native marker is gone with its display
      if (!marker) css += `${bare}${flex}`
      css += `.${cls}>summary>.s-si{flex:none${icon.color ? `;color:${colorCss(icon.color)}` : ''}${icon.turn && ms ? `;transition-property:transform;transition-duration:${ms}ms;transition-timing-function:${EASES.smooth}` : ''}}`
      // On the first line of a wrapped question: the icon's top is where a centred one would sit on one line. A browser with no `lh` keeps it centred.
      // a drawn marker beside the icon (the end chevron too) keeps the row centred
      if (!marker && more.marker !== 'chevron-end')
        css += `@supports (height:1lh){.${cls}>summary>.s-si{align-self:flex-start;margin-top:max(0px,calc((1lh - ${icon.size ?? '1em'}${icon.size ? 'px' : ''}) / 2))}}`
      if (icon.turn)
        css += `.${cls}[open]>summary>.s-si{transform:rotate(180deg)}`
    }
    // before the fold, so a fold wins
    if (slide) css += slideRules([cls], slide, fold)
    if (fold) {
      const inert = `.${cls}::details-content{content-visibility:visible;height:auto;overflow:visible}${bare}.${cls}>summary{pointer-events:none;cursor:default}.${cls}>summary::after{display:none}`
      css += `@supports selector(::details-content){${fold === 'never' ? inert : `@media (min-width:${ENDS[fold] + 1}px){${inert}}`}}`
    }
    return css
  }
/** What a details writes beyond its marker, its fold and its slide: a `markerColor` anywhere in its style, the `marker` it has, and its `summaryIcon`. */
export type SummaryMore = {
  markerColor?: boolean
  marker?: unknown
  icon?: {
    turn: boolean
    color?: Parameters<typeof colorCss>[0]
    size?: number
  }
  /** Some layer sets `summary.gap`. */
  gap?: boolean
}
/** A menu folded into a native disclosure: the panel hangs under the summary, or above it with data-up. */
export const dropdownRules =
  (fold?: WidthLayer, toggle?: string) => (cls: string) =>
    `.${cls} details{position:relative}.${cls} summary{display:inline-flex;align-items:center;gap:.4em;cursor:pointer;list-style:none}.${cls} summary::-webkit-details-marker{display:none}` +
    `.${cls} summary::after{content:"";width:.45em;height:.45em;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:translateY(-.1em) rotate(45deg)}.${cls} details[open]>summary::after{transform:translateY(.1em) rotate(225deg)}` +
    `.${cls} details>div{position:absolute;inset-inline-start:0;top:calc(100% + 6px);z-index:30;display:flex;flex-direction:column;align-items:stretch;gap:2px;min-width:max-content;padding:6px;--dot-x:2px;background-color:var(--s-bg);border:1px solid var(--s-line);border-radius:var(--s-radius);box-shadow:0 8px 24px rgb(0 0 0/.12)}` +
    // where the browser can anchor and scope the anchor name to its own details (else two dropdowns share one name and a panel takes the last summary), the panel is placed against the summary and flips to its other side when it would leave the screen (fixed, so a short sticky header does not hold it); `[open]` lets the upward rule outrank the one below. Elsewhere it hangs from its start edge, as before.
    `@supports (position-try-fallbacks:flip-inline) and (anchor-scope:--s-dd){.${cls} details{anchor-scope:--s-dd}.${cls} summary{anchor-name:--s-dd}.${cls} details>div{position:fixed;position-anchor:--s-dd;top:calc(anchor(bottom) + 6px);inset-inline:anchor(start) auto;position-try-fallbacks:flip-inline}.${cls} details[data-up][open]>div{top:auto;bottom:calc(anchor(top) + 6px)}}` +
    `.${cls} details[data-up]>div{top:auto;bottom:calc(100% + 6px)}${fold ? '' : `.${cls} details>div a{padding:.35em .7em}`}` +
    // `foldOn`: the summary and the links are 44 px tall up to the end of the width layer it names; past it, where a closed details can show its content, the panel is the link row (the menu's own flex, gap and wrap) and the summary is gone. Elsewhere it stays the dropdown.
    (fold
      ? `.${cls} summary{min-height:44px}@media (max-width:${ENDS[fold]}px){.${cls} :where(details>div a){display:inline-flex;align-items:center;min-height:44px;padding:.35em .7em}}@supports not selector(::details-content){.${cls} :where(details>div a){display:inline-flex;align-items:center;min-height:44px;padding:.35em .7em}}@supports selector(::details-content){@media (min-width:${ENDS[fold] + 1}px){.${cls} details,.${cls} details>div{gap:inherit;flex-wrap:inherit}.${cls} details::details-content{content-visibility:visible;height:auto;overflow:visible;gap:inherit}.${cls} summary{display:none}.${cls} details>div{position:static;flex-direction:row;align-items:inherit;min-width:0;padding:0;--dot-x:inherit;background:none;border:0;border-radius:0;box-shadow:none}}}`
      : '') +
    (toggle
      ? `.${cls} summary{justify-content:center;width:44px;min-height:44px;padding:0;box-sizing:border-box;${toggle === 'box' ? 'background:color-mix(in srgb,currentColor 10%,transparent);border-radius:4px' : toggle === 'outline' ? 'border:1px solid color-mix(in srgb,currentColor 40%,transparent);border-radius:4px' : ''}}.${cls} summary::after{display:none}`
      : '')
/** An item of a divided block that is no motion mark. */
const ITEM = ':not([data-cm-m])'
/** The lines of a divided block for one layout: `x` (side by side), `y` (stacked) or `gN` (a grid of N columns). */
const lines = (sel: string, g: string) =>
  g === 'x'
    ? `${sel}>${ITEM}+${ITEM}{border-inline-start-width:1px}`
    : g === 'y'
      ? `${sel}>${ITEM}+${ITEM}{border-top-width:1px}`
      : `${sel}>:nth-child(n+${+g.slice(1) + 1} of ${ITEM}){border-top-width:1px}${g === 'g1' ? '' : `${sel}>:not(:nth-child(${g.slice(1)}n+1 of ${ITEM})){border-inline-start-width:1px}`}`
/** The lines of a layer that lays a divided block out another way: the ones written before go first, at the weight they were written with (the first item has none). */
export const turnedLines = (sel: string, g: string) =>
  `${sel}>${ITEM}+${ITEM}{border-width:0}${lines(sel, g)}`
/** The same, in the media block of a width layer. */
export const turnedAt = (v: keyof typeof ENDS, sel: string, g: string) =>
  `@media (max-width:${ENDS[v]}px){${turnedLines(sel, g)}}`
/** `divide`: a thin line where the items of a row, a column, a list or a grid touch. `sigs` is the layout of each layer, widest first (base, tablet, md, sm, phone), as `lines` takes it; a layer is written only where it differs from the one before. */
export const divideRules =
  (sigs: [string, string, string, string, string]) => (cls: string) => {
    let css = `.${cls}>${ITEM}{border:0 solid var(--s-line)}${lines(`.${cls}`, sigs[0])}`
    for (const [i, v] of WIDTH_LAYERS.entries())
      if (sigs[i + 1] !== sigs[i]) css += turnedAt(v, `.${cls}`, sigs[i + 1]!)
    return css
  }
/** The links of a menu answering a pointer or focus (style `linkHover`; the layers write the --s-lh-* values this reads). Radius and room are on every link, so nothing shifts on hover. */
export const linkHoverRules =
  (lh: NonNullable<Decl['linkHover']>[]) => (cls: string) => {
    const any = (f: (x: NonNullable<Decl['linkHover']>) => unknown) =>
      lh.some(f)
    const base = [
      any(x => x.radius !== undefined || x.pill) &&
        'border-radius:var(--s-lh-r,0)',
      any(x => x.pill) && 'padding:var(--s-lh-p,0)',
      `transition-property:color,background-color,text-decoration-color${any(x => x.lift !== undefined) ? ',transform' : ''};transition-duration:${any(x => x.ms !== undefined) ? 'var(--s-lh-ms,150ms)' : '150ms'}`,
    ].filter(Boolean)
    const hover = [
      any(x => x.bg) && 'background-color:var(--s-lh-bg,transparent)',
      any(x => x.color) && 'color:var(--s-lh-c,currentColor)',
      any(x => x.underline !== undefined) &&
        'text-decoration:var(--s-lh-u,none)',
      any(x => x.lift !== undefined) &&
        'transform:translateY(var(--s-lh-y,0px))',
    ].filter(Boolean)
    return `.${cls} a{${base.join(';')}}${hover.length ? `.${cls} a:where(:hover,:focus-visible){${hover.join(';')}}` : ''}`
  }
/** The split units of a text answering the pointer (style `unitHover`; its layer writes the --s-uh-* values this reads). The units are the motion's leaf `.cm-frag` spans: the letters, or the words when there are none. They exist only while the motion host has split the text, so with scripts off or reduced motion nothing lifts, and the text as a whole takes the colour. */
export const unitHoverRules = (colour: boolean) => (cls: string) =>
  `@media (hover:hover){@media (prefers-reduced-motion:no-preference){:where(.${cls}) .cm-frag{transition:translate .2s,color .2s}}.${cls} .cm-frag:not(:has(.cm-frag)):hover{translate:0 var(--s-uh-y)${colour ? ';color:var(--s-uh-c)' : ''}}${colour ? `.${cls}:not(:has(.cm-frag)):hover{color:var(--s-uh-c)}` : ''}}`
export const TIP_CSS =
  ':where([data-tip]){position:relative}[data-tip]::after{content:attr(data-tip);position:absolute;left:50%;bottom:calc(100% + 6px);translate:-50% 4px;z-index:60;width:max-content;max-width:min(240px,70vw);padding:4px 8px;border-radius:6px;background:var(--s-ink);color:var(--s-bg);font:500 12px/1.35 var(--s-body,system-ui,sans-serif);text-align:center;text-transform:none;letter-spacing:normal;font-style:normal;text-decoration:none;white-space:normal;opacity:0;visibility:hidden;pointer-events:none}' +
  '[data-tip]:is(:hover,:focus-visible)::after{opacity:1;visibility:visible;translate:-50% 0}@media (prefers-reduced-motion: no-preference){[data-tip]::after{transition-property:opacity,translate,visibility;transition-duration:.15s}}'

export const swap4 = <T>(v: T, order: number[]): T =>
  Array.isArray(v) && v.length === 4 ? (order.map(i => v[i]) as T) : v
export const neg = (x: number) => (x ? -x : 0)
/** Whether an `inset` left or right, in any layer, holds the block to a side of the glass: what moves it sideways then counts from that side in both directions. An inset with both holds it to neither: the page's direction picks the side of a block that does not fill the room between them. */
export const heldAside = (s: Node['style']): boolean =>
  declsOf(s ?? {}).some(
    d => (d.inset?.left === undefined) !== (d.inset?.right === undefined),
  )
/** A declaration set with its physical sides turned around, for a right-to-left page. `held`: the block's `move` stays as written (`heldAside`). */
export function mirror<D extends Decl | undefined>(d: D, held = false): D {
  if (!d) return d
  const o: Decl = { ...d }
  if (o.move && !held && !o.move.physical) {
    const { x } = o.move
    o.move = {
      ...o.move,
      x:
        typeof x === 'object'
          ? { ...x, n: neg(x.n) }
          : typeof x === 'number'
            ? neg(x)
            : x,
    } as Decl['move']
  }
  if (o.padding !== undefined) o.padding = swap4(o.padding, [0, 3, 2, 1])
  if (o.margin !== undefined) o.margin = swap4(o.margin, [0, 3, 2, 1])
  if (o.radius !== undefined) {
    const r = o.radius
    o.radius =
      typeof r === 'object' && !Array.isArray(r) && 'n' in r
        ? { ...r, n: swap4(r.n, [1, 0, 3, 2]) }
        : swap4(r, [1, 0, 3, 2])
  }
  if (o.border?.sides)
    o.border = {
      ...o.border,
      sides: o.border.sides.map(x =>
        x === 'left' ? 'right' : x === 'right' ? 'left' : x,
      ),
    }
  if (o.borderLeft || o.borderRight) {
    const { borderLeft: l, borderRight: r } = o
    delete o.borderLeft
    delete o.borderRight
    if (r) o.borderLeft = r
    if (l) o.borderRight = l
  }
  if (o.borderWidth !== undefined)
    o.borderWidth = swap4(o.borderWidth, [0, 3, 2, 1])
  if (o.gradient)
    o.gradient = { ...o.gradient, angle: (360 - o.gradient.angle) % 360 }
  // A site shadow ({ style }) is one shared value, so it is left as it is.
  const flip = <T extends object>(l: T): T =>
    'x' in l ? { ...l, x: neg(l.x as number) } : l
  if (Array.isArray(o.shadow)) o.shadow = o.shadow.map(flip)
  else if (typeof o.shadow === 'object') o.shadow = flip(o.shadow)
  if (o.summary) o.summary = mirror(o.summary as Decl) as Decl['summary']
  if (o.textShadow) o.textShadow = { ...o.textShadow, x: neg(o.textShadow.x) }
  if (o.gradient?.at)
    o.gradient = {
      ...o.gradient,
      at: o.gradient.at.replace(/left|right/, x =>
        x === 'left' ? 'right' : 'left',
      ) as never,
    }
  if (o.textFill)
    o.textFill = { ...o.textFill, angle: (360 - o.textFill.angle) % 360 }
  if (o.mask && (o.mask.edge === 'left' || o.mask.edge === 'right'))
    o.mask = { ...o.mask, edge: o.mask.edge === 'left' ? 'right' : 'left' }
  if (o.cut?.corners)
    o.cut = {
      ...o.cut,
      corners: o.cut.corners.map(
        x => ({ tl: 'tr', tr: 'tl', bl: 'br', br: 'bl' })[x] as typeof x,
      ),
    }
  return o as D
}
/** A declaration set with the `start` and `end` of its `inset` and `fade` as the left or right they are on this page. */
const sided = (d: Decl, rtl: boolean): Decl => {
  const [start, end] = rtl
    ? (['right', 'left'] as const)
    : (['left', 'right'] as const)
  const o: Decl = { ...d }
  if (o.inset?.start !== undefined || o.inset?.end !== undefined) {
    const { start: s, end: e, ...rest } = o.inset
    o.inset = {
      ...rest,
      ...(s !== undefined && { [start]: s }),
      ...(e !== undefined && { [end]: e }),
    }
  }
  if (o.fade === 'start') o.fade = start
  else if (o.fade === 'end') o.fade = end
  return o
}
/** The style a page writes: every layer turned around on a right-to-left page (`mirror`), and `start` and `end` as sides. */
export const pageStyle = (s: Node['style'], rtl: boolean): Node['style'] => {
  const held = heldAside(s)
  return mapLayers(s, d => sided(rtl ? mirror(d, held) : d, rtl))
}
const mapLayers = (s: Node['style'], turn: (d: Decl) => Decl): Node['style'] =>
  s &&
  Object.fromEntries(
    Object.entries(s).map(([k, v]) => [
      k,
      (k === 'when' || k === 'atWidth' || k === 'has') && Array.isArray(v)
        ? v.map(x => ({
            ...x,
            ...(x.decl && { decl: turn(x.decl) }),
            ...Object.fromEntries(
              k === 'when'
                ? whenDecls(x).map(([part, d]) => [part, turn(d)])
                : [],
            ),
          }))
        : typeof v === 'object'
          ? turn(v as Decl)
          : v,
    ]),
  )

/**
 * Names for the classes of a surface, made of what each one says and not of its place: a card put first then renames no other, and a
 * patch sends none again. Two keys with one hash get two names.
 */
export function classNames(hash = shortHash) {
  const names = new Map<string, string>()
  return (start: string, key: string): string => {
    const full = start + hash(key)
    let name = full
    for (let i = 1; (names.get(name) ?? key) !== key; i++) name = `${full}-${i}`
    names.set(name, key)
    return name
  }
}
