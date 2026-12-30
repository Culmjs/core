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
    call = (f: J, ...a: unknown[]) => {
      try {
        return f(...a)
      } catch {
        // an island's own error is its own
      }
    },
    json = (s: J) => call(JSON.parse, s),
    q = (s: string) => d.querySelectorAll(s),
    box = (e: Element) => {
      const r = e.getBoundingClientRect()
      return { w: r.width, h: r.height, x: r.left, y: r.top }
    },
    post = (f: J, o: object) =>
      call(() =>
        f.contentWindow.postMessage(Object.assign({ culm: 1 }, o), '*'),
      ),
    // a frame is told to start (`init`) once it has said hello and is near the screen
    wake = (f: J) => {
      if (!f._h || !f._v || f._i) return
      f._i = 1
      const c = json(f.getAttribute('data-f-c')) || {},
        b = box(f),
        s = q('.s-site')[0],
        k = /\bs-scheme-(dark|light)\b/.exec(
          (s && s.getAttribute('class')) as J,
        ),
        mm = w.matchMedia
      post(f, {
        t: 'init',
        settings: c.s,
        look:
          c.d &&
          (k ? k[1] < 'l' : mm && mm('(prefers-color-scheme:dark)').matches)
            ? c.d
            : c.l,
        size: { w: b.w, h: b.h },
      })
    },
    io = new w.IntersectionObserver(
      es =>
        es.forEach((e: J) => {
          const f = e.target
          if (f.getAttribute('data-f')) {
            f._v = e.isIntersecting
            return wake(f)
          }
          const s = all.get(f)
          if (!s) return
          if ((s.z.visible = e.isIntersecting) && s.t == 'visible') go(f, s)
          s.v.forEach((fn: J) => call(fn, s.z))
        }),
      { rootMargin: '200px' },
    ),
    ro = new w.ResizeObserver(es =>
      es.forEach((e: J) => {
        const f = e.target,
          s = all.get(f),
          b = box(f)
        if (f.getAttribute('data-f'))
          return f._i && post(f, { t: 'size', size: { w: b.w, h: b.h } })
        if (s && (b.w != s.z.w || b.h != s.z.h)) {
          Object.assign(s.z, b)
          s.r.forEach((f: J) => call(f, s.z))
        }
      }),
    ),
    go = (e: Element, s: J) => {
      if (s.f) return
      // what the element held, and the sign that the module was asked for
      s.f = [...e.childNodes]
      import(s.m)
        .then((m: J) => {
          if (!all.has(e)) return
          const c = (w as J).__culm,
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
          if (s.u) e.replaceChildren()
          // an async mount: a rejection is a failure too, and the function it resolves to is the cleanup
          if ((s.c = m.default(e, s.k, ctx)) && s.c.then)
            return s.c.then((f: J) => (all.has(e) ? (s.c = f) : call(f)))
        })
        .catch(() => {
          // the fallback stands for good: put back whole, and the height kept for the module is let go. A kept island (`u` false) mounts over its fallback, and a failure leaves what it holds as mount left it
          if (s.u) e.replaceChildren(...s.f)
          ;(e as J).style.minHeight = 0
        })
    },
    sweep = () => {
      const watch = (e: Element, s: J) => (
        all.set(e, s),
        io.observe(e),
        ro.observe(e)
      )
      all.forEach((s, e) => {
        if (e.isConnected) return
        all.delete(e)
        io.unobserve(e)
        ro.unobserve(e)
        if (s) call(s.c)
      })
      q('iframe[data-f]').forEach(f => all.has(f) || watch(f, 0))
      q('[data-i]').forEach(e => {
        if (all.has(e)) return
        const a = (n: string) => e.getAttribute('data-i-' + n),
          s: J = {
            m: a('m'),
            t: a('load'),
            s: (a('src') || '').split(' '),
            u: a('keep') == null,
            k: json(a('c')) || {},
            z: { visible: false },
            v: [],
            r: [],
          },
          run = () => go(e, s)
        watch(e, s)
        if (s.t == 'now') run()
        else if (s.t == 'idle') (w.requestIdleCallback || w.setTimeout)(run)
        else if (s.t == 'interact')
          ['pointerover', 'pointerdown', 'keydown', 'focusin'].forEach(t =>
            e.addEventListener(t, run, { once: true }),
          )
      })
    }
  // A frame's message counts only from the window of an iframe the page wrote, and only in one of two exact shapes. The island is the
  // iframe's own `data-f`, never anything the message says; a source is answered only if the page's grant table (`g` of `culm-live`) lists it for that island, and then at most once a second.
  w.addEventListener('message', (e: MessageEvent) => {
    const m = e.data,
      // sandboxed `srcdoc` frames always have the opaque origin `'null'`
      f: J =
        e.origin == 'null' &&
        m &&
        m.culm === 1 &&
        e.source &&
        [...q('iframe[data-f]')].find((x: J) => x.contentWindow === e.source)
    if (!f) return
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
      const g = json(((q('#culm-live')[0] || 0) as J).textContent),
        id0 = f.getAttribute('data-f'),
        l = g && g.g && Object.hasOwn(g.g, id0) && g.g[id0],
        c = (w as J).__culm,
        // a frame asks for a source again only a second after the last answer, and never while one is in flight (the rest are err)
        q0: J = f._q || (f._q = Object.create(null)),
        n = m.source,
        now = Date.now,
        err = () => post(f, { t: 'err', id: m.id })
      if (
        !f._i ||
        !c ||
        !Array.isArray(l) ||
        !l.includes(n) ||
        now() - q0[n] < 1e3
      )
        return err()
      q0[n] = 1 / 0
      c.load(n).then(
        (rows: unknown) => (
          (q0[n] = now()),
          post(f, { t: 'rows', id: m.id, rows })
        ),
        () => ((q0[n] = now()), err()),
      )
    }
  })
  new w.MutationObserver(sweep).observe(d.body, {
    childList: true,
    subtree: true,
  })
  sweep()
}
