import { isObj } from './rules.ts'
import type { Decl, Layout, Style, StyleLayer } from './types.ts'

/** Every style layer. Some apply to every kind; the rest need the kind to list them in `states`. */
export const STATES: readonly StyleLayer[] = Object.freeze([
  'base',
  'tablet',
  'md',
  'sm',
  'phone',
  'hover',
  'pressed',
  'focus',
  'current',
  'open',
  'expanded',
  'checked',
  'invalid',
  'dark',
  'darkHover',
  'darkFocus',
  'focusWithin',
  'disabled',
  'print',
] as const)

/** The declarations of a `when` entry, in the order the compiler writes them. */
export const WHEN_PARTS = ['decl', 'hover', 'dark', 'darkHover'] as const
export type WhenPart = (typeof WHEN_PARTS)[number]
/** The declarations a `when` entry holds, by name; none of an entry that is no object. */
export const whenDecls = (x: unknown): [WhenPart, Decl][] =>
  isObj(x)
    ? WHEN_PARTS.flatMap(k =>
        isObj(x[k]) ? [[k, x[k] as Decl] as [WhenPart, Decl]] : [],
      )
    : []

/** Every declaration a style holds with its path: its layers, then the layers that react to a state, then the `atWidth` and `has` entries. */
export const declPaths = (s: Style | undefined): [string, Decl][] =>
  isObj(s)
    ? [
        ...STATES.flatMap(k =>
          isObj(s[k]) ? [[`style.${k}`, s[k] as Decl] as [string, Decl]] : [],
        ),
        ...(Array.isArray(s.when) ? s.when : []).flatMap((x, i) =>
          whenDecls(x).map(([k, d]): [string, Decl] => [
            `style.when[${i}].${k}`,
            d,
          ]),
        ),
        ...(['atWidth', 'has'] as const).flatMap(k =>
          (Array.isArray(s[k]) ? (s[k] as { decl?: unknown }[]) : []).flatMap(
            (x, i) =>
              isObj(x) && isObj(x.decl)
                ? [[`style.${k}[${i}].decl`, x.decl as Decl] as [string, Decl]]
                : [],
          ),
        ),
      ]
    : []

/** Every declaration a style holds: its layers, the layers that react to a state, and the `atWidth` and `has` entries. */
export const declsOf = (s: Style | undefined): Decl[] =>
  declPaths(s).map(([, d]) => d)

/** Whether a declaration makes its block scroll, some way. */
export const scrollsBy = (d: Decl | undefined): boolean =>
  !!d?.overflow?.startsWith('scroll')

/** The light state layers in the order the compiler writes them, after `base`. */
export const LIGHT_STATES = [
  'hover',
  'pressed',
  'focus',
  'current',
  'open',
  'expanded',
  'checked',
  'invalid',
] as const

/** Every layer of the screen in the order the compiler writes its rules (`print` follows them all, and no check of the screen reads it); at one weight a later layer wins, so this is the cascade. `when` is every `when` entry, each with its own `hover`, `dark` and `darkHover` right after its decl, and `tablet`, `md`, `sm` and `phone` are the width layers (written last, widest first, so the narrower wins). */
export const WRITE_ORDER = [
  'base',
  ...LIGHT_STATES,
  'dark',
  'darkHover',
  'darkFocus',
  'focusWithin',
  'disabled',
  'when',
  'tablet',
  'md',
  'sm',
  'phone',
] as const

/** The width layers, widest first. Each is a media block that holds up to its width (`max-width`, so 1,024 px is still tablet): `md` to 767 px and `sm` to 639 px, the widths below Tailwind's `md:` and `sm:`, which start at 768 and 640 px. */
export const WIDTH_LAYERS = ['tablet', 'md', 'sm', 'phone'] as const
export type WidthLayer = (typeof WIDTH_LAYERS)[number]
/** Where each width layer ends, as its media block says. */
export const ENDS = { tablet: 1024, md: 767, sm: 639, phone: 600 } as const
/** Whether a menu, a details or a side header folds at a width layer: up to the layer's end it is folded, one pixel wider it is not. */
export const foldsOn = (v: unknown): v is WidthLayer =>
  WIDTH_LAYERS.includes(v as WidthLayer)

/** The layers a layout reads, nearest first: phone (390 px) is inside every width layer, tablet (834 px) is inside tablet only, since `md` and `sm` end below it. */
export const CHAIN: Record<Layout, ('base' | WidthLayer)[]> = {
  desktop: ['base'],
  tablet: ['tablet', 'base'],
  phone: ['phone', 'sm', 'md', 'tablet', 'base'],
}
