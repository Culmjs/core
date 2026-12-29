import type {
  ComponentProp,
  Component,
  FontRef,
  Node,
  Override,
  Problem,
} from '../document/index.ts'
import { ROW_FILLED } from '../document/kinds.ts'
import { applyOverride, settingEnd } from '../document/components.ts'
import { foldsOn } from '../document/layers.ts'
import { isObj } from '../document/rules.ts'
import { openingPlan } from '../style/openingPlan.ts'
import { itemRefs } from '../document/app.ts'
import { templateIndex } from '../document/tree.ts'
import { partsOf } from './components.ts'
import { TOGGLE } from './surface.ts'
import { unrollInstances } from './unroll.ts'
import {
  add,
  addComposed,
  innerFirst,
  placeOf,
  specOf,
  type Ctx,
  type Tree,
  type Which,
} from './common.ts'

/**
 * What a published page cannot honour, refused at the edit rather than dropped when it is written. Site-only (`SITE`), so these sentences
 * never reach a surface's client (but for the menu toggle's, which a surface refuses in the same words, `surface.toggle`): a top block's show condition, a menu's `toggle` where the menu does not fold, and what a live list's row, which the page script copies and fills, cannot realise.
 */
const UC = 'UNSUPPORTED_CAPABILITY'
const WHO: Record<Which, string> = {
  page: "This page's top block",
  header: "The header's top block",
  footer: "The footer's top block",
  component: "The component's top block",
}
const fromItem = (r: unknown) => isObj(r) && r.from === 'item'
const fromValue = (r: unknown) => isObj(r) && r.from === 'value'
const runsHave = (runs: unknown, fn: (r: Record<string, unknown>) => boolean) =>
  Array.isArray(runs) && runs.some(r => isObj(r) && fn(r))
const hasRunValue = (v: unknown) =>
  runsHave(v, r => fromValue(r.bind) || fromValue(r.bindHref))
const hasPatchInterest = (patch: unknown): boolean =>
  isObj(patch) &&
  Object.values(patch).some(
    o =>
      isObj(o) &&
      isObj(o.props) &&
      (o.props.toggle !== undefined ||
        o.props.level === 'code' ||
        hasRunValue(o.props.runs)),
  )
const hasNodeInterest = (w: Node): boolean => {
  if (w.each !== undefined) return true
  if (w.live !== undefined && w.repeat !== undefined) return true
  const p = isObj(w.props) ? w.props : {}
  if (w.kind === 'menu' && p.toggle !== undefined) return true
  if (hasRunValue(p.runs)) return true
  if (isObj(w.bind) && Object.values(w.bind).some(fromValue)) return true
  return (
    w.kind === 'instance' &&
    (hasPatchInterest(w.overrides) ||
      (isObj(w.set) && Object.values(w.set).some(hasRunValue)))
  )
}
const defaultValues = (comp: Component): Record<string, unknown> => {
  const values: Record<string, unknown> = {}
  for (const p of Array.isArray(comp.props) ? comp.props : []) {
    if (!isObj(p) || typeof p.key !== 'string') continue
    values[p.key] =
      p.type === 'choice'
        ? (p.default ?? (Array.isArray(p.options) ? p.options[0] : undefined))
        : p.default
  }
  return values
}
const liveRowParts = (root: Node): Set<Node> => {
  const out = new Set<Node>()
  const walkRow = (w: Node, row: boolean) => {
    if (row) out.add(w)
    const tpl =
      w.live !== undefined && w.repeat !== undefined
        ? w.children?.[templateIndex(w)]
        : undefined
    for (const k of w.children ?? []) walkRow(k, row || k === tpl)
  }
  walkRow(root, false)
  return out
}
const ROW_CONDITION =
  'This block has a show condition on a field of the row, but a live list copies every row without judging it, so the condition would be ignored. Remove the condition and let the source return only the rows that should show.'
const ROW_CODE =
  'This code block shows a field of the row, but a live list writes row fields into paragraph text only, so the code would stay empty. Use a paragraph for the field.'
const ROW_ANNOUNCE =
  'A live list draws its rows anew with each load, so a row cannot say what changed: put announce on a block around the list.'
const ROW_STATE =
  'A live list copies its row after the page scripts have run, so a row cannot hold its own state. Move the state to a block outside the list.'
const ROW_FILM =
  'A live list copies its rows after the page scripts have run, so a video in a row cannot start by itself. Remove autoplay, or move the video out of the list.'
/** The trigger verbs of `data-s-on` that the list tools do not own (a list action in a row is refused by `checkComposedLive`). */
const WIRED_ONCE = [
  'set',
  'toggle',
  'step',
  'goTo',
  'scrollTo',
  'open',
  'close',
  'play',
  'pause',
]
const rowLayer = (source: unknown) =>
  `A live list copies its row, so a layer in it would repeat its id. Put one layer outside the list, give it "each": "${String(source).slice(0, 40)}", and open it from the row's button.`
/** A trigger other than a click that takes a value from the row: only a press is given its row in the browser. */
const takesRow = (x: unknown) =>
  isObj(x) &&
  x.on !== 'click' &&
  isObj(x.do) &&
  'to' in x.do &&
  fromItem(x.do.to)
const ROW_SET =
  'In a live list, only a click takes a value from the row: write "on": "click", or a fixed value in to.'
const SHEET_SET =
  'In a sheet, only a click takes a value from the row it shows: write "on": "click", or a fixed value in to.'
const ROW_RADIO =
  "A live row repeats this group's name, so a choice in one row would clear the others: use a select, or put the radio in a form."
const SHEET_LIST =
  'A sheet is filled when it opens, so it cannot repeat a list of its row. Set a site value from the row and load a live list with it.'
const SHEET_IF =
  'A sheet is filled when it opens, so a show condition on the row is not judged. Hide the block with a when layer on item.<field> that sets hidden.'
const SHEET_CODE =
  'This code block shows a field of the row, but a sheet fills only paragraph text, so the code would stay empty. Use a paragraph for the field.'
const SHEET_OUTER =
  "A live list's row reads the row of the sheet around it, which is not known when the list is written. Return the field with the list's own rows."
const SHEET_SHEET =
  'This sheet stands in another, whose row is not known when the page is written, so a field of that row would stay empty. Return the field with the rows that open this sheet, and read it without outer.'
const sheetBind = (k: string) =>
  `This block binds "${k}" to a field of the row, but a sheet fills only the words of a paragraph, a button's label, the link of a button, an image, a row, a column or a box, an image's source and alt, and a tip, so "${k}" would stay empty. Remove the binding and write "${k}" on the block instead.`
const ROW_OPENING =
  'Its transition opening would play again each time the list reloads, because a live list draws its rows anew: remove opening, or move the block out of the list.'
/** Whether a block of a row would play its opening again with each load. */
const replays = (c: Ctx, w: Node): boolean => {
  const spec = specOf(c, w.kind)
  const play = spec && openingPlan(w.kind, w.props, w.style, spec.styles)
  return !!play?.plays && !play.layer && w.kind !== 'details'
}
type Wrong = { tag: string; message: string; path: string }
/** What a page cannot honour of a composed block's own props and style: what an override or a look can write. `row` is whether it sits in a live list's row. */
const wrongs = (c: Ctx, w: Node, row: boolean): Wrong[] => {
  const p = isObj(w.props) ? w.props : {}
  const out: Wrong[] = []
  const say = (tag: string, message: string, path: string) =>
    void out.push({ tag, message, path })
  // the compiler draws the toggle glyph only on a menu that folds
  if (w.kind === 'menu' && p.toggle !== undefined && !foldsOn(p.foldOn))
    say('toggle', TOGGLE, 'props.toggle')
  if (Array.isArray(p.runs))
    (p.runs as unknown[]).forEach((x, ri) => {
      if (!isObj(x)) return
      if (fromValue(x.bindHref))
        say(`val-href.${ri}`, valueBind('link'), 'props.runs')
      else if (p.level === 'code' && fromValue(x.bind))
        say('val-code', valueBind('text'), 'props.runs')
    })
  if (!row) return out
  if (
    p.level === 'code' &&
    runsHave(p.runs, x => fromItem(x.bind) || fromItem(x.bindHref))
  )
    say('row-code', ROW_CODE, 'props.runs')
  if (w.kind === 'video' && p.autoplay === true)
    say('row-film', ROW_FILM, 'props.autoplay')
  // a block a state shows is drawn anew with each load, and a block that is new starts from its starting rule; a details has none, and a layer opens only when told to
  if (replays(c, w)) say('row-opening', ROW_OPENING, 'style.base.transition')
  return out
}
/** Whether anything a part, its looks or its properties write could be wrong (`wrongs`), so a component with nothing to judge composes no look. */
const mayBeWrong = (
  parts: (Node | Override)[],
  defaults: unknown[],
  row: boolean,
) => {
  const props = parts.map(o => (isObj(o.props) ? o.props : {}))
  const runs = [...props.map(p => p.runs), ...defaults]
  return (
    props.some(p => p.toggle !== undefined) ||
    runs.some(r => runsHave(r, x => fromValue(x.bindHref))) ||
    (props.some(p => p.level === 'code') &&
      runs.some(r => runsHave(r, x => !!x.bind || !!x.bindHref))) ||
    (row &&
      (parts.some(o => o.style?.base?.transition?.opening === true) ||
        props.some(p => p.autoplay === true)))
  )
}
/** The looks that apply by default (`byDefault`), and those that apply when a use makes the pick of look `i` (`picked[i]`), by index and in order. */
const looksBeside = (comp: Component) => {
  const vals = defaultValues(comp)
  const under = (values: Record<string, unknown>) =>
    comp.variants.flatMap((v, i) =>
      Object.entries(v.when).every(([k, x]) => values[k] === x) ? [i] : [],
    )
  return {
    byDefault: under(vals),
    picked: comp.variants.map(v => under({ ...vals, ...v.when })),
  }
}
/** The field of look `o` that a problem at `path` is told at: the one it names, or, when the look brings the other half of the pair, what the look does set. */
const toldAt = (o: Override, path: string): string => {
  const has = path
    .split('.')
    .reduce<unknown>((x, k) => (isObj(x) ? x[k] : undefined), o)
  if (has !== undefined) return path
  if (path === 'props.runs' && o.props?.level !== undefined)
    return 'props.level'
  return o.style ? 'style' : o.props ? 'props' : 'hide'
}
/** How many times a site's parts are composed again to find which of several looks is at fault; past it, the last look that writes the field is named, since it wins. */
const MAX_NAMING = 1000
/**
 * What the looks of a component make wrong in its part `partId`, by the look's index. The part is composed alone, as a page would compose it (its defaults, then
 * each look that applies, in order): a look is judged with every look beside it, and the one it is not wrong without is named. Looks that apply together are told
 * once for the same problem. What is wrong in the component's default form is left to its own tree.
 */
const lookWrongs = (
  c: Ctx,
  comp: Component,
  partId: string,
  part: Node,
  row: boolean,
  { byDefault, picked }: ReturnType<typeof looksBeside>,
  naming: { left: number },
): (Wrong & { vi: number })[] => {
  const own = comp.variants.map(v =>
    Object.hasOwn(v.patch, partId) ? v.patch[partId] : undefined,
  )
  const props = comp.props.filter(p => p.type !== 'choice' && p.part === partId)
  if (
    !mayBeWrong(
      [part, ...own.filter(o => o !== undefined)],
      props.map(p => p.default),
      row,
    )
  )
    return []
  const master = unrollInstances(
    { id: 'u', kind: 'instance', name: '', slot: {}, component: comp.id },
    [{ ...comp, root: { ...part, children: [] }, props, variants: [] }],
    { fonts: [...c.fonts] as FontRef[], styles: c.styles, kinds: c.kinds },
  )
  // the part under some looks, built from the one under all but the last of them, so picks that share looks share the work
  const composed = new Map([['', master]])
  const compose = (on: number[]): Node => {
    const key = on.join()
    let w = composed.get(key)
    if (!w) {
      const under = compose(on.slice(0, -1))
      w = { ...under, style: { ...under.style } }
      // it was held to the save check already, so a page would not drop it
      applyOverride(w, own[on.at(-1)!]!)
      composed.set(key, w)
    }
    return w
  }
  const memo = new Map<string, Wrong[]>()
  const judge = (looks: number[]): Wrong[] => {
    const on = looks.filter(i => own[i])
    const key = on.join()
    let hit = memo.get(key)
    if (!hit) memo.set(key, (hit = wrongs(c, compose(on), row)))
    return hit
  }
  const known = new Set(judge(byDefault).map(x => x.tag))
  const out = new Map<string, Wrong & { vi: number }>()
  own.forEach((o, self) => {
    if (!o) return
    const looks = picked[self]!
    for (const x of judge(looks)) {
      if (known.has(x.tag)) continue
      const beside = looks.filter(i => own[i] && !byDefault.includes(i))
      if (beside.some(i => out.has(`${i}|${x.tag}`))) continue
      const cures = (i: number) =>
        naming.left-- > 0 &&
        !judge(looks.filter(k => k !== i)).some(y => y.tag === x.tag)
      const sets = (i: number) => toldAt(own[i]!, x.path) === x.path
      const vi = [self, ...beside].find(cures) ?? beside.findLast(sets) ?? self
      out.set(`${vi}|${x.tag}`, { ...x, vi, path: toldAt(own[vi]!, x.path) })
    }
  })
  return [...out.values()].sort((a, b) => a.vi - b.vi)
}
const endsAt = (c: Ctx, comp: Component, p: ComponentProp) =>
  settingEnd(c.comps, comp, p)
/** Whether a use binds the show-or-hide property of its component's top part. */
const bindsTop = (c: Ctx, w: Node): boolean => {
  const comp =
    w.kind === 'instance' ? c.comps.get(w.component as string) : undefined
  return (
    !!comp &&
    comp.props.some(
      p =>
        isObj(w.bind) &&
        w.bind[p.key] !== undefined &&
        endsAt(c, comp, p)?.prop.field === 'hidden' &&
        endsAt(c, comp, p)?.id === comp.root.id,
    )
  )
}
const rowTrigger = (verb: string) =>
  `A live list copies its row after the page scripts have run, so a trigger in a row (${verb}) would never run. Move the control outside the list, or use the row's link for navigation.${/^(set|toggle|step)$/.test(verb) ? ' To act on the row, set a site value from it: { "value": "…", "to": { "from": "item", "field": "…" } }.' : ''}`
const ROW_PRESSED =
  'A live list copies its row after the page scripts have run, so a button in a row cannot follow the site value it sets. Remove pressed, or move the button outside the list.'
const rowBind = (k: string) =>
  `This block binds "${k}" to a field of the row, but a live list fills only a button's label, the link of a button, an image, a row, a column or a box, an image's source, a tip and the words of a paragraph, so "${k}" would stay empty. Remove the binding and write "${k}" on the block instead.`
const valueBind = (k: string) =>
  `This block reads a site value into "${k}", but the page sets it once when it loads and never updates it. Bind the words of a paragraph instead, which the page keeps current, or remove the binding.`

/** The tree root each problem of `checkTree` came from, so a refusal can name the operation on that tree when two trees share a local id. */
const roots = new WeakMap<Problem, Node>()
export const own = (out: Problem[], from: number, root: Node): void =>
  out.slice(from).forEach(p => roots.set(p, root))
export const ownerOf = (p: Problem): Node | undefined => roots.get(p)

export function checkComposedRows(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
): void {
  // Recursive gate: compose a tree only when it, or a component it uses, holds a live list, menu toggle, or value binding.
  const memo = new Map<Tree, boolean>()
  const needs = (t: Tree): boolean => {
    if (!memo.has(t)) {
      memo.set(t, false)
      memo.set(
        t,
        (t.comp?.variants.some(v => isObj(v) && hasPatchInterest(v.patch)) ??
          false) ||
          (Array.isArray(t.comp?.props) &&
            t.comp.props.some(p => isObj(p) && hasRunValue(p.default))) ||
          t.entries.some(({ w }) => {
            if (hasNodeInterest(w)) return true
            const used =
              w.kind === 'instance' && typeof w.component === 'string'
                ? c.compTrees.get(w.component)
                : undefined
            return used !== undefined && needs(used)
          }),
      )
    }
    return memo.get(t)!
  }

  // Issues already reported on a component's own tree or variant (`<compId>|<localPartId>|<tag>`), so plain uses don't repeat them.
  const compIssues = new Set<string>()
  const naming = { left: MAX_NAMING }

  for (const t of innerFirst(c, trees)) {
    const before = c.out.length
    try {
      const r = t.root
      // a use on top hides through a property of its component's top part; unrolling drops that condition, so it is read off the use
      const shown = r.showIf !== undefined || bindsTop(c, r)
      if (shown || r.showIfAny !== undefined)
        add(
          c,
          r,
          `${WHO[t.which]} has a show condition, but a top block cannot hide itself, so the condition would be ignored and the content would still be published. Remove the condition from this block, put the content inside one new block, and put the condition on that new block.`,
          shown ? 'showIf' : 'showIfAny',
          UC,
        )

      // a value on a prop only a text run keeps current is frozen at its initial: a use's prop is judged by the part it fills
      const reportedValue = new Set<string>()
      for (const { w } of t.entries)
        for (const [k, ref] of Object.entries(isObj(w.bind) ? w.bind : {})) {
          // a field follows its value by a script of its own
          if (!fromValue(ref) || w.kind === 'field') continue
          const comp =
            w.kind === 'instance'
              ? c.comps.get(w.component as string)
              : undefined
          const given = comp?.props.find(x => isObj(x) && x.key === k)
          const end = given && endsAt(c, comp!, given)
          const p = end?.prop
          const part = end?.part
          if (
            w.kind !== 'instance' ||
            (p &&
              p.field !== 'hidden' &&
              (p.field !== 'text' || part?.props?.level === 'code'))
          ) {
            add(c, w, valueBind(k), `bind.${k}`, UC)
            if (comp && p) {
              const at = end.id === comp.root.id ? w.id : `${w.id}.${end.id}`
              if (p.field === 'text') reportedValue.add(`${at}|val-code`)
              else if (p.field === 'link' && typeof p.run === 'number')
                reportedValue.add(`${at}|val-href.${p.run}`)
            }
          }
        }

      // Non-default variants of a component are not active in its default composed tree, so inspect their patches directly.
      if (t.comp && Array.isArray(t.comp.variants) && t.comp.variants.length) {
        const comp = t.comp
        const parts = partsOf(c, comp)
        const inRow = liveRowParts(t.root)
        const beside = looksBeside(comp)
        for (const partId of new Set(
          comp.variants.flatMap(v => Object.keys(v.patch)),
        )) {
          const part = parts.get(partId)
          if (!part || part.kind === 'instance') continue
          const said = new Set<string>()
          for (const x of lookWrongs(
            c,
            comp,
            partId,
            part,
            inRow.has(part),
            beside,
            naming,
          )) {
            compIssues.add(`${comp.id}|${partId}|${x.tag}`)
            const path = `variants.${x.vi}.patch.${partId.slice(0, 40)}.${x.path}`
            if (!said.has(path + x.message)) add(c, t.root, x.message, path, UC)
            said.add(path + x.message)
          }
        }
      }

      if (!needs(t)) continue
      let tree = t.root
      if (t.comp || t.entries.some(e => e.w.kind === 'instance')) {
        const x = composed(t)
        if (x.over) continue
        tree = x.tree
      }
      const authored = new Map(t.entries.map(e => [e.w.id, e.w]))
      const say = (w: Node, message: string, path: string, tag: string) => {
        const at = placeOf(c, t, authored, tree, w)
        const onUsed = compIssues.has(`${at.used}|${tag}`)
        if (at.own) compIssues.add(`${at.own}|${tag}`)
        if (onUsed || reportedValue.has(`${at.local}|${tag}`)) return
        if (tree === t.root) add(c, w, message, path, UC)
        else addComposed(c, t, authored, tree, w, message, path, UC)
      }
      // `row`: the source of the live list whose row this is in; `sheet`: inside a layer with `each`
      const go = (
        w: Node,
        row?: unknown,
        sheet = w.each !== undefined,
        inForm = false,
      ) => {
        inForm ||= w.kind === 'form'
        for (const x of wrongs(c, w, row !== undefined))
          say(w, x.message, x.path, x.tag)
        if (row !== undefined) {
          if (w.props?.layer !== undefined)
            say(w, rowLayer(row), 'props.layer', 'row-layer')
          if (w.kind === 'field' && w.props?.input === 'radio' && !inForm)
            say(w, ROW_RADIO, 'props.input', 'row-radio')
          if (fromItem(w.showIf)) say(w, ROW_CONDITION, 'showIf', 'row-showIf')
          if (Array.isArray(w.showIfAny))
            w.showIfAny.forEach((x, i) => {
              if (fromItem(x))
                say(w, ROW_CONDITION, `showIfAny.${i}`, `row-showIfAny.${i}`)
            })
          for (const [k, x] of Object.entries(isObj(w.bind) ? w.bind : {}))
            if (
              fromItem(x) &&
              !(
                Object.hasOwn(ROW_FILLED, w.kind) &&
                ROW_FILLED[w.kind]!.includes(k)
              )
            )
              say(
                w,
                w.kind === 'field'
                  ? 'A live row cannot fill a field: store the record in values and bind the field to them.'
                  : rowBind(k),
                `bind.${k}`,
                `row-bind.${k}`,
              )
          if (
            w.props?.pressed !== undefined &&
            Array.isArray(w.on) &&
            w.on.some(x => isObj(x) && isObj(x.do) && 'value' in x.do)
          )
            say(w, ROW_PRESSED, 'props.pressed', 'row-pressed')
          if (w.props?.announce === true)
            say(w, ROW_ANNOUNCE, 'props.announce', 'row-announce')
          if (Array.isArray(w.state) && w.state.length)
            say(w, ROW_STATE, 'state', 'row-state')
          if (Array.isArray(w.on))
            w.on.forEach((x, i) => {
              const d = isObj(x) ? x.do : undefined
              // what the states script wires once at load; value, clear and load go to the live script, which scans each copy
              const verb = isObj(d) ? WIRED_ONCE.find(v => v in d) : undefined
              if (verb) say(w, rowTrigger(verb), `on.${i}`, `row-on.${i}`)
              if (takesRow(x)) say(w, ROW_SET, `on.${i}`, 'row-set')
            })
        } else if (sheet) {
          if (Array.isArray(w.on))
            w.on.forEach((x, i) => {
              if (takesRow(x)) say(w, SHEET_SET, `on.${i}`, 'sheet-set')
            })
          if (w.repeat !== undefined && w.live === undefined)
            say(w, SHEET_LIST, 'repeat', 'sheet-repeat')
          if (fromItem(w.showIf)) say(w, SHEET_IF, 'showIf', 'sheet-showIf')
          if (Array.isArray(w.showIfAny) && w.showIfAny.some(fromItem))
            say(w, SHEET_IF, 'showIfAny', 'sheet-showIfAny')
          if (
            w.props?.level === 'code' &&
            runsHave(
              w.props.runs,
              x => fromItem(x.bind) || fromItem(x.bindHref),
            )
          )
            say(w, SHEET_CODE, 'props.runs', 'sheet-code')
          for (const [k, x] of Object.entries(isObj(w.bind) ? w.bind : {}))
            if (
              fromItem(x) &&
              !(
                ROW_FILLED[w.kind]?.includes(k) ||
                (w.kind === 'image' && k === 'alt')
              )
            )
              say(w, sheetBind(k), `bind.${k}`, `sheet-bind.${k}`)
        }
        // every row around it, at any distance, is one that the browser fills
        if (sheet && itemRefs(w).some(r => r.outer))
          say(
            w,
            row === undefined ? SHEET_SHEET : SHEET_OUTER,
            'bind',
            'sheet-outer',
          )
        const list = w.live !== undefined && w.repeat !== undefined
        const tpl = list ? w.children?.[templateIndex(w)] : undefined
        for (const k of w.children ?? [])
          go(
            k,
            k === tpl ? (w.repeat?.source ?? '') : row,
            sheet || undefined,
            inForm,
          )
      }
      go(tree)
    } finally {
      c.site?.own?.(c.out, before, t.origRoot ?? t.root)
    }
  }
}
