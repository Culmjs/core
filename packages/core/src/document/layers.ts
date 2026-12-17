import { LAYERS, STYLE_GROUPS } from './kinds.ts'
import { isObj } from './rules.ts'
import type { Decl, Style } from './types.ts'

/** Every style layer. Some apply to every kind; the rest need the kind to list them in `states`. */
export const STATES: readonly Exclude<keyof Style, 'when'>[] = Object.freeze([
  'base',
  'tablet',
  'phone',
  'hover',
  'pressed',
  'focus',
  'current',
  'open',
  'checked',
  'invalid',
  'dark',
  'darkHover',
  'darkFocus',
] as const)

/** Every declaration a style holds: its layers, then the layers that react to a state. */
export const declsOf = (s: Style | undefined): Decl[] =>
  isObj(s)
    ? [
        ...STATES.flatMap(k => (isObj(s[k]) ? [s[k] as Decl] : [])),
        ...(Array.isArray(s.when) ? s.when : []).flatMap(x =>
          isObj(x) && isObj(x.decl) ? [x.decl as Decl] : [],
        ),
      ]
    : []

/** The light state layers in the order the compiler writes them, after `base`. */
export const LIGHT_STATES = [
  'hover',
  'pressed',
  'focus',
  'current',
  'open',
  'checked',
  'invalid',
] as const

/** Every layer in the order the compiler writes its rules; at one weight a later layer wins, so this is the cascade. `when` is every `when` decl, and `tablet` and `phone` are the width layers (written last, so they win). */
export const WRITE_ORDER = [
  'base',
  ...LIGHT_STATES,
  'dark',
  'darkHover',
  'darkFocus',
  'when',
  'tablet',
  'phone',
] as const

/** A `when` layer sets `hidden`: a state shows and hides the block. */
export const shownByState = (style: Style | undefined): boolean =>
  isObj(style) &&
  Array.isArray(style.when) &&
  style.when.some(x => isObj(x) && isObj(x.decl) && x.decl.hidden !== undefined)

/** A block whose transition can play as it opens and closes (`transition.opening`): a layer (a dialog or a popover), a details, or a block a state shows and hides. */
export const opens = (
  kind: string,
  props: unknown,
  style: Style | undefined,
): boolean =>
  kind === 'details' ||
  (isObj(props) &&
    typeof props.layer === 'string' &&
    LAYERS.includes(props.layer)) ||
  shownByState(style)

/** What an opening never restates: the block's own display and stacking, and the transition itself. */
export const NOT_RESTATED: readonly string[] = ['z', 'hidden', 'transition']

/**
 * Whether a layer or a state-shown block has a value to play: some key that its open look (the `open` layer of a layer, each `when` layer that shows it) and the base layer both set. A part of a transform counts when base sets any part of it.
 */
export const playsOnOpen = (
  props: unknown,
  style: Style | undefined,
): boolean => {
  const base = style?.base
  const looks = [
    ...(isObj(props) &&
    typeof props.layer === 'string' &&
    LAYERS.includes(props.layer)
      ? [style?.open]
      : []),
    ...(Array.isArray(style?.when) ? style.when : []).flatMap(x =>
      isObj(x) && isObj(x.decl) && x.decl.hidden === false
        ? [x.decl as Decl]
        : [],
    ),
  ]
  const TF = STYLE_GROUPS.TRANSFORM as readonly string[]
  return (
    isObj(base) &&
    looks.some(
      l =>
        isObj(l) &&
        Object.keys(l).some(
          k =>
            !NOT_RESTATED.includes(k) &&
            (base[k as keyof Decl] !== undefined ||
              (TF.includes(k) &&
                TF.some(t => base[t as keyof Decl] !== undefined))),
        ),
    )
  )
}
