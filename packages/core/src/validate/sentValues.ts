/**
 * A form that waits for the visitor shows each site value its press sends, whoever sets it: a tool, another page, another tab or a block that
 * comes into sight. The visitor could not see otherwise what they send.
 */
import type {
  Color,
  Decl,
  Node,
  SiteDocument,
  SiteStyles,
} from '../document/index.ts'
import type { Frame } from '../document/motion.ts'
import { asDrawn } from '../document/languages.ts'
import { declsOf } from '../document/layers.ts'
import { reasonOf } from '../document/required.ts'
import { isObj } from '../document/rules.ts'
import { stepMotions } from '../document/tree.ts'
import { resolveEffect } from '../registry/effect.ts'
import type { Registry } from '../registry/index.ts'
import { tickOf } from '../style/openingPlan.ts'
import { chain, followed, waits, type Spot } from './effects.ts'
import { compose } from './origins.ts'

/** How far a style or a motion may take the text from its place, at most, and still leave it to be seen. */
const NEAR = { px: 24, '%': 10, ch: 2, vw: 2, vh: 2 }
/** The same for a margin at the sides, which takes a block out to the edges of a card with padding. */
const SIDE = { ...NEAR, px: 40 }
/** How far in from an edge an `inset` may put it: further in, it is out again on a small window. */
const INSIDE = { px: 200, '%': 50, ch: 20, vw: 50, vh: 50 }
/** How much room at a side may push it in: with more, a phone shows none of it, as the page cuts what stands out at its side. */
const ROOM = { px: 300, '%': 70 }
/** How wide a clip and the blocks around it have to be, at least, to show a value, and how wide a field, which cuts its words itself. */
const WIDE = { px: 120, '%': 20, ch: 8, vw: 20, vh: 20 }
const FIELD = { px: 48, '%': 10, ch: 4, vw: 10, vh: 10 }
/** A text as wide as the page turns and grows from its middle, so its first letters go furthest. */
const TURN = 5
const SMALLEST = 0.75
const LARGEST = 1.05
const FAINTEST = 0.5
const BRIGHTEST = 1.5

const turned = (deg = 0) => Math.abs(deg - 360 * Math.round(deg / 360)) > TURN
const sized = (x = 1) => x < SMALLEST || x > LARGEST
/** Whether a length, a number of px or one of the site's spacing steps takes the text too far back, or forward if `max` says how far. */
const far = (
  x: unknown,
  max?: Record<string, number>,
  back = NEAR,
): boolean => {
  if (x === 'fill') return max !== undefined
  const { n, unit } = (typeof x === 'number' ? { n: x, unit: 'px' } : x) as {
    n?: number
    unit?: keyof typeof NEAR
  }
  return n !== undefined && (n < -back[unit!] || (!!max && n > max[unit!]!))
}
/** Whether a width leaves less than `least`. */
const narrow = (d: Decl, least: Record<string, number>) =>
  [d.width, d.maxWidth].some(
    x =>
      isObj(x) &&
      ('fillLess' in x ? x.fillLess > ROOM.px : x.n < least[x.unit]!),
  )
/** What a block only names: the effects of the registry, and the styles of the site. */
type Site = { registry: Registry; styles: SiteStyles }
const hexAlpha = (hex = '') =>
  hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1
/** How much of a colour is painted, in the scheme that shows less of it. One derived for the dark keeps its alpha. */
const alphaOf = (c: Color | undefined, { styles }: Site): number => {
  if (typeof c === 'string') return hexAlpha(c)
  if (!isObj(c)) return 1
  const named = (id: string) => {
    const own = styles.colors.find(x => x.id === id)
    return Math.min(hexAlpha(own?.value), hexAlpha(own?.darkValue))
  }
  if ('mix' in c) {
    const [a, b, percent] = c.mix
    return (named(a.style) * (100 - percent) + named(b.style) * percent) / 100
  }
  return named(c.style) * ('alpha' in c ? c.alpha : 1)
}
const faint = (c: Color | undefined, site: Site, alpha = 1) =>
  alpha * alphaOf(c, site) < FAINTEST

/** Whether a style takes the text away from where it stands, turns or mirrors it, or paints it so that it is not to be read. */
const displaced = (d: Decl, site: Site) =>
  Object.values(d.inset ?? {}).some(x => far(x, INSIDE)) ||
  far(d.move?.x ?? 0, NEAR) ||
  far(d.move?.y ?? 0, NEAR) ||
  [d.margin ?? 0]
    .flat()
    .some((x, i) => far(x, undefined, i % 2 ? SIDE : NEAR)) ||
  [d.margin, d.padding].some(x =>
    (Array.isArray(x) ? [x[1], x[3]] : [x ?? 0]).some(side =>
      far(side, ROOM, SIDE),
    ),
  ) ||
  turned(d.rotate) ||
  turned(d.skew?.x) ||
  turned(d.skew?.y) ||
  sized(d.scale) ||
  d.flip ||
  (d.z ?? 0) < 0 ||
  // a full turn, again and again
  d.animate === 'spin' ||
  // whether words are left depends on what is behind them
  d.blend !== undefined ||
  (d.filter?.brightness ?? 1) < FAINTEST ||
  (d.filter?.brightness ?? 1) > BRIGHTEST ||
  (d.filter?.contrast ?? 1) < FAINTEST ||
  faint(d.color, site) ||
  // the words in a field, and the first letter of a text
  faint(d.input?.color, site) ||
  (isObj(d.dropCap) && faint(d.dropCap.color, site)) ||
  // hollow letters are their outline
  (d.textStroke &&
    d.textStroke.hollow !== false &&
    faint(d.textStroke.color, site)) ||
  (d.textFill &&
    (faint(d.textFill.from, site, d.textFill.fromAlpha) ||
      faint(d.textFill.to, site, d.textFill.toAlpha)))

/** Whether the end of a motion leaves the text to be seen. */
const rests = (f: Frame, site: Site) =>
  (f.opacity ?? 1) >= FAINTEST &&
  !sized(f.scale) &&
  !sized(f.scaleX) &&
  !sized(f.scaleY) &&
  !far(f.xPx ?? 0, NEAR) &&
  !far(f.yPx ?? 0, NEAR) &&
  !far({ n: f.xPercent ?? 0, unit: '%' }, NEAR) &&
  !far({ n: f.yPercent ?? 0, unit: '%' }, NEAR) &&
  !f.clipTop &&
  !f.clipRight &&
  !f.clipBottom &&
  !f.clipLeft &&
  !faint(f.color, site) &&
  // on a line of its own, wherever that leads
  f.along === undefined &&
  !turned(f.rotateDeg) &&
  (f.blur ?? 0) <= 1

const cropped = (d: Decl) => d.clip || d.cut || d.mask || d.fade

/** Whether nothing in or on a block hides or cuts what it holds, in any width, scheme or state. */
function drawn(n: Node, site: Site): boolean {
  const { layer, foldOn, visuallyHidden, textStyle } = n.props ?? {}
  const named =
    n.kind === 'text' && site.styles.text.find(x => x.id === textStyle)?.decl
  return !(
    // its module empties it when it starts
    n.kind === 'island' ||
    n.showIf ||
    n.showIfAny ||
    n.repeat ||
    n.each ||
    layer !== undefined ||
    visuallyHidden === true ||
    // the visitor can fold it, also when it starts open
    (n.kind === 'details' ? foldOn : (foldOn ?? 'never')) !== 'never' ||
    reasonOf(n) ||
    // the block's own base wins over the text style it names
    [{ ...named, ...n.style?.base }, ...declsOf(n.style)].some(
      d =>
        d.clampLines !== undefined ||
        d.nowrap ||
        d.appearAfter !== undefined ||
        d.overflow?.startsWith('scroll') ||
        displaced(d, site),
    )
  )
}

/** Whether a clip on or around the block may not grow with the text in it. */
const limits = (d: Decl) =>
  isObj(d.height) ||
  isObj(d.maxHeight) ||
  d.aspect !== undefined ||
  d.rows?.some(
    row => isObj(row) && ('n' in row || ('max' in row && isObj(row.max))),
  )

/** Whether a block is out of the flow, so that what is around it does not grow with it. */
const loose = (d: Decl) =>
  d.position === 'absolute' ||
  d.position === 'fixed' ||
  d.float !== undefined ||
  d.pin !== undefined

/** Whether a block may be held by its top and its bottom, which gives it a height of its own: the place in one layer, an edge in another. */
const held = (own: Decl[]) =>
  own.some(d => d.position === 'absolute' || d.position === 'fixed') &&
  own.some(d => d.inset?.top !== undefined) &&
  own.some(d => d.inset?.bottom !== undefined)

/**
 * Whether the text, the form or any block around them can cut the text off while the button still shows: by a shape, or by a clip that is narrow or stands in a
 * narrow block, or whose own height, or that of a block between it and the text, has a limit, or that has such a block out of the flow. The clipping block itself may be, unless it is `held`: it grows with its words. What hides or folds the form hides the button too, and what scrolls can be scrolled.
 */
const cutOff = (up: Spot[]) => {
  const [{ node: said }] = up as [Spot]
  const control = said.kind === 'field' && !tickOf(said.props, said.style).tick
  const slim = (from: number, least: Record<string, number>) =>
    up.slice(from).some(a => declsOf(a.node.style).some(d => narrow(d, least)))
  if (control && slim(0, FIELD)) return true
  return up.some(({ node }, i) => {
    const own = declsOf(node.style)
    return (
      own.some(cropped) ||
      (own.some(d => d.overflow === 'clip') &&
        (own.some(d => d.height === 'fill') ||
          // words that stand out of a narrow block in a wide clip are still seen
          (!control && slim(i, WIDE)) ||
          held(own) ||
          up
            .slice(0, i + 1)
            // a text control holds its words itself, however low it is; those of a tick or a choice run out of its box
            .some(
              a =>
                (a.node.kind !== 'field' ||
                  a.node === node ||
                  tickOf(a.node.props, a.node.style).tick) &&
                declsOf(a.node.style).some(limits),
            ) ||
          up.slice(0, i).some(a => declsOf(a.node.style).some(loose))))
    )
  })
}

/**
 * Where a motion can leave the text, the form or a block between them, each with its place in `up`. One that plays once leaves it where it
 * ends; any other (a loop, a scroll, a hover) can stand at either end when the visitor presses.
 */
const framesOf = (
  up: Spot[],
  form: number,
  spots: Spot[],
  registry: Registry,
) =>
  up.flatMap((owner, i) =>
    stepMotions(owner.node).flatMap(motion => {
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
      const frames: { at: number; frame: Frame }[] = []
      const ends = new Map<string, { at: number; frame: Frame }>()
      for (const { target, from, to } of steps ?? []) {
        let at =
          target === 'children' ? i - 1 : target === 'path' ? Infinity : i
        if (isObj(target)) {
          // a named effect has the id a block had before a piece or an insert put a prefix to it
          const named = ({ node: { id } }: Spot) =>
            id === target.id || id.endsWith(`.${target.id}`)
          at = up.slice(0, i).findIndex(named)
          // an id that no block below this one has is in doubt, and counts as the text's
          if (
            at < 0 &&
            !spots.some(s => named(s) && chain(s.up).includes(owner))
          )
            at = 0
        }
        if (at < 0 || at > form) continue
        if (!once) frames.push({ at, frame: from }, { at, frame: to })
        const key = JSON.stringify(target)
        ends.set(key, { at, frame: { ...ends.get(key)?.frame, ...to } })
      }
      return [...frames, ...ends.values()]
    }),
  )

/** Whether styles and motions of blocks inside each other make the text too faint or too small together. */
const faded = (up: Spot[], form: number, frames: ReturnType<typeof framesOf>) =>
  (
    [
      ['opacity', FAINTEST],
      ['scale', SMALLEST],
    ] as const
  ).some(
    ([key, least]) =>
      up
        .slice(0, form)
        .reduce(
          (all, { node }, i) =>
            all *
            Math.min(1, ...declsOf(node.style).map(d => d[key] ?? 1)) *
            Math.min(
              1,
              ...frames.filter(f => f.at === i).map(f => f.frame[key] ?? 1),
            ),
          1,
        ) < least,
  )

/** Whether a text or a field is there with the form, whole and in sight, in every state. */
const inSight = (form: Spot, spots: Spot[], s: Spot, site: Site) => {
  const up = chain(s)
  const at = up.indexOf(form)
  const frames = framesOf(up, at, spots, site.registry)
  return (
    at >= 0 &&
    up.slice(0, at).every(a => drawn(a.node, site)) &&
    !cutOff(up) &&
    frames.every(f => rests(f.frame, site)) &&
    !faded(up, at, frames)
  )
}

/**
 * Whether a linked run is painted too faint: in its own colour, or in one that links may have there. A colour in the base of a block hides those
 * further out; one in another layer does not, as they show when the layer does not hold.
 */
const faintLink = (run: Record<string, unknown>, s: Spot, site: Site) => {
  if (!run.link && !run.bindHref) return false
  if ((run.style as Decl | undefined)?.color !== undefined) return false
  const up = chain(s).map(a => a.node.style)
  const last = up.findIndex(x => x?.base?.links?.color !== undefined)
  return [
    ...up.slice(0, last < 0 ? undefined : last + 1).flatMap(declsOf),
    ...(last < 0 ? [site.styles] : []),
  ].some(({ links }) => links?.color !== 'inherit' && faint(links?.color, site))
}

const shows = (form: Spot, spots: Spot[], value: string, site: Site) =>
  spots.some(s => {
    const runs = s.node.props?.runs
    return (
      s.node.kind === 'text' &&
      Array.isArray(runs) &&
      // no state puts other words in the place of a value (`when`)
      (runs as Record<string, unknown>[]).some(
        r =>
          isObj(r) &&
          !r.br &&
          !r.math &&
          isObj(r.bind) &&
          r.bind.from === 'value' &&
          r.bind.field === value &&
          !(r.style as Decl | undefined)?.nowrap &&
          !displaced((r.style ?? {}) as Decl, site) &&
          !faintLink(r, s, site),
      ) &&
      inSight(form, spots, s, site)
    )
  })

/** The fields that a waiting form sends and that follow a site value: they send it as long as the visitor has not changed them. */
const following = (form: Spot, spots: Spot[]) => {
  const send = form.node.live?.send
  const sent = Object.values(send ?? {}).map(x => 'field' in x && x.field)
  return spots.flatMap(s => {
    const value = followed(s.node)
    return value !== undefined &&
      chain(s).includes(form) &&
      // a static form posts every field it holds
      (!form.node.live || sent.includes(s.node.props?.key as string))
      ? [{ field: s, value }]
      : []
  })
}

/** Each site value that a waiting form sends and does not show, on the pages as composed. */
export const unseenValues = (
  doc: SiteDocument,
  registry: Registry,
  styles: SiteStyles,
) =>
  doc.pages.flatMap(p => {
    const { spots } = compose(asDrawn(doc, p), registry, p.id)!
    const site = { registry, styles }
    return spots.filter(waits).flatMap(s => [
      ...Object.entries(s.node.live?.send ?? {}).flatMap(([sent, x]) =>
        'value' in x && !shows(s, spots, x.value, site)
          ? [
              {
                form: s.node,
                field: undefined,
                value: x.value,
                path: `live.send.${sent}`,
              },
            ]
          : [],
      ),
      ...following(s, spots).flatMap(({ field, value }) =>
        inSight(s, spots, field, site) || shows(s, spots, value, site)
          ? []
          : [{ form: s.node, value, field: field.node, path: 'bind' }],
      ),
    ])
  })
