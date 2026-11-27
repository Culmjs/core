// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the page, the window and each island's state are read through plain DOM calls
type J = any

/**
 * The shared script that mounts islands. It ships as `(hostIslands)(document, window)` minified by `npm run gen:scripts`, as a file of its own
 * (`_culm/islands.js`, with an integrity hash), on every page that draws an island. An island is an element with `data-i` (its name) and
 * `data-i-load`; its module is `data-i-m`, which the page also loads as a `<script type="module">` (the policy lists only hashes, and an
 * `import()` of a file the page has not loaded that way is refused). The module's default export is `mount(el, settings, ctx)`: the
 * children of `el` are the fallback, taken out before the call and put back if it throws, rejects or the module cannot load. What `mount` returns,
 * or the promise of an async `mount` resolves to, if a function, runs once the element has left the document.
 *
 * One `IntersectionObserver` (for `visible`, and `ctx.visible`), one `ResizeObserver` (for `ctx.on('size')`) and one `MutationObserver`
 * serve every island. The `MutationObserver` is how it learns of a change of page in place: an island that is no longer in the document is
 * dropped (its cleanup runs), one that is new is mounted by its timing. A kept island is moved, so it stays in the document and is left alone.
 * `ctx.size` is the one object the island holds, updated in place; x and y are as of the last change of size (no scroll tracking).
 * Keep it plain: the minified text must stay within the 3,500 byte budget.
 */
export function hostIslands(d: Document, w: Window & typeof globalThis): void {
  const all = new Map<Element, J>(),
    call = (f: J, ...a: unknown[]) => {
      try {
        return f(...a)
      } catch {
        // an island's own error is its own
      }
    },
    box = (e: Element) => {
      const r = e.getBoundingClientRect()
      return { w: r.width, h: r.height, x: r.left, y: r.top }
    },
    io = new w.IntersectionObserver(
      es =>
        es.forEach((e: J) => {
          const s = all.get(e.target)
          if (!s) return
          s.z.visible = e.isIntersecting
          if (s.z.visible && s.t == 'visible') go(e.target, s)
          s.v.forEach((f: J) => call(f, s.z))
        }),
      { rootMargin: '200px' },
    ),
    ro = new w.ResizeObserver(es =>
      es.forEach((e: J) => {
        const s = all.get(e.target),
          b = box(e.target)
        if (s && (b.w != s.z.w || b.h != s.z.h)) {
          Object.assign(s.z, b)
          s.r.forEach((f: J) => call(f, s.z))
        }
      }),
    ),
    go = (e: Element, s: J) => {
      if (s.on) return
      s.on = 1
      import(s.m)
        .then((m: J) => {
          if (!all.has(e)) return
          const kids = [...e.childNodes],
            c = (w as J).__culm,
            ctx = {
              get: (n: string) => c && c.get(n),
              set: (n: string, v: unknown) => c && c.set(n, v),
              load: (n: string, send: unknown) =>
                c && s.s.includes(n)
                  ? c.load(n, send)
                  : Promise.reject(new Error(n)),
              on: (t: string, f: J) => (t == 'size' ? s.r : s.v).push(f),
              size: Object.assign(s.z, box(e)),
            }
          const back = () => {
            e.textContent = ''
            e.append(...kids)
          }
          e.textContent = ''
          try {
            const r = m.default(e, s.k, ctx)
            s.c = r
            // an async mount: a rejection puts the fallback back, and the function it resolves to is the cleanup
            if (r && r.then)
              r.then((f: J) => (all.has(e) ? (s.c = f) : call(f)), back)
          } catch {
            back()
          }
        })
        .catch(() => 0)
    },
    sweep = () => {
      all.forEach((s, e) => {
        if (e.isConnected) return
        all.delete(e)
        io.unobserve(e)
        ro.unobserve(e)
        if (typeof s.c == 'function') call(s.c)
      })
      d.querySelectorAll('[data-i]').forEach(e => {
        if (all.has(e)) return
        const a = (n: string) => e.getAttribute(n),
          s: J = {
            m: a('data-i-m'),
            t: a('data-i-load'),
            s: (a('data-i-src') || '').split(' '),
            k: call(JSON.parse, a('data-i-c') || '{}') || {},
            z: { visible: false },
            v: [],
            r: [],
          }
        all.set(e, s)
        io.observe(e)
        ro.observe(e)
        if (s.t == 'now') go(e, s)
        else if (s.t == 'idle')
          (w.requestIdleCallback || w.setTimeout)(() => go(e, s))
        else if (s.t == 'interact')
          ['pointerover', 'pointerdown', 'keydown', 'focusin'].forEach(t =>
            e.addEventListener(t, () => go(e, s), { once: true }),
          )
      })
    }
  new w.MutationObserver(sweep).observe(d.body, {
    childList: true,
    subtree: true,
  })
  sweep()
}
