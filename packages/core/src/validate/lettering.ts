import type { Component, Decl, Node } from '../document/index.ts'
import { declPaths, declsOf, WIDTH_LAYERS } from '../document/layers.ts'
import { splitsText } from '../document/tree.ts'
import { isObj } from '../document/rules.ts'
import { judge } from './opening.ts'
import type { Ctx, Tree } from './common.ts'

/** A node, or the patch of a look or an instance, that dresses the start of a text, truncates it or wraps it as written. */
const sets = (o: unknown) =>
  isObj(o) &&
  declsOf(o.style as never).some(
    d =>
      d.dropCap !== undefined ||
      d.hangQuotes !== undefined ||
      d.truncate !== undefined ||
      d.preWrap !== undefined,
  )

/** What a text has at each width, the widest first: a later layer keeps what an earlier one set. */
const atWidths = (s: Node['style']): [string, Decl][] => {
  let d: Decl = {}
  return (['base', ...WIDTH_LAYERS] as const).map(l => [
    `style.${l}`,
    (d = { ...d, ...s?.[l] }),
  ])
}

/** Whether the live script writes the first words of a text, in a live row (`live`) or from a site value. */
const written = (w: Node, live: boolean) => {
  const first: unknown = Array.isArray(w.props?.runs)
    ? w.props.runs[0]
    : undefined
  const from = isObj(first) && isObj(first.bind) ? first.bind.from : undefined
  return from === 'value' || (live && (from === 'item' || !!w.bind?.text))
}

/** `dropCap` and `hangQuotes` on the composed trees, beside what cuts, splits or centres the same words. */
export function checkLettering(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
  components: Component[],
): void {
  const live = new Set<Node>()
  judge(c, trees, composed, components, sets, (w, _spec, say, parent) => {
    if (w.live !== undefined || (parent && live.has(parent))) live.add(w)
    if (w.kind !== 'text') return
    const all = declsOf(w.style)
    const at = atWidths(w.style)
    const cap = all.some(d => isObj(d.dropCap))
    const level = String(w.props?.level)
    if (cap) {
      const no =
        level === 'span' || level === 'code'
          ? `level "${level}"`
          : splitsText(w)
            ? 'the motion that splits its words'
            : ['clampLines', 'fitWidth', 'truncate'].find(k =>
                all.some(d => d[k as keyof Decl]),
              )
      if (no)
        say(
          `dropCap goes with a paragraph or a heading that is not split, cut or fitted: remove ${no}, or the dropCap.`,
          'style.base.dropCap',
        )
    }
    const trunc = declPaths(w.style).find(([, d]) => d.truncate === true)
    if (trunc) {
      const at = `${trunc[0]}.truncate`
      if (level === 'code')
        say(
          'truncate keeps text on one line and does not apply to level "code": remove truncate, or change the level.',
          at,
        )
      if (all.some(d => d.fitWidth))
        say('truncate and fitWidth both control a single line: keep one.', at)
      if (all.some(d => d.clampLines !== undefined))
        say('truncate and clampLines both cut overflowing text: keep one.', at)
    }
    for (const [path, d] of declPaths(w.style)) {
      if (!d.preWrap) continue
      // `truncate` and `fitWidth` do more than keep the line whole, so they clash from any layer
      const line = d.nowrap
        ? 'nowrap'
        : (['truncate', 'fitWidth'] as const).find(k => all.some(x => x[k]))
      if (line)
        say(
          `preWrap wraps a text and ${line} keeps it on one line: keep one.`,
          `${path}.preWrap`,
        )
    }
    if (!all.some(d => d.hangQuotes)) return
    if (cap)
      say(
        'hangQuotes and dropCap both dress the first letter: keep one.',
        'style.base.hangQuotes',
      )
    const off = at.find(
      ([, d]) =>
        d.hangQuotes && (d.textAlign === 'center' || d.textAlign === 'end'),
    )
    if (off)
      say(
        `hangQuotes moves the mark out of the edge the lines start at, and this text has textAlign "${off[1].textAlign}" there: remove one of them, or set hangQuotes false in that layer.`,
        `${off[0]}.hangQuotes`,
      )
    if (written(w, live.has(w)))
      say(
        'hangQuotes needs the words when the page is built; this text comes from a live row or a site value.',
        'style.base.hangQuotes',
      )
  })
}
