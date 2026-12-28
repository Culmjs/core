/**
 * A form that waits for the visitor shows each site value its press sends, whoever sets it: a tool, another page, another tab or a block that
 * comes into sight. The visitor could not see otherwise what they send.
 */
import type { Decl, Node, SiteDocument } from '../document/index.ts'
import type { Frame } from '../document/motion.ts'
import { declsOf } from '../document/layers.ts'
import { reasonOf } from '../document/required.ts'
import { isObj } from '../document/rules.ts'
import { resolveEffect } from '../registry/effect.ts'
import type { Registry } from '../registry/index.ts'
import { chain, type Spot } from './effects.ts'
import { compose } from './origins.ts'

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
        cropped(d),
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

const REST: Frame = {
  opacity: 1,
  scale: 1,
  scaleX: 1,
  xPx: 0,
  yPx: 0,
  xPercent: 0,
  rotateDeg: 0,
  blur: 0,
}
const rests = (f: Frame) =>
  Object.entries(REST).every(([k, v]) => (f[k as keyof Frame] ?? v) === v)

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
