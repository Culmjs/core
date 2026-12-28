import { ANCHOR_RE, isHeading } from '../document/sections.ts'
import { kindSpec, type Link, type Node, type Run } from '../document/index.ts'
import { COMMANDS, openedBy } from '../document/kinds.ts'
import { declsOf } from '../document/layers.ts'
import { LANG_RE } from '../document/languages.ts'
import { isObj, urlOk } from '../document/rules.ts'
import { codeLanguage } from '../document/codeLanguages.ts'
import { wordings, type WordRun } from '../document/whenProps.ts'
import { codeRunKey } from './stylesRules.ts'
import { submits } from '../validate/surface.ts'
import { MATH_ATTRS, MATH_TAG, MATH_TAGS, mathOk } from '../validate/tree.ts'
import {
  SAFE_ID,
  TAGS,
  str,
  domId,
  rowsId,
  el,
  glyph,
  invoker,
  nativeCommand,
  type Attrs,
  type Build,
  type Inner,
} from './elementsBase.ts'
import { type HtmlNode } from './html.ts'
import { href, knownMedia, linkProps, addressWords, mediaKey } from './links.ts'
import { pictureAttrs } from './pictures.ts'

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
}

/** Text with its character references resolved (the writer escapes it again), or null for a reference it does not know. */
function decode(s: string): string | null {
  let ok = true
  const out = s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (_, e: string) => {
    const code =
      e[0] === '#'
        ? e[1] === 'x' || e[1] === 'X'
          ? parseInt(e.slice(2), 16)
          : parseInt(e.slice(1), 10)
        : NaN
    const bad =
      e[0] === '#'
        ? !(code >= 1 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff))
        : !Object.hasOwn(ENTITIES, e)
    if (bad) ok = false
    return bad ? '' : e[0] === '#' ? String.fromCodePoint(code) : ENTITIES[e]
  })
  return ok ? out : null
}

/**
 * MathML from temml that `mathOk` passed, as elements. Every `<` opens a tag from the same allow-list, so nothing else can appear;
 * tags that do not nest, or a character reference outside the five and the numeric ones, write nothing.
 */
export function parseMath(src: string): HtmlNode[] | null {
  const root: HtmlNode = { tag: 'math-root', children: [] }
  const open: HtmlNode[] = [root]
  const top = () => open[open.length - 1].children!
  for (let i = 0; i < src.length;) {
    const lt = src.indexOf('<', i)
    const chunk = src.slice(i, lt < 0 ? undefined : lt)
    if (chunk) {
      const t = decode(chunk)
      if (t === null) return null
      top().push(t)
    }
    if (lt < 0) break
    const m = MATH_TAG.exec(src.slice(lt, lt + 2000))
    if (!m || !MATH_TAGS.has(m[2])) return null
    i = lt + m[0].length
    if (m[1]) {
      if (open.pop()?.tag !== m[2] || !open.length) return null
      continue
    }
    const attrs: Attrs = {}
    for (const a of m[3].matchAll(/([A-Za-z]+)=(?:"([^"<>]*)"|'([^'<>]*)')/g)) {
      const v = decode(a[2] ?? a[3])
      if (v === null || !MATH_ATTRS.has(a[1])) return null
      attrs[a[1]] = v
    }
    const e: HtmlNode = { tag: m[2], attrs, children: [] }
    top().push(e)
    if (!m[4]) open.push(e)
  }
  return open.length === 1 ? (root.children as HtmlNode[]) : null
}

/** The language of a text, a run or a button, where it says one; a surface writes none (`surface.lang`). */
const langAttr = (v: unknown, ctx: Build['ctx']) =>
  !ctx.surface && typeof v === 'string' && LANG_RE.test(v) ? v : undefined

function runs(b: Build): (HtmlNode | string)[] {
  const { w, p, ctx } = b
  const list = Array.isArray(p.runs) ? (p.runs as Run[]) : []
  const code = p.level === 'code'
  const out: (HtmlNode | string | null)[] = list.map((r, i) => {
    if (!isObj(r)) return null
    if (r?.br === true) return { tag: 'br' }
    // MathML is written as elements, but only after the same allow-list check the editor ran at save.
    if (typeof r?.math === 'string') {
      const m = mathOk(r.math) ? parseMath(r.math) : null
      return m && el('span', {}, m)
    }
    const words = typeof r?.text === 'string' ? r.text : null
    // Code: a run's colours are a class the page's CSS defines once, not a style on every token.
    if (code) {
      const c = ctx.classOf.get(codeRunKey(r))
      return c ? el('span', { class: c }, [words]) : words
    }
    // A row's field, a row's address and a site value are written by the live script: the element says which.
    const live = ctx.mode === 'live'
    const count = r.bind?.from === 'list' ? r.bind : undefined
    const from = (ref: typeof r.bind, kind: 'item' | 'value') =>
      live && isObj(ref) && ref.from === kind && typeof ref.field === 'string'
        ? ref.field
        : undefined
    const mark: Attrs = {
      // a count of a list's rows, which the rows script keeps
      'data-r-n':
        live && count && SAFE_ID.test(count.list)
          ? `${rowsId(count.list, ctx)}:${count.field}`
          : undefined,
      'data-l-text': from(r.bind, 'item'),
      'data-l-href': from(r.bindHref, 'item'),
      'data-v-text': from(r.bind, 'value'),
    }
    // the live script writes a text over all an element holds, so in a link of code the inner element takes it
    const { 'data-l-href': address, ...wordMark } = mark
    const onLink = r.code === true ? { 'data-l-href': address } : mark
    const inLink = (t: string | null | undefined) =>
      r.code === true ? el('code', wordMark, [t]) : t
    const lang = langAttr(r.lang, ctx)
    const marked =
      lang !== undefined || Object.values(mark).some(v => v !== undefined)
    // In the editor a run that came from a field is drawn as a chip; the live page has no mark.
    const cls =
      [
        r.code === true && 's-code',
        ctx.classOf.get(`${w.id}:run${i}`),
        ctx.mode === 'edit' && r.fromData && 's-field',
      ]
        .filter(Boolean)
        .join(' ') || undefined
    const to = r.link ? href(r.link, ctx.doc, ctx.links) : undefined
    if (to !== undefined) {
      const a = linkProps(to, ctx.mail, words ?? undefined)
      return el(
        'a',
        {
          class: cls,
          lang,
          ...a.props,
          ...(r.external ? { rel: 'noopener nofollow ugc' } : {}),
          ...onLink,
        },
        [inLink(a.text)],
      )
    }
    // an address the script fills makes an `a` with no `href` yet
    if (mark['data-l-href'] !== undefined)
      return el('a', { class: cls, lang, ...onLink }, [inLink(words)])
    return cls || marked
      ? el(r.code === true ? 'code' : 'span', { class: cls, lang, ...mark }, [
          words,
        ])
      : words
  })
  const has = (e: HtmlNode | string | null): e is HtmlNode | string =>
    e !== null
  const word = (r: WordRun | null) => r?.w ?? 0
  if (!list.some(word)) return out.filter(has)
  // the words for each state (`withWordings`), each in a span of its own: the page's CSS shows one of them
  return [...new Set(list.map(word))].map(k =>
    el(
      'span',
      { class: `s-w s-w${k}` },
      out.filter((_, i) => word(list[i]!) === k).filter(has),
    ),
  )
}

/**
 * A file's address; `resolve` has already held it to the address check. With an inventory of the site's files, a local address
 * that is not in it is noted: a name that differs only in capitals or Unicode form opens on one file system and is a 404 on a host.
 */
const fileOf = (b: Build, id: unknown, prop = 'assetId') => {
  const f = typeof id === 'string' ? b.ctx.links.file(id) : undefined
  const held = b.ctx.availableMedia
  if (f && held && /^\/(?!\/)/.test(f) && !knownMedia(f, held)) {
    const stem = (x: string) =>
      x
        .toLowerCase()
        .replace(/^\/assets\//, '')
        .replace(/\.\w+$/, '')
    const near = [...held].find(x => stem(x) === stem(f))
    b.ctx.missingMedia?.set(`${b.w.id} ${prop} ${String(id)}`, {
      code: 'INVALID_NODE',
      message: `The file "${String(id)}" is not among the site's files. A file name matches letter for letter: capitals and accents count, and so does the ending.${near ? ` Write "${near.replace(/^\/assets\//, '')}".` : ''}`,
      nodeId: b.w.id,
      path: `props.${prop}`,
    })
  }
  return f
}

export const FILE_NAME = /^\w[\w./ -]*\.\w+$/

/** The kinds that draw their own content: text, image, icon, video and button. */
export function textElement(b: Build): HtmlNode | null {
  const { w, p, ctx, attrs, parent, grand } = b
  switch (w.kind) {
    case 'text': {
      const body = runs(b)
      // the heading's own address is its id; one that has an id already (a layer it names, a link to the block) holds a mark with it
      const anchor =
        !ctx.surface && isHeading(p.level) && ANCHOR_RE.test(str(p.anchor))
          ? str(p.anchor)
          : undefined
      if (anchor && attrs.id) body.unshift(el('span', { id: anchor }))
      const tag = kindSpec('text')!.tag(parent, w, grand)
      const safe = TAGS.has(tag) ? tag : 'div'
      return el(
        safe,
        {
          ...attrs,
          class:
            [attrs.class, p.visuallyHidden === true && 's-vh']
              .filter(Boolean)
              .join(' ') || undefined,
          id: attrs.id ?? anchor,
          'aria-current': p.current === true ? 'page' : undefined,
          'data-say':
            (p.announce === true && ctx.mode === 'live' && !ctx.surface) ||
            undefined,
          // a screen reader hears each new count, once: `announce` says it already
          role:
            ctx.mode === 'live' &&
            p.announce !== true &&
            Array.isArray(p.runs) &&
            (p.runs as Run[]).some(r => r?.bind?.from === 'list')
              ? 'status'
              : attrs.role,
          lang: langAttr(p.lang, ctx),
          // a site's own: a surface refuses a text's `dir` (`surface.dir`), so the guard only keeps a client from writing it
          dir:
            !ctx.surface &&
            (p.dir === 'auto' || p.dir === 'ltr' || p.dir === 'rtl')
              ? p.dir
              : undefined,
        },
        p.level === 'code'
          ? [
              el(
                'code',
                {
                  // for the Markdown twin's fence, and a script that looks for it
                  class:
                    !ctx.surface && codeLanguage(p.language)
                      ? `language-${str(p.language)}`
                      : undefined,
                },
                body,
              ),
            ]
          : body,
      )
    }
    case 'image': {
      const src =
        typeof p.src === 'string'
          ? urlOk(p.src)
            ? p.src
            : // the name of a file of the site, as `assetId` takes it: what a data row usually holds
              FILE_NAME.test(p.src)
              ? fileOf(b, p.src, 'src')
              : undefined
          : fileOf(b, p.assetId)
      // a row's picture: the script sets `src` from the answer, keeping its size and link
      const liveSrc = ctx.mode === 'live' && attrs['data-l-src'] !== undefined
      if (!src && !liveSrc) {
        if (typeof p.fallback === 'string' && p.fallback)
          return el(
            'span',
            {
              ...attrs,
              role: 'img',
              'aria-label': str(p.alt) || str(p.fallback),
            },
            [p.fallback],
          )
        return b.plate('photo')
      }
      // a live row's address goes on the link around the picture
      const { 'data-l-href': liveHref, ...own } = attrs
      const plan = ctx.picturePlans?.get(w)
      // the script gives a live row's picture its own file, so nothing of this one's is written
      const key = liveSrc ? undefined : mediaKey(src, ctx.pictures)
      const file = key === undefined ? undefined : ctx.pictures!.get(key)
      const more = plan && pictureAttrs(w, plan, src, file)
      const img: HtmlNode = {
        tag: 'img',
        attrs: {
          ...own,
          class: b.cls(more?.mark),
          ...(src ? { src } : {}),
          alt: str(p.alt),
          ...(typeof p.width === 'number' && Number.isFinite(p.width)
            ? { width: Math.round(p.width) }
            : {}),
          ...(typeof p.height === 'number' && Number.isFinite(p.height)
            ? { height: Math.round(p.height) }
            : {}),
          ...more?.attrs,
        },
      }
      // A linked picture: the `a` takes no part in the layout (`display:contents`), so the picture keeps its place in the row or column; a link that points nowhere leaves the picture alone.
      const to =
        p.link && typeof p.link === 'object'
          ? href(p.link as Link, ctx.doc, ctx.links)
          : undefined
      if (to === undefined && liveHref === undefined) return img
      return el(
        'a',
        {
          ...(to === undefined ? {} : linkProps(to, ctx.mail).props),
          'data-l-href': liveHref,
          style: 'display:contents',
        },
        [img],
      )
    }
    case 'video': {
      const f = fileOf(b, p.assetId)
      if (!f) return b.plate('video')
      return {
        tag: 'video',
        attrs: {
          ...attrs,
          src: f,
          poster: fileOf(b, p.poster, 'poster'),
          // no autoplay, so without controls a visitor could not start it: only an explicit `false` takes them off
          controls: p.controls === false ? undefined : '',
          loop: p.loop ? '' : undefined,
          muted: p.muted ? '' : undefined,
          playsinline: '',
        },
      }
    }
    case 'icon': {
      const name = str(p.name)
      const g = glyph(name, {}, ctx.icons)
      // A linked icon is a link named by its label (else its tooltip, else the icon's own name); a link that points nowhere leaves a plain icon.
      const to =
        p.link && typeof p.link === 'object'
          ? href(p.link as Link, ctx.doc, ctx.links)
          : undefined
      if (to === undefined) return g && el('span', attrs, [g])
      const said = str(p.label) || str(p.tip)
      if (!g) {
        // with no drawing the link stays, and shows its name or its address
        const mail = linkProps(to, ctx.mail, said || addressWords(to))
        return el('a', { ...attrs, ...mail.props }, [mail.text!])
      }
      const mail = linkProps(to, ctx.mail)
      return el(
        'a',
        {
          ...attrs,
          ...mail.props,
          'aria-label': said || name,
        },
        [g],
      )
    }
    default:
      return button(b)
  }
}

/**
 * A close button that also follows a link or submits its form. A browser runs a command on neither an `a` nor a submit button, so the states
 * script shuts the dialog (a submit only when its form is valid). A close button in a form submits it only with `type: "submit"`; with none it keeps the command and presses nothing, as before.
 */
export const closesAlso = (
  w: Node,
  ctx: Pick<Inner, 'inForm' | 'surface'>,
): boolean => {
  const p = w.props ?? {}
  return (
    w.kind === 'button' &&
    !ctx.surface &&
    p.command === 'close' &&
    typeof p.opens === 'string' &&
    SAFE_ID.test(p.opens) &&
    (isObj(p.link) || (!!ctx.inForm && p.type === 'submit' && !changesState(w)))
  )
}

const commandOf = (
  w: Node,
  ctx: Pick<Inner, 'targets' | 'inForm' | 'surface' | 'rows'>,
): Attrs | undefined => {
  const cmd = ownCommand(w, ctx)
  // a sheet is filled before it opens, so the rows script gives the button its command: with no script it opens nothing
  return cmd &&
    /^(show|toggle)/.test(String(cmd.command)) &&
    openedBy(w).some(id => ctx.rows?.sheets.has(id))
    ? { 'data-r-open': JSON.stringify(cmd) }
    : cmd
}
const ownCommand = (
  w: Node,
  ctx: Pick<Inner, 'targets' | 'inForm' | 'surface'>,
) => {
  const p = w.props ?? {}
  return typeof p.command === 'string' &&
    COMMANDS.includes(p.command) &&
    typeof p.opens === 'string' &&
    SAFE_ID.test(p.opens)
    ? closesAlso(w, ctx)
      ? undefined
      : invoker(domId(p.opens), p.command)
    : nativeCommand(w, ctx)
}

// Any click action, goTo included: the script does it, so the button must not also submit its form.
const changesState = (w: Node) =>
  (Array.isArray(w.on) ? w.on : []).some(
    t => isObj(t) && t.on === 'click' && isObj(t.do),
  )

/** Whether a click moves a state only when the fields that show are right. */
const checksFirst = (w: Node) =>
  (Array.isArray(w.on) ? w.on : []).some(
    t => isObj(t) && isObj(t.do) && 'valid' in t.do && t.do.valid === true,
  )

/** A button with a link, or a bound link a live row fills in (`data-l-href`), is an `<a>`. */
const linked = (w: Node) => !!w.props?.link || !!w.bind?.link

/**
 * Whether a button kind draws as a `<button>` (the look's label font applies) and not as a link `<a>`: one with no link is a `<button>`, so the keyboard reaches it.
 * `ctx` holds what the walk carries (tab attributes, trigger targets).
 */
export function rendersButton(
  w: Node,
  ctx: Pick<Inner, 'tabs' | 'targets' | 'inForm' | 'surface' | 'rows'>,
): boolean {
  return (
    ctx.tabs?.get(w.id)?.role === 'tab' || !!commandOf(w, ctx) || !linked(w)
  )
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
const onHover = ({ p, ctx, attrs }: Build, cmd: Attrs): Attrs => {
  if (
    ctx.mode !== 'live' ||
    ctx.surface ||
    p.openOn !== 'hover' ||
    !['toggle', 'show'].includes(String(cmd.popovertargetaction))
  )
    return {}
  const layer = ctx.targets?.get(p.opens as string)
  return {
    'data-hover': true,
    'aria-describedby':
      layer && readsOut(layer) && !attrs['aria-description']
        ? domId(layer.id)
        : undefined,
  }
}

function button(b: Build): HtmlNode {
  const { w, p, ctx, attrs, parent } = b
  const { mode } = ctx
  // a click that takes its row waits for the rows script, which switches the button on
  const disabled =
    mode === 'edit' || p.disabled === true || attrs['data-r-set'] !== undefined
      ? ''
      : undefined
  const only = p.iconOnly === true
  // A button whose base layer sets a `gap` spaces its icon with that gap alone, so the icon carries no margin of its own;
  // a gap set only in another layer (phone, tablet, a state) leaves the margin, so the icon and label never touch.
  const gapped = w.style?.base?.gap !== undefined
  // an `iconSize` in any layer: the button's rules size the icon by this class
  const sized = declsOf(w.style).some(d => d.iconSize !== undefined)
  const svg = glyph(
    p.icon,
    {
      ...(sized ? { class: 's-bi' } : {}),
      ...(only
        ? {}
        : gapped
          ? { style: 'flex:none' }
          : {
              style: `${p.iconAfter === true ? 'margin-inline-start' : 'margin-inline-end'}:0.5em;flex:none`,
            }),
    },
    ctx.icons,
  )
  // an icon button with no label and no drawing would show nothing to press
  const name = str(p.label) || (only && !svg ? str(p.tip) || str(p.icon) : '')
  // A button with words to show once it has done its job, or while it works (scripts/toolsHost.ts), holds its label in a span the
  // script rewrites, so an icon or a shape stays. A surface runs no page script.
  const said =
    mode === 'live' && !ctx.surface && (str(p.done) || str(p.busy))
      ? true
      : undefined
  // Shapes behind the label are written first, inside the same element.
  const shapes = w.children?.length ? b.kids() : []
  // A live-row button with an icon, shapes, `iconOnly`, or a tool label keeps `data-l-text` on its inner span so row hydration preserves them.
  const innerText =
    attrs['data-l-text'] !== undefined &&
    (svg || shapes.length > 0 || only || said)
      ? attrs['data-l-text']
      : undefined
  // `current` marks the button as the open page, so its `current` layer dresses it
  const current = p.current === true ? 'page' : undefined
  const outerAttrs = {
    ...attrs,
    ...(innerText !== undefined ? { 'data-l-text': undefined } : {}),
    // the key is added only when set, so a link to the open page keeps its attribute order
    ...(current ? { 'aria-current': current } : {}),
    ...(p.lang === undefined ? {} : { lang: langAttr(p.lang, ctx) }),
  }
  // An icon sits before the label; with `iconOnly` the label stays for assistive technology only.
  const worded = wordings(w)
  const says: (HtmlNode | string)[] = worded.length
    ? [name, ...worded.map(x => str(x.label))].map((t, k) =>
        el('span', { class: `s-w s-w${k}` }, [t]),
      )
    : [name]
  const words: (HtmlNode | string)[] =
    only && svg
      ? [
          el(
            'span',
            { class: 's-vh', 'data-s-label': said, 'data-l-text': innerText },
            says,
          ),
        ]
      : said || innerText !== undefined
        ? [
            el('span', { 'data-s-label': said, 'data-l-text': innerText }, [
              name,
            ]),
          ]
        : says
  const label: (HtmlNode | string)[] = [
    ...shapes,
    ...(svg
      ? p.iconAfter === true
        ? [...words, svg]
        : [svg, ...words]
      : words),
  ]
  const real = (more: Attrs = {}) =>
    el('button', { ...outerAttrs, ...more, type: 'button', disabled }, label)
  if (ctx.tabs?.get(w.id)?.role === 'tab') return real()
  // A command button needs a target in the same document: the browser does the rest.
  const cmd = commandOf(w, ctx)
  if (cmd) return real({ ...cmd, ...onHover(b, cmd) })
  // With no link a button is a real button, so the keyboard reaches it and a screen reader announces it. Only the button validation counts
  // as a submit on a surface; one that changes a state or scrolls does not submit; a form's other button submits it, which an `a` can't
  // (including inside row/column/grid/box nested under a form).
  if (!linked(w)) {
    const submit = ctx.surface
      ? ctx.inActionForm && submits(w)
      : p.type !== 'button' &&
        !changesState(w) &&
        (parent === 'form' || ctx.inForm)
    return el(
      'button',
      {
        ...outerAttrs,
        type: submit ? 'submit' : 'button',
        // what its press carries: a surface's mount reads it here
        ...(ctx.surface && w.action?.value !== undefined
          ? { value: w.action.value }
          : {}),
        ...(ctx.surface && w.action?.moves ? { 'data-move': true } : {}),
        disabled,
        // read by the form script; a surface runs none
        'data-valid':
          ctx.mode === 'live' && !ctx.surface && checksFirst(w)
            ? ''
            : undefined,
      },
      label,
    )
  }
  const link =
    p.link && typeof p.link === 'object'
      ? href(p.link as Link, ctx.doc, ctx.links)
      : undefined
  // `{address}` in a mailto link is where the shared page's address would go; `Links` has no origin, so it is empty (REFERENCE.md)
  const to = link?.startsWith('mailto:') ? link.replace('{address}', '') : link
  // A button in a list row or the header that links to the open page (a repeated row's id has a `~`) marks it, so its `current` layer can dress it, as a menu entry does.
  const here =
    to && (ctx.header || w.id.includes('~')) && ctx.current !== undefined
      ? ctx.doc.pages.find(pg => pg.id === ctx.current)
      : undefined
  const mail = linkProps(to, ctx.mail, name)
  const { labelFont, labelCase } = ctx.doc.look ?? {}
  return el(
    'a',
    {
      ...outerAttrs,
      ...((labelFont || labelCase) && {
        class: ['s-lb', attrs.class].filter(Boolean).join(' '),
      }),
      ...mail.props,
      download: p.download ? '' : undefined,
      'aria-current':
        here && to === ctx.links.page(here.slug) ? 'page' : current,
    },
    mail.text !== undefined && mail.text !== name && !worded.length
      ? [
          ...shapes,
          innerText !== undefined
            ? el('span', { 'data-l-text': innerText }, [mail.text])
            : mail.text,
        ]
      : label,
  )
}
