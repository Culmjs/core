import { postedName, walk, type Link } from '../document/index.ts'
import { WEEKDAYS } from '../document/kinds.ts'
import { fieldRole, isTextarea } from '../document/tools.ts'
import { nameOk, usedAlone } from '../document/app.ts'
import { langOf } from '../document/languages.ts'
import { PAGE_MENUS } from '../document/pageMenus.ts'
import { DETAILS_NAME, isObj, oneOf, urlOk } from '../document/rules.ts'
import { EMBEDS, embedUrl } from '../document/embed.ts'
import {
  SAFE_ID,
  UI,
  domId,
  el,
  glyph,
  labelOf,
  str,
  type Attrs,
  type Build,
} from './elementsBase.ts'
import { type HtmlNode } from './html.ts'
import { href, passwordBar } from './links.ts'
import { formSource } from './policy.ts'
import { selectIcon } from '../style/openingPlan.ts'

/** The kinds that gather others: embed, menu, form, field and details. */
export function formElement(b: Build): HtmlNode | null {
  switch (b.w.kind) {
    case 'embed':
      return embed(b)
    case 'menu':
      return menu(b)
    case 'form':
      return form(b)
    case 'field':
      return field(b)
    default:
      return details(b)
  }
}

/**
 * The static markup the embed host takes over: a play link, over the poster when the provider has one, or for a form
 * provider an open link with no poster. No frame, no script.
 */
function embed({ p, attrs, cls, plate }: Build): HtmlNode | null {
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

/** The `type` of a field's input; `email` and `password` also tell the browser and a password manager what they hold. */
const INPUT: Record<string, { type: string; autocomplete?: string }> = {
  email: { type: 'email', autocomplete: 'email' },
  password: { type: 'password', autocomplete: 'current-password' },
  search: { type: 'search' },
  number: { type: 'number' },
  date: { type: 'date' },
  range: { type: 'range' },
  tel: { type: 'tel', autocomplete: 'tel' },
}

const TOGGLES = ['icon', 'box', 'outline']
function menu(b: Build): HtmlNode | null {
  const { p, ctx, attrs } = b
  const { doc, links, mode } = ctx
  const live = mode === 'live'
  const fold = p.foldOn === 'phone'
  const dropdown = p.as === 'dropdown' || fold
  const wrap = (
    label: string,
    lang: string | undefined,
    items: HtmlNode[],
    aria: string,
  ) =>
    dropdown
      ? el('nav', { ...attrs, 'aria-label': aria }, [
          el(
            'details',
            { class: 's-dd', 'data-up': p.drop === 'up' ? '' : undefined },
            [
              el('summary', { lang }, [
                fold && glyph('menu'),
                // a button that shows the glyph alone keeps the word for screen readers; a dropdown that draws no glyph keeps the word visible
                fold && TOGGLES.includes(p.toggle as string)
                  ? el('span', { class: 's-vh' }, [label])
                  : label,
              ]),
              el('div', {}, items),
            ],
          ),
        ])
      : el('nav', { ...attrs, 'aria-label': aria }, items)
  // the site's languages: every alternate the host passed, named in its own language; with none there is nothing to draw
  if (p.which === 'languages') {
    const alts = ctx.alternates ?? []
    if (!alts.length) return null
    const now = alts.find(a => a.code === ctx.lang)
    // the page's own dir comes from the same list; a link written the other way says so, or it would inherit the page's
    const dirOf = (code?: string) =>
      doc.languages?.find(l => l.code === code)?.dir === 'rtl' ? 'rtl' : 'ltr'
    const pageDir = dirOf(ctx.lang)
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
  if (oneOf(p.which, PAGE_MENUS)) {
    const m = ctx.parts?.pageMenu(p, ctx)
    // the editor keeps the block in reach; a page has no landmark with nothing in it
    if (!m) return live ? null : el('nav', attrs)
    const word = labelOf(ctx, p.which === 'page' ? 'onThisPage' : 'menu')
    return wrap(word, undefined, m.items, m.name)
  }
  const footer = p.which === 'footer'
  const many = doc.pages.some(pg => pg.lang !== undefined)
  // href() also drops a page that is off or whose address is unsafe.
  const pages = doc.pages
    // a site whose pages say their language has a menu for each
    .filter(
      pg =>
        (footer ? pg.inFooter : pg.inMenu) &&
        (!many || langOf(doc, pg) === ctx.lang),
    )
    .flatMap(pg => {
      const to = href({ page: pg.slug }, doc, links)
      return to === undefined ? [] : [{ pg, to }]
    })
  // `half` splits the list in two for a header that sets the name between its links: the first half is the menu, the second a second nav, named "(2)", that carries on after the name
  const cut = Math.ceil(pages.length / 2)
  const halved =
    p.half === 'first'
      ? pages.slice(0, cut)
      : p.half === 'second'
        ? pages.slice(cut)
        : pages
  // `limit` keeps the first links; `viewAll` ends the list with one more
  const shown =
    typeof p.limit === 'number' && Number.isInteger(p.limit) && p.limit >= 1
      ? halved.slice(0, p.limit)
      : halved
  const all =
    p.viewAll && typeof p.viewAll === 'object'
      ? href(p.viewAll as Link, doc, links)
      : undefined
  const allPage =
    p.viewAll && typeof p.viewAll === 'object' && 'page' in p.viewAll
      ? doc.pages.find(pg => pg.slug === (p.viewAll as { page: string }).page)
      : undefined
  const items = shown.map(({ pg, to }) =>
    el(
      'a',
      {
        href: live ? to : undefined,
        'aria-current': pg.id === ctx.current ? 'page' : undefined,
      },
      // `icons: on` draws each page's own icon above its name; the name stays the link's words
      [
        p.icons === 'on' && glyph(pg.icon, {}, ctx.icons),
        pg.navLabel ?? pg.title,
      ],
    ),
  )
  if (all !== undefined)
    items.push(
      el(
        'a',
        {
          href: live ? all : undefined,
          'data-all': '',
          'aria-current':
            allPage && allPage.id === ctx.current ? 'page' : undefined,
        },
        [
          typeof p.viewAllLabel === 'string' && p.viewAllLabel
            ? p.viewAllLabel
            : allPage
              ? (allPage.navLabel ?? allPage.title)
              : 'View all',
        ],
      ),
    )
  // a landmark with nothing in it says nothing
  if (live && !items.length) return null
  return wrap(
    labelOf(ctx, 'menu'),
    undefined,
    items,
    `${labelOf(ctx, footer ? 'footerMenu' : 'siteMenu')}${p.half === 'second' ? ' (2)' : ''}`,
  )
}

function form({ p, attrs, ctx, kids, w }: Build): HtmlNode {
  // A surface sends nothing: no address (`links.form` is not asked), no form id or trap, no names.
  if (ctx.surface) {
    const inner = kids()
    unname(inner, 'details')
    return el('form', { ...attrs, method: 'dialog' }, inner)
  }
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
    inner.some(holdsPassword)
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

const holdsPassword = (e: HtmlNode | string): boolean =>
  typeof e !== 'string' &&
  ((e.tag === 'input' && e.attrs?.type === 'password') ||
    (e.children ?? []).some(holdsPassword))

/** Takes the `name` off every control below, so a native submit would carry nothing. An element with the tag `keep` is no control and keeps its own. */
function unname(
  nodes: (HtmlNode | string)[],
  keep?: string,
  seq = { n: 0 },
  group?: string,
): void {
  for (const n of nodes)
    if (typeof n !== 'string') {
      // a radio group needs one name to stay a group: `r-<key>` (no DOM form member has a hyphen), or one of its fieldset's own (no key starts with "_"); a native submit never sends it
      if (n.attrs?.type === 'radio')
        n.attrs.name =
          typeof n.attrs['data-key'] === 'string'
            ? `r-${n.attrs['data-key']}`
            : group
      // the name of a slot is the place of an island the page draws, and is never sent
      else if (n.attrs && n.tag !== keep && n.tag !== 'slot')
        delete n.attrs.name
      if (n.children)
        unname(
          n.children,
          keep,
          seq,
          n.tag === 'fieldset' ? `_${seq.n++}` : group,
        )
    }
}

/** The controls with no words of their own, which take no `dir`. */
const NO_TEXT = ['checkbox', 'radio', 'switch', 'range']

function field({ p, attrs: all, ctx, w }: Build): HtmlNode {
  // a link or a trigger that points at the field lands on its control, which takes the focus (the first choice of a radio group)
  const { id: target, ...attrs } = all
  // outside a form nothing is posted; a radio group still needs one name of its own, and in a repeated row its id carries the row
  const name =
    ctx.inForm || !usedAlone(w)
      ? postedName(p)
      : p.input === 'radio'
        ? `r-${w.id}`
        : undefined
  // a value kept for the view starts again when the visitor comes back, and so does the field that sets it: a browser would give it its text again
  const starts =
    !ctx.inForm &&
    !ctx.surface &&
    (Array.isArray(w.on) ? w.on : []).some(
      t =>
        isObj(t?.do) &&
        'value' in t.do &&
        ctx.doc.values?.some(
          v =>
            v.name === (t.do as { value: string }).value && v.keep === 'view',
        ),
    )
      ? 'off'
      : undefined
  const role = fieldRole(p)
  const bare = !str(p.label) && !!str(p.placeholder)
  const choice =
    p.input === 'select' ||
    p.input === 'checkbox' ||
    p.input === 'radio' ||
    p.input === 'switch'
      ? p.input
      : undefined
  const own = SAFE_ID.test(w.id) ? domId(w.id) : undefined
  const hint = own && str(p.hint)
  const error = own && str(p.error)
  // the words under the control describe it: they are not part of its name, though they sit in its label
  const under = [
    hint && el('span', { id: `${own}-h`, class: 's-hint' }, [hint]),
    error && el('span', { id: `${own}-e`, class: 's-error' }, [error]),
  ]
  const more = !!(hint || error)
  const described: Attrs = more
    ? {
        'aria-describedby': [hint && `${own}-h`, error && `${own}-e`]
          .filter(Boolean)
          .join(' '),
        'aria-labelledby': bare ? undefined : `${own}-l`,
      }
    : {}
  const input: Attrs = {
    id: target,
    name,
    ...(choice === 'radio' ? {} : described),
    'aria-invalid': error ? 'true' : undefined,
    // a drawn tick control (a switch, or `appearance: none`) also carries the class of its mark, the rules of its `::before`; a drawn range the classes of its thumb, one for each vendor's pseudo-element; a text control with a placeholder colour the class of its `::placeholder`
    class:
      [
        ctx.classOf.get(`${w.id}:control`),
        ctx.classOf.get(`${w.id}:mark`),
        ctx.classOf.get(`${w.id}:mark2`),
        ctx.classOf.get(`${w.id}:ph`),
        // a link to it stops above its label
        target && !ctx.surface && 's-to',
      ]
        .filter(Boolean)
        .join(' ') || undefined,
    // a range takes no placeholder
    placeholder:
      choice || p.input === 'range'
        ? undefined
        : str(p.placeholder) || undefined,
    // a field with a placeholder and no label shows none; the placeholder names it for a screen reader
    'aria-label': bare ? str(p.placeholder) : undefined,
    // while a followed state hides it, a field must not hold the form back: the script says `required` when it shows
    required: p.required && !ctx.follow?.asked.has(w.id) ? '' : undefined,
    'data-req': p.required && ctx.follow?.asked.has(w.id) ? '' : undefined,
    dir:
      !NO_TEXT.includes(p.input as string) &&
      (p.dir === 'ltr' || p.dir === 'rtl')
        ? p.dir
        : undefined,
    // the editor disables every control; `data-off` marks the one whose prop is on, which the `disabled` layer follows there
    disabled: ctx.mode === 'edit' || p.disabled === true ? '' : undefined,
    'data-off': ctx.mode === 'edit' && p.disabled === true ? '' : undefined,
    // the name a live form sends this field under
    'data-key': nameOk(p.key) ? p.key : undefined,
    ...(starts && { autocomplete: starts }),
  }
  // A question that waits for an answer holds no choice made in advance: with scripts off it would be sent though nobody was asked. The script sets it when the question
  // first shows. A range keeps its own, since a browser sends some number for it in any case, and a field that follows a site value takes that.
  const later = ctx.mode !== 'edit' && !!ctx.follow?.asked.has(w.id)
  const first = (v: string | undefined | false) =>
    later && v && attrs['data-vf'] === undefined ? v : undefined
  // what a browser may fill a select or a message with; an input writes its own, below
  const fill = {
    autocomplete: ctx.surface ? undefined : str(p.autocomplete) || starts,
  }
  const said = bare ? '' : str(p.label, UI[role])
  const label =
    more && said && choice !== 'radio'
      ? el('span', { id: `${own}-l` }, [said])
      : said
  const options = (Array.isArray(p.options) ? p.options : []).filter(isObj)
  // `value` names the option a radio or a select starts on
  const start = (v: unknown) => typeof p.value === 'string' && p.value === v
  const picked = selectIcon(p)
  const withIcon = (select: HtmlNode): HtmlNode | string =>
    picked
      ? el('span', { class: ctx.classOf.get(`${w.id}:icon`) }, [
          select,
          glyph(picked, {}, ctx.icons),
        ])
      : select
  if (choice === 'select')
    return el('label', attrs, [
      label,
      // the icon (if any) is drawn beside the select, in a holder that places it
      withIcon(
        // the blank first choice holds the placeholder: a required select with nothing chosen is invalid
        el('select', { ...input, ...fill, 'data-pre': first(str(p.value)) }, [
          el('option', { value: '' }, [str(p.placeholder)]),
          ...options.reduce<HtmlNode[]>((out, o) => {
            const opt = el(
              'option',
              {
                value: str(o.value),
                selected: !later && start(o.value) ? '' : undefined,
              },
              [str(o.label)],
            )
            const group = str(o.group)
            const last = out[out.length - 1]
            // one <optgroup> for each run of the same group (validation keeps a group's options together)
            if (!group) out.push(opt)
            else if (last?.tag === 'optgroup' && last.attrs?.label === group)
              last.children!.push(opt)
            else out.push(el('optgroup', { label: group }, [opt]))
            return out
          }, []),
        ]),
      ),
      ...under,
    ])
  if (choice === 'checkbox' || choice === 'switch')
    return el('label', attrs, [
      {
        tag: 'input',
        attrs: {
          ...input,
          type: 'checkbox',
          role: choice === 'switch' ? 'switch' : undefined,
          checked: !later && p.checked === true ? '' : undefined,
          'data-pre': first(p.checked === true && 'true'),
        },
      },
      more ? el('span', { class: 's-words' }, [label, ...under]) : label,
    ])
  if (choice === 'radio')
    return el(
      'fieldset',
      {
        ...attrs,
        class:
          [attrs.class, ctx.classOf.get(`${w.id}:legend`)]
            .filter(Boolean)
            .join(' ') || undefined,
        'aria-label': input['aria-label'],
        'aria-describedby': described['aria-describedby'],
      },
      [
        label && el('legend', {}, [label]),
        ...options.map((o, i) =>
          el('label', { class: ctx.classOf.get(`${w.id}:opt`) }, [
            {
              tag: 'input',
              attrs: {
                ...input,
                id: i ? undefined : target,
                'aria-label': undefined,
                type: 'radio',
                value: str(o.value),
                checked: !later && start(o.value) ? '' : undefined,
                'data-pre': first(start(o.value) && str(o.value)),
              },
            },
            str(o.label),
          ]),
        ),
        ...under,
      ],
    )
  const kind =
    typeof p.input === 'string' && Object.hasOwn(INPUT, p.input)
      ? INPUT[p.input]
      : undefined
  const bound = (k: string) =>
    p[k] !== 'today' &&
    kind &&
    (p.input === 'number' || p.input === 'date' || p.input === 'range') &&
    p[k] !== undefined
      ? str(p[k])
      : undefined
  return el('label', attrs, [
    label,
    // a `message` is a textarea unless it names another input, which a textarea cannot be (a password stays masked)
    isTextarea(p)
      ? el(
          'textarea',
          {
            ...input,
            rows: typeof p.rows === 'number' ? p.rows : 3,
            ...fill,
            'data-pre': first(str(p.value)),
          },
          // an HTML parser drops one newline straight after the tag, so a page writes a text that starts with one with another; a surface builds its elements with no parser
          !later && typeof p.value === 'string' && p.value
            ? [(p.value[0] === '\n' && !ctx.surface ? '\n' : '') + p.value]
            : [],
        )
      : {
          tag: 'input',
          attrs: {
            ...input,
            type: kind?.type ?? (role === 'email' ? 'email' : undefined),
            'data-cal':
              kind?.type === 'date' && p.calendar === 'persian' && !ctx.surface
                ? 'persian'
                : undefined,
            'data-day': kind?.type === 'date' ? dayRule(p, ctx) : undefined,
            min: bound('min'),
            max: bound('max'),
            // a surface takes any number where none is set: the browser's own step of 1 would refuse 12.5
            step:
              bound('step') ??
              (ctx.surface && p.input === 'number' ? 'any' : undefined),
            // where a range starts: a number; what another input starts with: its text (validate/tree.ts)
            value:
              p.input === 'range'
                ? bound('value')
                : !later &&
                    typeof p.value === 'string' &&
                    p.input !== 'password'
                  ? p.value
                  : undefined,
            'data-pre':
              p.input === 'range' || p.input === 'password'
                ? undefined
                : first(str(p.value)),
            // Only a `name` the author wrote: a field with none also posts as `name`, and may hold anything. A surface sends nothing, and its host takes no `autocomplete`.
            autocomplete: ctx.surface
              ? undefined
              : str(p.autocomplete) ||
                starts ||
                (kind
                  ? kind.autocomplete
                  : p.name === 'name' || p.name === 'email'
                    ? p.name
                    : undefined),
            maxlength: role === 'subject' ? 200 : undefined,
          },
        },
    ...under,
  ])
}

/** What the days part of the page script reads of a date field. The build reads no clock: with scripts off the server judges the day. */
function dayRule(p: Build['p'], ctx: Build['ctx']): string | undefined {
  if (ctx.surface) return
  const days = Array.isArray(p.days) ? p.days.map(d => WEEKDAYS.indexOf(d)) : []
  const rule = {
    ...(p.min === 'today' && { min: 1 }),
    ...(p.max === 'today' && { max: 1 }),
    ...(days.length && { days, say: labelOf(ctx, 'wrongDay') }),
  }
  return Object.keys(rule).length ? JSON.stringify(rule) : undefined
}

function details({ w, p, attrs, cls, kids, ctx }: Build): HtmlNode {
  // the icon after the words (an unknown name draws nothing); `s-si` is what the details' rules turn and colour
  const si = isObj(p.summaryIcon) ? p.summaryIcon : undefined
  const icon = si
    ? glyph(
        si.name,
        {
          ...(typeof si.size === 'number'
            ? { width: String(si.size), height: String(si.size) }
            : {}),
          class: 's-si',
        },
        ctx.icons,
      )
    : null
  return el(
    'details',
    {
      ...attrs,
      class: cls(
        p.marker === 'none'
          ? 's-mk-none'
          : p.marker === 'chevron-end'
            ? 's-mk-end'
            : '',
      ),
      open: p.open || p.foldOn === 'never' ? '' : undefined,
      name:
        typeof p.name === 'string' && DETAILS_NAME.test(p.name)
          ? p.name
          : undefined,
    },
    [
      el('summary', {}, [str(p.summary), icon]),
      // the one grid row that slides where `interpolate-size` is unknown (`rowRules` in opening.ts); the editor plays no slide
      ...(ctx.mode === 'live' && w.style?.base?.transition?.opening
        ? [el('div', {}, kids())]
        : kids()),
    ],
  )
}
