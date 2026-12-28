import { d, each, ga, label, w } from './toolsShared.ts'

type E = HTMLElement & {
  _C?: ReturnType<typeof setTimeout>
  _l?: E
  _f?: number
  _m?: number
  _E?: E[]
  _D?: string
  _k?: number
  _b?: [E, string][]
  _e?: () => void
  _N?: boolean
}

/*
 * The list tools: filter, more and turn (document/types.ts `TriggerDo`). `npm run gen:scripts` writes them as `_culm/list-tools.js`, and with
 * the page tools (pageHost.ts) as `_culm/tools.js`; a page loads the one file that holds what it uses, with an integrity hash. They read the
 * same `data-s-on="<event>:<verb>:<arg>[:<value>]"` entries as the states script and ignore the verbs that are not their own.
 * Nothing is evaluated or written as HTML: words come from `textContent`.
 * - filter: a click shows only the rows of the list whose `data-s-tag` has the button's tag (a button with none shows all), and marks the chosen
 *   button `aria-pressed`; the address keeps `#tag=<word>` so a filtered view can be shared, and opens on it (and follows it when it changes).
 * - more: the list shows `data-s-chunk` rows at first; a click shows the next ones (after a short beat of its `data-s-busy` words, when it has
 *   them and the visitor has not asked for less motion); at the end the button says its `data-s-done` words and rests (`aria-disabled`).
 * - turn: with a `data-s-chunk` the list shows that many rows from one place and the button moves the place one row, wrapping round (a table goes from its last full window to its first); without,
 *   the list is scrolled by one row and the arrow at an end of the strip is `aria-disabled`.
 * Filter, more and turn of one list share its state (`_D` the tag, `_k` the chunks shown, `_f` the place): `draw` is the only writer of which
 * rows show, so a filter keeps the chunk and the place of the rows it keeps, and a new filter starts again at the first chunk.
 * A button's words are written into its `[data-s-label]` span, so an icon stays. A swap (`culm:nav`) runs `run` again: each trigger is wired
 * once, and the listeners on the window and the document are added once.
 */
const rm = matchMedia('(prefers-reduced-motion: reduce)').matches,
  rows = (l: Element) => [...l.children] as E[],
  // a row with its own display (a flex box) would ignore the hidden attribute, so the display is set as well
  sh = (r: E, b: boolean) => {
    r.hidden = b
    r.style.display = b ? 'none' : ''
  },
  off = (e: E, b: boolean) =>
    b
      ? e.setAttribute('aria-disabled', 'true')
      : e.removeAttribute('aria-disabled'),
  lists = new Set<E>(),
  // the one writer of which rows of a list show: the rows with the filter's tag, from the place, as many as the chunks shown allow
  draw = (t: E) => {
    const all = rows(t),
      q = t._D || '',
      // the rows script says which rows its own filters leave out
      m = all.filter(r => !r._N && (!q || ga(r, 'tag').split(' ').includes(q))),
      n = +ga(t, 'chunk'),
      b = t._b!,
      k = b.some(x => x[1] != 'filter'),
      size = Math.min(m.length, n && k ? n * (t._k || 1) : m.length)
    // how many places a turn goes round: one for each row the filter keeps; a row of a table takes no `order`, so there the last place is the last full window
    t._m = m.length - (t.tagName == 'TBODY' ? size - 1 : 0)
    // the rows that show, in the order they show: from the place, round the end of the matches when the window wraps
    const f = (t._f = Math.max(0, Math.min(t._f || 0, t._m - 1)))
    t._E = m.concat(m).slice(f, f + size)
    all.forEach(r => sh(r, true))
    t._E.forEach((r, i) => {
      sh(r, false)
      // the window that wraps round shows its rows in its own order
      r.style.order = f ? '' + i : ''
    })
    b.forEach(([e, v]) => {
      const l = label(e) as E & { _F?: string | null }
      if (l._F === undefined) l._F = l.textContent
      if (v == 'filter')
        e.setAttribute('aria-pressed', (ga(e, 'tag') == q) as never)
      if (v == 'more') {
        const rest = size < m.length
        off(e, !rest)
        // only a button with words has a label span to write into, and a busy one keeps its busy words
        if (l != e && !e.hasAttribute('aria-busy'))
          l.textContent = (rest ? '' : ga(e, 'done')) || l._F!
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
        clearTimeout(e._C)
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
        t._b!.some(x => x[1] == 'filter' && ga(x[0], 'tag') == g) &&
        t._D != g
      )
        pick(t, g)
    })
  }
const run = () => {
  // the lists of a page that a swap took away
  lists.forEach(t => t.isConnected || lists.delete(t))
  each<E>('_u', (el, v, a, b, fresh) => {
    const t = d.getElementById(a) as E | null,
      by = +b || 1
    if (fresh && (v == 'filter' || v == 'more' || v == 'turn') && t) {
      if (!t._b) {
        t._b = []
        lists.add(t)
      }
      t._b.push([el, v])
      if (v == 'filter')
        el.addEventListener('click', () => {
          const g = ga(el, 'tag')
          pick(t, g)
          // the entry keeps what other scripts wrote in it (the fields a visitor changed)
          history.replaceState(
            history.state,
            '',
            g ? '#tag=' + g : w.location.pathname + w.location.search,
          )
        })
      else if (v == 'more') {
        const l = label(el),
          busy = ga(el, 'busy')
        el.addEventListener('click', () => {
          if (el.hasAttribute('aria-disabled') || el.hasAttribute('aria-busy'))
            return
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
            el._C = setTimeout(go, 400)
          } else go()
        })
      } else {
        // a list with a chunk shows that many rows from one place and the button moves the place; any other list is scrolled by one row
        el.addEventListener('click', () => {
          if (+ga(t, 'chunk')) {
            const k = t._m!
            // no row matches: there is no place to move
            if (!k) return
            t._f = (t._f! + by + k) % k
            draw(t)
          } else {
            // by the first row that shows (a hidden row has no width) and the gap the strip has
            const f = rows(t).find(x => !x.hidden),
              s = getComputedStyle(t)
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
      if (v == 'turn' && !+ga(t, 'chunk')) {
        const end = () => {
          const x = Math.abs(t.scrollLeft)
          off(el, by < 0 ? x <= 2 : x >= t.scrollWidth - t.clientWidth - 2)
        }
        el._e = end
        t.addEventListener('scroll', end, { passive: true })
        t.addEventListener('load', end, true)
        new ResizeObserver(end).observe(t)
        end()
      }
    }
  })
  fromHash()
  lists.forEach(draw)
}
// what the rows script has a new filter or order drawn with, so that this stays the one writer of a list these tools work on
;(d as unknown as { _V: typeof pick })._V = pick
run()
w.addEventListener('hashchange', fromHash)
w.addEventListener('resize', () =>
  lists.forEach(t => t._b!.forEach(([e]) => e._e && e._e())),
)
d.addEventListener('culm:nav', run)
