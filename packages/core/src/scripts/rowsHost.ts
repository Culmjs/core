// eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows are parsed JSON or an answer of a backend, read through own-property checks
type J = any

/**
 * What a page does with the rows of its lists. It ships as `(hostRows)(document, window)` minified by `npm run gen:scripts`, as a file of
 * its own (`_culm/rows.js`, with an integrity hash), only on a page that carries one of the `data-r-*` marks, and before the live script:
 * a row drawn before this one starts would never be dressed. It is not one of the scripts `appScripts` counts.
 * - `data-r` on a row: its data, or empty on a live row, which the live script keeps in memory (`_R`).
 * - `data-r-when`, `data-r-prop`, `data-r-tip`: the layers, the button settings and the tooltip a part takes from the row.
 * - `data-r-set`: what a click does that sets a site value from the row: `[site value, field, type]` for each such value, and each other action as
 *   `data-l-on` has it. The live script does not know of them: a press runs them here with the words of its row, so none is sent with those of
 *   another. Where a field holds nothing of its type the button is switched off.
 *   So the build leaves the button `disabled` and a link `inert`, until the row is known here.
 * - `data-s-_<i>`: on a part whose layer `i` hides a question, whether the layer holds; `data-s-scope`: `none` where such a button has no value to send.
 *   The follow part of the base script reads them beside the states, and it alone then switches the question or the button.
 * - `data-r-to`: the site values that a click on a button of a row in the page sets from it, whose words `data-l-on` holds.
 * - `data-r-open`: the browser's own command that opens a sheet, a layer with an empty `data-r` (and in `data-r-key` the key of its source). The button gets it here, so with no script an
 *   empty sheet never opens; the press fills the sheet from the button's row first.
 * - `data-r-do`: `[verb, list, settings]` for each filter by the data of the rows and each sort. `draw` marks the rows left out (`_N`) and moves
 *   the rest; the list tools, where the list has them, then draw (`_V`), so there is one writer of which rows show.
 * - `data-r-sort`: `[site value, its text sorted up, its text sorted down]`, for the `aria-sort` of a header cell.
 * - `data-r-by`: the order a list is built in. `data-r-n`: a count of the rows of a list, kept by watching the list.
 * No text of a row is written as markup. The listeners are on the document, once, so a page changed in place is wired as its elements arrive.
 */
export function hostRows(d: Document, w: Window & typeof globalThis): void {
  // a second run leaves the first one in charge
  if ((d as J)._U) return
  ;(d as J)._U = 1
  const ga = (e: Element, k: string) => e.getAttribute(k),
    js = (e: Element, k: string): J => JSON.parse(ga(e, k) || 'null'),
    // a field of a row: its own, never one of the prototype's
    own = (o: J, k: string): J => (o && Object.hasOwn(o, k) ? o[k] : undefined),
    txt = (v: J) => (v == null || typeof v == 'object' ? '' : '' + v),
    // `rowValue` of the build (document/rules.ts), for a row that is only known here
    can = (v: J, type: string) =>
      v != null &&
      typeof v != 'object' &&
      ((type != 'number' && typeof v != 'number') ||
        (txt(v).trim() && !/[xob]/i.test(v) && Math.abs(+txt(v)) < 2 ** 53)) &&
      (type != 'boolean' || /^(true|false)$/.test(v)),
    has = (v: J, x: J) => (Array.isArray(v) ? v.includes(x) : v === x),
    // a value a visitor picked is a text
    like = (v: J, x: string) => [v].flat().some(y => txt(y) == x),
    // for a search: no case, no accents, and none of the points that Hebrew and Arabic may leave out; a vowel sign of Hindi is a letter
    fold = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f\u0591-\u05c7\u064b-\u065f]/g, '')
        .toLowerCase()
        .replace(/ß/g, 'ss')
        // Persian on an Arabic keyboard, and the signs that only shape a word
        .replace(/[يى]/g, 'ی')
        .replace(/ك/g, 'ک')
        .replace(/[\u0640\u200c]/g, ''),
    // the words of a row, without those of its buttons, once for each row
    words = new WeakMap<Element, string>(),
    said = (r: Element) => {
      if (!words.has(r)) {
        const c = r.cloneNode(true) as Element
        c.querySelectorAll('button').forEach(b => b.remove())
        words.set(r, c.textContent)
      }
      return words.get(r)!
    },
    row = (e: Element): J => {
      const r = e.closest('[data-r]') as J
      return r && (r._R ||= js(r, 'data-r'))
    },
    each = (r: Element, s: string, f: (e: J) => void) => {
      if (r.matches(s)) f(r)
      r.querySelectorAll(s).forEach(f)
    },
    put = (e: Element, k: string, on: boolean, to = '') =>
      on ? e.setAttribute(k, to) : e.removeAttribute(k),
    parts = (e: Element): J[] => [
      ...e.querySelectorAll('input,select,textarea'),
    ],
    // what the fields in `e` hold
    says = (e: Element) =>
      JSON.stringify(parts(e).map(i => [i.value, i.checked]))

  /** The parts of a row that have the mark `k`; a live list in a sheet has rows of its own. */
  const at = (r: Element, k: string, f: (e: Element, v: string) => void) =>
    each(r, '[' + k + ']', e => {
      if (e.closest('[data-r]') == r) f(e, ga(e, k)!)
    })

  // the fields the console has named
  const told = new Set<string>()
  /** The first value a click on `b` takes from the row `o` that the row does not have. */
  const lacks = (b: Element, o: J): J =>
    (js(b, 'data-r-set') || []).find(
      (a: J) => typeof a != 'string' && !can(own(o, a[1]), a[2]),
    )

  /** Makes the parts of a row that follow its data do so. */
  const dress = (r: Element, o: J) => {
    at(r, 'data-r-when', (e, v) => {
      e.setAttribute(
        'data-row',
        JSON.parse(v)
          .map((c: J, i: number) => (c && has(own(o, c[0]), c[1]) ? i : ''))
          .join(' '),
      )
      if (ga(e, 'data-w'))
        JSON.parse(v).forEach(
          (c: J, i: number) =>
            c && put(e, 'data-s-_' + i, true, '' + has(own(o, c[0]), c[1])),
        )
    })
    at(r, 'data-r-tip', (e, v) => {
      const t = txt(own(o, v)).slice(0, 120)
      put(e, 'data-tip', !!t, t)
      put(e, 'aria-description', !!t, t)
    })
    at(r, 'data-r-set', e => {
      const no = lacks(e, o)
      e.removeAttribute('inert')
      // a link has no disabled state: its press is stopped
      if (e.matches('a')) put(e, 'aria-disabled', no, 'true')
      else if (ga(e, 'data-s-scope'))
        put(e, 'data-s-scope', true, no ? 'none' : 'row')
      else put(e, 'disabled', no)
      if (no && !told.has('' + no)) {
        told.add('' + no)
        console.warn(
          `A button is off: "${no[1]}" of its row holds no ${no[2]} that can be sent exactly. Send a long id as text.`,
        )
      }
    })
    at(r, 'data-r-prop', (e, s) => {
      const p = JSON.parse(s)
      for (const k in p) {
        const x = own(o, p[k]),
          v = x === true
        if (k == 'pressed') put(e, 'aria-pressed', true, '' + v)
        else if (k == 'current') put(e, 'aria-current', v, 'page')
        else if (k == 'alt') put(e, k, true, txt(x))
        else put(e, k, v || (k == 'disabled' && lacks(e, o)))
      }
    })
  }

  /** Writes a row into a sheet, as the live script writes one into its copy; for a row of the `page` a link is what the build makes of it. */
  const fill = (s: J, o: J, r: Element | null) => {
    const page = !!r?.getAttribute('data-r')
    s._R = o
    s._from = r
    at(s, 'data-l-text', (e, v) => (e.textContent = txt(own(o, v))))
    for (const a of ['href', 'src'])
      at(s, 'data-l-' + a, (e, v) => {
        e.removeAttribute(a)
        try {
          let x = txt(own(o, v)) || 'x:'
          if (page && a < 's')
            x = /^[^@\s:/?#]+@[^@\s:/?#]+$/.test(x)
              ? 'mailto:' + x
              : /^(\w+:|#|\/(?!\/))/.test(x)
                ? x
                : 'x:'
          const u = new URL(x, w.location.href).href
          // a link may be http, https or mailto, an image http or https
          if ((a < 's' ? /^(https?|mailto):/ : /^https?:/).test(u))
            e.setAttribute(a, u)
        } catch {
          /* not an address */
        }
      })
    dress(s, o)
  }

  /** What works on the rows of a list: `f` its filters, `q` its sorts, `p` the choice of each field's buttons, `s` the order, `z` the order drawn, `b` the order they were built in, `o` the rows as built. */
  const lists = new WeakMap<Element, J>(),
    // a row that a sort moves is seen again as added; for a field that works on a list, what follows it when the browser gives it its text back
    wired = new WeakMap<Element, (() => void)[]>()

  /** `first`: the list is only now wired. */
  const draw = (t: J, first?: J) => {
    const l = lists.get(t),
      // a field may have any name, `toString` too
      picked: J = Object.create(null),
      tests: ((o: J, r: J) => J)[] = []
    for (const [e, { field: f, is, bound }] of l.f) {
      const i = e.matches('button,a')
        ? e
        : [...e.querySelectorAll('input,select')].find(
            (x: J) => x.type != 'radio' || x.checked,
          )
      if (!i || i.disabled) continue
      const v = i.value
      if (i == e) {
        // buttons of one field are one choice; one with no `is` is all of them
        const on = l.p[f] === is
        put(e, 'aria-pressed', true, '' + on)
        if (on && is != null) tests.push(o => has(own(o, f), is))
      } else if (i.type == 'checkbox') {
        // tick boxes of one field add up
        if (i.checked) (picked[f] ||= []).push(is ?? true)
      } else if (!v.trim()) continue
      else if (bound) {
        const n = i.type == 'date' ? v : +v
        tests.push(o => {
          let x = own(o, f)
          // the last day holds every hour of it
          if (i.type == 'date') x = txt(x).slice(0, 10)
          return x != null && x !== '' && (bound == 'min' ? x >= n : x <= n)
        })
      } else if (/text|search/.test(i.type)) {
        const asked = fold(v).trim().split(/\s+/)
        tests.push((o, r) => {
          const x = fold(
            f
              ? [f]
                  .flat()
                  .map(k => [own(o, k)].flat().map(txt).join(' '))
                  .join(' ')
              : said(r),
          )
          return asked.every(q => x.includes(q))
        })
      } else tests.push(o => like(own(o, f), v))
    }
    for (const f in picked)
      tests.push(o => picked[f].some((x: J) => has(own(o, f), x)))
    const rows: J[] = l.o
    rows.forEach(r => (r._N = !tests.every(q => q(row(r), r))))
    if (l.s !== l.z) {
      l.z = l.s
      const [f, way] = l.s || [],
        // a missing value is last both ways
        no = (x: J) => +(x == null || x === ''),
        // a field named so goes by the first year in it, as the build sorts it (data/query.ts)
        val = (r: Element) => {
          const x = own(row(r), f),
            y = f == 'years' && /\d{4}/.exec(txt(x))
          return f == 'years' ? y && +y[0] : x
        },
        // by the language of the page, which a change of page in place may change
        order = new Intl.Collator(d.documentElement.lang || undefined, {
          numeric: true,
        }),
        held = d.activeElement as HTMLElement | null
      t.append(
        ...(f
          ? [...rows].sort((a, b) => {
              const x = val(a),
                y = val(b)
              return (
                no(x) - no(y) ||
                (typeof x == 'number' && typeof y == 'number'
                  ? x - y
                  : order.compare(txt(x), txt(y))) * (way == 'desc' ? -1 : 1)
              )
            })
          : rows),
      )
      // a button inside a row loses the focus as its row moves
      if (held && held != d.activeElement) held.focus({ preventScroll: true })
      for (const [e] of l.q) {
        const i = e.querySelector('select')
        if (i) {
          // a select says the order that another control chose, or its empty choice where it has no such option
          i.value = l.s == l.b ? '' : f + (way == 'desc' ? ' desc' : '')
          if (i.selectedIndex < 0) i.value = ''
          e._rv = says(e)
        }
      }
    }
    // each time: a button may be wired after a select that starts on an order
    for (const [e, s] of l.q) {
      const [f, way] = l.s || [],
        on = s.field == f && (!s.dir || s.dir == way),
        h = e.closest('th')
      if (s.dir) put(e, 'aria-pressed', true, '' + on)
      else if (h && s.field)
        put(h, 'aria-sort', on, way == 'desc' ? 'descending' : 'ascending')
    }
    if (t._b) (d as J)._V?.(t, t._D || '')
    // until the list tools have it, a list that shows a few rows at a time stays as built
    else if (!first || !ga(t, 'data-s-chunk'))
      rows.forEach(r => {
        r.hidden = r._N
        r.style.display = r._N ? 'none' : ''
      })
  }

  /** The buttons under `r` that open a sheet, and what filters, sorts or counts the rows of a list. */
  const wire = (r: Element) => {
    each(r, '[data-r-open]', e => {
      const c = js(e, 'data-r-open')
      for (const k in c) e.setAttribute(k, c[k])
    })
    const now = new Set<J>()
    each(r, '[data-r-do]', e => {
      if (wired.has(e)) return
      const back: (() => void)[] = []
      wired.set(e, back)
      for (const [verb, id, s] of js(e, 'data-r-do')) {
        const t = d.getElementById(id),
          b = e.matches('button,a')
        if (!t) continue
        let l = lists.get(t)
        if (!l) {
          const by = ga(t, 'data-r-by')?.split(' ')
          lists.set(
            t,
            (l = {
              f: [],
              q: [],
              p: Object.create(null),
              s: by,
              z: by,
              b: by,
              o: [...t.children],
            }),
          )
        }
        now.add(t)
        l[verb == 'sort' ? 'q' : 'f'].push([e, s])
        const pick = !b && verb == 'sort' ? e.querySelector('select') : 0
        const go = (press?: Event) => {
          if (verb == 'sort') {
            const [f, way] = b
              ? [
                  s.field,
                  s.dir ||
                    (l.s?.[0] == s.field && l.s[1] != 'desc' ? 'desc' : 'asc'),
                ]
              : pick.value.split(' ')
            l.s = f ? [f, way || 'asc'] : l.b
          } else if (b) l.p[s.field] = s.is
          // by itself, as at the start, it leaves the rows of a list that shows a few at a time to the list tools
          draw(t, !press)
          ;(e as J)._rv = says(e)
        }
        e.addEventListener(b ? 'click' : 'input', go)
        if (!b) back.push(go)
        // a select that starts on an order
        if (pick?.value) go()
      }
      ;(e as J)._rv = says(e)
    })
    now.forEach(t => draw(t, 1))
    each(r, '[data-r-sort]', e => {
      const [name, up, down] = js(e, 'data-r-sort'),
        root = d.documentElement,
        see = () => {
          // the page it was on is gone
          if (!e.isConnected) return watch.disconnect()
          const v = ga(root, 'data-v-' + name)
          // before the live script has said the value, the page is as built
          if (v != null)
            put(
              e,
              'aria-sort',
              v == up || v == down,
              v == up ? 'ascending' : 'descending',
            )
        },
        watch = new MutationObserver(see)
      watch.observe(root, { attributeFilter: ['data-v-' + name] })
      see()
    })
    each(r, '[data-r-n]', e => {
      if (wired.has(e)) return
      wired.set(e, [])
      const t = d.getElementById(ga(e, 'data-r-n')!.split(':')[0]) as J
      if (!t) return
      const count = () => {
        const v =
          '' +
          [...t.children].filter(
            (x: J) => !x.hidden || /l$/.test(ga(e, 'data-r-n')!),
          ).length
        // the same words again would be read again
        if (e.textContent != v) e.textContent = v
      }
      new MutationObserver(count).observe(t, {
        subtree: true,
        childList: true,
        attributeFilter: ['hidden'],
      })
      count()
    })
  }

  /** Does what the filters and sorts under `r` do whose fields no longer hold what was last read from them. */
  const again = (r: Element) =>
    each(r, '[data-r-do]', e => {
      if (e._rv != says(e)) wired.get(e)?.forEach(f => f())
    })

  // a tool of a row's button, sent to its list: finds the row whose `field` is what the call names, presses, and answers once the block it loads has settled
  const pick = (t: Element, { name, rows: field, input, reply }: J) => {
    const no = (reason: string, k?: string) =>
        reply({ ok: false, reason, field: k }),
      does = (x: Element, r: RegExp) =>
        decodeURIComponent(
          r.exec(
            (js(x, 'data-r-set') || [ga(x, 'data-l-on')]).join(' '),
          )?.[1] || '',
        ),
      all = [...t.querySelectorAll<HTMLButtonElement>('[data-r-tool]')].filter(
        x => {
          // a row drawn with the page has its own word in the button; the data of a live one is in memory
          const v =
            txt(
              own(
                row(x),
                js(x, 'data-r-set')?.find((a: J) => typeof a != 'string')[1],
              ),
            ) || does(x, /click:value:[^:]+:to:(\S*)/)
          return (
            ga(x, 'data-r-tool') == name &&
            v &&
            v == '' + own(input, field) &&
            // a row that is filtered out is not there
            !x.closest('[hidden]')
          )
        },
      ),
      seen = (x: Element) => x.checkVisibility({ visibilityProperty: true }),
      // nor is one that a style hides, beside one that shows
      on = all.filter(seen),
      [x = all[0], twin] = on
    if (!x)
      return no(
        // a row whose word is over 200 characters (`VALUE_WORD_MAX`) is drawn with no action in its button
        txt(own(input, field)).length > 200 &&
          t.querySelector(
            `[data-r-tool="${name}"]:not([data-l-on*="click:value"],[data-r-set])`,
          )
          ? 'too-long'
          : 'invalid',
        field,
      )
    // which of them is meant only the visitor can say
    if (twin) return no('many', field)
    const id = does(x, /click:load:(\S+)/),
      to: J = id && d.getElementById(id),
      state = () => ga(to, 'data-s-live')
    // `_s`: a call waits for this block. Asked first, as a button that waits for a write is marked `aria-disabled`
    if (to?._s || (to && state() == 'sending') || plan(x).busy)
      return no('busy')
    if (x.disabled || x.closest('[inert],[aria-disabled=true]') || !seen(x))
      return no('not-ready')
    if (!to) {
      x.click()
      return reply({})
    }
    const watch = new MutationObserver(() => {
      to._s = 0
      watch.disconnect()
      // `loading` again is a later request, which ended this one
      if (state() == 'loading') no('timeout')
      else reply({ state: state() })
    })
    watch.observe(to, { attributeFilter: ['data-s-live'] })
    to._s = 1
    x.click()
    if (!watch.takeRecords().length) {
      to._s = 0
      watch.disconnect()
      no('not-started')
    }
  }
  // a tool on a list's button, sent as an island's act is: pressed as a visitor presses it, and answered with how many rows show
  d.addEventListener(
    'culm-act',
    e => {
      const b = e.target as Element,
        { name, rows, reply } = (e as CustomEvent).detail
      if (!rows) return
      e.preventDefault()
      if (rows != 1) return pick(b, (e as CustomEvent).detail)
      const t = d.getElementById(
        js(b, 'data-r-do')?.[0][1] ||
          /click:\w+:([^: ]+)/.exec(ga(b, 'data-s-on')!)![1],
      )
      if (!t) return reply({ ok: false, reason: 'not-ready' })
      if (b.hasAttribute('aria-busy'))
        return reply({ ok: false, reason: 'busy' })
      ;(b as HTMLElement).click()
      // a strip starts to move a moment after the press, and has stopped when it is twice at one place
      let x: number | undefined = name == 'turn' ? undefined : t.scrollLeft
      const see = () => {
        if (b.hasAttribute('aria-busy') || x != (x = t.scrollLeft))
          return w.setTimeout(see, 100)
        const all = [...t.children] as HTMLElement[]
        reply({
          shown: all.filter(r => !r.hidden).length,
          total: all.length,
          ...(name == 'turn' && { end: ga(b, 'aria-disabled') == 'true' }),
        })
      }
      w.setTimeout(see, name == 'turn' ? 100 : 0)
    },
    true,
  )
  // after Back a browser gives the fields what was typed in them, which some do when this has run
  w.addEventListener('pageshow', () => again(d.documentElement))
  // a form is as built only after its `reset` event
  d.addEventListener('reset', e =>
    w.setTimeout(() => again(e.target as Element)),
  )
  const PRESSED = '[data-r-set],[data-r-to],[data-r-open]',
    nodes = () => [...d.querySelectorAll('[data-l]')] as J[]
  /** Whether a live node sends the site value that `a`, an action, changes. */
  const carries = (x: J, a: string) =>
    Object.values(x._c?.send || {}).some((s: J) => s.value == a.split(':')[2])
  const reset = (r: Element) =>
    r
      .querySelectorAll('form')
      // a form may have a field named `reset`
      .forEach((f: J) => w.HTMLFormElement.prototype.reset.call(f))
  /** The fields in the forms of a sheet that a visitor changed and that set a site value, each with that action. The follow script knows them (`_fu`) and fills others itself; without it a copy of the form says what was built. */
  const spoken = (sheet: Element) =>
    [...sheet.querySelectorAll('form')].flatMap(f => {
      const box = d.createElement('i'),
        q = '[data-l-on]'
      box.append(f.cloneNode(true))
      reset(box)
      const built = box.querySelectorAll(q)
      return [...f.querySelectorAll(q)].flatMap((e, i) =>
        ((d as J)._W ? parts(e).some(i => i._fu) : says(e) != says(built[i]!))
          ? ga(e, 'data-l-on')!
              .split(' ')
              .filter(a => /^(input|change):value:/.test(a))
              .map(a => [e, a] as const)
          : [],
      )
    })
  /** Does an action as the live script reads it, beside `b` for the sake of its form. */
  const act = (b: Element, a: string) => {
    const box = d.createElement('i'),
      i = d.createElement('i')
    i.setAttribute('data-l-on', a)
    box.append(i)
    b.before(box)
    ;(w as J).__culm.scan(box)
    i.dispatchEvent(new MouseEvent('click'))
    box.remove()
  }
  /** What a press of `b` does with the words of its row: its actions, the values it sets, the sheet it opens, the live nodes it empties, and whether a write on its way stops it. */
  const plan = (b: Element) => {
    const o = row(b),
      s = js(b, 'data-r-open'),
      sheet = s && d.getElementById(s.commandfor),
      live = (w as J).__culm,
      set: J[] | null = js(b, 'data-r-set'),
      acts: J[] =
        set ||
        (ga(b, 'data-l-on') || '').split(' ').filter(a => /^click/.test(a)),
      to = new Map<string, J>()
    for (const a of acts)
      if (typeof a != 'string') {
        const v = txt(own(o, a[1]))
        to.set(a[0], a[2] == 'number' ? +v : v)
      } else {
        const [, , n, how, x] = a.split(':')
        if (how == 'to' && ga(b, 'data-r-to')?.split(' ').includes(n!))
          to.set(n!, decodeURIComponent(x!))
      }
    // What a live node shows, or still waits for, is of the row before when this press changes what it sends, and so is a form or a write in a sheet that another row opens.
    // A live row is drawn anew by each answer and is known by its key; without one by all it says. Two rows of the page may say the same.
    const r = b.closest('[data-r]'),
      k = sheet && ga(sheet, 'data-r-key'),
      id = k && !r?.getAttribute('data-r') ? own(o, k) : null,
      other =
        sheet &&
        (id != null
          ? id !== own(sheet._R, k)
          : JSON.stringify(sheet._R) != JSON.stringify(o) ||
            (sheet._from?.isConnected &&
              sheet._from != r &&
              JSON.stringify(row(sheet._from)) == JSON.stringify(o))),
      old = nodes().filter(
        x =>
          Object.values(x._c?.send || {}).some(
            (x: J) =>
              to.has(x.value) && '' + to.get(x.value) != '' + live.get(x.value),
          ) ||
          (other &&
            sheet.contains(x) &&
            // rows that answer the same question stay
            !x._d?.length &&
            /^[st]/.test(x._c?.load)),
      )
    return {
      o,
      sheet,
      other,
      live,
      set,
      acts,
      to,
      old,
      // the page goes on naming the row that was sent
      busy: nodes().some(
        x =>
          x._L &&
          (old.includes(x) ||
            acts.includes('click:load:' + x.id) ||
            (other && live && spoken(sheet).some(([, a]) => carries(x, a)))),
      ),
    }
  }
  /** The buttons that say they do nothing for as long as a write is on its way. One that said so before is not among them. */
  const held = new Set<Element>()
  const hold = () => {
    const sends = nodes().some(x => x._L)
    for (const b of new Set([
      ...held,
      ...(sends ? d.querySelectorAll(PRESSED) : []),
    ]))
      if (sends && plan(b).busy) {
        if (held.has(b) || !b.matches('[aria-disabled],:disabled')) {
          held.add(b)
          put(b, 'aria-disabled', true, 'true')
        }
      } else if (held.delete(b))
        // a sheet may have been filled with a row that has no value for its link
        put(b, 'aria-disabled', b.matches('a') && lacks(b, row(b)), 'true')
  }
  // before the listeners of the button itself: a press goes on with the words of its own row or not at all
  const press = (e: J) => {
    // a press of any button may set a value that a write was sent with
    w.setTimeout(hold)
    const b = e.target.closest(PRESSED)
    // of the other mouse buttons only the middle one acts, and only on a link, which it opens in a new tab
    if (!b || (e.type != 'click' && (e.button != 1 || !b.matches('a')))) return
    const { o, sheet, other, live, set, acts, to, old, busy } = plan(b)
    // with no live script the value stays that of the row before, and a link would open a page that names it
    if ((to.size && !live) || lacks(b, o) || busy) {
      e.preventDefault()
      return e.stopImmediatePropagation()
    }
    const empty = (x: J) => {
      // a list that holds the button is only read again
      if (!x.contains(b)) {
        // as built, until its own answer
        x._d?.forEach((x: Element) => x.remove())
        x._d = []
        x._a?.abort()
        // only a node that asked before asks again when a value changes
        if (x._a) x._a = new AbortController()
        x.setAttribute('data-s-live', 'loading')
      }
    }
    old.forEach(empty)
    // What was typed for one row is not sent with another: neither from its field nor from the site value that the field set.
    if (other) {
      const back = live ? spoken(sheet) : [],
        first = new Map<string, J>()
      reset(sheet)
      for (const [e, a] of back) {
        const n = a.split(':')[2]!,
          was = live.get(n)
        act(e, 'click:clear:' + n)
        first.set(n, live.get(n))
        if (was !== live.get(n)) nodes().forEach(x => carries(x, a) && empty(x))
      }
      // once the follow script has filled the fields again, a value says what its field shows, unless this press set it
      w.setTimeout(() =>
        back.forEach(([e, a]) => {
          const [, , n, how] = a.split(':')
          if (how == 'from' && live.get(n) === first.get(n!))
            act(e, a.replace(/^\w+/, 'click'))
        }),
      )
    }
    // the live script hears a click of a row of the page itself
    if (live && (set || e.type != 'click'))
      for (const a of acts)
        if (typeof a == 'string') act(b, a)
        else live.set(a[0], to.get(a[0]))
    if (sheet) fill(sheet, o, b.closest('[data-r]'))
    // open for another row: it closes, so the button opens it at its own place, and one that toggles does not shut it
    // So does a layer in it, which shows what the row before opened and else stands there again
    if (other) {
      sheet
        .querySelectorAll(':popover-open,dialog[open]')
        .forEach((x: J) => x[x.close ? 'close' : 'hidePopover']())
      if (sheet.matches(':popover-open')) sheet.hidePopover()
    }
  }
  for (const k of ['click', 'auxclick']) d.addEventListener(k, press, true)
  new MutationObserver(ms => {
    ms.forEach(m =>
      m.addedNodes.forEach((x: J) => {
        // a live row, as the live script put it in
        if ('_R' in x && ga(x, 'data-r') == '') {
          x._dress = dress
          dress(x, x._R)
        }
        if (x.nodeType == 1) wire(x)
      }),
    )
    hold()
  }).observe(d.documentElement, {
    childList: true,
    subtree: true,
    attributeFilter: ['data-s-live'],
  })
  wire(d.documentElement)
}
