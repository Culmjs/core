import type { Node } from '../document/index.ts'
import { declPaths } from '../document/layers.ts'
import { hiddenEverywhere } from '../document/names.ts'
import { isObj } from '../document/rules.ts'
import { anchorsOf } from './opening.ts'

/** What an `anchor` is refused with on a layer open at load: nothing has been clicked, so there is no button to place it against. */
export const ANCHOR_AT_LOAD =
  'Its anchor places the layer against its button, but open shows the layer when the page loads, with no button to place it against: remove open, or remove anchor.'
/** What an `anchor` is refused with on a layer no drawn button opens. */
export const ANCHOR_NO_OPENER =
  'Its anchor places the layer against its button, but no drawn button opens this layer: give one button opens set to it and the command toggle-popover or show-popover, or remove anchor.'
/** What an `anchor` is refused with on a layer that two buttons open: the layer is placed against one. */
export const ANCHOR_MANY_OPENERS =
  'Its anchor needs one button to open against, and more than one button opens this layer with toggle-popover or show-popover: keep one of them, or remove anchor.'
const FIGHTS = (key: string) =>
  `Its anchor places the layer against its button, and its ${key} places it too: remove one of them.`
/** What an `anchor` is refused with beside a `margin`: the anchor writes all four margins to leave its gap. */
export const ANCHOR_MARGIN =
  "Its anchor writes the layer's margins to leave its gap, so its margin would be overridden: remove the margin, or set the gap in the anchor."
const WIDTH_FIGHTS = {
  button: [
    'width',
    'Its anchor width makes the layer as wide as its button, and its width sets that too: remove one of them.',
  ],
  'min-button': [
    'minWidth',
    'Its anchor width makes the layer at least as wide as its button, and its minWidth sets that too: remove one of them.',
  ],
} as const

/** The decls that place a layer: the anchor writes the layer's place, so each of these would fight it. `margin` has a sentence of its own. */
const PLACES = ['pin', 'inset', 'position'] as const

/** Whether `b` is a button that a click on opens the popover `id`: its own command, or, with none, a click trigger that opens it (`commandOf`, `nativeCommand`). */
const opens = (b: Node, id: string) => {
  if (b.kind !== 'button') return false
  const p = isObj(b.props) ? b.props : {}
  if (p.command !== undefined && p.opens !== undefined)
    return (
      p.opens === id &&
      (p.command === 'toggle-popover' || p.command === 'show-popover')
    )
  return (Array.isArray(b.on) ? b.on : []).some(
    t =>
      isObj(t) &&
      t.on === 'click' &&
      isObj(t.do) &&
      'open' in t.do &&
      t.do.open === id,
  )
}

/** How many buttons a visitor can see that open the layer `id`, in the trees given: a block hidden on every layout holds none, and one under a repeated block is one button per row (two or more). */
const openers = (roots: Node[], id: string): number => {
  const count = (w: Node): number => {
    if (hiddenEverywhere(w)) return 0
    const n =
      (opens(w, id) ? 1 : 0) +
      (w.children ?? []).reduce((m, k) => m + count(k), 0)
    return w.repeat !== undefined && n > 0 ? 2 : n
  }
  return roots.reduce((n, r) => n + count(r), 0)
}

/**
 * What a popover layer's `anchor` needs of the site, asked of the composed layer (site-only, so the sentences stay out of a surface's client, which has no layers):
 * one drawn button that opens it, none that is not the opener, no decl of its own that places it, and no width the anchor also sets in the same layer.
 * `scopes` lists the composed trees a button can sit in, one list per page the layer is drawn on: the layer's own tree, the header and the footer (a header or footer layer is drawn on every page, so it has one list per page).
 * No opener in any list is NONE; more than one in any list is MANY. Each problem is at the first layer that sets the anchor.
 */
export function checkAnchor(
  w: Node,
  scopes: Node[][],
  say: (message: string, path: string) => void,
): void {
  const layers = anchorsOf(w)
  const first = `style.${layers[0]}.anchor`
  const decls = declPaths(w.style)
  for (const key of PLACES)
    if (decls.some(([, d]) => d[key] !== undefined)) say(FIGHTS(key), first)
  if (decls.some(([, d]) => d.margin !== undefined)) say(ANCHOR_MARGIN, first)
  if (isObj(w.props) && w.props.open === true) say(ANCHOR_AT_LOAD, first)
  else {
    const n = scopes.map(s => openers(s, w.id))
    if (n.every(x => x === 0)) say(ANCHOR_NO_OPENER, first)
    if (n.some(x => x > 1)) say(ANCHOR_MANY_OPENERS, first)
  }
  for (const l of layers) {
    const a = (w.style as Record<string, { anchor?: { width?: string } }>)[l]!
      .anchor!
    const clash = a.width && WIDTH_FIGHTS[a.width as keyof typeof WIDTH_FIGHTS]
    const d = (w.style as Record<string, Record<string, unknown>>)[l]!
    // a `has` entry is merged into the base rule, which the base anchor's width follows
    const has =
      l === 'base' && isObj(w.style) && Array.isArray(w.style.has)
        ? w.style.has
        : []
    if (
      clash &&
      (d[clash[0]] !== undefined ||
        has.some(
          h => isObj(h) && isObj(h.decl) && h.decl[clash[0]] !== undefined,
        ))
    )
      say(clash[1], `style.${l}.anchor`)
  }
}
