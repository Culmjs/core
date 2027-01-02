import { postedName, type Link } from '../document/index.ts'
import { WEEKDAYS } from '../document/kinds.ts'
import { fieldRole, isTextarea } from '../document/tools.ts'
import { nameOk, usedAlone } from '../document/app.ts'
import { foldsOn } from '../document/layers.ts'
import { langOf } from '../document/languages.ts'
import { PAGE_MENUS } from '../document/pageMenus.ts'
import { DETAILS_NAME, isObj, oneOf } from '../document/rules.ts'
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
import { href } from './links.ts'
import { fieldIcon } from '../style/openingPlan.ts'

/** The kinds that gather others: embed, menu, form, field and details. */
export function formElement(b: Build): HtmlNode | null {
  switch (b.w.kind) {
    case 'embed':
      return b.ctx.parts?.embed(b) ?? null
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

/** The `type` of a field's input; `email` and `password` also tell the browser and a password manager what they hold. */
const INPUT: Record<string, { type: string; autocomplete?: string }> = {
  email: { type: 'email', autocomplete: 'email' },
  password: { type: 'password', autocomplete: 'current-password' },
  search: { type: 'search' },
  number: { type: 'number' },
  date: { type: 'date' },
  time: { type: 'time' },
  range: { type: 'range' },
  file: { type: 'file' },
  tel: { type: 'tel', autocomplete: 'tel' },
}

/** Puts the links of a menu in its landmark, folded or not. */
export type Wrap = (
  label: string,
  lang: string | undefined,
  items: HtmlNode[],
  aria: string,
) => HtmlNode

const TOGGLES = ['icon', 'box', 'outline']
function menu(b: Build): HtmlNode | null {
  const { p, ctx, attrs } = b
  const { doc, links, mode } = ctx
  const live = mode === 'live'
  const fold = foldsOn(p.foldOn)
  const dropdown = p.as === 'dropdown' || fold
  const wrap: Wrap = (label, lang, items, aria) =>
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
  if (p.which === 'languages') return ctx.parts?.languageMenu(ctx, wrap) ?? null
  if (ctx.parts && oneOf(p.which, PAGE_MENUS)) {
    const m = ctx.parts.pageMenu(p, ctx)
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

function form(b: Build): HtmlNode {
  if (b.ctx.parts) return b.ctx.parts.siteForm(b)
  // A surface sends nothing: no address (`links.form` is not asked), no form id or trap, no names.
  const inner = b.kids()
  unname(inner, 'details')
  return el(
    'form',
    {
      ...b.attrs,
      method: 'dialog',
      // the mount says it where a hidden box holds the form back; a surface is in its first language
      'data-missing': b.ctx.doc.languages?.[0]?.labels?.missing,
    },
    inner,
  )
}

/** Takes the `name` off every control below, so a native submit would carry nothing. An element with the tag `keep` is no control and keeps its own. */
export function unname(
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
    // a range and a file field take no placeholder
    placeholder:
      choice || p.input === 'range' || p.input === 'file'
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
  const picked = fieldIcon(p)
  const withIcon = (select: HtmlNode): HtmlNode | string =>
    picked
      ? el(
          'span',
          {
            class:
              [ctx.classOf.get(`${w.id}:icon`), p.input === 'file' && 's-file']
                .filter(Boolean)
                .join(' ') || undefined,
          },
          [select, glyph(picked, {}, ctx.icons)],
        )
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
  // a surface refuses a range with a list
  if (!ctx.surface && p.input === 'range' && Array.isArray(p.value)) {
    const named = said || str(p.placeholder)
    return el('div', { ...attrs, role: 'group', 'aria-label': named }, [
      said && el('span', {}, [said]),
      el(
        'div',
        {
          class: ['s-many', ctx.classOf.get(`${w.id}:many`)]
            .filter(Boolean)
            .join(' '),
        },
        p.value.map((v, i, all) => ({
          tag: 'input',
          attrs: {
            ...input,
            id: i ? undefined : target,
            'aria-labelledby': undefined,
            'aria-label': `${named} ${i + 1}/${all.length}`,
            type: 'range',
            min: str(p.min) || undefined,
            max: str(p.max) || undefined,
            step: str(p.step) || undefined,
            value: str(v),
          },
        })),
      ),
      ...under,
    ])
  }
  const bound = (k: string) =>
    p[k] !== 'today' &&
    kind &&
    (p.input === 'number' ||
      p.input === 'date' ||
      p.input === 'time' ||
      p.input === 'range') &&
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
      : withIcon({
          tag: 'input',
          attrs: {
            ...input,
            accept:
              p.input === 'file' ? str(p.fileTypes) || undefined : undefined,
            multiple:
              p.input === 'file' && p.multiple === true ? '' : undefined,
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
        }),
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
