// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the page config and the answers are parsed JSON, read through own-property checks
type J = any

type H = HTMLElement & {
  /** The live setting, the latest request (an AbortController, with `<value>0` set for each value it sent that changed since), the rows drawn; the reload timer, set from the moment a value that was sent changes until the next request (-1: it does not ask by itself). */
  _c?: J
  _a?: J
  _d?: Element[]
  _t?: number | void
  /** The view handlers and whether it was in view. */
  _y?: ((out: boolean) => void)[]
  _j?: boolean
  /** A write (a POST a visitor sent) is on its way: a second press would write twice, so it waits for the answer. */
  _L?: boolean
  /** Set by the agents' second tool script: words the visitor has not seen wait in the form, so it sends nothing. */
  _X?: unknown
}

/**
 * The shared script for live data. It ships as `(hostLive)(document, window)` minified by `npm run gen:scripts`, as a file of its own
 * (`_culm/live.js`, with an integrity hash), and only on a page that has a live node or a value. It reads `#culm-live` (the page's
 * `LiveConfig`: backends, the live sources the page uses, every value, the address of each page a `goTo` names).
 * Everything the page's request needs goes through `win` so a test can stand in for it. No text is ever written as markup:
 * rows are copies of the `<template>` row filled by `textContent` and `setAttribute`, and an address is checked before it is set.
 * `win.__culm = { get, set, load, scan }` is for the navigation script and the islands.
 * Keep it plain: the minified text must stay within the 3,000 byte budget, with Brotli.
 */
export function hostLive(d: Document, w: Window & typeof globalThis): void {
  // a second run (or a page that already has the script) leaves the first one in charge
  if ((w as J).__culm) return
  // The generator omits polling on sites without timed loads.
  const polling = true
  const C: J = { b: {}, s: {}, v: {}, pages: {} }
  const V = new Map<string, J>()
  const isA = Array.isArray,
    F = (w as J).HTMLFormElement,
    // call through HTMLFormElement.prototype so named controls inside `<form>` cannot clobber DOM methods or getters
    // without a method: whether it is still in the page
    cm = (e: J, k?: string, ...a: J[]): J =>
      k ? (e instanceof F ? F.prototype : e)[k].apply(e, a) : d.contains(e),
    // a field of an answer: its own, never one of the prototype's
    own = (o: J, k: string): J => (o && Object.hasOwn(o, k) ? o[k] : undefined),
    // nothing that can be shown or kept: null, undefined or an object
    none = (x: J) => /^[ou]/.test(typeof x),
    vd = (n: string): J[] | undefined => own(C.v, n),
    pub = (v: J[], x: J) => (v[3] ? (x ? 'set' : 'unset') : x),
    // back to its start: a secret has the empty text there
    clr = (n: string, by?: J) => set(n, vd(n)?.[1], by),
    st = (v: J[]): Storage | undefined =>
      (w as J)[({ tab: 'session', visits: 'local' } as J)[v[2]] + 'Storage']

  // a value is mirrored on <html> (a secret only as set or unset) and in each element that shows it
  // `all`: a new look at each of them. The same mark again would say that a person changed, which a surface in the page listens for
  const mirror = (x: J, n: string, all?: unknown) => {
    const v = C.v[n],
      h = d.documentElement,
      a = 'data-v-' + n,
      y = pub(v, (x += ''))
    if (!(all && h.getAttribute(a) == y)) h.setAttribute(a, y)
    if (!v[3])
      d.querySelectorAll('[data-v-text=' + n + ']').forEach(
        // the same words again would be read again
        e => e.textContent != x && (e.textContent = x),
      )
  }
  /** The live blocks of the page as it is now: a list of its own would hold those of the pages that were left. */
  const lives = () => d.querySelectorAll<H>('[data-l]')
  // `by`: the block that sets it by an answer whose rows it has just drawn
  const set = (n: string, x: J, by?: J) => {
    const v = vd(n)
    if (!v || none(x)) return
    // boolean, number or text
    x = v[0] < 'c' ? '' + x == 'true' : v[0] < 'o' ? +x : '' + x
    // `x` has the type of the value by now
    if (x != x || x == V.get(n)) return
    V.set(n, x)
    try {
      st(v)?.[x == v[1] ? 'removeItem' : 'setItem'](
        'culm-v-' + n,
        JSON.stringify(x),
      )
    } catch {
      /* storage refused: the value stays in memory */
    }
    mirror(x, n)
    lives().forEach(e => {
      if (
        e._a &&
        (v[3] || Object.values(e._c.send || {}).some((x: J) => x.value == n))
      ) {
        // an answer to before this change does not store over it
        e._a[n + 0] = 1
        if (v[3]) {
          // a key that is gone is a sign-out: a good answer to before it stores nothing else either, for it may hold the person's name.
          // A refusal may still say why where the same press sent it, as a sign-out's own does; an earlier request's stores nothing.
          // The rows of a block that asks with the key go, and that answer draws none; it does not ask by itself
          // A key set after it is another person's: after that press the mark goes above 2, and nothing of the answer is done, for it would clear their values or move them.
          // Where there is no mark the key only changed, as by a refresh, and the mark is no number
          if (x) e._a.z *= e._a.n ** 2
          else {
            // the key of another backend may go after that: the mark stays
            if (!(e._a.z > 2)) e._a.z = e._a.n
            if (C.s[e._c.source]?.[0] == v[3]) {
              wipe(e)
              e._t = e._t || -1
            }
          }
        } else {
          // back at its start, as at a sign-out: the rows go at once, for the next request may fail; those that the same answer brought stay
          if (x == v[1] && e != by) wipe(e)
          // it asks again, once, 300 ms after the last change (a form waits for its own submit, and a write for a press)
          w.clearTimeout(e._t as number)
          e._t =
            e._c.load == 'submit' || writes(e)
              ? -1
              : w.setTimeout(() => run(e), 300)
        }
      }
    })
  }

  const wipe = (e: H, keep = 0) => e._d?.splice(keep).forEach(r => r.remove())

  /** Whether it is a write a visitor starts: a `POST` of a form or a trigger. */
  const writes = (e: H) =>
    /^[st]/.test(e._c.load) && C.s[e._c.source]?.[2] == 'POST'

  const read = (f: Element | null, k: string, noPass?: 1): J => {
    // a radio group is read from its chosen radio; a checkbox gives true or false; a disabled control is left out, as a form leaves it out of a post
    const all = (
      f ? [...cm(f, 'querySelectorAll', '[data-key=' + k + ']')] : []
    ).filter(
      (x: HTMLInputElement) => !x.disabled && (x.type != 'radio' || x.checked),
    ) as HTMLInputElement[]
    const i = all[0],
      t = i?.type,
      v = i?.value as string
    if (noPass && t == 'password') return
    // the handles of one range: a list from low to high, whichever of them passed another
    if (t == 'range' && all[1])
      return all.map(x => +x.value).sort((a, b) => a - b)
    if (/numb|rang/.test(t!)) return v.trim() && isFinite(v as J) ? +v : null
    return t == 'checkbox' ? i!.checked : v
  }

  /** One request to a source of this page: a secret goes only as Authorization, only to its own backend. */
  const call = async (s: string, p: J, signal?: AbortSignal): Promise<J> => {
    // a source the page does not have throws here
    const [b, path, method, cookies] = own(C.s, s),
      get = method == 'GET',
      h: Record<string, string> = get
        ? {}
        : { 'Content-Type': 'application/json' },
      q = '' + new URLSearchParams(p)
    V.forEach(
      (t, k) => C.v[k][3] == b && t && (h.Authorization = 'Bearer ' + t),
    )
    const r = await w.fetch(C.b[b] + path + (get && q ? '?' + q : ''), {
      method,
      headers: h,
      credentials: cookies ? 'same-origin' : 'omit',
      signal,
      body: get ? null : JSON.stringify(p),
      // a write of a block (it has a signal) goes on when the page is left. A browser refuses such a request above 64 KiB, all of a page together, so only a small one asks for it (`q` is ASCII and about as long as the body; an island may send objects, which it does not measure)
      keepalive: signal && !get && !q[4e3],
    })
    if (r.ok) return r.json()
    // a refusal may say why: its status and, where it is JSON, its body (`clr` of what is no name does nothing and gives nothing)
    throw { s: r.status, j: await r.json().catch(clr) }
  }

  const run = (e: H): void => {
    const c = e._c,
      here = cm(e),
      f = cm(e, 'closest', 'form'),
      mx = cm(e, 'getAttribute', 'data-l-max'),
      p: J = {}
    // a filled trap field is a robot: nothing is sent
    if (
      here &&
      (e._L || e._X || (f && cm(f, 'querySelector', '[name=website]')?.value))
    )
      return
    // a node that left the page asks for nothing, and what it still has in flight is let go
    e._t = w.clearTimeout(e._t as number)
    e._a?.abort()
    if (!here) return
    e._L = writes(e)
    const me: J = (e._a = new AbortController())
    // `p`: 1 until this request finishes. A late reply cannot mark a newer request as done.
    // `n`: 1 while the press that sent it is being handled, 2 after it (the 1 is the delay too)
    w.setTimeout(() => (me.n = 2), (me.p = me.n = 1))
    cm(e, 'setAttribute', 'data-s-live', e._L ? 'sending' : 'loading')
    for (const k in c.send) {
      const s = c.send[k],
        v = vd(s.value),
        x = s.field ? read(f, s.field) : v && !v[3] ? V.get(s.value) : s.text
      if (x != null) p[k] = x
    }
    // `x`: what a request that failed threw, with the status of a refusal; `by`: this block, once its rows are drawn; `to`: the page a reply goes to
    const fin = (j: J, x?: J, by?: J, to?: J) => {
      me.p = e._L = 0 as J
      if (e._a != me || !cm(e)) return
      const rs = c.rows ? own(j, c.rows) : j,
        bad = x || (mx && !isA(rs)),
        // the status of a refusal, 0 for no answer or one that cannot be read
        no = x?.s || 0
      // a refresh that failed keeps the rows of the last good answer, but not where the visitor may no longer see them;
      // rows for a value that has changed since, perhaps another person's, are not drawn
      if (mx && (bad ? /40[13]/.test(no) : !e._t)) {
        const items: J[] = (bad ? [] : rs).slice(0, mx),
          t = e.querySelector('template'),
          row = t?.content.firstElementChild
        // A timed list has no row keys. Keep its positions in the document so a refresh keeps focus.
        wipe((by = e), polling && row && c.load.every ? items.length : 0)
        if (row)
          e._d = items.map((o, i) => {
            // A row that now shows other data is drawn anew where a visitor may have typed or opened something in it: that belongs to the data that was there.
            const old: J = polling && e._d?.[i],
              x: J =
                old &&
                (JSON.stringify(old._R) == JSON.stringify(o) ||
                  !old.querySelector('[data-key],details'))
                  ? old
                  : row.cloneNode(true)
            // the rows script reads the row its parts follow
            ;(x as J)._R = o
            ;[x, ...x.querySelectorAll('*')].forEach(a => {
              ;['text', 'href', 'src'].forEach(at => {
                const k = a.getAttribute('data-l-' + at)
                if (k != null)
                  try {
                    const v = own(o, k)
                    if (at > 't') {
                      const text = none(v) ? '' : '' + v
                      if (!polling || a.textContent != text)
                        a.textContent = text
                    } else {
                      // an address from an answer: a link may be http, https or mailto, an image http or https; anything else is not set.
                      // Anything but a text has no trim to call, and is no address
                      const u = v.trim() && '' + new URL(v, d.URL)
                      if (!u.match('^https?:' + (at < 's' ? '|^mailto:' : '')))
                        throw 0
                      if (!polling || a.getAttribute(at) != u)
                        a.setAttribute(at, u)
                    }
                  } catch {
                    // A missing or malformed address must not leave the old one in place.
                    if (polling) a.removeAttribute(at)
                  }
              })
            })
            // The rows script sees new rows on insertion. Tell it when a row was reused.
            if (polling && x.parentNode) (x as J)._dress?.(x, o)
            else if (old) old.replaceWith(x)
            else t.before(x)
            return x
          })
        scan(e)
      }
      cm(
        e,
        'setAttribute',
        'data-s-live',
        bad
          ? 'error'
          : (mx || c.rows) && isA(rs) && !rs.length
            ? 'empty'
            : 'ready',
      )
      // a typed password does not stay in its field
      cm(e, 'querySelectorAll', '[type=password]').forEach(
        (i: Element) => ((i as HTMLInputElement).value = ''),
      )
      // the replies, in their order, with the `goTo` last
      const said = (c[bad ? 'else' : 'then'] || []).filter(
          // `z`: a key went, in the press that sent this (1) or later (2), and another was set since (above 2)
          // a 401 to a key that was replaced since, or to none before a sign-in, says nothing of the new one
          (r: J) =>
            !(
              (no == 401 && me.z != me.z) ||
              me[r.store + 0] ||
              me.z > (r.store ? !!bad : 2)
            ),
        ),
        all = said.filter((r: J) => (r.status ?? no) == no)
      // the reason of an earlier refusal, of another status too, does not stand for this one; the same one again is no change
      if (bad)
        said.forEach(
          (r: J) =>
            all.some(
              (a: J) => a.store == r.store && own(j, a.field) == V.get(r.store),
            ) || clr(r.store),
        )
      all.forEach((r: J) => {
        // a reply holds one of these; without its own, each does nothing
        set(r.store, own(j, r.field), by)
        clr(r.clear, by)
        to = r.goTo || to
        const k = 'data-s-' + r.show,
          h = cm(e, 'closest', r.close ? 'dialog,[popover]' : '[' + k + ']')
        if (h)
          if (r.close) h[h.close ? 'close' : 'hidePopover']()
          // without a `show` there is no such holder. The states script's own write, when the page has it, keeps every control of the holder in step
          else if ((d as J)._P) (d as J)._P(h, k, r.is)
          else cm(h, 'setAttribute', k, r.is)
      })
      if ((to = own(C.pages, to))) {
        // a click on a link, not an address set: the navigation script, where the site has it, changes the page in place and the values stay
        const a = d.createElement('a')
        a.href = to
        d.body.append(a)
        a.click()
        a.remove()
      }
    }
    // no answer in a minute is no answer: the form can be sent again. Bound, so that the timer holds the request alone and not a block that has left the page
    w.setTimeout(me.abort.bind(me), 6e4)
    call(c.source, p, me.signal).then(fin, x => fin(x.j, x))
  }

  const io = new w.IntersectionObserver(es =>
    es.forEach(
      ({ target: t, isIntersecting: i }: J) =>
        (i || t._j) && (t._y.forEach((g: J) => g(!i)), (t._j = i)),
    ),
  )
  // `f` is told whether it left
  const view = (e: H, f: (out: boolean) => void) => {
    ;(e._y = e._y || []).push(f)
    io.observe(e)
  }

  /**
   * Wires the live nodes, the `data-l-on` triggers and the shown values under `r` (not `r` itself); a second scan of the same elements
   * does nothing. A `#culm-live` under `r` adds its backends, sources and page addresses to what the script knows (a page swapped in
   * brings its own) and declares its values that are new; a value already known keeps what it holds.
   */
  const scan = (r: ParentNode) => {
    // the elements under `r` that match, each once: the selector is the mark
    const all = (s: string, f: (e: J) => void) =>
      cm(r, 'querySelectorAll', s).forEach((e: J) => e[s] || ((e[s] = 1), f(e)))
    try {
      const j = JSON.parse(cm(r, 'querySelector', '#culm-live').textContent)
      ;['b', 's', 'pages'].forEach(k => Object.assign(C[k], j[k]))
      for (const n in j.v)
        if (!vd(n)) {
          const v = (C.v[n] = j.v[n])
          let x = v[1]
          try {
            // a value kept for the view has no storage, and throws here
            const q = JSON.parse(st(v)!.getItem('culm-v-' + n)!)
            if (typeof q == typeof x) x = q
          } catch {
            /* storage refused or not ours */
          }
          V.set(n, x)
        }
    } catch {
      /* no config, or not one: nothing new */
    }
    // the values it brought, and those that its elements show
    V.forEach(mirror)
    all('[data-l-on]', el => {
      cm(el, 'getAttribute', 'data-l-on')!
        .split(' ')
        .forEach((s: string) => {
          const [ev, a, n, h, x] = s.split(':'),
            f = () => {
              if (a == 'load') {
                const t = d.getElementById(n) as H | null
                if (t?._c) run(t)
              } else {
                const v =
                  a == 'clear'
                    ? null
                    : h == 'to'
                      ? decodeURIComponent(x!)
                      : h == 'by'
                        ? Math.max(0, V.get(n) + +x!)
                        : // a field outside a form reads itself
                          read(cm(el, 'closest', 'form') || el, x!, 1)
                // an emptied number is no number: the value starts again
                if (v === null) clr(n)
                else set(n, v)
              }
            }
          if (/-/.test(ev)) view(el, out => out == ev > 'f' && f())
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
      const c = (e._c = JSON.parse(cm(e, 'getAttribute', 'data-l'))),
        l = c.load
      // a form around a live node never submits natively: the page sends what it is told to and nothing else
      const fm = cm(e, 'closest', 'form') as H | null
      if (fm)
        cm(fm, 'addEventListener', 'submit', (ev: Event) => ev.preventDefault())
      // 'enter-view'
      if (/-/.test(l)) view(e, out => out || e._a || run(e))
      else if (l == 'submit') cm(e, 'addEventListener', 'submit', () => run(e))
      else if (l != 'trigger') run(e)
      // Only the timer waits for the current request. A visitor can still replace it.
      const t =
        polling &&
        l.every &&
        w.setInterval(
          () => (cm(e) ? e._a?.p || run(e) : w.clearInterval(t)),
          Math.max(5, l.every) * 1e3,
        )
    })
  }

  // A press whose write is still on its way is refused whole, before any other script sees it: the page goes on naming what was sent.
  w.addEventListener(
    'click',
    e =>
      [...lives()].some(
        x =>
          x._L &&
          (e.target as Element).closest(
            '[data-l-on~="click:load:' + cm(x, 'getAttribute', 'id') + '"]',
          ),
      ) && (e.preventDefault(), e.stopImmediatePropagation()),
    true,
  )
  ;(w as unknown as { __culm: unknown }).__culm = {
    get: (n: string) => pub(vd(n) || [], V.get(n)),
    set,
    load: async (s: string, p: J = {}) => {
      const j = await call(s, p),
        r = isA(j) ? j : own(j, 'rows')
      if (isA(r)) return r
      throw Error('rows')
    },
    scan,
  }
  scan(d)
}
