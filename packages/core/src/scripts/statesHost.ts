// The declarations name DOM types: this line travels with them, so a project with no DOM lib of its own still checks.
/// <reference lib="dom" preserve="true" />
/** The part of the page the interaction script reads: the editor passes a stand-in limited to the canvas. */
type Elements = { forEach(f: (e: Element) => void): void; length: number }
export type StatesDoc = {
  querySelectorAll(s: string): Elements
  getElementById(id: string): Element | null
  activeElement?: Element | null
  /** Set by a run without a signal, so a second run on the page does nothing. */
  _r?: 1
  /** The one state write: the live script calls it for a `show` reply so every control on the holder follows. */
  _P?: (h: Element, k: string, v: string) => void
}
export type StatesWin = {
  matchMedia?(q: string): { matches: boolean }
  location: { href: string; protocol?: string }
  getComputedStyle?(e: Element): { direction: string }
  HTMLFormElement?: unknown
  IntersectionObserver?: new (
    cb: (es: { target: Element; isIntersecting: boolean }[]) => void,
  ) => { observe(e: Element): void; unobserve(e: Element): void }
}

/**
 * The shared script for declared states and triggers. It ships as `(hostStates)(document, window)` minified by `npm run gen:scripts`;
 * a test calls it with a stand-in document and an AbortSignal: every listener is added with `{ signal }`, so aborting removes them all.
 * Reads `data-s-on="<event>:<verb>:<arg>[:<value>]"` (entries split by spaces) and sets `data-s-<name>` on the nearest holder.
 * Verbs are a fixed list; nothing is evaluated or written as HTML. goTo re-checks the scheme (http, https, mailto; file only on file:) before navigating.
 * Without a signal (the page) a second run does nothing: it marks the document. Keep it plain: the minified text must stay within the 6,193 byte budget.
 */
export function hostStates(
  d: StatesDoc,
  w: StatesWin,
  signal?: AbortSignal,
): void {
  if (!signal && (d._r || !(d._r = 1))) return
  type Held = Element & { _o?: boolean; _g?: [string, () => unknown][] }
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
    esc = new Map<Element, Record<string, Element[]>>(),
    bootTabs = new Map<Element | null, Element | 1>(),
    bootHid = new Map<Element | null, Element>(),
    // call through HTMLFormElement.prototype so named controls inside `<form>` cannot clobber DOM methods
    cm = (e: J, k: string, ...a: unknown[]): J =>
      (F && e instanceof F ? F.prototype[k] : e[k]).apply(e, a),
    ga = (e: Element, k: string): string | null => cm(e, 'getAttribute', k),
    sa = (e: Element, k: string, v: string | boolean | number) =>
      cm(e, 'setAttribute', k, '' + v),
    cl = (e: Element, s: string): Element | null => cm(e, 'closest', s),
    on = (e: Element, t: string, f: (e: Event) => unknown) =>
      cm(e, 'addEventListener', t, f, { signal }),
    vis = (e: Element) =>
      !(e as HTMLButtonElement).disabled &&
      ga(e, 'aria-disabled') != 'true' &&
      !(e.getClientRects && !e.getClientRects().length),
    // `h` keeps a list's selected tab that is hidden: it gives up the stop to a visible tab, and keeps it when the whole list is hidden
    track = (
      m: Map<Element | null, Element | 1>,
      h: Map<Element | null, Element>,
      l: Element | null,
      t: Element,
      sel: boolean,
    ) => {
      if (vis(t)) {
        if (sel) m.set(l, 1)
        else if (!m.has(l)) m.set(l, t)
      } else if (sel) h.set(l, t)
    },
    stop = (
      m: Map<Element | null, Element | 1>,
      h: Map<Element | null, Element>,
    ) => {
      m.forEach((t, l) => {
        if (t !== 1) sa(t, TI, 0)
        if (h.has(l)) sa(h.get(l)!, TI, -1)
      })
      h.forEach((t, l) => m.has(l) || sa(t, TI, 0))
    }
  // The one state write. It sets the holder's attribute, then makes every control of that holder (not of a nested holder of the same name)
  // say so: a toggle control its `aria-expanded`, a tab its `aria-selected` and whether it is the tab stop (the first visible enabled one when none is selected).
  const put = (d._P = (h, k, v) => {
    // the first visible enabled tab of each list, or `1` once the list has a visible selected one: with none, the first is the tab stop
    const lists = new Map<Element | null, Element | 1>(),
      hid = new Map<Element | null, Element>(),
      n = k.slice(O.length),
      sync = (t: Element) => {
        const e = ' ' + ga(t, A) + ' ',
          z = ' click:set:' + n + ':'
        if (cl(t, '[' + k + ']') != h) return
        if (e.includes(' click:toggle:' + n + ' '))
          sa(t, 'aria-expanded', v == 'on')
        if (ga(t, 'role') == 'tab' && e.includes(z)) {
          const x = e.includes(z + v + ' ')
          track(lists, hid, cl(t, TL), t, x)
          sa(t, 'aria-selected', x)
          sa(t, TI, vis(t) && x ? 0 : -1)
        }
      }
    sa(h, k, v)
    sync(h)
    cm(h, 'querySelectorAll', '[' + A + ']').forEach(sync)
    stop(lists, hid)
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
        if (h && v == 'toggle' && ev == 'click') {
          sa(el, 'aria-expanded', ga(h, k) == 'on')
          let m = esc.get(h)
          if (!m) esc.set(h, (m = {}))
          if ((g = m[k])) g.push(el)
          else {
            g = m[k] = [el, el]
            on(h, 'keydown', e => {
              if (
                (e as KeyboardEvent).key != 'Escape' ||
                e.defaultPrevented ||
                ga(h, k) != 'on'
              )
                return
              if (e.stopPropagation) e.stopPropagation()
              put(h, k, 'off')
              if ((e = g!.find(vis) as J)) cm(e, 'focus')
            })
          }
        }
        // arrow keys move along the tab list (it flips in a right-to-left one), Home and End go to its ends; a nested list is its own
        if (ev == 'click' && v == 'set' && ga(el, 'role') == 'tab') {
          const tl = cl(el, TL)
          if (tl) track(bootTabs, bootHid, tl, el, ga(el, TI) == '0')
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
  stop(bootTabs, bootHid)
}
