// eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows are parsed JSON or an answer of a backend, read through own-property checks
type J = any

/**
 * What a page does with the rows of its lists. It ships as `(hostRows)(document, window)` minified by `npm run gen:scripts`, as a file of
 * its own (`_culm/rows.js`, with an integrity hash), only on a page that carries one of the `data-r-*` marks, and before the live script:
 * a row drawn before this one starts would never be dressed. It is not one of the scripts `appScripts` counts.
 * - `data-r` on a row: its data, or empty on a live row, which the live script keeps in memory (`_R`).
 * - `data-r-when`, `data-r-prop`, `data-r-tip`: the layers, the button settings and the tooltip a part takes from the row.
 * - `data-r-set`: `[site value, field, type]` for each site value a click sets from the row. Where a field holds nothing of its type the button is
 *   switched off: a click without that value would load what the row pressed before chose.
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
    // `rowValue` of the build (document/rules.ts), for a row that is only known here
    can = (v: J, type: string) =>
      type == 'number'
        ? txt(v).trim() && isFinite(+txt(v))
        : type == 'boolean'
          ? /^(true|false)$/.test(txt(v))
          : v != null && typeof v != 'object',
    has = (v: J, x: J) => (Array.isArray(v) ? v.includes(x) : v === x),
    // a value a visitor picked is a text
    like = (v: J, x: string) => [v].flat().some(y => txt(y) == x),
    // for a search: no case, no accents, and none of the points that Hebrew and Arabic may leave out; a vowel sign of Hindi is a letter
    fold = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f\u0591-\u05c7\u064b-\u065f]/g, '')
        .toLowerCase()
        .replace(/ß/g, 'ss'),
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
    const lame = (e: Element) =>
      (js(e, 'data-r-set') || []).some((s: J) => !can(own(o, s[1]), s[2]))
    at(r, 'data-r-set', e => put(e, 'disabled', lame(e)))
    at(r, 'data-r-prop', (e, s) => {
      const p = JSON.parse(s)
      for (const k in p) {
        const x = own(o, p[k]),
          v = x === true
        if (k == 'pressed') put(e, 'aria-pressed', true, '' + v)
        else if (k == 'current') put(e, 'aria-current', v, 'page')
        else if (k == 'alt') put(e, k, true, txt(x))
        else put(e, k, v || (k == 'disabled' && lame(e)))
      }
    })
  }

  /** Writes a row into a sheet, as the live script writes one into its copy; for a row of the `page` a link is what the build makes of it. */
  const fill = (s: J, o: J, page: boolean) => {
    s._R = o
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

  const draw = (t: J) => {
    const l = lists.get(t),
      // a field may have any name, `toString` too
      picked: J = Object.create(null),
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
        held = d.activeElement as HTMLElement | null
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
      // a button inside a row loses the focus as its row moves
      if (held && held != d.activeElement) held.focus({ preventScroll: true })
      for (const [e] of l.q) {
        const i = e.querySelector('select')
        if (i) {
          // a select says the order that another control chose, or its empty choice where it has no such option
          i.value = l.s == l.b ? '' : f + (way == 'desc' ? ' desc' : '')
          if (i.selectedIndex < 0) i.value = ''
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
      const back: (() => void)[] = []
      wired.set(e, back)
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
        // what a select that sorts was last read as: another order may have been chosen by a button since
        let read = ''
        const go = () => {
          if (verb == 'sort') {
            const [f, way] = b
              ? [
                  s.field,
                  s.dir ||
                    (l.s?.[0] == s.field && l.s[1] != 'desc' ? 'desc' : 'asc'),
                ]
              : (read = pick.value).split(' ')
            l.s = f ? [f, way] : l.b
          } else if (b) l.p[s.field] = s.is
          draw(t)
        }
        e.addEventListener(b ? 'click' : 'input', go)
        // a select that starts on an order
        const look = () => {
          if (pick ? pick.value != read : !b) go()
        }
        back.push(look)
        if (pick) look()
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

  // after Back a browser gives the fields what was typed in them, which some do when this has run
  w.addEventListener('pageshow', () =>
    each(d.documentElement, '[data-r-do]', e =>
      wired.get(e)?.forEach(f => f()),
    ),
  )
  // before the button's own listeners: what the click then loads sends this row
  d.addEventListener(
    'click',
    e => {
      const b = (e.target as Element).closest('button')
      if (!b) return
      const s = js(b, 'data-r-open'),
        sheet = s && d.getElementById(s.commandfor),
        live = (w as J).__culm,
        to = new Map<string, J>()
      for (const [n, f, type] of js(b, 'data-r-set') || []) {
        const v = txt(own(row(b), f))
        to.set(n, type == 'number' ? +v : v)
      }
      // a row in the page has its own words, which the live script sets after this
      for (const m of (ga(b, 'data-l-on') || '').matchAll(
        /click:value:([^:]+):to:(\S*)/g,
      ))
        to.set(m[1]!, decodeURIComponent(m[2]!))
      if (sheet && live)
        // What a live node in the sheet has, or still waits for, is of the row before when what it sends changes: it is as built until its own answer.
        each(sheet, '[data-l]', e => {
          if (
            !e._L &&
            Object.values(e._c?.send || {}).some(
              (x: J) =>
                to.has(x.value) &&
                '' + to.get(x.value) != '' + live.get(x.value),
            )
          ) {
            e._d?.forEach((x: Element) => x.remove())
            e._d = []
            e._a?.abort()
            // only a node that asked before asks again when a value changes
            if (e._a) e._a = new AbortController()
            e.setAttribute('data-s-live', 'loading')
          }
        })
      for (const [n] of js(b, 'data-r-set') || []) live?.set(n, to.get(n))
      if (sheet)
        fill(sheet, row(b), !!b.closest('[data-r]')?.getAttribute('data-r'))
    },
    true,
  )
  new MutationObserver(ms =>
    ms.forEach(m =>
      m.addedNodes.forEach((x: J) => {
        // a live row, as the live script put it in
        if ('_R' in x && ga(x, 'data-r') == '') dress(x, x._R)
        if (x.nodeType == 1) wire(x)
      }),
    ),
  ).observe(d.documentElement, { childList: true, subtree: true })
  wire(d.documentElement)
}
