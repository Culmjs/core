import { checkIconSize, ICONS } from '../document/icons.ts'
import { declPaths } from '../document/layers.ts'
import { isObj } from '../document/rules.ts'
import type { Node } from '../document/index.ts'
import { walk } from '../document/tree.ts'
import { checkColor, colorStyles } from '../style/decl.ts'
import { focusMarkProblems } from './focusMark.ts'
import { addComposed, type Ctx, type Tree } from './common.ts'

/** An Iconify `set:name`: validation cannot see the files a site holds, so only its form is checked, and one the site does not hold draws nothing. */
const SET_NAME = /^[a-z0-9]+(-[a-z0-9]+)*:[a-z0-9]+(-[a-z0-9]+)*$/
const KEYS = ['name', 'size', 'color', 'turn']

/** What a `summaryIcon` that is not `{ name, size?, color?, turn? }` is refused with, at `props.summaryIcon`. */
export const ICON_SHAPE =
  'Its summaryIcon is not an icon name with an optional size, colour and turn.'
/** What a name that fits no icon is refused with, at `props.summaryIcon.name`. */
export const ICON_NAME_BAD =
  'Its summary icon is not an icon core or the site has.'
/** What a `markerColor` beside `marker: "none"` is refused with, at `style.<layer>.markerColor`. */
export const NO_MARKER =
  'Its markerColor has no marker to paint: set a marker, or remove markerColor.'
/** What a `markerColor` beside a `summaryIcon` and the native marker is refused with: the icon takes the marker's place. */
export const NO_MARKER_ICON =
  'Its markerColor has no marker to paint, since its summary icon takes the place of the native marker: give the icon a color, choose a drawn marker (plus, chevron or chevron-end), or remove markerColor.'

/** What a `summary.gap` is refused with where the summary is not a row: the native marker leaves no gap to set. */
export const NO_ROW = (path: string) =>
  `Its ${path}.summary.gap has no row to space: a summary with the native marker or none is not a row. Give the details a summaryIcon or a drawn marker (plus, chevron or chevron-end), or remove gap.`

type Say = (message: string, path?: string) => void
type Problem = { message: string; path: string }

/** The missing colour style of a `summaryIcon.color`, in the house form of a style that names one the site lacks. */
const iconColourMissing = (id: string) =>
  `uses a colour style "${id}" the site does not have.`

/**
 * Why a `props.summaryIcon` is refused, or null: the tail of the sentence (after "Its summaryIcon" or "has a summaryIcon that"),
 * and the path under `props.summaryIcon`. One place for a node's own prop and for the one a component use passes in an override or a look.
 */
export function iconProblem(
  c: Pick<Ctx, 'styles'>,
  v: unknown,
): { kind: 'shape' | 'name' | 'colour'; id?: string } | null {
  if (!isObj(v) || !Object.keys(v).every(k => KEYS.includes(k)))
    return { kind: 'shape' }
  if (typeof v.name !== 'string') return { kind: 'shape' }
  if (
    (v.size !== undefined && checkIconSize(v.size) === undefined) ||
    (v.turn !== undefined && v.turn !== true)
  )
    return { kind: 'shape' }
  if (v.color !== undefined) {
    const colour = checkColor(v.color)
    if (colour === undefined) return { kind: 'shape' }
    if (typeof colour === 'object' && colour !== null) {
      const gone = colorStyles(colour).find(
        id => !c.styles.colors.some(x => x.id === id),
      )
      if (gone !== undefined) return { kind: 'colour', id: gone }
    }
  }
  // a bare name must be one of core's icons; a `set:name` is judged by its form alone
  if (
    !(v.name.includes(':')
      ? SET_NAME.test(v.name)
      : Object.hasOwn(ICONS, v.name))
  )
    return { kind: 'name' }
  return null
}

/** The sentence and path of a node's own `summaryIcon` that is refused. */
function iconSays(c: Pick<Ctx, 'styles'>, v: unknown): Problem | null {
  const p = iconProblem(c, v)
  if (!p) return null
  return p.kind === 'shape'
    ? { message: ICON_SHAPE, path: 'props.summaryIcon' }
    : p.kind === 'name'
      ? { message: ICON_NAME_BAD, path: 'props.summaryIcon.name' }
      : {
          message: `Its summaryIcon ${iconColourMissing(p.id!)}`,
          path: 'props.summaryIcon.color',
        }
}

/** The reason a component use's `summaryIcon` is refused, as `overrideBad` words it ("has a summaryIcon that ..."), or null. */
export function iconBadInUse(
  c: Pick<Ctx, 'styles'>,
  v: unknown,
): string | null {
  const p = iconProblem(c, v)
  if (!p) return null
  return p.kind === 'shape'
    ? 'is not an icon name with an optional size, colour and turn.'
    : p.kind === 'name'
      ? 'has a name that is not an icon core or the site has.'
      : iconColourMissing(p.id!)
}

/** The keys of a `summary` that hold a colour: a site colour in a state already has its dark value. */
const COLOUR_KEYS = new Set(['bg', 'color'])
/** The states a `dark.summary` value would hide, in write order. */
const HIDDEN_BY_DARK = ['hover', 'focus', 'open'] as const

/**
 * The rules of a details' style that read its props and its layers together, on the node as authored or as a use composes it:
 * a `markerColor` where the details draws no marker, and a `dark.summary` key that hides the same key of a state.
 */
export function summaryProblems(w: Node): Problem[] {
  if (w.kind !== 'details') return []
  const out: Problem[] = []
  const pr = isObj(w.props) ? w.props : {}
  // no marker is drawn for `none`, and for the native one beside an icon (the icon rule writes `list-style:none` and `display:flex`)
  const message =
    pr.marker === 'none'
      ? NO_MARKER
      : pr.summaryIcon !== undefined &&
          (pr.marker === undefined || pr.marker === 'default')
        ? NO_MARKER_ICON
        : null
  if (message)
    for (const [path, d] of declPaths(w.style))
      if (d.markerColor !== undefined)
        out.push({ message, path: `${path}.markerColor` })
  // the summary is a flex row only with an icon or a drawn marker: `gap` has nothing to space in any other
  if (
    pr.summaryIcon === undefined &&
    !['plus', 'chevron', 'chevron-end'].includes(pr.marker as string)
  )
    for (const [path, d] of declPaths(w.style))
      if (isObj(d.summary) && d.summary.gap !== undefined)
        out.push({ message: NO_ROW(path), path: `${path}.summary.gap` })
  // a summary has no transform, opacity or size key, so those transitions would play nothing
  for (const [path, d] of declPaths(w.style)) {
    // authored data: the type lists only what plays, a document can hold anything
    const what: unknown = isObj(d.summary)
      ? d.summary.transition?.what
      : undefined
    if (what === 'transform' || what === 'opacity' || what === 'size')
      out.push({
        message: `Its ${path}.summary.transition.what "${what}" plays nothing: a summary has no transform, opacity or size to change. Use "colour" for its colours, or "paint" or "all" for its colours and its ring.`,
        path: `${path}.summary.transition.what`,
      })
  }
  const st: Record<string, unknown> = isObj(w.style) ? w.style : {}
  const sum = (layer: unknown): Record<string, unknown> =>
    isObj(layer) && isObj(layer.summary) ? layer.summary : {}
  const dark = sum(st.dark)
  // the ring's own rule already refuses a dark `summary.shadow` that takes it
  const ringTaken = focusMarkProblems(w.style, w.kind).some(
    p => p.path === 'style.dark.summary.shadow',
  )
  for (const k of Object.keys(dark)) {
    if (dark[k] === undefined || (k === 'shadow' && ringTaken)) continue
    const state = HIDDEN_BY_DARK.find(s => sum(st[s])[k] !== undefined)
    if (state)
      out.push({
        message: `Its style.dark.summary.${k} hides the style.${state}.summary.${k} in the dark scheme: the dark layer is written after the state layers, and a summary has no dark state layer; remove one of the two${COLOUR_KEYS.has(k) ? ` (a site colour in style.${state}.summary already has its dark value)` : ''}.`,
        path: `style.dark.summary.${k}`,
      })
  }
  return out
}

/** A details' `props.summaryIcon`, and the rules of `summaryProblems`, on the node as authored. */
export function checkSummary(
  c: Pick<Ctx, 'styles'>,
  w: Node,
  pr: Record<string, unknown>,
  say: Say,
): void {
  if (w.kind !== 'details') return
  if (pr.summaryIcon !== undefined) {
    const p = iconSays(c, pr.summaryIcon)
    if (p) say(p.message, p.path)
  }
  for (const p of summaryProblems(w)) say(p.message, p.path)
}

/**
 * The same rules on what a component use composes (an override's props and style, a look's patch): a problem found only there
 * is reported at the use, as the focus-mark guard reports it. A tree with no use was judged as authored.
 */
export function checkSummaries(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
): void {
  // only a tree that holds a details, or uses a component that does, is composed and walked
  const memo = new Map<Tree, boolean>()
  const needs = (t: Tree): boolean => {
    if (!memo.has(t)) {
      memo.set(t, false)
      memo.set(
        t,
        t.entries.some(({ w }) => {
          const used =
            w.kind === 'instance' && typeof w.component === 'string'
              ? c.compTrees.get(w.component)
              : undefined
          return w.kind === 'details' || (used !== undefined && needs(used))
        }),
      )
    }
    return memo.get(t)!
  }
  for (const t of trees) {
    if (!t.entries.some(e => e.w.kind === 'instance') || !needs(t)) continue
    const x = composed(t)
    if (x.over) continue
    const authored = new Map(t.entries.map(e => [e.w.id, e.w]))
    walk(x.tree, w => {
      for (const p of summaryProblems(w))
        addComposed(c, t, authored, x.tree, w, p.message, p.path)
    })
  }
}
