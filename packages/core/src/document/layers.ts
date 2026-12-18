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
  'disabled',
] as const)

/** Every declaration a style holds with its path: its layers, then the layers that react to a state. */
export const declPaths = (s: Style | undefined): [string, Decl][] =>
  isObj(s)
    ? [
        ...STATES.flatMap(k =>
          isObj(s[k]) ? [[`style.${k}`, s[k] as Decl] as [string, Decl]] : [],
        ),
        ...(Array.isArray(s.when) ? s.when : []).flatMap((x, i) =>
          isObj(x) && isObj(x.decl)
            ? [[`style.when[${i}].decl`, x.decl as Decl] as [string, Decl]]
            : [],
        ),
      ]
    : []

/** Every declaration a style holds: its layers, then the layers that react to a state. */
export const declsOf = (s: Style | undefined): Decl[] =>
  declPaths(s).map(([, d]) => d)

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
  'disabled',
  'when',
  'tablet',
  'phone',
] as const
