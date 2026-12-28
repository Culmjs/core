type E = HTMLElement & {
  _u?: 1
  _C?: number
  _l?: E
  _f?: number
  _m?: number
  _E?: E[]
  _D?: string
  _k?: number
  _b?: [E, string][]
  _e?: () => void
}

/**
 * The list tools: copy, progress, filter, more, turn and scheme (document/types.ts `TriggerDo`). It ships as `(hostTools)(document, window)`
 * minified by `npm run gen:scripts`, as a file of its own (`_culm/tools.js`, with an integrity hash), on a page that has a trigger using one of
 * them. It reads the same `data-s-on="<event>:<verb>:<arg>[:<value>]"` entries as the states script and ignores the verbs that are not its own.
 * Nothing is evaluated or written as HTML: words come from `textContent`.
 * - copy: a click puts the words of the node (or the page's address) on the clipboard, then shows the button's `data-s-done` words for two
 *   seconds; the button is a live region, so they are said too. A clipboard that is missing or refuses leaves the button as it was.
 * - progress: scrolling sizes this node's width to how far the reader is through the node (or the page's `main`).
 * - filter: a click shows only the rows of the list whose `data-s-tag` has the button's tag (a button with none shows all), and marks the chosen
 *   button `aria-pressed`; the address keeps `#tag=<word>` so a filtered view can be shared, and opens on it (and follows it when it changes).
 * - more: the list shows `data-s-chunk` rows at first; a click shows the next ones (after a short beat of its `data-s-busy` words, when it has
 *   them and the visitor has not asked for less motion); at the end the button says its `data-s-done` words and rests (`aria-disabled`).
 * - turn: with a `data-s-chunk` the list shows that many rows from one place and the button moves the place one row, wrapping round; without,
 *   the list is scrolled by one row and the arrow at an end of the strip is `aria-disabled`.
 * Filter, more and turn of one list share its state (`_D` the tag, `_k` the chunks shown, `_f` the place): `draw` is the only writer of which
 * rows show, so a filter keeps the chunk and the place of the rows it keeps, and a new filter starts again at the first chunk.
 * - scheme: a click makes the site light, dark or automatic (`s-scheme-<which>` on `.s-site`, and `color-scheme` on the root), or flips it, and
 *   remembers the choice in `localStorage` under `culm-scheme`, which the inline script of `schemeHost.ts` applies again before a page that has a scheme button paints.
 * A button's words are written into its `[data-s-label]` span, so an icon stays. Each trigger is wired once, however often the script runs.
 * Keep it plain: the minified text must stay within the 4,500 byte budget.
 */
export function hostTools(
  d: Document & { _B?: 1 },
  w: Window & typeof globalThis,
): void {
  const KEY = 'culm-scheme',
    q = w.matchMedia,
    rm = q && q('(prefers-reduced-motion: reduce)').matches,
    ga = (e: Element, k: string) => e.getAttribute(k) || '',
    tags = (e: Element) => ' ' + ga(e, 'data-s-tag') + ' ',
    at = (a: string) =>
      (a == 'page'
        ? d.querySelector('main') || d.body
        : d.getElementById(a)) as E | null,
    rows = (l: Element) => Array.from(l.children) as E[],
    // a row with its own display (a flex box) would ignore the hidden attribute, so the display is set as well
    sh = (r: E, b: boolean) => {
      r.hidden = b
      r.style.display = b ? 'none' : ''
    },
    // the words of a node with its line breaks, also when it is not shown: the breaks are <br>, turned into new lines on a copy
    words = (e: Element) => {
      const c = e.cloneNode(true) as Element
      c.querySelectorAll('br').forEach(x => x.replaceWith('\n'))
      return c.textContent || ''
    },
    label = (e: Element) => (e.querySelector('[data-s-label]') || e) as E,
    site = d.querySelector('.s-site'),
    store = (v: string) => {
      try {
        w.localStorage.setItem(KEY, v)
      } catch {
        /* storage blocked */
      }
    },
    paint = (c: string) => {
      if (!site) return
      site.className = site.className.replace(/s-scheme-\w+/, 's-scheme-' + c)
      d.documentElement.style.colorScheme = c == 'auto' ? 'light dark' : c
      // a button that names one of the three says whether it is the chosen one; a toggle names none
      d.querySelectorAll('[data-s-on*=":scheme:"]').forEach(e =>
        ga(e, 'data-s-on')
          .split(' ')
          .forEach(s => {
            const [, v, a] = s.split(':')
            if (v == 'scheme' && a != 'toggle')
              e.setAttribute('aria-pressed', (a == c) as unknown as string)
          }),
      )
    },
    lists = new Set<E>(),
    // `setAttribute` and `style` write a boolean and a number as text: the script leaves that to them, for its bytes count
    // the one writer of which rows of a list show: the rows with the filter's tag, from the place, as many as the chunks shown allow
    draw = (t: E) => {
      const all = rows(t),
        q = t._D || '',
        m = all.filter(r => !q || tags(r).includes(' ' + q + ' ')),
        n = +ga(t, 'data-s-chunk'),
        b = t._b!,
        k = b.some(x => x[1] != 'filter'),
        size = Math.min(m.length, n && k ? n * (t._k || 1) : m.length)
      // how many rows the filter keeps, for a turn to wrap round
      t._m = m.length
      // the rows that show, in the order they show: from the place, round the end of the matches when the window wraps
      const f = t._f || 0
      t._E = m.concat(m).slice(f, f + size)
      all.forEach(r => sh(r, true))
      t._E.forEach((r, i) => {
        sh(r, false)
        // the window that wraps round shows its rows in its own order
        r.style.order = (t._f ? i : '') as string
      })
      b.forEach(([e, v]) => {
        const l = label(e) as E & { _F?: string | null }
        if (l._F === undefined) l._F = l.textContent
        if (v == 'filter')
          e.setAttribute(
            'aria-pressed',
            (ga(e, 'data-s-tag') == q) as unknown as string,
          )
        if (v == 'more') {
          const rest = size < m.length
          if (rest) e.removeAttribute('aria-disabled')
          else e.setAttribute('aria-disabled', 'true')
          // only a button with words has a label span to write into, and a busy one keeps its busy words
          if (l != e && !ga(e, 'aria-busy'))
            l.textContent =
              !rest && ga(e, 'data-s-done') ? ga(e, 'data-s-done') : l._F
        }
        // a strip's arrows follow the rows that show; the end check is this list's only for its own turn entry (the button may page another)
        if (v == 'turn' && e._e) e._e()
      })
    },
    // a filter starts the list again (a strip at its start edge, 0 right to left too), and a page `more` still has on its way is dropped
    pick = (t: E, g: string) => {
      t._D = g
      t.scrollLeft = 0
      t._k = 1
      t._f = 0
      t._b!.forEach(b => {
        const e = b[0] as E
        // a button can page one list and filter another
        if (e._l == t) {
          w.clearTimeout(e._C)
          e.removeAttribute('aria-busy')
        }
      })
      draw(t)
    },
    // the address's tag, on the lists that have a filter button with it (or with none, for a cleared address)
    fromHash = () => {
      const x = w.location.hash,
        h = /^#tag=([a-z0-9-]*)$/.exec(x)
      // an address that points at a place on the page is not a filter
      if (x && !h) return
      const g = h ? h[1] : ''
      lists.forEach(t => {
        if (
          t._b!.some(x => x[1] == 'filter' && ga(x[0], 'data-s-tag') == g) &&
          t._D != g
        )
          pick(t, g)
      })
    }
  const list = Array.from(d.querySelectorAll<E>('[data-s-on]'))
  // the choice is already on the page (the inline scheme script ran before paint), so the buttons only learn from the class
  if (site && list.some(e => ga(e, 'data-s-on').includes(':scheme:')))
    paint(/s-scheme-(\w+)/.exec(site.className)![1])
  list.forEach(el => {
    if (el._u) return
    el._u = 1
    ga(el, 'data-s-on')
      .split(' ')
      .forEach(s => {
        const [ev, v, a, b] = s.split(':'),
          t = at(a),
          by = +b || 1
        if (v == 'scheme')
          return el.addEventListener('click', () => {
            let c = a
            if (c == 'toggle')
              c =
                /s-scheme-dark/.test(site ? site.className : '') ||
                (/s-scheme-auto/.test(site ? site.className : '') &&
                  q &&
                  q('(prefers-color-scheme: dark)').matches)
                  ? 'light'
                  : 'dark'
            paint(c)
            store(c)
          })
        if (!t && a != 'address') return
        if (ev == 'click' && v == 'copy') {
          const l = label(el),
            was = l.textContent,
            x = ga(el, 'data-s-done')
          let timer: number | undefined
          el.setAttribute('aria-live', 'polite')
          el.addEventListener('click', () => {
            const c = w.navigator.clipboard
            // the words with their line breaks; a button with no done words still copies, it just says nothing
            if (c)
              c.writeText(a == 'address' ? w.location.href : words(t!)).then(
                () => {
                  if (!x) return
                  l.textContent = x
                  w.clearTimeout(timer)
                  timer = w.setTimeout(() => {
                    l.textContent = was
                  }, 2000)
                },
                () => {},
              )
          })
        } else if (ev == 'scroll' && v == 'progress') {
          const f = () => {
            const r = t!.getBoundingClientRect(),
              room = r.height - w.innerHeight
            el.style.width =
              Math.max(
                0,
                Math.min(1, room > 0 ? -r.top / room : r.top < 0 ? 1 : 0),
              ) *
                100 +
              '%'
          }
          w.addEventListener('scroll', f, { passive: true })
          f()
        } else if ((v == 'filter' || v == 'more' || v == 'turn') && t) {
          if (!t._b) {
            t._b = []
            lists.add(t)
          }
          t._b.push([el, v])
          if (v == 'filter')
            el.addEventListener('click', () => {
              const g = ga(el, 'data-s-tag')
              pick(t, g)
              // the entry keeps what other scripts wrote in it (the fields a visitor changed)
              w.history.replaceState(
                w.history.state,
                '',
                g ? '#tag=' + g : w.location.pathname + w.location.search,
              )
            })
          else if (v == 'more') {
            const l = label(el),
              busy = ga(el, 'data-s-busy')
            el.addEventListener('click', () => {
              if (ga(el, 'aria-disabled') || ga(el, 'aria-busy')) return
              const go = () => {
                const was = t._E!
                t._k = (t._k || 1) + 1
                // the busy words end here, so that draw writes the label back
                el.removeAttribute('aria-busy')
                draw(t)
                // the keyboard follows the first new row as it shows (a window that wraps round shows its rows in its own order), and the
                // button stays where it is so focus is never lost when it rests
                const next = t._E!.find(r => !was.includes(r))
                if (next) {
                  next.tabIndex = -1
                  next.focus()
                }
              }
              // a short beat of the busy words (none for a reader who asked for less motion), so the button says something is coming
              if (busy && !rm) {
                el.setAttribute('aria-busy', 'true')
                l.textContent = busy
                el._l = t
                el._C = w.setTimeout(go, 400)
              } else go()
            })
          } else {
            // a list with a chunk shows that many rows from one place and the button moves the place; any other list is scrolled by one row
            el.addEventListener('click', () => {
              if (+ga(t, 'data-s-chunk')) {
                const k = t._m!
                // no row matches: there is no place to move
                if (!k) return
                t._f = ((((t._f || 0) + by) % k) + k) % k
                draw(t)
              } else {
                // by the first row that shows (a hidden row has no width) and the gap the strip has
                const f = rows(t).find(x => !x.hidden),
                  s = w.getComputedStyle(t)
                if (f)
                  t.scrollBy({
                    left:
                      (s.direction == 'rtl' ? -1 : 1) *
                      by *
                      (f.offsetWidth + (parseFloat(s.columnGap) || 0)),
                    behavior: rm ? 'auto' : 'smooth',
                  })
              }
            })
          }
          // a strip that scrolls has two ends: the arrow that cannot go further says so; right to left, scrollLeft counts down from 0.
          // The check runs again on resize and when a picture loads.
          if (v == 'turn' && !+ga(t, 'data-s-chunk')) {
            const end = () => {
              const x = Math.abs(t.scrollLeft)
              if (by < 0 ? x <= 2 : x >= t.scrollWidth - t.clientWidth - 2)
                el.setAttribute('aria-disabled', 'true')
              else el.removeAttribute('aria-disabled')
            }
            el._e = end
            t.addEventListener('scroll', end, { passive: true })
            t.addEventListener('load', end, true)
            w.addEventListener('resize', end)
            if (w.ResizeObserver) new w.ResizeObserver(end).observe(t)
            end()
          }
        }
      })
  })
  fromHash()
  lists.forEach(draw)
  // once per document, however often the script runs
  if (!d._B) {
    d._B = 1
    w.addEventListener('hashchange', fromHash)
  }
}
