// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the page, the window and each island's state are read through plain DOM calls
type J = any

/**
 * The shared script that mounts islands. It ships as `(hostIslands)(document, window)` minified by `npm run gen:scripts`, as a file of its own
 * (`_culm/islands.js`, with an integrity hash), on every page that draws an island. An island is an element with `data-i` (its name) and
 * `data-i-load`; its module is `data-i-m`, which the page also loads as a `<script type="module">` (the policy lists only hashes, and an
 * `import()` of a file the page has not loaded that way is refused). The module's default export is `mount(el, settings, ctx)`: the
 * children of `el` are the fallback, taken out before the call and put back if it throws, rejects or the module cannot load. With
 * `data-i-keep` they stay in for the call, and a throw or rejection leaves the element as `mount` left it. What `mount` returns,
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
    frames = new Set<Element>(),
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
    post = (f: J, o: object) =>
      f.contentWindow.postMessage(Object.assign({ culm: 1 }, o), '*'),
    // a frame is told to start (`init`) once it has said hello and is near the screen
    wake = (f: J) => {
      if (!f._h || !f._v || f._i) return
      f._i = 1
      const c = call(JSON.parse, f.getAttribute('data-f-c')) || {},
        b = box(f),
        site = d.querySelector && d.querySelector('.s-site'),
        cls = (site && site.getAttribute('class')) || '',
        dark =
          /\bs-scheme-dark\b/.test(cls) ||
          (!/\bs-scheme-light\b/.test(cls) &&
            !!(
              w.matchMedia &&
              w.matchMedia('(prefers-color-scheme:dark)').matches
            ))
      call(post, f, {
        t: 'init',
        settings: c.s,
        look: c.d && dark ? c.d : c.l,
        size: { w: b.w, h: b.h },
      })
    },
    io = new w.IntersectionObserver(
      es =>
        es.forEach((e: J) => {
          const f = e.target
          if (f.dataset.f) {
            f._v = e.isIntersecting
            return wake(f)
          }
          const s = all.get(f)
          if (!s) return
          s.z.visible = e.isIntersecting
          if (s.z.visible && s.t == 'visible') go(f, s)
          s.v.forEach((fn: J) => call(fn, s.z))
        }),
      { rootMargin: '200px' },
    ),
    ro = new w.ResizeObserver(es =>
      es.forEach((e: J) => {
        const f = e.target,
          s = all.get(f),
          b = box(f)
        if (f.dataset.f)
          return f._i && call(post, f, { t: 'size', size: { w: b.w, h: b.h } })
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
                c && n && s.s.includes(n)
                  ? c.load(n, send)
                  : Promise.reject(Error(n)),
              on: (t: string, f: J) => (t == 'size' ? s.r : s.v).push(f),
              size: Object.assign(s.z, box(e)),
            }
          // a kept island (`u` false) mounts over its fallback, and a failure leaves the element as mount left it
          const back = () => s.u && e.replaceChildren(...kids)
          if (s.u) e.replaceChildren()
          try {
            const r = m.default(e, s.k, ctx)
            s.c = r
            // an async mount: a rejection puts the fallback back (a kept island's is left as it is), and the function it resolves to is the cleanup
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
      frames.forEach(f => {
        if (f.isConnected) return
        frames.delete(f)
        io.unobserve(f)
        ro.unobserve(f)
      })
      d.querySelectorAll('iframe[data-f]').forEach(f => {
        if (frames.has(f)) return
        frames.add(f)
        io.observe(f)
        ro.observe(f)
      })
      d.querySelectorAll('[data-i]').forEach(e => {
        if (all.has(e)) return
        const a = (n: string) => e.getAttribute('data-i-' + n),
          s: J = {
            m: a('m'),
            t: a('load'),
            s: (a('src') || '').split(' '),
            u: a('keep') == null,
            k: call(JSON.parse, a('c') || '{}') || {},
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
  // A frame's message counts only from the window of an iframe the page wrote, and only in one of two exact shapes. The island is the
  // iframe's own `data-f`, never anything the message says; a source is answered only if the page's grant table (`g` of `culm-live`) lists it for that island, and then at most once a second.
  w.addEventListener('message', (e: MessageEvent) => {
    const m = e.data,
      f: J =
        e.source &&
        [...d.querySelectorAll('iframe[data-f]')].find(
          (x: J) => x.contentWindow === e.source,
        )
    // sandboxed `srcdoc` frames always have the opaque origin `'null'`
    if (!f || e.origin !== 'null' || !m || m.culm !== 1) return
    const k = Object.keys(m).sort().join()
    if (m.t == 'height' && k == 'culm,h,t' && typeof m.h == 'number') {
      f._h = 1
      const h = Math.min(m.h, +f.getAttribute('data-f-x'))
      if (h > +f.height) f.height = h
      wake(f)
    } else if (
      m.t == 'get' &&
      k == 'culm,id,source,t' &&
      typeof m.id == 'number' &&
      typeof m.source == 'string'
    ) {
      const g = call(
          JSON.parse,
          (d.getElementById('culm-live') || {}).textContent,
        ),
        id0 = f.getAttribute('data-f'),
        l = g && g.g && Object.hasOwn(g.g, id0) && g.g[id0],
        c = (w as J).__culm,
        // a frame asks for a source again only a second after the last answer, and never while one is in flight (the rest are err)
        q: J = f._q || (f._q = Object.create(null)),
        n = m.source,
        ok =
          f._i &&
          c &&
          Array.isArray(l) &&
          l.includes(n) &&
          Date.now() - (q[n] || 0) >= 1000,
        done = () => ok && (q[n] = Date.now())
      if (ok) q[n] = 1 / 0
      ;(ok ? c.load(n) : Promise.reject(0)).then(
        (rows: unknown) => (
          done(),
          call(post, f, { t: 'rows', id: m.id, rows })
        ),
        () => (done(), call(post, f, { t: 'err', id: m.id })),
      )
    }
  })
  new w.MutationObserver(sweep).observe(d.body, {
    childList: true,
    subtree: true,
  })
  sweep()
}
