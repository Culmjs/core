// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the page config and the answers are parsed JSON, read through own-property checks
type J = any
type H = HTMLElement & {
  /** The live setting, the request counter, the request in flight, the rows drawn, the reload timer, the values it sends. */
  _c?: J
  _n?: number
  _a?: AbortController
  _d?: Element[]
  _t?: number
  _s?: string[]
  /** Marks: wired as a live node, wired for `data-l-on`; the view handlers and whether it was in view. */
  _w?: 1
  _x?: 1
  _y?: (() => void)[][]
  _j?: boolean
  _p?: 1
}

/**
 * The shared script for live data. It ships as `(hostLive)(document, window)` minified by `npm run gen:scripts`, as a file of its own
 * (`_culm/live.js`, with an integrity hash), and only on a page that has a live node or a value. It reads `#culm-live` (the page's
 * `LiveConfig`: backends, the live sources the page uses, every value, the address of each page a `goTo` names).
 * Everything the page's request needs goes through `win` so a test can stand in for it. No text is ever written as markup:
 * rows are copies of the `<template>` row filled by `textContent` and `setAttribute`, and an address is checked before it is set.
 * `win.__culm = { get, set, load, scan }` is for the navigation script and the islands.
 * Keep it plain: the minified text must stay within the 6,000 byte budget.
 */
export function hostLive(d: Document, w: Window & typeof globalThis): void {
  // a second run (or a page that already has the script) leaves the first one in charge
  if ((w as J).__culm) return
  const C: J = { b: {}, s: {}, v: {}, pages: {} }
  const V = new Map<string, J>()
  let L: H[] = []
  let io: IntersectionObserver | undefined
  const has = (o: object, k: string) => Object.hasOwn(o, k),
    isA = Array.isArray,
    F = (w as J).HTMLFormElement,
    // call through HTMLFormElement.prototype so named controls inside `<form>` cannot clobber DOM methods or getters
    cm = (e: J, k?: string, ...a: J[]): J => {
      const p = F && e instanceof F ? F.prototype : e
      return k ? p[k].apply(e, a) : Reflect.get(p, 'isConnected', e)
    },
    // a field of an answer: its own, never one of the prototype's
    own = (o: J, k: string): J =>
      o && typeof o == 'object' && has(o, k) ? o[k] : undefined,
    vd = (n: string): J[] | undefined => own(C.v, n),
    init = (v: J[]) => (v[3] ? '' : v[1]),
    pub = (v: J[], x: J) => (v[3] ? (x ? 'set' : 'unset') : x),
    clr = (n: string) => {
      const v = vd(n)
      if (v) set(n, init(v))
    },
    st = (v: J[]): Storage | null =>
      v[2] == 'tab'
        ? w.sessionStorage
        : v[2] == 'visits'
          ? w.localStorage
          : null

  // a value is mirrored on <html> (a secret only as set or unset) and in each element that shows it
  const mirror = (n: string) => {
    const v = C.v[n],
      x = V.get(n)
    d.documentElement.setAttribute('data-v-' + n, '' + pub(v, x))
    if (!v[3])
      d.querySelectorAll('[data-v-text=' + n + ']').forEach(
        e => (e.textContent = '' + x),
      )
  }
  const set = (n: string, x: J) => {
    const v = vd(n)
    if (!v || x == null || typeof x == 'object') return
    x = v[0][0] == 'n' ? +x : v[0][0] == 'b' ? '' + x == 'true' : '' + x
    if (x != x || x === V.get(n)) return
    V.set(n, x)
    try {
      const s = st(v)
      if (s)
        if (x === init(v)) s.removeItem('culm-v-' + n)
        else s.setItem('culm-v-' + n, JSON.stringify(x))
    } catch {
      /* storage refused: the value stays in memory */
    }
    mirror(n)
    // a live node that sends this value asks again, once, 300 ms after the last change (a form waits for its own submit)
    ;(L = L.filter(e => cm(e))).forEach(
      e =>
        e._n &&
        e._c.load != 'submit' &&
        e._s!.includes(n) &&
        (w.clearTimeout(e._t), (e._t = w.setTimeout(() => run(e), 300))),
    )
  }

  const read = (f: Element | null, k: string, noPass?: 1): J => {
    // a radio group is read from its chosen radio; a checkbox gives true or false; a disabled control is left out, as a form leaves it out of a post
    const i =
      f &&
      (
        [
          ...cm(f, 'querySelectorAll', '[data-key=' + k + ']'),
        ] as HTMLInputElement[]
      ).find(x => !x.disabled && (x.type != 'radio' || x.checked))
    if (!i) return
    const t = i.type,
      v = i.value
    if (noPass && t == 'password') return
    if (/number|range/.test(t)) return v.trim() && isFinite(+v) ? +v : undefined
    return t == 'checkbox' ? i.checked : v
  }

  /** One request to a source of this page: a secret goes only as Authorization, only to its own backend. */
  const call = (s: string, p: J, signal?: AbortSignal): Promise<J> => {
    if (!has(C.s, s)) return Promise.reject(Error('source'))
    const a = C.s[s],
      h: Record<string, string> = {},
      get = a[2] == 'GET',
      q = '' + new URLSearchParams(p)
    V.forEach(
      (t, k) => C.v[k][3] == a[0] && t && (h.Authorization = 'Bearer ' + t),
    )
    if (!get) h['Content-Type'] = 'application/json'
    return w
      .fetch(C.b[a[0]] + a[1] + (get && q ? '?' + q : ''), {
        method: a[2],
        headers: h,
        credentials: a[3] ? 'same-origin' : 'omit',
        signal,
        body: get ? undefined : JSON.stringify(p),
      })
      .then(r => {
        if (!r.ok) throw 0
        return r.json()
      })
  }

  const run = (e: H): void => {
    // a node that left the page asks for nothing, and what it still has in flight is let go
    if (!cm(e)) {
      w.clearTimeout(e._t)
      if (e._a) e._a.abort()
      return
    }
    const c = e._c,
      f = cm(e, 'closest', 'form'),
      mx = cm(e, 'getAttribute', 'data-l-max'),
      p: J = {}
    // a filled trap field is a robot: nothing is sent
    if (f && ((cm(f, 'querySelector', '[name=website]') || 0) as J).value)
      return
    const id = (e._n = (e._n || 0) + 1)
    if (e._a) e._a.abort()
    e._a = new AbortController()
    cm(e, 'setAttribute', 'data-s-live', 'loading')
    for (const k in c.send) {
      const s = c.send[k],
        v = s.value != null && vd(s.value),
        x =
          s.field != null
            ? read(f, s.field)
            : v && !v[3]
              ? V.get(s.value)
              : s.text
      if (x != null) p[k] = x
    }
    const fin = (state: string, list: J[] = [], j?: J, rs: J[] = []) => {
      if (mx != null) {
        ;(e._d || []).forEach(x => x.remove())
        const t = cm(e, 'querySelector', 'template'),
          row = t && t.content.firstElementChild
        if (row)
          e._d = rs.slice(0, +mx).map(o => {
            const x = row.cloneNode(true) as Element
            ;[
              x,
              ...x.querySelectorAll('[data-l-text],[data-l-href],[data-l-src]'),
            ].forEach(a => {
              let k = a.getAttribute('data-l-text'),
                v: J
              if (k != null) {
                v = own(o, k)
                a.textContent = v != null && typeof v != 'object' ? '' + v : ''
              }
              // an address from an answer: a link may be http, https or mailto, an image http or https; anything else is not set
              ;['href', 'src'].forEach(at => {
                k = a.getAttribute('data-l-' + at)
                v = k != null && own(o, k)
                if (typeof v == 'string' && v.trim())
                  try {
                    const u = new URL(v, w.location.href),
                      pr = u.protocol
                    if (/^https?:$/.test(pr) || (at < 's' && pr == 'mailto:'))
                      a.setAttribute(at, u.href)
                  } catch {
                    /* not an address */
                  }
              })
            })
            t.parentNode!.insertBefore(x, t)
            scan(x)
            return x
          })
      }
      cm(e, 'setAttribute', 'data-s-live', state)
      // a typed password does not stay in its field
      cm(e, 'querySelectorAll', '[type=password]').forEach(
        (i: Element) => ((i as HTMLInputElement).value = ''),
      )
      // the replies, in their order, with the one `goTo` last
      ;[0, 1].forEach(g =>
        list.forEach(r => {
          if (!!r.goTo == !g) return
          if (r.store != null) set(r.store, own(j, r.field))
          else if (r.clear != null) clr(r.clear)
          else if (r.show != null) {
            const k = 'data-s-' + r.show,
              h = cm(e, 'closest', '[' + k + ']')
            // the states script's own write, when the page has it, keeps every control of the holder in step
            if (h)
              if ((d as J)._P) (d as J)._P(h, k, r.is)
              else cm(h, 'setAttribute', k, r.is)
          } else if (has(C.pages, r.goTo)) {
            // a click on a link, not an address set: the navigation script, where the site has it, changes the page in place and the values stay
            const a = d.createElement('a')
            a.href = C.pages[r.goTo]
            d.body.append(a)
            a.click()
            a.remove()
          }
        }),
      )
    }
    call(c.source, p, e._a.signal).then(
      j => {
        if (e._n != id || !cm(e)) return
        const rs = c.rows ? own(j, c.rows) : j
        if (mx == null || isA(rs))
          fin(mx != null && !rs.length ? 'empty' : 'ready', c.then, j, rs)
        else fin('error', c.else)
      },
      () => e._n == id && cm(e) && fin('error', c.else),
    )
  }

  const view = (e: H, idx: number, f: () => void) => {
    if (!w.IntersectionObserver) return
    ;(e._y || (e._y = [[], []]))[idx].push(f)
    ;(io =
      io ||
      new w.IntersectionObserver(es =>
        es.forEach(x => {
          const t = x.target as H,
            i = x.isIntersecting
          if (i || t._j) {
            t._y![+!i].forEach(g => g())
            t._j = i
          }
        }),
      )).observe(e)
  }

  /**
   * Wires the live nodes, the `data-l-on` triggers and the shown values under `r` (not `r` itself); a second scan of the same elements
   * does nothing. A `#culm-live` under `r` adds its backends, sources and page addresses to what the script knows (a page swapped in
   * brings its own) and declares its values that are new; a value already known keeps what it holds.
   */
  const scan = (r: ParentNode) => {
    // the elements under `r` that match, and `r` itself when it does
    const all = (s: string, f: (e: J) => void) => {
      if ((r as J).matches && cm(r, 'matches', s)) f(r)
      cm(r, 'querySelectorAll', s).forEach(f)
    }
    const cfg = cm(r, 'querySelector', '#culm-live')
    if (cfg)
      try {
        const j = JSON.parse(cfg.textContent!)
        ;['b', 's', 'pages'].forEach(k => Object.assign(C[k], j[k]))
        for (const n in j.v)
          if (!has(C.v, n)) {
            const v = (C.v[n] = j.v[n])
            let x = init(v)
            try {
              const s = st(v),
                q = s && JSON.parse(s.getItem('culm-v-' + n)!)
              if (typeof q == typeof x) x = q
            } catch {
              /* storage refused or not ours */
            }
            V.set(n, x)
            mirror(n)
          }
      } catch {
        /* not a config: nothing new */
      }
    all('[data-v-text]', e => {
      const n = e.getAttribute('data-v-text')!,
        v = vd(n)
      if (v && !v[3]) e.textContent = '' + V.get(n)
    })
    all('[data-l-on]', el => {
      if (el._x) return
      el._x = 1
      cm(el, 'getAttribute', 'data-l-on')!
        .split(' ')
        .forEach((s: string) => {
          const [ev, a, n, h, x] = s.split(':'),
            f = () => {
              if (a == 'value')
                set(
                  n,
                  h == 'to'
                    ? decodeURIComponent(x!)
                    : h == 'by'
                      ? Math.max(0, +V.get(n) + +x!)
                      : read(cm(el, 'closest', 'form'), x!, 1),
                )
              else if (a == 'clear') clr(n)
              else {
                const t = d.getElementById(n) as H | null
                if (t && t._c) run(t)
              }
            }
          if (/-/.test(ev)) view(el, +(ev != 'enter-view'), f)
          else
            cm(
              el,
              'addEventListener',
              ev == 'hover' ? 'mouseenter' : ev,
              (e: Event) => (ev == 'submit' && e.preventDefault(), f()),
            )
        })
    })
    all('[data-l]', e => {
      if (e._w) return
      e._w = 1
      try {
        e._c = JSON.parse(cm(e, 'getAttribute', 'data-l')!)
      } catch {
        return
      }
      const c = e._c,
        l = c && c.load
      if (!l || typeof c.source != 'string') return
      e._s = Object.values(c.send || {}).map((x: J) => x.value)
      L.push(e)
      // a form around a live node never submits natively: the page sends what it is told to and nothing else
      const fm = cm(e, 'closest', 'form') as H | null
      if (fm && !fm._p) {
        fm._p = 1
        cm(fm, 'addEventListener', 'submit', (ev: Event) => ev.preventDefault())
      }
      if (l == 'enter-view' && w.IntersectionObserver)
        view(e, 0, () => e._n || run(e))
      else if (l == 'view' || l == 'enter-view') run(e)
      else if (l == 'submit') cm(e, 'addEventListener', 'submit', () => run(e))
      else if (l.every) {
        run(e)
        const t = w.setInterval(
          () => (cm(e) ? run(e) : w.clearInterval(t)),
          Math.max(5, l.every) * 1e3,
        )
      }
    })
  }

  ;(w as unknown as { __culm: unknown }).__culm = {
    get: (n: string) => {
      const v = vd(n)
      return v && pub(v, V.get(n))
    },
    set,
    load: (s: string, p: J = {}) =>
      call(s, p).then(j => {
        const r = isA(j) ? j : own(j, 'rows')
        if (!isA(r)) throw Error('rows')
        return r
      }),
    scan,
  }
  scan(d)
}
