type T = HTMLElement & { _t?: 1 }

/**
 * The pointer script. It ships as `(hostPointer)(document, window)` minified by `npm run gen:scripts`, as a file of its own
 * (`_culm/pointer.js`, with an integrity hash), on a page that has a container with `track` (written as `data-track`, `="page"` for
 * the whole page). On that container it writes, as custom properties on its inline style:
 * - `--px` and `--py`: the pointer's place across the box, 0 to 1;
 * - `--pdx` and `--pdy`: its offset from the middle, -1 to 1;
 * - `--pin`: 1 while the pointer is inside the box, 0 otherwise.
 * A container starts at rest (`--px` and `--py` 0.5, the rest 0).
 * With `track: true` it listens on the container, and when the pointer leaves, `--pin`, `--pdx` and `--pdy` go back to 0. With `"page"`
 * it listens on the whole page and clamps the numbers, so a block can turn towards a pointer outside it. A touch never writes them; nor
 * does a container out of view. Under `prefers-reduced-motion: reduce` it writes nothing, so a `follow` stands still and a `spotlight`
 * stays in the middle. A container is wired once, however often the script runs. Keep it plain: the minified text must stay within the
 * 1,500 byte budget.
 */
export function hostPointer(d: Document, w: Window & typeof globalThis): void {
  const q = w.matchMedia && w.matchMedia('(prefers-reduced-motion: reduce)')
  if (q && q.matches) return
  d.querySelectorAll<T>('[data-track]').forEach(el => {
    if (el._t) return
    el._t = 1
    let x = 0,
      y = 0,
      frame = 0,
      shown = true
    const page = el.getAttribute('data-track') == 'page',
      st = el.style,
      set = (k: string, v: number) =>
        st.setProperty(k, '' + Math.round(v * 1000) / 1000),
      c = (v: number, lo: number) => Math.min(1, Math.max(lo, v)),
      leave = () => {
        // a paint still queued would write the old place back after the pointer has left
        w.cancelAnimationFrame(frame)
        frame = 0
        set('--pin', 0)
        set('--pdx', 0)
        set('--pdy', 0)
      },
      paint = () => {
        frame = 0
        const r = el.getBoundingClientRect()
        if (!shown || !r.width || !r.height) return
        // a visitor who asks for less motion after the page opened
        if (q && q.matches) return leave()
        const px = (x - r.left) / r.width,
          py = (y - r.top) / r.height,
          inside = px >= 0 && px <= 1 && py >= 0 && py <= 1
        if (!page && !inside) return leave()
        set('--px', c(px, 0))
        set('--py', c(py, 0))
        set('--pdx', c(px * 2 - 1, -1))
        set('--pdy', c(py * 2 - 1, -1))
        set('--pin', inside ? 1 : 0)
      },
      home = page ? d.documentElement : el
    home.addEventListener(
      'pointermove',
      (e: PointerEvent) => {
        if (e.pointerType == 'touch') return
        x = e.clientX
        y = e.clientY
        if (!frame) frame = w.requestAnimationFrame(paint)
      },
      { passive: true },
    )
    home.addEventListener('pointerleave', leave, { passive: true })
    // each container holds its own values from the start, or a nested one would read those of the container around it
    set('--px', 0.5)
    set('--py', 0.5)
    leave()
    if (w.IntersectionObserver)
      new w.IntersectionObserver(es => {
        shown = es[es.length - 1].isIntersecting
      }).observe(el)
  })
}
