import { searchOf } from '../document/search.ts'
import { walk, type Kind, type Node } from '../document/index.ts'
import { ROW_PROPS, isOff, opensOnHover } from '../document/kinds.ts'
import { gpuMotion } from '../document/tree.ts'
import { flatReplies, itemStateOk, nameOk } from '../document/app.ts'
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
import { canonicalJson } from '../document/hash.ts'
import { WIDTH_LAYERS } from '../document/layers.ts'
import { shownOn } from '../layout/placement.ts'
import {
  SAFE_ID,
  UI,
  labelOf,
  str,
  domId,
  el,
  nativeCommand,
  rowsId,
  type Attrs,
  type Build,
  type ElementCtx,
  type Inner,
} from './elementsBase.ts'
import { unname, type Wrap } from './elementsForm.ts'
import { armOf } from './elements.ts'
import { closesAlso, linked } from './elementsText.ts'
import { dotFile, knownMedia, passwordBar } from './links.ts'
import { formSource } from './policy.ts'
import { nodeCanShow } from '../document/visibility.ts'
import { EMBEDS, embedUrl } from '../document/embed.ts'
import { type HtmlNode } from './html.ts'
import { onlyUrls, searchAttr } from './search.ts'

/** What only a site writes on its elements: the attributes its page scripts read, and what the editor's canvas shows. */

const EVENTS = new Set([
  'click',
  'hover',
  'enter-view',
  'leave-view',
  'submit',
  'scroll',
  'change',
])

const LAYOUT_WORDS = ['desktop', 'tablet', 'phone'] as const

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
  label: 'data-l-text',
  link: 'data-l-href',
  src: 'data-l-src',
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
  return out.length ? canonicalJson(out) : undefined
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

/** What a live page's scripts read, added to the states in `out`. `data-s-on` is `<event>:<verb>:<arg>[:<value>]`, entries separated by spaces. */
export function pageAttrs(w: Node, ctx: Inner, out: Attrs): Attrs {
  // a state of the same name keeps its attribute
  for (const [k, v] of Object.entries(toolAttrs(w)))
    if (v !== undefined && out[k] === undefined) out[k] = v
  const entries: string[] = []
  const own: string[] = []
  // a click that sets a value from a live row: all its actions, which the rows script runs with the words of the row
  const click: (string | string[])[] = []
  // one that a `when` entry switches is off only for now: the drawn tree holds what it is at the start
  const off =
    isOff(w) && !w.style?.when?.some(x => x.props?.disabled !== undefined)
  for (const t of Array.isArray(w.on) ? w.on : []) {
    const d =
      isObj(t) && typeof t.on === 'string' && EVENTS.has(t.on) && isObj(t.do)
        ? (t.do as Record<string, unknown>)
        : undefined
    if (!d) continue
    // the browser holds back a disabled button's click and nothing else: its other triggers are not written, nor the pointer's on a disabled text or block
    if (off && (w.kind === 'button' ? t.on !== 'click' : t.on === 'hover'))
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
        (!off || w.bind?.disabled)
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
    const tool = LIST_TOOLS.find(v => v in d)
    let rest = !tool
      ? armOf(d, ctx)
      : !byData(t.on, d) && t.on === toolEvent(tool)
        ? toolArm(tool, d, ctx)
        : undefined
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
  if (w.rowSets) out['data-r-to'] = w.rowSets.join(' ')
  // a live node: its setting for the live script, the state it holds, and (for a list) the most rows the repeat asks for
  if (isObj(w.live)) {
    const { live } = w
    // one order of keys, so the order an author or a tool wrote them in does not change the page
    out['data-l'] = canonicalJson({
      ...live,
      ...(Array.isArray(live.then) ? { then: flatReplies(live.then) } : {}),
      ...(Array.isArray(live.else) ? { else: flatReplies(live.else) } : {}),
    })
    out['data-s-live'] = 'loading'
    const max = w.repeat?.max
    if (typeof max === 'number' && Number.isInteger(max) && max >= 0)
      out['data-l-max'] = String(max)
  }
  const search = searchOf(w)
  if (search) out['data-q'] = searchAttr(search, ctx)
  // inside a live list's row: the fields the script writes into the copy
  for (const [k, attr] of Object.entries(ROW_ATTR)) {
    const r: unknown = isObj(w.bind) ? w.bind[k] : undefined
    if (isObj(r) && r.from === 'item' && typeof r.field === 'string')
      out[attr] = r.field
  }
  const acts = rowActions(w, ctx)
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
  if (w.each !== undefined) out['data-r-key'] = ctx.rows?.sheets.get(w.id)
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

/**
 * Edit mode only: where a node is hidden on a layout, the canvas keeps its place with a faded dashed note, "Portrait · hidden on phone".
 * The node itself stays display:none there; the editor's CSS shows the note only while that layout is the one being edited (`data-gh` lists
 * the layouts the node is hidden on). It has no data-id, so it can't be picked, and never reaches the live site.
 * Tables have no room for a stray element, so a node hidden in one gets no note.
 */
export function ghost(c: Node, parent: Kind): HtmlNode | null {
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

/** The editor's plate for an empty picture or video; the published page leaves it out. */
export const plate = (
  icon: 'photo' | 'video',
  attrs: Attrs,
  cls: Build['cls'],
  mode: ElementCtx['mode'],
): HtmlNode | null =>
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

/**
 * `showFirst` with a `chunk`: only the first rows are drawn until the tools script turns the list, so with no script it is an ordinary list of
 * those rows. A hidden row carries the attribute and the display, as a row's own display would win over `hidden`; the rows that change are
 * announced, by the attributes this gives for what holds them. A live list's rows come later, and a surface runs no page script.
 */
export function firstRows(
  { w, p, ctx }: Build,
  rows: (HtmlNode | string)[],
): Attrs | undefined {
  if (
    p.showFirst !== true ||
    !isInt(p.chunk, 1, 50) ||
    w.live !== undefined ||
    ctx.mode === 'edit'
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

/** The order a header cell's own sort button finds the table built in. */
export function builtOrder(w: Node, ctx: Inner): string | undefined {
  let order: string | undefined
  walk(w, k => {
    for (const t of Array.isArray(k.on) ? k.on : []) {
      if (!isObj(t?.do) || !('sort' in t.do) || 'dir' in t.do) continue
      const by = ctx.targets?.get(t.do.sort)?.repeated?.sort
      if (by && by.field === t.do.field)
        order = by.dir === 'desc' ? 'descending' : 'ascending'
    }
  })
  return ctx.mode === 'live' ? order : undefined
}

/** The buttons whose `filter`, `more` or `turn` names a list inside a row they are not in: each row has a copy under a name of its own, so the button finds none. */
export function toolsApart(
  shell: Node,
): { id: string; path: string; list: string }[] {
  const ids = new Set<string>()
  const rows = new Set<string>()
  walk(shell, w => {
    ids.add(w.id)
    // the names a copy had before it was in this row, and in the row around that one
    for (let i = w.id.indexOf('~'); i > 0; i = w.id.indexOf('~', i + 1))
      rows.add(w.id.slice(0, i))
  })
  const out = new Map<string, { id: string; path: string; list: string }>()
  walk(shell, w => {
    ;(Array.isArray(w.on) ? w.on : []).forEach((t, i) => {
      const d = isObj(t?.do) ? (t.do as Record<string, unknown>) : {}
      const list = d.filter ?? d.more ?? d.turn
      if (typeof list !== 'string' || ids.has(list) || !rows.has(list)) return
      const id = w.id.split('~')[0]!
      out.set(`${id} ${i}`, { id, path: `on.${i}`, list: list.split('~')[0]! })
    })
  })
  return [...out.values()]
}

/** Notes a picture or video that names a local file the site does not hold. */
export function missing(b: Build, id: unknown, prop: string, f: string) {
  const held = b.ctx.availableMedia
  if (held && /^\/(?!\/)/.test(f) && !knownMedia(f, held)) {
    const stem = (x: string) =>
      x
        .toLowerCase()
        .replace(/^\/assets\//, '')
        .replace(/\.\w+$/, '')
    const near = [...held].find(x => stem(x) === stem(f))
    b.ctx.missingMedia?.set(`${b.w.id} ${prop} ${String(id)}`, {
      code: 'INVALID_NODE',
      message: `The file "${String(id)}" is not among the site's files. ${dotFile(id) || 'A file name matches letter for letter: capitals and accents count, and so does the ending.'}${near ? ` Write "${near.replace(/^\/assets\//, '')}".` : ''}`,
      nodeId: b.w.id,
      path: `props.${prop}`,
    })
  }
}

/** Kinds that only show something: a layer of these alone, with no link, can be read out as one description. */
const SHOWN_ONLY = new Set([
  'text',
  'icon',
  'image',
  'shape',
  'divider',
  'box',
  'row',
  'column',
  'grid',
])
const readsOut = (w: Node): boolean =>
  SHOWN_ONLY.has(w.kind) &&
  !linked(w) &&
  !(Array.isArray(w.props?.runs) ? w.props.runs : []).some(
    r => isObj(r) && 'link' in r && r.link !== undefined,
  ) &&
  (w.children ?? []).every(readsOut)

/**
 * What a button that opens its layer on hover carries on a published page: the mark the hover script reads and, when the layer holds words and
 * pictures only (a tooltip), `aria-describedby`, so a screen reader says them with the button. A layer with a link or a control is not flattened
 * into a description: the button says whether it is open, as any popover's does.
 */
export const onHover = ({ w, p, ctx, attrs }: Build, cmd?: Attrs): Attrs => {
  if (
    ctx.mode !== 'live' ||
    ctx.surface ||
    p.openOn !== 'hover' ||
    (cmd
      ? !['toggle', 'show'].includes(String(cmd.popovertargetaction))
      : !opensOnHover(w))
  )
    return {}
  const layer = ctx.targets?.get(p.opens as string)
  return {
    // with a command the button names its layer itself
    'data-hover': cmd ? true : domId(p.opens as string),
    'aria-describedby':
      layer && readsOut(layer) && !attrs['aria-description']
        ? domId(layer.id)
        : undefined,
  }
}

/**
 * The static markup the embed host takes over: a play link, over the poster when the provider has one, or for a form
 * provider an open link with no poster. No frame, no script.
 */
export function embed({ p, attrs, cls, plate }: Build): HtmlNode | null {
  const src = embedUrl(p.provider, p.id, 'page')
  if (!src) return plate('video')
  const spec = EMBEDS[p.provider as string]
  const poster = !spec.form && embedUrl(p.provider, p.id, 'poster')
  return el('div', { ...attrs, class: cls('s-embed') }, [
    el(
      'a',
      {
        class: spec.form ? 's-embed-go s-embed-form' : 's-embed-go',
        href: src,
        target: '_blank',
        rel: 'noopener noreferrer',
        'data-embed': p.provider as string,
        'data-embed-id': p.id as string,
      },
      [
        poster &&
          ({
            tag: 'img',
            attrs: {
              src: poster,
              alt: '',
              loading: 'lazy',
              referrerpolicy: 'no-referrer',
            },
          } as HtmlNode),
        el('span', {}, [(spec.form ? UI.open : UI.play)(spec.name)]),
      ],
    ),
  ])
}

/** The site's languages, each a link in its own language; nothing when the host passed no alternate. */
export function languageMenu(ctx: Inner, wrap: Wrap): HtmlNode | null {
  const { doc } = ctx
  const live = ctx.mode === 'live'
  const alts = ctx.alternates ?? []
  if (!alts.length) return null
  const now = alts.find(a => a.code === ctx.lang)
  // the effective direction is the container's if overridden, else the page's; a link written the other way says so, or it would inherit it
  const dirOf = (code?: string) =>
    doc.languages?.find(l => l.code === code)?.dir === 'rtl' ? 'rtl' : 'ltr'
  const pageDir =
    ctx.rtl !== undefined ? (ctx.rtl ? 'rtl' : 'ltr') : dirOf(ctx.lang)
  return wrap(
    now?.name ?? labelOf(ctx, 'languages'),
    now?.code,
    alts.map(a =>
      el(
        'a',
        {
          href: live ? a.href : undefined,
          lang: a.code,
          dir: dirOf(a.code) === pageDir ? undefined : dirOf(a.code),
          hreflang: live ? a.code : undefined,
          'aria-current': a === now ? 'page' : undefined,
        },
        [a.name],
      ),
    ),
    labelOf(ctx, 'languages'),
  )
}

/** A form that posts to the address the host gives, or that the live script sends. */
export function siteForm({ p, attrs, ctx, kids, w }: Build): HtmlNode {
  const id = str(p.formId, 'Contact')
  const to = ctx.links.form?.(id)
  const live = isObj(w.live)
  // A live form is sent by the live script. Without the script its native submit must do nothing: no address, `method="dialog"` (a no-op outside a dialog), no static form id, and no `name` on its fields (the script reads `data-key`). The honeypot stays: the script reads it.
  let action = to !== undefined && urlOk(to) && !live ? to : undefined
  if (action !== undefined) ctx.formTo?.add(formSource(action) ?? "'self'")
  else if (!live) ctx.formTo?.add("'self'")
  const inner = kids()
  const { passwords } = ctx.links
  const expected =
    passwords === true ||
    (typeof passwords === 'function' && passwords(id) === true)
  // judged by what was drawn, so a field of a component, an override or a look counts
  // an address that cannot be used counts where the host says it takes a password: dropped, the password would go to the page itself
  const bar =
    to !== undefined &&
    !live &&
    (action !== undefined || expected) &&
    inner.some(x => holdsInput(x, 'password'))
      ? passwordBar(to, expected)
      : undefined
  if (bar) {
    action = undefined
    walk(w, n => {
      if (n.kind !== 'field' || n.props?.input !== 'password') return
      // a field in a list is told once, at its id in the document (a row adds `~n`)
      const nodeId = n.id.replace(/~[^.~]+/g, '')
      if (!ctx.barred?.some(b => b.nodeId === nodeId))
        ctx.barred?.push({
          code: 'POLICY_VIOLATION',
          message: bar,
          nodeId,
          path: 'props.input',
        })
    })
  }
  if (live) unname(inner)
  const words = ctx.doc.languages?.find(l => l.code === ctx.lang)?.labels
  const said = {
    'data-missing': words?.missing,
    'data-wrong': words?.wrong,
  }
  return el(
    'form',
    {
      ...attrs,
      action,
      method: live ? 'dialog' : 'post',
      enctype:
        !live && inner.some(x => holdsInput(x, 'file'))
          ? 'multipart/form-data'
          : undefined,
      novalidate: p.validate === 'server' ? '' : undefined,
      ...said,
    },
    [
      live
        ? ''
        : {
            tag: 'input',
            attrs: {
              type: 'hidden',
              name: 'form',
              value: id,
            },
          },
      // `inert`: tabindex -1 alone still takes the focus a dialog gives its first control
      el('label', { class: 's-trap', 'aria-hidden': 'true', inert: true }, [
        labelOf(ctx, 'trap'),
        {
          tag: 'input',
          attrs: { name: 'website', tabindex: -1, autocomplete: 'off' },
        },
      ]),
      ...inner,
    ],
  )
}

const holdsInput = (e: HtmlNode | string, type: string): boolean =>
  typeof e !== 'string' &&
  ((e.tag === 'input' && e.attrs?.type === type) ||
    (e.children ?? []).some(x => holdsInput(x, type)))

const holdsLazy = (e: HtmlNode | string): boolean =>
  typeof e !== 'string' &&
  ((e.tag === 'img' && e.attrs?.loading === 'lazy') ||
    !!e.children?.some(holdsLazy))

/** What a page adds to an element once it is drawn: the mark the picture script reads, and the poster of a motion; and what it takes from the row of a search. */
export function finish(element: HtmlNode, w: Node, ctx: Inner) {
  if (searchOf(w)) onlyUrls(element)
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
  const id = gpuMotion(w)?.poster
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

/** The id of a part as an address writes it, `#top` apart. */
const SAFE_PART = /^(?!top$)[\w.~-]+$/
/** With `current: "auto"` on the block or one around it: a link to the open page says so, and one to a part of it is marked for the base script, which says which part is being read. */
export function currentAttrs({ p, ctx }: Build, to: string): Attrs {
  const page =
    (p.current === 'auto' || ctx.marks) && !ctx.surface
      ? ctx.doc.pages.find(pg => pg.id === ctx.current)
      : undefined
  if (!page) return {}
  const bare = (x: string) => x.replace(/(.)\/$/, '$1')
  const [path, id] = to.split('#')
  const here =
    !path ||
    [ctx.links.page(page.slug), page.slug].some(x => bare(x) === bare(path))
  if (!here) return {}
  if (id === undefined) return { 'aria-current': 'page' }
  return SAFE_PART.test(id) && ctx.mode === 'live' ? { 'data-read': true } : {}
}

const ways = (w: Node): number =>
  !nodeCanShow(w)
    ? 0
    : w.kind === 'menu'
      ? w.props?.which === 'languages'
        ? 0
        : 2
      : (w.kind === 'button' && (w.props?.link || w.bind?.link) ? 1 : 0) +
        (w.children ?? []).reduce((n, c) => n + ways(c), 0) * (w.repeat ? 2 : 1)
/** A published page whose header has a menu (not only a language switch), or two links or more, opens with a link past it, to the page's own content. */
export const skips = (header: Node) => ways(header) > 1

/** What the states a node holds start as, `<state>=<value>`, beside those of the blocks around it: a `when` entry reads any of them. */
export const startsOf = (w: Node, around: ReadonlySet<string> = new Set()) =>
  w.state?.length
    ? new Set([...around, ...w.state.map(s => `${s.name}=${s.initial}`)])
    : around

/** Whether the style hides a node at every width while each state has its first value. The last `when` entry that holds then decides at every width; without one, the base does, unless a width layer shows the node. */
export const startsHidden = (
  w: Node,
  starts: ReadonlySet<string> = new Set(),
): boolean =>
  w.style?.when?.findLast(
    (x, i) =>
      x.decl?.hidden !== undefined &&
      (w.rowLayers?.includes(i) || starts.has(`${x.state}=${x.is}`)),
  )?.decl?.hidden ??
  (w.style?.base?.hidden === true &&
    WIDTH_LAYERS.every(l => w.style![l]?.hidden !== false))

/** `startsOf` for the page round a root: the site's values, and the states of the header, which the whole page reads. */
export const siteStarts = (doc: Inner['doc'], node: Node) =>
  startsOf(
    doc.header ?? node,
    new Set(
      doc.values?.map(v => `site.${v.name}=${v.secret ? 'unset' : v.initial}`),
    ),
  )
