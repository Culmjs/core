import type { FlowSlot, Node } from '../document/index.ts'
import { declsOf } from '../document/layers.ts'
import { orderedChildren } from '../document/tree.ts'

/** What is known of a picture file: its size, and the `srcset` of the file with the smaller copies kept beside it. */
export type Picture = { width: number; height: number; srcset?: string }

/** How a picture node is written on a published page, worked out from where it stands. */
export type PicturePlan = {
  /** Near the top of the page: it loads at once, and every other picture when it comes near the window. */
  eager: boolean
  /**
   * How the file's size is written, so that it holds the picture's place and moves nothing once the picture is there: `sized` keeps the
   * `width` attribute, `stretched` lets the column set the width (the attribute would stop it), and undefined writes no size.
   */
  fit?: 'sized' | 'stretched'
  /** No block around it is as wide as its content, so the narrower natural width that `sizes` gives a picture on a phone moves nothing. */
  steady: boolean
}

const EAGER_IN_SECTION = 4

/** Drawn as the page opens, on every layout and in both schemes: hidden anywhere, folded or in a layer, a picture can wait. */
const showsAtOnce = (w: Node): boolean =>
  !Object.values(w.hide ?? {}).some(Boolean) &&
  !declsOf(w.style).some(d => d.hidden === true) &&
  w.props?.layer === undefined &&
  w.kind !== 'details'

const kidsAtOnce = (w: Node) => orderedChildren(w).filter(showsAtOnce)

const picturesAtOnce = (w: Node): Node[] =>
  !showsAtOnce(w)
    ? []
    : w.kind === 'image'
      ? // a live row's picture has no file until the answer comes
        w.bind?.src
        ? []
        : [w]
      : kidsAtOnce(w).flatMap(picturesAtOnce)

/** The pictures near the top: the header's, the page's first, and a few of its first section. */
function nearTop(root: Node, header: Node): Set<Node> {
  let top = root
  for (let kids = kidsAtOnce(top); kids.length; kids = kidsAtOnce(top)) {
    top = kids[0]!
    if (kids.length > 1) break
  }
  return new Set([
    ...picturesAtOnce(header),
    ...picturesAtOnce(root).slice(0, 1),
    ...(showsAtOnce(root) ? picturesAtOnce(top) : []).slice(
      0,
      EAGER_IN_SECTION,
    ),
  ])
}

const COLUMNS = new Set(['column', 'list', 'form'])

const isRow = (p: Node): boolean =>
  p.kind === 'row' || declsOf(p.style).some(d => d.direction)

/** Whether its flex parent stretches a picture across; undefined where the layouts differ. */
function stretches(w: Node, p: Node): boolean | undefined {
  const own = (w.slot as FlowSlot).align
  if (own && own !== 'stretch') return false
  // `place` is a side margin: across a column, along a row
  if (w.style?.base?.place && !isRow(p)) return false
  if (declsOf(w.style).some(d => d.place)) return undefined
  const said = declsOf(p.style).flatMap(d => (d.align ? [d.align] : []))
  if (said.every(a => a === 'stretch')) return true
  return p.style?.base?.align && !said.includes('stretch') ? false : undefined
}

/** A block or a grid that leaves a picture its own width. A box is a column where one of its children has an order there. */
const leavesWidth = (p: Node): boolean =>
  p.kind === 'table-cell' ||
  (p.kind === 'box' &&
    !p.children?.some(
      c => c.style?.md?.order !== undefined || c.style?.sm?.order !== undefined,
    )) ||
  (p.kind === 'grid' && !declsOf(p.style).some(d => d.align))

function fitOf(w: Node, p: Node | undefined): PicturePlan['fit'] {
  const slot = w.slot as FlowSlot
  if (!p || w.placement || slot.grow || slot.basis) return undefined
  const row = isRow(p)
  if (!row && !COLUMNS.has(p.kind) && !leavesWidth(p)) return undefined
  const across = !leavesWidth(p) && stretches(w, p)
  // a stretched picture in a row keeps, in Safari, the height it had before it loaded; and a row may be a column on a phone
  if (row && across !== false) return undefined
  if (w.style?.base?.width !== undefined) return 'sized'
  if (across !== false) return across && 'stretched'
  // its width follows a height or a ratio of the author's, and the attribute would hold it
  return declsOf(w.style).some(
    d => d.height ?? d.minHeight ?? d.maxHeight ?? d.aspect ?? d.width,
  )
    ? undefined
    : 'sized'
}

/** Whether a block's width is still its container's: false where it shares a row or a cell by its content. */
function steadyIn(w: Node, p: Node): boolean {
  const slot = w.slot as FlowSlot
  if (isRow(p))
    return !!slot.grow || !!slot.basis || w.style?.base?.width !== undefined
  if (p.kind === 'grid') return !declsOf(p.style).some(d => d.columns)
  return p.kind === 'box' || COLUMNS.has(p.kind)
}

/** The plan of every picture of a published page. */
export function planPictures(
  root: Node,
  header: Node,
  footer: Node,
  /** A measured page is read when every picture is there, so none waits. */
  measured: boolean,
): Map<Node, PicturePlan> {
  const eager = nearTop(root, header)
  const plans = new Map<Node, PicturePlan>()
  const visit = (w: Node, p: Node | undefined, steady: boolean) => {
    if (w.kind === 'image')
      plans.set(w, {
        eager: measured || eager.has(w),
        fit: fitOf(w, p),
        steady,
      })
    for (const c of w.children ?? []) visit(c, w, steady && steadyIn(c, w))
  }
  for (const tree of [header, root, footer]) visit(tree, undefined, true)
  return plans
}

/** The marks a size read from the file carries: its base rules undo what the attributes would change (see `PicturePlan.fit`). */
const FIT_CLASS = { sized: 's-pic', stretched: 's-pic-w' } as const

/** What the plan and the file add to an `img`, over what the author wrote. `file` is what is known of the file at `src`. */
export function pictureAttrs(
  w: Node,
  plan: PicturePlan,
  src: string | undefined,
  file: Picture | undefined,
): { attrs: Record<string, string | number>; mark?: string } {
  const p = w.props ?? {}
  const [width, height] = [p.width, p.height].map(v =>
    typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : undefined,
  )
  const own = width !== undefined || height !== undefined
  const fit = file && !own ? plan.fit : undefined
  const decls = declsOf(w.style)
  const widths = decls.flatMap(d => (d.width === undefined ? [] : [d.width]))
  const based = w.style?.base?.width !== undefined
  // a picture whose width is given moves nothing when `sizes` changes its natural one; any other needs a steady container
  const given =
    (fit === 'sized' || own || based) &&
    widths.every(v => typeof v === 'object' && v.unit === 'px')
  const copies =
    file?.srcset &&
    !/[?#]/.test(src ?? '') &&
    (given || (plan.steady && (fit || own || based)))
  // drawn at the author's width, or at the wider one a crop to their height needs, unless a style may draw it wider
  const drawn =
    file &&
    width !== undefined &&
    !(w.slot as FlowSlot).grow &&
    !decls.some(
      d => d.width ?? d.minWidth ?? d.height ?? d.minHeight ?? d.aspect,
    )
      ? Math.min(
          file.width,
          Math.ceil(
            Math.max(width, ((height ?? 0) * file.width) / file.height),
          ),
        )
      : file?.width
  return {
    attrs: {
      ...(file && fit ? { width: file.width, height: file.height } : {}),
      ...(file && copies
        ? { srcset: file.srcset!, sizes: `min(100vw, ${drawn}px)` }
        : {}),
      ...(plan.eager ? {} : { loading: 'lazy', decoding: 'async' }),
    },
    mark: fit && FIT_CLASS[fit],
  }
}
