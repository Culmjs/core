import type { Component, Node } from '../document/index.ts'
import { isOff, openedBy, ROW_PROPS } from '../document/kinds.ts'
import { isObj } from '../document/rules.ts'
import { tabInfo, tabsOf } from '../document/tabs.ts'
import { motionsOf, walk } from '../document/tree.ts'
import type { Ctx, Tree } from './common.ts'
import { control } from './linked.ts'
import { judge } from './opening.ts'

/** What a bar that is `open` on load is refused with when no button closes it. */
export const OPEN_BAR = 'An open bar needs a close button.'

/** Whether a button closes the popover it points at, disabled or not. */
export const closesBar = (w: Node): boolean =>
  w.kind === 'button' &&
  isObj(w.props) &&
  (w.props.command === 'hide-popover' || w.props.command === 'toggle-popover')

/** A node, or the patch of a look or an instance, that sets `disabled` or `pressed`, or binds one of them or `current`. */
const sets = (o: unknown) =>
  isObj(o) &&
  ((isObj(o.props) &&
    (o.props.disabled !== undefined || o.props.pressed !== undefined)) ||
    (isObj(o.bind) && ROW_PROPS.some(k => o.bind![k as never] !== undefined)))

const isLink = (w: Node) =>
  w.props?.link !== undefined ||
  w.bind?.link !== undefined ||
  control({ ...w, motion: undefined }) === 'a link'

/** What answers the pointer on a block that is no control: a hover motion also gives it a tab stop (compile/motion.ts). */
const hovers = (w: Node) =>
  motionsOf(w).some(m => m.trigger === 'hover')
    ? 'a hover motion'
    : Array.isArray(w.on) && w.on.some(t => t.on === 'hover')
      ? 'a hover trigger'
      : undefined

/** The first node under `w` that a visitor can still operate, with what it is. One that is disabled itself is passed over, a disabled block with what it holds: it is judged on its own. */
function working(w: Node): [Node, string] | undefined {
  for (const k of w.children ?? []) {
    if (isOff(k) || (k.kind === 'field' && k.props?.disabled === true)) continue
    // a form is operated through its fields and buttons
    const what = (k.kind === 'form' ? undefined : control(k)) ?? hovers(k)
    if (what) return [k, what]
    const deeper = working(k)
    if (deeper) return deeper
  }
}

/** A disabled block holds nothing that still works, since its mark switches off nothing inside it. */
function checkHeldOff(
  w: Node,
  selected: (tab: Node) => boolean,
  say: (message: string, path: string) => void,
): void {
  const held = working(w)
  if (!held) return
  const [node, what] = held
  const { id, kind } = node
  if (selected(node))
    return say(
      `Its disabled marks the block and switches off nothing inside it, and it holds the tab selected when the page loads ("${id}"), which cannot be disabled: leave the selected tab enabled and remove disabled from the block, or draw the set without tabs.`,
      'props.disabled',
    )
  const can =
    kind === 'field' ||
    (isOff({ kind, props: { disabled: true } }) && !isLink(node))
  say(
    `Its disabled marks the block and switches off nothing inside it, and it holds ${what} ("${id}") that still works: ${can ? `set disabled on "${id}" too, ` : ''}take "${id}" out of the block, or remove disabled.`,
    'props.disabled',
  )
}

/** A bar that is `open` on load whose close buttons are all disabled, on the tree a component use composes; `checkTree` asks the tree as written, and what it told is not told again. */
export function checkBarOff(
  c: Ctx,
  root: Node,
  w: Node,
  say: (message: string, path: string) => void,
): void {
  if (w.props?.open !== true || w.props.layer !== 'popover-manual') return
  const closers: Node[] = []
  walk(root, k => {
    if (closesBar(k) && k.props!.opens === w.id) closers.push(k)
  })
  if (
    closers.length &&
    closers.every(isOff) &&
    !c.out.some(
      p =>
        p.message === OPEN_BAR &&
        (w.id === p.nodeId || w.id.endsWith(`.${p.nodeId}`)),
    )
  )
    say(OPEN_BAR, 'props.open')
}

/** Why a button cannot have `pressed`: it already says something else of itself. */
function pressedProblem(w: Node): string | undefined {
  const does = (k: string) =>
    Array.isArray(w.on) && w.on.some(t => isObj(t) && isObj(t.do) && k in t.do)
  if (isLink(w))
    return 'A link goes to a place and is not on or off: remove pressed, or remove the link.'
  if (tabsOf(w) === 'tab')
    return 'A tab is marked by its panel being open, not as pressed: remove pressed.'
  if (openedBy(w).length)
    return 'A button that opens a popover or a dialog says whether that is open, not whether it is pressed: remove pressed.'
  if (w.props?.current || w.bind?.current)
    return 'A button is marked as the current page or as pressed, not both: remove pressed, or remove current.'
  if (does('filter') || does('scheme'))
    return 'A filter or scheme button is already marked while it is the chosen one: remove pressed.'
  // one with no `dir` goes up and then down, and marks its header cell instead
  return w.on?.some(t => isObj(t?.do) && 'sort' in t.do && 'dir' in t.do)
    ? 'A sort button with a dir is already marked while the list is in its order: remove pressed.'
    : undefined
}

/** Whether a click decides `pressed`, so that a row's field would be read and never used. */
const clickDecides = (w: Node) =>
  Array.isArray(w.on) &&
  w.on.some(
    t =>
      isObj(t) &&
      t.on === 'click' &&
      isObj(t.do) &&
      ('set' in t.do ||
        'toggle' in t.do ||
        ('value' in t.do && 'to' in t.do && !isObj(t.do.to))),
  )

/** `disabled` on a text, a block or a button, and `pressed` on a button, judged on what a component use composes: none is a link, a tab is not the selected one, and a block holds nothing that still works. */
export function checkDisabled(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
  components: Component[],
): void {
  let root: Node
  // read once per tree, however many of its tabs are disabled
  let tabs: ReturnType<typeof tabInfo> | undefined
  const selected = (k: Node) =>
    tabsOf(k) === 'tab' &&
    (tabs ??= tabInfo(root, x => x)).get(k.id)?.['aria-selected'] === 'true'
  judge(c, trees, composed, components, sets, (w, _spec, say, parent) => {
    if (!parent) {
      root = w
      tabs = undefined
    }
    c.site?.checkBarOff?.(c, root, w, say)
    const at =
      w.kind !== 'button'
        ? undefined
        : w.props?.pressed !== undefined
          ? 'props.pressed'
          : w.bind?.pressed && 'bind.pressed'
    const bad = at && pressedProblem(w)
    if (bad) say(bad, at)
    else if (w.kind === 'button' && w.bind?.pressed && clickDecides(w))
      say(
        'The state or site value that its click sets decides whether it is pressed, so the field of the row is never used: remove the binding, or remove that click.',
        'bind.pressed',
      )
    if (w.kind === 'button' && w.bind?.disabled && isLink(w))
      say(
        'Its disabled cannot hold on a link, which has no disabled state: remove the link, or remove the binding for "disabled".',
        'bind.disabled',
      )
    if (!isOff(w)) return
    if (isLink(w))
      say(
        'Its disabled cannot hold on a link, which has no disabled state: remove the link, or remove disabled.',
        'props.disabled',
      )
    else if (selected(w))
      say(
        'It is the tab selected when the page loads, and a disabled tab would leave its panel open with no way back to it: start the state on another tab, or remove disabled.',
        'props.disabled',
      )
    else if (w.kind !== 'button') checkHeldOff(w, selected, say)
  })
}
