type E = HTMLElement & { _u?: 1; _f?: number }

/**
 * The list tools: copy, progress, filter, more, turn and scheme (document/types.ts `TriggerDo`). It ships as `(hostTools)(document, window)`
 * minified by `npm run gen:scripts`, as a file of its own (`_culm/tools.js`, with an integrity hash), on a page that has a trigger using one of
 * them. It reads the same `data-s-on="<event>:<verb>:<arg>[:<value>]"` entries as the states script and ignores the verbs that are not its own.
 * Nothing is evaluated or written as HTML: words come from `textContent`.
 * - copy: a click puts the words of the node (or the page's address) on the clipboard, then shows the button's `data-s-done` words for two
 *   seconds; the button is a live region, so they are said too. A clipboard that is missing or refuses leaves the button as it was.
 * - progress: scrolling sizes this node's width to how far the reader is through the node (or the page's `main`).
 * - filter: a click shows only the rows of the list whose `data-s-tag` has the button's tag (a button with none shows all); the address keeps
 *   `#tag=<word>` so a filtered view can be shared, and opens on it.
 * - more: the list shows `data-s-chunk` rows at first; a click shows the next ones (after a short beat of its `data-s-busy` words, when it has
 *   them and the visitor has not asked for less motion); at the end the button says its `data-s-done` words and rests (`aria-disabled`).
 * - turn: with a `data-s-chunk` the list shows that many rows from one place and the button moves the place one row, wrapping round; without,
 *   the list is scrolled by one row and the arrow at an end of the strip is `aria-disabled`.
 * - scheme: a click makes the site light, dark or automatic (`s-scheme-<which>` on `.s-site`, and `color-scheme` on the root), or flips it, and
 *   remembers the choice in `localStorage` under `culm-scheme`, which the script applies again when a page that has a scheme button opens.
 * A button's words are written into its `[data-s-label]` span, so an icon stays. Each trigger is wired once, however often the script runs.
 * Keep it plain: the minified text must stay within the 4,500 byte budget.
 */
export function hostTools(d: Document, w: Window & typeof globalThis): void {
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
    hash = /^#tag=([a-z0-9-]*)$/.exec(w.location.hash),
    site = d.querySelector('.s-site'),
    store = (v?: string) => {
      try {
        if (v) w.localStorage.setItem(KEY, v)
        return w.localStorage.getItem(KEY)
      } catch {
        /* storage blocked */
      }
    },
    paint = (c: string) => {
      if (!site) return
      site.className = site.className.replace(/s-scheme-\w+/, 's-scheme-' + c)
      d.documentElement.style.colorScheme = c == 'auto' ? 'light dark' : c
    }
  const list = Array.from(d.querySelectorAll<E>('[data-s-on]'))
  if (site && list.some(e => ga(e, 'data-s-on').includes(':scheme:'))) {
    const v = store()
    paint(
      v == 'light' || v == 'dark' || v == 'auto'
        ? v
        : /s-scheme-(\w+)/.exec(site.className)![1],
    )
  }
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
        } else if (v == 'filter' && t) {
          const go = () => {
            const g = ga(el, 'data-s-tag')
            rows(t).forEach(r => {
              sh(r, !!g && !tags(r).includes(' ' + g + ' '))
            })
            w.history.replaceState(
              null,
              '',
              g ? '#tag=' + g : w.location.pathname + w.location.search,
            )
          }
          el.addEventListener('click', go)
          if (hash && hash[1] == ga(el, 'data-s-tag')) go()
        } else if (v == 'more' && t) {
          const n = +ga(t, 'data-s-chunk') || 3,
            left = () => rows(t).filter(r => r.hidden),
            l = label(el),
            was = l.textContent,
            busy = ga(el, 'data-s-busy'),
            done = ga(el, 'data-s-done'),
            end = () => {
              if (left().length) return
              el.setAttribute('aria-disabled', 'true')
              if (done) l.textContent = done
            }
          rows(t).forEach((r, i) => {
            sh(r, i >= n)
          })
          el.addEventListener('click', () => {
            if (ga(el, 'aria-disabled') || ga(el, 'aria-busy')) return
            const next = left().slice(0, n),
              go = () => {
                next.forEach(r => {
                  sh(r, false)
                })
                // the keyboard follows the new rows, and the button stays where it is so focus is never lost when it rests
                if (next[0]) {
                  next[0].tabIndex = -1
                  next[0].focus()
                }
                el.removeAttribute('aria-busy')
                if (busy) l.textContent = was
                end()
              }
            // a short beat of the busy words (none for a reader who asked for less motion), so the button says something is coming
            if (busy && !rm) {
              el.setAttribute('aria-busy', 'true')
              l.textContent = busy
              w.setTimeout(go, 400)
            } else go()
          })
          end()
        } else if (v == 'turn' && t) {
          // a list with a chunk shows that many rows from one place and the button moves the place; any other list is scrolled by one row
          const r = rows(t),
            n = +ga(t, 'data-s-chunk'),
            show = (f: number) => {
              t._f = f
              r.forEach((x, i) => {
                sh(x, (i - f + r.length) % r.length >= n)
              })
            }
          if (n && t._f == null) show(0)
          el.addEventListener('click', () => {
            if (n) show((t._f! + by + r.length) % r.length)
            else if (r[0])
              t.scrollBy({
                left:
                  (w.getComputedStyle(t).direction == 'rtl' ? -1 : 1) *
                  by *
                  (r[0].offsetWidth + 16),
                behavior: rm ? 'auto' : 'smooth',
              })
          })
          // a strip that scrolls has two ends: the arrow that cannot go further says so; right to left, scrollLeft counts down from 0.
          // The check runs again on resize and when a picture loads.
          if (!n) {
            const end = () => {
              const x = Math.abs(t.scrollLeft)
              if (by < 0 ? x <= 2 : x >= t.scrollWidth - t.clientWidth - 2)
                el.setAttribute('aria-disabled', 'true')
              else el.removeAttribute('aria-disabled')
            }
            t.addEventListener('scroll', end, { passive: true })
            t.addEventListener('load', end, true)
            w.addEventListener('resize', end)
            if (w.ResizeObserver) new w.ResizeObserver(end).observe(t)
            end()
          }
        }
      })
  })
}
