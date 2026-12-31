import {
  walk,
  type Decl,
  type Look,
  type Node,
  type Style,
} from '../document/index.ts'
import { scrollsBy, whenDecls } from '../document/layers.ts'
import { panelLooks, panelShows, tabsOf } from '../document/tabs.ts'
import { stepMotions } from '../document/tree.ts'
import { declCss, declsOf, type StyleCtx } from '../style/decl.ts'
import { LASTING, NOT_PRINTED, hasFill, printInk } from './printInk.ts'
import { important, isRow, pick, TF } from './stylesRules.ts'

/** Rules written for a class, and what they depend on. */
type More = { key: string; rules: (cls: string) => string }

/** What a printed page of a site with `print` changes in the class of each block. A surface has no `print`; the `print` layer of a block is written by `prepareStyles`. */
export function sitePrint(
  t: Node,
  look: Look,
  styles: Parameters<typeof printInk>[2],
  style: StyleCtx,
  /** The colours motions leave blocks in, by node id. */
  left?: ReadonlyMap<string, Decl>,
) {
  // a site that is dark, on which a button makes it light: the sheet is light too then, and each scheme has colours of its own
  let turns = false
  if (look.dark === 'dark')
    walk(t, w => void (turns ||= !!w.on?.some(x => 'scheme' in x.do)))
  const inks = [
    {
      at: turns ? '.s-scheme-dark ' : '',
      ...printInk(t, look, styles, undefined, left),
    },
    ...(turns
      ? [
          {
            at: '.s-site:not(.s-scheme-dark) ',
            ...printInk(t, look, styles, 'light', left),
          },
        ]
      : []),
  ]
  const panels = panelLooks(t)
  const bare = (id: string) => inks.some(x => x.bare.has(id))
  return {
    bare,
    /** A look whose fill a printed page leaves out is outlined there instead: how wide the line is. `layer` is absent for an entry of `when`. */
    mark: (id: string, css: string, d: Decl, layer?: string) =>
      (layer === undefined || (LASTING as readonly string[]).includes(layer)) &&
      hasFill(d) &&
      bare(id)
        ? [css, '--s-pf:2px'].filter(Boolean).join(';')
        : css,
    /** The colours a block, or a run of one, prints in. */
    ink(id: string): More | undefined {
      const moved = left?.get(id)
      const ink = [
        // `!important`, or the motion that is still running wins; first, as what reads on the sheet comes over it
        ...(moved ? [['', '', important(declCss(moved, style))] as const] : []),
        ...inks.flatMap(({ at, rules }) =>
          (rules.get(id) ?? []).map(([tail, css]) => [at, tail, css] as const),
        ),
      ]
      return ink.length
        ? {
            key: `ink|${ink.join('|')}`,
            rules: cls =>
              `@media print{${ink.map(([at, tail, css]) => `${at}.${cls}${tail}{${css}}`).join('')}}`,
          }
        : undefined
    },
    /** What a block's `print` layer says beside what its author wrote, and whether the block is left out or a panel that is shown. */
    block(
      w: Node,
      st: Style,
      keysOf: (keyof Decl)[],
      layerCss: (d: Decl, over: boolean) => string,
    ) {
      const rules: string[] = []
      const printed = [st.base, st.tablet, st.md]
      const wider: [from: number, css: string][] = []
      const floats = printed.some(d => d?.pin || d?.position === 'fixed')
      // `!important`, as a state or a width written with more weight may be on when the page is printed
      if (floats || printed.some(d => d?.sticky || d?.position === 'sticky'))
        rules.push('position:relative!important;inset:auto!important')
      // the script holds the way of a pin as a least height and a padding, which only `!important` beats: the block's own are said again
      // (the padding for WebKit, which does not work it out again when `motion.ts` takes the way out of it)
      if (stepMotions(w).some(m => m.pinPx)) {
        const { minHeight, padding } = Object.assign(
          {},
          ...printed,
          st.print,
        ) as Decl
        rules.push(
          `${minHeight === undefined ? 'min-height:auto' : declCss({ minHeight }, style)}!important`,
          `${padding === undefined ? 'padding-bottom:0' : declCss({ padding }, style)}!important`,
        )
      }
      // what is in a panel of tabs prints in the look of the entry that shows the panel; a width layer or `print` that says the same comes after it
      // a key that a width layer sets too is the entry's on a sheet too wide for that layer
      const holds = (k: keyof Decl) =>
        st.tablet?.[k] !== undefined ? 1025 : st.md?.[k] !== undefined ? 768 : 0
      for (const x of Array.isArray(st.when) ? st.when : []) {
        if (!x?.is || panels.get(w.id)?.get(x.state) !== x.is) continue
        for (const [part, said] of whenDecls(x)) {
          if (part !== 'decl' && !(part === 'dark' && look.dark === 'dark'))
            continue
          for (const from of [0, 768, 1025]) {
            const d = pick(
              said,
              keysOf.filter(
                k =>
                  k !== 'hidden' &&
                  st.print?.[k] === undefined &&
                  holds(k) === from,
              ),
            )
            if (TF.some(k => d[k] !== undefined))
              Object.assign(d, pick(st.base, TF), pick(said, TF))
            const css = layerCss(d, true)
            if (css && !from) rules.push(important(css))
            else if (css) wider.push([from, important(css)])
          }
        }
      }
      if (declsOf(st).some(d => d.clampLines) && !st.print?.clampLines)
        rules.push(
          '-webkit-line-clamp:none!important;overflow:visible!important',
        )
      if (declsOf(st).some(d => d.truncate === true) && !st.print?.truncate)
        rules.push(
          ...(st.print?.nowrap ? [] : ['white-space:normal!important']),
          ...(st.print?.overflow ? [] : ['overflow:visible!important']),
          'text-overflow:clip!important',
        )
      if (declsOf(st).some(scrollsBy) && !st.print?.overflow)
        rules.push(
          'overflow:visible!important;height:auto!important;max-height:none!important;flex-wrap:wrap!important',
        )
      // every panel of a set of tabs prints, each under its tab's name (`data-tab`), which stands over a row and not beside its first block
      const panel = tabsOf(w) === 'panel' && !!panelShows(w)
      if (panel && isRow(w)) rules.push('flex-wrap:wrap!important')
      const more: More | undefined = wider.length
        ? {
            key: `wider|${wider.join('|')}`,
            rules: cls =>
              wider
                .map(
                  ([from, css]) =>
                    `@media print and (min-width:${from}px){.${cls}{${css}}}`,
                )
                .join(''),
          }
        : undefined
      return { rules, panel, hidden: floats || NOT_PRINTED.has(w.kind), more }
    },
  }
}
