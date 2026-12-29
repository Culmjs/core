import { searchOf } from '../document/search.ts'
import {
  kindSpec,
  walk,
  type Kind,
  type KindSpec,
  type Link,
  type Node,
  type Pattern,
  type Run,
} from '../document/index.ts'
import { CLOSEDBY, LAYERS, isLinked, isOff } from '../document/kinds.ts'
import { drawsItems, orderedChildren, targetOf } from '../document/tree.ts'
import {
  dialogName,
  droppedSampleText,
  firstHeading,
  hiddenEverywhere,
} from '../document/names.ts'
import { WIDTH_LAYERS } from '../document/layers.ts'
import { isObj, wellFormed } from '../document/rules.ts'
import { isSample } from '../document/samples.ts'
import { choiceInfo } from '../document/choices.ts'
import { tabInfo } from '../document/tabs.ts'
import { shownOn } from '../layout/placement.ts'
import { STATE_NAME, stateNameOk } from '../style/decl.ts'
import {
  SAFE_ID,
  TAGS,
  str,
  labelOf,
  domId,
  rowsId,
  el,
  stateAttrs,
  type Attrs,
  type Build,
  type ElementCtx,
  type Inner,
  type Props,
  type Head,
} from './elementsBase.ts'
import { formElement } from './elementsForm.ts'
import { shapeElement } from './elementsShape.ts'
import { textElement } from './elementsText.ts'
import { type HtmlNode } from './html.ts'
import { addressWords, href, linkProps } from './links.ts'

export { stateAttrs, type ElementCtx } from './elementsBase.ts'

/** The nodes a trigger points at, by id, across every tree given. They get a DOM id so the script and the browser can find them. */
export const triggerTargets = (...trees: Node[]): Map<string, Node> =>
  pageTargets(trees)
/** `triggerTargets` with the parts of the page (`asked`) that other pages link to. */
export function pageTargets(
  trees: Node[],
  asked: Iterable<string> = [],
): Map<string, Node> {
  const ids = new Set<string>(asked)
  const found = new Map<string, Node>()
  for (const t of trees)
    walk(t, w => {
      const anchor = (l: unknown) => {
        if (isObj(l) && typeof l.url === 'string' && l.url.startsWith('#'))
          ids.add(l.url.slice(1))
      }
      for (const x of Array.isArray(w.on) ? w.on : []) {
        const id = targetOf(x?.do)
        if (id) ids.add(id)
        if (isObj(x?.do) && 'goTo' in x.do) anchor(x.do.goTo)
        // a live node a trigger reloads
        const load = (x?.do as Record<string, unknown> | undefined)?.load
        if (typeof load === 'string') ids.add(load)
      }
      for (const r of Array.isArray(w.props?.runs)
        ? (w.props.runs as Run[])
        : [])
        if (isObj(r) && isObj(r.bind) && r.bind.from === 'list')
          ids.add(r.bind.list as string)
      if (typeof w.props?.labelledBy === 'string') ids.add(w.props.labelledBy)
      // the field a search list reads
      const search = searchOf(w)
      if (search) ids.add(search.field)
      // the layer a button opens on hover, which may describe the button
      if (w.props?.openOn === 'hover' && typeof w.props.opens === 'string')
        ids.add(w.props.opens)
      anchor(w.props?.link)
      anchor(w.props?.viewAll)
      if (Array.isArray(w.props?.runs))
        for (const r of w.props.runs)
          if (isObj(r) && 'link' in r) anchor(r.link)
    })
  const visitDrawn = (w: Node, fn: (n: Node) => void) => {
    if (hiddenEverywhere(w)) return
    fn(w)
    for (const k of w.children ?? []) visitDrawn(k, fn)
  }
  for (const t of trees)
    visitDrawn(
      t,
      w => void (ids.has(w.id) && !droppedSampleText(w) && found.set(w.id, w)),
    )
  // a dialog whose `labelledBy` finds nothing is named by its first heading, which then gets a DOM id for `aria-labelledby`
  for (const t of trees)
    visitDrawn(t, w => {
      const name =
        w.props?.layer === 'dialog'
          ? dialogName(w, i => found.has(i))
          : undefined
      const head = name && !found.has(name) ? firstHeading(w) : undefined
      if (head) found.set(head.id, head)
    })
  return found
}

/**
 * What an action that moves a state, scrolls, plays or goes somewhere is in `data-s-on` (the part after the event), or nothing: a surface
 * has these alone, a page the ones of `pageAttrs` too.
 */
export function armOf(
  d: Record<string, unknown>,
  ctx: Inner,
): string | undefined {
  const id = (v: unknown) =>
    typeof v === 'string' && SAFE_ID.test(v) ? domId(v) : undefined
  if ('set' in d)
    return stateNameOk(d.set) &&
      typeof d.to === 'string' &&
      STATE_NAME.test(d.to)
      ? `set:${d.set}:${d.to}`
      : undefined
  if ('toggle' in d)
    return stateNameOk(d.toggle) ? `toggle:${d.toggle}` : undefined
  if ('step' in d)
    return stateNameOk(d.step) &&
      (d.by === 1 || d.by === -1) &&
      Array.isArray(d.over) &&
      d.over.length > 0 &&
      d.over.every((v: unknown) => typeof v === 'string' && STATE_NAME.test(v))
      ? `step:${d.step}:${d.by}.${d.over.join('.')}`
      : undefined
  if ('goTo' in d) {
    const to = isObj(d.goTo)
      ? href(d.goTo as Link, ctx.doc, ctx.links)
      : undefined
    return to === undefined
      ? undefined
      : `goTo:${encodeURIComponent(wellFormed(to))}`
  }
  let arm: string | undefined
  for (const verb of ['scrollTo', 'open', 'close', 'play', 'pause'])
    if (verb in d && id(d[verb])) arm = `${verb}:${id(d[verb])}`
  return arm
}

/** `data-s-on` is `<event>:<verb>:<arg>[:<value>]`, entries separated by spaces. Live pages only; a surface has clicks alone. */
function dataAttrs(w: Node, ctx: Inner): Attrs {
  const out: Attrs = ctx.holds ? {} : stateAttrs(w)
  if (ctx.mode !== 'live') return out
  if (ctx.parts) return ctx.parts.pageAttrs(w, ctx, out)
  const entries = (Array.isArray(w.on) ? w.on : []).flatMap(t => {
    const arm =
      isObj(t) && t.on === 'click' && isObj(t.do)
        ? armOf(t.do as Record<string, unknown>, ctx)
        : undefined
    return arm ? [`click:${arm}`] : []
  })
  if (entries.length) out['data-s-on'] = entries.join(' ')
  return out
}

/** What the states a node holds start as, `<state>=<value>`, beside those of the blocks around it: a `when` entry reads any of them. */
const startsOf = (w: Node, around: ReadonlySet<string> = new Set()) =>
  w.state?.length
    ? new Set([...around, ...w.state.map(s => `${s.name}=${s.initial}`)])
    : around

/** Whether the style hides a node at every width while each state has its first value: no width layer shows it, and nor does the last `when` entry that holds then. */
const startsHidden = (w: Node, starts: ReadonlySet<string>): boolean =>
  w.style?.base?.hidden === true &&
  WIDTH_LAYERS.every(l => w.style![l]?.hidden !== false) &&
  (w.style.when ?? []).findLast(
    (x, i) =>
      x.decl?.hidden !== undefined &&
      (w.rowLayers?.includes(i) || starts.has(`${x.state}=${x.is}`)),
  )?.decl?.hidden !== false

const LAYOUT_WORDS = ['desktop', 'tablet', 'phone'] as const

/** `head` is `col` for the first row of a table with a header and for that row's cells, and `row` for the rows of a table whose rows have one and for the first cell of each. */
function build(
  w: Node,
  ctx: Inner,
  parent: Kind | null,
  grand: Kind | null,
  head: Head,
): HtmlNode | null {
  const element = draw(w, ctx, parent, grand, head)
  if (element) {
    ctx.rendered?.set(w, element)
    ctx.parts?.finish(element, w, ctx)
  }
  return element
}

function draw(
  w: Node,
  ctx: Inner,
  parent: Kind | null,
  grand: Kind | null,
  head: Head,
): HtmlNode | null {
  const { classOf } = ctx
  const mode = ctx.mode
  if (w.kind === 'instance') return null
  if (mode === 'live' && LAYOUT_WORDS.every(l => !shownOn(w, l))) return null
  const spec = kindSpec(w.kind, ctx.kinds)
  if (!spec) return null
  const p: Props = w.props ?? {}
  // in a live row or a sheet the rows script writes it
  const tip =
    w.bind?.tip === undefined &&
    typeof p.tip === 'string' &&
    p.tip &&
    Object.hasOwn(spec.props, 'tip')
      ? p.tip.slice(0, 120)
      : undefined
  const starts = startsOf(w, ctx.starts)
  const followed = [
    ...(ctx.follow?.tables.get(w.id) ?? []),
    // an act is a tool, which a page has only when the site turns them on
    ...((ctx.tools?.has(w.id) && ctx.follow?.acts.get(w.id)) || []),
  ]
  const data = dataAttrs(w, ctx)
  // a button of a live row that has nothing to send stays off, whatever a `when` entry says; until the rows script knows the row it has nothing
  const waits =
    data['data-r-set'] !== undefined && followed.some(x => 'd' in x[2])
  if (waits) followed.push(['s-scope', 'none', { d: 1 }])
  const attrs: Attrs = {
    class: classOf.get(w.id),
    'data-id': mode === 'edit' || ctx.ids ? w.id : undefined,
    // editor only: a sample line is marked on the canvas, since the published page leaves it out until the owner writes over it
    'data-sample': mode === 'edit' && isSample(w) ? '' : undefined,
    // the `when` layers on a field of the row that hold
    'data-row': w.rowLayers?.length ? w.rowLayers.join(' ') : undefined,
    // what the `disabled` layer and the contrast check read; a live button has the attribute itself, which the editor writes on every button
    'data-off':
      isOff(w) && (w.kind !== 'button' || mode === 'edit') ? '' : undefined,
    id:
      (ctx.targets?.has(w.id) || ctx.stableIds) && SAFE_ID.test(w.id)
        ? domId(w.id)
        : undefined,
    ...(w.kind === 'button' &&
      (p.pressed !== undefined || w.action?.moves) && {
        'aria-pressed': String(p.pressed === true),
      }),
    ...data,
    'data-s-scope': waits ? 'none' : undefined,
    // the order the list is built in, which a sort button turns round
    'data-r-by':
      ctx.rows?.sorted.has(w.id) && w.repeated?.sort
        ? `${w.repeated.sort.field} ${w.repeated.sort.dir}`
        : undefined,
    // the Markdown twin leaves out a node the style hides at every width, as the page loads (not `data-s-`: that prefix is a state's and loads the states script)
    'data-tw-hidden':
      mode === 'live' && !ctx.surface && startsHidden(w, starts)
        ? true
        : undefined,
    ...ctx.tabs?.get(w.id),
    // the states script keeps it at what the state is
    ...(ctx.choices?.has(w.id) && {
      'aria-pressed': String(ctx.choices.get(w.id)),
    }),
    // the base script's keys part moves focus between the buttons and links inside (no role, no tabindex); a surface runs no page script
    'data-keys':
      ctx.surface ||
      p.keys !== 'arrows' ||
      !['box', 'row', 'column', 'list'].includes(w.kind)
        ? undefined
        : true,
    // a surface host reads which action was pressed here; only validated surfaces have one, and a disabled button none
    'data-a': ctx.surface && !isOff(w) ? w.action?.name : undefined,
    // what the page's follow part reads: the node a state follows, the states that follow one, and what a `when` entry switches
    'data-fo': ctx.follow?.followed.has(w.id) ? w.id : undefined,
    'data-vf':
      w.kind === 'field'
        ? (w.bind?.value ?? w.bind?.checked)?.field
        : undefined,
    'data-sf': ctx.holds ? undefined : ctx.follow?.holds.get(w.id),
    'data-w': followed.length ? JSON.stringify(followed) : undefined,
    'data-t': ctx.tools?.get(w.id),
    'data-tf': ctx.fires?.get(w.id),
    'data-tm': ctx.changes?.get(w.id),
    // a copy in a row has the id of the button and `~n`
    'data-r-tool': ctx.picks?.size
      ? ctx.picks.get(w.id.replace(/~\d+/g, ''))
      : undefined,
    // a tooltip (CSS only) and the words a screen reader reads as the node's description
    'data-tip': tip,
    'aria-description': tip,
  }
  const cls = (...extra: (string | false | undefined)[]) =>
    [attrs.class, ...extra].filter(Boolean).join(' ') || undefined
  const note = (words: string) =>
    mode === 'edit'
      ? el('p', { class: cls('s-placeholder'), 'data-id': w.id }, [words])
      : null
  const plate = (icon: 'photo' | 'video') =>
    ctx.parts?.plate(icon, attrs, cls, mode) ?? null
  const children = orderedChildren(w)
  const inner: Inner = {
    ...ctx,
    starts,
    holds: undefined,
    // a framed island draws no fallback, so `keep` alone decides
    stableIds:
      ctx.stableIds ||
      (mode === 'live' &&
        w.kind === 'island' &&
        !!ctx.islands?.get(String(p.island))?.keep),
    inForm: w.kind === 'form' || ctx.inForm,
    marks: p.current === 'auto' || ctx.marks,
    inActionForm:
      (w.kind === 'form' && w.action !== undefined) || ctx.inActionForm,
  }
  // A live list keeps its row as a template (the last child, never a table's header row); the live script copies it for each row of the answer.
  const last = w.children?.at(-1)
  const rowTemplate =
    mode === 'live' && searchOf(w)
      ? last
      : mode === 'live' &&
          w.live !== undefined &&
          w.repeat !== undefined &&
          !(w.kind === 'table' && !!p.header && last === children[0])
        ? last
        : undefined
  const kids = () =>
    children
      .flatMap(c => {
        const e = build(
          c,
          inner,
          // the items of a grid that repeats are drawn as a list's are
          drawsItems(w) ? 'list' : w.kind,
          parent,
          w.kind === 'table'
            ? p.header && c === children[0]
              ? 'col'
              : p.rowHeader
                ? 'row'
                : undefined
            : w.kind === 'table-row' && (head === 'col' || c === children[0])
              ? head
              : undefined,
        )
        return [
          e && c === rowTemplate ? el('template', {}, [e]) : e,
          mode === 'edit' ? (ctx.parts?.ghost(c, w.kind) ?? null) : null,
        ]
      })
      .filter((e): e is HtmlNode => e !== null)
  const b: Build = {
    w,
    p,
    ctx,
    parent,
    grand,
    head,
    attrs,
    cls,
    note,
    plate,
    kids,
  }

  switch (w.kind) {
    case 'text':
    case 'image':
    case 'icon':
    case 'video':
    case 'button':
      return textElement(b)
    case 'embed':
    case 'menu':
    case 'form':
    case 'field':
    case 'details':
      return formElement(b)
    case 'shape':
      return shapeElement(b)
    case 'island':
      if (ctx.surface) return islandSlot(b)
      // fails closed: without either it is the fallback alone
      return ctx.parts?.siteIsland(b) ?? el('div', attrs, kids())
    case 'divider':
      return { tag: 'hr', attrs }
    case 'table':
      // a list inside a repeated row that has nothing in it draws nothing; only a table of its own shows the placeholder
      if (!children.length)
        return w.id.includes('~') ? null : b.note('Nothing to show yet.')
      {
        const rows = kids()
        // the header row may be hidden: only a row whose cells name columns is the table's head
        const first = rows[0]?.children?.[0]
        const top =
          typeof first === 'object' && first.attrs?.scope === 'col'
            ? rows.splice(0, 1)
            : []
        // what the list tools and the rows script work on is the body, which holds the rows and not the header
        const { 'data-s-chunk': chunk, 'data-r-by': by, ...own } = attrs
        const body = {
          ...(ctx.targets?.has(w.id) && w.repeated
            ? { id: rowsId(w.id, ctx) }
            : {}),
          'data-s-chunk': chunk,
          'data-r-by': by,
          ...ctx.parts?.firstRows(b, rows),
        }
        return el('table', own, [
          typeof p.caption === 'string' && p.caption
            ? el('caption', {}, [p.caption])
            : null,
          top.length ? el('thead', {}, top) : null,
          rows.length ? el('tbody', body, rows) : null,
        ])
      }
    case 'list': {
      if (!children.length)
        return w.id.includes('~') ? null : b.note('Nothing to show yet.')
      const rows = kids()
      return el(
        tagOf(spec, b),
        { ...attrs, ...ctx.parts?.firstRows(b, rows) },
        rows,
      )
    }
    case 'free':
    case 'box':
    case 'row':
    case 'column':
    case 'grid':
    case 'table-row':
    case 'table-cell':
      return container(b, spec)
    default: {
      // a plug-in kind: its tag, its class and its children
      // A plug-in is outside code: only a tag core itself writes for containers and text is allowed, anything else becomes a div.
      const tag = spec.tag(parent, w, grand)
      const children = kids()
      const fit = typeof tag === 'string' && TAGS.has(tag) && tag !== 'dialog'
      return { tag: fit ? tag : 'div', attrs, children }
    }
  }
}

const tagOf = (spec: KindSpec, b: Build) => {
  const tag = spec.tag(b.parent, b.w, b.grand)
  return TAGS.has(tag) ? tag : 'div'
}

/** What a header cell says of the order of its column: fixed, or as a site value has it, which the rows script follows. */
function sortedAttrs(w: Node, ctx: Inner): Attrs {
  const say = (way: unknown) =>
    way === 'asc' ? 'ascending' : way === 'desc' ? 'descending' : undefined
  const by = w.props?.sorted as
    string | { value: string; asc?: string; desc?: string } | undefined
  if (!isObj(by))
    return { 'aria-sort': say(by) ?? ctx.parts?.builtOrder(w, ctx) }
  const { value, asc, desc } = by
  const at = ctx.doc.values?.find(v => v.name === value)?.initial
  return {
    'aria-sort': say(at === asc ? 'asc' : at === desc ? 'desc' : ''),
    'data-r-sort':
      ctx.mode === 'live' && !ctx.surface
        ? JSON.stringify([value, asc ?? null, desc ?? null])
        : undefined,
  }
}

function container(b: Build, spec: KindSpec): HtmlNode {
  const { w, p, ctx, head, attrs } = b
  const pattern = p.pattern as Pattern | undefined
  const fill =
    !!pattern &&
    typeof pattern === 'object' &&
    el('div', {
      class: ctx.classOf.get(`${w.id}:pattern`),
      'aria-hidden': 'true',
      'data-s-pattern': pattern.cursor,
    })
  // The editor shows a layer in place: a popover or dialog would be hidden there.
  const layer =
    ctx.parts &&
    ctx.mode === 'live' &&
    typeof p.layer === 'string' &&
    LAYERS.includes(p.layer)
      ? p.layer
      : undefined
  let tag =
    w.kind === 'table-cell' && head ? 'th' : spec.tag(b.parent, w, b.grand)
  if (!TAGS.has(tag) || (tag === 'dialog' && layer !== 'dialog')) tag = 'div'
  // A linked block is one `a`; a link that points nowhere leaves a plain block, as an icon's does.
  const to =
    isLinked(w) && isObj(p.link)
      ? href(p.link as Link, ctx.doc, ctx.links)
      : undefined
  // a live list's row: the page's script writes the address
  if (to !== undefined || attrs['data-l-href'] !== undefined) tag = 'a'
  // The editor draws a layer in place, where `[open]` is what its open look is written for: one whose transition opens is drawn at that look.
  const drawnOpen =
    !layer &&
    typeof p.layer === 'string' &&
    LAYERS.includes(p.layer) &&
    w.style?.base?.transition?.opening === true
  const lp: Attrs =
    ctx.parts && layer
      ? {
          id: domId(w.id),
          popover: layer === 'dialog' ? undefined : layer.slice(8),
          'data-s-open':
            layer === 'popover-manual' && p.open === true ? '' : undefined,
          closedby:
            layer === 'dialog' &&
            typeof p.closedBy === 'string' &&
            CLOSEDBY.includes(p.closedBy)
              ? p.closedBy
              : undefined,
        }
      : drawnOpen
        ? { open: '' }
        : {}
  // A container named by a text on the page: a div becomes a group.
  const by =
    ctx.parts && layer === 'dialog'
      ? dialogName(w, id => !!ctx.targets?.has(id))
      : p.labelledBy
  const named: Attrs =
    typeof by === 'string' && SAFE_ID.test(by) && ctx.targets?.has(by)
      ? {
          'aria-labelledby': domId(by),
          // a tab list or a tab panel keeps the role the tabs gave it
          role: attrs.role ?? (tag === 'div' ? 'group' : undefined),
        }
      : {}
  // `autofocus` needs the `tabindex`; -1 keeps the block out of the tab order
  const alarm: Attrs =
    p.alert === true && ctx.mode === 'live' && !ctx.surface && !layer
      ? { role: 'alert', tabindex: -1, autofocus: '' }
      : {}
  const says: Attrs =
    p.announce === true && ctx.mode === 'live' && !ctx.surface
      ? { 'data-say': true }
      : {}
  // A disabled block is a group a screen reader hears as disabled. One with a tag or role of its own keeps it, and ARIA takes `aria-disabled` on a group or a tab list only.
  const role = named.role ?? attrs.role ?? (tag === 'div' ? 'group' : undefined)
  const off: Attrs = isOff(w)
    ? {
        role,
        'aria-disabled':
          role === 'group' || role === 'tablist' ? 'true' : undefined,
      }
    : {}
  const rows = b.kids()
  // with the drawing of its icon missing, a linked block shows words, or there is nothing to press
  if (to !== undefined && rows.every(isBare)) {
    const icon = iconIn(w)
    const words =
      icon &&
      (str(icon.props?.label) || str(icon.props?.tip) || addressWords(to))
    if (words) rows.push(linkProps(to, ctx.mail, words).text!)
  }
  return el(
    tag,
    {
      ...attrs,
      ...(w.kind === 'grid' && ctx.parts?.firstRows(b, rows)),
      ...lp,
      scope: tag === 'th' ? head : undefined,
      ...(head === 'col' && sortedAttrs(w, ctx)),
      colspan:
        w.kind === 'table-cell' && typeof p.span === 'number'
          ? p.span
          : undefined,
      'aria-label':
        w.kind === 'row' && p.as === 'breadcrumb'
          ? labelOf(ctx, 'breadcrumb')
          : undefined,
      ...named,
      ...alarm,
      ...says,
      ...off,
      ...(to === undefined ? {} : linkProps(to, ctx.mail).props),
      ...(to === undefined ? {} : ctx.parts?.currentAttrs(b, to)),
      // the pointer script writes the pointer's place on it (scripts/pointerHost.ts); `page` for a pointer anywhere on the page. A surface runs no page script.
      'data-track': ctx.surface
        ? undefined
        : p.track === 'page'
          ? 'page'
          : p.track === true
            ? true
            : undefined,
    },
    [fill, ...rows],
  )
}

/** An island of a surface: the mount puts the element the product draws in at the slot; until then, and without it, the slot shows the fallback. */
function islandSlot({ p, ctx, attrs, kids }: Build): HtmlNode {
  const def =
    typeof p.island === 'string' ? ctx.islands?.get(p.island) : undefined
  return el(
    'div',
    {
      ...attrs,
      ...(def && {
        style: `${attrs.style ? `${attrs.style};` : ''}min-height:${def.size.h}px`,
      }),
      'data-i': p.island as string,
      'data-i-c': JSON.stringify(p.settings ?? {}),
    },
    [el('slot', { name: `i-${attrs['data-id'] as string}` }, kids())],
  )
}

/** It holds boxes only: no words, picture or drawing. */
const isBare = (e: HtmlNode | string): boolean =>
  typeof e !== 'string' &&
  e.tag === 'div' &&
  !e.raw &&
  (e.children ?? []).every(isBare)

const iconIn = (root: Node): Node | undefined => {
  let icon: Node | undefined
  walk(root, w => {
    if (w.kind === 'icon') icon ??= w
  })
  return icon
}

/** The element tree of a node: one element per node, with the attributes the styles and page scripts select on. Null for a node that draws nothing. */
export function toElements(
  node: Node,
  ctx: ElementCtx,
  parent: Kind | null = null,
): HtmlNode | null {
  const targets = ctx.targets ?? triggerTargets(node)
  const inner: Inner = {
    ...ctx,
    targets,
    starts: startsOf(
      ctx.doc.header ?? node,
      new Set(
        ctx.doc.values?.map(
          v => `site.${v.name}=${v.secret ? 'unset' : v.initial}`,
        ),
      ),
    ),
    links: {
      ...ctx.links,
      // `#top` is HTML's top of the document even when a node is named `top` (its `scrollTo` still finds it)
      fragment: id =>
        targets.has(id) && id !== 'top' && SAFE_ID.test(id) ? domId(id) : id,
    },
    tabs: tabInfo(
      node,
      id => (SAFE_ID.test(id) ? domId(id) : undefined),
      ctx.mode === 'live' && ctx.doc.print,
    ),
    ...(ctx.mode === 'live' && {
      choices: choiceInfo(node, ctx.doc.header?.state),
    }),
  }
  return build(node, inner, parent, null, undefined)
}
