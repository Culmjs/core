import { declPaths } from '../document/layers.ts'
import { isObj } from '../document/rules.ts'
import type { Node } from '../document/index.ts'
import { checkColor } from '../style/decl.ts'
import type { Ctx } from './common.ts'

/** A built-in icon name (`chevron-down`) or an Iconify `set:name`. Core's table and the site's icons are read by the compiler, a later layer, so a name that fits and is in neither draws nothing, as an `icon` block's does. */
const ICON_NAME = /^[a-z0-9]+(-[a-z0-9]+)*(:[a-z0-9]+(-[a-z0-9]+)*)?$/
const KEYS = ['name', 'size', 'color', 'turn']

/** What a `summaryIcon` that is not `{ name, size?, color?, turn? }` is refused with, at `props.summaryIcon`. */
export const ICON_SHAPE =
  'Its summaryIcon is not an icon name with an optional size, colour and turn.'
/** What a name that fits no icon is refused with, at `props.summaryIcon.name`. */
export const ICON_NAME_BAD =
  'Its summary icon is not an icon core or the site has.'
/** What a `markerColor` beside `marker: "none"` is refused with, at `style.<layer>.markerColor`. */
export const NO_MARKER =
  'Its markerColor has no marker to paint: set a marker, or remove markerColor.'

type Say = (message: string, path?: string) => void

/** A details' `props.summaryIcon`, and a `markerColor` where its marker is none. */
export function checkSummary(
  c: Pick<Ctx, 'styles'>,
  w: Node,
  pr: Record<string, unknown>,
  say: Say,
): void {
  if (w.kind !== 'details') return
  const v = pr.summaryIcon
  if (v !== undefined) {
    const colour =
      isObj(v) && v.color !== undefined ? checkColor(v.color) : null
    if (
      !isObj(v) ||
      !Object.keys(v).every(k => KEYS.includes(k)) ||
      (v.size !== undefined &&
        !(typeof v.size === 'number' && v.size >= 8 && v.size <= 64)) ||
      (v.turn !== undefined && v.turn !== true) ||
      colour === undefined ||
      (typeof colour === 'object' &&
        colour !== null &&
        !c.styles.colors.some(x => x.id === colour.style))
    )
      say(ICON_SHAPE, 'props.summaryIcon')
    else if (typeof v.name !== 'string' || !ICON_NAME.test(v.name))
      say(ICON_NAME_BAD, 'props.summaryIcon.name')
  }
  if (pr.marker === 'none')
    for (const [path, d] of declPaths(w.style))
      if (d.markerColor !== undefined) say(NO_MARKER, `${path}.markerColor`)
}
