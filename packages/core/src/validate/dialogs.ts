import {
  walk,
  type Component,
  type Node,
  type SiteDocument,
  type SiteStyles,
} from '../document/index.ts'
import {
  dialogName,
  droppedSampleText,
  hiddenEverywhere,
} from '../document/names.ts'
import { isOff } from '../document/kinds.ts'
import { isObj } from '../document/rules.ts'
import { add, addComposed, type Ctx, type TCtx, type Tree } from './common.ts'
import { unrollInstances } from './unroll.ts'

/**
 * A dialog with no name for a screen reader: site-only (`SITE`), so the sentences never reach a surface's client, which has no dialogs.
 * `has` finds a node the way the compiler does (`targets`), so a name the compiler would not write is refused.
 */
export function checkDialogName(
  w: Node,
  has: (id: string) => boolean,
  say: (message: string, path: string) => void,
) {
  if (dialogName(w, has)) return
  if (w.kind === 'free')
    return say('A dialog needs a name: give it a heading.', 'props.layer')
  const by = w.props?.labelledBy
  say(
    typeof by === 'string'
      ? `A dialog's labelledBy names ${by}, which is not on this page, so the dialog has no name: point labelledBy at the text that names it, or give the dialog a heading.`
      : 'A dialog needs a name: give it a heading, or set labelledBy to the text that names it.',
    'props.labelledBy',
  )
}

/** What a dialog with `closedby: 'none'` is refused with when nothing in it closes it: Escape does nothing, so a keyboard visitor has no way out. */
export const CLOSEDBY_TRAP =
  'A dialog with closedby none cannot be closed by a visitor, since Escape does nothing: give the dialog a button that closes it and is never hidden or disabled (a button whose command is close, pointing at the dialog), or use closerequest.'

/** Whether a button that is not disabled closes the dialog `id`, the two ways the compiler writes the native command (`commandOf`, `nativeCommand`): its own command, or a click trigger that closes it. */
const closes = (k: Node, id: string) =>
  k.kind === 'button' &&
  !isOff(k) &&
  // a close button with a link closes only while a script runs, and one with `type: "submit"` only when its form is valid: neither is a sure way out
  ((isObj(k.props) &&
    k.props.command === 'close' &&
    k.props.opens === id &&
    k.props.link === undefined &&
    k.props.type !== 'submit') ||
    (Array.isArray(k.on) &&
      k.on.some(
        t =>
          t.on === 'click' &&
          isObj(t.do) &&
          'close' in t.do &&
          t.do.close === id,
      )))

/** Whether a block can be left out of the page by its `hide` map, a `showIf` or `showIfAny` (an empty field draws nothing), a `repeat` or live list (no rows, no block), a `hidden: true` in any layer or `when` decl, or by being a layer itself: any one is enough, with no cascade arithmetic. */
const mayVanish = (k: Node): boolean =>
  Object.values(k.hide ?? {}).some(Boolean) ||
  k.showIf !== undefined ||
  k.showIfAny !== undefined ||
  k.repeat !== undefined ||
  k.props?.layer !== undefined ||
  Object.entries(k.style ?? {}).some(([layer, v]) =>
    layer === 'when'
      ? Array.isArray(v) &&
        v.some(x => isObj(x) && isObj(x.decl) && x.decl.hidden === true)
      : isObj(v) && v.hidden === true,
  )

/** A button of the dialog's own that closes it and a visitor can always reach: it, and every block down to it, is never hidden and no layer. A close button outside a modal is no way out: the page behind it is inert. */
const holdsCloser = (w: Node, id: string): boolean =>
  (w.children ?? []).some(
    k => !mayVanish(k) && (closes(k, id) || holdsCloser(k, id)),
  )

/** A dialog that Escape cannot close, with no control of its own that does: site-only (`SITE`), asked of the composed dialog, whose ids and targets an instance has already pointed at the new ids. */
export function checkClosedby(
  w: Node,
  say: (message: string, path: string) => void,
) {
  if (!holdsCloser(w, w.id)) say(CLOSEDBY_TRAP, 'props.closedby')
}

const hasInstanceDescendant = (w: Node): boolean =>
  (w.children ?? []).some(
    k => k.kind === 'instance' || hasInstanceDescendant(k),
  )

const drawnTargets = (...roots: (Node | undefined)[]): Set<string> => {
  const out = new Set<string>()
  const visit = (w: Node) => {
    if (hiddenEverywhere(w)) return
    if (!droppedSampleText(w)) out.add(w.id)
    for (const k of w.children ?? []) visit(k)
  }
  for (const r of roots) if (r) visit(r)
  return out
}

const variantTouchesDialog = (v: unknown): boolean =>
  isObj(v) &&
  isObj(v.patch) &&
  Object.values(v.patch).some(
    o =>
      isObj(o) &&
      ((isObj(o.props) &&
        ('layer' in o.props ||
          'level' in o.props ||
          'labelledBy' in o.props ||
          'sample' in o.props)) ||
        o.hide !== undefined),
  )

/** Raw dialog naming check in `checkSettings`: defers dialogs whose heading or `labelledBy` target may come from an instance. */
export function checkRawDialog(
  c: Ctx,
  t: TCtx,
  w: Node,
  say: (message: string, path: string) => void,
): void {
  const roots =
    t.which === 'component'
      ? [t.root]
      : [t.root, c.header?.root, c.footer?.root]
  const drawn = drawnTargets(...roots)
  const by = isObj(w.props) ? w.props.labelledBy : undefined
  const defer =
    hasInstanceDescendant(w) ||
    (typeof by === 'string' &&
      !drawn.has(by) &&
      (t.which === 'component'
        ? t.entries
        : [t, c.header, c.footer].flatMap(x => x?.entries ?? [])
      ).some(x => x.w.kind === 'instance'))
  if (!defer) checkDialogName(w, id => drawn.has(id), say)
}

/** Composed dialog naming check across component variants and composed trees (site-only, so never bundled into a surface client). */
export function checkComposedDialogs(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
  components: Component[],
  env: {
    fonts: SiteDocument['fonts']
    styles: SiteStyles
    kinds: Ctx['kinds']
  },
): void {
  const badVariantDialogs = new Set<string>()
  for (const comp of components) {
    const ct = c.compTrees.get(comp.id)
    if (!ct || !comp.variants.some(variantTouchesDialog)) continue
    const before = c.out.length
    comp.variants.forEach((v, vi) => {
      if (!variantTouchesDialog(v)) return
      const budget = { n: 0, over: false }
      const vTree = unrollInstances(
        {
          kind: 'instance',
          component: comp.id,
          id: comp.root.id,
          name: comp.root.name,
          slot: {},
          set: isObj(v.when) ? (v.when as Record<string, string>) : undefined,
        },
        components,
        env,
        budget,
      )
      if (budget.over) return
      const drawn = drawnTargets(vTree)
      walk(vTree, w => {
        if (w.props?.layer !== 'dialog') return
        const partId =
          w === vTree ? comp.root.id : w.id.slice(vTree.id.length + 1)
        checkDialogName(
          w,
          id => drawn.has(id),
          (msg, path) => {
            badVariantDialogs.add(`${comp.id}|${partId}`)
            add(
              c,
              ct.root,
              msg,
              `variants.${vi}.patch.${partId.slice(0, 40)}.${path}`,
            )
          },
        )
      })
    })
    c.site?.own?.(c.out, before, ct.origRoot ?? ct.root)
  }
  if (!trees.some(t => t.entries.some(e => e.w.kind === 'instance'))) return
  const hdr = c.header ? composed(c.header).tree : undefined
  const ftr = c.footer ? composed(c.footer).tree : undefined
  const hasCompDialog = [...c.comps.values()].some(
    comp =>
      comp.variants.some(variantTouchesDialog) ||
      (c.compTrees.get(comp.id)?.entries ?? []).some(
        ({ w }) => w.props?.layer === 'dialog',
      ),
  )
  for (const t of trees) {
    const hasInst = t.entries.some(e => e.w.kind === 'instance')
    const hasDialog = t.entries.some(({ w }) => w.props?.layer === 'dialog')
    if (!hasInst && !hasDialog) continue
    const hasOver = t.entries.some(
      ({ w }) =>
        w.kind === 'instance' &&
        (w.set !== undefined || w.overrides !== undefined),
    )
    if (!hasCompDialog && !hasOver && !hasDialog) continue
    const { tree, over } = composed(t)
    if (over) continue
    const before = c.out.length
    const authored = new Map(t.entries.map(e => [e.w.id, e.w]))
    let drawn: Set<string> | undefined
    walk(tree, w => {
      if (w.props?.layer !== 'dialog') return
      drawn ??= drawnTargets(
        ...(t.which === 'component' ? [tree] : [tree, hdr, ftr]),
      )
      const localId =
        t.comp && w !== tree ? w.id.slice(tree.id.length + 1) : w.id
      if (t.comp && badVariantDialogs.has(`${t.comp.id}|${localId}`)) return
      const from = authored.get(w.id)
      if (!from || from.kind === 'instance') {
        let ownerId = localId
        while (!authored.has(ownerId) && ownerId.includes('.'))
          ownerId = ownerId.slice(0, ownerId.lastIndexOf('.'))
        const owner = authored.get(ownerId)
        if (owner?.kind === 'instance' && typeof owner.component === 'string') {
          const comp = c.comps.get(owner.component)
          const partId = comp
            ? localId === ownerId
              ? comp.root.id
              : localId.slice(ownerId.length + 1)
            : undefined
          if (comp && partId && badVariantDialogs.has(`${comp.id}|${partId}`))
            return
        }
      }
      checkDialogName(
        w,
        id => drawn!.has(id),
        (msg, path) => addComposed(c, t, authored, tree, w, msg, path),
      )
    })
    c.site?.own?.(c.out, before, t.origRoot ?? t.root)
  }
}
