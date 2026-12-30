import type { Binding, Region } from './gpuWorker.ts'

/** The region, its binding, the canvas while it shows a drawing, whether its shader failed, whether an answer is due that may be shown, and the background its first drawing starts from. */
type Row = [HTMLElement, Binding, HTMLCanvasElement?, number?, number?, string?]
declare const WORKER_SOURCE: string
/** Set by scripts/gen-scripts.ts: true only in the copy that `culm check` runs, which writes on each region why it stays static. A visitor's copy holds none of it. */
declare const REFUSALS: boolean

const { min, max, floor, log2 } = Math

/**
 * Each region holds a canvas of its own, behind its content, so the browser scrolls, clips, pins and turns the drawing with the region. The worker keeps what each region showed last and changes it by one code at most (gpuLimiter.ts).
 */
export function hostGpu(
  doc: Document & { culmGpu?: number },
  w: Window & typeof globalThis,
): void {
  if (
    doc.culmGpu ||
    !(doc.culmGpu = 1) ||
    !w.OffscreenCanvas ||
    !Worker ||
    !w.WebGL2RenderingContext
  )
    return
  let obs: (IntersectionObserver | ResizeObserver)[], dead: number | undefined
  const rows: Row[] = [],
    // when the shaders may start again after a rest; the next page waits for it too. After a stop it is later in this page only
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
  const events = new AbortController(),
    signal = events.signal
  const on = (
    t: EventTarget | undefined,
    k = 'change',
    f: EventListener = wake,
    capture?: boolean | number,
  ) =>
    t &&
    t.addEventListener &&
    k
      .split(' ')
      .map(n => t.addEventListener(n, f, { signal, capture: !!capture }))
  try {
    const J = JSON.parse(
      doc.querySelector<HTMLScriptElement>('#culm-gpu')!.text,
    )
    for (const el of doc.querySelectorAll<HTMLElement>('[data-gpu-run]')) {
      const reg = J.regions[+el.dataset.culmGpu!],
        d = reg && J.definitions[reg.definition],
        s = reg && reg.settings
      if (!d || !s) continue
      rows.push([
        el,
        [
          d.source,
          s,
          d.reviewed === true ? (d.builtin ? 2 : 1) : 0,
          (d.wasm || 0).bytesBase64,
        ],
      ])
    }
    if (!rows.length) return
    obs = [w.IntersectionObserver, w.ResizeObserver].map(O => {
      const ob = new O(wake)
      rows.map(r => ob.observe(r[0]))
      return ob
    })
  } catch {
    return
  }
  const motion = w.matchMedia('(prefers-reduced-motion: reduce)'),
    conn = (
      w.navigator as Navigator & {
        connection?: EventTarget & { saveData?: boolean }
      }
    ).connection
  let raf = 0,
    pending = 0,
    time = 0,
    last = 0,
    scale = 0.25,
    streak = 0,
    rest = 5e3,
    most = 2,
    // 0 where the browser denies its storage
    start = until() || 0,
    // whether a region is drawn at the screen's own pixels, two for each CSS pixel at most; not after a rest
    fine = !start,
    point: number[] | undefined,
    worker: Worker
  const drop = (r: Row) => {
    // A stop gives up what the slow climb gained, so it may be a large change. No region starts within half a second of one, and those that draw stop together: that leaves two stops a second at any point, also where regions take turns or pass over one another.
    if (r[2]) {
      r[2].remove()
      start = max(start, Date.now() + 500)
    }
    r[2] = undefined
    // an answer on its way was drawn from what it showed before: shown now, it would come back at once
    r[4] = 0
    r[0].toggleAttribute('data-gpu-painted', false)
  }
  function pause() {
    rows.map(drop)
    last = streak = 0
  }
  function stop() {
    if (dead || !(dead = 1)) return
    events.abort()
    pause()
    if (worker) worker.terminate()
    clearTimeout(pending)
    obs.map(o => o.disconnect())
    if (raf < 0) clearTimeout(-raf)
    else cancelAnimationFrame(raf)
  }
  function wake() {
    if (doc.hidden) last = streak = 0
    else if (!raf && !dead) raf = requestAnimationFrame(frame)
  }
  /** The limiter bounds the drawing's own pixels. A blend or a filter over them could make more of a step than it is; a blur only averages. */
  const odd = (v?: string) => v && !/^(none|blur\([^)]*\))$/.test(v)
  /** Each with whether it changes what lies under its box, and for a blend the layer it stays in. */
  let mixers: [Element, unknown, (Node | null)?][] = []
  function mix() {
    mixers = []
    for (const n of doc.querySelectorAll('*')) {
      const s = getComputedStyle(n),
        under = odd(s.backdropFilter)
      // A shadow, a child or a letter may paint far outside the box of a blend, and nothing tells where: it can reach all of the layer it is in.
      let layer: Node | null | undefined
      if (s.mixBlendMode !== 'normal' && n.checkVisibility()) {
        layer = n
        // an open popover or modal dialog, also one that still fades out as it closes, is painted above the page, out of every layer around it
        do
          layer =
            (
              getComputedStyle(layer as Element) as CSSStyleDeclaration & {
                overlay?: string
              }
            ).overlay === 'auto'
              ? doc
              : layer.parentNode
        while (layer && layer !== doc && !holds(layer as Element))
      }
      if (layer || under || odd(s.filter)) mixers.push([n, under, layer])
    }
  }
  /** Whether a blend stays in this layer. WebKit lets one out of a layer that is empty, off screen, hidden or has grain, and Firefox was not measured. So a layer counts only in Chromium, by two signs: its brand, which it gives on a secure page only, and the CSS property `overlay`, which `mix` reads and WebKit does not know. A stand-in may fool one, and another browser may learn the other: both must hold. */
  function holds(n: Element) {
    const s = getComputedStyle(n)
    return (
      (
        w.navigator as { userAgentData?: { brands?: { brand: string }[] } }
      ).userAgentData?.brands?.some(b => b.brand === 'Chromium') &&
      CSS.supports('overlay', 'auto') &&
      s.isolation === 'isolate' &&
      s.display !== 'contents'
    )
  }
  /** Whether two boxes share more than an edge. */
  const meet = (a: DOMRect, b: DOMRect) =>
    a.left < b.right - 0.5 &&
    a.right > b.left + 0.5 &&
    a.top < b.bottom - 0.5 &&
    a.bottom > b.top + 0.5
  /** The block that may change the drawing's own pixels, if there is one. */
  function mixer(el: HTMLElement, b: DOMRect) {
    // grain lies over the drawing in the region's own `::before`
    if (
      ['::before', '::after'].some(
        k => getComputedStyle(el, k).mixBlendMode !== 'normal',
      )
    )
      return el
    for (const [n, under, layer] of mixers) {
      if (
        n.contains(el) ||
        el.contains(n) ||
        (layer && layer.contains(el)) ||
        (under && meet(n.getBoundingClientRect(), b))
      )
        return n
    }
  }
  function frame(now: number) {
    raf = 0
    if (dead || doc.hidden) return
    if (motion.matches || (conn && conn.saveData)) return pause()
    try {
      let blocked = 0,
        area = 0
      let draws: Region[] = []
      const boxes = rows.map(([el]) => {
          // as large as it is drawn, whatever a scale around it shows
          area += el.clientWidth * el.clientHeight
          return el.getBoundingClientRect()
        }),
        // In steps, and never up again: a region that grows bit by bit would else have all of them drawn on a new grid each time.
        grid = min(
          fine ? min(2, w.devicePixelRatio) : 1,
          (most = min(most, 2 ** (floor(23 - log2(area)) / 2))),
        )
      mix()
      rows.map((row, i) => {
        const el = row[0],
          b = boxes[i]
        if (row[3]) return
        if (
          b.bottom <= 0 ||
          b.right <= 0 ||
          b.top >= w.innerHeight ||
          b.left >= w.innerWidth ||
          !b.width ||
          !b.height ||
          !el.checkVisibility({ visibilityProperty: true })
        )
          return
        let by: Element | undefined = mixer(el, b)
        const word = by ? 'blend ' : 'pair '
        // seen through one another, two regions could each take a step in the same picture: the first one draws
        by ??= rows.find((_, k) =>
          draws.some(d => d[0] === k && meet(boxes[k], b)),
        )?.[0]
        if (REFUSALS)
          el.dataset.gpuRefused = by
            ? word + by.closest<HTMLElement>('[data-id]')?.dataset.id
            : ''
        // All that draw stop in the same picture: cards that pass over one another would else each stop at the same place on the screen, one after the other.
        if (by) return ((row[2] ? rows : [row]).map(drop), (blocked = 1))
        let seed: number[] | undefined
        if (!row[2]) {
          const s = getComputedStyle(el),
            c =
              /^rgb\(/.test(s.backgroundColor) &&
              s.backgroundImage === 'none' &&
              /^(border|padding)-box$/.test(s.backgroundClip) &&
              s.backgroundColor.match(/\d+/g)
          if (!pending) row[5] = s.background
          seed = c ? [...c.map(v => +v / 255), 1] : [0, 0, 0, 0]
        }
        const W = el.clientWidth,
          H = el.clientHeight
        if (!pending) row[4] = 1
        draws.push([
          i,
          W,
          H,
          grid,
          seed,
          point
            ? [(point[0] - b.left) / b.width, (b.bottom - point[1]) / b.height]
            : [0.5, 0.5],
        ])
      })
      draws = draws.filter(
        d => rows[d[0]][2] || Date.now() >= start || !(blocked = 1),
      )
      if (!draws.length) {
        last = 0
        if (blocked)
          raf = -(setTimeout as typeof w.setTimeout)(
            () => ((raf = 0), wake()),
            500,
          )
        return
      }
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
              fine = false
              until((start = Date.now() + (rest *= 2)))
              return (pause(), wake())
            }
          }
        }
        last = now
        time += min(33, dt) / 1000
        let first: Binding[] | undefined
        if (!worker) {
          if (doc.body.querySelectorAll('*').length + rows.length > 2000)
            return stop()
          const url = URL.createObjectURL(
            new Blob([WORKER_SOURCE], { type: 'text/javascript' }),
          )
          try {
            worker = new Worker(url)
          } finally {
            URL.revokeObjectURL(url)
          }
          first = rows.map(r => r[1])
          worker.onerror = e => (e.preventDefault(), stop())
          worker.onmessage = e => {
            const d = e.data
            if (!d) return stop()
            d.map(([i, bmp]: [number, ImageBitmap?]) => {
              const row = rows[i]
              if (!bmp) return (drop(row), (row[3] = 1))
              if (!row[4]) return
              if (!row[2]) {
                // another region stopped while this drawing was on its way; or the background, which the first drawing repeats, changed since: it starts again later
                if (
                  Date.now() < start ||
                  getComputedStyle(row[0]).background !== row[5]
                )
                  return drop(row)
                row[2] = Object.assign(doc.createElement('canvas'), {
                  className: 'culm-plane',
                  ariaHidden: 'true',
                })
                row[0].append(row[2])
                row[0].toggleAttribute('data-gpu-painted', true)
              }
              const c = row[2]
              if (c.width ^ bmp.width) c.width = bmp.width
              if (c.height ^ bmp.height) c.height = bmp.height
              const show = c.getContext('bitmaprenderer')
              // the page may be refused a canvas though the worker has one
              if (!show) return (drop(row), (row[3] = 1))
              show.transferFromImageBitmap(bmp)
            })
            if (rows.every(r => r[3])) stop()
            clearTimeout(pending)
            pending = 0
          }
        }
        // the second wait lets an answer that a busy page held up be read first
        pending = (setTimeout as typeof w.setTimeout)(
          () => (pending = (setTimeout as typeof w.setTimeout)(stop)),
          1500,
        )
        worker.postMessage([draws, time, scale, w.scrollY, first])
      }
      wake()
    } catch {
      stop()
    }
  }
  on(w, 'scroll resize', wake, 1)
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
