// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the frame's module, its context and the messages it gets are plain values
type J = any

/**
 * The runtime of a framed island, the last thing in the one script of its frame document. It ships as `(hostFrame)(mount)` minified by
 * `npm run gen:scripts`, where `mount` is the module's default export (the compiler writes it as `var __m`) or 0. It is not a defence: the
 * module sits in the same script and can do whatever it likes with `parent.postMessage`; what holds is the sandbox, the frame's own policy
 * and the broker in the page. It is the convenience of a module: say hello until the page answers with `init` (a frame far from the screen is
 * not told yet), then call `mount(document.body, settings, ctx)`. `ctx` has `look`, `size`, `load(source)` (the rows of a source the island is
 * granted, a promise), `height(px)` (the page lets a frame grow, up to a cap) and `on('size', fn)`. It has no site value and no key.
 * Keep it plain: the minified text counts toward the 12,000 byte budget of the page's scripts.
 */
export function hostFrame(m: J, doc: Document): void {
  const q: Record<string, J[]> = Object.create(null),
    z: J[] = [],
    post = (o: object) => parent.postMessage(Object.assign({ culm: 1 }, o), '*')
  let n = 0,
    go = 0,
    ctx: J,
    wait = 100
  const hello = () => {
    if (go) return
    post({ t: 'height', h: 0 })
    wait = Math.min(wait * 2, 2000)
    setTimeout(hello, wait)
  }
  hello()
  addEventListener('message', (e: MessageEvent) => {
    const d = e.data
    if (e.source != parent || !d || d.culm !== 1) return
    if (d.t == 'init' && !go) {
      go = 1
      ctx = {
        look: d.look,
        size: d.size,
        load: (source: string) =>
          new Promise((ok, no) => {
            q[++n] = [ok, no]
            post({ t: 'get', id: n, source })
          }),
        height: (h: number) => post({ t: 'height', h }),
        on: (t: string, f: J) => t == 'size' && z.push(f),
      }
      try {
        const r = m && m(doc.body, d.settings, ctx)
        if (r && r.catch) r.catch(() => 0)
      } catch {
        // a module's own error is its own
      }
    } else if (d.t == 'size' && go) {
      ctx.size = d.size
      z.forEach(f => f(d.size))
    } else if ((d.t == 'rows' || d.t == 'err') && q[d.id]) {
      q[d.id][d.t == 'rows' ? 0 : 1](d.rows)
      delete q[d.id]
    }
  })
}
