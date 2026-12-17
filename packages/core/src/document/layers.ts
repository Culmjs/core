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
