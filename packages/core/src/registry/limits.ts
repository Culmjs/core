import { MAX_DEPTH } from '../document/index.ts'
import { isObj } from '../document/rules.ts'

/** The most bytes a plug-in's measure probe may be; to be measured against the first real probe. */
export const MEASURE_PROBE_MAX = 24_576

/** The most hits one plug-in's measure checks may return for one page in one direction; past it the rest are not read and the run is incomplete. */
export const MEASURE_HITS_MAX = 200

/** The two ceilings a host may raise when it makes its registry. Each defaults to the lowest value of its range, the beta.2 ceiling (`appScripts`: 12,000 to 12,073 in 0.0.1-beta.9, R03 one state write through `d._P`, ruling 12 dark island tokens; owner ceiling ruling 2026-12-13; to 12,282 after it, a timed list that keeps the focus of its links; to 13,508 when the scripts stopped sharing repeated names, which made them longer but smaller once compressed; to 13,575 for the live script that reads a range with several handles: each time a mix of scripts that fitted still fits). */
export const HOST_LIMITS = {
  /** Nesting depth of a page, as written and once its components are filled in. */
  depth: { from: MAX_DEPTH, to: 32 },
  /** Live, navigation and islands scripts, island modules and frame runtimes of a page, together, in bytes. */
  appScripts: { from: 13_575, to: 48_000 },
} as const

/** What a host passes to `createRegistry` to raise a ceiling. Absent keys keep their default. */
export type HostLimits = { depth?: number; appScripts?: number }

/** The ceilings a registry holds: the host's, or the defaults. */
export type EffectiveLimits = Readonly<{ depth: number; appScripts: number }>

const KEYS = Object.keys(HOST_LIMITS) as (keyof typeof HOST_LIMITS)[]

/** The effective ceilings, frozen. Each value is read once, so what is checked is what is held; anything out of range throws. */
export function hostLimits(given: unknown): EffectiveLimits {
  if (given === undefined) given = {}
  if (!isObj(given) || Object.keys(given).some(k => !KEYS.includes(k as never)))
    throw new Error('Registry refused: limits holds depth and appScripts only.')
  const out = {} as { depth: number; appScripts: number }
  for (const key of KEYS) {
    const v = given[key]
    const { from, to } = HOST_LIMITS[key]
    if (v === undefined) out[key] = from
    else if (
      Number.isInteger(v) &&
      (v as number) >= from &&
      (v as number) <= to
    )
      out[key] = v as number
    else
      throw new Error(
        `Registry refused: limits.${key} must be a whole number from ${from} to ${to}.`,
      )
  }
  return Object.freeze(out)
}
