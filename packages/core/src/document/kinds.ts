import { CODE_NAMES } from './codeLanguages.ts'
import { declPaths, declsOf, scrollsBy } from './layers.ts'
import { drawsItems } from './tree.ts'
import { EMBED_PROVIDERS } from './embed.ts'
import { PAGE_MENUS } from './pageMenus.ts'
import { isObj } from './rules.ts'
import type { CoreKind, Decl, Kind, Node, StyleLayer } from './types.ts'

export const MAX_NODES = 2000
export const MAX_DEPTH = 12
/** Deepest nesting expanded, plain and through instances together. Far above `MAX_DEPTH`; past it nothing more is added and `over` is set, so no input can overflow the stack. */
export const DEPTH_GUARD = 64
/** The most rows one list shows: `rowsOf` stops here, so validation refuses a `repeat.max` or component `limit` above it. */
export const MAX_ROWS = 200
/** What a shape may hold: parts in a group, depth of groups in groups, characters of path data. */
export const SHAPE_LIMITS = { children: 32, depth: 4, path: 8000 } as const
/** No `~` or `.`, so an id can't collide with an expanded copy (`<id>~<n>`), a block copy (`<rootId>.<localId>`) or an unrolled component part (`<instanceId>.<partId>`). */
export const ID_RE = /^[a-z0-9]{1,20}$/

export const STYLE_GROUPS: Record<
  | 'LAYOUT'
  | 'BOX'
  | 'PAINT'
  | 'TYPE'
  | 'TYPE_MORE'
  | 'TEXT_FX'
  | 'BOX_FX'
  | 'POSITION'
  | 'TRANSFORM'
  | 'EFFECTS'
  | 'MOTION',
  readonly (keyof Decl)[]
> = {
  LAYOUT: ['direction', 'wrap', 'justify', 'align', 'gap'],
  BOX: [
    'width',
    'minWidth',
    'maxWidth',
    'height',
    'minHeight',
    'maxHeight',
    'aspect',
    'padding',
    'margin',
    'place',
    'order',
    'hidden',
    'float',
    'sticky',
    'pin',
    'overflow',
    'snap',
    'scrollbar',
    'scrollbarGutter',
    'scrollPadding',
    'overscroll',
    'edgeFade',
    'opacity',
    'keepWhole',
    'spanColumns',
  ],
  PAINT: [
    'bg',
    'bgImage',
    'bgClip',
    'border',
    'borderTop',
    'borderRight',
    'borderBottom',
    'borderLeft',
    'borderWidth',
    'borderColor',
    'radius',
    'shadow',
    'gradient',
    'blur',
    'surface',
  ],
  TYPE: [
    'color',
    'font',
    'size',
    'weight',
    'lineHeight',
    'letterSpacing',
    'italic',
    'underline',
    'upper',
    'textAlign',
    'strike',
    'underlineColor',
    'underlineOffset',
    'baseline',
    'figures',
    'smallCaps',
    'nowrap',
    'textShadow',
    'label',
  ],
  // Kept apart from TYPE so a run's own style (a span inside text) can't carry them.
  TYPE_MORE: [
    'fluidSize',
    'textColumns',
    'clampLines',
    'balance',
    'indent',
    'hyphens',
    'links',
  ],
  // Lettering effects, for a text and a button only (not for the containers that hold TYPE_MORE).
  TEXT_FX: ['textStroke', 'textFill', 'fitWidth'],
  // Surface effects, for the layout containers only; `queryWidth` makes the container the blocks inside ask about with `atWidth`.
  BOX_FX: ['grain', 'pulse', 'reveal', 'side', 'spotlight', 'queryWidth'],
  POSITION: ['position', 'inset', 'z'],
  TRANSFORM: ['move', 'rotate', 'scale', 'skew', 'flip', 'origin'],
  EFFECTS: [
    'filter',
    'backdropBlur',
    'blend',
    'clip',
    'cut',
    'fade',
    'mask',
    'appearAfter',
  ],
  MOTION: ['transition', 'animate'],
}

/** The days of a date field's `days`, in the order `Date` counts them. */
export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

export type PropField = {
  type:
    | 'number'
    | 'switch'
    | 'select'
    | 'url'
    | 'text'
    | 'textarea'
    | 'date'
    | 'list'
    | 'asset'
    | 'link'
    | 'id'
    | 'pattern'
    | 'geometry'
    | 'paint'
    | 'stroke'
    | 'marks'
    | 'record'
    | 'track'
    | 'options'
    | 'bound'
    | 'days'
    | 'scalar'
    | 'addresses'
    | 'levels'
    | 'search'
    | 'order'
  min?: number
  max?: number
  int?: boolean
  /** A text's fewest characters; absent, an empty text passes. */
  minLength?: number
  maxLength?: number
  options?: string[]
  required?: boolean
  /** The grammar of a setting whose value is an object, shown by `catalogue kinds id=<kind>`. At most 300 characters. */
  hint?: string
  /** Left out of the one-line kind listings an agent reads first (their size is pinned); still validated, compiled and shown in the kind's own settings. */
  unlisted?: boolean
  /** The words a switch takes beside on and off. */
  or?: string[]
}

export type KindSpec = {
  role: 'container' | 'leaf'
  parents: Kind[] | 'any'
  children?: { min: number; max: number; kinds?: Kind[] }
  tag(parent: Kind | null, w: Node, grand: Kind | null): string
  display(w: Node): string
  inner?: string[]
  props: Record<string, PropField>
  styles: (keyof Decl)[]
  /** Interaction layers beyond base, tablet, md, sm, phone, hover, dark and darkHover that this kind may style (`darkFocus` goes with `focus`; `focusWithin` is every container's and is not in this array, see `takesLayer`; the catalogue lists it). A row, column or box with a `link` also takes `focus` (and the `outline` decl): see `specFor`. */
  states: StyleLayer[]
  bindable: string[]
  repeatable: boolean
  label: string
  icon: string
}

const {
  LAYOUT,
  BOX,
  PAINT,
  TYPE,
  TYPE_MORE,
  TEXT_FX,
  BOX_FX,
  POSITION,
  TRANSFORM,
  EFFECTS,
  MOTION,
} = STYLE_GROUPS
/** The decls `darkHover` and `darkFocus` take (each only where the kind's light state layer takes it): paint, so a dark state restyles colour and nothing that moves or resizes a box. `darkFocus` also takes `outline`. */
export const DARK_STATE_STYLES: readonly (keyof Decl)[] = Object.freeze([
  ...PAINT,
  'color',
  'underlineColor',
  'textShadow',
  'markerColor',
  'mark',
  'placeholder',
] as (keyof Decl)[])
/** The decls the `disabled` layer takes (each only where the kind's base layer takes it): paint and `opacity`, a look that moves or resizes nothing. */
export const DISABLED_STYLES: readonly (keyof Decl)[] = Object.freeze([
  ...DARK_STATE_STYLES,
  'opacity',
] as (keyof Decl)[])
/** The decls the `md` and `sm` layers refuse (every other decl is written in their media block): a z-index is summed with a slot's or a placement's per layout, and clamped lines supply a display of their own, and neither is read for a band between two layouts. */
export const BAND_REFUSED: readonly (keyof Decl)[] = Object.freeze([
  'z',
  'clampLines',
] as (keyof Decl)[])
/** Marks a text, a block or a button as not available (a field has its own): `isOff` reads it. A button is switched off by the browser; a block's mark switches off nothing inside it. */
const disabled: PropField = {
  type: 'switch',
  hint: 'shown as not available; a block may hold no control that still works, and a link cannot be disabled',
}
/** What opens first, by kind: Position, Transform, Effects and Motion; `cursor`, `userSelect` and `pointerEvents` go with every kind. */
const FX = [
  ...POSITION,
  ...TRANSFORM,
  ...EFFECTS,
  ...MOTION,
  'cursor',
  'userSelect',
  'pointerEvents',
  'follow',
] as (keyof Decl)[]
const prop = (w: Node, k: string) => w.props?.[k]
const sel = (options: string[]): PropField => ({ type: 'select', options })
const pattern: PropField = { type: 'pattern' }
/** The arrow keys, Home and End move focus between the buttons and links inside the container (the base script's keys part). A tab list already does, and refuses it. */
const keys: PropField = sel(['arrows'])
/** The keys that press a button, with Ctrl (Cmd on a Mac): letters that no browser keeps for itself and no text field needs. */
const SHORTCUTS = 'bdefgijkopsu'.split('').map(x => `mod+${x}`)
/** The pointer's place, written on the container for the `follow` and `spotlight` styles of the blocks in it (scripts/pointerHost.ts). Unlisted: the one-line kind listings and the surface description it would grow are pinned. */
const track: PropField = {
  type: 'track',
  unlisted: true,
  hint: 'true: the pointer inside this block; "page": the pointer anywhere on the page',
}
/** The words `filter` matches a row or a button by (scripts/toolsHost.ts): a text, or bound to a field that holds a list of words. Unlisted, like `track`. */
const tag: PropField = { type: 'text', maxLength: 200, unlisted: true }
/** The words a button shows once `copy` or `more` has done its job, and while `more` works. */
const said: PropField = {
  type: 'text',
  minLength: 1,
  maxLength: 60,
  unlisted: true,
}
const ANY = { min: 0, max: Infinity }
const AS = [
  'div',
  'section',
  'article',
  'aside',
  'figure',
  'figcaption',
  'blockquote',
]
/** A link on a container: the block is drawn as one `a`, takes the `focus` layer and the `outline` decl, and holds no control or link of its own (validate/linked.ts). */
const linkOn: PropField = {
  type: 'link',
  hint: 'a page, url, email or file; the block becomes one link, takes style.focus and style.outline, and may hold no button, field, link or other control',
}

/** On a container: the links inside, in words and in buttons, mark themselves (a block is no link, so `true` is refused in validate/states.ts). */
const currentInside: PropField = {
  type: 'switch',
  or: ['auto'],
  hint: '"auto": each link inside to the open page is marked, and as the page scrolls the link to the part being read; style.current of the text or button is its look',
  unlisted: true,
}

export const LAYERS = ['popover-auto', 'popover-manual', 'dialog']
/** How a visitor may close a dialog: by a click outside or Escape, by Escape only, or by nothing but a control of its own. */
export const CLOSEDBY = ['any', 'closerequest', 'none']
export const COMMANDS = [
  'toggle-popover',
  'show-popover',
  'hide-popover',
  'show-modal',
  'close',
]
/** A link or a submit button that opens a layer by hover and focus alone: `opens` and `openOn` with no command, so its click stays the link's or the form's. */
export const opensOnHover = (
  b: Pick<Node, 'kind' | 'props' | 'bind'>,
): boolean => {
  const p: Record<string, unknown> = isObj(b.props) ? b.props : {}
  return (
    b.kind === 'button' &&
    p.openOn === 'hover' &&
    typeof p.opens === 'string' &&
    p.command === undefined &&
    (p.link !== undefined || b.bind?.link !== undefined || p.type === 'submit')
  )
}
/** The layers `b` opens: the one a link or a submit shows on hover, the one its own command names, or, with no command, each one a click trigger opens (`commandOf`, `nativeCommand`). */
export const openedBy = (
  b: Pick<Node, 'kind' | 'props' | 'on' | 'bind'>,
): string[] => {
  if (b.kind !== 'button') return []
  const p: Record<string, unknown> = isObj(b.props) ? b.props : {}
  if (opensOnHover(b)) return [p.opens as string]
  const ids: unknown[] =
    p.command !== undefined && p.opens !== undefined
      ? ['toggle-popover', 'show-popover', 'show-modal'].includes(
          `${p.command as string}`,
        )
        ? [p.opens]
        : []
      : (Array.isArray(b.on) ? b.on : []).map(t =>
          isObj(t) && t.on === 'click' && isObj(t.do) && 'open' in t.do
            ? t.do.open
            : undefined,
        )
  return ids.filter(id => typeof id === 'string')
}
/** Native layers: `layer` makes a container a popover or a `dialog`; `open` shows a popover when the page loads (a cookie bar). */
const LAYER_PROPS: Record<string, PropField> = {
  layer: sel(LAYERS),
  open: { type: 'switch' },
  closedBy: sel(CLOSEDBY),
}
/** Of what repeats: how many rows `more` shows at a time, or `turn` shows from one place; with `showFirst`, only the first `chunk` rows are drawn until a turn. */
const FEW: Record<string, PropField> = {
  chunk: { type: 'number', min: 1, max: 50, int: true, unlisted: true },
  showFirst: { type: 'switch', unlisted: true },
}
/** The style of a layer: the dim behind a dialog, and where a popover opens. Only the kinds that can be a layer take them. */
const LAYER_STYLES: (keyof Decl)[] = ['backdrop', 'anchor']
const isDialog = (w: Node) => prop(w, 'layer') === 'dialog'

/** A flow container: its tag comes from `as`, or `layer: dialog`, and a List's item is an `li`. */
/** The language of its words, where it is not the page's. */
const lang = { type: 'text', maxLength: 35, unlisted: true } as const
/** Explicit reading direction on a layout container, overriding the page's or an outer container's. */
const containerDirProp: PropField = { ...sel(['ltr', 'rtl']), unlisted: true }
/** What a screen reader takes a layout container for. Words that come into a `status` are read out. */
const containerRole: PropField = {
  ...sel(['status', 'toolbar', 'group']),
  unlisted: true,
}

/** What a page says first when it comes back with something wrong: it takes the focus and is read out. */
const alert = { type: 'switch' } as const
/** What a screen reader says each time the block's shown words change, without taking the focus. */
const announce = { type: 'switch', unlisted: true } as const

const flowTag = (parent: Kind | null, w: Node) =>
  parent === 'list'
    ? 'li'
    : isDialog(w)
      ? 'dialog'
      : String(prop(w, 'as') ?? 'div')

const leaf = (
  o: Omit<KindSpec, 'role' | 'parents' | 'repeatable' | 'states'> &
    Partial<Pick<KindSpec, 'parents' | 'repeatable' | 'states'>>,
): KindSpec => ({
  role: 'leaf',
  parents: 'any',
  repeatable: true,
  states: [],
  ...o,
})
const container = (
  o: Omit<KindSpec, 'role' | 'parents' | 'repeatable' | 'children' | 'states'> &
    Partial<Pick<KindSpec, 'parents' | 'children' | 'repeatable' | 'states'>>,
): KindSpec => ({
  role: 'container',
  parents: 'any',
  children: ANY,
  repeatable: true,
  states: [],
  ...o,
})

/** The settings of a button that a field of the row decides, each true or false. */
export const ROW_PROPS = ['pressed', 'current', 'disabled'] as const
/** The props a live list's row script fills from a field of the row, by kind (a text run is the other: its words and address). Validation refuses the rest; the compiler's `ROW_ATTR` marks these, and a test holds the two together. */
const rowFilled: Record<string, readonly string[]> = {
  image: ['src', 'link'],
  button: ['label', 'link', ...ROW_PROPS],
  row: ['link'],
  column: ['link'],
  box: ['link'],
}
export const ROW_FILLED: Readonly<typeof rowFilled> = rowFilled

/** Every other module reads what a kind allows from this one table. */
export const KINDS: Record<CoreKind, KindSpec> = {
  free: container({
    parents: [
      'free',
      'box',
      'row',
      'column',
      'grid',
      'list',
      'table-cell',
      'form',
      'details',
    ],
    tag: (p, w) => (p === 'list' ? 'li' : isDialog(w) ? 'dialog' : 'div'),
    display: () => 'grid',
    props: {
      cols: { type: 'number', min: 1, max: 24 },
      pattern,
      track,
      ...LAYER_PROPS,
    },
    styles: [
      ...BOX,
      ...PAINT,
      ...EFFECTS,
      ...MOTION,
      'cursor',
      'userSelect',
      'pointerEvents',
      ...BOX_FX,
      ...LAYER_STYLES,
    ],
    states: ['open'],
    bindable: [],
    label: 'Free',
    icon: 'layout',
  }),
  box: container({
    tag: flowTag,
    display: () => 'block',
    // `content: "item"` marks the box that holds a page's body; the compiler fills it.
    props: {
      as: sel(AS),
      dir: containerDirProp,
      role: containerRole,
      pattern,
      track,
      tag,
      content: sel(['item']),
      link: linkOn,
      tabs: sel(['list', 'panel']),
      keys,
      current: currentInside,
      labelledBy: { type: 'id' },
      alert,
      announce,
      disabled,
      ...LAYER_PROPS,
    },
    styles: [
      ...BOX,
      ...PAINT,
      ...TYPE,
      ...FX,
      ...TYPE_MORE,
      ...BOX_FX,
      ...LAYER_STYLES,
      'arrow',
    ],
    states: ['open', 'disabled'],
    bindable: ['tag', 'link'],
    label: 'Box',
    icon: 'square',
  }),
  row: container({
    tag: (p, w) =>
      p === 'list'
        ? 'li'
        : isDialog(w)
          ? 'dialog'
          : ['nav', 'breadcrumb'].includes(String(prop(w, 'as')))
            ? 'nav'
            : 'div',
    display: () => 'flex',
    // `breadcrumb` is a nav named "Breadcrumb" in the page's language, with a "/" drawn between its items
    props: {
      as: sel(['div', 'nav', 'breadcrumb']),
      dir: containerDirProp,
      role: containerRole,
      divide: { type: 'switch' },
      link: linkOn,
      pattern,
      track,
      tag,
      tabs: sel(['list', 'panel']),
      keys,
      current: currentInside,
      labelledBy: { type: 'id' },
      alert,
      announce,
      disabled,
      ...LAYER_PROPS,
    },
    styles: [
      ...LAYOUT,
      ...BOX,
      ...PAINT,
      ...TYPE,
      ...FX,
      ...TYPE_MORE,
      ...BOX_FX,
      ...LAYER_STYLES,
    ],
    states: ['open', 'disabled'],
    bindable: ['tag', 'link'],
    label: 'Side by side',
    icon: 'columns',
  }),
  column: container({
    tag: flowTag,
    display: () => 'flex',
    props: {
      as: sel(AS),
      dir: containerDirProp,
      role: containerRole,
      side: sel(['left']),
      divide: { type: 'switch' },
      link: linkOn,
      pattern,
      track,
      tag,
      tabs: sel(['list', 'panel']),
      keys,
      current: currentInside,
      labelledBy: { type: 'id' },
      alert,
      announce,
      disabled,
      ...LAYER_PROPS,
    },
    styles: [
      ...LAYOUT,
      ...BOX,
      ...PAINT,
      ...TYPE,
      ...FX,
      ...TYPE_MORE,
      ...BOX_FX,
      ...LAYER_STYLES,
    ],
    states: ['open', 'disabled'],
    bindable: ['tag', 'link'],
    label: 'Stack',
    icon: 'rows',
  }),
  grid: container({
    // one that repeats is a list, so a screen reader hears how many items it has
    tag: (p, w) => (drawsItems(w) ? 'ul' : p === 'list' ? 'li' : 'div'),
    display: () => 'grid',
    props: {
      cols: { type: 'number', min: 1, max: 12 },
      tabletCols: { type: 'number', min: 1, max: 12 },
      phoneCols: { type: 'number', min: 1, max: 12 },
      dir: containerDirProp,
      role: containerRole,
      // a thin line between the items (`--s-line`), where they touch
      divide: { type: 'switch' },
      current: currentInside,
      track,
      tag,
      announce,
      disabled,
      ...FEW,
    },
    styles: [
      'gap',
      'rowGap',
      'align',
      ...BOX,
      ...PAINT,
      ...POSITION,
      ...EFFECTS,
      ...MOTION,
      'cursor',
      'userSelect',
      'pointerEvents',
      'columns',
      'rows',
      'areas',
      ...BOX_FX,
    ],
    states: ['disabled'],
    bindable: ['tag'],
    label: 'Grid',
    icon: 'grid',
  }),
  list: container({
    // One template child when it repeats, up to 200 static ones otherwise; validation checks which.
    children: { min: 1, max: 200, kinds: ['box', 'row', 'column', 'grid'] },
    tag: (_p, w) => {
      const m = w.props?.marker ?? w.repeat?.marker
      return m === 'decimal' ||
        m === 'decimal-leading-zero' ||
        m === 'lower-roman' ||
        m === 'upper-roman' ||
        m === 'lower-alpha' ||
        m === 'persian' ||
        m === 'arabic-indic'
        ? 'ol'
        : 'ul'
    },
    display: () => 'flex',
    props: {
      marker: sel([
        'none',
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
      ]),
      reversed: { type: 'switch' },
      start: { type: 'number', min: 1, max: 9999, int: true },
      divide: { type: 'switch' },
      keys,
      current: currentInside,
      ...FEW,
      // the rows are the pages of the site that hold the words typed in a field
      search: { type: 'search', unlisted: true },
    },
    styles: [...LAYOUT, ...BOX, ...PAINT, ...TYPE, ...FX, ...TYPE_MORE],
    bindable: [],
    label: 'List',
    icon: 'list',
  }),
  table: container({
    children: { min: 0, max: Infinity, kinds: ['table-row'] },
    tag: () => 'table',
    display: () => 'table',
    inner: ['tbody'],
    // `rowHeader`: the first cell of each row names the row. `caption` is the table's own name, drawn above it.
    props: {
      header: { type: 'switch' },
      rowHeader: { type: 'switch' },
      caption: { type: 'text', maxLength: 200 },
      ...FEW,
    },
    styles: [...BOX, ...PAINT, ...TYPE, ...FX, ...TYPE_MORE],
    bindable: [],
    label: 'Table',
    icon: 'table',
  }),
  'table-row': container({
    parents: ['table'],
    children: { min: 0, max: Infinity, kinds: ['table-cell'] },
    tag: () => 'tr',
    display: () => 'table-row',
    props: {},
    styles: [...PAINT, ...MOTION, 'cursor', 'userSelect', 'pointerEvents'],
    bindable: [],
    label: 'Table row',
    icon: 'rows',
  }),
  'table-cell': container({
    parents: ['table-row'],
    // `th` in a header row needs the table and row index, which the renderer decides.
    tag: () => 'td',
    display: () => 'table-cell',
    props: {
      span: { type: 'number', min: 1, max: 12 },
      // the order a server put the rows in, said by the header cell of the column (`aria-sort`)
      sorted: {
        type: 'order',
        unlisted: true,
        hint: 'a header cell only: "asc" or "desc", or {"value":"<site value>","asc":"<its text>","desc":"<its text>"} with at least one of the two',
      },
    },
    styles: [
      ...BOX,
      ...PAINT,
      ...TYPE,
      ...TYPE_MORE,
      'cursor',
      'userSelect',
      'pointerEvents',
    ],
    bindable: [],
    label: 'Table cell',
    icon: 'square',
  }),
  text: leaf({
    tag: (_p, w) =>
      prop(w, 'level') === 'code' ? 'pre' : String(prop(w, 'level') ?? 'p'),
    display: w =>
      prop(w, 'level') === 'span'
        ? declsOf(w.style).some(d => d.truncate === true)
          ? 'inline-block'
          : 'inline'
        : 'block',
    // `current` marks the item that is the open page (aria-current="page"), the last crumb of a trail
    props: {
      level: sel(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'span', 'code']),
      runs: { type: 'list', max: 50, maxLength: 5000 },
      textStyle: { type: 'text', maxLength: 32 },
      current: { type: 'switch', or: ['auto'] },
      disabled,
      // the text's own direction, as `dir`: `auto` takes it from the first strong letter (a field's words in another script than the page's)
      dir: { ...sel(['auto', 'ltr', 'rtl']), unlisted: true },
      // of a code text, whose words the build colours by it
      language: { ...sel(CODE_NAMES), unlisted: true },
      // a heading's own address on the page (`/guide#old-history`), written as given
      anchor: { type: 'text', maxLength: 64, unlisted: true },
      lang,
      // words for a screen reader only (the class `s-vh`): validate/tree.ts refuses a link in them, and a motion
      visuallyHidden: { type: 'switch', unlisted: true },
      announce,
      // Provenance (`sample` is true until the words are edited and false after; `chrome` is the block's own wording).
      sample: { type: 'switch' },
      chrome: { type: 'switch' },
    },
    styles: [
      ...BOX,
      ...PAINT,
      ...TYPE,
      ...FX,
      ...TYPE_MORE,
      ...TEXT_FX,
      'unitHover',
      'truncate',
      'dropCap',
      'hangQuotes',
      'overflowWrap',
      'preWrap',
    ],
    states: ['current', 'disabled'],
    bindable: ['text', 'link'],
    label: 'Text',
    icon: 'type',
  }),
  image: leaf({
    tag: () => 'img',
    display: () => 'block',
    props: {
      assetId: { type: 'asset' },
      src: { type: 'url' },
      alt: { type: 'text', maxLength: 300 },
      fallback: { type: 'text', maxLength: 300 },
      fit: sel(['cover', 'contain']),
      width: { type: 'number', min: 1, max: 8192, int: true },
      height: { type: 'number', min: 1, max: 8192, int: true },
      // With a `link` the picture is wrapped in an `a` (the picture's `alt` names it); the `a` takes no part in the layout.
      link: { type: 'link', unlisted: true },
    },
    styles: [...BOX, ...PAINT, ...FX, 'fit', 'focus'],
    bindable: ['src', 'alt', 'fallback', 'link'],
    label: 'Image',
    icon: 'image',
  }),
  icon: leaf({
    // With a `link` (set, or bound to a field) the icon is an `a`, named by `label`; without one it is a plain, decorative span.
    tag: (_p, w) =>
      prop(w, 'link') !== undefined || w.bind?.link !== undefined
        ? 'a'
        : 'span',
    display: () => 'inline-flex',
    inner: ['svg'],
    props: {
      name: {
        type: 'text',
        maxLength: 80,
        hint: 'a built-in name (star) or an Iconify set:name (lucide:camera)',
      },
      link: { type: 'link' },
      label: { type: 'text', maxLength: 120 },
    },
    styles: [...BOX, ...PAINT, 'color', 'size', ...FX, 'outline'],
    states: ['focus', 'pressed'],
    bindable: ['link'],
    label: 'Icon',
    icon: 'star',
  }),
  button: leaf({
    tag: () => 'a',
    display: () => 'inline-flex',
    props: {
      link: { type: 'link' },
      label: { type: 'text', maxLength: 120 },
      lang,
      download: { type: 'switch' },
      opens: { type: 'id' },
      command: sel(COMMANDS),
      openOn: {
        ...sel(['hover']),
        hint: 'with a command that opens a popover, or with opens alone on a link or a submit button: opens it when the mouse rests on the button or the keyboard focus comes to it',
      },
      tabs: sel(['tab']),
      icon: { type: 'text', maxLength: 80 },
      iconOnly: { type: 'switch' },
      iconAfter: { type: 'switch' },
      // marks the button as the open page (aria-current="page"), which its `current` layer dresses; `auto` marks it only where its link is the open page or the part being read
      current: { type: 'switch', or: ['auto'] },
      pressed: {
        type: 'switch',
        hint: 'a button that is on or off (aria-pressed), with the current layer as its look while on; it follows the state its click sets or toggles, or the site value it sets',
      },
      disabled,
      shortcut: {
        ...sel(SHORTCUTS),
        unlisted: true,
        hint: 'a key that presses the button from anywhere on the page: mod is Ctrl, or Cmd on a Mac',
      },
      // `button`: a link-less button in a form does not submit it; `submit`: a button that closes a dialog (`command: "close"`) in a form also submits it
      type: {
        ...sel(['button', 'submit']),
        hint: 'in a form: button does not submit it; submit does, also on a button that closes a dialog',
      },
      // Provenance (a default label the owner has not written over yet).
      sample: { type: 'switch' },
      tag,
      done: said,
      busy: said,
    },
    // Up to 4 shapes drawn behind the label (each `behind` at every layout).
    children: { min: 0, max: 4, kinds: ['shape'] },
    styles: [
      ...BOX,
      'justify',
      'align',
      'gap',
      'iconSize',
      ...PAINT,
      ...TYPE,
      ...FX,
      ...TYPE_MORE,
      ...TEXT_FX,
      'outline',
      'colorScheme',
    ],
    states: ['pressed', 'focus', 'current', 'expanded', 'disabled'],
    bindable: ['label', 'link', 'tag', 'pressed', 'current', 'disabled'],
    label: 'Button',
    icon: 'mouse-pointer',
  }),
  divider: leaf({
    tag: () => 'hr',
    display: () => 'block',
    props: {},
    styles: [...BOX, 'border', ...FX],
    bindable: [],
    label: 'Divider',
    icon: 'minus',
  }),
  embed: leaf({
    tag: () => 'div',
    display: () => 'block',
    repeatable: false,
    props: {
      provider: { ...sel([...EMBED_PROVIDERS]), required: true },
      id: { type: 'text', maxLength: 200, required: true },
    },
    styles: [...BOX, ...PAINT, ...FX],
    bindable: [],
    label: 'Embed',
    icon: 'video',
  }),
  // A page part a person's module draws once the page has loaded; its children are the static fallback the page shows until then, and when the module fails.
  island: container({
    tag: () => 'div',
    display: () => 'block',
    repeatable: false,
    props: {
      island: { type: 'text', maxLength: 32, required: true },
      settings: {
        type: 'record',
        hint: "Values by the island's setting keys.",
      },
      run: sel(['in-page', 'framed']),
    },
    styles: [...BOX, ...PAINT, ...FX],
    bindable: [],
    label: 'Island',
    icon: 'puzzle',
  }),
  video: leaf({
    tag: () => 'video',
    display: () => 'block',
    props: {
      assetId: { type: 'asset' },
      poster: { type: 'asset' },
      controls: { type: 'switch' },
      loop: { type: 'switch' },
      muted: { type: 'switch' },
      autoplay: { type: 'switch' },
      playing: {
        type: 'text',
        maxLength: 32,
        hint: 'With autoplay: the name of an on-off state around the video, which says whether it plays.',
      },
    },
    styles: [...BOX, ...PAINT, ...FX, 'fit', 'focus'],
    bindable: [],
    label: 'Video',
    icon: 'video',
  }),
  menu: leaf({
    tag: () => 'nav',
    display: () => 'flex',
    inner: ['a'],
    // `currentMark` draws the open page's entry: an arrow or a dot before it, or brackets round it; `rows: lines` sets each entry on its own ruled row
    props: {
      which: sel(['menu', 'footer', 'languages', ...PAGE_MENUS]),
      // `groups` and `next` list the pages at or below it, and `page` the headings of these levels (2 and 3 when unset)
      under: { type: 'addresses', max: 20, unlisted: true },
      levels: { type: 'levels', unlisted: true },
      half: sel(['first', 'second']),
      currentMark: sel(['arrow', 'brackets', 'dot']),
      rows: sel(['lines']),
      numbers: sel(['on']),
      links: sel(['inherit']),
      icons: sel(['on']),
      // `limit` shows the first N links; `viewAll` ends the list with one more link (named by `viewAllLabel`, else the page's title). `as: dropdown` folds the links into a native disclosure that opens `down` (absent) or `up`.
      limit: { type: 'number', min: 1, max: 50, int: true },
      viewAll: { type: 'link' },
      viewAllLabel: { type: 'text', maxLength: 60 },
      as: sel(['dropdown']),
      drop: sel(['down', 'up']),
      // `foldOn` folds the links behind a menu button up to the end of the width layer it names (it always renders the dropdown markup); in a wider window they show in a row
      foldOn: sel(['phone', 'sm', 'md', 'tablet']),
      // the folded menu's button: the glyph alone (`icon`), on a grey square (`box`) or in an outlined square (`outline`); the word "Menu" stays for screen readers. It applies to a menu with `foldOn`; a plain `as: dropdown` draws no glyph, so a site that sets `toggle` there is refused (`validate/rows.ts`)
      toggle: sel(['icon', 'box', 'outline']),
    },
    styles: [...LAYOUT, ...BOX, ...TYPE, ...FX, ...TYPE_MORE, 'linkHover'],
    states: ['current'],
    bindable: [],
    label: 'Menu',
    icon: 'menu',
  }),
  form: container({
    children: {
      min: 0,
      max: Infinity,
      kinds: [
        'field',
        'button',
        'text',
        'free',
        'row',
        'column',
        'grid',
        'box',
      ],
    },
    tag: () => 'form',
    display: () => 'flex',
    inner: ['input'],
    props: {
      formId: { type: 'text', maxLength: 60 },
      // `server`: the browser refuses nothing, and the page that comes back says what is wrong
      validate: sel(['browser', 'server']),
    },
    styles: [
      ...LAYOUT,
      ...BOX,
      ...PAINT,
      ...TYPE,
      ...FX,
      ...TYPE_MORE,
      'queryWidth',
    ],
    bindable: [],
    label: 'Form',
    icon: 'mail',
  }),
  field: leaf({
    // a row, column, grid or box may group fields (Name and Email side by side), but some form above must hold them: see validate/tree.ts
    parents: ['form', 'row', 'column', 'grid', 'box'],
    tag: () => 'label',
    display: () => 'flex',
    inner: ['input', 'textarea'],
    props: {
      name: sel(['name', 'email', 'subject', 'message']),
      label: { type: 'text', maxLength: 80 },
      // parameter description, for a field a tool takes
      description: { type: 'text' },
      placeholder: { type: 'text', maxLength: 80 },
      required: { type: 'switch' },
      // `key` names the field for a live node's `send` (a lower-case letter, then up to 31 letters or digits); `input` is the kind of input
      key: { type: 'text', maxLength: 32 },
      // `post` is the name a static form sends the field under (same grammar); with none it sends `email`, `message`, `subject` or `name`
      post: { type: 'text', maxLength: 32 },
      input: sel([
        'text',
        'email',
        'password',
        'search',
        'number',
        'date',
        'time',
        'select',
        'checkbox',
        'radio',
        'switch',
        'range',
        'tel',
        'file',
      ]),
      // help under the control, read out with it; what is wrong with the answer, which marks the control invalid
      hint: { type: 'text', maxLength: 200 },
      error: { type: 'text', maxLength: 200 },
      // HTML's words for what a browser may fill in, for example "tel" or "shipping postal-code": checked in validate/tree.ts
      autocomplete: { type: 'text', maxLength: 80 },
      // the choices of a `select` or `radio` (1 to 50, each { value, label }; a select option may add `group`, the label of the `<optgroup>` it is written in), and the bounds of a `number`, `date`, `time` or `range`: checked with `input` in validate/tree.ts
      options: {
        type: 'options',
        hint: 'a list of {"value","label"}; a select option may add "group"',
      },
      min: { type: 'bound' },
      max: { type: 'bound' },
      step: { type: 'bound' },
      // the days of the week a date field takes; `min` and `max` of one may also be "today", the visitor's own day
      days: {
        type: 'days',
        options: [...WEEKDAYS],
        hint: 'a date field only: 1 to 6 of the days that can be chosen',
        unlisted: true,
      },
      // `disabled` leaves the control out of every reader of the form; `checked` starts a checkbox or a switch ticked; `value` is the option a radio or a select starts on (text), the number a range starts at (a list: one handle for each) or the text another input starts with (not a password, checkbox or switch): all checked with `input` in validate/tree.ts; `value` is left out of the surface's describe text in surface/src/describe.ts
      disabled: { type: 'switch', hint: 'left out of what the form sends' },
      checked: {
        type: 'switch',
        hint: 'a checkbox or a switch only: starts ticked',
      },
      // 5,000 for a message, whose textarea shows a long answer back; 500 for any other (validate/tree.ts)
      value: {
        type: 'scalar',
        maxLength: 5000,
        hint: 'a radio or a select: the option it starts on, one of its options; a range: the number it starts at, or a list of 2 to 10 for as many handles; a text, email, search, number, date or time input or a message: the text it starts with (a tool and a live send read a range or a number as a number, the others as text)',
      },
      // the direction of what is typed, on the control: a phone number or an email in a page that runs from right to left
      dir: { ...sel(['ltr', 'rtl']), unlisted: true },
      // a range only: which way it runs
      orientation: { ...sel(['horizontal', 'vertical']), unlisted: true },
      // a file field only: what may be chosen (`accept` in HTML, a word Culm has for a finding), and whether more than one may (validate/tree.ts)
      fileTypes: {
        type: 'text',
        maxLength: 200,
        hint: 'a file field only: what may be chosen, for example ".pdf,image/*"',
        unlisted: true,
      },
      multiple: {
        type: 'switch',
        hint: 'a file field only: more than one file may be chosen',
        unlisted: true,
      },
      // a date field only: chosen in this calendar, sent as YYYY-MM-DD all the same
      calendar: { ...sel(['persian']), unlisted: true },
      // a message field's textarea shows this many lines (default 3): checked with `input` in validate/tree.ts
      rows: {
        type: 'number',
        min: 1,
        max: 20,
        int: true,
        hint: 'a message field only: how many lines its box shows (default 3)',
      },
      // a name from core's icon table, drawn at the end of a select that sets `style.base.appearance` to none: checked with `input` in validate/tree.ts
      icon: {
        type: 'text',
        maxLength: 40,
        hint: 'a select: an icon of core, drawn at its end (needs style.base.appearance none); a file field: the icon that is its button (needs it too)',
      },
    },
    styles: [
      ...BOX,
      ...PAINT,
      ...TYPE,
      ...FX,
      ...TYPE_MORE,
      'input',
      'outline',
      'appearance',
      'mark',
      'gap',
      'direction',
      'legend',
      'placeholder',
      'colorScheme',
      'fieldSizing',
      'resize',
    ],
    states: ['focus', 'checked', 'invalid', 'disabled'],
    bindable: ['value', 'checked'],
    label: 'Field',
    icon: 'text-cursor',
  }),
  details: container({
    tag: () => 'details',
    display: () => 'block',
    inner: ['summary'],
    props: {
      name: { type: 'text', maxLength: 32 },
      open: { type: 'switch' },
      summary: { type: 'text', maxLength: 200 },
      marker: sel(['default', 'none', 'chevron-end', 'chevron', 'plus']),
      markerMs: { type: 'number', min: 0, max: 1000, int: true },
      // an icon after the summary's words, turned over while open when `turn` is set: checked with the summary in validate/tree.ts
      summaryIcon: {
        type: 'record',
        hint: '{"name","size"?:8-64,"color"?,"turn"?:true}',
      },
      foldOn: sel(['phone', 'sm', 'md', 'tablet', 'always', 'never']),
      sample: { type: 'switch' },
    },
    styles: [
      ...BOX,
      ...PAINT,
      ...TYPE,
      ...FX,
      ...TYPE_MORE,
      'summary',
      'markerColor',
      'outline',
    ],
    states: ['open', 'focus'],
    bindable: ['summary'],
    label: 'Details',
    icon: 'chevron-down',
  }),
  // A vector drawing, SVG-like. A leaf that may hold only shapes (a group's parts). Never text, never a tip.
  shape: leaf({
    tag: () => 'svg',
    display: () => 'block',
    children: { min: 0, max: SHAPE_LIMITS.children, kinds: ['shape'] },
    props: {
      geometry: {
        type: 'geometry',
        required: true,
        hint: 'rect|ellipse|polygon|star|line|blob|path|group|scene|curve{points}|arc{start,end,inner?}|wave{amp,freq}|chart{chart,series,labels?}|diagram{nodes,edges,dir?}|contours{seed,bands?}|stamp{text,center?}',
      },
      fill: {
        type: 'paint',
        hint: 'Site colour, #rrggbb, "currentColor" (the text colour around the shape), {from,to,angle?,radial?:[cx,cy,r]}, {stops:[{color,at,alpha?}],angle?,radial?}, or "none".',
      },
      stroke: {
        type: 'stroke',
        hint: '{color (or "currentColor"), width 0-200, dash?:[on,off], cap?:"butt"|"round"|"square", join?:"miter"|"round"|"bevel", vectorEffect?:"none"|"non-scaling-stroke"}',
      },
      marks: {
        type: 'marks',
        hint: 'Compact marks [{rect|circle|ellipse|line|curve|arc|wave|grid|path|label, fill?, stroke?, opacity?, blur?, rotate?, repeat?}] (max 64, 256 expanded).',
      },
      blur: { type: 'number', min: 0, max: 40 },
      grain: { type: 'number', min: 0, max: 1 },
      opacity: { type: 'number', min: 0, max: 1 },
      shadow: { type: 'text', maxLength: 32 },
      fit: sel(['contain', 'cover', 'stretch']),
      label: { type: 'text', maxLength: 120 },
    },
    styles: [...BOX, ...FX, 'arrow'],
    // a chart has no tip: its label is what a screen reader hears
    bindable: ['label'],
    label: 'Shape',
    icon: 'shapes',
  }),
  // Stands in for its component's tree; expand() unrolls it, so nothing renders it.
  instance: container({
    tag: () => 'div',
    display: () => 'block',
    props: {},
    styles: [],
    repeatable: false,
    bindable: [],
    label: 'Component',
    icon: 'package',
  }),
}

/** Any block that draws a box can carry a tooltip. Not those drawn as a void element (image, video, divider), which cannot hold the tip, nor a table row or the stand-in for a component. */
for (const k of Object.keys(KINDS) as CoreKind[])
  if (
    ![
      'image',
      'video',
      'divider',
      'table-row',
      'instance',
      'shape',
      'island',
    ].includes(k)
  ) {
    KINDS[k].props = {
      ...KINDS[k].props,
      tip: { type: 'text', maxLength: 120 },
    }
    KINDS[k].bindable = [...KINDS[k].bindable, 'tip']
    rowFilled[k] = [...(rowFilled[k] ?? []), 'tip']
  }

/**
 * Freezes everything reachable from `v`. Shared objects (ANY, the option lists) are met more than once and
 * frozen once; functions are left alone. `sel()` keeps the array it is given, so LAYERS and COMMANDS are
 * frozen too, as a side effect: they are read-only for every importer. The embed kind holds a copy of
 * EMBED_PROVIDERS, which embed.ts freezes itself. An object that was already frozen is still searched, so
 * nothing below it stays open.
 */
function deepFreeze(v: unknown, seen = new Set<unknown>()): void {
  if (typeof v !== 'object' || v === null || seen.has(v)) return
  seen.add(v)
  Object.freeze(v)
  for (const x of Object.values(v)) deepFreeze(x, seen)
}
deepFreeze(KINDS)

/** Whether a block of this kind may carry `repeat`: of the kinds of Culm a list, a table and a grid, and a plug-in's container that says so. */
export const canRepeat = (spec: KindSpec, kind: string) =>
  spec.repeatable &&
  spec.role === 'container' &&
  (!Object.hasOwn(KINDS, kind) || ['list', 'table', 'grid'].includes(kind))

/** The spec of a core kind, or of a kind the caller's plug-ins add (`extra`); undefined for any other name. */
export function kindSpec(
  kind: Kind,
  extra?: ReadonlyMap<string, KindSpec>,
): KindSpec | undefined {
  return Object.hasOwn(KINDS, kind) ? KINDS[kind as CoreKind] : extra?.get(kind)
}

/** The containers whose `link` makes them an `a`. */
export const LINKABLE: readonly Kind[] = ['row', 'column', 'box']

/** The layout containers that take an explicit reading direction (`props.dir`: `"ltr"` or `"rtl"`). */
export const DIR_CONTAINERS: readonly Kind[] = ['row', 'column', 'grid', 'box']

/** Explicit container direction (`"ltr"` or `"rtl"`) on a `row`, `column`, `grid` or `box`, or undefined. */
export const containerDir = (
  w: Pick<Node, 'kind' | 'props'>,
): 'ltr' | 'rtl' | undefined =>
  DIR_CONTAINERS.includes(w.kind) &&
  (w.props?.dir === 'ltr' || w.props?.dir === 'rtl')
    ? w.props.dir
    : undefined

/** Whether a node of a linkable kind carries a `link`, its own or one a field fills: it is a link, so it takes keyboard focus. */
export const isLinked = (w: Pick<Node, 'kind' | 'props' | 'bind'>): boolean =>
  LINKABLE.includes(w.kind) &&
  (w.props?.link !== undefined || w.bind?.link !== undefined)

const OFF_KINDS: readonly Kind[] = [
  'text',
  'row',
  'column',
  'box',
  'grid',
  'button',
]
/** Whether a text, a row, column, box or grid, or a button has `disabled` on (a field's is its control's own). */
export const isOff = (w: Pick<Node, 'kind' | 'props' | 'style'>): boolean =>
  OFF_KINDS.includes(w.kind) &&
  w.props?.disabled === true &&
  // one that a `when` entry switches on is off only for now
  !(
    Array.isArray(w.style?.when) &&
    w.style.when.some(x => x?.props?.disabled === false)
  )

/** Whether a block of this kind takes keyboard focus where it scrolls: a core container with no focus of its own (a details' focus is its summary's). */
export const focusScrolls = (
  kind: Kind,
  extra?: ReadonlyMap<string, KindSpec>,
) => {
  const spec = kindSpec(kind, extra)
  return (
    !!spec &&
    spec === KINDS[kind as CoreKind] &&
    spec.role === 'container' &&
    spec.styles.includes('overflow') &&
    !spec.states.includes('focus')
  )
}
/** Whether some layer of a style makes its block scroll on a screen; a browser gives such a block keyboard focus. */
export const scrolls = (style: unknown): boolean =>
  declPaths(style as Node['style']).some(
    ([at, d]) => at !== 'style.print' && scrollsBy(d),
  )

const linkedSpecs = new WeakMap<KindSpec, KindSpec>()
/**
 * The spec a node is judged and compiled by. A row, column or box with a `link` (`linked`) is an `a` that takes focus, so it also takes the `focus` layer
 * (and `darkFocus` with it) and the `outline` decl, and so does a container that scrolls (`scrolling`); without either it keeps refusing both.
 * Every other kind, and a plug-in's, is its own spec.
 */
export function specFor(
  kind: Kind,
  linked: boolean,
  extra?: ReadonlyMap<string, KindSpec>,
  scrolling = false,
): KindSpec | undefined {
  const spec = kindSpec(kind, extra)
  if (
    !spec ||
    spec !== KINDS[kind as CoreKind] ||
    !(
      (linked && LINKABLE.includes(kind)) ||
      (scrolling && focusScrolls(kind, extra))
    )
  )
    return spec
  let out = linkedSpecs.get(spec)
  if (!out) {
    out = Object.freeze({
      ...spec,
      styles: [...spec.styles, 'outline'] as (keyof Decl)[],
      states: [...spec.states, 'focus'] as StyleLayer[],
    }) as KindSpec
    linkedSpecs.set(spec, out)
  }
  return out
}

/** Whether a kind takes a layer beyond the ones every kind has: it lists the layer in `states` (`darkFocus` goes with `focus`), or the layer is `focusWithin` and the kind is a container. */
export const takesLayer = (spec: KindSpec, layer: StyleLayer): boolean =>
  layer === 'focusWithin'
    ? spec.role === 'container'
    : spec.states.includes(layer === 'darkFocus' ? 'focus' : layer)
