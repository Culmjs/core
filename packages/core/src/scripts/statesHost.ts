// The declarations name DOM types: this line travels with them, so a project with no DOM lib of its own still checks.
/// <reference lib="dom" preserve="true" />
/** The part of the page the interaction script reads: the editor passes a stand-in limited to the canvas. */
type Elements = { forEach(f: (e: Element) => void): void; length: number }
export type StatesDoc = {
  querySelectorAll(s: string): Elements
  getElementById(id: string): Element | null
  activeElement?: Element | null
  documentElement?: Element
  /** Set by a run without a signal, so a second run on the page does nothing. */
  _r?: 1
  /** The one state write: the live script calls it for a `show` reply so every control on the holder follows. */
  _P?: (h: Element, k: string, v: string) => void
}
export type StatesWin = {
  matchMedia?(q: string): { matches: boolean }
  location: { href: string; protocol?: string }
  getComputedStyle?(e: Element): {
    direction: string
    display?: string
    visibility?: string
  }
  HTMLFormElement?: unknown
  MutationObserver?: new (cb: () => void) => {
    observe(e: Element, o: { attributes: boolean }): void
    disconnect(): void
  }
  IntersectionObserver?: new (
    cb: (es: { target: Element; isIntersecting: boolean }[]) => void,
  ) => { observe(e: Element): void; unobserve(e: Element): void }
}

/**
 * The shared script for declared states and triggers. It ships as `(hostStates)(document, window)` minified by `npm run gen:scripts`;
 * a test calls it with a stand-in document and an AbortSignal: every listener is added with `{ signal }`, so aborting removes them all.
 * Reads `data-s-on="<event>:<verb>:<arg>[:<value>]"` (entries split by spaces) and sets `data-s-<name>` on the nearest holder.
 * Verbs are a fixed list; nothing is evaluated or written as HTML. goTo re-checks the scheme (http, https, mailto; file only on file:) before navigating.
 * Without a signal (the page) a second run does nothing: it marks the document. Keep it plain: every page with a state carries it, and its size is reported, not capped.
 */
export function hostStates(
  d: StatesDoc,
  w: StatesWin,
  signal?: AbortSignal,
): void {
  if (!signal && (d._r || !(d._r = 1))) return
  /** `_O`: the states of a holder in the order they were written, on the element so a surface patch, which runs this again, keeps it. */
  type Held = Element & {
    _o?: boolean
    _g?: [string, () => unknown][]
    _O?: string[]
  }
  /** For each tab list, the tab that is its one tab stop, with its rank. */
  type Stops = Map<Element | null, [number, Element]>
  type Media = Element & {
    play(): Promise<void> | void
    pause(): void
    scrollIntoView: (o: { behavior: string }) => void
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- prototype calls bypass HTMLFormElement named-control clobbering
  type J = any
  let io: { observe(e: Element): void; unobserve(e: Element): void } | undefined
  const O = 'data-s-',
    A = O + 'on',
    TL = '[role=tablist]',
    TI = 'tabindex',
    IO = w.IntersectionObserver,
    F = w.HTMLFormElement as J,
    esc = new Map<Element, Map<string, Element[]>>(),
    boot: Stops = new Map(),
    // call through HTMLFormElement.prototype so named controls inside `<form>` cannot clobber DOM methods
    cm = (e: J, k: string, ...a: unknown[]): J =>
      (F && e instanceof F ? F.prototype[k] : e[k]).apply(e, a),
    ga = (e: Element, k: string): string | null => cm(e, 'getAttribute', k),
    sa = (e: Element, k: string, v: string | boolean | number) =>
      cm(e, 'setAttribute', k, '' + v),
    cl = (e: Element, s: string): Element | null => cm(e, 'closest', s),
    on = (e: Element, t: string, f: (e: Event) => unknown) =>
      cm(e, 'addEventListener', t, f, { signal }),
    // how fit a tab is to be the stop: enabled, then laid out, then not hidden itself (which tells in a list hidden as a whole), then selected
    rank = (e: Element, sel?: boolean) => {
      const c: { display?: string; visibility?: string } = w.getComputedStyle
        ? w.getComputedStyle(e)
        : {}
      return (
        (!(e as HTMLButtonElement).disabled && ga(e, 'aria-disabled') != 'true'
          ? 8
          : 0) +
        (e.getClientRects && !e.getClientRects().length ? 0 : 4) +
        (c.display != 'none' && c.visibility != 'hidden' ? 2 : 0) +
        +!!sel
      )
    },
    vis = (e: Element) => rank(e) > 13,
    track = (m: Stops, t: Element, sel: boolean) => {
      const l = cl(t, TL),
        r = rank(t, sel),
        b = m.get(l)
      if (!b || r > b[0]) m.set(l, [r, t])
      sa(t, TI, -1)
    },
    stop = (m: Stops) => m.forEach(b => sa(b[1], TI, 0))
  // a button written with `aria-pressed` follows the first state its click sets or toggles, and this says whether that is `n`; a filter or scheme button's is the tools script's
  const press = (t: Element, n: string, v: string | null) => {
    const e = ' ' + ga(t, A) + ' ',
      m =
        ga(t, 'aria-pressed') &&
        !/ click:(filter|scheme):/.test(e) &&
        / click:(set|toggle):([^ :]+)/.exec(e)
    if (!m || m[2] != n) return
    sa(
      t,
      'aria-pressed',
      m[1] == 'set' ? e.includes(m[0] + ':' + v + ' ') : v == 'on',
    )
    return 1
  }
  // The one state write. It sets the holder's attribute, then makes every control of that holder (not of a nested holder of the same name)
  // say so: a button written with `aria-pressed` that, any other toggle control its `aria-expanded`, a tab its `aria-selected` and whether it is the tab stop (the first visible enabled one when none is selected or the selected one is not).
  const put = (d._P = (h, k, v) => {
    const lists: Stops = new Map(),
      n = k.slice(O.length),
      sync = (t: Element) => {
        const e = ' ' + ga(t, A) + ' ',
          z = ' click:set:' + n + ':'
        if (cl(t, '[' + k + ']') != h) return
        if (!press(t, n, v) && e.includes(' click:toggle:' + n + ' '))
          sa(t, 'aria-expanded', v == 'on')
        if (ga(t, 'role') == 'tab' && e.includes(z)) {
          const x = e.includes(z + v + ' ')
          track(lists, t, x)
          sa(t, 'aria-selected', x)
        }
      }
    // the state written last is the one Escape closes first
    ;(h as Held)._O = ((h as Held)._O || []).filter(x => x != k).concat(k)
    sa(h, k, v)
    sync(h)
    cm(h, 'querySelectorAll', '[' + A + ']').forEach(sync)
    stop(lists)
  })
  d.querySelectorAll('[' + A + ']').forEach(el =>
    ga(el, A)!
      .split(' ')
      .forEach(s => {
        const [ev, v, a, x] = s.split(':'),
          k = O + a,
          h = /^[\w-]+$/.test(a) ? cl(el, '[' + k + ']') : null
        let u: (() => void) | undefined | 0, g: Element[] | undefined
        const f = (): (() => void) | undefined => {
          if (v == 'set' || v == 'toggle' || v == 'step') {
            if (!h) return
            const [by, ...l] = (x || '').split('.'),
              old = ga(h, k)!,
              n =
                v == 'set'
                  ? x
                  : v == 'toggle'
                    ? old == 'on'
                      ? 'off'
                      : 'on'
                    : l[(l.indexOf(old) + +by + l.length) % l.length]
            put(h, k, n)
            return () => ga(h, k) == n && put(h, k, old)
          }
          if (v == 'goTo')
            try {
              const L = w.location,
                p = new URL(decodeURIComponent(a), L.href),
                q = p.protocol
              if (
                /^(https?|mailto):$/.test(q) ||
                (q == 'file:' && /^file:/i.test(L.href))
              )
                L.href = p.href
            } catch {
              /* invalid URL */
            }
          else {
            let t: J = d.getElementById(a)
            if (t)
              void (v == 'scrollTo'
                ? cm(t, 'scrollIntoView', {
                    behavior:
                      w.matchMedia &&
                      w.matchMedia('(prefers-reduced-motion: reduce)').matches
                        ? 'auto'
                        : 'smooth',
                  })
                : v == 'close'
                  ? // a submit button shuts its dialog only when its form will go through; an invalid one keeps both open for the browser's own message
                    t.close &&
                    (ga(el, 'type') != 'submit' ||
                      cm((el as J).form, 'checkValidity')) &&
                    cm(t, 'close')
                  : /^p(lay|ause)$/.test(v) &&
                    (t = (t as Media)[v as 'play' | 'pause']()) &&
                    t.catch &&
                    t.catch(() => 0))
          }
        }
        // a pressed button that sets a site value: the live script mirrors each on the page root
        if (v == 'value') {
          const r = d.documentElement
          // a surface has no page root and no value
          if (!r || !w.MutationObserver) return
          const see = () => {
              const c = ga(r, 'data-v-' + a)
              // a page swapped out takes its buttons with it
              if (!el.isConnected || signal?.aborted) m.disconnect()
              else if (c != null)
                sa(el, 'aria-pressed', c == decodeURIComponent(x))
            },
            m = new w.MutationObserver(see)
          m.observe(r, { attributes: true })
          see()
        }
        // a button that a surface's patch drew says what the state is now; one that is pressed opens nothing, so Escape leaves it
        else if (
          h &&
          !press(el, a, ga(h, k)) &&
          v == 'toggle' &&
          ev == 'click'
        ) {
          sa(el, 'aria-expanded', ga(h, k) == 'on')
          let m = esc.get(h)
          if (!m) {
            const all = (m = new Map<string, Element[]>())
            esc.set(h, all)
            on(h, 'keydown', e => {
              const l = (h as Held)._O || [],
                o = [...all]
                  .filter(x => ga(h, x[0]) == 'on')
                  .sort((a, b) => l.indexOf(a[0]) - l.indexOf(b[0]))
                  .pop()
              // a dialog, a popover or a picker open inside the holder lies over it: this Escape is the browser's, which closes that, as is one that cancels a composition (`:is` drops a name an older browser does not know)
              if (
                (e as KeyboardEvent).key != 'Escape' ||
                e.defaultPrevented ||
                (e as KeyboardEvent).isComposing ||
                !o ||
                cm(
                  h,
                  'querySelectorAll',
                  ':is(:modal,select:open,:popover-open:not([popover=manual]))',
                ).length
              )
                return
              // one press closes one thing: no outer holder, and no dialog or popover around this one
              e.preventDefault()
              e.stopPropagation()
              put(h, o[0], 'off')
              const b = o[1].find(vis)
              if (b) cm(b, 'focus')
            })
          }
          if ((g = m.get(k))) g.push(el)
          else m.set(k, (g = [el, el]))
        }
        // arrow keys move along the tab list (it flips in a right-to-left one), Home and End go to its ends; a nested list is its own
        if (ev == 'click' && v == 'set' && ga(el, 'role') == 'tab') {
          const tl = cl(el, TL)
          if (tl) track(boot, el, ga(el, 'aria-selected') == 'true')
          on(el, 'keydown', (x: J) => {
            const key = x.key,
              l = cl(el, TL)
            // Alt+ArrowLeft (back), Ctrl/Meta/Shift with Home/End/Arrows belong to the browser
            if (
              !l ||
              x.altKey | x.ctrlKey | x.metaKey | x.shiftKey ||
              !/^(Arrow(Left|Right)|Home|End)$/.test(key)
            )
              return
            const ts: HTMLElement[] = [
                ...cm(l, 'querySelectorAll', '[role=tab]'),
              ].filter((t: Element) => cl(t, TL) == l && vis(t)),
              m = ts.length
            if (!m) return
            const cur = ts.indexOf(el as HTMLElement),
              j =
                key[0] == 'H'
                  ? 0
                  : key[0] == 'E'
                    ? m - 1
                    : ((cur < 0 ? 0 : cur) +
                        (key[5] == 'L' ? -1 : 1) *
                          (w.getComputedStyle &&
                          w.getComputedStyle(l).direction == 'rtl'
                            ? -1
                            : 1) +
                        m) %
                      m
            x.preventDefault()
            ts[j].focus()
            ts[j].click()
          })
        }
        if (ev == 'click' || ev == 'submit')
          on(el, ev, e => {
            if (ev == 'click') {
              if (g) g[0] = el
              f()
            }
            // a form with an address posts on when its trigger changed a state; any other submit would leave the page or post to it
            else if (!(f() && ga(el, 'action')) && e && e.preventDefault)
              e.preventDefault()
          })
        else if (ev == 'hover') {
          let hv = 0
          ;['mouseenter', 'focusin', 'mouseleave', 'focusout'].forEach((n, i) =>
            on(el, n, e => {
              if (i < 2) {
                hv |= i + 1
                if (!u) u = f()
              } else {
                const t =
                  i > 2 ? e && (e as FocusEvent).relatedTarget : d.activeElement
                if (i < 3) hv &= ~1
                if (!(t && cm(el, 'contains', t)) && !(hv &= ~(i - 1)) && u) {
                  u()
                  u = 0
                }
              }
            }),
          )
        } else if (
          /-view$/.test(ev) &&
          IO &&
          ((el as Held)._g || ((el as Held)._g = [])).push([ev, f]) < 2
        )
          (
            io ||
            (io = new IO(es =>
              es.forEach(e => {
                const t = e.target as Held,
                  i = e.isIntersecting
                if (i || t._o) {
                  t._g!.forEach(h => (h[0][0] == 'e') == i && h[1]())
                  t._o = i
                }
              }),
            ))
          ).observe(el)
      }),
  )
  // ensure every tablist keeps at least one visible tab stop (e.g. after a surface patch removes the selected tab)
  stop(boot)
}
