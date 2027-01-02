import { ICONS } from '../document/icons.ts'
import { KINDS, LAYERS, STYLE_GROUPS } from '../document/kinds.ts'
import { isObj } from '../document/rules.ts'
import type { Decl, Style } from '../document/types.ts'
import { writes } from './decl.ts'

/** What an opening never restates: the block's own display and stacking, the transition itself, a loop (an animation restated in a starting rule would restart it), and a details' summary, which is another element than the block the rule is written for. */
const NOT_RESTATED: readonly string[] = [
  'z',
  'hidden',
  'transition',
  'animate',
  'summary',
]
const TRANSFORM = STYLE_GROUPS.TRANSFORM as readonly string[]
/** The styles of a field that sit on its input, not the label round it (a tick field's row keeps them). */
export const FIELD_INPUT = [
  'height',
  'minHeight',
  'maxHeight',
  'padding',
] as const

/** Whether a field is a tick control (checkbox, radio or switch) and how it is drawn: the browser's own box, or from its own style (a switch always, a checkbox or radio with `appearance: none` on its base layer). */
export const tickOf = (
  props: unknown,
  style: Style | undefined,
): { tick: boolean; drawn: boolean } => {
  const input = isObj(props) ? props.input : undefined
  const tick = input === 'checkbox' || input === 'radio' || input === 'switch'
  return {
    tick,
    drawn: input === 'switch' || (tick && style?.base?.appearance === 'none'),
  }
}

/** The icon of a select or a file field: a name from core's table, or undefined (a field with none, another input, or a name core lacks draws no icon). */
export const fieldIcon = (props: unknown): string | undefined =>
  isObj(props) &&
  (props.input === 'select' || props.input === 'file') &&
  typeof props.icon === 'string' &&
  Object.hasOwn(ICONS, props.icon)
    ? props.icon
    : undefined

/**
 * The style keys of a field's label, the element `hidden` hides: its own, but for the control's (a tick box's or radio group's wrapper takes them all, bar the paint of a drawn one).
 * The input's sizing keys belong to the control too. `appearance`, `mark`, `legend`, `placeholder`, `colorScheme`, `fieldSizing` and `resize` are the control's, its pseudo-element's or the question's, never the label's.
 */
export const labelKeys = (props: unknown, style?: Style): (keyof Decl)[] => {
  const { tick, drawn } = tickOf(props, style)
  return KINDS.field.styles.filter(
    k =>
      k !== 'input' &&
      k !== 'outline' &&
      k !== 'appearance' &&
      k !== 'mark' &&
      k !== 'legend' &&
      k !== 'placeholder' &&
      k !== 'colorScheme' &&
      k !== 'fieldSizing' &&
      k !== 'resize' &&
      (tick
        ? !(drawn && STYLE_GROUPS.PAINT.includes(k))
        : !STYLE_GROUPS.PAINT.includes(k) && !FIELD_INPUT.some(f => f === k)),
  )
}

/** The keys a starting rule restates for one open look: the keys it sets that the kind has and the base sets to a value that writes CSS, and, when it sets part of a transform, the rest of base's. */
export function restated(
  base: Decl | undefined,
  look: Decl | undefined,
  keys: readonly (keyof Decl)[],
): (keyof Decl)[] {
  const set = Object.keys(look ?? {}).filter(
    k => keys.includes(k as keyof Decl) && !NOT_RESTATED.includes(k),
  )
  const moved = set.some(k => TRANSFORM.includes(k))
  return [
    ...set.filter(k => !TRANSFORM.includes(k)),
    ...(moved ? TRANSFORM : []),
  ].filter(k =>
    writes(k as keyof Decl, base?.[k as keyof Decl]),
  ) as (keyof Decl)[]
}

/** One look a block opens to: the `open` layer of a layer, or the `when` layer (at `when`) that shows it, and the keys its starting rules restate (a field's include its control's size keys). */
export type OpenLook = { decl: Decl; when?: number; keys: (keyof Decl)[] }
export type OpeningPlan =
  | { plays: true; layer: boolean; looks: OpenLook[] }
  | {
      plays: false
      /** Why a `transition.opening` plays nothing: undefined when the style asks for none. */
      why?: 'ineligible' | 'nothing' | 'hides'
    }

/**
 * Whether `transition.opening` plays on a block, and what it plays from: the one answer that validation refuses by and the compiler writes from.
 * `styles` is the kind's own style keys. It plays on a layer, a details, or a block a `when` layer shows (`hidden: false`) over a base that hides it, where
 * some open look sets a key the base sets too. A details always slides its content.
 */
export function openingPlan(
  kind: string,
  props: unknown,
  style: Style | undefined,
  styles: readonly (keyof Decl)[],
): OpeningPlan {
  const base = style?.base
  if (!base?.transition?.opening) return { plays: false }
  const layer =
    isObj(props) &&
    typeof props.layer === 'string' &&
    LAYERS.includes(props.layer)
  const keys = kind === 'field' ? labelKeys(props, style) : styles
  // a field's size keys sit on its control, which starts from them too (compile writes that rule)
  const startKeys = kind === 'field' ? [...keys, ...FIELD_INPUT] : keys
  const whens = keys.includes('hidden')
    ? (Array.isArray(style?.when) ? style.when : []).flatMap((x, i) =>
        isObj(x) && isObj(x.decl) && x.decl.hidden !== undefined
          ? [{ i, decl: x.decl as Decl }]
          : [],
      )
    : []
  if (kind !== 'details' && !layer && !whens.length)
    return { plays: false, why: 'ineligible' }
  // a state hides a block that base shows: it would fade out, and never in
  if (
    kind !== 'details' &&
    !layer &&
    base.hidden !== true &&
    whens.some(x => x.decl.hidden === true)
  )
    return { plays: false, why: 'hides' }
  const looks: OpenLook[] = [
    ...(layer && style?.open ? [{ decl: style.open }] : []),
    ...whens
      .filter(x => x.decl.hidden === false)
      .map(x => ({ decl: x.decl, when: x.i })),
  ]
    .map(l => ({ ...l, keys: restated(base, l.decl, startKeys) }))
    .filter(l => l.keys.length)
  if (kind === 'details' || looks.length) return { plays: true, layer, looks }
  return { plays: false, why: 'nothing' }
}
