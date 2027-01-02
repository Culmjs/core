import {
  type Kind,
  type Language,
  type KindSpec,
  type Look,
  type Node,
  type Problem,
  type SiteDocument,
  type SurfaceProfile,
} from '../document/index.ts'
import { LAYERS } from '../document/kinds.ts'
import type { Follow } from '../document/follows.ts'
import { isObj } from '../document/rules.ts'
import { type TabAttrs } from '../document/tabs.ts'
import { STATE_NAME, lastsOk, stateNameOk } from '../style/decl.ts'
import { type HtmlNode } from './html.ts'
import type { SiteParts } from './siteParts.ts'
import { ICONS } from './icons.ts'
import {
  ICON_NAME_RE,
  iconElements,
  siteIcon,
  type SiteIcons,
} from './siteIcon.ts'
import { type Alternate, type Links } from './links.ts'
import { type Picture, type PictureMark, type PicturePlan } from './pictures.ts'
import { type SiteFonts } from '../style/fonts.ts'
import type { RegisteredIsland } from '../registry/index.ts'

export type ElementCtx = {
  classOf: ReadonlyMap<string, string>
  /** The site or a block has a `links` style: each link of a text takes the class its base rule names. */
  linkStyle?: boolean
  /** The texts and buttons whose `fitWidth` is sized by a hidden copy of the words: `true` where the copy is an element. */
  fits?: ReadonlyMap<string, boolean>
  doc: Pick<SiteDocument, 'pages' | 'languages'> &
    Partial<Pick<SiteDocument, 'look' | 'values' | 'header' | 'print'>>
  links: Links
  /** The page in each of the site's languages, which a `languages` menu lists. */
  alternates?: readonly Alternate[]
  /** The page's language: the alternate with this code is the current one. */
  lang?: string
  /** The page runs right to left. */
  rtl?: boolean
  /** The fonts the site's folder holds (`up:<name>`), read by the tools; core opens no file. */
  fonts?: SiteFonts
  availableMedia?: ReadonlySet<string>
  /** The sizes and smaller copies of the site's picture files, by address (`CompileOptions.pictures`). */
  pictures?: ReadonlyMap<string, Picture>
  /** How each picture of a published page is written; absent in the editor and on a surface, which write what the author gave. */
  picturePlans?: ReadonlyMap<Node, PicturePlan>
  /** What the picture script reads on the blocks that scroll or open, written where one holds a picture that waits. */
  pictureMarks?: ReadonlyMap<Node, PictureMark>
  /** Filled while drawing, with `availableMedia`: a picture or video that names a local file not in it, once per node, prop and file. */
  missingMedia?: Map<string, Problem>
  /** Takes a problem for each password a form would post to an address that may not have it; the form is written without the address. */
  barred?: Problem[]
  /** Takes the policy source of the address each static form posts to. */
  formTo?: Set<string>
  /** The icons the site's folder holds (`set:name`), read by the tools; core opens no file. */
  icons?: SiteIcons
  mode: 'edit' | 'live'
  /** Measure mode: live output that also writes `data-id`. */
  ids?: boolean
  /** Actual output elements for the live motion pass, including nested SVG parts. */
  rendered?: Map<Node, HtmlNode>
  /** Node id to the tool names written as its element's `data-t`. */
  tools?: ReadonlyMap<string, string>
  /** Node id to the tool names written as its element's `data-tf`: what it fires. */
  fires?: ReadonlyMap<string, string>
  /** Node id to the name written as its element's `data-tm`: an act that stands for those the island offers now. */
  changes?: ReadonlyMap<string, string>
  /** Node id of a row's button to the name written as `data-r-tool` on each of its copies. */
  picks?: ReadonlyMap<string, string>
  /** The kinds plug-ins add. */
  kinds?: ReadonlyMap<string, KindSpec>
  /** The islands the registry holds, by name. */
  islands?: ReadonlyMap<string, RegisteredIsland>
  /** The site's look, which a framed island's document is drawn with. Without it a framed island is its fallback. */
  look?: Look
  mail?: { used: boolean }
  /** A runtime surface: nothing posts, and a button carries its action's name. */
  surface?: boolean
  /** The one layout a runtime surface is drawn for. */
  layout?: SurfaceProfile['layout']
  /** What only a site draws; absent on a surface. */
  parts?: SiteParts
  /** Below a form that has an `action`. */
  inActionForm?: boolean
  /** The id of the page being shown, so its menu link gets aria-current. */
  current?: string
  /** The page being shown as it is drawn, whose headings a `page` menu lists. */
  pageTree?: Node
  /** Nodes a trigger points at, across the page, header and footer; without it the tree's own are used. */
  targets?: ReadonlyMap<string, Node>
  /** What follows a field or a state in this page (`followIn`). */
  follow?: Follow
  /** What the page's rows carry for the rows script, and the layers it fills (`rowMarks`). */
  rows?: RowMarks
  /** The buttons that are the choices of one site value (`valueChoices`). */
  valueChoices?: ReadonlySet<string>
  /** This root's states are written on the site wrapper (the header's and the page's), not on the root itself. */
  holds?: boolean
  /** Inside the site's header, where a button that links to the open page is marked. */
  header?: boolean
}

/** What the rows of a page carry (compile/rows.ts `rowMarks`). */
export type RowMarks = {
  /** A row's `data-r`, by its node. */
  data: ReadonlyMap<Node, string>
  /** The layers a row's button fills, each with the key of its source, where that has one. */
  sheets: ReadonlyMap<string, string | undefined>
  /** The lists something sorts. */
  sorted: ReadonlySet<string>
  /** The lists that a field or button filters and a text counts: the count is what is read out. */
  counted: ReadonlySet<string>
}

/** The context inside the walk: the tree's tab attributes are worked out once. */
export type Inner = ElementCtx & {
  tabs?: ReadonlyMap<string, TabAttrs>
  /** The buttons that are the choices of one state, and which of them the page starts on (`choiceInfo`). */
  choices?: ReadonlyMap<string, boolean>
  /** What the states and site values that reach a node start as, `<state>=<value>`. */
  starts?: ReadonlySet<string>
  /** Inside a kept island's fallback: every node whose id is safe carries its DOM id, so the module finds it. */
  stableIds?: boolean
  inForm?: boolean
  /** Inside a block with `current: "auto"`: each link marks itself (`currentAttrs`). */
  marks?: boolean
}
export type Attrs = NonNullable<HtmlNode['attrs']>
export type Props = Record<string, unknown>

/** An unrolled id is `<id>.<id>…` through every nested component, plus a `~n` per repeat, so it can run long. */
export const SAFE_ID = /^[a-z0-9.~]{1,2500}$/
/** The DOM id of a node that something points at. The prefix keeps it clear of the page's own ids. */
export const domId = (id: string) => `w-${id}`

/** The DOM id of what holds the rows of a list: a table's body, so its header is left alone. */
export const rowsId = (id: string, ctx: Pick<ElementCtx, 'targets'>) =>
  ctx.targets?.get(id)?.kind === 'table' ? `${domId(id)}-rows` : domId(id)

/**
 * The attributes a node's states write. Every name and value passes the same grammar as at save, so a tree that skipped
 * the save check still cannot reach an attribute name or value with anything else.
 */
export function stateAttrs(w: Node): Record<string, string> {
  const out: Record<string, string> = {}
  const ends: string[] = []
  for (const s of Array.isArray(w.state) ? w.state : []) {
    const ok =
      isObj(s) &&
      stateNameOk(s.name) &&
      typeof s.initial === 'string' &&
      STATE_NAME.test(s.initial) &&
      (s.values === 'on-off'
        ? s.initial === 'on' || s.initial === 'off'
        : Array.isArray(s.values) && s.values.includes(s.initial))
    if (!ok) continue
    out[`data-s-${s.name}`] = s.initial as string
    if (lastsOk(s.lasts)) ends.push(`${s.name}:${s.lasts}:${s.initial}`)
  }
  if (ends.length) out['data-ls'] = ends.join(' ')
  return out
}

/** English words of the markup itself. */
export const UI = {
  menu: 'Menu',
  siteMenu: 'Site menu',
  footerMenu: 'Footer menu',
  languages: 'Languages',
  breadcrumb: 'Breadcrumb',
  pages: 'Pages',
  onThisPage: 'On this page',
  previous: 'Previous',
  next: 'Next',
  searchCount: 'Results',
  searchNone: 'No results',
  searchFailed: 'The search did not load. Type again to retry.',
  skip: 'Skip to main content',
  trap: 'Leave this empty',
  wrongDay: 'Choose {days}.',
  name: 'Name',
  email: 'Email',
  message: 'Message',
  subject: 'Subject',
  play: (name: string) => `Play ${name}`,
  open: (name: string) => `Open ${name}`,
}

/** A control whose value a browser may refuse. */
export const refusable = ({ tag, attrs }: HtmlNode): boolean =>
  ['input', 'select', 'textarea'].includes(tag) &&
  (attrs?.required !== undefined ||
    attrs?.['data-req'] !== undefined ||
    ['email', 'number', 'date', 'time'].includes(String(attrs?.type)))

/** A word of the markup in the page's language: the language's own label, else the English one. */
export const labelOf = (
  ctx: Pick<ElementCtx, 'doc' | 'lang'>,
  key: keyof typeof UI & keyof NonNullable<Language['labels']>,
): string =>
  ctx.doc.languages?.find(l => l.code === ctx.lang)?.labels?.[key] ?? UI[key]

/** A prop's words: a string or a finite number as text, anything else the default. */
export const str = (v: unknown, dflt = ''): string =>
  typeof v === 'string'
    ? v
    : typeof v === 'number' && Number.isFinite(v)
      ? String(v)
      : dflt

export const el = (
  tag: string,
  attrs: Attrs,
  children: (HtmlNode | string | null | false | undefined)[] = [],
): HtmlNode => ({
  tag,
  attrs,
  children: children.filter((c): c is HtmlNode | string => !!c || c === ''),
})

/** The body of one of Culm's own icons that an app passed, if it is one. Not `siteIcon`: that refuses the `x1` some of them write. */
function passed(body: string): string | undefined {
  try {
    iconElements(body)
    return body
  } catch {
    return undefined
  }
}

/**
 * An inline icon glyph from the table, or from a held `set:name` file, or null for a name outside both. A held file is read again here
 * and drawn only if `siteIcon` accepts it; it carries its own `currentColor` fill and stroke, so the svg sets none.
 */
export function glyph(
  name: unknown,
  attrs: Attrs = {},
  icons?: SiteIcons,
): HtmlNode | null {
  if (typeof name === 'string' && ICON_NAME_RE.test(name)) {
    const file = icons && Object.hasOwn(icons, name) ? icons[name] : undefined
    const s = file === undefined ? undefined : siteIcon(file)
    if (!s) return null
    return {
      tag: 'svg',
      attrs: {
        viewBox: s.viewBox,
        width: '1em',
        height: '1em',
        'aria-hidden': 'true',
        // a body that sets no fill would draw black, so it follows the text colour
        ...(s.body.includes(' fill="') ? {} : { fill: 'currentColor' }),
        ...attrs,
      },
      raw: { kind: 'icon', content: s.body },
    }
  }
  if (typeof name !== 'string' || !Object.hasOwn(ICONS, name)) return null
  // the browser bundle of a surface has the names alone: the app passes the drawings it needs
  const content =
    ICONS[name as keyof typeof ICONS] ||
    (icons && Object.hasOwn(icons, name) ? passed(icons[name]!) : undefined)
  if (!content) return null
  return {
    tag: 'svg',
    attrs: {
      viewBox: '0 0 24 24',
      width: '1em',
      height: '1em',
      'aria-hidden': 'true',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      ...attrs,
    },
    raw: { kind: 'icon', content },
  }
}

/** A popover command also writes the older `popovertarget`, so a browser without invoker commands still opens and closes it. */
const POPOVER_ACTION: Record<string, string> = {
  'show-popover': 'show',
  'hide-popover': 'hide',
  'toggle-popover': 'toggle',
}
export const invoker = (commandfor: string, command: string): Attrs => ({
  commandfor,
  command,
  ...(POPOVER_ACTION[command]
    ? {
        popovertarget: commandfor,
        popovertargetaction: POPOVER_ACTION[command],
      }
    : {}),
})

/** The native command a click on this button gives: the target must be a popover or dialog of this page. */
export function nativeCommand(
  w: Node,
  ctx: Pick<Inner, 'targets'>,
): Attrs | undefined {
  if (w.kind !== 'button') return undefined
  for (const t of Array.isArray(w.on) ? w.on : []) {
    const d =
      isObj(t) && t.on === 'click' && isObj(t.do)
        ? (t.do as Record<string, unknown>)
        : undefined
    const verb =
      d && ('open' in d ? 'open' : 'close' in d ? 'close' : undefined)
    const id = verb && d[verb]
    if (typeof id !== 'string' || !SAFE_ID.test(id)) continue
    const layer = ctx.targets?.get(id)?.props?.layer
    if (typeof layer !== 'string' || !LAYERS.includes(layer)) continue
    return invoker(
      domId(id),
      layer === 'dialog'
        ? verb === 'open'
          ? 'show-modal'
          : 'close'
        : verb === 'open'
          ? 'show-popover'
          : 'hide-popover',
    )
  }
}

/** What a table's row or cell names: its column, its row, or nothing. */
export type Head = 'col' | 'row' | undefined

/** Everything a kind's builder needs. */
export type Build = {
  w: Node
  p: Props
  ctx: Inner
  parent: Kind | null
  grand: Kind | null
  head: Head
  /** The attributes every node's element carries. */
  attrs: Attrs
  /** The class every node's element carries, with extras joined. */
  cls: (...extra: (string | false | undefined)[]) => string | undefined
  /** The element a node leaves in edit mode in place of itself: a note that keeps its class, so a Free area keeps its cell. */
  note: (words: string) => HtmlNode | null
  /** The editor's plate for an empty picture or video; the published page leaves it out. */
  plate: (icon: 'photo' | 'video') => HtmlNode | null
  /** The children's elements, each followed in edit mode by the note for a layout it is hidden on. */
  kids: () => (HtmlNode | string)[]
}

/** Every tag a core container can produce. A tag from a prop outside this set becomes a div. */
export const TAGS = new Set(
  'div section article aside figure figcaption blockquote nav dialog li ul ol table tr td th h1 h2 h3 h4 h5 h6 p span pre'.split(
    ' ',
  ),
)
