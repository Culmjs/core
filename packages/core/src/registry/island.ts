import type { Code } from '../document/index.ts'
import { UNSAFE_FIELDS, isObj } from '../document/rules.ts'
import {
  isToolName,
  settingType,
  textBad,
  TOOL_NAME_RULE,
} from '../document/tools.ts'
import type { Setting } from './block.ts'
import type { Declaration } from './declaration.ts'
import { sha256BytesHex } from './sha256.ts'

/** The most bytes any island module may declare for itself (`BUDGETS.islandModule` is this). */
export const ISLAND_MODULE_MAX = 20_000
/** The most bytes the page module of `@culmjs/surface` may be (`BUDGETS.surface` is this). */
export const SURFACE_MODULE_MAX = 30_000
/** The most bytes the script may be that makes page tools of a surface (`BUDGETS.surfaceTools` is this). */
export const SURFACE_TOOLS_MAX = 4_000
/** The most bytes a plug-in's tool script may be (`BUDGETS.toolScript` is this). */
export const TOOL_SCRIPT_MAX = 3_456
/** The shape of tool table this core writes; a tool script says which it reads (`Plugin.toolScript.table`). */
export const TOOL_TABLE = 2
export const ISLAND_LOADS = ['now', 'idle', 'visible', 'interact'] as const
/** The rule groups of the base CSS an island may say its module makes elements for (`creates`): dialogs and popovers, forms, table headers, quotes. */
export const ISLAND_CREATES = ['layer', 'form', 'table', 'quote'] as const
export const ISLAND_NAME = /^[a-z][a-z0-9-]{0,31}$/

/** Something a visiting agent can ask an island to do. */
export type IslandAct = {
  name: string
  description: string
  input?: Setting[]
  class: 'read' | 'page' | 'send'
  /** It stands for the acts of the moment, which the module writes as JSON in `data-acts` on its element: each becomes a tool named `<this name>.<its name>`. One of them to an island, with no `input` of its own. */
  changes?: true
}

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
  /**
   * Mounted over its fallback: `mount` gets the element with the fallback children still in it, and if it throws or rejects the element is
   * left as `mount` left it. Without it, the element is emptied before `mount` and the fallback put back on a failure. In-page only.
   */
  keep?: true
  /** It reads files of its own site: a page that draws it in the page has `'self'` in `connect-src`. A framed island ignores it. */
  fetch?: 'self'
  /** Elements its module makes that its text does not show, such as markup from a server: the page then carries Culm's base rules for them. */
  creates?: (typeof ISLAND_CREATES)[number][]
  /** At most 500 characters, for a person or an agent. */
  guide?: string
  acts?: IslandAct[]
  /** Its module is the page module of `@culmjs/surface`, which counts as `scriptBytes.surface` and not in `appScripts`. The folder loader sets it; no file can. */
  surface?: true
  /** The script that makes page tools of this surface, `_culm/surface-tools.js`: a page loads it that offers the act of the island. The folder loader sets it too. */
  tools?: string
}
/** An island the page that mounts a surface draws (`mountSurface`'s `islands`). Culm holds no code for it, so a plug-in of any trust may declare it; a page of a site has none. */
export type HostIslandDef = Pick<IslandDef, 'name' | 'settings' | 'guide'> & {
  drawn: 'host'
  /** `h`: the pixels it keeps. */
  size: { h: number }
}
/**
 * An island as the registry holds it: its plug-in's name and trust go with it. A plug-in named like a package of the project is that
 * package, so its islands are `framed` whatever it declares; `trusted` is the person's approval of that package to run in the page.
 */
export type RegisteredIsland = IslandDef & {
  trust: Declaration['trust']
  plugin: string
  trusted?: true
  /** A `HostIslandDef`: it has no `module`, `budget` or `load`, and validation keeps it out of every page. */
  drawn?: 'host'
}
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
  const hosted = def.drawn === 'host'
  if (def.drawn !== undefined && !hosted)
    bad('"drawn" is "host" or left out.', 'drawn')
  if (hosted) {
    for (const k of ['module', 'budget', 'load'])
      if (def[k] !== undefined)
        bad('An island the host draws has no module, budget or load.', k)
    for (const k of [
      'sources',
      'persistent',
      'keep',
      'fetch',
      'acts',
      'surface',
    ])
      if (def[k] !== undefined) bad(`An island the host draws has no ${k}.`, k)
  } else moduleProblems(def, out, bad)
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
  if (!hosted && !ISLAND_LOADS.includes(def.load as never))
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
  if (def.keep !== undefined && def.keep !== true)
    bad('"keep" is true or left out.', 'keep')
  if (def.surface !== undefined && def.surface !== true)
    bad('"surface" is true or left out.', 'surface')
  if (def.fetch !== undefined && def.fetch !== 'self')
    bad('"fetch" is "self" or left out.', 'fetch')
  if (
    def.creates !== undefined &&
    !(
      Array.isArray(def.creates) &&
      def.creates.every(x => ISLAND_CREATES.includes(x))
    )
  )
    bad(`"creates" is a list of ${ISLAND_CREATES.join(', ')}.`, 'creates')
  if (
    def.guide !== undefined &&
    !(typeof def.guide === 'string' && def.guide.length <= 500)
  )
    bad('Its guide is text of at most 500 characters.', 'guide')
  if (def.settings !== undefined)
    settingProblems(def.settings, 'settings', 'Its settings are', bad)
  if (def.acts !== undefined) actProblems(def.acts, bad)
  return out
}

type Bad = (message: string, path: string) => void

function moduleProblems(
  def: Record<string, unknown>,
  out: IslandProblem[],
  bad: Bad,
) {
  if (typeof def.module !== 'string' || !def.module)
    bad('It has no module text.', 'module')
  const budget = def.budget
  const most = def.surface === true ? SURFACE_MODULE_MAX : ISLAND_MODULE_MAX
  if (typeof budget !== 'number' || !Number.isInteger(budget) || budget < 1)
    bad('Its budget is a whole number of bytes, 1 or more.', 'budget')
  else if (budget > most)
    out.push({
      code: 'RESOURCE_LIMIT_EXCEEDED',
      message: `Its budget is ${budget} bytes; the most an island may declare is ${most}.`,
      path: 'budget',
      measured: budget,
      limit: most,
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
}

/** A list of settings: the island's own, or the input of one of its acts. */
function settingProblems(list: unknown, path: string, what: string, bad: Bad) {
  if (!Array.isArray(list) || list.length > 32)
    return bad(`${what} a list of at most 32.`, path)
  const seen = new Set<string>()
  list.forEach((x: unknown, i) => {
    const at = `${path}.${i}`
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
    if (x.type === 'number') {
      for (const k of ['min', 'max'])
        if (k in x && !Number.isFinite(x[k]))
          bad(
            'A number setting\'s "min" and "max" are finite numbers.',
            `${at}.${k}`,
          )
      // only two finite bounds are compared: a bad one is refused above, not read as 0 or coerced
      if (
        Number.isFinite(x.min) &&
        Number.isFinite(x.max) &&
        (x.min as number) > (x.max as number)
      )
        bad('A number setting\'s "min" is above its "max".', `${at}.min`)
    }
    if (x.type === 'select') {
      const opts = x.options
      if (!(
        Array.isArray(opts) &&
        opts.length &&
        opts.every(
          o =>
            isObj(o) &&
            typeof o.value === 'string' &&
            typeof o.label === 'string',
        )
      ))
        bad('A select needs "options" as labels and values.', `${at}.options`)
      else if (
        opts.some(o => !o.value) ||
        new Set(opts.map(o => o.value)).size < opts.length
      )
        bad(
          "A select's option values are not empty and each different.",
          `${at}.options`,
        )
    }
  })
}

const ACT_KEYS = ['name', 'description', 'class', 'input', 'changes']

function actProblems(acts: unknown, bad: Bad) {
  if (!Array.isArray(acts)) return bad('Its acts are a list.', 'acts')
  const seen = new Set<unknown>()
  let changing = false
  acts.forEach((x: unknown, i) => {
    const at = `acts.${i}`
    if (!isObj(x))
      return bad('An act needs a "name", a "description" and a "class".', at)
    if (Object.keys(x).some(k => !ACT_KEYS.includes(k)))
      bad(
        'An act is a name, a description, a class and an input or "changes": true, and nothing else.',
        at,
      )
    if (!isToolName(x.name)) bad(TOOL_NAME_RULE, `${at}.name`)
    if (textBad(x.description))
      bad(
        'An act "description" is text with no "<" or ">", and not empty.',
        `${at}.description`,
      )
    if (seen.has(x.name)) bad('Two of its acts have one name.', `${at}.name`)
    seen.add(x.name)
    if (!['read', 'page', 'send'].includes(x.class as string))
      bad('An act "class" is read, page or send.', `${at}.class`)
    if (x.changes !== undefined) {
      if (x.changes !== true)
        bad('An act "changes" is true, or left out.', `${at}.changes`)
      else if (x.input !== undefined)
        bad(
          'An act that changes has no input: each of its tools brings its own.',
          `${at}.input`,
        )
      if (changing) bad('An island has one act that changes.', `${at}.changes`)
      changing = true
    }
    if (x.input === undefined) return
    settingProblems(x.input, `${at}.input`, 'An act input is', bad)
    if (Array.isArray(x.input))
      x.input.forEach((s: unknown, j) => {
        if (isObj(s) && typeof s.label === 'string' && textBad(s.label))
          bad(
            'An act input "label" is text with no "<" or ">", and not empty.',
            `${at}.input.${j}.label`,
          )
        // a type that is no setting type at all is already reported above
        if (
          isObj(s) &&
          SETTING_TYPES.includes(s.type as string) &&
          !settingType(s.type as string)
        )
          bad(
            `A "${s.type as string}" setting cannot be an act input.`,
            `${at}.input.${j}`,
          )
      })
  })
}

/** The integrity text of some bytes, as a tag's `integrity` and the policy's `script-src` write it. */
export function integrityOf(data: Uint8Array): string {
  const raw = sha256BytesHex(data)
    .match(/../g)!
    .map(h => String.fromCharCode(parseInt(h, 16)))
    .join('')
  return `sha256-${btoa(raw)}`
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
    f = {
      // two surfaces of a page have one module, so one file
      path: `_culm/islands/${def.surface ? 'surface' : def.name}.${sha256BytesHex(data).slice(0, 8)}.js`,
      integrity: integrityOf(data),
      bytes: data.length,
    }
    files.set(def, f)
  }
  return f
}

/** Where a node runs an island: in the page, in a sandboxed frame, or nowhere. */
export type Runs = 'page' | 'frame' | 'refused'

/**
 * The one place that says where a node runs an island. A plug-in that is `in-page` is the person's own: in the page, or in a frame when the
 * node asks (`run: 'framed'`). A plug-in that is `framed` (every package) runs in a frame, and in the page only when the node asks for it
 * (`run: 'in-page'`) and the project has approved the package as `trusted`. Anything else runs nowhere. Validation, the page writer, the
 * check of persistence, the scripts a page loads and the build identity all read it from here.
 */
export function runsIn(
  def: Pick<RegisteredIsland, 'trust' | 'trusted'>,
  props: { run?: unknown } = {},
): Runs {
  if (def.trust === 'in-page') return props.run === 'framed' ? 'frame' : 'page'
  if (def.trust !== 'framed') return 'refused'
  if (props.run !== 'in-page') return 'frame'
  return def.trusted === true ? 'page' : 'refused'
}

/** Whether a page keeps this island across a change of page in place. A frame is never kept: moving an iframe reloads it. */
export const isKept = (
  def: RegisteredIsland,
  props: { run?: unknown } = {},
): boolean => def.persistent === true && runsIn(def, props) === 'page'

// an export list that holds `name as default`, alone or among others (a minifier writes `export{t as default,r as helper}`)
const DEFAULT_NAMED =
  /\bexport\s*\{(?:[^}]*,)?\s*([\w$]+)\s+as\s+default\b[^}]*\}\s*;?/
const DEFAULT_EXPR = /\bexport\s+default\b/
// A module's comments, strings, templates and regular expression literals (text that only looks like code), masked to the same length.
// One pass over its tokens: a `/` opens a regular expression where code would read one (after `)` only when the parentheses follow
// `if`, `while`, `for` (or `for await`) or `with`, and after `of` only inside those parentheses). shortcut: no parser, so a template inside `${}` is not nested (inside one, a `)` closes nothing outside it), and a `}` always ends a block; a
// misreading that hides every export falls back to the match on the whole text, and one that bares a string's can still pick it.
const TOKEN =
  /\/\/.*|\/\*[\s\S]*?\*\/|'(?:\\[\s\S]|[^'\\\n])*'|"(?:\\[\s\S]|[^"\\\n])*"|`(?:\\[\s\S]|[^`\\])*`|\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/|[\w$]+|\+\+|--|\S/g
const KEYWORD =
  /^(?:return|typeof|case|else|throw|void|delete|in|instanceof|do|await|yield)$/
const CONTROL = /^(?:if|while|for|with)$/
function masked(module: string) {
  let out = ''
  let at = 0
  let prev = ''
  let before = ''
  /** For each open parenthesis, whether it follows `if`, `while`, `for` or `with`; and whether the last `)` closed one. */
  const parens: boolean[] = []
  let control = false
  /** For each `${` a template leaves open, how many parentheses were open then: a `)` inside it closes none of them (it reads as a division, as the old scan did), and its end drops what it opened. */
  const floors: number[] = []
  TOKEN.lastIndex = 0
  for (let m; (m = TOKEN.exec(module));) {
    let t = m[0]
    if (t[0] === '/' && t.length > 1 && t[1] !== '/' && t[1] !== '*') {
      // the empty text before the first token is in the list: a module may start with one
      const opens =
        prev === ')'
          ? control
          : prev === 'of'
            ? // the `of` of a `for (x of …)`, not a name
              parens.at(-1) === true &&
              /^[\w$\]}]/.test(before) &&
              !KEYWORD.test(before)
            : /^[\w$]/.test(prev)
              ? KEYWORD.test(prev) && before !== '.'
              : // a lone sign; `++` and `--` are one token, and a division follows them
                '([{};,:=!&|?*%<>~^+-'.includes(prev)
      if (!opens) {
        t = '/'
        TOKEN.lastIndex = m.index + 1
      }
    }
    if (t.length > 1 && '/\'"`'.includes(t[0]!)) {
      out += module.slice(at, m.index) + '#'.repeat(t.length)
      at = m.index + t.length
    }
    // a comment is not what the next token follows
    if (/^\/[/*]/.test(t)) continue
    // `for await (` opens the same parentheses as `for (`
    if (t === '(')
      parens.push(
        (CONTROL.test(prev) || (prev === 'await' && before === 'for')) &&
          before !== '.',
      )
    else if (t === ')')
      control = parens.length > (floors.at(-1) ?? 0) && parens.pop()!
    else if (t[0] === '`') {
      if (t[1] === '}' && floors.length) parens.length = floors.pop()!
      if (/\$\{[^}]*$/.test(t)) floors.push(parens.length)
    }
    before = prev
    prev = t
  }
  return out + module.slice(at)
}

/**
 * A module's text with its default export taken as an assignment to `__m`, or undefined when it has none. A frame runs the module as one
 * inline script (a policy of hashes allows no other way to run it), where nothing can import it: so the two forms of a default export
 * are rewritten, `export default <expression>` and `export { name as default }` (the list may hold other entries, which nothing imports, so they are dropped), and any other text is its own.
 */
export function withMountAsValue(module: string): string | undefined {
  // masked to the same length; the whole text second, so that no module an earlier version took is refused
  const code = masked(module)
  for (const text of [code, module]) {
    const m = DEFAULT_NAMED.exec(text) ?? DEFAULT_EXPR.exec(text)
    if (m)
      return (
        module.slice(0, m.index) +
        (m[1] ? `var __m = ${m[1]};` : 'var __m =') +
        module.slice(m.index + m[0].length)
      )
  }
  return undefined
}
