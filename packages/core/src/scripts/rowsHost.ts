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

  // the buttons under `r` that open a sheet
  const wire = (r: Element) =>
    each(r, '[data-r-open]', e => {
      const c = js(e, 'data-r-open')
      for (const k in c) e.setAttribute(k, c[k])
    })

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
