import { whenDecls, WIDTH_LAYERS, WRITE_ORDER } from '../document/layers.ts'
import type { Component, Node } from '../document/index.ts'
import { isObj } from '../document/rules.ts'
import { isClear } from '../style/decl.ts'
import { tickOf } from '../style/openingPlan.ts'
import { add, addComposed, type Ctx, type Tree } from './common.ts'

type Decl = Record<string, unknown>
type Layer = { name: string; path: string; decl: Decl; raw: Decl }

const DARK = new Set(['dark', 'darkHover', 'darkFocus'])
/** The layers a focused node is drawn by in each scheme: dark paints over what light wrote, so `focus` still applies. */
const FOCUS = { light: ['focus'], dark: ['focus', 'darkFocus'] }
/** Layers that never take the mark: `pressed` is momentary, and a disabled control or button cannot take focus. */
const MOMENTARY = new Set(['pressed', 'disabled'])
const clear = isClear
const num = (v: unknown) => (typeof v === 'number' ? v : 0)
/** A shadow draws when a layer of it has a blur, a spread above 0 or an offset, in a colour that is not fully clear; a site shadow is not read here. */
const shadowDraws = (v: unknown): boolean =>
  typeof v === 'string' ||
  (Array.isArray(v)
    ? v.some(shadowDraws)
    : isObj(v) &&
      ('style' in v ||
        (!clear(v.color) &&
          (num(v.blur) > 0 ||
            num(v.spread) > 0 ||
            num(v.x) !== 0 ||
            num(v.y) !== 0))))
/** The keys `declCss` writes each ring's property from, in its order: `surface` writes both. A test pins this to every key whose CSS writes a border or a box-shadow. A details' `summary` is one: its `shadow` is the ring (`DETAILS_RING`). */
export const RING_KEYS = {
  shadow: ['surface', 'shadow', 'summary'],
  border: [
    'surface',
    'border',
    'borderTop',
    'borderRight',
    'borderBottom',
    'borderLeft',
    'borderWidth',
    'borderColor',
    'input',
  ],
}
const SIDE_NAMES = ['top', 'right', 'bottom', 'left']
const has = (d: Decl, k: string) =>
  k === 'input'
    ? isObj(d.input) && d.input.border !== undefined
    : d[k] !== undefined

/** The sides one layer draws a border on, whole and by itself: a `border` or side border turns sides on, then the layer's own width and colour apply. A field's `input.border` may only clear it: it is written on the control, and a tick field's border on its row. */
function borderSides(d: Decl): string[] {
  const sides = SIDE_NAMES.map(() => ({
    on: false,
    w: 0,
    c: undefined as unknown,
  }))
  for (const k of RING_KEYS.border) {
    if (!has(d, k)) continue
    const v = d[k]
    if (k === 'borderWidth')
      sides.forEach((x, i) => (x.w = num(Array.isArray(v) ? v[i] : v)))
    else if (k === 'borderColor') sides.forEach(x => (x.c = v))
    else if (k === 'input') {
      const c = (v as Decl).border
      if (clear(c)) sides.forEach(x => (x.c = c))
    } else if (k !== 'surface' && isObj(v)) {
      const hit =
        k === 'border'
          ? Array.isArray(v.sides)
            ? v.sides
            : SIDE_NAMES
          : [k.slice('border'.length).toLowerCase()]
      SIDE_NAMES.forEach((n, i) => {
        if (hit.includes(n))
          sides[i] = { on: true, w: num(v.width), c: v.color }
      })
    }
  }
  return SIDE_NAMES.filter((_, i) => {
    const x = sides[i]!
    return x.on && x.w >= 1 && !clear(x.c)
  })
}

type Ring = { name: 'shadow' | 'border'; other: string; keys: string[] }
const RINGS: Ring[] = [
  {
    name: 'shadow',
    other: 'border',
    keys: RING_KEYS.shadow.filter(k => k !== 'summary'),
  },
  { name: 'border', other: 'shadow', keys: RING_KEYS.border },
]
/** The one ring of a details: the summary has focus, so only the shadow in `summary` marks it. The details' own `shadow`, `border` and `surface` are written under `:has()`, which the outline's removal must not depend on, so they are no mark. */
const DETAILS_RING: Ring = { name: 'shadow', other: 'border', keys: ['shadow'] }
/** A decl as the guard reads a details: the outline, and the summary's shadow as the `shadow` it is judged by. */
const summaryView = (d: Decl): Decl => ({
  ...(d.outline === undefined ? {} : { outline: d.outline }),
  ...(isObj(d.summary) && d.summary.shadow !== undefined
    ? { shadow: d.summary.shadow }
    : {}),
})
/** The keys that write the details' own ring, which is not counted. */
const OWN_RING = [...RING_KEYS.shadow, ...RING_KEYS.border].filter(
  k => k !== 'summary' && k !== 'input',
)
const sets = (r: Ring, d: Decl) => r.keys.some(k => has(d, k))
/** The first key of the ring a layer sets, in the compiler's order, as a path part. */
const keyOf = (r: Ring, d: Decl) => {
  const k = r.keys.find(k => has(d, k))!
  return k === 'input' ? 'input.border' : k
}
/** `cut`: the path of what hides a shadow, if anything does; `border`: whether a border would show. */
const wayOut = (cut: string | undefined, border: boolean) =>
  `${
    cut && border
      ? ''
      : ` a shadow that draws${border ? ' or' : cut ? ` and remove ${cut}` : ''}`
  }${border ? ' a whole border, border: { width, color }' : ''}, or keep the outline.`
const DETAILS_WAY_OUT = ' a shadow that draws, or keep the outline.'

const WHERE: Record<string, string> = {
  has: 'where its `has` entry applies',
  hover: 'on hover',
  dark: 'in the dark scheme',
  darkHover: 'in the dark scheme on hover',
  focusWithin: 'while anything inside the block has focus',
  tablet: 'on a tablet',
  md: 'on a screen narrower than 768 px',
  sm: 'on a screen narrower than 640 px',
  phone: 'on a phone',
  current: 'on the current page',
  open: 'when open',
  expanded: 'while the layer it opens is open',
  checked: 'when checked',
  invalid: 'when invalid',
  when: 'in a state a `when` rule sets',
  'when.hover': 'on hover in a state a `when` rule sets',
  'when.dark': 'in the dark scheme in a state a `when` rule sets',
  'when.darkHover': 'in the dark scheme on hover in a state a `when` rule sets',
  atWidth: 'in a container at a width an `atWidth` entry sets',
}

/** A native tick box's `input.border` is the browser box's edge colour: it is never written on the row, where the ring is, so it is no key of the ring. A drawn control's is written beside its border, and is one. */
const noInputBorder = (d: Decl): Decl => {
  if (!isObj(d.input) || d.input.border === undefined) return d
  const input = { ...d.input }
  delete input.border
  return { ...d, input }
}

/** Every layer of a style the scheme paints, in the order the compiler writes them. */
function layersOf(
  style: Decl,
  scheme: 'light' | 'dark',
  details: boolean,
  native: boolean,
): Layer[] {
  const out: Layer[] = []
  const layer = (name: string, path: string, raw: Decl) =>
    out.push({
      name,
      path,
      raw,
      decl: details ? summaryView(raw) : native ? noInputBorder(raw) : raw,
    })
  for (const name of WRITE_ORDER) {
    if (scheme === 'light' && DARK.has(name)) continue
    if (name === 'when') {
      const when = Array.isArray(style.when) ? style.when : []
      when.forEach((w, i) => {
        for (const [k, d] of whenDecls(w))
          if (scheme === 'dark' || !DARK.has(k))
            layer(
              k === 'decl' ? name : `${name}.${k}`,
              `style.when[${i}].${k}`,
              d as Decl,
            )
      })
      // the container queries are written in the same slot, after the `when` rules
      ;(Array.isArray(style.atWidth) ? style.atWidth : []).forEach((w, i) => {
        if (isObj(w) && isObj(w.decl))
          layer('atWidth', `style.atWidth[${i}].decl`, w.decl)
      })
    } else if (isObj(style[name]))
      layer(name, `style.${name}`, style[name] as Decl)
    // a `has` entry is merged into the base rule
    if (name === 'base')
      (Array.isArray(style.has) ? style.has : []).forEach((h, i) => {
        if (isObj(h) && isObj(h.decl))
          layer('has', `style.has[${i}].decl`, h.decl)
      })
  }
  return out
}

/** The shapes of `clip` that can hide a whole ring at some size of the block: a circle hides it on a square and leaves part of it on a wide or tall one. `pill` and `arch` cut what is inside alone. */
const HIDES = ['circle', 'blob']
/** The keys that cut a block to its own box or less (a clip path or a mask), so a shadow, which is drawn outside, can be gone whole; a default outline is cut the same way. */
const cutsOf = (d: Decl): string[] => [
  ...(d.cut !== undefined ? ['cut'] : []),
  ...(HIDES.includes(d.clip as string) ? ['clip'] : []),
  ...['mask', 'fade'].filter(k => d[k] !== undefined),
  ...(d.edgeFade === true ? ['edgeFade'] : []),
]
/** Where a field's focus ring is drawn: on the field's own box (a native tick box or radio group), or on the control inside it: a `small` one the author draws (a switch, a tick), a `drawn` or a `native` range, or a `text` control. */
type RingAt = 'box' | 'small' | 'drawn' | 'native' | 'text'
/** Whether a cut or a mask can hide the whole ring, at some size of the block: a shadow, or a border on `sides`. Each answer for a control inside a field was read in Chrome (`__browser__/focusCut.spec.ts`). */
function hides(
  k: string,
  d: Decl,
  at: RingAt,
  ring: Ring['name'],
  sides = SIDE_NAMES,
): boolean {
  const border = ring === 'border'
  const edge =
    k === 'fade' ? d.fade : k === 'mask' && isObj(d.mask) ? d.mask.edge : ''
  if (k === 'clip') return !border || d.clip === 'blob' || at === 'small'
  if (edge === 'radial') return true
  if (at !== 'box') {
    if (k === 'cut') return !border
    if (k === 'edgeFade') return false
    if (at === 'small' || at === 'drawn') return true
    if (k === 'mask' && edge === 'bottom') return true
    if (at === 'native' || edge !== 'top') return false
  }
  // a fade takes the sides it ends at
  // the borders of a page that reads right to left are turned around with `start` and `end`
  const side = edge === 'start' ? 'left' : edge === 'end' ? 'right' : edge
  const gone = k === 'edgeFade' ? ['left', 'right'] : [side]
  return !border || sides.every(x => gone.includes(x))
}

/** The width in px a ring needs on each side (top, right, bottom, left) to show whole: its spread and offset, or 1 px where it is a blur alone or a named shadow, whose size is not read here. */
function ringReach(shadow: unknown): number[][] {
  const list = (Array.isArray(shadow) ? shadow : [shadow]).filter(shadowDraws)
  const solid = list.flatMap(v => {
    if (!isObj(v) || 'style' in v) return []
    const [x, y, s] = [num(v.x), num(v.y), num(v.spread)]
    const reach = [s - y, s + x, s + y, s - x].map(n => Math.max(0, n))
    return reach.some(n => n > 0) ? [reach] : []
  })
  return solid.length ? solid : [[1, 1, 1, 1]]
}
/** A details' padding on each side in px; a step or a percentage above 0 is taken as room enough. */
const paddingOf = (v: unknown): number[] => {
  const px = (x: unknown) =>
    isObj(x) ? ('n' in x && x.n === 0 ? 0 : Infinity) : num(x)
  return Array.isArray(v) ? v.map(px) : [0, 0, 0, 0].map(() => px(v))
}
/** The keys that cut what a details holds at its own edge. */
const clipsOf = (d: Decl): string[] => [
  ...(d.overflow !== undefined && d.overflow !== 'visible' ? ['overflow'] : []),
  ...(d.clip !== undefined ? ['clip'] : []),
  ...(d.clampLines !== undefined ? ['clampLines'] : []),
  ...cutsOf(d).filter(k => k !== 'clip'),
]
/** The layers that hold together with `l`, whatever else does: the base, and for a width layer the wider ones. */
const under = (l: Layer, x: Layer) =>
  x === l ||
  x.name === 'base' ||
  ((WIDTH_LAYERS as readonly string[]).includes(l.name) &&
    (WIDTH_LAYERS as readonly string[]).includes(x.name) &&
    WRITE_ORDER.indexOf(x.name as never) < WRITE_ORDER.indexOf(l.name as never))

type Cut = { key: string; layer: Layer }
/** Whether a clip or a mask can hide the summary's ring whatever the padding of the details. */
const noRoom = (key: string, d: Decl) =>
  (key === 'clip' && HIDES.includes(d.clip as string)) ||
  (key === 'mask' && isObj(d.mask) && d.mask.edge === 'radial')
/** What cuts the summary's ring at the edge of its details, where the padding leaves no room for it: read for each layer that clips, with each other layer that could hold beside it. */
function summaryCut(layers: Layer[], shadow: unknown): Cut | undefined {
  const reach = ringReach(shadow)
  for (const layer of layers)
    for (const key of clipsOf(layer.raw))
      for (const other of layers) {
        const held = layers.filter(x => under(layer, x) || under(other, x))
        const last = (k: string) =>
          held.findLast(x => x.raw[k] !== undefined)?.raw[k]
        if (!clipsOf({ [key]: last(key) }).length) continue
        const room = paddingOf(last('padding'))
        // a cut goes as deep as its size
        const { cut } = layer.raw
        const deep = key === 'cut' && isObj(cut) ? num(cut.size) : 0
        if (
          noRoom(key, layer.raw) ||
          !reach.some(r => r.every((n, i) => !n || room[i]! >= n + deep))
        )
          return { key, layer }
      }
}

/** Whether a style removes the outline in a focus layer: the only way a node can lose its focus mark. */
export const removesOutline = (style: unknown): boolean =>
  isObj(style) &&
  ['focus', 'darkFocus'].some(
    l => isObj(style[l]) && (style[l] as Decl).outline === 'none',
  )

/**
 * Where a node that removes its focus outline is left with no mark. Per scheme, a ring (shadow or border) is a mark when
 * the last focus layer that sets any of its keys draws it whole by itself, and no later layer but the momentary `pressed`
 * sets any of its keys. Light and dark are read apart; a width layer counts for every width.
 * A ring that the block's own clip or mask cuts off is no mark either (`cutsOf`, and `summaryCut` for the summary in its details).
 * A details is judged on its summary alone (`DETAILS_RING`): the one ring is `style.focus.summary.shadow`, and its sentences say so.
 */
export function focusMarkProblems(
  style: unknown,
  kind?: string,
  props?: unknown,
): { path: string; message: string }[] {
  if (!isObj(style) || !removesOutline(style)) return []
  const out: { path: string; message: string }[] = []
  const say = (path: string, message: string) => {
    // one problem per key: light, read first, has said it already
    if (!out.some(p => p.path === path)) out.push({ path, message })
  }
  const details = kind === 'details'
  const t = kind === 'field' ? tickOf(props, style as never) : undefined
  const native = !!t && t.tick && !t.drawn
  const drawn = isObj(style.base) && style.base.appearance === 'none'
  const at: RingAt =
    kind !== 'field' || native
      ? 'box'
      : t!.tick
        ? 'small'
        : isObj(props) && props.input === 'range'
          ? drawn
            ? 'drawn'
            : 'native'
          : 'text'
  const inner = at !== 'box'
  // a range the browser draws shows no border
  const ringsOf = details
    ? [DETAILS_RING]
    : at === 'native'
      ? RINGS.slice(0, 1)
      : RINGS
  /** `.summary` for a details: where the ring's key sits inside the layer. */
  const tail = details ? '.summary' : ''
  const schemes: ('light' | 'dark')[] = ['light']
  if (
    [...DARK].some(l => isObj(style[l])) ||
    (Array.isArray(style.when) &&
      style.when.some(x => whenDecls(x).some(([k]) => DARK.has(k))))
  )
    schemes.push('dark')
  let lightNoMark = false
  for (const scheme of schemes) {
    const layers = layersOf(style, scheme, details, native)
    const isFocus = (l: Layer) => FOCUS[scheme].includes(l.name)
    const focus = layers.filter(isFocus)
    const holding = layers.filter(l => !MOMENTARY.has(l.name))
    // only an outline with a width writes the whole `outline` again; a colour or an offset leaves `none` in place
    const cut = focus.findLastIndex(l => l.decl.outline === 'none')
    if (
      cut < 0 ||
      focus
        .slice(cut + 1)
        .some(l => isObj(l.decl.outline) && l.decl.outline.width !== undefined)
    )
      continue
    const outline = focus[cut]!
    const cutsFor = (ring: Ring['name'], sides?: string[]) =>
      details
        ? []
        : holding.flatMap(layer =>
            cutsOf(layer.raw)
              .filter(key => hides(key, layer.raw, at, ring, sides))
              .map((key): Cut => ({ key, layer })),
          )
    const cover = cutsFor('shadow')[0]
    const hidden = cover && `${cover.layer.path}.${cover.key}`
    const edge = cutsFor('border')[0]
    const lines = at !== 'native' && !edge
    const rings = ringsOf.map(r => {
      const i = layers.findLastIndex(l => isFocus(l) && sets(r, l.decl))
      const m = layers[i]
      const sides = m && r.name === 'border' ? borderSides(m.decl) : []
      const drawn =
        !!m &&
        (r.name === 'shadow' ? shadowDraws(m.decl.shadow) : sides.length > 0)
      const cut = !drawn
        ? undefined
        : details
          ? summaryCut(holding, m.decl.shadow)
          : cutsFor(r.name, r.name === 'border' ? sides : undefined)[0]
      return {
        r,
        m,
        cut,
        mark: drawn && !cut,
        taken: m
          ? layers
              .slice(i + 1)
              .filter(
                l => !isFocus(l) && !MOMENTARY.has(l.name) && sets(r, l.decl),
              )
          : [],
      }
    })
    if (rings.some(x => x.mark && !x.taken.length)) continue
    const here = scheme === 'dark' ? ' in the dark scheme' : ''
    if (!rings.some(x => x.mark)) {
      if (scheme === 'light') lightNoMark = true
      // the light answer already says it; dark only adds what light does not have
      if (scheme === 'dark' && lightNoMark) continue
    }
    const [shadow, border] = rings as [
      (typeof rings)[0],
      (typeof rings)[0] | undefined,
    ]
    const lined = at === 'native' && focus.some(l => sets(RINGS[1]!, l.decl))
    if (
      !border?.m &&
      (!shadow.m || (at === 'native' && shadow.m.decl.shadow === undefined))
    )
      say(
        `${outline.path}.outline`,
        details
          ? `Its ${outline.path}.outline removes the focus outline and leaves keyboard focus with no mark${here}; ${
              focus.some(l => OWN_RING.some(k => has(l.raw, k)))
                ? 'a shadow or a border on the details itself is not a mark, so the ring must be on the summary: '
                : ''
            }give style.focus.summary${DETAILS_WAY_OUT}`
          : `Its ${outline.path}.outline removes the focus outline and leaves keyboard focus with no mark${here}; ${lined ? 'a border draws nothing on a range that the browser draws, so ' : ''}give ${outline.path}${wayOut(hidden, lines)}`,
      )
    // a mark layer that sets the ring but does not draw it whole is where the mark fails
    if (
      shadow.m &&
      !shadow.mark &&
      !shadow.cut &&
      shadow.m.decl.shadow !== undefined
    )
      say(
        `${shadow.m.path}${tail}.shadow`,
        details
          ? `Its ${shadow.m.path}${tail}.shadow draws no focus ring${here}, and the focus outline is removed; give style.focus.summary${DETAILS_WAY_OUT}`
          : `Its ${shadow.m.path}.shadow draws no focus ring${here}, and the focus outline is removed; give ${shadow.m.path}${wayOut(hidden, lines)}`,
      )
    if (border?.m && !border.mark && !border.cut) {
      const at = `${border.m.path}.${keyOf(border.r, border.m.decl)}`
      say(
        at,
        `Its ${at} is not counted as a focus mark${here}, and the focus outline is removed: a border marks focus only when one focus layer writes it whole, as border: { width, color }, 1 px or more and not in a clear colour. ${edge ? `Remove ${edge.layer.path}.${edge.key} and write` : 'Write'} it so in ${border.m.path}, ${hidden ? '' : `give ${border.m.path} a shadow that draws, `}or keep the outline.`,
      )
    }
    for (const x of rings) {
      if (!x.cut) continue
      const { key, layer } = x.cut
      const path = `${layer.path}.${key}`
      const there = WHERE[layer.name] ? ` ${WHERE[layer.name]}` : here
      // what a circle, or a cut around a control, hides turns on the block's size
      const may = details
        ? key === 'clip' && noRoom(key, layer.raw)
        : inner || layer.raw[key] === 'circle'
      const gone = `and the focus outline is removed, so keyboard focus ${may ? 'can be left with' : 'has'} no mark${there}`
      if (details) {
        const { cut } = layer.raw
        const need = Math.ceil(
          Math.min(...ringReach(x.m!.decl.shadow).map(r => Math.max(...r))) +
            (key === 'cut' && isObj(cut) ? num(cut.size) : 0),
        )
        say(
          path,
          may
            ? `Its ${path} can cut off the whole summary with its focus ring, whatever the padding, ${gone}; remove ${key}.`
            : noRoom(key, layer.raw)
              ? `Its ${path} fades out the edge of the details, where the focus ring of its summary is, ${gone}; remove ${key}.`
              : `Its ${path} cuts off the focus ring of its summary, which is drawn outside the summary, ${gone}; give the details a padding of ${need} px or more on every side, in each layer that sets its padding, or remove ${key}.`,
        )
        continue
      }
      if (x.r.name === 'border') {
        say(
          path,
          `Its ${path} ${inner ? `can ${key === 'mask' || key === 'fade' ? 'fade out' : 'cut off'} the control with its whole focus ring` : 'hides the edge of the block its focus border is drawn on'}, ${gone}; ${
            hides(key, layer.raw, at, 'border')
              ? ''
              : 'draw the border on all four sides, border: { width, color }, or '
          }remove ${key}.`,
        )
        continue
      }
      // a border is drawn inside the block: the way out where the cut leaves the edge, and no layer sets a border over it
      const way =
        !!border &&
        !border.m &&
        lines &&
        !layers
          .slice(layers.indexOf(x.m!) + 1)
          .some(l => !MOMENTARY.has(l.name) && sets(border.r, l.decl))
      say(
        path,
        `Its ${path} ${inner ? `can ${key === 'mask' || key === 'fade' ? 'fade out' : 'cut off'} the control with its whole focus ring` : `${may ? 'can cut off the whole' : 'cuts off the'} focus shadow, which is drawn outside the block`}, ${gone}; ${
          way
            ? `draw the focus mark with a border in ${x.m!.path}, border: { width, color }, or `
            : ''
        }remove ${key}.`,
      )
    }
    for (const x of rings) {
      if (!x.mark || !x.taken.length) continue
      const last = x.taken.at(-1)!
      const key = keyOf(x.r, last.decl)
      const path = `${last.path}${tail}.${key}`
      if (details) {
        // the summary has no dark state layer (it holds padding), so a ring the dark layer replaces cannot be set again there
        say(
          path,
          `Its ${path} replaces the focus ring ${WHERE[last.name]}, and the focus outline is removed, so keyboard focus has no mark there; the ring is style.focus.summary.shadow, so remove shadow from ${last.path}.summary${last.name === 'dark' ? ' (a ring in a site colour already has its dark value)' : ''}, or keep the outline.`,
        )
        continue
      }
      const other = rings.find(o => o !== x)
      // the other property is a way out only when the taker leaves it alone (surface sets both) and no focus layer already sets it without drawing it
      const alt =
        !!other &&
        !sets(other.r, last.decl) &&
        !other.m &&
        (other.r.name === 'shadow' ? !hidden : lines)
      const way =
        last.name === 'dark' || last.name === 'darkHover'
          ? `set the ring again in style.darkFocus${alt ? `, or give style.focus or style.darkFocus a ${x.r.other} that ${last.path} leaves alone` : ''}`
          : alt
            ? `draw the focus mark with a ${x.r.other} in style.focus that ${last.path} leaves alone`
            : `remove ${key} from ${last.path}`
      say(
        path,
        `Its ${path} replaces the focus ring ${WHERE[last.name]}, and the focus outline is removed, so keyboard focus has no mark there; ${way}, or keep the outline.`,
      )
    }
  }
  return out
}

/**
 * Whether a block draws a ring of its own while something inside it has focus: one its `focusWithin` layer draws whole, which no later layer and no cut takes.
 * The dark scheme holds every layer of the light one, so it is read for both.
 */
function ringsWithin(style: unknown): boolean {
  if (!isObj(style) || !isObj(style.focusWithin)) return false
  const layers = layersOf(style, 'dark', false, false).filter(
    l => !MOMENTARY.has(l.name),
  )
  const i = layers.findIndex(l => l.name === 'focusWithin')
  const { decl } = layers[i]!
  return RINGS.some(r => {
    const sides = r.name === 'border' ? borderSides(decl) : undefined
    return (
      (sides ? sides.length > 0 : shadowDraws(decl.shadow)) &&
      !layers.slice(i + 1).some(l => sets(r, l.decl)) &&
      !layers.some(l =>
        cutsOf(l.raw).some(k => hides(k, l.raw, 'box', r.name, sides)),
      )
    )
  })
}

type Found = { w: Node; path: string; message: string }
/** The focus mark problems of a tree, without those of a control that the ring of a block around it marks alone. */
function treeProblems(tree: Node): Found[] {
  const out: Found[] = []
  const leaning = new Map<Node, Map<Node, Found[]>>()
  const visit = (w: Node, ringed: Node | undefined) => {
    const found = focusMarkProblems(w.style, w.kind, w.props).map(p => ({
      w,
      ...p,
    }))
    const own = ringsWithin(w.style)
    if (found.length && ringed) {
      // a details' own ring tells it from what is beside it, not from what is in it
      const ring = own ? w : ringed
      if (!leaning.has(ring)) leaning.set(ring, new Map())
      leaning.get(ring)!.set(w, found)
    } else out.push(...found)
    // what repeats is many controls on the page, and a layer is drawn away from the blocks around it
    const inner =
      w.repeat !== undefined || w.live !== undefined
        ? undefined
        : own
          ? w
          : w.props?.layer !== undefined
            ? undefined
            : ringed
    for (const c of w.children ?? []) visit(c, inner)
  }
  visit(tree, undefined)
  for (const [ring, by] of leaning)
    if (by.size > 1)
      for (const w of by.keys())
        out.push({
          w,
          path: `style.${isObj(w.style?.focus) && w.style.focus.outline === 'none' ? 'focus' : 'darkFocus'}.outline`,
          message: `Its focus outline is removed, and the focusWithin ring of "${ring.id}" around it is all that marks keyboard focus here and on another control in "${ring.id}", so nobody can tell which of them has it; give all but one of them a shadow that draws in ${w.kind === 'details' ? 'style.focus.summary' : 'style.focus'}, or keep the outline.`,
        })
  return out
}

/** A node that is a button, icon, field, details or linked block with a focus layer that removes the outline, or a patch that adds one. */
const patched = (o: unknown) => isObj(o) && removesOutline(o.style)

/**
 * Judges the focus mark on the style the compiler applies: the authored node, or the part of an instance after the master,
 * looks, variants, `set` and overrides are merged. Each problem is reported at the authored node or instance that caused it.
 */
export function checkFocusMarks(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
  components: Component[],
): void {
  const memo = new Map<Tree, boolean>()
  const compNeeds = (comp: Component | undefined) =>
    !!comp &&
    (comp.variants ?? []).some(v =>
      Object.values(isObj(v.patch) ? v.patch : {}).some(patched),
    )
  const needs = (t: Tree): boolean => {
    if (!memo.has(t)) {
      memo.set(t, false)
      memo.set(
        t,
        t.entries.some(({ w }) => {
          if (removesOutline(w.style)) return true
          if (w.kind !== 'instance' || typeof w.component !== 'string')
            return false
          if (isObj(w.overrides) && Object.values(w.overrides).some(patched))
            return true
          const used = c.compTrees.get(w.component)
          return (
            compNeeds(components.find(x => x.id === w.component)) ||
            (used !== undefined && needs(used))
          )
        }),
      )
    }
    return memo.get(t)!
  }
  for (const t of trees) {
    if (!needs(t)) continue
    let tree = t.root
    if (t.entries.some(e => e.w.kind === 'instance')) {
      const x = composed(t)
      if (x.over) continue
      tree = x.tree
    }
    const authored = new Map(t.entries.map(e => [e.w.id, e.w]))
    for (const { w, path, message } of treeProblems(tree)) {
      if (tree === t.root) add(c, w, message, path)
      else addComposed(c, t, authored, tree, w, message, path)
    }
  }
}
