import type { Node } from '../document/index.ts'
import { openedBy } from '../document/kinds.ts'
import { declPaths } from '../document/layers.ts'
import { hiddenEverywhere } from '../document/names.ts'
import { isObj } from '../document/rules.ts'
import { motionsOf, walk } from '../document/tree.ts'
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

type Counts = Map<unknown, number>
/** The composed trees a button can open a block from: `shared` is drawn on every page the block is on, and one of `pages` beside it. `counts` keeps what each was counted to hold for the length of one validation, so a tree is read once however many layers ask. */
export type Scope = {
  shared: Node[]
  pages: Node[]
  counts: Map<Node | Node[], Counts>
}
const once = (s: Scope, key: Node | Node[], make: () => Counts): Counts => {
  let out = s.counts.get(key)
  if (!out) s.counts.set(key, (out = make()))
  return out
}

/** How many buttons a visitor can see that open each layer, in one tree: a block hidden on every layout holds none, and one under a repeated block is one button per row (two or more) but for a layer in the same row, which has its own. */
const inTree = (s: Scope, root: Node) =>
  once(s, root, () => {
    const out: Counts = new Map()
    // `rows`: what the innermost row holds
    const read = (w: Node, rows?: Set<string>): void => {
      if (hiddenEverywhere(w)) return
      if (w.repeat !== undefined) {
        const row = (rows = new Set())
        walk(w, x => void row.add(x.id))
      }
      for (const id of new Set(openedBy(w)))
        out.set(id, (out.get(id) ?? 0) + (rows && !rows.has(id) ? 2 : 1))
      for (const k of w.children ?? []) read(k, rows)
    }
    read(root)
    return out
  })

/** How many buttons open the layer `id` on the page that has the most. */
const mostOpeners = (s: Scope, id: string): number => {
  const onPages = once(s, s.pages, () => {
    const out: Counts = new Map()
    for (const p of s.pages)
      for (const [k, n] of inTree(s, p))
        out.set(k, Math.max(out.get(k) ?? 0, n))
    return out
  })
  return s.shared.reduce(
    (n, r) => n + (inTree(s, r).get(id) ?? 0),
    onPages.get(id) ?? 0,
  )
}

/**
 * What a popover layer's `anchor` needs of the site, asked of the composed layer (site-only, so the sentences stay out of a surface's client, which has no layers):
 * one drawn button that opens it, none that is not the opener, no decl of its own that places it, and no width the anchor also sets in the same layer.
 * `scope` holds the composed trees a button can sit in: the layer's own tree, the header and the footer, and for a header or footer layer, which is drawn on every page, the pages.
 * No opener on any page is NONE; more than one on a page is MANY. Each problem is at the first layer that sets the anchor.
 */
export function checkAnchor(
  w: Node,
  scope: Scope,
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
    const n = mostOpeners(scope, w.id)
    if (n === 0) say(ANCHOR_NO_OPENER, first)
    if (n > 1) say(ANCHOR_MANY_OPENERS, first)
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

/** What an `arrow` is refused with outside a popover that has an `anchor`: there is no button to point at. */
export const ARROW_NO_LAYER =
  'Its arrow points at the button that opens a popover, so it goes inside a popover layer with an anchor in its base style: move it there, or remove arrow.'
/** What makes a browser place a `position: fixed` block against the block that has it and not the window, or cut off what stands out of it. */
const KEEPS = [
  'move',
  'rotate',
  'scale',
  'skew',
  'flip',
  'filter',
  'blur',
  'backdropBlur',
  'animate',
  'follow',
  'clip',
  'cut',
  'mask',
  'fade',
  'edgeFade',
] as const

/** What a block's `arrow` needs, asked of the composed block: a popover with an `anchor` above it (`above`, the nearest first), no decl of its own that places it, and nothing up to the popover that keeps it from the button. */
export function checkArrow(
  w: Node,
  above: Node[],
  say: (message: string, path: string) => void,
): void {
  const at = above.findIndex(a => a.props?.layer !== undefined)
  const layer = above[at]
  if (
    !layer ||
    layer.props?.layer === 'dialog' ||
    !anchorsOf(layer).includes('base')
  )
    return say(ARROW_NO_LAYER, 'style.base.arrow')
  const decls = declPaths(w.style)
  for (const key of [...PLACES, 'margin', 'sticky', 'move'] as const)
    if (decls.some(([, d]) => d[key] !== undefined))
      say(
        `Its arrow is placed at the edge of the popover, and its ${key} places it too: remove one of them.`,
        'style.base.arrow',
      )
  for (const a of above.slice(0, at + 1)) {
    const held = declPaths(a.style)
    const key =
      KEEPS.find(k => held.some(([, d]) => d[k] !== undefined)) ??
      // a beat scales the block, a ping draws on a ring of its own
      (held.some(([, d]) => d.pulse?.kind === 'beat') ? 'pulse' : undefined) ??
      (motionsOf(a).length ? 'motion' : undefined)
    if (key)
      say(
        `Its arrow is placed against the button, and the ${key} of "${a.id}" around it keeps it from there: remove that ${key}, or give it to a block beside the arrow.`,
        'style.base.arrow',
      )
  }
}
