export const MAX_MARKS = 256
import { moneyDecimals, numberText, runsLeft } from './numbers.ts'
import type {
  Color,
  FontRef,
  SceneMark,
  ShapeGeometry,
  ShapePaint,
  ShapeStroke,
} from './types.ts'

export type LoweredPrimitive =
  | {
      kind: 'rect'
      x: number
      y: number
      w: number
      h: number
      r?: number
      fill?: ShapePaint
      stroke?: ShapeStroke
      opacity?: number
      blur?: number
      transform?: string
    }
  | {
      kind: 'ellipse'
      cx: number
      cy: number
      rx: number
      ry: number
      fill?: ShapePaint
      stroke?: ShapeStroke
      opacity?: number
      blur?: number
      transform?: string
    }
  | {
      kind: 'line'
      x1: number
      y1: number
      x2: number
      y2: number
      stroke?: ShapeStroke
      opacity?: number
      blur?: number
      transform?: string
      markerEnd?: boolean
    }
  | {
      kind: 'path'
      d: string
      fill?: ShapePaint
      stroke?: ShapeStroke
      opacity?: number
      blur?: number
      transform?: string
      markerEnd?: boolean
      pathId?: string
    }
  | {
      kind: 'text'
      text: string
      x: number
      y: number
      anchor?: 'start' | 'middle' | 'end'
      /** Drawn left to right whatever the page's direction. */
      ltr?: true
      size?: number
      weight?: number
      font?: FontRef
      fill?: ShapePaint
      /** An outline in this colour, drawn behind the glyphs so the text reads over a line. */
      halo?: Color
      opacity?: number
      blur?: number
      transform?: string
      textPath?: string
      startOffset?: string
      baseline?: string
    }

const r2 = (n: number) => Math.round(n * 100) / 100
const clamp = (n: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, n))
const SERIES_COLORS: readonly Color[] = ['brand', 'accent', 'ink', 'muted']

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Smooth Catmull-Rom spline through `points` lowered to cubic Bezier SVG path data. */
export function splinePath(
  points: readonly [number, number][],
  closed = false,
  tension = 0.5,
): string {
  if (points.length < 2) return ''
  const n = points.length
  const at = (i: number) =>
    closed
      ? points[((i % n) + n) % n]!
      : points[Math.max(0, Math.min(n - 1, i))]!
  const k = clamp(tension, 0, 1) / 3
  let d = `M${r2(points[0]![0])} ${r2(points[0]![1])}`
  const count = closed ? n : n - 1
  for (let i = 0; i < count; i++) {
    const p0 = at(i - 1)
    const p1 = at(i)
    const p2 = at(i + 1)
    const p3 = at(i + 2)
    const c1x = p1[0] + (p2[0] - p0[0]) * k
    const c1y = p1[1] + (p2[1] - p0[1]) * k
    const c2x = p2[0] - (p3[0] - p1[0]) * k
    const c2y = p2[1] - (p3[1] - p1[1]) * k
    d += `C${r2(c1x)} ${r2(c1y)},${r2(c2x)} ${r2(c2y)},${r2(p2[0])} ${r2(p2[1])}`
  }
  return closed ? `${d}Z` : d
}

/** Circular sector or ring-arc SVG path from `start` to `end` degrees (0 at top, clockwise). */
export function arcPath(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
  inner = 0,
): string {
  const span = clamp(endDeg - startDeg, -360, 360)
  if (Math.abs(span) < 0.01) return ''
  const pt = (rad: number, deg: number): [number, number] => {
    const a = ((deg - 90) * Math.PI) / 180
    return [r2(cx + rad * Math.cos(a)), r2(cy + rad * Math.sin(a))]
  }
  if (Math.abs(span) >= 359.99) {
    const mid = startDeg + 180
    const [x1, y1] = pt(r, startDeg)
    const [x2, y2] = pt(r, mid)
    const outer = `M${x1} ${y1}A${r2(r)} ${r2(r)} 0 1 1 ${x2} ${y2}A${r2(r)} ${r2(r)} 0 1 1 ${x1} ${y1}Z`
    if (inner <= 0) return outer
    const [ix1, iy1] = pt(inner, startDeg)
    const [ix2, iy2] = pt(inner, mid)
    return `${outer}M${ix1} ${iy1}A${r2(inner)} ${r2(inner)} 0 1 0 ${ix2} ${iy2}A${r2(inner)} ${r2(inner)} 0 1 0 ${ix1} ${iy1}Z`
  }
  const cw = span > 0
  const large = Math.abs(span) > 180 ? 1 : 0
  const sweep = cw ? 1 : 0
  const [ox1, oy1] = pt(r, startDeg)
  const [ox2, oy2] = pt(r, endDeg)
  if (inner <= 0)
    return `M${r2(cx)} ${r2(cy)}L${ox1} ${oy1}A${r2(r)} ${r2(r)} 0 ${large} ${sweep} ${ox2} ${oy2}Z`
  const [ix1, iy1] = pt(inner, startDeg)
  const [ix2, iy2] = pt(inner, endDeg)
  return `M${ox1} ${oy1}A${r2(r)} ${r2(r)} 0 ${large} ${sweep} ${ox2} ${oy2}L${ix2} ${iy2}A${r2(inner)} ${r2(inner)} 0 ${large} ${cw ? 0 : 1} ${ix1} ${iy1}Z`
}

/** Smooth sampled sine wave path across [0..w] inside [w, h]. */
export function wavePath(
  w: number,
  h: number,
  opts: {
    y?: number
    amp: number
    freq: number
    phase?: number
    closeBottom?: boolean
  },
): string {
  const steps = Math.max(24, Math.min(96, Math.round(opts.freq * 24)))
  const baseY = opts.y ?? h / 2
  const phase = opts.phase ?? 0
  const pts: [number, number][] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    pts.push([
      r2(t * w),
      r2(baseY + opts.amp * Math.sin(t * Math.PI * 2 * opts.freq + phase)),
    ])
  }
  const d = splinePath(pts, false, 0.5)
  return opts.closeBottom ? `${d}L${r2(w)} ${r2(h)}L0 ${r2(h)}Z` : d
}

function markTransform(
  m: SceneMark,
  view: [number, number],
  stepIdx: number,
): { transform?: string; opacity?: number } {
  const rep = m.repeat
  const parts: string[] = []
  let opacity = m.opacity
  if (rep) {
    if (rep.step) {
      const [dx, dy] = rep.step
      if (dx !== 0 || dy !== 0)
        parts.push(`translate(${r2(dx * stepIdx)} ${r2(dy * stepIdx)})`)
    }
    if (rep.rotate !== undefined) {
      const [deg, cx, cy] = Array.isArray(rep.rotate)
        ? rep.rotate
        : [rep.rotate, view[0] / 2, view[1] / 2]
      const a = deg * stepIdx
      if (a !== 0)
        parts.push(
          `rotate(${r2(a)} ${r2(cx ?? view[0] / 2)} ${r2(cy ?? view[1] / 2)})`,
        )
    }
    if (rep.scale !== undefined && rep.scale !== 1) {
      const s = Math.pow(rep.scale, stepIdx)
      const [cx, cy] = [view[0] / 2, view[1] / 2]
      parts.push(
        `translate(${r2(cx)} ${r2(cy)}) scale(${r2(s)}) translate(${r2(-cx)} ${r2(-cy)})`,
      )
    }
    if (rep.opacity) {
      const [from, to] = rep.opacity
      const t = rep.count > 1 ? stepIdx / (rep.count - 1) : 0
      opacity = r2(from + (to - from) * t)
    }
  }
  if (m.rotate !== undefined) {
    const [deg, cx, cy] = Array.isArray(m.rotate)
      ? m.rotate
      : [m.rotate, view[0] / 2, view[1] / 2]
    if (deg !== 0) parts.push(`rotate(${r2(deg)} ${r2(cx)} ${r2(cy)})`)
  }
  return {
    transform: parts.length ? parts.join(' ') : undefined,
    opacity,
  }
}

function lowerOneMark(
  m: SceneMark,
  view: [number, number],
  stepIdx: number,
  out: LoweredPrimitive[],
): void {
  const { transform, opacity } = markTransform(m, view, stepIdx)
  const common = {
    ...(m.fill !== undefined ? { fill: m.fill } : {}),
    ...(m.stroke !== undefined ? { stroke: m.stroke } : {}),
    ...(opacity !== undefined ? { opacity } : {}),
    ...(m.blur !== undefined ? { blur: m.blur } : {}),
    ...(transform ? { transform } : {}),
  }
  if (m.rect) {
    const [x, y, w, h, r] = m.rect
    out.push({ kind: 'rect', x, y, w, h, ...(r ? { r } : {}), ...common })
  } else if (m.circle) {
    const [cx, cy, r] = m.circle
    out.push({ kind: 'ellipse', cx, cy, rx: r, ry: r, ...common })
  } else if (m.ellipse) {
    const [cx, cy, rx, ry] = m.ellipse
    out.push({ kind: 'ellipse', cx, cy, rx, ry, ...common })
  } else if (m.line) {
    const [x1, y1, x2, y2] = m.line
    out.push({
      kind: 'line',
      x1,
      y1,
      x2,
      y2,
      stroke: m.stroke ?? { color: 'ink', width: 1.5 },
      ...(opacity !== undefined ? { opacity } : {}),
      ...(m.blur !== undefined ? { blur: m.blur } : {}),
      ...(transform ? { transform } : {}),
    })
  } else if (m.curve) {
    out.push({
      kind: 'path',
      d: splinePath(m.curve.points, m.curve.closed, m.curve.tension),
      fill: m.fill ?? 'none',
      ...(m.stroke ? { stroke: m.stroke } : {}),
      ...(opacity !== undefined ? { opacity } : {}),
      ...(m.blur !== undefined ? { blur: m.blur } : {}),
      ...(transform ? { transform } : {}),
    })
  } else if (m.arc) {
    out.push({
      kind: 'path',
      d: arcPath(
        m.arc.cx,
        m.arc.cy,
        m.arc.r,
        m.arc.start,
        m.arc.end,
        m.arc.inner,
      ),
      ...common,
    })
  } else if (m.wave) {
    out.push({
      kind: 'path',
      d: wavePath(view[0], view[1], m.wave),
      fill: m.fill ?? (m.wave.closeBottom ? 'brand' : 'none'),
      ...(m.stroke ? { stroke: m.stroke } : {}),
      ...(opacity !== undefined ? { opacity } : {}),
      ...(m.blur !== undefined ? { blur: m.blur } : {}),
      ...(transform ? { transform } : {}),
    })
  } else if (m.grid) {
    const [vw, vh] = view
    const stroke = m.stroke ?? { color: 'line', width: 1 }
    const segs: string[] = []
    for (let i = 1; i < m.grid.cols; i++)
      segs.push(`M${r2((vw * i) / m.grid.cols)} 0V${vh}`)
    for (let j = 1; j < m.grid.rows; j++)
      segs.push(`M0 ${r2((vh * j) / m.grid.rows)}H${vw}`)
    out.push({
      kind: 'path',
      d: segs.join(''),
      fill: 'none',
      stroke,
      ...(opacity !== undefined ? { opacity } : {}),
      ...(transform ? { transform } : {}),
    })
  } else if (m.path) {
    out.push({ kind: 'path', d: m.path, ...common })
  } else if (m.label !== undefined) {
    const [x, y] = m.at ?? [view[0] / 2, view[1] / 2]
    out.push({
      kind: 'text',
      text: m.label,
      x,
      y,
      anchor: m.anchor,
      size: m.size ?? 12,
      weight: m.weight,
      font: m.font,
      fill: m.fill ?? 'ink',
      ...(opacity !== undefined ? { opacity } : {}),
      ...(m.blur !== undefined ? { blur: m.blur } : {}),
      ...(transform ? { transform } : {}),
    })
  }
}

/** Expand compact `marks` (including bounded `repeat`) up to `SHAPE_LIMITS.marks`. */
export function expandMarks(
  marks: readonly SceneMark[],
  view: [number, number],
): { primitives: LoweredPrimitive[]; count: number; over: boolean } {
  const out: LoweredPrimitive[] = []
  let total = 0
  let over = false
  for (const m of marks) {
    const reps = m.repeat ? clamp(Math.floor(m.repeat.count), 1, 64) : 1
    for (let i = 0; i < reps; i++) {
      total++
      if (total > MAX_MARKS) {
        over = true
        break
      }
      lowerOneMark(m, view, i, out)
    }
    if (over) break
  }
  return { primitives: out, count: total, over }
}

type Chart = Extract<ShapeGeometry, { type: 'chart' }>

/** The px between two figures of an axis. */
const APART = 16

/** A range too narrow for figures: they would need more than 14 digits, or 12 decimals. */
export const tooNarrow = (lo: number, hi: number): boolean =>
  hi - lo < Math.max(1e-11, Math.max(Math.abs(lo), Math.abs(hi)) / 1e13)

/** The decimals an end the author gave is written with: as many as tell it from its neighbours on an axis `span` long. */
const decimalsOf = (v: number, span: number): number => {
  let d = 0
  while (Math.abs(Number(v.toFixed(d)) - v) > span * 1e-6) d++
  return d
}

type Axis = {
  lo: number
  hi: number
  ticks: number[]
  said: number[]
  decimals: number
}

/**
 * The ends of a chart's axis, the values its lines stand at and those of them that have a figure. A step is 1, 2 or 5 times a power of ten:
 * the smallest that leaves 16 px between two lines on a plot `height` px high, and at most 6 of them, or 8 where 6 would leave over a
 * fifth of the plot empty. An end that is not at a line moves
 * out to the next one, unless the author gave it (`min`, `max`). There are always two figures: a given end has one where the lines do not.
 */
function chartAxis(g: Chart, lo: number, hi: number, height: number): Axis {
  if (tooNarrow(lo, hi)) {
    if (g.max === undefined) hi = lo + 1
    else lo = hi - 1
  }
  const room = clamp(Math.floor(height / APART), 1, 6)
  // a range with no end at 0 can lie across a line at any step, so one step may never hold it: a low plot then has up to three, closer
  // together, and not each has a figure
  const inside = g.min !== undefined || g.max !== undefined || lo * hi < 0
  const scale = stepsOf(g, lo, hi, height, inside ? Math.max(3, room) : room)
  const full = (s: Axis) => (hi - lo) / (s.hi - s.lo)
  const more = Math.min(8, Math.floor(height / APART))
  if (more <= 6 || full(scale) >= 0.8) return scale
  const finer = stepsOf(g, lo, hi, height, more)
  return full(finer) > full(scale) ? finer : scale
}

/** The axis with the smallest step that makes at most `most` of them. */
function stepsOf(
  g: Chart,
  lo: number,
  hi: number,
  height: number,
  most: number,
): Axis {
  for (let e = Number(((hi - lo) / most).toExponential().split('e')[1]); ; e++)
    for (const m of [1, 2, 5]) {
      const step = Number(`${m}e${e}`)
      // from decimal text, so a line is at 0.3 and not at 0.30000000000000004
      const at = (i: number) => Number(`${i * m}e${e}`)
      // a whole number of steps can come out a hair off, as 0.3 / 0.1 does
      const [below, above] = [lo / step + 1e-9, hi / step - 1e-9]
      const from = g.min === undefined ? at(Math.floor(below)) : lo
      const to = g.max === undefined ? at(Math.ceil(above)) : hi
      if ((to - from) / step > most + 1e-9) continue
      const first = Math.ceil(from / step - 1e-9)
      const last = Math.floor(to / step + 1e-9)
      const ticks = Array.from({ length: last - first + 1 }, (_, i) =>
        at(first + i),
      )
      const near = (a: number, b: number) =>
        (Math.abs(a - b) / (to - from)) * height < APART - 1e-6
      let decimals = Math.max(0, -e)
      if (ticks.length < 2 || near(ticks[0]!, ticks.at(-1)!)) {
        const within = ticks.filter(v => !near(v, from) && !near(v, to))
        ticks.splice(0, ticks.length, from, ...within, to)
        decimals = Math.max(
          within.length ? decimals : 0,
          decimalsOf(from, to - from),
          decimalsOf(to, to - from),
        )
      }
      // the two ends have a figure, and those between that have room
      const said: number[] = []
      for (const [i, v] of ticks.entries())
        if (
          !i ||
          i === ticks.length - 1 ||
          (!near(v, said.at(-1)!) && !near(v, ticks.at(-1)!))
        )
          said.push(v)
      return { lo: from, hi: to, ticks, said, decimals }
    }
}

/** What a drawing takes from the page it is on. */
export type ScenePage = {
  lang?: string
  rtl?: boolean
  /** The phone view of a chart: a name that would touch the next one is left out. */
  phone?: boolean
}

function lowerChart(
  g: Chart,
  page: ScenePage,
): {
  view: [number, number]
  primitives: LoweredPrimitive[]
} {
  const view: [number, number] = g.view ?? [480, 260]
  const [vw, vh] = view
  const { lang } = page
  const rtl = g.dir ? g.dir === 'rtl' : !!page.rtl
  // right to left, a point is mirrored, and a box by its other edge; an SVG text turns its own `start` and `end`
  const X = (x: number, w = 0) => (rtl ? r2(vw - x - w) : x)
  const primitives: LoweredPrimitive[] = []
  const count = Math.max(1, ...g.series.map(s => s.values.length))
  // a label sits centred on its point, so the last one needs half its width (an estimate) past the plot, while the plot keeps its 20 px floor
  const lastLabel = g.labels?.slice(0, count).at(-1)
  const padR =
    lastLabel && g.chart !== 'bar'
      ? Math.max(
          20,
          Math.min(Math.ceil((lastLabel.length * 11 * 0.6) / 2), vw - 66),
        )
      : 20
  const padT = g.legend ? 34 : 20
  const padB = g.labels?.length ? 36 : 20
  const ph =
    g.chart === 'spark' ? Math.max(20, vh - 20) : Math.max(20, vh - padT - padB)
  const allVals = g.series.flatMap(s => s.values)
  const rawMax = g.max ?? Math.max(0, ...allVals)
  const rawMin = g.min ?? Math.min(0, ...allVals)
  const axis =
    g.grid === false || g.chart === 'spark' || g.chart === 'donut'
      ? { lo: rawMin, hi: rawMax, ticks: [], said: [], decimals: 0 }
      : chartAxis(g, rawMin, rawMax, ph)
  const { lo } = axis
  const span = axis.hi - lo || 1
  const { currency } = g.format ?? {}
  // half a pound is £0.50, and not £0.5
  const decimals =
    axis.decimals && currency
      ? Math.max(axis.decimals, moneyDecimals(currency))
      : axis.decimals
  const figures = axis.said.map(v =>
    numberText(v, v ? decimals : 0, { ...g.format, lang, rtl }),
  )
  const pad =
    g.chart === 'spark'
      ? { l: 8, r: 8, t: 10, b: 10 }
      : {
          // the ticks end 8 px before the plot: the longest one's width (an estimate, 0.6 em a character) and 4 px more
          l: Math.min(
            Math.max(
              46,
              ...figures.map(t => Math.ceil(t.length * 11 * 0.6) + 12),
            ),
            vw / 2,
          ),
          r: padR,
          t: padT,
          b: padB,
        }

  if (g.chart === 'donut') {
    const [only] = g.series
    const vals = only?.values ?? []
    const total = vals.reduce((a, b) => a + Math.max(0, b), 0) || 1
    const share = (v: number) => {
      const n = r2((Math.max(0, v) / total) * 100)
      const { length } = String(n).split('.')[1] ?? ''
      return numberText(n, length, { lang, rtl, percent: true })
    }
    const texts = vals.map((v, i) =>
      // in a left-to-right drawing a mark ends an Arabic or Hebrew label, or it would take the bracket and the figure along
      g.labels?.[i]
        ? `${g.labels[i]}${!rtl && runsLeft(g.labels[i]) ? '\u200e' : ''} (${share(v)})`
        : '',
    )
    // the ring keeps its left edge and shrinks until the longest legend line (an estimate, 0.6 em a character) ends inside the view, down to a 20 px radius but never past r0, which already fits a small view
    const r0 = Math.min(vw * 0.34, vh * 0.42)
    const left = vw * 0.42 - r0
    const labelW =
      16 +
      Math.max(0, ...texts.map(t => t.replace('\u200e', '').length)) * 12 * 0.6
    const r = Math.min(Math.max(20, (vw - 26 - labelW - left) / 2), r0)
    // the full radius keeps 0.0.1-beta.5's centre to the last digit; left + r drifts in the last bit
    const cx = r === r0 ? vw * 0.42 : left + r
    const cy = vh * 0.5
    const inner = r * 0.56
    let angle = 0
    vals.forEach((v, i) => {
      const clamped = Math.max(0, v)
      const span = (clamped / total) * 360
      // the series' own colour in steps, or the four of a chart and then the same four paler: no two neighbours look alike
      // the last slice touches the first
      const round = only?.color ? 5 : SERIES_COLORS.length * 3
      const k = i && i === vals.length - 1 && i % round === 0 ? i + 1 : i
      const color =
        g.colors?.[i] ?? only?.color ?? SERIES_COLORS[k % SERIES_COLORS.length]!
      const step = g.colors?.[i]
        ? 0
        : only?.color
          ? k % 5
          : Math.floor(k / SERIES_COLORS.length) % 3
      const pale = step
        ? { opacity: only?.color ? r2(1 - step * 0.18) : r2(1 - step * 0.35) }
        : {}
      if (span > 0.1)
        primitives.push({
          kind: 'path',
          d: arcPath(
            X(cx),
            cy,
            r,
            angle,
            angle + (span > 1.5 ? span - 1.5 : span),
            inner,
          ),
          fill: color,
          ...pale,
        })
      if (texts[i]) {
        const ly = cy - ((vals.length - 1) * 20) / 2 + i * 22
        const lx = cx + r + 26
        primitives.push(
          {
            kind: 'rect',
            x: X(lx, 10),
            y: ly - 9,
            w: 10,
            h: 10,
            r: 3,
            fill: color,
            ...pale,
          },
          {
            kind: 'text',
            text: texts[i],
            x: X(lx + 16),
            y: ly,
            size: 12,
            fill: 'ink',
          },
        )
      }
      angle += span
    })
    return { view, primitives }
  }

  const pw = Math.max(20, vw - pad.l - pad.r)
  const yOf = (val: number) => pad.t + ph - ((val - lo) / span) * ph

  for (const v of axis.ticks) {
    const y = r2(yOf(v))
    primitives.push({
      kind: 'line',
      x1: X(pad.l),
      y1: y,
      x2: X(vw - pad.r),
      y2: y,
      stroke: { color: 'line', width: 1 },
    })
    const text = figures[axis.said.indexOf(v)]
    if (text === undefined) continue
    const ltr = rtl && !runsLeft(text)
    primitives.push({
      kind: 'text',
      text,
      x: X(pad.l - 8),
      y: y + 4,
      // it ends at the plot: with its right edge, or with its left one
      ...(ltr ? { anchor: 'start' as const, ltr } : { anchor: 'end' as const }),
      size: 11,
      // a monospace font has the digits 0 to 9 and no Hebrew or Arabic letters, and what stands in for the others is too small to read
      ...(!/[^\P{Nd}0-9]/u.test(text) &&
        !runsLeft(text) && { font: 'sys:mono' as const }),
      fill: 'muted',
    })
  }

  if (g.chart === 'bar') {
    const slotW = pw / count
    const sCount = Math.max(1, g.series.length)
    const barW = Math.max(4, Math.min(36, (slotW * 0.72) / sCount))
    const baseZero = yOf(0)
    g.series.forEach((s, si) => {
      const fill = s.color ?? SERIES_COLORS[si % SERIES_COLORS.length]!
      s.values.forEach((v, idx) => {
        const yv = yOf(v)
        const h = Math.max(1, Math.abs(baseZero - yv))
        const x = pad.l + idx * slotW + (slotW - barW * sCount) / 2 + si * barW
        primitives.push({
          kind: 'rect',
          x: r2(X(x, Math.max(2, barW - 2))),
          y: r2(Math.min(yv, baseZero)),
          w: r2(Math.max(2, barW - 2)),
          h: r2(h),
          r: 4,
          fill,
        })
      })
    })
  } else {
    g.series.forEach((s, si) => {
      const color = s.color ?? SERIES_COLORS[si % SERIES_COLORS.length]!
      const pts: [number, number][] = s.values.map((v, idx) => [
        r2(X(count === 1 ? pad.l + pw / 2 : pad.l + (idx * pw) / (count - 1))),
        r2(yOf(v)),
      ])
      const lineD = splinePath(pts, false, 0.35)
      if (g.chart === 'area' && lineD) {
        const baseY = r2(yOf(lo))
        primitives.push({
          kind: 'path',
          d: `${lineD}L${pts[pts.length - 1]![0]} ${baseY}L${pts[0]![0]} ${baseY}Z`,
          fill: color,
          opacity: 0.18,
        })
      }
      if (lineD)
        primitives.push({
          kind: 'path',
          d: lineD,
          fill: 'none',
          stroke: { color, width: g.chart === 'spark' ? 2.5 : 2.5 },
        })
      if (g.chart !== 'spark') {
        for (const [px, py] of pts)
          primitives.push({
            kind: 'ellipse',
            cx: px,
            cy: py,
            rx: 3.5,
            ry: 3.5,
            fill: 'bg',
            stroke: { color, width: 2 },
          })
      }
    })
  }

  if (g.labels?.length && g.chart !== 'spark') {
    const slotW = pw / count
    const names = g.labels.slice(0, count)
    // the longest name (an estimate, 0.6 em a character) and 6 px between two
    const apart = Math.max(...names.map(t => t.length)) * 11 * 0.6 + 6
    const every = page.phone
      ? Math.ceil(
          apart / (g.chart === 'bar' ? slotW : pw / Math.max(1, count - 1)),
        )
      : 1
    names.forEach((lbl, idx) => {
      if (idx % every) return
      const x =
        g.chart === 'bar'
          ? pad.l + (idx + 0.5) * slotW
          : count === 1
            ? pad.l + pw / 2
            : pad.l + (idx * pw) / (count - 1)
      primitives.push({
        kind: 'text',
        text: lbl,
        x: r2(X(x)),
        y: vh - 12,
        anchor: 'middle',
        size: 11,
        fill: 'muted',
      })
    })
  }
  if (g.legend && g.series.some(s => s.name)) {
    let lx = pad.l
    g.series.forEach((s, si) => {
      if (!s.name) return
      const color = s.color ?? SERIES_COLORS[si % SERIES_COLORS.length]!
      primitives.push(
        { kind: 'rect', x: X(lx, 10), y: 10, w: 10, h: 10, r: 3, fill: color },
        {
          kind: 'text',
          text: s.name,
          x: X(lx + 15),
          y: 19,
          size: 11,
          weight: 600,
          fill: 'ink',
        },
      )
      lx += 28 + s.name.length * 7
    })
  }
  return { view, primitives }
}

function lowerDiagram(g: Extract<ShapeGeometry, { type: 'diagram' }>): {
  view: [number, number]
  primitives: LoweredPrimitive[]
} {
  const dir = g.dir ?? 'LR'
  const nodes = g.nodes
  const idxOf = new Map(nodes.map((n, i) => [n.id, i]))
  // Compute deterministic topological layers when explicit col/row are omitted.
  const depth = new Array<number>(nodes.length).fill(0)
  for (let pass = 0; pass < nodes.length; pass++) {
    for (const [from, to] of g.edges) {
      const a = idxOf.get(from)
      const b = idxOf.get(to)
      if (a !== undefined && b !== undefined && a !== b)
        depth[b] = Math.max(depth[b]!, depth[a]! + 1)
    }
  }
  const slotCount = new Map<number, number>()
  const coords = nodes.map((n, i) => {
    const primary =
      n.col !== undefined && dir === 'LR'
        ? n.col
        : n.row !== undefined && dir === 'TB'
          ? n.row
          : depth[i]!
    const seen = slotCount.get(primary) ?? 0
    slotCount.set(primary, seen + 1)
    const secondary = dir === 'LR' ? (n.row ?? seen) : (n.col ?? seen)
    return dir === 'LR'
      ? { col: primary, row: secondary }
      : { col: secondary, row: primary }
  })
  const maxCol = Math.max(0, ...coords.map(c => c.col))
  const maxRow = Math.max(0, ...coords.map(c => c.row))
  const boxW = 148
  const boxH = 58
  // an edge label sits centred in the gap between columns: the gap fits the longest (11 px mono, 0.6 em a character) with 8 px each side
  const gapX = Math.max(56, ...g.edges.map(e => (e[2] ?? '').length * 6.6 + 16))
  const gapY = 38
  const pad = 28
  const autoW = pad * 2 + (maxCol + 1) * boxW + maxCol * gapX
  const autoH = pad * 2 + (maxRow + 1) * boxH + maxRow * gapY
  const view: [number, number] = g.view ?? [autoW, autoH]
  const sx = view[0] / autoW
  const sy = view[1] / autoH
  const rectOf = new Map<
    string,
    { x: number; y: number; w: number; h: number }
  >()
  const primitives: LoweredPrimitive[] = []
  // drawn after the nodes, so a box never covers a label
  const labels: LoweredPrimitive[] = []

  // Compute node boxes first so edges route cleanly between borders.
  nodes.forEach((n, i) => {
    const c = coords[i]!
    rectOf.set(n.id, {
      x: r2((pad + c.col * (boxW + gapX)) * sx),
      y: r2((pad + c.row * (boxH + gapY)) * sy),
      w: r2(boxW * sx),
      h: r2(boxH * sy),
    })
  })

  for (const [from, to, lbl] of g.edges) {
    const a = rectOf.get(from)
    const b = rectOf.get(to)
    if (!a || !b) continue
    const x1 = dir === 'LR' ? a.x + a.w : a.x + a.w / 2
    const y1 = dir === 'LR' ? a.y + a.h / 2 : a.y + a.h
    const x2 = dir === 'LR' ? b.x : b.x + b.w / 2
    const y2 = dir === 'LR' ? b.y + b.h / 2 : b.y
    const mx = (x1 + x2) / 2
    const my = (y1 + y2) / 2
    const d =
      dir === 'LR'
        ? `M${r2(x1)} ${r2(y1)}C${r2(mx)} ${r2(y1)},${r2(mx)} ${r2(y2)},${r2(x2)} ${r2(y2)}`
        : `M${r2(x1)} ${r2(y1)}C${r2(x1)} ${r2(my)},${r2(x2)} ${r2(my)},${r2(x2)} ${r2(y2)}`
    primitives.push({
      kind: 'path',
      d,
      fill: 'none',
      stroke: { color: 'muted', width: 2 },
      markerEnd: true,
    })
    if (lbl) {
      labels.push({
        kind: 'text',
        text: lbl,
        x: r2(mx),
        y: r2(my - 6),
        anchor: 'middle',
        size: 11,
        font: 'sys:mono',
        fill: 'ink',
        halo: 'bg',
      })
    }
  }

  for (const n of nodes) {
    const r = rectOf.get(n.id)!
    const fill = n.fill ?? 'bg'
    const textFill: Color =
      fill === 'accent'
        ? 'on-accent'
        : fill === 'deep'
          ? 'on-deep'
          : fill === 'ink' || fill === 'brand'
            ? 'bg'
            : 'ink'
    const subFill: Color = textFill === 'ink' ? 'muted' : textFill
    primitives.push({
      kind: 'rect',
      x: r.x,
      y: r.y,
      w: r.w,
      h: r.h,
      r: 10,
      fill,
      stroke: { color: fill === 'bg' ? 'line' : fill, width: 1.5 },
    })
    primitives.push({
      kind: 'text',
      text: n.label,
      x: r2(r.x + r.w / 2),
      y: r2(r.y + (n.sub ? r.h * 0.44 : r.h * 0.54)),
      anchor: 'middle',
      size: 13,
      weight: 700,
      fill: textFill,
    })
    if (n.sub)
      primitives.push({
        kind: 'text',
        text: n.sub,
        x: r2(r.x + r.w / 2),
        y: r2(r.y + r.h * 0.72),
        anchor: 'middle',
        size: 11,
        font: 'sys:mono',
        fill: subFill,
      })
  }
  primitives.push(...labels)
  return { view, primitives }
}

function lowerContours(g: Extract<ShapeGeometry, { type: 'contours' }>): {
  view: [number, number]
  primitives: LoweredPrimitive[]
} {
  const view: [number, number] = g.view ?? [400, 260]
  const [vw, vh] = view
  const rnd = mulberry32(g.seed)
  const gx = 24
  const gy = 16
  const scale = clamp(g.scale ?? 1, 0.25, 4)
  // Smooth seeded trigonometric + noise field for organic topographic isolines.
  const modes = Array.from({ length: 5 }, () => ({
    fx: (0.8 + rnd() * 1.8) * scale,
    fy: (0.8 + rnd() * 1.8) * scale,
    px: rnd() * Math.PI * 2,
    py: rnd() * Math.PI * 2,
    w: 0.4 + rnd() * 0.6,
  }))
  const field: number[][] = Array.from({ length: gy + 1 }, (_, y) =>
    Array.from({ length: gx + 1 }, (_, x) => {
      const nx = x / gx
      const ny = y / gy
      let sum = 0
      for (const m of modes)
        sum +=
          m.w *
          Math.sin(nx * Math.PI * m.fx + m.px) *
          Math.cos(ny * Math.PI * m.fy + m.py)
      return sum
    }),
  )
  const flat = field.flat()
  const lo = Math.min(...flat)
  const hi = Math.max(...flat)
  const bands = clamp(Math.round(g.bands ?? 10), 2, 24)
  const cw = vw / gx
  const ch = vh / gy
  const primitives: LoweredPrimitive[] = []
  const interp = (a: number, b: number, level: number) =>
    Math.abs(b - a) < 1e-6 ? 0.5 : clamp((level - a) / (b - a), 0, 1)

  for (let b = 1; b < bands; b++) {
    const level = lo + ((hi - lo) * b) / bands
    let d = ''
    for (let y = 0; y < gy; y++) {
      for (let x = 0; x < gx; x++) {
        const v0 = field[y]![x]!
        const v1 = field[y]![x + 1]!
        const v2 = field[y + 1]![x + 1]!
        const v3 = field[y + 1]![x]!
        const mask =
          (v0 >= level ? 8 : 0) |
          (v1 >= level ? 4 : 0) |
          (v2 >= level ? 2 : 0) |
          (v3 >= level ? 1 : 0)
        if (mask === 0 || mask === 15) continue
        const top: [number, number] = [(x + interp(v0, v1, level)) * cw, y * ch]
        const right: [number, number] = [
          (x + 1) * cw,
          (y + interp(v1, v2, level)) * ch,
        ]
        const bot: [number, number] = [
          (x + interp(v3, v2, level)) * cw,
          (y + 1) * ch,
        ]
        const left: [number, number] = [
          x * cw,
          (y + interp(v0, v3, level)) * ch,
        ]
        const seg = (p: [number, number], q: [number, number]) => {
          d += `M${r2(p[0])} ${r2(p[1])}L${r2(q[0])} ${r2(q[1])}`
        }
        switch (mask) {
          case 1:
          case 14:
            seg(left, bot)
            break
          case 2:
          case 13:
            seg(bot, right)
            break
          case 3:
          case 12:
            seg(left, right)
            break
          case 4:
          case 11:
            seg(top, right)
            break
          case 5:
            seg(top, left)
            seg(bot, right)
            break
          case 6:
          case 9:
            seg(top, bot)
            break
          case 7:
          case 8:
            seg(top, left)
            break
          case 10:
            seg(top, right)
            seg(left, bot)
            break
        }
      }
    }
    if (d)
      primitives.push({
        kind: 'path',
        d,
        fill: 'none',
        stroke: {
          color: b % 3 === 0 ? 'brand' : 'ink',
          width: b % 3 === 0 ? 1.8 : 1,
        },
        opacity: r2(0.28 + 0.55 * (b / bands)),
      })
  }
  return { view, primitives }
}

/** A plain colour of a shape's paint: not 'none', not a gradient. */
const plainColor = (v: unknown): Color | undefined =>
  (typeof v === 'string' && v !== 'none') ||
  typeof (v as { style?: unknown } | null)?.style === 'string' ||
  Array.isArray((v as { mix?: unknown } | null)?.mix)
    ? (v as Color)
    : undefined

function lowerStamp(
  g: Extract<ShapeGeometry, { type: 'stamp' }>,
  shapeId: string,
  paint?: { fill?: unknown; stroke?: unknown },
): { view: [number, number]; primitives: LoweredPrimitive[] } {
  const view: [number, number] = g.view ?? [160, 160]
  const [vw, vh] = view
  const cx = vw / 2
  const cy = vh / 2
  const rOuter = Math.min(vw, vh) * 0.45
  const textSize = clamp(Math.round(rOuter * 0.19), 9, 22)
  // the glyphs stand outward from the path, so path radius plus size stays inside the ring
  // shortcut: a view under about 68 px cannot hold 9 px glyphs inside the ring; the path then keeps a 1 px floor
  const rText = Math.max(
    1,
    Math.min(rOuter * 0.74, rOuter * 0.9 - 2 - textSize),
  )
  const rInner = Math.max(0, Math.min(rOuter * 0.54, rText - 2))
  // the path is one turn: a text longer than it (0.6 em a character, monospace) is set smaller, never cut, and smaller still stays inside the ring
  const size = Math.min(
    textSize,
    Math.floor((2000 * Math.PI * r2(rText)) / (g.text.length * 0.6)) / 1000,
  )
  const rot = g.rotate ?? 0
  const primitives: LoweredPrimitive[] = []
  const ring: Color =
    plainColor((paint?.stroke as { color?: unknown } | undefined)?.color) ??
    'brand'
  if (g.teeth && g.teeth >= 8) {
    const n = g.teeth * 2
    const pts: string[] = []
    for (let i = 0; i < n; i++) {
      const a = (((360 * i) / n + rot) * Math.PI) / 180
      const r = i % 2 === 0 ? rOuter : rOuter * 0.9
      pts.push(`${r2(cx + r * Math.cos(a))},${r2(cy + r * Math.sin(a))}`)
    }
    primitives.push({
      kind: 'path',
      d: `M${pts.join('L')}Z`,
      fill: 'none',
      stroke: { color: ring, width: 2 },
    })
  } else {
    primitives.push({
      kind: 'ellipse',
      cx,
      cy,
      rx: rOuter,
      ry: rOuter,
      fill: 'none',
      stroke: { color: ring, width: 2.2 },
    })
  }
  if ((g.rings ?? 2) === 2)
    primitives.push({
      kind: 'ellipse',
      cx,
      cy,
      rx: rInner,
      ry: rInner,
      fill: 'none',
      stroke: { color: ring, width: 1.5 },
    })
  const trackId = `${shapeId.replace(/[^a-z0-9_-]/gi, '_')}-tp`
  primitives.push({
    kind: 'path',
    pathId: trackId,
    d: `M${r2(cx - rText)},${r2(cy)} A${r2(rText)},${r2(rText)} 0 1,1 ${r2(cx + rText)},${r2(cy)} A${r2(rText)},${r2(rText)} 0 1,1 ${r2(cx - rText)},${r2(cy)}`,
    fill: 'none',
  })
  primitives.push({
    kind: 'text',
    text: g.text,
    x: cx,
    y: cy,
    textPath: trackId,
    startOffset: '50%',
    anchor: 'middle',
    size,
    weight: 700,
    font: 'sys:mono',
    fill: ring,
  })
  if (g.center)
    primitives.push({
      kind: 'text',
      text: g.center,
      x: cx,
      y: r2(cy + rOuter * 0.08),
      anchor: 'middle',
      size: clamp(Math.round(rOuter * 0.28), 11, 32),
      weight: 800,
      fill: plainColor(paint?.fill) ?? 'ink',
    })
  return { view, primitives }
}

/** Lowers extended procedural/scene geometries into normalized SVG primitives. Returns null for legacy core geometries. */
export function lowerSceneGeometry(
  g: ShapeGeometry,
  marksProp?: unknown,
  shapeId = 's',
  paint?: { fill?: unknown; stroke?: unknown },
  page: ScenePage = {},
): { view: [number, number]; primitives: LoweredPrimitive[] } | null {
  switch (g.type) {
    case 'scene': {
      const view = g.view ?? [400, 240]
      const list = Array.isArray(marksProp) ? (marksProp as SceneMark[]) : []
      return { view, primitives: expandMarks(list, view).primitives }
    }
    case 'curve': {
      const view = g.view ?? [100, 100]
      return {
        view,
        primitives: [
          {
            kind: 'path',
            d: splinePath(g.points, g.closed, g.tension),
            fill: g.closed ? undefined : 'none',
          },
        ],
      }
    }
    case 'arc': {
      const view = g.view ?? [100, 100]
      return {
        view,
        primitives: [
          {
            kind: 'path',
            d: arcPath(
              g.cx ?? view[0] / 2,
              g.cy ?? view[1] / 2,
              g.r ?? Math.min(view[0], view[1]) * 0.45,
              g.start,
              g.end,
              g.inner ?? 0,
            ),
          },
        ],
      }
    }
    case 'wave': {
      const view = g.view ?? [400, 120]
      return {
        view,
        primitives: [{ kind: 'path', d: wavePath(view[0], view[1], g) }],
      }
    }
    case 'chart':
      return lowerChart(g, page)
    case 'diagram':
      return lowerDiagram(g)
    case 'contours':
      return lowerContours(g)
    case 'stamp':
      return lowerStamp(g, shapeId, paint)
    default:
      return null
  }
}
