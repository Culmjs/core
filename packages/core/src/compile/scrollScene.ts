import type { Decl, Look, Node } from '../document/index.ts'
import { itemStateOk, siteStateOk } from '../document/app.ts'
import { declsOf, ENDS, scrollsBy, whenDecls } from '../document/layers.ts'
import { walk } from '../document/tree.ts'
import { interactiveLayers, layoutDisplays, WIDTHS } from '../layout/display.ts'
import type { HtmlNode } from './html.ts'
import { NO, YES, type StateConditions } from './stateConditions.ts'

// clip:pill/arch and line clamping write overflow:hidden after authored overflow.
const overflow = (d?: Decl) =>
  d?.clip === 'pill' || d?.clip === 'arch' || d?.clampLines
    ? true
    : d?.overflow === undefined
      ? undefined
      : scrollsBy(d)
const scrollingLayer = (el: HtmlNode | undefined) =>
  el?.tag === 'dialog' || el?.attrs?.popover !== undefined

type Facts = { visible: number; scroller: number }

/** Check the actual width/theme AND declared-state conditions on the same path.
 * Only nodes on paths to queried targets need predicates; other page state is never enumerated. */
export function renderedFacts(
  roots: readonly Node[],
  header: Node,
  site: HtmlNode,
  rendered: ReadonlyMap<Node, HtmlNode>,
  classOf: ReadonlyMap<string, string>,
  scheme: Look['dark'],
  conditions: StateConditions,
) {
  const parents = new Map<Node, Node | null>()
  for (const root of roots) walk(root, (w, p) => void parents.set(w, p))
  const memo = new Map<Node, Facts[]>()
  const themes = scheme === 'auto' ? [false, true] : [scheme === 'dark']

  function guard(w: Node, i: number) {
    const { state: name, is } = w.style!.when![i]!
    // a field of the row: known in a row that is written, not in the template of a live list
    if (itemStateOk(name))
      return w.rowLayers
        ? w.rowLayers.includes(i)
          ? YES
          : NO
        : conditions.unknown(rendered.get(w) ?? site, `${name}=${i}`)
    const value = String(is)
    let result = NO
    let declared = false
    const match = (n: Node, el: HtmlNode | undefined) => {
      if (!el || el.attrs?.[`data-s-${name}`] === undefined) return
      const decl = n.state?.find(s => s.name === name)
      if (decl) {
        declared = true
        result = conditions.or(result, conditions.equals(el, decl, value))
      }
    }
    // styles.ts writes holder-self OR matching ancestor selectors. Two holders
    // sharing a name are different variables, including the header on the site wrapper.
    match(header, site)
    for (let n: Node | null | undefined = w; n; n = parents.get(n))
      match(n, rendered.get(n))
    if (declared) return result
    // A site value, or the state of the nearest live node, changes after the page is written: it can hold or not.
    if (name === 'live' || siteStateOk(name)) {
      let holder: HtmlNode = site
      if (name === 'live')
        for (let n: Node | null | undefined = w; n; n = parents.get(n))
          if (n.live) {
            holder = rendered.get(n) ?? site
            break
          }
      return conditions.unknown(holder, `${name}=${value}`)
    }
    return result
  }
  function facts(w: Node): Facts[] {
    const known = memo.get(w)
    if (known) return known
    const parent = parents.get(w),
      up = parent && facts(parent)
    const el = rendered.get(w),
      cls = classOf.get(w.id)
    const styled =
      !!el &&
      cls !== undefined &&
      String(el.attrs?.class).split(' ').includes(cls)
    const s = styled ? w.style : undefined
    const native = scrollingLayer(el)
    const rules = (s?.when ?? []).flatMap(({ decl = {} }, i) => {
      const scroll = overflow(decl)
      return scroll !== undefined || decl.hidden !== undefined
        ? [{ decl, scroll, guard: guard(w, i) }]
        : []
    })
    // whether the pointer or the scheme an entry's own layers wait for holds is not known here either
    const entries = [
      ...(s?.atWidth ?? []).map(x => x.decl),
      ...(s?.when ?? []).flatMap(x =>
        whenDecls(x).flatMap(([k, d]) => (k === 'decl' ? [] : [d])),
      ),
    ]
    const clamp = rules.reduce(
      (c, r) => (r.decl.clampLines ? conditions.or(c, r.guard) : c),
      NO,
    )
    const evaluate = (hovered: boolean) =>
      themes.flatMap((dark, t) => {
        const plain = styled
          ? layoutDisplays(w, dark, false, hovered)
          : undefined
        const clamped =
          styled && clamp !== NO
            ? layoutDisplays(w, dark, true, hovered)
            : undefined
        const base = overflow(s?.base) ?? native
        const interactive = interactiveLayers.some(
          k => overflow(s?.[k]) === true,
        )
        let scroll =
          ((dark ? overflow(s?.dark) : undefined) ?? (base || interactive))
            ? YES
            : NO
        // Non-visibility when rules precede both responsive layers.
        for (const r of rules)
          if (r.scroll !== undefined)
            scroll = conditions.override(scroll, r.guard, r.scroll)
        // A container's width is not known here: an entry that can scroll may, and one that shows may.
        if (entries.some(d => overflow(d))) scroll = YES
        return WIDTHS.map((layout, i) => {
          if (layout !== 'desktop') {
            const override = overflow(s?.[layout])
            if (override !== undefined) scroll = override ? YES : NO
          }
          let show =
            (plain?.[layout] ?? true) ? YES : clamped?.[layout] ? clamp : NO
          // Declared-state visibility is emitted last, including over phone hides.
          for (const r of rules)
            if (r.decl.hidden !== undefined)
              show = conditions.override(show, r.guard, !r.decl.hidden)
          if (entries.some(d => d.hidden === false)) show = YES
          return {
            visible: conditions.and(
              up?.[WIDTHS.length * t + i].visible ?? YES,
              el ? show : NO,
            ),
            scroller: scroll,
          }
        })
      })
    // Hover can persist across a state change, but a permanently boxless
    // element never has a way to acquire it.
    let result = evaluate(false)
    if (s?.hover?.clampLines && result.some(v => v.visible !== NO))
      result = evaluate(true)
    memo.set(w, result)
    return result
  }
  return { parents, facts }
}

export function scrollScene(
  root: Node,
  header: Node,
  site: HtmlNode,
  rendered: ReadonlyMap<Node, HtmlNode>,
  classOf: ReadonlyMap<string, string>,
  scheme: Look['dark'],
  /** The narrowest window a side header is a column in; Infinity without one. */
  side: number,
  conditions: StateConditions,
) {
  const { parents, facts } = renderedFacts(
    [root],
    header,
    site,
    rendered,
    classOf,
    scheme,
    conditions,
  )
  return (owner: Node, targets: (Node | undefined)[]) => {
    let views: Facts[][] | undefined
    const targetViews = () =>
      (views ??= targets.flatMap(n => (n && rendered.has(n) ? [facts(n)] : [])))
    for (let n = parents.get(owner); n; n = parents.get(n)) {
      // No scroll source means no satisfiability check (however complex the
      // target's display rules might be). The full cascade decides actual candidates.
      if (
        !scrollingLayer(rendered.get(n)) &&
        !declsOf(n.style).some(d => overflow(d) === true)
      )
        continue
      const scroll = facts(n)
      if (
        scroll.some(f => f.scroller !== NO) &&
        targetViews().some(v =>
          v.some(
            (f, i) => conditions.and(f.visible, scroll[i].scroller) !== NO,
          ),
        )
      )
        return n.id
    }
    if (
      root === header &&
      side < Infinity &&
      targetViews().some(v =>
        v.some(
          // a band of widths has the side header's scrollport where it ends at or past the width that starts it
          (f, i) => {
            const band = WIDTHS[i % WIDTHS.length]!
            return (
              (band === 'desktop' || ENDS[band] >= side) && f.visible !== NO
            )
          },
        ),
      )
    )
      return 'site header'
  }
}
