import { itemStateOk } from './app.ts'
import { CHAIN, whenDecls } from './layers.ts'
import type { Layout, Node, Style } from './index.ts'

/** Whether a block is drawn on a layout by its `hide` map: desktop hide reaches tablet too, and phone shows it again. */
export const shownOn = (w: Node, layout: Layout): boolean =>
  !w.hide?.[layout] && !(layout === 'tablet' && w.hide?.desktop)

/** Whether style `hidden` hides a node on `layout` in light (`dark = false`) or dark (`dark = true`) scheme. */
export function styleHidden(
  st: Style | undefined,
  layout: Layout,
  dark = false,
): boolean {
  const desktop = dark
    ? (st?.dark?.hidden ?? st?.base?.hidden) === true
    : st?.base?.hidden === true
  // the nearest layer of the layout that says; the base layer's own answer is `desktop`
  for (const l of CHAIN[layout].slice(0, -1)) {
    const h = st?.[l]?.hidden
    if (h !== undefined) return h
  }
  return desktop
}

/** Whether a node can be shown on `layout` (respecting `hide`, light/dark `style.hidden`, and what a `when` or an `atWidth` entry, or `md` and `sm` inside the tablet layout, reveals). */
export function shownAtLayout(w: Node, layout: Layout): boolean {
  if (!shownOn(w, layout)) return false
  const st = w.style
  if (
    st?.when?.some(x => whenDecls(x).some(([, d]) => d.hidden === false)) ||
    st?.atWidth?.some(x => x.decl?.hidden === false)
  )
    return true
  if (
    layout === 'tablet' &&
    (st?.md?.hidden === false || st?.sm?.hidden === false)
  )
    return true
  return (
    !styleHidden(w.style, layout, false) || !styleHidden(w.style, layout, true)
  )
}

/** Visibility tuple `[desktop, tablet, phone]` following the compiled CSS cascade. */
export const nodeShownByLayout = (w: Node): [boolean, boolean, boolean] => [
  shownAtLayout(w, 'desktop'),
  shownAtLayout(w, 'tablet'),
  shownAtLayout(w, 'phone'),
]

/** Whether a layer on a field of the row hides a node of a written row, or leaves it hidden. False where another state can show it: the build does not know that one. */
export function hiddenByRow(w: Node): boolean {
  const all = (w.style?.when ?? []).filter(x => x.decl?.hidden !== undefined)
  if (
    !w.rowLayers ||
    !all.some(x => itemStateOk(x.state)) ||
    all.some(x => !itemStateOk(x.state) && !x.decl!.hidden)
  )
    return false
  const held = w.rowLayers.flatMap(i => w.style!.when![i]!.decl?.hidden ?? [])
  return (
    held.at(-1) ??
    (['desktop', 'tablet', 'phone'] as const).every(l =>
      styleHidden(w.style, l),
    )
  )
}

/** Whether a node can be shown on at least one layout/scheme/state. */
export const nodeCanShow = (w: Node): boolean =>
  nodeShownByLayout(w).some(Boolean)
