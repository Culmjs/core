import {
  type Look,
  type Node,
  type Run,
  type SiteStyles,
  type Style,
} from '../document/index.ts'
import { declPaths } from '../document/layers.ts'
import { splitsText } from '../document/tree.ts'
import { wordings } from '../document/whenProps.ts'
import { el, type Attrs, type Build } from './elementsBase.ts'
import { type HtmlNode } from './html.ts'
import { VARIANTS, wordsOf, type Variant } from './stylesRules.ts'

/** Whether some words of a text or button come only in the browser (a site value, a field of a live row, a count): no size of a line fits them all. */
export const wordsLater = (w: Node): boolean =>
  w.bind?.label !== undefined ||
  (Array.isArray(w.props?.runs) && (w.props.runs as Run[]).some(r => r?.bind))

/** The run styles that leave a line as wide as it was. */
const SAME_WIDTH = [
  'color',
  'underline',
  'underlineColor',
  'underlineOffset',
  'strike',
]
/**
 * Whether one hidden copy of the words, all in the block's own type, is as wide as the line: not where a run has type of its own or words a script
 * writes (a hidden mail address), where the line has something beside its words, or where another layer sets a size of its own.
 */
export const fitsExactly = (w: Node, st: Style): boolean => {
  const p = w.props ?? {}
  const { base } = st
  return (
    !!base?.fitWidth &&
    wordsOf(w).trim() !== '' &&
    // one copy cannot stand for the words of each state
    !wordings(w).length &&
    !base.indent &&
    !base.clampLines &&
    !base.truncate &&
    !base.spotlight &&
    !base.unitHover &&
    !declPaths(st).some(
      ([at, d]) =>
        d.hangQuotes ||
        // an entry of `when`, `atWidth` or `has`
        (at.includes('[') && d.letterSpacing !== undefined) ||
        (at !== 'style.base' &&
          (d.size !== undefined || d.fluidSize !== undefined)),
    ) &&
    (w.kind === 'button'
      ? !p.icon && !p.tip && !p.done && !p.busy && !w.children?.length
      : p.level !== 'code' &&
        (p.runs as Run[]).every(
          r =>
            typeof r.text === 'string' &&
            !r.br &&
            !r.math &&
            !r.code &&
            !(r.link && 'email' in r.link) &&
            !(r.link && 'url' in r.link && /^mailto:/i.test(r.link.url)) &&
            Object.keys(r.style ?? {}).every(k => SAME_WIDTH.includes(k)),
        ))
  )
}
/**
 * A line `fitsExactly` passes: its words stand once more in a hidden `::after`, and what the copy leaves of the line gives its width, so the size is the
 * copy's size times line over copy (a ratio of two lengths is the tangent of their angle). The copy has a third of the estimated size (`--s-f0`): room
 * for a face three times as wide, and near enough to the real size for a face whose letters get narrower as they grow. `--s-ls` is the tracking, in em,
 * worked out at each size. Below a shader the copy is an element, as the shader host refuses a region with a pseudo-element. Relative colours came with or after everything used here; without them the estimate stands and the copy is not shown.
 */
export const FIT_CSS =
  '@property --s-f0{syntax:"<length>";inherits:true;initial-value:8px}@property --s-f1{syntax:"<length>";inherits:true;initial-value:0px}@property --s-f2{syntax:"<length>";inherits:true;initial-value:0px}[data-fit]>[aria-hidden]{display:none}@supports (color:rgb(from red r g b)){[data-fit]{display:flex;width:100%;container-type:inline-size}[data-fit]:not([data-fit=""])::after{content:attr(data-fit);content:attr(data-fit)/""}[data-fit]::after,[data-fit]>[aria-hidden]{visibility:hidden;font-size:var(--s-f0);letter-spacing:var(--s-ls,inherit)}[data-fit]>[aria-hidden]{display:block}[data-fit]>:first-child{flex:1 0 0;min-width:0;container-type:inline-size;--s-f1:100cqi}[data-fit]>:first-child>span{display:block;--s-f2:100cqi;width:var(--s-f1);font-size:clamp(8px,var(--s-f0)*tan(atan2(var(--s-f1),var(--s-f1) - var(--s-f2))),1000px);letter-spacing:var(--s-ls,inherit)}}'

/** How a line that `fitsExactly` passes is measured: whether its copy is an element, and the tracking of each layer; undefined for any other line. */
export function fitExact(
  w: Node,
  st: Style,
  shader: boolean,
  ctx: { look: Look; styles?: SiteStyles },
): { element: boolean; track: [Variant, string][] } | undefined {
  if (!fitsExactly(w, st)) return
  const level = String(w.props?.level)
  const loose =
    ctx.styles?.textRange?.displayMax === undefined
      ? undefined
      : { h1: '-.035em', h2: '-.025em' }[level]
  // what the look's rules give the block, said again: an em is worked out where it is declared
  const track =
    w.kind === 'button'
      ? 'var(--s-label-track,normal)'
      : !/^h[1-6]$/.test(level)
        ? undefined
        : ctx.look.headingTracking !== undefined
          ? 'var(--s-head-track)'
          : loose
  return {
    // split letters read an element's words as part of the line, and a shader refuses them in any case
    element: shader && !splitsText(w),
    track: [
      ...(track ? [['base', `--s-ls:${track}`] as [Variant, string]] : []),
      ...VARIANTS.flatMap((v): [Variant, string][] =>
        st[v]?.letterSpacing === undefined
          ? []
          : [[v, `--s-ls:${st[v].letterSpacing}em`]],
      ),
    ],
  }
}

/** A line of `fitWidth` in the two boxes `FIT_CSS` measures it with, and its words for the hidden copy. */
export const fit = (
  { w, ctx, attrs }: Build,
  body: (HtmlNode | string)[],
): [Attrs, (HtmlNode | string)[]] => {
  const element = ctx.fits?.get(w.id)
  if (element === undefined || attrs['data-l-text'] !== undefined)
    return [{}, body]
  const line = el('span', {}, [el('span', {}, body)])
  return element
    ? [
        { 'data-fit': '' },
        [line, el('span', { 'aria-hidden': 'true' }, [wordsOf(w)])],
      ]
    : [{ 'data-fit': wordsOf(w) }, [line]]
}
