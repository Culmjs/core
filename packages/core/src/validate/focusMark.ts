import { WRITE_ORDER } from '../document/layers.ts'
import type { Component, Node } from '../document/index.ts'
import { isObj } from '../document/rules.ts'
import { walk } from '../document/tree.ts'
import { CLEAR_RE } from '../style/decl.ts'
import { add, addComposed, type Ctx, type Tree } from './common.ts'

type Decl = Record<string, unknown>
type Layer = { name: string; path: string; decl: Decl }

const DARK = new Set(['dark', 'darkHover', 'darkFocus'])
/** The layers a focused node is drawn by in each scheme: dark paints over what light wrote, so `focus` still applies. */
const FOCUS = { light: ['focus'], dark: ['focus', 'darkFocus'] }
const SIDES = [
  'border',
  'borderTop',
  'borderRight',
  'borderBottom',
  'borderLeft',
]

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
/** A border draws when it is 1 px or more, in a colour that is not fully clear. `borderColor` and `borderWidth` alone draw nothing. */
const borderDraws = (d: Decl) =>
  SIDES.some(k => isObj(d[k]) && num(d[k].width) >= 1 && !clear(d[k].color))

/** The two properties a focus ring is drawn in, with the keys that write each (a later layer that sets any of them takes the ring). */
const RINGS = [
  {
    key: 'shadow',
    keys: ['shadow'],
    draws: (d: Decl) => shadowDraws(d.shadow),
  },
  {
    key: 'border',
    keys: [...SIDES, 'borderColor', 'borderWidth'],
    draws: borderDraws,
  },
]

const WHERE: Record<string, string> = {
  dark: 'in the dark scheme',
  darkHover: 'in the dark scheme',
  tablet: 'on a tablet',
  phone: 'on a phone',
  current: 'on the current page',
  open: 'while open',
  checked: 'while checked',
  invalid: 'while invalid',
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
 * read in order: a ring is a mark only when the last focus layer that sets its property draws, and no later layer (but the
 * momentary `pressed`) sets the same property. Light and dark are read apart; a width layer counts for every width.
 */
export function focusMarkProblems(
  style: unknown,
): { path: string; message: string }[] {
  if (!isObj(style) || !removesOutline(style)) return []
  const out: { path: string; message: string }[] = []
  const seen = new Set<string>()
  const say = (path: string, message: string) => {
    if (seen.has(path + message)) return
    seen.add(path + message)
    out.push({ path, message })
  }
  const schemes: ('light' | 'dark')[] = ['light']
  if ([...DARK].some(l => isObj(style[l]))) schemes.push('dark')
  for (const scheme of schemes) {
    const layers = layersOf(style, scheme)
    const isFocus = (l: Layer) => FOCUS[scheme].includes(l.name)
    const outline = layers.findLast(
      l => isFocus(l) && l.decl.outline !== undefined,
    )
    // an outline that is not removed here is the mark
    if (!outline || outline.decl.outline !== 'none') continue
    const rings = RINGS.map(r => {
      const sets = (l: Layer) => r.keys.some(k => l.decl[k] !== undefined)
      const at = layers.findLastIndex(l => isFocus(l) && sets(l))
      const taken =
        at < 0
          ? []
          : layers
              .slice(at + 1)
              .filter(l => !isFocus(l) && l.name !== 'pressed' && sets(l))
      return { r, draws: at >= 0 && r.draws(layers[at]!.decl), taken, sets }
    })
    if (rings.some(x => x.draws && !x.taken.length)) continue
    if (!rings.some(x => x.draws))
      say(
        `${outline.path}.outline`,
        `Its ${outline.path}.outline removes the focus outline and leaves keyboard focus with no mark; give ${outline.path} a shadow or a border that draws, or keep the outline.`,
      )
    for (const x of rings) {
      if (!x.draws || !x.taken.length) continue
      const last = x.taken.at(-1)!
      const path = `${last.path}.${x.r.keys.find(k => last.decl[k] !== undefined)}`
      say(
        path,
        `Its ${path} replaces the focus ring ${WHERE[last.name]} while the focus outline is removed, so keyboard focus has no mark there; ${
          last.name === 'dark' || last.name === 'darkHover'
            ? 'set the ring again in style.darkFocus, or keep the outline.'
            : 'keep the ring in a property that layer leaves alone, or keep the outline.'
        }`,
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
