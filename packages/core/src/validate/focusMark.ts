import { WRITE_ORDER } from '../document/layers.ts'
import type { Component, Node } from '../document/index.ts'
import { isObj } from '../document/rules.ts'
import { walk } from '../document/tree.ts'
import { CLEAR_RE, PROPS } from '../style/decl.ts'
import { add, addComposed, type Ctx, type Tree } from './common.ts'

type Decl = Record<string, unknown>
type Layer = { name: string; path: string; decl: Decl }

const DARK = new Set(['dark', 'darkHover', 'darkFocus'])
/** The layers a focused node is drawn by in each scheme: dark paints over what light wrote, so `focus` still applies. */
const FOCUS = { light: ['focus'], dark: ['focus', 'darkFocus'] }
const ORDER = Object.keys(PROPS)
const clear = (c: unknown) => typeof c === 'string' && CLEAR_RE.test(c)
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
/** The keys that write a border or its colour, in the order `declCss` writes them (the order of `PROPS`): a later one wins. `input` counts for its `border` colour. */
const BORDER_KEYS = [
  'border',
  'borderTop',
  'borderRight',
  'borderBottom',
  'borderLeft',
  'borderWidth',
  'borderColor',
  'input',
].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
const SIDE_NAMES = ['top', 'right', 'bottom', 'left']
type Side = { on: boolean; w: number; c: unknown }
const hasBorderKey = (d: Decl, k: string) =>
  k === 'input'
    ? isObj(d.input) && d.input.border !== undefined
    : d[k] !== undefined

/** Writes a layer's border keys onto the four sides the way the CSS cascade reads them. A colour alone gives no border style, so it draws nothing. */
function applyBorder(sides: Side[], d: Decl) {
  for (const k of BORDER_KEYS) {
    if (!hasBorderKey(d, k)) continue
    const v = d[k]
    if (k === 'borderWidth') {
      // declCss writes `border-style:solid` with a width when the layer has no `border` or side border of its own
      const styled = !BORDER_KEYS.some(
        x =>
          x !== 'borderWidth' &&
          x !== 'borderColor' &&
          x !== 'input' &&
          hasBorderKey(d, x),
      )
      sides.forEach((x, i) => {
        x.w = num(Array.isArray(v) ? v[i] : v)
        if (styled) x.on = true
      })
    } else if (k === 'borderColor') sides.forEach(x => (x.c = v))
    else if (k === 'input') sides.forEach(x => (x.c = (v as Decl).border))
    else if (isObj(v)) {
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
}
/** Whether the border the layers leave is a mark: some side with a border style, 1 px or more, in a colour that is not fully clear (no colour is the text colour, which draws). */
const bordersDraw = (layers: Decl[]) => {
  const sides = SIDE_NAMES.map((): Side => ({ on: false, w: 0, c: undefined }))
  for (const d of layers) applyBorder(sides, d)
  return sides.some(x => x.on && x.w >= 1 && !clear(x.c))
}

type Ring = {
  name: string
  /** the other property a mark can be drawn in, for the advice */
  other: string
  sets: (d: Decl) => boolean
  /** the key of the layer that writes this ring, as `declCss` orders them: the first by default, the last when asked */
  keyOf: (d: Decl, last?: boolean) => string
}
/** The two properties a focus ring is drawn in. Shadow comes from one key, so its last focus layer is the whole answer; the border is read across the focus layers by `applyBorder`. */
const RINGS: Ring[] = [
  {
    name: 'shadow',
    other: 'border',
    sets: d => d.shadow !== undefined,
    keyOf: () => 'shadow',
  },
  {
    name: 'border',
    other: 'shadow',
    sets: d => BORDER_KEYS.some(k => hasBorderKey(d, k)),
    keyOf: (d, last) => {
      const found = BORDER_KEYS.filter(k => hasBorderKey(d, k))
      const k = last ? found.at(-1)! : found[0]!
      return k === 'input' ? 'input.border' : k
    },
  },
]

const WHERE: Record<string, string> = {
  dark: 'in the dark scheme',
  darkHover: 'in the dark scheme on hover',
  tablet: 'on a tablet',
  phone: 'on a phone',
  current: 'on the current page',
  open: 'when open',
  checked: 'when checked',
  invalid: 'when invalid',
  when: 'in a state a `when` rule sets',
}

/** Every layer of a style the scheme paints, in the order the compiler writes them. */
function layersOf(style: Decl, scheme: 'light' | 'dark'): Layer[] {
  const out: Layer[] = []
  for (const name of WRITE_ORDER) {
    if (scheme === 'light' && DARK.has(name)) continue
    if (name === 'when') {
      const when = Array.isArray(style.when) ? style.when : []
      when.forEach((w, i) => {
        if (isObj(w) && isObj(w.decl))
          out.push({ name, path: `style.when[${i}].decl`, decl: w.decl })
      })
    } else if (isObj(style[name]))
      out.push({ name, path: `style.${name}`, decl: style[name] as Decl })
  }
  return out
}

/** Whether a style removes the outline in a focus layer: the only way a node can lose its focus mark. */
export const removesOutline = (style: unknown): boolean =>
  isObj(style) &&
  ['focus', 'darkFocus'].some(
    l => isObj(style[l]) && (style[l] as Decl).outline === 'none',
  )

/**
 * Where a node that removes its focus outline is left with no mark, once the layers the compiler writes after `focus` are
 * read in order. A ring is a mark when the focus layers leave it drawing (the border is read as the compiler writes it,
 * across `focus` and, in dark, `darkFocus`) and no later layer but the momentary `pressed` sets any key that writes it.
 * Light and dark are read apart; a width layer counts for every width.
 */
export function focusMarkProblems(
  style: unknown,
): { path: string; message: string }[] {
  if (!isObj(style) || !removesOutline(style)) return []
  const out: { path: string; message: string }[] = []
  const say = (path: string, message: string) => {
    if (!out.some(p => p.path === path && p.message === message))
      out.push({ path, message })
  }
  const schemes: ('light' | 'dark')[] = ['light']
  if ([...DARK].some(l => isObj(style[l]))) schemes.push('dark')
  let lightNoMark = false
  for (const scheme of schemes) {
    const layers = layersOf(style, scheme)
    const isFocus = (l: Layer) => FOCUS[scheme].includes(l.name)
    const outline = layers.findLast(
      l => isFocus(l) && l.decl.outline !== undefined,
    )
    // an outline that is not removed here is the mark
    if (!outline || outline.decl.outline !== 'none') continue
    const rings = RINGS.map(r => {
      const set = layers.flatMap((l, i) =>
        isFocus(l) && r.sets(l.decl) ? [i] : [],
      )
      if (!set.length)
        return { r, draws: false, last: undefined, taken: [] as Layer[] }
      const last = layers[set.at(-1)!]!
      const draws =
        r.name === 'shadow'
          ? shadowDraws(last.decl.shadow)
          : bordersDraw(layers.slice(set[0], set.at(-1)! + 1).map(l => l.decl))
      const taken = layers
        .slice(set.at(-1)! + 1)
        .filter(l => !isFocus(l) && l.name !== 'pressed' && r.sets(l.decl))
      return { r, draws, last, taken }
    })
    if (rings.some(x => x.draws && !x.taken.length)) continue
    const here = scheme === 'dark' ? ' in the dark scheme' : ''
    if (!rings.some(x => x.draws)) {
      if (scheme === 'light') lightNoMark = true
      // the light answer already says it; dark only adds what light does not have
      if (scheme === 'dark' && lightNoMark) continue
      const df = rings.find(x => x.last?.name === 'darkFocus')
      const at = df
        ? `${df.last!.path}.${df.r.keyOf(df.last!.decl, true)}`
        : `${outline.path}.outline`
      say(
        at,
        df
          ? `Its ${at} draws no focus ring in the dark scheme and the focus outline is removed, so keyboard focus has no mark there; give ${df.last!.path} a shadow or a border that draws, or keep the outline.`
          : `Its ${outline.path}.outline removes the focus outline and leaves keyboard focus with no mark${here}; give ${outline.path} a shadow or a border that draws, or keep the outline.`,
      )
    }
    for (const x of rings) {
      if (!x.draws || !x.taken.length) continue
      const last = x.taken.at(-1)!
      const key = x.r.keyOf(last.decl)
      const path = `${last.path}.${key}`
      const way =
        last.name === 'dark' || last.name === 'darkHover'
          ? `set the ring again in style.darkFocus, or give style.focus or style.darkFocus a ${x.r.other} that ${last.path} leaves alone`
          : `draw the focus mark with a ${x.r.other} in style.focus that ${last.path} leaves alone`
      say(
        path,
        `Its ${path} replaces the focus ring ${WHERE[last.name]}, and the focus outline is removed, so keyboard focus has no mark there; ${way}, or keep the outline.`,
      )
    }
  }
  return out
}

/** A node that is a button, icon or field with a focus layer that removes the outline, or a patch that adds one. */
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
    walk(tree, w => {
      for (const p of focusMarkProblems(w.style)) {
        if (tree === t.root) add(c, w, p.message, p.path)
        else addComposed(c, t, authored, tree, w, p.message, p.path)
      }
    })
  }
}
