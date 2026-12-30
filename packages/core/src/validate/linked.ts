import { drawsItems } from '../document/tree.ts'
import type { Component, Node, Run } from '../document/index.ts'
import { isLinked } from '../document/kinds.ts'
import { isObj } from '../document/rules.ts'
import { motionsOf } from '../document/tree.ts'
import { type Ctx, type Tree } from './common.ts'
import { judge } from './opening.ts'
import { runLists } from '../document/whenProps.ts'

/** A node, or the patch of a look or an instance, that gives a block a `link`. */
const sets = (o: unknown) =>
  isObj(o) &&
  ((isObj(o.props) && o.props.link !== undefined) ||
    (isObj(o.bind) && o.bind.link !== undefined))

const hasLink = (w: Node) =>
  w.props?.link !== undefined || w.bind?.link !== undefined

/** What a node is, when it is a link or a control of its own (a `a` or `button` cannot hold one), else undefined. */
export function control(w: Node): string | undefined {
  const p = isObj(w.props) ? w.props : {}
  // a press owner that is not a button or link gets tabindex="0" (compile/motion.ts keyboardOwner)
  if (motionsOf(w).some(m => m.trigger === 'press')) return 'a pressed motion'
  switch (w.kind) {
    case 'button':
      return 'a button'
    case 'field':
      return 'a field'
    case 'form':
      return 'a form'
    case 'details':
      return 'a details'
    case 'menu':
      return 'a menu'
    case 'embed':
      return 'an embed'
    case 'island':
      return 'an island'
    case 'video':
      // a video draws its controls unless they are turned off
      return p.controls === false ? undefined : 'a video'
    case 'icon':
    case 'image':
      return hasLink(w) ? 'a link' : undefined
    case 'text':
      return hasLink(w) ||
        // an address a live row fills (`bindHref`) is drawn as a link too
        runLists(w).some(([, runs]) =>
          runs.some(
            (r: Run | null) =>
              r?.link !== undefined || r?.bindHref !== undefined,
          ),
        )
        ? 'a link'
        : undefined
  }
  if (isLinked(w)) return 'a link'
}

/** The first node under `w` that is a link or control of its own, with what it is. */
function inside(w: Node): [Node, string] | undefined {
  for (const k of w.children ?? []) {
    const what = control(k)
    if (what) return [k, what]
    const deeper = inside(k)
    if (deeper) return deeper
  }
}

/**
 * A row, column or box with a `link` is one `a`: it cannot also be the tag `as` names or a layer, cannot be the direct child of a list
 * (drawn as the list's item) and holds no link or control of its own. Judged on what a component use composes, as a block of a page is.
 */
export function checkLinked(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
  components: Component[],
): void {
  judge(c, trees, composed, components, sets, (w, _spec, say, parent) => {
    if (!isLinked(w)) return
    const at = w.props?.link !== undefined ? 'props.link' : 'bind.link'
    const p = isObj(w.props) ? w.props : {}
    if (p.as !== undefined && p.as !== 'div')
      say(
        `Its as is ${String(p.as)}, but a block with a link is drawn as an a: remove the link, or set as to div.`,
        'props.as',
      )
    if (p.layer !== undefined)
      say(
        'Its layer makes the block a popover or dialog, but a block with a link is drawn as an a: remove the link, or remove the layer.',
        'props.layer',
      )
    if (parent && drawsItems(parent))
      say(
        'Its link cannot sit directly in a list, where the block is drawn as the list item: put the linked block inside the item.',
        at,
      )
    const held = inside(w)
    if (held)
      say(
        `Its link makes the block one link, which cannot hold ${held[1]} ("${held[0].id}"): a link or control inside a link cannot be reached or announced on its own. Remove the link from the block, or take "${held[0].id}" out of it.`,
        at,
      )
    // a site's check: a surface runs no motion script
    c.site?.linkedHover?.(c, w, say)
  })
}
