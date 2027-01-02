/**
 * A form that waits for the visitor shows each site value its press sends, whoever sets it: a tool, another page, another tab or a block that
 * comes into sight. The visitor could not see otherwise what they send.
 */
import type {
  Color,
  Decl,
  GridSlot,
  Node,
  SiteDocument,
  SiteStyles,
} from '../document/index.ts'
import type { Frame } from '../document/motion.ts'
import { asDrawn } from '../document/languages.ts'
import {
  declPaths,
  declsOf,
  ENDS,
  WIDTH_LAYERS,
  type WidthLayer,
} from '../document/layers.ts'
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
/** The narrowest window of each width layer, and of a page with none: a phone less what its page keeps clear at the sides. */
const VIEWS = [
  ['base', ENDS.tablet + 1],
  ['tablet', ENDS.md + 1],
  ['md', ENDS.sm + 1],
  ['sm', ENDS.phone + 1],
  ['phone', 360],
] as const
/** The px that the page, a clip or a control, which cuts its words itself, has to leave for a value. */
const LEAST = 80
/** The same for a control of plain words, such as a quantity or a short code: a number of four digits shows whole in it. */
const LEAST_TYPED = 64
/** The side padding of its own, left and right together, that a control has room for within that. */
const INNER = 32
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
        d.truncate ||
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

/** What holds on a block in one window: its base with the width layers there, and each state, scheme or container width that fits it over that. */
const looksIn = (s: Node['style'], view: string, page: number): Decl[] => {
  const widths: readonly string[] = WIDTH_LAYERS.slice(
    0,
    WIDTH_LAYERS.indexOf(view as WidthLayer) + 1,
  )
  const wider = s?.atWidth?.filter(x => x.min > page).map(x => x.decl)
  const all = declPaths(s)
    .filter(([, d]) => !wider?.includes(d))
    .map(([path, d]) => [path.slice(6), d] as const)
  const base = Object.assign(
    {},
    ...all.flatMap(([k, d]) => (k === 'base' || widths.includes(k) ? [d] : [])),
  ) as Decl
  return [
    base,
    ...all.flatMap(([k, d]) =>
      ['base', 'print', ...WIDTH_LAYERS].includes(k) ? [] : [{ ...base, ...d }],
    ),
  ]
}

/** Why a value has too little room: the block and the style that take the most of it, the px left of the px needed, and the window. */
type Tight = {
  id: string
  key: string
  left: number
  least: number
  page: number
}

/**
 * Where widths, side margins and side paddings, from the page down to the text, leave too little of it in the page, in a clip or in a control.
 * An estimate: a share of a row or of a grid (`fr`, `fit`) counts as all the room there is.
 */
const squeezed = (
  up: Spot[],
  { styles }: Site,
  form: number,
): Tight | undefined => {
  const [{ node: said }] = up as [Spot]
  const control = said.kind === 'field' && !tickOf(said.props, said.style).tick
  const least =
    control &&
    said.props?.input !== 'select' &&
    said.props?.input !== 'date' &&
    said.props?.input !== 'time'
      ? LEAST_TYPED
      : LEAST
  const views: (readonly [string, number])[] = [
    ...VIEWS,
    // a block with a look of its own from some width has it in a window as narrow as that
    ...up.flatMap(({ node }) =>
      (node.style?.atWidth ?? []).flatMap(({ min }) => {
        const view = VIEWS.find(([, page]) => page <= min)
        return view ? [[view[0], min] as const] : []
      }),
    ),
  ]
  for (const [view, page] of views) {
    let room: number = page
    let cuts = [{ wide: room, left: 0, right: 0 }]
    let took: { id: string; key: string; px: number }[] = []
    /** A width is the reason only where it is too small itself; in one with room enough, what the sides take is. */
    const narrow = (id: string, key: string, from: number, to: number) =>
      took.push({
        id,
        key,
        px: from >= least && to < least ? Infinity : 0,
      })
    const px = (x: unknown, none: number): number =>
      typeof x === 'number'
        ? x
        : !isObj(x)
          ? none
          : 'step' in x
            ? styles.space[x.step as keyof SiteStyles['space']]
            : 'fillLess' in x
              ? room - (x.fillLess as number)
              : (x.n as number) *
                { px: 1, '%': room / 100, ch: 8, vw: page / 100, vh: 8 }[
                  x.unit as 'px'
                ]
    /** The column of a grid that a block stands in, or the widest where another block may be left out or stand elsewhere. */
    const column = ({ props, children = [] }: Node, d: Decl, node: Node) => {
      const { cols, tabletCols, phoneCols } = props ?? {}
      const other =
        view === 'base'
          ? undefined
          : ((view === 'phone' ? phoneCols : undefined) ?? tabletCols)
      // a count of its own for a narrow window takes the place of the columns
      if (!d.columns || (other !== undefined && other !== cols)) return room
      const each = d.columns.map(t =>
        !isObj(t) || 'fr' in t
          ? room
          : 'min' in t
            ? Math.max(px(t.min, 0), px(t.max, room))
            : px(t, room),
      )
      let at = 0
      for (const k of children) {
        const { cols: span = 1, rows = 1 } = (k.slot ?? {}) as GridSlot
        if (
          d.areas ||
          (rows > 1 && k !== node) ||
          k.repeat ||
          k.showIf ||
          k.showIfAny ||
          k.hide ||
          k.props?.layer ||
          declsOf(k.style).some(
            x =>
              x.hidden ||
              x.order ||
              x.position === 'absolute' ||
              x.position === 'fixed',
          )
        )
          break
        if (at + span > each.length) at = 0
        if (k === node)
          return each.slice(at, at + span).reduce((sum, x) => sum + x, 0)
        at += span
      }
      return Math.max(...each)
    }
    for (const [i, { node }] of [...up.entries()].reverse()) {
      const looks = looksIn(node.style, view, page)
      const around = up[i + 1]?.node
      if (node.props?.layer || looks.every(d => d.position === 'fixed')) {
        room = page
        cuts = [{ wide: room, left: 0, right: 0 }]
        took = []
      } else if (around?.kind === 'grid') {
        const all = room
        room = Math.min(
          ...looksIn(around.style, view, page).map(d =>
            column(around, d, node),
          ),
        )
        narrow(around.id, 'columns', all, room)
      }
      const side = (key: 'margin' | 'padding', at: 1 | 3) =>
        Math.max(
          0,
          ...looks.map(d => px(Array.isArray(d[key]) ? d[key][at] : d[key], 0)),
        )
      const push = (key: 'margin' | 'padding') => {
        const [right, left] = [side(key, 1), side(key, 3)]
        for (const c of cuts) {
          c.left += left
          c.right += right
        }
        took.push({ id: node.id, key, px: left + right })
        return left + right
      }
      const free = room - push('margin')
      const wides = looks.map(d =>
        Math.max(
          Math.min(px(d.width, free), px(d.maxWidth, page)),
          d.minWidth === 'fill' ? free : px(d.minWidth, 0),
        ),
      )
      // a form, or a side bar round it, that is shut to nothing and clips hides the button too
      const open =
        i < form
          ? wides
          : wides.filter((w, n) => w > 0 || looks[n]!.overflow !== 'clip')
      const wide = open.length ? Math.min(...open) : 0
      const key = looks.some(d => px(d.width, free) === wide)
        ? 'width'
        : 'maxWidth'
      narrow(node.id, key, free, wide)
      if (control && !i) {
        const own = side('padding', 1) + side('padding', 3)
        took.push({ id: node.id, key: 'padding', px: own })
        const inner = Math.max(0, own - INNER)
        cuts.push({ wide: wide - inner, left: 0, right: 0 })
        for (const { input } of looks)
          if (input?.width !== undefined) {
            narrow(node.id, 'input.width', wide, input.width)
            cuts.push({ wide: input.width - inner, left: 0, right: 0 })
          }
      } else {
        if (looks.some(d => d.overflow === 'clip'))
          cuts.push({ wide, left: 0, right: 0 })
        room = Math.max(0, wide - push('padding'))
      }
    }
    const left = Math.min(...cuts.map(c => c.wide - Math.max(c.left, c.right)))
    if (left < least) {
      const { id, key } = took.reduce((a, b) => (b.px > a.px ? b : a))
      return { id, key, left: Math.max(0, Math.round(left)), least, page }
    }
  }
  return undefined
}

/**
 * Whether the text, the form or any block around them can cut the text off while the button still shows: by a shape, or by a clip whose own height, or that of a block between it and the text, has a limit, or that has such a block out of the flow. The clipping block itself may be, unless it is `held`: it grows with its words. What hides or folds the form hides the button too, and what scrolls can be scrolled.
 */
const cutOff = (up: Spot[]) =>
  up.some(({ node }, i) => {
    const own = declsOf(node.style)
    return (
      own.some(cropped) ||
      (own.some(d => d.overflow === 'clip') &&
        (own.some(d => d.height === 'fill') ||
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

/** Whether a text or a field is there with the form, whole and in sight, in every state. Where only the room is missing, `tight` gets the reason. */
const inSight = (
  form: Spot,
  spots: Spot[],
  s: Spot,
  site: Site,
  tight: Tight[],
) => {
  const up = chain(s)
  const at = up.indexOf(form)
  const frames = framesOf(up, at, spots, site.registry)
  if (
    at < 0 ||
    !up.slice(0, at).every(a => drawn(a.node, site)) ||
    cutOff(up) ||
    !frames.every(f => rests(f.frame, site)) ||
    faded(up, at, frames)
  )
    return false
  const why = squeezed(up, site, at)
  if (why) tight.push(why)
  return !why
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

const shows = (
  form: Spot,
  spots: Spot[],
  value: string,
  site: Site,
  tight: Tight[],
) =>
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
      inSight(form, spots, s, site, tight)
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
      ...Object.entries(s.node.live?.send ?? {}).flatMap(([sent, x]) => {
        const tight: Tight[] = []
        return 'value' in x && !shows(s, spots, x.value, site, tight)
          ? [
              {
                form: s.node,
                field: undefined,
                value: x.value,
                path: `live.send.${sent}`,
                tight: tight[0],
              },
            ]
          : []
      }),
      ...following(s, spots).flatMap(({ field, value }) => {
        const tight: Tight[] = []
        return inSight(s, spots, field, site, tight) ||
          shows(s, spots, value, site, tight)
          ? []
          : [
              {
                form: s.node,
                value,
                field: field.node,
                path: 'bind',
                tight: tight[0],
              },
            ]
      }),
    ])
  })
