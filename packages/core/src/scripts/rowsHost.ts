// eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows are parsed JSON or an answer of a backend, read through own-property checks
type J = any

/**
 * What a page does with the rows of its lists. It ships as `(hostRows)(document, window)` minified by `npm run gen:scripts`, as a file of
 * its own (`_culm/rows.js`, with an integrity hash), only on a page that carries one of the `data-r-*` marks, and before the live script:
 * a row drawn before this one starts would never be dressed. It is not one of the scripts `appScripts` counts.
 * - `data-r` on a row: its data, or empty on a live row, which the live script keeps in memory (`_R`).
 * - `data-r-when`, `data-r-prop`, `data-r-tip`: the layers, the button settings and the tooltip a part takes from the row.
 * - `data-r-set`: the site values a click sets from the row.
 * - `data-r-open`: the browser's own command that opens a sheet, a layer with an empty `data-r`. The button gets it here, so with no script an
 *   empty sheet never opens; the press fills the sheet from the button's row first.
 * - `data-r-do`: `[verb, list, settings]` for each filter by the data of the rows and each sort. `draw` marks the rows left out (`_N`) and moves
 *   the rest; the list tools, where the list has them, then draw (`_V`), so there is one writer of which rows show.
 * - `data-r-sort`: `[site value, its text sorted up, its text sorted down]`, for the `aria-sort` of a header cell.
 * - `data-r-by`: the order a list is built in. `data-r-n`: a count of the rows of a list, kept by watching the list.
 * No text of a row is written as markup. The listeners are on the document, once, so a page changed in place is wired as its elements arrive.
 */
export function hostRows(d: Document, w: Window & typeof globalThis): void {
  // a second run leaves the first one in charge
  if ((d as J)._W) return
  ;(d as J)._W = 1
  const ga = (e: Element, k: string) => e.getAttribute(k),
    js = (e: Element, k: string): J => JSON.parse(ga(e, k) || 'null'),
    // a field of a row: its own, never one of the prototype's
    own = (o: J, k: string): J => (o && Object.hasOwn(o, k) ? o[k] : undefined),
    txt = (v: J) => (v == null || typeof v == 'object' ? '' : '' + v),
    has = (v: J, x: J) => (Array.isArray(v) ? v.includes(x) : v === x),
    // a value a visitor picked is a text
    like = (v: J, x: string) => [v].flat().some(y => txt(y) == x),
    // for a search: no case and no accents
    fold = (s: string) =>
      s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(),
    order = new Intl.Collator(d.documentElement.lang || undefined, {
      numeric: true,
    }),
    row = (e: Element): J => {
      const r = e.closest('[data-r]') as J
      return r && (r._R ||= js(r, 'data-r'))
    },
    each = (r: Element, s: string, f: (e: J) => void) => {
      if (r.matches(s)) f(r)
      r.querySelectorAll(s).forEach(f)
    },
    put = (e: Element, k: string, on: boolean, to = '') =>
      on ? e.setAttribute(k, to) : e.removeAttribute(k)

  /** The parts of a row that have the mark `k`; a live list in a sheet has rows of its own. */
  const at = (r: Element, k: string, f: (e: Element, v: string) => void) =>
    each(r, '[' + k + ']', e => {
      if (e.closest('[data-r]') == r) f(e, ga(e, k)!)
    })

  /** Makes the parts of a row that follow its data do so. */
  const dress = (r: Element, o: J) => {
    at(r, 'data-r-when', (e, v) =>
      e.setAttribute(
        'data-row',
        JSON.parse(v)
          .map((c: J, i: number) => (c && has(own(o, c[0]), c[1]) ? i : ''))
          .join(' '),
      ),
    )
    at(r, 'data-r-tip', (e, v) => {
      const t = txt(own(o, v)).slice(0, 120)
      put(e, 'data-tip', !!t, t)
      put(e, 'aria-description', !!t, t)
    })
    at(r, 'data-r-prop', (e, s) => {
      const p = JSON.parse(s)
      for (const k in p) {
        const x = own(o, p[k]),
          v = x === true
        if (k == 'pressed') put(e, 'aria-pressed', true, '' + v)
        else if (k == 'current') put(e, 'aria-current', v, 'page')
        else if (k == 'alt') put(e, k, true, txt(x))
        else put(e, k, v)
      }
    })
  }

  /** Writes a row into a sheet, as the live script writes one into its copy. */
  const fill = (s: J, o: J) => {
    s._R = o
    at(s, 'data-l-text', (e, v) => (e.textContent = txt(own(o, v))))
    for (const a of ['href', 'src'])
      at(s, 'data-l-' + a, (e, v) => {
        e.removeAttribute(a)
        try {
          const u = new URL(txt(own(o, v)) || 'x:', w.location.href).href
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
    // a row that a sort moves is seen again as added
    wired = new WeakSet<Element>()

  const draw = (t: J) => {
    const l = lists.get(t),
      picked: J = {},
      tests: ((o: J, r: J) => J)[] = []
    for (const [e, { field: f, is, bound }] of l.f) {
      const i = e.matches('button')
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
          const x = own(o, f)
          return x != null && x !== '' && (bound == 'min' ? x >= n : x <= n)
        })
      } else if (/text|search/.test(i.type)) {
        const words = fold(v).trim().split(/\s+/)
        tests.push((o, r) => {
          const x = fold(
            f
              ? [f]
                  .flat()
                  .map(k => [own(o, k)].flat().map(txt).join(' '))
                  .join(' ')
              : r.textContent,
          )
          return words.every(q => x.includes(q))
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
        no = (x: J) => +(x == null || x === '')
      t.append(
        ...(f
          ? [...rows].sort((a, b) => {
              const x = own(row(a), f),
                y = own(row(b), f)
              return (
                no(x) - no(y) ||
                (typeof x == 'number' && typeof y == 'number'
                  ? x - y
                  : order.compare(txt(x), txt(y))) * (way == 'desc' ? -1 : 1)
              )
            })
          : rows),
      )
      for (const [e, s] of l.q) {
        const on = s.field == f && (!s.dir || s.dir == way),
          h = e.closest('th')
        if (s.dir) put(e, 'aria-pressed', true, '' + on)
        else if (h)
          put(h, 'aria-sort', on, way == 'desc' ? 'descending' : 'ascending')
      }
    }
    if (t._b) (d as J)._V?.(t, t._D || '')
    else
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
      wired.add(e)
      for (const [verb, id, s] of js(e, 'data-r-do')) {
        const t = d.getElementById(id),
          b = e.matches('button')
        if (!t) continue
        let l = lists.get(t)
        if (!l) {
          const by = ga(t, 'data-r-by')?.split(' ')
          lists.set(
            t,
            (l = {
              f: [],
              q: [],
              p: {},
              s: by,
              z: by,
              b: by,
              o: [...t.children],
            }),
          )
        }
        now.add(t)
        l[verb == 'sort' ? 'q' : 'f'].push([e, s])
        const go = () => {
          if (verb == 'sort') {
            const [f, way] = b
              ? [
                  s.field,
                  s.dir ||
                    (l.s?.[0] == s.field && l.s[1] != 'desc' ? 'desc' : 'asc'),
                ]
              : e.querySelector('select').value.split(' ')
            l.s = f ? [f, way] : l.b
          } else if (b) l.p[s.field] = s.is
          draw(t)
        }
        e.addEventListener(b ? 'click' : 'input', go)
        // a select that starts on an order, or that the browser gave its last choice back
        if (!b && verb == 'sort' && e.querySelector('select').value) go()
      }
    })
    now.forEach(draw)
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
      wired.add(e)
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

  // a tool of a row's button, sent to its list: finds the row whose `field` is what the call names, presses, and answers once the block it loads has settled
  const pick = (t: Element, { name, rows: field, input, reply }: J) => {
    const no = (reason: string, k?: string) =>
        reply({ ok: false, reason, field: k }),
      does = (x: Element, r: RegExp) =>
        decodeURIComponent(r.exec(ga(x, 'data-l-on') || '')?.[1] || ''),
      [x, twin] = [
        ...t.querySelectorAll<HTMLButtonElement>('[data-r-tool]'),
      ].filter(x => {
        // a row drawn with the page has its own word in the button; the data of a live one is in memory
        const v =
          does(x, /click:value:[^:]+:to:(\S*)/) ||
          txt(own(row(x), js(x, 'data-r-set')?.[0][1]))
        return (
          ga(x, 'data-r-tool') == name &&
          v &&
          v == '' + own(input, field) &&
          // a row that is filtered out is not there
          !x.closest('[hidden]')
        )
      })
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
    if (
      x.disabled ||
      x.closest('[inert],[aria-disabled=true]') ||
      !x.checkVisibility({ visibilityProperty: true })
    )
      return no('not-ready')
    const id = does(x, /click:load:(\S+)/),
      to: J = id && d.getElementById(id),
      state = () => ga(to, 'data-s-live')
    if (!to) {
      x.click()
      return reply({})
    }
    // `_s`: a call waits for this block
    if (to._s || state() == 'sending') return no('busy')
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
  // before the button's own listeners: what the click then loads sends this row
  d.addEventListener(
    'click',
    e => {
      const b = (e.target as Element).closest('button')
      if (!b) return
      const s = js(b, 'data-r-open')
      for (const [n, f] of js(b, 'data-r-set') || [])
        // a row with no such field empties the value: what it held is another row's
        (w as J).__culm?.set(n, txt(own(row(b), f)))
      if (s) fill(d.getElementById(s.commandfor), row(b))
    },
    true,
  )
  new MutationObserver(ms =>
    ms.forEach(m =>
      m.addedNodes.forEach((x: J) => {
        // a live row, as the live script put it in
        if (x._R && ga(x, 'data-r') == '') dress(x, x._R)
        if (x.nodeType == 1) wire(x)
      }),
    ),
  ).observe(d.documentElement, { childList: true, subtree: true })
  wire(d.documentElement)
}
