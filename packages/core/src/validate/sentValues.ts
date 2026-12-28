/**
 * A form that waits for the visitor shows each site value its press sends, whoever sets it: a tool, another page, another tab or a block that
 * comes into sight. The visitor could not see otherwise what they send.
 */
import type { Color, Decl, Node, SiteDocument } from '../document/index.ts'
import type { Frame } from '../document/motion.ts'
import { declsOf } from '../document/layers.ts'
import { reasonOf } from '../document/required.ts'
import { isObj } from '../document/rules.ts'
import { resolveEffect } from '../registry/effect.ts'
import type { Registry } from '../registry/index.ts'
import { chain, type Spot } from './effects.ts'
import { compose } from './origins.ts'

/** How far a style or a motion may take the text from its place, at most, and still leave it to be seen. */
const NEAR = { px: 24, '%': 10, ch: 2, vw: 2, vh: 2 }
/** How far in from an edge an `inset` may put it: further in, it is out again on a small window. */
const INSIDE = { px: 200, '%': 50, ch: 20, vw: 50, vh: 50 }
const TURN = 10
const SMALLEST = 0.75
const LARGEST = 1.5
const FAINTEST = 0.5

const turned = (deg = 0) => Math.abs(deg - 360 * Math.round(deg / 360)) > TURN
const sized = (x = 1) => x < SMALLEST || x > LARGEST
/** Whether a length, a number of px or one of the site's spacing steps takes the text too far back, or forward if `max` says how far. */
const far = (x: unknown, max?: Record<string, number>): boolean => {
  if (x === 'fill') return max !== undefined
  const { n, unit } = (typeof x === 'number' ? { n: x, unit: 'px' } : x) as {
    n?: number
    unit?: keyof typeof NEAR
  }
  return n !== undefined && (n < -NEAR[unit!] || (!!max && n > max[unit!]!))
}
const faint = (c: Color | undefined, alpha = 1) =>
  alpha *
    (typeof c === 'string' && c.length === 9
      ? parseInt(c.slice(7), 16) / 255
      : isObj(c) && 'alpha' in c
        ? c.alpha
        : 1) <
  FAINTEST

/** Whether a style takes the text away from where it stands, turns or mirrors it, or paints it so that it is not to be read. */
const displaced = (d: Decl) =>
  Object.values(d.inset ?? {}).some(x => far(x, INSIDE)) ||
  far(d.move?.x ?? 0, NEAR) ||
  far(d.move?.y ?? 0, NEAR) ||
  [d.margin ?? 0].flat().some(x => far(x)) ||
  turned(d.rotate) ||
  turned(d.skew?.x) ||
  turned(d.skew?.y) ||
  sized(d.scale) ||
  d.flip ||
  (d.z ?? 0) < 0 ||
  (d.filter?.brightness ?? 1) < FAINTEST ||
  faint(d.color) ||
  (d.textFill &&
    (faint(d.textFill.from, d.textFill.fromAlpha) ||
      faint(d.textFill.to, d.textFill.toAlpha)))

/** Whether blocks inside each other make the text too faint or too small together. */
const faded = (blocks: Spot[]) =>
  (
    [
      ['opacity', FAINTEST],
      ['scale', SMALLEST],
    ] as const
  ).some(
    ([key, least]) =>
      blocks.reduce(
        (all, { node }) =>
          all * Math.min(1, ...declsOf(node.style).map(d => d[key] ?? 1)),
        1,
      ) < least,
  )

/** Whether the end of a motion leaves the text to be seen. */
const rests = (f: Frame) =>
  (f.opacity ?? 1) >= FAINTEST &&
  !sized(f.scale) &&
  !sized(f.scaleX) &&
  !far(f.xPx ?? 0, NEAR) &&
  !far(f.yPx ?? 0, NEAR) &&
  !far({ n: f.xPercent ?? 0, unit: '%' }, NEAR) &&
  !turned(f.rotateDeg) &&
  (f.blur ?? 0) <= 1

const cropped = (d: Decl) => d.clip || d.cut || d.mask || d.fade

/** Whether nothing in or on a block hides or cuts what it holds, in any width, scheme or state. */
function drawn(n: Node): boolean {
  const { layer, foldOn } = n.props ?? {}
  return !(
    // its module empties it when it starts
    n.kind === 'island' ||
    n.showIf ||
    n.showIfAny ||
    n.repeat ||
    n.each ||
    layer !== undefined ||
    // the visitor can fold it, also when it starts open
    (n.kind === 'details' ? foldOn : (foldOn ?? 'never')) !== 'never' ||
    reasonOf(n) ||
    declsOf(n.style).some(
      d =>
        d.clampLines !== undefined ||
        d.nowrap ||
        d.appearAfter !== undefined ||
        (d.overflow ?? 'visible') !== 'visible' ||
        cropped(d) ||
        displaced(d),
    )
  )
}

const limits = (d: Decl) => isObj(d.height) || isObj(d.maxHeight)

/**
 * Whether the form or a block around it can cut the text off while the button still shows: by a shape, or by a clip whose own height, or that
 * of a block between it and the text, has a limit. What hides or folds the form hides the button too, and what scrolls can be scrolled.
 */
const cutOff = (up: Spot[], form: number) =>
  up.some(({ node }, i) => {
    if (i < form) return false
    const own = declsOf(node.style)
    return (
      own.some(cropped) ||
      (own.some(d => d.overflow === 'clip') &&
        (own.some(d => d.height === 'fill') ||
          up.slice(0, i + 1).some(a => declsOf(a.node.style).some(limits))))
    )
  })

/**
 * Whether a motion can leave the text, the form or a block between them faded, moved or scaled. One that plays once is judged by where it ends;
 * any other (a loop, a scroll, a hover) can stand at either end when the visitor presses.
 */
const strays = (up: Spot[], form: number, spots: Spot[], registry: Registry) =>
  up.some(({ node: { motion } }, i) => {
    if (!motion || 'gpu' in motion) return false
    const steps =
      'steps' in motion
        ? motion.steps
        : resolveEffect(
            registry.effect(motion.effect),
            motion.settings,
            () => {},
          )
    const once =
      (motion.trigger === 'load' || motion.trigger === 'enter-view') &&
      !motion.repeat
    const ends = new Map<string, Frame>()
    for (const { target, from, to } of steps ?? []) {
      const at =
        target === 'children'
          ? i - 1
          : target === 'path'
            ? Infinity
            : typeof target === 'string'
              ? i
              : up.findIndex(a => a.node.id === target.id)
      // an id that no block has is in doubt
      const unknown = isObj(target) && !spots.some(a => a.node.id === target.id)
      if (!unknown && (at < 0 || at > form)) continue
      if (!once && !(rests(from) && rests(to))) return true
      const key = JSON.stringify(target)
      ends.set(key, { ...ends.get(key), ...to })
    }
    return [...ends.values()].some(f => !rests(f))
  })

const shows = (form: Spot, spots: Spot[], value: string, registry: Registry) =>
  spots.some(s => {
    const up = chain(s)
    const at = up.indexOf(form)
    const runs = s.node.props?.runs
    return (
      s.node.kind === 'text' &&
      Array.isArray(runs) &&
      (runs as Record<string, unknown>[]).some(
        r =>
          isObj(r) &&
          !r.br &&
          !r.math &&
          isObj(r.bind) &&
          r.bind.from === 'value' &&
          r.bind.field === value,
      ) &&
      at >= 0 &&
      up.slice(0, at).every(a => drawn(a.node)) &&
      !faded(up.slice(0, at)) &&
      !cutOff(up, at) &&
      !strays(up, at, spots, registry)
    )
  })

/** Each site value that a waiting form sends and does not show, on the pages as composed. */
export const unseenValues = (doc: SiteDocument, registry: Registry) =>
  doc.pages.flatMap(p => {
    const { spots } = compose(doc, registry, p.id)!
    return spots
      .filter(s => s.node.kind === 'form' && s.node.tool?.confirm === 'visitor')
      .flatMap(s =>
        Object.entries(s.node.live?.send ?? {}).flatMap(([sent, x]) =>
          'value' in x && !shows(s, spots, x.value, registry)
            ? [{ form: s.node, sent, value: x.value }]
            : [],
        ),
      )
  })
