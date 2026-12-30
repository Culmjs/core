import type { Frame, Node, Step } from '../document/index.ts'
import { stepMotions } from '../document/tree.ts'
import { colorCss, EASES } from '../style/decl.ts'
import { cssEase } from '../scripts/motionEase.ts'
import type { PackedTrack, Scene } from '../scripts/motionHost.ts'
import type { TextPlan } from '../scripts/motionText.ts'

type Part = 'path' | NonNullable<Scene['parts']>[number]['unit']
export type BoundStep = {
  step: Step
  targets: number[]
  part?: Part
  /** The token of the line that `along` follows. */
  line?: number
}
type Segment = { start: number; end: number; from: Keyframe; to: Keyframe }
type Channel = { segments: Segment[]; add: boolean; both: boolean }

const CLIPS = ['clipTop', 'clipRight', 'clipBottom', 'clipLeft'] as const
/** Nothing cut off, as a frame can be mixed with; at rest an open clip is `none`, which lets a shadow and a focus ring out. */
const OPEN = 'inset(0%)'

/** The CSS timing function of a step. */
export const easing = (e: Step['ease']): string =>
  Array.isArray(e)
    ? `cubic-bezier(${e.join(',')})`
    : e && Object.hasOwn(EASES, e)
      ? EASES[e as keyof typeof EASES]
      : cssEase(e as Parameters<typeof cssEase>[0])

/** What a frame leaves for the sides and axes that the next one does not name. */
export function keep(last: Frame, f: Frame) {
  if (f.scale !== undefined) last.scaleX = last.scaleY = f.scale
  for (const k of ['scaleX', 'scaleY', ...CLIPS] as const)
    if (f[k] !== undefined) last[k] = f[k]
}

export const scaleOf = (f: Frame, last: Frame): string | undefined =>
  f.scale !== undefined
    ? String(f.scale)
    : f.scaleX !== undefined || f.scaleY !== undefined
      ? `${f.scaleX ?? last.scaleX ?? 1} ${f.scaleY ?? last.scaleY ?? 1}`
      : undefined

export function clipOf(f: Frame, last: Frame): string | undefined {
  if (CLIPS.every(k => f[k] === undefined)) return
  const sides = CLIPS.map(k => f[k] ?? last[k] ?? 0)
  return sides.some(Boolean)
    ? `inset(${sides.map(n => `${n}%`).join(' ')})`
    : 'none'
}

/** A pair of clips with the open frame beside the end that is `none`: a clip and `none` do not mix. Each with its place, 0 to 1. */
export const clipFrames = (from: string, to: string): [string, number][] => [
  [from, 0],
  ...(from === 'none' && to !== 'none'
    ? [[OPEN, 0.0001] as [string, number]]
    : []),
  ...(to === 'none' && from !== 'none'
    ? [[OPEN, 0.9999] as [string, number]]
    : []),
  [to, 1],
]

/** The colours the motions of a block animate to, as the look's variables are found by them. */
export const motionRefs = (w: Node): string =>
  stepMotions(w)
    .flatMap(m => ('steps' in m ? m.steps : []))
    .flatMap(s => [s.from, s.to])
    .flatMap(f => [f.color, f.bg])
    .map(c => (c === undefined ? '' : colorCss(c)))
    .join('')

/** Independent translate axes add to the underlying CSS/WAAPI translate. Each
 * axis has a single piecewise curve per program (no double-add on later steps).
 * Individual properties leave the author's responsive `transform` intact. */
function channels(f: Frame, last: Frame) {
  const out: Record<string, Keyframe> = {}
  if (f.opacity !== undefined) out.opacity = { opacity: f.opacity }
  if (f.draw !== undefined) out.draw = { strokeDashoffset: String(1 - f.draw) }
  if (f.xPx !== undefined) out.x = { translate: `${f.xPx}px` }
  if (f.xPercent !== undefined) out.x = { translate: `${f.xPercent}%` }
  if (f.yPx !== undefined) out.y = { translate: `0px ${f.yPx}px` }
  if (f.yPercent !== undefined) out.y = { translate: `0px ${f.yPercent}%` }
  if (f.rotateDeg !== undefined) out.rotate = { rotate: `${f.rotateDeg}deg` }
  const scale = scaleOf(f, last),
    clip = clipOf(f, last)
  if (scale) out.scale = { scale }
  if (clip) out.clip = { clipPath: clip }
  if (f.color !== undefined) out.color = { color: colorCss(f.color) }
  if (f.bg !== undefined) out.bg = { backgroundColor: colorCss(f.bg) }
  if (f.blur !== undefined) out.blur = { filter: `blur(${f.blur}px)` }
  return out
}

/** The visitor receives finished WAAPI frames/timings. Lines/words/letters
 * need a measured count before later steps can be placed on this same clock. */
export function prepareTracks(
  bound: BoundStep[],
  reveals: ReadonlySet<number>,
): Pick<Scene, 'tracks' | 'parts' | 'duration' | 'text'> {
  if (bound.some(b => b.part && b.part !== 'path')) {
    // Fixed elements and each kind of split member have distinct scale
    // histories, even when the packed target token is 0 for all of them.
    const histories = new Map<Part | undefined, Map<number, Frame>>()
    const text: TextPlan = {}
    // a letter that waits beside its box would show in the room
    const room = bound.some(({ step: { from, to } }) =>
      [from.xPx, from.xPercent, to.xPx, to.xPercent].some(Boolean),
    )
      ? ''
      : ' cm-room'
    // A text that ends in its own place is whole again once all of it has arrived; one that ends elsewhere, turned or in another size stays cut off.
    const ends: Record<string, boolean> = {}
    for (const { part, step } of bound)
      if (part && part !== 'path')
        for (const [k, v] of Object.entries(step.to))
          if (/^([xy]P|rot|scale)/.test(k))
            ends[part + k] = v === (k.startsWith('scale') ? 1 : 0)
    const rests = Object.values(ends).every(Boolean)
    for (const { part, step } of bound)
      if (part && part !== 'path')
        text[part] ||= !step.mask
          ? ''
          : !rests && bound.every(b => b.part === part && b.step.mask)
            ? 'cm-clip' + room
            : 'cm-' + part + room
    const endpoints = new Map<string, string>()
    const seen = new Set<string>()
    let clipped = new Set<Part>()
    const parts: NonNullable<Scene['parts']> = bound.map(
      ({ step: s, targets, part, line }, i) => {
        const unit = part === 'path' ? undefined : part
        // A fixed block already includes all of its child offsets. For text,
        // stamp the prepared local track once per measured group at i * stagger.
        const step = { ...s, delayMs: 0, staggerMs: unit ? 0 : s.staggerMs }
        const scales = histories.get(unit) ?? new Map<number, Frame>()
        histories.set(unit, scales)
        // a step beside another keeps the other's mask on
        const next = new Set(s.with && clipped)
        if (unit && !text[unit]?.startsWith('cm-clip') && s.mask) next.add(unit)
        const f: Keyframe = {}
        for (const u of clipped) if (!next.has(u)) f['--cm-' + u] = 'visible'
        for (const u of next) if (!clipped.has(u)) f['--cm-' + u] = 'hidden'
        clipped = next
        const clip: PackedTrack[] | undefined = Object.keys(f).length
          ? [[[[0, 0]], [f, f], { duration: 0, fill: i ? 'forwards' : 'both' }]]
          : undefined
        return {
          ...fixedTracks(
            [{ step, targets, line }],
            unit ? undefined : reveals,
            // a step beside another shows its first frame until it starts, unless an earlier step left its property somewhere
            k => i === 0 || (!!s.with && !seen.has(k)),
            scales,
            endpoints,
            unit,
            seen,
          ),
          delay: s.delayMs ?? 0,
          ...(s.with && { with: true as const }),
          ...(unit && { unit, stagger: s.staggerMs ?? 0 }),
          ...(s.mask && { mask: true }),
          ...(clip && { clip }),
        }
      },
    )
    if (rests && clipped.size) {
      const f = Object.fromEntries(
        [...clipped].map(u => ['--cm-' + u, 'visible']),
      )
      parts.push({
        duration: 0,
        delay: 0,
        tracks: [],
        clip: [[[[0, 0]], [f, f], { duration: 0, fill: 'forwards' }]],
      })
    }
    return { duration: 0, tracks: [], text, parts }
  }
  return fixedTracks(bound, reveals, () => true)
}

function fixedTracks(
  bound: BoundStep[],
  reveals: ReadonlySet<number> | undefined,
  both: (key: string) => boolean,
  scales = new Map<number, Frame>(),
  endpoints?: Map<string, string>,
  unit?: Part,
  seen?: Set<string>,
) {
  const targets = new Map<number, Map<string, Channel>>()
  const routes: PackedTrack[] = []
  const placed = seen ?? new Set<string>()
  let duration = 0,
    start = 0
  for (const { step: s, targets: ids, line } of bound) {
    start = (s.with ? start : duration) + (s.delayMs ?? 0)
    const stagger = s.staggerMs ?? 0
    const ease = s.ease && s.ease !== 'linear' ? easing(s.ease) : undefined
    // the script reads the line and writes the keyframes, so the curve is of the whole step
    if (line) {
      // a block stands at the start of its line until its first step along one, and where that step left it until the next
      const first = ids.map(id => {
        const key = `${unit}:${id}:along`
        return both(key) && !placed.has(key) && !!placed.add(key)
      })
      for (const fresh of new Set(first))
        routes.push([
          ids.flatMap((id, i) =>
            first[i] === fresh ? [[id, start + i * stagger]] : [],
          ),
          [{ along: s.from.along! }, { along: s.to.along! }],
          {
            duration: s.durationMs,
            fill: fresh ? 'both' : 'forwards',
            ...(ease && { easing: ease }),
          },
          ,
          line,
        ] as unknown as PackedTrack)
    }
    for (const [i, id] of ids.entries()) {
      const by = targets.get(id) ?? new Map<string, Channel>()
      targets.set(id, by)
      const last = scales.get(id) ?? {}
      scales.set(id, last)
      const from = channels(s.from, last),
        to = channels(s.to, last)
      keep(last, s.to)
      for (const k of Object.keys(from)) {
        const key = `${unit}:${id}:${k}`
        // Each dynamically placed block persists. Encode its additive delta
        // against the preceding endpoint of this logical member and axis.
        if (endpoints && (k === 'x' || k === 'y')) {
          const before = endpoints.get(key)
          const value = (f: Keyframe) => String(f.translate).split(' ').at(-1)!
          endpoints.set(key, value(to[k]))
          if (before)
            for (const f of [from[k], to[k]])
              f.translate =
                (k === 'y' ? '0px ' : '') + `calc(${value(f)} - ${before})`
        }
        const c = by.get(k) ?? {
          segments: [],
          add: k === 'x' || k === 'y',
          both: both(key),
        }
        seen?.add(key)
        by.set(k, c)
        if (ease) from[k].easing = ease
        const t = start + i * stagger
        c.segments.push({
          start: t,
          end: t + s.durationMs,
          from: from[k],
          to: to[k],
        })
      }
    }
    duration = Math.max(
      duration,
      start + (ids.length - 1) * stagger + s.durationMs,
    )
  }
  const unique = new Map<string, PackedTrack>()
  for (const [id, by] of targets)
    for (const [channel, c] of by) {
      const seg = c.segments,
        delay = seg[0].start,
        span = seg.at(-1)!.end - delay
      const frames: Keyframe[] = []
      const push = (f: Keyframe, time: number) =>
        frames.push(
          channel === 'clip'
            ? { ...f, offset: +((time - delay) / span).toFixed(6) }
            : seg.length === 1
              ? f
              : { ...f, offset: (time - delay) / span },
        )
      for (const [j, s] of seg.entries()) {
        // Hold a previous endpoint through a gap; equal offsets then permit a jump.
        if (j && seg[j - 1].end < s.start) push(seg[j - 1].to, s.start)
        if (channel === 'clip')
          for (const [clipPath, at] of clipFrames(
            s.from.clipPath as string,
            s.to.clipPath as string,
          ))
            push(
              { ...(at < 1 ? s.from : s.to), clipPath },
              s.start + (s.end - s.start) * at,
            )
        else {
          push(s.from, s.start)
          push(s.to, s.end)
        }
      }
      const options: PackedTrack[2] = {
        duration: span,
        fill: c.both ? 'both' : 'forwards',
        ...(c.add && { composite: 'add' }),
      }
      const reveal = channel === 'opacity' && reveals?.has(id)
      const key = JSON.stringify([frames, options, reveal])
      const track: PackedTrack = unique.get(key) ?? [[], frames, options]
      if (reveal && !track[3])
        track[3] = frames.map(({ opacity, ...f }) => ({
          ...f,
          '--cm-alpha': opacity,
        }))
      track[0].push([id, delay])
      unique.set(key, track)
    }
  return { duration, tracks: [...unique.values(), ...routes] }
}
