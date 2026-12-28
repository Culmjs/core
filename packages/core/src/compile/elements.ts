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
import {
  CLOSEDBY,
  LAYERS,
  ROW_PROPS,
  isLinked,
  isOff,
} from '../document/kinds.ts'
import { drawsItems, orderedChildren, targetOf } from '../document/tree.ts'
import { flatReplies, itemStateOk, nameOk } from '../document/app.ts'
import {
  dialogName,
  droppedSampleText,
  firstHeading,
  hiddenEverywhere,
} from '../document/names.ts'
import { isInt, isObj, urlOk, wellFormed } from '../document/rules.ts'
import {
  byData,
  LIST_TOOLS,
  SCHEMES,
  tagWords,
  toolEvent,
  toolWord,
  type ListTool,
} from '../document/listTools.ts'
import { isSample } from '../document/samples.ts'
import { choiceInfo } from '../document/choices.ts'
import { tabInfo } from '../document/tabs.ts'
import { styleHidden } from '../document/visibility.ts'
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
  nativeCommand,
  stateAttrs,
  type Attrs,
  type Build,
  type ElementCtx,
  type Inner,
  type Props,
  type Head,
} from './elementsBase.ts'
import { formElement } from './elementsForm.ts'
import { islandElement } from './islands.ts'
import { shapeElement } from './elementsShape.ts'
import { closesAlso, textElement } from './elementsText.ts'
import { type HtmlNode } from './html.ts'
import { addressWords, href, knownMedia, linkProps } from './links.ts'

export { stateAttrs, type ElementCtx } from './elementsBase.ts'

const EVENTS = new Set([
  'click',
  'hover',
  'enter-view',
  'leave-view',
  'submit',
  'scroll',
  'change',
])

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
 * A trigger arm that changes a site value, clears one or reloads a live node, in the syntax of `data-s-on` (the part after the event):
 * `value:<name>:to:<text>`, `value:<name>:by:<1|-1>`, `value:<name>:from:<key>`, `clear:<name>`, `load:<dom id>`. A text is URI-encoded.
 */
function valueArm(d: Record<string, unknown>): string | undefined {
  if ('clear' in d) return nameOk(d.clear) ? `clear:${d.clear}` : undefined
  if ('load' in d)
    return typeof d.load === 'string' && SAFE_ID.test(d.load)
      ? `load:${domId(d.load)}`
      : undefined
  if (!nameOk(d.value)) return undefined
  const to = d.to
  if (
    typeof to === 'string' ||
    typeof to === 'boolean' ||
    (typeof to === 'number' && Number.isFinite(to))
  )
    return `value:${d.value}:to:${encodeURIComponent(wellFormed(String(to)))}`
  if (d.by === 1 || d.by === -1) return `value:${d.value}:by:${d.by}`
  if (nameOk(d.from)) return `value:${d.value}:from:${d.from}`
}

/** The prop a row's field fills, and the attribute that says so. */
const ROW_ATTR: Record<string, string> = {
  src: 'data-l-src',
  link: 'data-l-href',
  label: 'data-l-text',
}

/** A list tool's arm of `data-s-on` (after the event): `<verb>:<dom id>` or the verb's own word, `turn:<dom id>:<1|-1>`, `scheme:<which>`. */
function toolArm(verb: ListTool, d: Record<string, unknown>, ctx: Inner) {
  const v = d[verb]
  if (verb === 'scheme')
    return typeof v === 'string' && SCHEMES.includes(v)
      ? `scheme:${v}`
      : undefined
  if (toolWord(verb, v)) return `${verb}:${v as string}`
  if (typeof v !== 'string' || !SAFE_ID.test(v)) return undefined
  const at = ['filter', 'more', 'turn'].includes(verb)
    ? rowsId(v, ctx)
    : domId(v)
  return verb === 'turn'
    ? `turn:${at}:${d.by === -1 ? -1 : 1}`
    : `${verb}:${at}`
}

/** The filters and the sorts of a button or a field that compare the data of the rows, for the rows script: `[verb, list, settings]`. */
function rowActions(w: Node, ctx: Inner): string | undefined {
  const out = (Array.isArray(w.on) ? w.on : []).flatMap(t => {
    const d = isObj(t?.do) ? (t.do as Record<string, unknown>) : undefined
    if (!d || !byData(t.on, d)) return []
    const { filter, sort, ...how } = d
    const id = filter ?? sort
    return typeof id === 'string' && SAFE_ID.test(id)
      ? [[sort === undefined ? 'filter' : 'sort', rowsId(id, ctx), how]]
      : []
  })
  return out.length ? JSON.stringify(out) : undefined
}

/** What the list tools read besides `data-s-on`: the words a row or a filter button is matched by, how many rows a list shows at a time, and a button's words. */
function toolAttrs(w: Node): Attrs {
  const p = w.props ?? {}
  const said = (v: unknown) =>
    w.kind === 'button' && typeof v === 'string' && v && v.length <= 60
      ? v
      : undefined
  let tag = ['box', 'row', 'column', 'grid', 'button'].includes(w.kind)
    ? tagWords(p.tag)
    : ''
  // a filter button selects one tag: the address holds one word
  const filter = w.on?.some(x => 'filter' in x.do && !byData(x.on, x.do))
  if (filter) tag = tag.split(' ')[0]!
  return {
    // as the tools script draws it on a list with no filter chosen: the button with no tag is the pressed one
    'aria-pressed': filter ? String(!tag) : undefined,
    'data-s-tag': tag || undefined,
    'data-s-chunk': isInt(p.chunk, 1, 50) ? String(p.chunk) : undefined,
    'data-s-done': said(p.done),
    'data-s-busy': said(p.busy),
  }
}

/** `data-s-on` is `<event>:<verb>:<arg>[:<value>]`, entries separated by spaces. Live pages only. */
function dataAttrs(w: Node, ctx: Inner): Attrs {
  const out: Attrs = ctx.holds ? {} : stateAttrs(w)
  if (ctx.mode !== 'live') return out
  // a surface runs no page script, so it carries none of the list tools; a state of the same name keeps its attribute
  if (!ctx.surface)
    for (const [k, v] of Object.entries(toolAttrs(w)))
      if (v !== undefined && out[k] === undefined) out[k] = v
  const entries: string[] = []
  const own: string[] = []
  // a click that sets a value from a live row: all its actions, which the rows script runs with the words of the row
  const click: (string | string[])[] = []
  const id = (v: unknown) =>
    typeof v === 'string' && SAFE_ID.test(v) ? domId(v) : undefined
  for (const t of Array.isArray(w.on) ? w.on : []) {
    const d =
      isObj(t) && typeof t.on === 'string' && EVENTS.has(t.on) && isObj(t.do)
        ? (t.do as Record<string, unknown>)
        : undefined
    if (!d) continue
    // the browser holds back a disabled button's click and nothing else: its other triggers are not written, nor the pointer's on a disabled text or block
    if (isOff(w) && (w.kind === 'button' ? t.on !== 'click' : t.on === 'hover'))
      continue
    if (
      t.on === 'click' &&
      w.kind === 'button' &&
      ('open' in d || 'close' in d) &&
      nativeCommand(w, ctx)
    )
      continue
    // the arms the states script does not know go to `data-l-on`, which only the live script reads
    if ('value' in d || 'clear' in d || 'load' in d) {
      // the rows script switches a button that has such a value on and off, so one that is always off has none
      if (
        t.on === 'click' &&
        isObj(d.to) &&
        nameOk(d.value) &&
        (!isOff(w) || w.bind?.disabled)
      )
        click.push([
          d.value,
          String(d.to.field),
          ctx.doc.values?.find(v => v.name === d.value)?.type ?? 'text',
        ])
      const arm = valueArm(d)
      // a value follows a field as the visitor types or drags; a load waits until they are done
      const event = t.on === 'change' && !('load' in d) ? 'input' : t.on
      if (arm) own.push(`${event}:${arm}`)
      if (arm && t.on === 'click') click.push(`click:${arm}`)
      continue
    }
    let rest: string | undefined
    if ('set' in d)
      rest =
        stateNameOk(d.set) && typeof d.to === 'string' && STATE_NAME.test(d.to)
          ? `set:${d.set}:${d.to}`
          : undefined
    else if ('toggle' in d)
      rest = stateNameOk(d.toggle) ? `toggle:${d.toggle}` : undefined
    else if ('step' in d)
      rest =
        stateNameOk(d.step) &&
        (d.by === 1 || d.by === -1) &&
        Array.isArray(d.over) &&
        d.over.length > 0 &&
        d.over.every(
          (v: unknown) => typeof v === 'string' && STATE_NAME.test(v),
        )
          ? `step:${d.step}:${d.by}.${d.over.join('.')}`
          : undefined
    else if ('goTo' in d) {
      const to = isObj(d.goTo)
        ? href(d.goTo as Link, ctx.doc, ctx.links)
        : undefined
      rest =
        to === undefined
          ? undefined
          : `goTo:${encodeURIComponent(wellFormed(to))}`
    } else {
      const tool = LIST_TOOLS.find(v => v in d)
      if (tool)
        rest =
          !ctx.surface && !byData(t.on, d) && t.on === toolEvent(tool)
            ? toolArm(tool, d, ctx)
            : undefined
      else
        for (const verb of ['scrollTo', 'open', 'close', 'play', 'pause'])
          if (verb in d && id(d[verb])) rest = `${verb}:${id(d[verb])}`
    }
    // scrolling only sizes a progress bar
    if (t.on === 'scroll' && !rest?.startsWith('progress:')) rest = undefined
    if (rest) entries.push(`${t.on}:${rest}`)
  }
  if (closesAlso(w, ctx))
    entries.push(`click:close:${domId(w.props!.opens as string)}`)
  // a pressed button that sets a site value and no state, or one of several side by side: `click:value:<name>:<text>` tells the states script which value it follows
  if (
    (w.props?.pressed !== undefined || ctx.valueChoices?.has(w.id)) &&
    !entries.some(x => /^click:(set|toggle):/.test(x))
  ) {
    const [, name, to] =
      own.map(x => /^click:value:([^:]+):to:(.*)/.exec(x)).find(x => x) ?? []
    if (name) {
      entries.push(`click:value:${name}:${to}`)
      const v = ctx.doc.values?.find(x => x.name === name)
      out['aria-pressed'] = String(
        String(v?.initial) === decodeURIComponent(to),
      )
    }
  }
  if (entries.length) out['data-s-on'] = entries.join(' ')
  // none of that click is left to the live script, so nothing is sent by a press that the rows script has not given its row
  const rowed = click.some(Array.isArray)
  const rest = rowed ? own.filter(x => !x.startsWith('click:')) : own
  if (rest.length) out['data-l-on'] = rest.join(' ')
  if (rowed) out['data-r-set'] = JSON.stringify(click)
  if (w.rowSets && !ctx.surface) out['data-r-to'] = w.rowSets.join(' ')
  // a live node: its setting for the live script, the state it holds, and (for a list) the most rows the repeat asks for
  if (isObj(w.live)) {
    const { live } = w
    out['data-l'] = JSON.stringify({
      ...live,
      ...(Array.isArray(live.then) ? { then: flatReplies(live.then) } : {}),
      ...(Array.isArray(live.else) ? { else: flatReplies(live.else) } : {}),
    })
    out['data-s-live'] = 'loading'
    const max = w.repeat?.max
    if (typeof max === 'number' && Number.isInteger(max) && max >= 0)
      out['data-l-max'] = String(max)
  }
  const search = ctx.mode === 'live' && searchOf(w)
  if (search && ctx.parts) out['data-q'] = ctx.parts.searchAttr(search, ctx)
  // inside a live list's row: the fields the script writes into the copy
  for (const [k, r] of Object.entries(isObj(w.bind) ? w.bind : {}))
    if (
      Object.hasOwn(ROW_ATTR, k) &&
      isObj(r) &&
      r.from === 'item' &&
      typeof r.field === 'string'
    )
      out[ROW_ATTR[k]!] = r.field
  const acts = ctx.surface ? undefined : rowActions(w, ctx)
  if (acts) {
    out['data-r-do'] = acts
    // as the page is drawn: every row shows, in the order of the list's own sort
    for (const t of w.kind === 'button' ? w.on! : []) {
      const d = t.do as Record<string, unknown>
      if (!byData(t.on, d)) continue
      const by = ctx.targets?.get(d.sort as string)?.repeated?.sort
      if ('filter' in d) out['aria-pressed'] = String(d.is === undefined)
      else if (d.dir !== undefined)
        out['aria-pressed'] = String(by?.field === d.field && by?.dir === d.dir)
    }
  }
  // a sheet is empty until a row's button fills it
  if (ctx.rows) out['data-r'] = w.each === undefined ? ctx.rows.data.get(w) : ''
  // and what the rows script judges for each: the layers that follow a field, and a button's own settings
  const when = Array.isArray(w.style?.when) ? w.style.when : []
  if (!w.rowLayers && when.some(x => itemStateOk(x?.state)))
    out['data-r-when'] = JSON.stringify(
      when.map(x => (itemStateOk(x?.state) ? [x.state.slice(5), x.is] : 0)),
    )
  const props = ROW_PROPS.flatMap(k => {
    const r = w.kind === 'button' ? w.bind?.[k] : undefined
    return r?.from === 'item' ? [[k, r.field]] : []
  })
  if (w.kind === 'image' && w.bind?.alt?.from === 'item')
    props.push(['alt', w.bind.alt.field])
  if (w.bind?.tip?.from === 'item') out['data-r-tip'] = w.bind.tip.field
  if (props.length)
    out['data-r-prop'] = JSON.stringify(Object.fromEntries(props))
  return out
}

const LAYOUT_WORDS = ['desktop', 'tablet', 'phone'] as const

/**
 * Edit mode only: where a node is hidden on a layout, the canvas keeps its place with a faded dashed note, "Portrait · hidden on phone".
 * The node itself stays display:none there; the editor's CSS shows the note only while that layout is the one being edited (`data-gh` lists
 * the layouts the node is hidden on). It has no data-id, so it can't be picked, and never reaches the live site.
 * Tables have no room for a stray element, so a node hidden in one gets no note.
 */
function ghost(c: Node, parent: Kind): HtmlNode | null {
  if (!c.hide || parent === 'table' || parent === 'table-row') return null
  const hidden = LAYOUT_WORDS.filter(l => !shownOn(c, l))
  if (!hidden.length) return null
  return el(
    parent === 'list' ? 'li' : 'div',
    {
      class: 's-ghost',
      'data-gh': hidden.join(' '),
      'data-in': parent === 'free' ? 'free' : undefined,
    },
    [
      el(
        'svg',
        {
          'aria-hidden': 'true',
          width: 14,
          height: 14,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': 2,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        },
        [
          el('path', {
            d: 'M9.9 4.2A10 10 0 0 1 12 4c6.5 0 10 8 10 8a17 17 0 0 1-2.2 3.2M6.6 6.6A16.7 16.7 0 0 0 2 12s3.5 8 10 8a9.7 9.7 0 0 0 5.4-1.6M2 2l20 20M9.9 9.9a3 3 0 0 0 4.2 4.2',
          }),
        ],
      ),
      ...hidden.map(l =>
        el('span', { 'data-l': l }, [`${c.name} · hidden on ${l}`]),
      ),
    ],
  )
}

const holdsLazy = (e: HtmlNode | string): boolean =>
  typeof e !== 'string' &&
  ((e.tag === 'img' && e.attrs?.loading === 'lazy') ||
    !!e.children?.some(holdsLazy))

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
    const mark = ctx.pictureMarks?.get(w)
    if (mark && holdsLazy(element)) {
      // a linked picture: the state hides the picture, not the link around it
      const at =
        w.kind === 'image' && element.tag === 'a'
          ? (element.children![0] as HtmlNode)
          : element
      at.attrs = { ...at.attrs, ...mark }
    }
    // The poster is authored content, including in edit/fragment output and
    // when no GPU program is delivered. Leave other background properties alone.
    const id = w.motion && 'poster' in w.motion && w.motion.poster
    const url = id && ctx.links.file(id)
    if (
      url &&
      urlOk(url) &&
      url.startsWith('/') &&
      !url.startsWith('//') &&
      (!ctx.availableMedia || knownMedia(url, ctx.availableMedia))
    ) {
      const attrs = (element.attrs ??= {})
      const quoted = url.replace(/["<>\s]/gu, c => encodeURIComponent(c))
      attrs.style = `${attrs.style ? attrs.style + ';' : ''}background-image:url("${quoted}");background-size:cover`
    }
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
  const { mode, classOf } = ctx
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
  const followed = [
    ...(ctx.follow?.tables.get(w.id) ?? []),
    // an act is a tool, which a page has only when the site turns them on
    ...((ctx.tools?.has(w.id) && ctx.follow?.acts.get(w.id)) || []),
  ]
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
    ...dataAttrs(w, ctx),
    // the order the list is built in, which a sort button turns round
    'data-r-by':
      ctx.rows?.sorted.has(w.id) && w.repeated?.sort
        ? `${w.repeated.sort.field} ${w.repeated.sort.dir}`
        : undefined,
    // the Markdown twin leaves out a node the style hides on every layout, as the page loads (not `data-s-`: that prefix is a state's and loads the states script)
    'data-tw-hidden':
      mode === 'live' &&
      !ctx.surface &&
      LAYOUT_WORDS.every(l => styleHidden(w.style, l))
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
    mode === 'edit'
      ? el(
          'div',
          {
            ...attrs,
            'data-sample': 'image',
            style: 'display:grid;place-items:center;box-sizing:border-box',
            class: cls('s-placeholder', 's-plate'),
            role: 'img',
            'aria-label':
              icon === 'photo'
                ? 'Sample photo, not yet chosen'
                : 'Sample video, not yet chosen',
          },
          [
            el(
              'svg',
              {
                'aria-hidden': 'true',
                viewBox: '0 0 48 48',
                width: '40%',
                fill: 'none',
                stroke: 'currentColor',
                'stroke-width': '2',
                'stroke-linecap': 'round',
                'stroke-linejoin': 'round',
              },
              [
                el('rect', { x: 6, y: 9, width: 36, height: 30, rx: 3 }),
                ...(icon === 'photo'
                  ? [
                      el('circle', { cx: 17, cy: 20, r: 3.5 }),
                      el('path', { d: 'M6 33l10-9 9 8 6-5 11 9' }),
                    ]
                  : [el('path', { d: 'M20 17l12 7-12 7z' })]),
              ],
            ),
          ],
        )
      : null
  const children = orderedChildren(w)
  const inner: Inner = {
    ...ctx,
    holds: undefined,
    // a framed island draws no fallback, so `keep` alone decides
    stableIds:
      ctx.stableIds ||
      (mode === 'live' &&
        w.kind === 'island' &&
        !!ctx.islands?.get(String(p.island))?.keep),
    inForm: w.kind === 'form' || ctx.inForm,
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
          mode === 'edit' ? ghost(c, w.kind) : null,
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
      return islandElement(b)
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
          ...firstRows(b, rows),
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
      return el(tagOf(spec, b), { ...attrs, ...firstRows(b, rows) }, rows)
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

/**
 * `showFirst` with a `chunk`: only the first rows are drawn until the tools script turns the list, so with no script it is an ordinary list of
 * those rows. A hidden row carries the attribute and the display, as a row's own display would win over `hidden`; the rows that change are
 * announced, by the attributes this gives for what holds them. A live list's rows come later, and a surface runs no page script.
 */
function firstRows(
  { w, p, ctx }: Build,
  rows: (HtmlNode | string)[],
): Attrs | undefined {
  if (
    p.showFirst !== true ||
    !isInt(p.chunk, 1, 50) ||
    w.live !== undefined ||
    ctx.mode === 'edit' ||
    ctx.surface
  )
    return undefined
  rows
    .filter((r): r is HtmlNode => typeof r !== 'string')
    .slice(p.chunk as number)
    .forEach(r => {
      const a = (r.attrs ??= {})
      a.hidden = true
      // the twin keeps the row: `more` shows it
      a['data-tw-more'] = true
      a.style = `${a.style ? a.style + ';' : ''}display:none`
    })
  // each letter of a search would have all the rows read, besides the count
  return ctx.rows?.counted.has(w.id)
    ? {}
    : { 'aria-live': 'polite', 'aria-atomic': 'true' }
}

const tagOf = (spec: KindSpec, b: Build) => {
  const tag = spec.tag(b.parent, b.w, b.grand)
  return TAGS.has(tag) ? tag : 'div'
}

/** The order a header cell's own sort button finds the table built in. */
function builtOrder(w: Node, ctx: Inner): string | undefined {
  let order: string | undefined
  walk(w, k => {
    for (const t of Array.isArray(k.on) ? k.on : []) {
      if (!isObj(t?.do) || !('sort' in t.do) || 'dir' in t.do) continue
      const by = ctx.targets?.get(t.do.sort)?.repeated?.sort
      if (by && by.field === t.do.field)
        order = by.dir === 'desc' ? 'descending' : 'ascending'
    }
  })
  return ctx.mode === 'live' && !ctx.surface ? order : undefined
}

/** What a header cell says of the order of its column: fixed, or as a site value has it, which the rows script follows. */
function sortedAttrs(w: Node, ctx: Inner): Attrs {
  const say = (way: unknown) =>
    way === 'asc' ? 'ascending' : way === 'desc' ? 'descending' : undefined
  const by = w.props?.sorted as
    string | { value: string; asc?: string; desc?: string } | undefined
  if (!isObj(by)) return { 'aria-sort': say(by) ?? builtOrder(w, ctx) }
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
  const lp: Attrs = layer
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
    layer === 'dialog'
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
      ...(w.kind === 'grid' && firstRows(b, rows)),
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
    links: {
      ...ctx.links,
      // `#top` is HTML's top of the document even when a node is named `top` (its `scrollTo` still finds it)
      fragment: id =>
        targets.has(id) && id !== 'top' && SAFE_ID.test(id) ? domId(id) : id,
    },
    tabs: tabInfo(node, id => (SAFE_ID.test(id) ? domId(id) : undefined)),
    ...(ctx.mode === 'live' && {
      choices: choiceInfo(node, ctx.doc.header?.state),
    }),
  }
  return build(node, inner, parent, null, undefined)
}
