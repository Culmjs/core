import type { Binding, Region } from './gpuWorker.ts'

type Box = [number, number, number, number]
type Row = [HTMLElement, Binding, string?, number?, Box?, number?]
declare const WORKER_SOURCE: string
/** Set by scripts/gen-scripts.ts: true only in the copy that `culm check` runs, which writes on each region why it stays static. A visitor's copy holds none of it. */
declare const REFUSALS: boolean
let refusal: [reason: string, by: Element]

const { min, max } = Math
const box = (r: DOMRect): Box => [r.left, r.top, r.right, r.bottom]
const bounds = (e: Element) => box(e.getBoundingClientRect())
const cut = (
  a: Box,
  b: Box,
  c = a.map((v, i) => (i < 2 ? max : min)(v, b[i])) as Box,
) => c[0] < c[2] && c[1] < c[3] && c
/** Whether a property has the value it starts with. The last letter of the name tells who starts with `0px` (a width, a radius, an inset) and with `auto` (not `content-visibility`). */
const plain = (k: string, s: CSSStyleDeclaration) =>
  /:(none|normal|visible|rgba\(0, 0, 0, 0\))$|[hst]:0px$|y:1$|[entx]:auto$/.test(
    k + ':' + s[k as keyof CSSStyleDeclaration],
  )
const [composite, ancestor, stacked, shadow, paintedBg, bdr] =
  'mixBlendMode filter backdropFilter transform|opacity visibility contentVisibility willChange borderRadius translate scale rotate perspective clipPath maskImage contain offsetPath|isolation zIndex containerType|boxShadow textShadow|backgroundColor backgroundImage|borderWidth'
    .split('|')
    .map(
      spec => (s: CSSStyleDeclaration) =>
        spec.split(' ').some(k => !plain(k, s)),
    )
const order = (s: CSSStyleDeclaration) => s.position + ' ' + s.zIndex
const promoted = 'relative 1'

export function hostGpu(
  doc: Document & { culmGpu?: number },
  w: Window & typeof globalThis,
): void {
  const main = doc.querySelector('main')
  if (
    doc.culmGpu ||
    !(doc.culmGpu = 1) ||
    !main ||
    !w.OffscreenCanvas ||
    !w.WebGL2RenderingContext
  )
    return
  let dead: number | undefined
  const rows: Row[] = [],
    // when the shaders may start again after a rest; the next page waits for it too
    until = (v?: number) => {
      try {
        const s = localStorage,
          k = 'culm:slow'
        // more than an hour ahead: the clock was wrong when it was kept
        return +(v ? (s[k] = v) : s[k] < Date.now() + 36e5 && s[k])
      } catch {
        /* denied */
      }
    }
  const events = new AbortController()
  const on = (
    t: EventTarget | undefined,
    k = 'change',
    f: EventListener = wake,
  ) =>
    t &&
    t.addEventListener &&
    k.split(' ').map(n =>
      t.addEventListener(n, f, {
        signal: events.signal,
        capture: true,
      }),
    )
  try {
    const J = JSON.parse(
      doc.querySelector<HTMLScriptElement>('#culm-gpu')!.text,
    )
    for (const el of main.querySelectorAll<HTMLElement>('[data-gpu-run]')) {
      const { definition, settings } = J.regions[+el.dataset.culmGpu!],
        d = J.definitions[definition]
      rows.push([
        el,
        [
          d.source,
          settings,
          d.reviewed === true ? (d.builtin ? 2 : 1) : 0,
          (d.wasm || 0).bytesBase64,
        ],
      ])
    }
    if (!rows.length) return
    rows.map(r =>
      [w.IntersectionObserver, w.ResizeObserver].map(O =>
        new O(wake).observe(r[0]),
      ),
    )
  } catch {
    return
  }
  const motion = w.matchMedia('(prefers-reduced-motion)'),
    conn = (
      w.navigator as Navigator & {
        connection?: EventTarget & { saveData?: boolean }
      }
    ).connection,
    range = doc.createRange()
  const sample = ([l, t, r, b]: Box, x = 0.5, y = 0.5) =>
    doc.elementFromPoint(l + (r - l) * x, t + (b - t) * y)
  let raf = 0,
    pending = 0,
    time = 0,
    last = 0,
    scale = 0.25,
    streak = 0,
    rest = 5e3,
    start = until()!,
    point = [0, 0]
  let canvas: HTMLCanvasElement, worker: Worker
  // A stop throws away the slow climb of the limiter. One that has just come waits, so that no loop can make many of them in a second.
  const hide = (r: Row) => {
    if (r[0].hasAttribute('data-gpu-painted')) r[5] = Date.now() + 500
    r[0].toggleAttribute('data-gpu-painted', false)
    r[2] = ''
    return 1
  }
  function pause() {
    if (canvas) canvas.hidden = true
    rows.map(hide)
    last = streak = 0
  }
  // what is still to come, a frame, a timer or an observer, finds it dead and does nothing
  function stop() {
    if (dead || !(dead = 1)) return
    events.abort()
    pause()
    if (worker) {
      worker.terminate()
      canvas.remove()
    }
  }
  function wake() {
    if (doc.hidden) pause()
    else if (!raf && !dead) raf = requestAnimationFrame(frame)
  }
  /** Blocks that may change pixels of a drawing they do not hold: a blend, and a filter of what lies behind, other than a blur. */
  let mixers: Element[]
  const lens = (n: Element) => /[^r]\(/.test(getComputedStyle(n).backdropFilter)
  function backdrop(
    el: HTMLElement,
    vis: Box,
    clip: Box,
    builtin: boolean,
    live: boolean,
  ): [string, number[]] | undefined {
    const own = getComputedStyle(el)
    if (REFUSALS) refusal = ['border', el]
    if (bdr(own)) {
      if (!builtin) return
      ;['Left', 'Top', 'Right', 'Bottom'].map(
        (k, j) =>
          (clip[j] +=
            (j < 2 ? 1 : -1) *
            parseFloat(
              own[
                ('border' + k + 'Width') as keyof CSSStyleDeclaration
              ] as string,
            )),
      )
      if (!(vis = cut(vis, clip) as Box)) return
    }
    for (let n of mixers) {
      if (REFUSALS) refusal = ['blend', n]
      if (lens(n) && cut(vis, bounds(n))) return
      if (plain('mixBlendMode', getComputedStyle(n))) continue
      // A shadow, a child or a letter may paint far outside the box of a blend, and nothing tells where: only a layer that does not hold the region keeps it in. `display: contents` makes none, and is not visible.
      let holds: boolean
      do n = n.parentElement!
      while (
        !(holds = n.contains(el)) &&
        (plain('isolation', getComputedStyle(n)) || !n.checkVisibility())
      )
      if (holds) return
    }
    if (REFUSALS) refusal = ['covered', el]
    const F = [0.01, 0.5, 0.99]
    if (!F.some(px => F.some(py => sample(vis, px, py) === el))) return
    const color = own.backgroundColor
    let opaque: number | undefined
    const rgb =
      /^[bp]\w+-box$/.test(own.backgroundClip) &&
      /^rgb\(/.test(color) &&
      (opaque = 1) &&
      plain('backgroundImage', own) &&
      color.match(/\d+/g)
    const seed = rgb ? [...rgb.map(v => +v / 255), 1] : [0, 0, 0, 0]
    let sig = rgb ? color : own.background,
      inside = 1
    for (let n: Element | null = el, p: Element | null; n; n = p) {
      const s = getComputedStyle(n)
      if (REFUSALS) refusal = ['around', n]
      p = n.parentElement
      if (n !== el) {
        if (inside && !opaque) sig += ';' + s.background
        if (
          !plain('overflow', s) &&
          (bdr(s) || cut(vis, bounds(n)) + '' != (vis as unknown))
        )
          return
      }
      if (n === main) inside = 0
      if (
        composite(s) ||
        ancestor(s) ||
        (inside &&
          (stacked(s) ||
            /^(sticky|fixed)$/.test(s.position) ||
            (n !== el && paintedBg(s))))
      )
        return
      // what lies beside main (a sticky header) is painted over the canvas, which stays in main's own layer
      for (const peer of inside ? p!.children : [])
        if (peer !== n && peer !== canvas && cut(vis, bounds(peer))) {
          if (REFUSALS) refusal = ['over', peer]
          return
        }
    }
    if (builtin)
      for (const n of el.querySelectorAll('*')) {
        const s = getComputedStyle(n)
        n.toggleAttribute(
          'data-gpu-r',
          +s.zIndex > 1 && s.position !== 'static',
        )
      }
    const inScope = (n: Element) =>
      n === el || (builtin && n.querySelector('[data-gpu-r]'))
    const groups = new Map<Element, [Box, boolean, boolean]>(),
      kids: CSSStyleDeclaration[] = []
    let witness: boolean | undefined, node: Node | null
    const walk = doc.createNodeIterator(el, 5)
    while ((node = walk.nextNode())) {
      const text = node.nodeType > 1,
        n = text ? node.parentElement! : (node as HTMLElement)
      if (REFUSALS) refusal = ['inside', n]
      if (text) {
        if (!(node as Text).data.trim()) continue
        if (inScope(n)) return
      } else {
        const s = getComputedStyle(n),
          carrier = n !== el && inScope(n)
        if (
          composite(s) ||
          ((!builtin || n === el || carrier) && shadow(s)) ||
          s.display === 'contents' ||
          n.matches('canvas,video,iframe,object,embed') ||
          [':before', ':after'].some(
            p => !plain('content', getComputedStyle(n, p)),
          )
        )
          return
        if (n === el) continue
        const parent = n.parentElement!,
          lifted = builtin && n.hasAttribute('data-gpu-r')
        if (
          carrier &&
          (lifted ||
            ancestor(s) ||
            stacked(s) ||
            paintedBg(s) ||
            bdr(s) ||
            s.outlineStyle !== 'none')
        )
          return
        const direct = inScope(parent) && !carrier && !lifted
        if (direct) {
          if (!plain('inset', s)) return
          if (!live) kids.push(s)
          const nb = bounds(n)
          if (cut(nb, nb)) {
            const prev = groups.get(parent),
              hz = !prev || (prev[1] && nb[0] >= prev[0][2]),
              vt = !prev || (prev[2] && nb[1] >= prev[0][3])
            if (!hz && !vt) return
            groups.set(parent, [nb, hz, vt])
          }
        }
        if (
          !lifted &&
          (live && direct
            ? order(s) !== promoted
            : !/^(relative|static) auto$/.test(order(s)))
        )
          return
      }
      const kind = n.getAttribute('data-gpu-content')
      if (
        !witness &&
        (text ? kind : kind === '' && (n as HTMLImageElement).naturalWidth) &&
        n.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      ) {
        if (text) range.selectNodeContents(node)
        witness = (
          text ? [...range.getClientRects()].map(box) : [bounds(n)]
        ).some(r => {
          const cb = cut(vis, r)
          return cb && n.contains(sample(cb))
        })
      }
    }
    if (REFUSALS) refusal = ['content', el]
    if (!witness) return
    if (!live) {
      el.toggleAttribute('data-gpu-p', true)
      if (REFUSALS) refusal = ['inside', el]
      const ok = kids.every(s => order(s) === promoted)
      el.toggleAttribute('data-gpu-p', false)
      if (!ok) return
    }
    return [sig, seed]
  }
  function frame(now: number): unknown {
    raf = 0
    if (dead) return
    if (doc.hidden || motion.matches || (conn && conn.saveData)) return pause()
    try {
      const { clientWidth: W, clientHeight: H } = doc.documentElement
      const cap = 2048 / max(W, H, (4 * W * H) ** 0.5),
        disp = min(1, cap)
      const dw = (W * disp) | 0,
        dh = (H * disp) | 0,
        work = min(cap, scale * min(2, w.devicePixelRatio))
      const forms = [
          ...doc.querySelectorAll('form,form *,[form],input,select,textarea'),
        ].map(bounds),
        draws: Region[] = []
      mixers = [...doc.querySelectorAll('*')].filter(
        n =>
          (!plain('mixBlendMode', getComputedStyle(n)) &&
            n.checkVisibility()) ||
          lens(n),
      )
      let path = '',
        blocked = 0
      rows.map((row, i) => {
        if (row[3] || (Date.now() < max(start, row[5] || 0) && (blocked = 1)))
          return
        const [el, [, , mode]] = row,
          b = bounds(el),
          vis = cut(b, [0, 0, W, H]),
          live = el.hasAttribute('data-gpu-painted')
        if (!vis) return hide(row)
        const [x, y, R2, T] = [b[0], H - b[3], b[2], H - b[1]].map((v, k) =>
          (k < 2 ? Math.ceil : Math.floor)(v * (k % 2 ? dh / H : dw / W)),
        )
        const at = cut([x, y, R2, T], [0, 0, dw, dh])
        if (REFUSALS)
          refusal = [forms.some(f => cut(f, vis)) ? 'form' : 'size', el]
        const ok =
          !forms.some(f => cut(f, vis)) &&
          at &&
          backdrop(el, vis, b, mode === 2, live)
        if (REFUSALS) {
          if (ok) delete el.dataset.gpuRefused
          else
            el.dataset.gpuRefused =
              refusal[0] +
              ' ' +
              (refusal[1].closest<HTMLElement>('[data-id]')?.dataset.id ?? '')
        }
        // The limiter reads back the window's own pixels. So a scroll keeps the drawing while it uncovers none that this region did not draw last; else it starts again, as a resize does.
        const shape = W + ' ' + H
        if (
          !ok ||
          (live &&
            (row[2] !== shape || cut(row[4]!, at) + '' != (at as unknown)))
        )
          return (blocked = hide(row))
        const full = shape + at + ok[0],
          same = row[2] === full,
          show = live || (same && !pending)
        el.toggleAttribute('data-gpu-painted', show)
        row[2] = show ? shape : pending && !same ? '' : full
        if (show) path += `M${b[0]} ${b[1]}H${b[2]}V${b[3]}H${b[0]}Z`
        // kept while an answer is awaited too: what left the region then has shown something else, and must start again
        row[4] = at
        draws.push([x, y, R2 - x, T - y, i, ok[1], show])
      })
      if (!draws.length)
        return (
          pause(),
          blocked &&
            (raf = (setTimeout as typeof w.setTimeout)(
              () => ((raf = 0), wake()),
              500,
            ))
        )
      if (!pending) {
        const dt = last ? now - last : 0
        if (last) {
          // a slow frame among quick ones costs part of the way up, not all of it
          streak =
            dt > 25
              ? streak > 30
                ? streak - 30
                : min(0, streak) - 1
              : dt < 20
                ? max(0, streak) + 1
                : 0
          if (streak === 60 || streak === -8) {
            scale = min(1, scale * (streak < 0 ? 0.5 : 2))
            streak = 0
            if (scale < 0.125) {
              // Too slow at the lowest quality: rest, for longer each time, and try again.
              scale = 0.125
              until((start = Date.now() + (rest *= 2)))
              return (pause(), wake())
            }
          }
        }
        last = now
        time += min(33, dt) / 1000
        let surface: OffscreenCanvas | undefined
        if (!worker) {
          if (doc.body.querySelectorAll('*').length >= 2000) return stop()
          canvas = Object.assign(doc.createElement('canvas'), {
            className: 'culm-plane',
            ariaHidden: true,
            hidden: true,
          })
          surface = canvas.transferControlToOffscreen()
          const url = URL.createObjectURL(
            new Blob([WORKER_SOURCE], { type: 'text/javascript' }),
          )
          try {
            worker = new Worker(url)
          } finally {
            URL.revokeObjectURL(url)
          }
          worker.onerror = e => (e.preventDefault(), stop())
          worker.onmessage = e => {
            const d = e.data
            if (d !== 1) {
              if (!d.map) return stop()
              d.map((idx: number) => (hide(rows[idx]), (rows[idx][3] = 1)))
              if (rows.every(r => r[3])) stop()
              else wake()
            }
            clearTimeout(pending)
            pending = 0
          }
          main!.append(canvas)
        }
        // the second wait lets an answer that a busy page held up be read first
        pending = (setTimeout as typeof w.setTimeout)(
          () => (pending = (setTimeout as typeof w.setTimeout)(stop)),
          1500,
        )
        worker.postMessage(
          [
            (W * work) | 0,
            (H * work) | 0,
            draws,
            time,
            surface,
            surface && rows.map(r => r[1]),
            w.scrollY,
            ...point,
            dw,
            dh,
          ],
          surface ? [surface] : [],
        )
      }
      canvas.hidden = !path
      canvas.style.clipPath = `path('${path}')`
      wake()
    } catch {
      stop()
    }
  }
  on(w, 'scroll resize')
  on(w, 'pagehide', () => {
    stop()
    // the back button can bring this same page back
    w.addEventListener(
      'pageshow',
      () => {
        doc.culmGpu = 0
        hostGpu(doc, w)
      },
      { once: true },
    )
  })
  on(
    w,
    'pointermove',
    e => (point = [(e as PointerEvent).clientX, (e as PointerEvent).clientY]),
  )
  on(doc, 'visibilitychange')
  ;[motion, conn].map(t => on(t))
  wake()
}
