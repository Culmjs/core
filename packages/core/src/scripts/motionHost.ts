// The declarations name DOM types: this line travels with them, so a project with no DOM lib of its own still checks.
/// <reference lib="dom" preserve="true" />
import {
  measureLayers,
  min,
  max,
  abs,
  rect,
  rejectMeasurement,
  type TextPlan,
} from './motionText.ts'

/** Fixed tracks share their keyframes across equal targets (the common stagger
 * case). Token 0 is the owner; other numeric tokens select inside it only. */
export type PackedTrack = [
  instances: [token: number, startMs: number][],
  frames: Keyframe[],
  options: KeyframeAnimationOptions & { duration: number },
  revealFrames?: Keyframe[] | null,
  /** The token of the line these two frames follow, from `along` to `along`. */
  line?: number,
]
export type Scene = {
  trigger:
    | 'load'
    | 'enter-view'
    | 'hover'
    | 'press'
    | 'scroll'
    | 'pointer-x'
    | [holder: number, attribute: string, value: string]
  duration: number
  tracks: PackedTrack[]
  native?: true
  pin?: number
  /** The actual visual child; its additive travel and flow spacing are packed tracks. */
  child?: number
  layout?: true
  basis?: number
  /** Inner→outer flow exits: ancestor token and its parent's local basis (0: document). */
  flow?: [number, number][]
  /** Direct SVG geometry tokens needing normalized dashes during enhancement. */
  draw?: number[]
  /** A measured text group count determines the clock origins of later blocks. */
  parts?: {
    unit?: 'words' | 'lines' | 'letters'
    tracks: PackedTrack[]
    delay: number
    /** Counted from the start of the part before it, not from the end of all. */
    with?: true
    duration: number
    stagger?: number
    mask?: true
    clip?: PackedTrack[]
  }[]
  text?: TextPlan
  /** The part of its way through the view a scroll program runs in, 0 to 1. */
  range?: [number, number]
  /** Run the whole program again from the start each time its last animation ends. */
  loop?: true
}

const area = (r: DOMRect) => r.width * r.height
const unit = (v: number) => min(1, max(0, v))

export function hostMotion(
  doc: Document & { _cm?: boolean },
  w: Window,
  signal?: AbortSignal,
): void {
  // gen-scripts specializes this literal for stationary load/entrance pages.
  // `scenes`: a pin, or a block that goes along a line.
  // Direct imports, including the editor's abortable host, always get full support.
  const interactive = true,
    abortable = true,
    scenes = true
  type Realm = Window & typeof globalThis
  const RO = (w as Realm).ResizeObserver,
    IO = (w as Realm).IntersectionObserver,
    MO = (w as Realm).MutationObserver
  if (
    doc._cm ||
    (abortable && signal && signal.aborted) ||
    !w.matchMedia ||
    !IO ||
    !(doc._cm = 1 as unknown as boolean)
  )
    return
  const abort = (s: AbortSignal | undefined, f: () => void) =>
    s && s.addEventListener('abort', f)
  const disc = (o?: { disconnect(): void }): undefined => {
    if (o) o.disconnect()
  }
  const hidden = (el: Element) =>
    el.getClientRects ? !el.getClientRects().length : !area(rect(el))
  const clock = (k: string) =>
    (w as Realm).CSS.supports('animation-timeline:' + k + '()')
  const attr = 'data-culm-motion',
    pending = new Set<() => void>(),
    layouts = new Set<() => void>()
  let frame = 0,
    unwatchFlow: () => void
  const drive = () =>
    doc.hidden || !pending.size
      ? (frame && w.cancelAnimationFrame(frame), (frame = 0))
      : frame ||
        (frame = w.requestAnimationFrame(
          () => (pending.forEach(r => r()), pending.clear(), (frame = 0)),
        ))
  const schedule = (r: () => void) => (pending.add(r), drive())
  const cancel = (r: () => void) => pending.delete(r) && drive()

  doc
    .querySelectorAll('[' + attr + ']')
    .forEach(owner =>
      ([] as Scene[])
        .concat(JSON.parse(owner.getAttribute(attr)!))
        .forEach(s => scene(owner, s)),
    )
  // `_on` counts the programs of the owner that run: `data-cm-on` stays until the last one stops.
  function scene(owner: Element & { _on?: number }, s: Scene) {
    if (interactive && s.native && clock('view')) return
    const tr = s.trigger,
      parts = s.parts,
      pin = scenes ? s.pin : 0,
      layout = s.layout,
      fonts = parts && doc.fonts
    const state = interactive && Array.isArray(tr),
      pointer = interactive && tr === 'pointer-x',
      scrub = interactive && (pointer || tr === 'scroll')
    const locate = (id?: number, anc?: boolean, r: Element = owner) =>
      id || anc ? r[anc ? 'closest' : 'querySelector']('.cm-e' + id) : r
    const child = interactive ? locate(s.child) : owner
    if (!owner.animate || !owner.getBoundingClientRect || !child) return
    let entered: true | undefined
    const mount = (scope: AbortSignal) => {
      const on = (
        el: EventTarget,
        k: string,
        f: EventListener,
        capture?: boolean,
      ) =>
        k
          .split(' ')
          .forEach(n => el.addEventListener(n, f, { signal: scope, capture }))
      let visible: boolean | undefined,
        x: number | undefined,
        duration = s.duration,
        restore: (() => void) | void,
        sizes: ResizeObserver | undefined
      let resume = entered ? Infinity : -1,
        runs = 0
      const animations: Animation[] = [],
        owned = new Map<number[] | Animation, Animation>(),
        shifts: KeyframeEffect[] = []
      const seek = (t: number) =>
        animations.forEach(a =>
          t < Infinity ? (a.currentTime = t) : a.finish(),
        )
      const keep = (a: Animation, k?: false | number[]) => (
        a.persist && a.persist(),
        owned.set(k || a, a),
        animations.push(a)
      )
      let held = false
      const marked = (v: boolean) => {
        if (v != held) owner._on = (owner._on || 0) + (v ? 1 : -1)
        held = v
        owner.toggleAttribute('data-cm-on', !!owner._on)
        return v
      }
      const watchSize = (r: () => void, els: Element[] = [owner]) => {
        sizes = new RO(r)
        els.forEach(e => sizes!.observe(e))
      }
      const re = () => restore && schedule(rebuild)
      const stop = (retime?: number) => {
        owned.forEach((a, k) =>
          retime === 1 && k !== a
            ? ((a.effect as KeyframeEffect).target = null)
            : (a.cancel(), owned.delete(k)),
        )
        if (retime !== 1) resume = -1
        animations.length = shifts.length = 0
        sizes = disc(sizes)
        restore = restore && restore()
        cancel(rebuild)
        marked(false)
      }
      const start = () => {
        marked(true)
        const origin = doc.timeline.currentTime
        // Read before anything moves: 65 places of the line, each from where the target rests.
        const routes = new Map<unknown, Keyframe[]>()
        if (scenes)
          s.tracks
            .concat(...(parts || []).map(p => p.tracks))
            .forEach(([refs, frames, , , line]) => {
              const e = line && (locate(line) as SVGPathElement | null),
                // a line drawn in several strokes is a group, the whole line first in it
                g = e && (e.matches('path') ? e : e.querySelector('path')),
                m = g && g.getScreenCTM()
              if (m)
                refs.forEach(ref => {
                  const el = locate(ref[0])
                  if (!el) return
                  const b = rect(el),
                    [p0, p1] = frames.map(f => +(f.along as number))
                  routes.set(
                    ref,
                    Array.from({ length: 65 }, (_, i) => {
                      const p = g
                        .getPointAtLength(
                          g.getTotalLength() * (p0 + ((p1 - p0) * i) / 64),
                        )
                        .matrixTransform(m)
                      return {
                        translate: `${p.x - b.x - b.width / 2}px ${p.y - b.y - b.height / 2}px`,
                      }
                    }),
                  )
                })
            })
        const apply = (
          tracks: PackedTrack[] | undefined,
          off: number,
          member?: Element,
        ) =>
          tracks &&
          tracks.forEach(([refs, frames, timing, reveal]) => {
            refs.forEach(ref => {
              const keys =
                (scenes && routes.get(ref)) ||
                (reveal && clock('scroll') ? reveal : frames)
              const id = ref[0],
                el = (member || locate(id)) as
                  (Element & Partial<SVGGeometryElement>) | null
              if (!el) return
              timing.delay = ref[1] + off
              if (interactive && keys[0].strokeDashoffset != null) {
                const len =
                  el.getTotalLength &&
                  (el.pathLength!.baseVal || el.getTotalLength())
                if (!len) return
                keys.forEach(f => (f['--cm-length'] = len + 'px'))
              }
              const saved = owned.get(ref),
                a = saved || el.animate(keys, timing),
                fx = a.effect as KeyframeEffect
              if (saved) {
                fx.target = el
                fx.setKeyframes(keys)
                fx.updateTiming(timing)
              }
              if (interactive && !id && timing.id) shifts.push(fx)
              // a paused part gets its start in `syncView`: one set here would count the time until the pause is settled
              if (scrub || !visible) a.pause()
              else if (origin != null) a.startTime = origin
              keep(a, parts && !member && ref)
            })
          })
        if (parts) {
          let groups: ReturnType<typeof measureLayers>[0]
          ;[groups, restore] = measureLayers(owner as HTMLElement, s.text!)
          const words = groups('words'),
            ok = marked(!!words.size)
          // for the author, and `culm check`: this text stays whole at this width
          owner.toggleAttribute('data-cm-refused', !ok)
          let w0 = owner.clientWidth
          watchSize(() => {
            if (w0 !== owner.clientWidth) re()
            w0 = -1
          }, [owner, owner.parentElement!, ...words.keys()])
          if (!ok) return
          duration = 0
          let o = 0
          parts.forEach(p => {
            let end = (o = (p.with ? o : duration) + p.delay)
            apply(p.clip, o)
            if (p.unit)
              groups(p.unit).forEach((i, e) =>
                apply(p.tracks, (end = o + i * p.stagger!), e),
              )
            else apply(p.tracks, o)
            duration = max(duration, end + p.duration)
          })
          s.tracks.forEach(t => (t[2].duration = duration))
        }
        apply(s.tracks, 0)
        // a pinned scene is built again by the window's resize
        if (scenes && routes.size && !pin && !sizes) {
          restore = restore || (() => {})
          let w0 = owner.clientWidth
          watchSize(() => {
            if (w0 !== owner.clientWidth) re()
            w0 = -1
          })
        }
        if (resume >= 0) seek(resume)
        // A newer run ignores this one's wait. A cancelled clock rejects it, but a
        // clock a rebuild keeps (a fixed block of a split) can still resolve it.
        if (s.loop) {
          const run = ++runs,
            again = (): unknown =>
              animations.length &&
              Promise.all(animations.map(a => a.finished)).then(
                () => run == runs && (seek(0), again()),
                () => {},
              )
          again()
        }
        return true
      }
      const play = () => {
        if (animations.length || restore) return
        if (pin || parts ? !area(rect(child)) : hidden(child)) {
          if (interactive && state && RO && !sizes)
            watchSize(() => active && play())
          return
        }
        sizes = disc(sizes)
        if (scenes && pin) {
          const bal: [HTMLElement, number][] = [],
            hold = (e: Element, f: Keyframe) =>
              keep(e.animate([f, f], { fill: 'both' })),
            name = '--p' + s.child
          let prev = Infinity,
            vec!: Keyframe
          try {
            ;[[0, s.basis!], ...s.flow!].forEach(([id, pr]) => {
              const el = locate(id, !!id) as HTMLElement
              const m = pr
                ? (
                    locate(
                      pr,
                      false,
                      id ? el.parentElement! : el,
                    ) as SVGSVGElement
                  )
                    .getScreenCTM()!
                    .inverse()
                : { c: 0, d: id ? 1 : NaN }
              const y = pin * m.d
              rejectMeasurement(y - y != 0)
              if (!id)
                vec = {
                  [name]: pin * m.c + 'px ' + y + 'px',
                  [name + 'y']: y + 'px',
                }
              if (abs(prev - y) > 1e-6) bal.push([el, el.offsetHeight + y])
              prev = y
            })
            hold(owner, vec)
          } catch {
            return
          }
          if (start())
            bal.forEach(([e, ext], ex) => {
              const d = ext - e.offsetHeight
              if (ex || d > 0)
                hold(
                  e,
                  ex
                    ? { marginBottom: d + 'px', composite: 'add' }
                    : { minHeight: ext + 'px' },
                )
            })
        } else start()
      }
      abort(scope, stop as () => void)
      const rebuild = () =>
        restore &&
        (animations.length &&
          (resume = animations.every(a => a.playState === 'finished')
            ? Infinity
            : max(0, ...animations.map(a => +(a.currentTime as number)))),
        stop(1),
        start(),
        scrub && syncView())
      if (parts && !RO) return
      if (fonts) on(fonts, 'loadingdone', re)
      if (entered)
        return (parts && on(doc, 'visibilitychange', drive), void play())
      let intersecting: boolean | undefined,
        active = tr === 'enter-view' || tr === 'load',
        wake: ((e: Event) => boolean) | undefined,
        // where a pinned block's top was when the page was last drawn, and how wide the window
        seen = 1,
        wide = 0
      // Find in page, an address or the focus scrolls the block around a wide moving row, and the scene moves the row too: only the scene does. A list of cards is left as the visitor put it.
      let home: () => void
      if (scenes)
        home = () =>
          animations.forEach(a => {
            const t = (a.effect as KeyframeEffect).target
            if (owner.contains(t))
              for (let n = t!; n !== owner;) {
                n = n.parentElement!
                if (n.scrollLeft && t!.scrollWidth > n.clientWidth)
                  n.scrollLeft = 0
              }
          })
      function syncView(ev?: IntersectionObserverEntry[] | Event) {
        if (scope.aborted) return
        if (ev)
          void ((ev as IntersectionObserverEntry[]).pop
            ? (intersecting = (ev as IntersectionObserverEntry[]).pop()!
                .isIntersecting)
            : cancel(syncView))
        visible = intersecting && !doc.hidden
        if (interactive && (scrub || layout) && !doc.hidden) {
          const setT = (t: Element | null) =>
            shifts.forEach(f => (f.target = t))
          setT(null)
          const r = rect(owner),
            h = w.innerHeight
          setT(owner)
          seen = r.top
          wide = w.innerWidth
          const pass = (dy: number) => unit((h - r.top + dy) / (h + r.height)),
            prog = pass(0),
            [from, to] = s.range || [0, 1]
          if (layout) {
            const sy = w.scrollY,
              sx = w.scrollX
            wake = e =>
              (e.target instanceof (w as Realm).Element &&
                e.target.contains(owner)) ||
              sx !== w.scrollX ||
              pass(w.scrollY - sy) !== prog
          }
          if (shifts.length) {
            let l = max(0, r.left),
              t = max(0, r.top),
              R = min(w.innerWidth, r.right),
              B = min(h, r.bottom)
            for (
              let n = owner.parentElement;
              n && l <= R && t <= B;
              n = n.parentElement
            ) {
              const cs = w.getComputedStyle(n),
                ox = cs.overflowX !== 'visible',
                oy = cs.overflowY !== 'visible'
              if (ox || oy) {
                const c = rect(n)
                if (ox) {
                  l = max(l, c.left)
                  R = min(R, c.right)
                }
                if (oy) {
                  t = max(t, c.top)
                  B = min(B, c.bottom)
                }
              }
            }
            visible = l <= R && t <= B
          }
          if (scrub) {
            if (!area(r) || (pin && hidden(child!))) stop()
            else if (!pointer || x != null) {
              play()
              if (scenes && pin) home()
              seek(
                duration *
                  unit(
                    pointer
                      ? (x! - r.left) / r.width
                      : pin
                        ? -r.top / pin
                        : (prog - from) / (to - from),
                  ),
              )
            }
          }
        }
        if (scrub) return
        if (visible && active) {
          play()
          // a loop never counts as entered: a remount must watch it again
          if (tr === 'enter-view' && animations.length && !s.loop)
            entered = true
        }
        const turn = animations.filter(
            a => a.playState === (visible ? 'paused' : 'running'),
          ),
          // The browser settles each pause and each start when it can, on a slow page not all in one frame. So all go on from the one that is least far, on one start.
          from = doc.timeline.currentTime,
          at = min(...turn.map(a => +(a.currentTime as number)))
        turn.forEach(a => {
          a[visible ? 'play' : 'pause']()
          if (visible && from != null) a.startTime = +from - at
        })
      }
      // Shown again, the page's timeline has the time it was left at until the next picture: a start set before that would jump ahead by all the time away.
      on(doc, 'visibilitychange', () =>
        doc.hidden ? syncView() : schedule(syncView),
      )
      const io = new IO(syncView)
      io.observe(owner)
      abort(scope, () => {
        disc(io)
        if (interactive && layouts.delete(syncView) && !layouts.size)
          unwatchFlow()
        cancel(syncView)
      })
      if (tr === 'load') play()
      if (interactive) {
        if (layout) {
          if (!layouts.size) {
            const reflow = () => layouts.forEach(schedule),
              ro = RO && new RO(reflow),
              mo = MO && new MO(reflow),
              W2 = 'data-cm-watch'
            if (ro)
              doc
                .querySelectorAll('.cm-flow>*')
                .forEach(e => ro.observe(e, { box: 'border-box' }))
            if (mo)
              doc.querySelectorAll('[' + W2 + ']').forEach(e =>
                mo.observe(e, {
                  attributeFilter: e.getAttribute(W2)!.split(' '),
                }),
              )
            unwatchFlow = () => (disc(ro), disc(mo))
          }
          layouts.add(syncView)
        }
        if (scrub || layout)
          on(
            w,
            'scroll resize',
            e => {
              const rs = e.type[0] === 'r'
              if (scenes && pin && rs && animations.length) {
                // The room a pin holds is measured without it, taking it away scrolls the page, and at another width a text above wraps again: put the visitor back where they were. At the same width that is where they are now: they may have scrolled since the page was drawn.
                // shortcut: a scroll in the very frame in which the width changes is lost
                const inside =
                    wide !== w.innerWidth && seen <= 0 && seen >= -pin,
                  // chosen once: the page can move by the pin before the second look
                  side = !inside && rect(owner).top < -pin ? 'bottom' : 'top',
                  edge = () => rect(owner)[side],
                  was = inside ? seen : edge()
                // the browser's own scroll anchoring would follow a block that a pin moves
                const anchor = (v: string) =>
                  ((owner as HTMLElement).style.overflowAnchor = v)
                anchor('none')
                stop()
                play()
                const by = edge() - was
                // even a scroll by nothing stops one that is under way
                if (by) w.scrollBy({ top: by, behavior: 'instant' })
                anchor('')
              }
              if (
                visible ||
                intersecting ||
                (rs && (layout || pin)) ||
                (wake && wake(e))
              )
                schedule(syncView)
            },
            true,
          )
        if (scenes && pin) {
          // the page goes to the part of the scene that shows this block
          const show = (q: string) =>
            w.requestAnimationFrame(() => {
              const el = owner.querySelector(q)
              play()
              if (!animations.length || !el) return
              home()
              const now = unit(-rect(owner).top / pin),
                // how much of it is past the window's sides, then how far its middle is from the window's
                miss = (t: number) => {
                  seek(duration * t)
                  const { left, right } = rect(el),
                    W = w.innerWidth
                  return el.checkVisibility &&
                    !el.checkVisibility({ opacityProperty: true })
                    ? Infinity
                    : (max(0, -left) + max(0, right - W)) * 1e4 +
                        abs(left + right - W)
                }
              let at = now,
                best = miss(now)
              if (best >= 1e4)
                for (let t = 0; t <= 60; t++) {
                  const m = miss(t / 60)
                  if (m < best) {
                    best = m
                    at = t / 60
                  }
                }
              seek(duration * now)
              if (at !== now)
                w.scrollBy({
                  top: rect(owner).top + at * pin,
                  behavior: 'instant',
                })
            })
          on(owner, 'focusin', () => show(':focus-visible'))
          on(w, 'hashchange', () => show(':target'))
          // a page that is loaded again, or gone back to, is where the visitor left it
          const nav = w.performance.getEntriesByType(
            'navigation',
          )[0] as PerformanceNavigationTiming
          if (nav && nav.type === 'navigate') show(':target')
        }
        const watch = (el: Element, at: string, f: () => void) => {
          const mo = new MO(f)
          mo.observe(el, { attributeFilter: [at] })
          abort(scope, () => disc(mo))
        }
        if (scrub) {
          if (pointer)
            on(
              owner,
              'pointermove',
              e =>
                (e as PointerEvent).pointerType != 'touch' &&
                ((x = (e as PointerEvent).clientX),
                visible && schedule(syncView)),
            )
          syncView()
        } else if (tr === 'hover') {
          const sync = () =>
            owner.matches(':is(:hover,:focus-visible):not(:disabled)')
              ? play()
              : stop()
          on(owner, 'mouseenter mouseleave focus blur', sync)
          // a button may be switched under a pointer that rests on it
          if (MO) watch(owner, 'disabled', sync)
          sync()
        } else if (tr === 'press') {
          type Input = KeyboardEvent & PointerEvent
          const held = new Set<string | number>(),
            id = (e: Input) => e.code || e.key || e.pointerId
          const up = (e: Event) => {
            if (
              e.type[0] === 'b'
                ? e.currentTarget === w ||
                  !owner.contains(
                    (e as FocusEvent).relatedTarget as Node | null,
                  )
                : held.delete(id(e as Input)) && !held.size
            ) {
              held.clear()
              stop()
            }
          }
          on(owner, 'pointerdown keydown', ((k: Input) => {
            if (
              (k.key ? !k.repeat && /^(Enter| )$/.test(k.key) : !k.button) &&
              !(owner as HTMLButtonElement).disabled &&
              held.add(id(k))
            )
              play()
          }) as EventListener)
          on(owner, 'keyup blur', up, true)
          on(w, 'pointerup pointercancel blur', up)
        } else if (state && MO) {
          const [id, at, val] = tr,
            h = locate(id, true)
          if (!h) return
          const sync = () =>
            (active = h.getAttribute(at) === val) ? play() : stop()
          watch(h, at, sync)
          sync()
        }
      }
    }
    const media = w.matchMedia(
      '(prefers-reduced-motion:no-preference)' +
        (pointer ? ' and (pointer:fine)' : ''),
    )
    let run: AbortController | undefined
    const clear = () => run && run.abort()
    const cfg = () => {
      clear()
      if (media.matches) {
        const sc = (run = new (w as Realm).AbortController()).signal
        return fonts
          ? (rect(owner), fonts.ready.then(() => !sc.aborted && mount(sc)))
          : mount(sc)
      }
    }
    media.addEventListener('change', cfg, abortable ? { signal } : undefined)
    if (abortable) abort(signal, clear)
    cfg()
  }
  if (abortable) abort(signal, () => delete doc._cm)
}
