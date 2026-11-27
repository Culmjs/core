import type { Code } from '../document/index.ts'
import { UNSAFE_FIELDS, isObj } from '../document/rules.ts'
import type { Setting } from './block.ts'
import type { Declaration } from './declaration.ts'
import { sha256BytesHex } from './sha256.ts'

/** The most bytes any island module may declare for itself (`BUDGETS.islandModule` is this). */
export const ISLAND_MODULE_MAX = 20_000
export const ISLAND_LOADS = ['now', 'idle', 'visible', 'interact'] as const
export const ISLAND_NAME = /^[a-z][a-z0-9-]{0,31}$/

/**
 * A piece of a page a person's module draws once the page has loaded. `module` is ES module source text: core hashes it and counts its
 * bytes and never runs it. Its default export is `mount(el, settings, ctx)`; what it returns, if a function, runs when the page drops the island.
 */
export type IslandDef = {
  name: string
  module: string
  /** The most bytes of module text; at most `ISLAND_MODULE_MAX`. */
  budget: number
  /** Pixels reserved before it mounts (`h`), a width it was drawn for, and the tallest a frame may grow. */
  size: { w?: number; h: number; maxH?: number }
  load: (typeof ISLAND_LOADS)[number]
  settings?: Setting[]
  /** Live sources of the site the island may load through `ctx.load`. */
  sources?: string[]
  /** Kept as it is across an in-place page change. */
  persistent?: true
  /** At most 500 characters, for a person or an agent. */
  guide?: string
}
/** An island as the registry holds it: its plug-in's trust goes with it. */
export type RegisteredIsland = IslandDef & { trust: Declaration['trust'] }
export type IslandProblem = {
  code: Extract<Code, 'INVALID_NODE' | 'RESOURCE_LIMIT_EXCEEDED'>
  message: string
  path: string
  measured?: number
  limit?: number
}

const enc = new TextEncoder()
export const SETTING_TYPES = [
  'number',
  'switch',
  'select',
  'text',
  'textarea',
  'color',
  'link',
  'asset',
]
const keyOk = (k: unknown): k is string =>
  typeof k === 'string' &&
  /^[a-z][A-Za-z0-9]{0,31}$/.test(k) &&
  !UNSAFE_FIELDS.includes(k)
const nat = (v: unknown, max = 100_000): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= max

/** What is wrong with a declared island, each with the path of its field. The module is only measured, never read as code. */
export function islandProblems(def: unknown): IslandProblem[] {
  const out: IslandProblem[] = []
  const bad = (message: string, path: string) =>
    void out.push({ code: 'INVALID_NODE', message, path })
  if (!isObj(def))
    return [
      {
        code: 'INVALID_NODE',
        message: 'An island must be an object.',
        path: '',
      },
    ]
  if (typeof def.name !== 'string' || !ISLAND_NAME.test(def.name))
    bad(
      'Its name is 1 to 32 lower-case letters, digits and dashes, starting with a letter.',
      'name',
    )
  if (typeof def.module !== 'string' || !def.module)
    bad('It has no module text.', 'module')
  const budget = def.budget
  if (typeof budget !== 'number' || !Number.isInteger(budget) || budget < 1)
    bad('Its budget is a whole number of bytes, 1 or more.', 'budget')
  else if (budget > ISLAND_MODULE_MAX)
    out.push({
      code: 'RESOURCE_LIMIT_EXCEEDED',
      message: `Its budget is ${budget} bytes; the most an island may declare is ${ISLAND_MODULE_MAX}.`,
      path: 'budget',
      measured: budget,
      limit: ISLAND_MODULE_MAX,
    })
  else if (typeof def.module === 'string') {
    const bytes = enc.encode(def.module).length
    if (bytes > budget)
      out.push({
        code: 'RESOURCE_LIMIT_EXCEEDED',
        message: `Its module is ${bytes} bytes; its budget is ${budget}.`,
        path: 'module',
        measured: bytes,
        limit: budget,
      })
  }
  const s = def.size
  if (!isObj(s) || !nat(s.h, 4000))
    bad('Its size needs "h", the pixels it reserves (1 to 4000).', 'size.h')
  else {
    if (s.w !== undefined && !nat(s.w, 4000))
      bad('Its size "w" is 1 to 4000.', 'size.w')
    if (s.maxH !== undefined && !(nat(s.maxH, 4000) && s.maxH >= s.h))
      bad('Its size "maxH" is 1 to 4000 and at least "h".', 'size.maxH')
    for (const k of Object.keys(s))
      if (!['w', 'h', 'maxH'].includes(k))
        bad(`Its size has no "${k.slice(0, 20)}".`, `size.${k.slice(0, 20)}`)
  }
  if (!ISLAND_LOADS.includes(def.load as never))
    bad(`It loads ${ISLAND_LOADS.join(', ')}.`, 'load')
  if (
    def.sources !== undefined &&
    !(
      Array.isArray(def.sources) &&
      def.sources.length <= 16 &&
      def.sources.every(
        x => typeof x === 'string' && /^[a-z][A-Za-z0-9]{0,31}$/.test(x),
      )
    )
  )
    bad('Its sources are a list of live source names.', 'sources')
  if (def.persistent !== undefined && def.persistent !== true)
    bad('"persistent" is true or left out.', 'persistent')
  if (
    def.guide !== undefined &&
    !(typeof def.guide === 'string' && def.guide.length <= 500)
  )
    bad('Its guide is text of at most 500 characters.', 'guide')
  if (def.settings !== undefined) {
    if (!Array.isArray(def.settings) || def.settings.length > 32)
      bad('Its settings are a list of at most 32.', 'settings')
    else {
      const seen = new Set<string>()
      def.settings.forEach((x: unknown, i) => {
        const at = `settings.${i}`
        if (
          !isObj(x) ||
          !keyOk(x.key) ||
          seen.has(x.key) ||
          typeof x.label !== 'string' ||
          !SETTING_TYPES.includes(x.type as string)
        )
          return bad(
            'A setting needs a "key" (a letter, then letters and digits), a "label" and a "type".',
            at,
          )
        seen.add(x.key)
        if ('actions' in x || 'fn' in x)
          bad('An island setting has no actions or function.', at)
        if (
          x.type === 'select' &&
          !(
            Array.isArray(x.options) &&
            x.options.length &&
            x.options.every(
              o =>
                isObj(o) &&
                typeof o.value === 'string' &&
                typeof o.label === 'string',
            )
          )
        )
          bad('A select needs "options" as labels and values.', `${at}.options`)
      })
    }
  }
  return out
}

/** The file a used island is served as, and the integrity text for its tag and the site policy. Hashes the module text once per definition. */
const files = new WeakMap<
  object,
  { path: string; integrity: string; bytes: number }
>()
export function islandFile(def: IslandDef) {
  let f = files.get(def)
  if (!f) {
    const data = enc.encode(def.module)
    const hex = sha256BytesHex(data)
    const raw = hex
      .match(/../g)!
      .map(h => String.fromCharCode(parseInt(h, 16)))
      .join('')
    f = {
      path: `_culm/islands/${def.name}.${hex.slice(0, 8)}.js`,
      integrity: `sha256-${btoa(raw)}`,
      bytes: data.length,
    }
    files.set(def, f)
  }
  return f
}

/** Whether a page keeps this island across a change of page in place. One place decides, for the writer of the page and for the checks. */
export const isKept = (
  def: RegisteredIsland,
  props: { run?: unknown } = {},
): boolean =>
  def.persistent === true && def.trust === 'in-page' && props.run !== 'framed'
