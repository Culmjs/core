// eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows are parsed JSON or an answer of a backend, read through own-property checks
type J = any

/**
 * What a page does with the rows of its lists. It ships as `(hostRows)(document, window)` minified by `npm run gen:scripts`, as a file of
 * its own (`_culm/rows.js`, with an integrity hash), only on a page that carries one of the `data-r-*` marks, and before the live script:
 * a row drawn before this one starts would never be dressed. It is not one of the scripts `appScripts` counts.
 * - `data-r` on a row: its data, or empty on a live row, which the live script keeps in memory (`_R`).
 * - `data-r-when`, `data-r-prop`, `data-r-tip`: the layers, the button settings and the tooltip a part takes from the row.
 * - `data-r-set`: the site values a click sets from the row.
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
    row = (e: Element): J => (e.closest('[data-r]') as J)?._R,
    each = (r: Element, s: string, f: (e: J) => void) => {
      if (r.matches(s)) f(r)
      r.querySelectorAll(s).forEach(f)
    },
    put = (e: Element, k: string, on: boolean, to = '') =>
      on ? e.setAttribute(k, to) : e.removeAttribute(k)

  /** The parts of a row that follow its data. */
  const dress = (r: Element, o: J) => {
    each(r, '[data-r-when]', e =>
      e.setAttribute(
        'data-row',
        js(e, 'data-r-when')
          .map((c: J, i: number) => (c && has(own(o, c[0]), c[1]) ? i : ''))
          .join(' '),
      ),
    )
    each(r, '[data-r-tip]', e => {
      const t = txt(own(o, ga(e, 'data-r-tip')!)).slice(0, 120)
      put(e, 'data-tip', !!t, t)
      put(e, 'aria-description', !!t, t)
    })
    each(r, '[data-r-prop]', e => {
      const p = js(e, 'data-r-prop')
      for (const k in p) {
        const v = own(o, p[k]) === true
        if (k == 'pressed') put(e, 'aria-pressed', true, '' + v)
        else if (k == 'current') put(e, 'aria-current', v, 'page')
        else put(e, k, v)
      }
    })
  }

  // before the button's own listeners: what the click then loads sends this row
  d.addEventListener(
    'click',
    e => {
      const b = (e.target as Element).closest('button')
      if (b)
        for (const [n, f] of js(b, 'data-r-set') || [])
          // a row with no such field empties the value: what it held is another row's
          (w as J).__culm?.set(n, txt(own(row(b), f)))
    },
    true,
  )
  new MutationObserver(ms =>
    ms.forEach(m =>
      m.addedNodes.forEach((x: J) => {
        // a live row, as the live script put it in
        if (x._R && ga(x, 'data-r') == '') dress(x, x._R)
      }),
    ),
  ).observe(d.documentElement, { childList: true, subtree: true })
}
