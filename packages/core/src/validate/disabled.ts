import type { Component, Node } from '../document/index.ts'
import { isOff } from '../document/kinds.ts'
import { isObj } from '../document/rules.ts'
import { tabInfo, tabsOf } from '../document/tabs.ts'
import type { Ctx, Tree } from './common.ts'
import { control } from './linked.ts'
import { judge } from './opening.ts'

/** A node, or the patch of a look or an instance, that sets `disabled`. */
const sets = (o: unknown) =>
  isObj(o) && isObj(o.props) && o.props.disabled !== undefined

/** A text run whose address a live row fills is drawn as a link too. */
const rowLink = (w: Node) =>
  w.kind === 'text' &&
  Array.isArray(w.props?.runs) &&
  w.props.runs.some(r => isObj(r) && 'bindHref' in r)

const isLink = (w: Node) =>
  rowLink(w) ||
  w.props?.link !== undefined ||
  w.bind?.link !== undefined ||
  control({ ...w, motion: undefined }) === 'a link'

/** The first node under `w` that a visitor can still operate, with what it is. One that is disabled itself is passed over, a disabled block with what it holds: it is judged on its own. */
function working(w: Node): [Node, string] | undefined {
  for (const k of w.children ?? []) {
    if (isOff(k) || (k.kind === 'field' && k.props?.disabled === true)) continue
    // a form is operated through its fields and buttons
    const what =
      k.kind === 'form' ? undefined : rowLink(k) ? 'a link' : control(k)
    if (what) return [k, what]
    const deeper = working(k)
    if (deeper) return deeper
  }
}

/** A disabled block holds nothing that still works, since its mark switches off nothing inside it. A site's check: a surface refuses `disabled` on a block (`surface.disabled`). */
export function checkHeldOff(
  w: Node,
  say: (message: string, path: string) => void,
): void {
  const held = working(w)
  if (!held) return
  const [{ id, kind, props, bind }, what] = held
  const can =
    kind === 'field' ||
    (kind === 'button' && props?.link === undefined && bind?.link === undefined)
  say(
    `Its disabled marks the block and switches off nothing inside it, and it holds ${what} ("${id}") that still works: ${can ? `set disabled on "${id}" too, ` : ''}take "${id}" out of the block, or remove disabled.`,
    'props.disabled',
  )
}

/** `disabled` on a text, a block or a button, judged on what a component use composes: none is a link, a tab is not the selected one, and a block holds nothing that still works. */
export function checkDisabled(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
  components: Component[],
): void {
  let root: Node
  judge(c, trees, composed, components, sets, (w, _spec, say, parent) => {
    if (!parent) root = w
    if (!isOff(w)) return
    if (isLink(w))
      say(
        'Its disabled cannot hold on a link, which has no disabled state: remove the link, or remove disabled.',
        'props.disabled',
      )
    else if (
      tabsOf(w) === 'tab' &&
      tabInfo(root, id => id).get(w.id)?.['aria-selected'] === 'true'
    )
      say(
        'It is the tab selected when the page loads, and a disabled tab would leave its panel open with no way back to it: start the state on another tab, or remove disabled.',
        'props.disabled',
      )
    else if (w.kind !== 'button') c.site?.checkHeldOff?.(w, say)
  })
}
