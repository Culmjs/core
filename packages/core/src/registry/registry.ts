import { CHECK_IDS, CLASS_1_CHECKS } from '../document/checkIds.ts'
import { KINDS, walk } from '../document/index.ts'
import type {
  Color,
  KindSpec,
  Layout,
  Look,
  Node,
  PluginAllow,
  PluginStyles,
  SiteDocument,
  SiteStyles,
} from '../document/index.ts'
import { FONTS, checkLook, checkSiteStyles } from '../style/index.ts'
import { missingRefs, STYLE_ID_RE } from '../style/decl.ts'
import { isFontRef } from '../style/fonts.ts'
import { LOOK_KEYS } from '../style/look.ts'
import { TREE_NEEDS, treeLacks } from './block.ts'
import type { BlockDef, SettingFn } from './block.ts'
import { checkDeclaration } from './declaration.ts'
import type { Declaration } from './declaration.ts'
import type { DataSource } from './dataSource.ts'
import { isObj } from '../document/rules.ts'
import type { Rule } from './rule.ts'
import { checkedEffect, rise, type RegisteredEffect } from './effect.ts'
import { gpuAuthority, type GpuCapability, type GpuOptions } from './gpu.ts'
import { contours, rippleField } from './gpuBuiltins.ts'
import {
  integrityOf,
  TOOL_SCRIPT_MAX,
  TOOL_TABLE,
  type HostIslandDef,
  type IslandDef,
  type RegisteredIsland,
} from './island.ts'
import {
  hostLimits,
  MEASURE_PROBE_MAX,
  type EffectiveLimits,
  type HostLimits,
} from './limits.ts'

export type Plugin = Declaration & {
  blocks?: BlockDef[]
  sources?: DataSource[]
  rules?: Rule[]
  effects?: RegisteredEffect[]
  islands?: (IslandDef | HostIslandDef)[]
  kinds?: Record<string, KindSpec>
  settingFns?: Record<string, SettingFn>
  /** Colours and shadows a page may use like its own; each id starts with the namespace and a hyphen. A site style with the same id wins. */
  styles?: PluginStyles
  /** Looks (themes) that set this plug-in's colours and shadows. Each id starts with the namespace and a hyphen, so a plug-in that ships looks declares `styles.namespace`. A site picks one with `setLook`. */
  looks?: Look[]
  /**
   * Check rules this plug-in's own blocks may break while still as inserted, for example `{rule:'tap-target'}` for 36 px buttons, or `{rule:'tap-target', floor:20}` for links 20 px tall. `culm check`
   * still reports such a finding, marked as allowed by the plug-in, and does not fail on it. Never a class 1 rule; `contrast` names a block and a part.
   */
  allow?: PluginAllow[]
  /**
   * Experimental. Finished script text that runs in every visitor's browser on pages with tools. Only a plug-in that runs in the
   * browser, is `in-page` and is not named like a package of the project may supply it, one per site, at most `TOOL_SCRIPT_MAX` bytes.
   * `table` is the shape of tool table it reads: 2 (`TOOL_TABLE`). `more` is a second script, held to the same ceiling, which only a
   * page loads that has a tool needing it (an entry `{ "m": … }` of the table).
   */
  toolScript?: { code: string; more?: string; table: 2 }
  /** Experimental. Adds a probe and checks to `culm check`; needs `styles.namespace`. A probe runs in the page, so it needs `trust: 'in-page'`. */
  measure?: PluginMeasure
}

export type PluginMeasure = {
  /** Self-contained function text `(doc, win, cell) => json`, run once per measured width in the probe theme, after core has measured every width. At most MEASURE_PROBE_MAX bytes. */
  probe?: { code: string }
  /** The rules this plug-in reports: local id -> class (2 or 3) and the fix advice. Finding ids are `<namespace>.<id>`. */
  rules: Record<string, { class: 2 | 3; fix?: string }>
  /** Pure; runs in Node once per page and direction. */
  checks(input: PluginCheckInput): PluginHit[]
}

export type PluginCheckInput = {
  page: string
  dir: 'ltr' | 'rtl'
  doc: SiteDocument // a copy
  trees: Node[] // the page, header and footer, component instances unrolled (what runChecks reads)
  look: Look // a copy of the site's look
  colour(c: Color, theme: 'light' | 'dark'): string | null // #rrggbb, the same resolver core's design checks use; in dark, the look's and site styles' dark values
  probe: { layout: Layout; width: number; data: unknown }[] // this plug-in's probe output per width
  // core's findings for this page and direction; structural, because the registry may not import the measure layer
  found: {
    check: string
    nodes: string[]
    width: number
    theme: 'light' | 'dark'
    class: 1 | 2 | 3
  }[]
}

export type PluginHit = {
  rule: string // a key of `rules`
  nodes: string[]
  width?: number // default: 1280
  theme?: 'light' | 'dark' // default: light
  observed: number | string
  expected: string
  message: string
}

/** A plug-in's measure hook as the registry holds it. */
export type RegisteredMeasure = {
  plugin: string
  namespace: string
  version: number
  measure: PluginMeasure
}

/** The site's one tool script as the registry holds it, with the path it is served at. */
export type ToolScript = {
  plugin: string
  path: '_culm/agent.js'
  integrity: string
  bytes: number
  code: string
  /** The script of the tools that need more than the first one does. */
  more?: {
    path: '_culm/agent-tools.js'
    integrity: string
    bytes: number
    code: string
  }
}

/** An npm package a person approved in the project: only a `trusted` one may run its islands in the page. */
export type PackageEntry = {
  name: string
  trusted?: true
  sources?: Record<string, string>
}

export type Registry = {
  readonly gpu?: GpuCapability
  /** The depth and app-script ceilings the host set when it made the registry, or the defaults; frozen. */
  readonly limits: EffectiveLimits
  use(plugin: Plugin): void
  block(id: string): BlockDef | undefined
  blocks(): BlockDef[]
  island(name: string): RegisteredIsland | undefined
  islands(): RegisteredIsland[]
  /** The package entry the project holds under this name. */
  package(name: string): PackageEntry | undefined
  source(name: string): DataSource | undefined
  sources(): DataSource[]
  rules(): Rule[]
  effect(name: string): RegisteredEffect | undefined
  effects(): RegisteredEffect[]
  kinds(): ReadonlyMap<string, KindSpec>
  settingFn(name: string): SettingFn | undefined
  toolScript(): ToolScript | undefined
  /** The colours and shadows every registered plug-in ships, in registration order. */
  styles(): Pick<SiteStyles, 'colors' | 'shadows'>
  /** The looks every registered plug-in ships, in registration order. */
  looks(): Look[]
  /** The measure hook of every plug-in that has one, in registration order. */
  measures(): RegisteredMeasure[]
  /** Core's check ids plus `<namespace>.<rule>` for each rule a plug-in registers. */
  checkIds(): string[]
  /** The name of the plug-in that registered a block. */
  pluginOf(blockId: string): string | undefined
  /** The exceptions that cover a block: its plug-in's entries for every block of it and for this one. */
  allowed(blockId: string): PluginAllow[]
  /** Each registered plug-in's name and version, in name order. */
  plugins(): { name: string; version: number }[]
}

const GUIDE_MAX = 500
const FIX_MAX = 500

/** Every node of a look is whole; an optional part is a node below its look's root; a choose option names only parts some look lists as optional. */
function checkParts(plugin: string, b: BlockDef): void {
  const refuse = (why: string): never => {
    throw new Error(`Plug-in "${plugin}": its block "${b.id}" has ${why}`)
  }
  // every node it inserts carries the version, so without one each insert would be refused
  if (typeof b.version !== 'number' || !(b.version >= 0))
    refuse('no version: give it a number, for example version: 1.')
  const listed = new Set<string>()
  for (const l of Array.isArray(b.looks) ? b.looks : []) {
    const lacks = treeLacks(l?.tree)
    if (lacks) refuse(`a look "${l?.id}" in which ${lacks}. ${TREE_NEEDS}`)
    if (isObj(l?.tree))
      walk(l.tree, n => {
        if (n.accept !== undefined)
          refuse(
            `a look "${l.id}" whose "${n.id}" accepts findings, which only a site may; name the rule in the plug-in's allow.`,
          )
      })
    if (l?.optional === undefined) continue
    if (
      !Array.isArray(l.optional) ||
      l.optional.some(x => typeof x !== 'string')
    )
      refuse(`a look "${l.id}" whose optional is not a list of text.`)
    const below = new Set<string>()
    if (isObj(l.tree))
      walk(l.tree, (n, parent) => {
        if (parent) below.add(n.id)
      })
    for (const part of l.optional) {
      if (!below.has(part))
        refuse(
          `a look "${l.id}" that lists "${part}" as optional, which is not a node below its root.`,
        )
      listed.add(part)
    }
  }
  for (const s of Array.isArray(b.settings) ? b.settings : [])
    for (const a of Array.isArray(s?.actions) ? s.actions : [])
      if (a?.do === 'choose' && isObj(a.options))
        for (const o of Object.values(a.options)) {
          if (o?.parts === undefined) continue
          if (
            !Array.isArray(o.parts) ||
            o.parts.some(x => typeof x !== 'string')
          )
            refuse(`a setting "${s.key}" whose parts is not a list of text.`)
          for (const part of o.parts)
            if (!listed.has(part))
              refuse(
                `a setting "${s.key}" that names the part "${part}", which no look lists as optional.`,
              )
        }
}

export function createRegistry({
  gpu,
  packages,
  limits: given,
}: {
  gpu?: GpuOptions
  packages?: PackageEntry[]
  /** Raises the depth (12 to 32) or app-script (13,575 to 48,000 bytes) ceiling of every page built with this registry. */
  limits?: HostLimits
} = {}): Registry {
  const limits = hostLimits(given)
  const authority = gpuAuthority(gpu)
  const held = new Map(
    (packages ?? []).map(p => [
      p.name,
      Object.freeze({
        name: p.name,
        ...(p.trusted === true && { trusted: true as const }),
        ...(p.sources && { sources: Object.freeze({ ...p.sources }) }),
      }),
    ]),
  )
  const islands = new Map<string, RegisteredIsland>()
  const plugins = new Map<string, number>()
  const blocks = new Map<string, BlockDef>()
  const sources = new Map<string, DataSource>()
  const rules = new Map<string, Rule>()
  const effects = new Map<string, RegisteredEffect>([[rise.name, rise]])
  if (authority) {
    effects.set(contours.name, contours)
    effects.set(rippleField.name, rippleField)
  }
  const kinds = new Map<string, KindSpec>()
  const fns = new Map<string, SettingFn>()
  let toolScript: ToolScript | undefined
  const namespaces = new Map<string, string>()
  const styleColors: SiteStyles['colors'] = []
  const styleShadows: SiteStyles['shadows'] = []
  const looks = new Map<string, Look>()
  const owners = new Map<string, string>()
  const allows = new Map<string, PluginAllow[]>()
  const measured: RegisteredMeasure[] = []

  // Collects a plug-in's entries, refusing a name taken in `into`, in the core kinds, or earlier in the same plug-in.
  function stage<T>(
    what: string,
    into: Map<string, T>,
    entries: [string, T][],
    reserved?: object,
  ): Map<string, T> {
    const add = new Map<string, T>()
    for (const [name, v] of entries) {
      if (
        into.has(name) ||
        add.has(name) ||
        (reserved && Object.hasOwn(reserved, name))
      )
        throw new Error(`Duplicate ${what} "${name}".`)
      add.set(name, v)
    }
    return add
  }

  // The text will run in visitors' browsers: each property is read once, so what is checked is what is held.
  function stageToolScript(
    p: Plugin,
    { name: plugin, runs, trust }: Declaration,
  ): ToolScript | undefined {
    const field: unknown = p.toolScript
    if (field === undefined) return undefined
    const refuse = (why: string): never => {
      throw new Error(`Plug-in "${plugin}": ${why}`)
    }
    const { code, more, table } = Object(field) as Record<string, unknown>
    if (typeof code !== 'string' || !code)
      return refuse('its tool script needs "code", a non-empty string.')
    if (more !== undefined && (typeof more !== 'string' || !more))
      return refuse(
        'its second tool script, "more", is a non-empty string, or left out.',
      )
    // an old script on this table would lose the hint of a tool that sends, and refuse each call with a parameter
    if (table !== TOOL_TABLE)
      return refuse(
        typeof table === 'number' && table > TOOL_TABLE
          ? 'its tool script reads a newer tool table; update @culmjs/core to the version of the plug-in.'
          : 'its tool script reads an older tool table; update it to the version of @culmjs/core.',
      )
    if (!Array.isArray(runs) || !runs.includes('browser'))
      return refuse('a tool script needs "runs" to include "browser".')
    if (trust !== 'in-page')
      return refuse('a tool script needs "trust" to be "in-page".')
    if (held.has(plugin))
      return refuse(
        'it is named like a package of the project, and a package may not supply a tool script.',
      )
    // `rest` goes in, not the result out: the client build gives `integrity` as a getter that throws, and a spread would read it
    const shipped = <P extends string, T extends object>(
      text: string,
      what: string,
      path: P,
      rest: T,
    ) => {
      const data = new TextEncoder().encode(text)
      if (data.length > TOOL_SCRIPT_MAX)
        return refuse(
          `its ${what} is ${data.length} bytes; the most is ${TOOL_SCRIPT_MAX}.`,
        )
      return Object.freeze({
        ...rest,
        path,
        integrity: integrityOf(data),
        bytes: data.length,
        code: text,
      })
    }
    const script = shipped(code, 'tool script', '_culm/agent.js', {
      plugin,
      ...(more && {
        more: shipped(more, 'second tool script', '_culm/agent-tools.js', {}),
      }),
    })
    if (toolScript)
      return refuse(
        `a site has one tool script, and plug-in "${toolScript.plugin}" already supplies it.`,
      )
    return script
  }

  // What a page may use from a plug-in's `styles`: the namespace form, the prefix of each id, and each value as a site style is checked.
  function stageStyles(
    p: Plugin,
    plugin: string,
  ):
    | { namespace: string; styles: Pick<SiteStyles, 'colors' | 'shadows'> }
    | undefined {
    const field: unknown = p.styles
    if (field === undefined) return undefined
    const refuse = (why: string): never => {
      throw new Error(`Plug-in "${plugin}": ${why}`)
    }
    if (
      !isObj(field) ||
      Object.keys(field).some(
        k => !['namespace', 'colors', 'shadows'].includes(k),
      )
    )
      return refuse('its styles may hold only namespace, colors and shadows.')
    const { namespace, colors = [], shadows = [] } = field
    if (
      typeof namespace !== 'string' ||
      !/^[a-z][a-z0-9]{0,15}$/.test(namespace)
    )
      return refuse(
        'its styles namespace must be 1 to 16 lowercase letters or digits, starting with a letter.',
      )
    const taken = namespaces.get(namespace)
    if (taken !== undefined)
      return refuse(`namespace "${namespace}" is already used by ${taken}.`)
    const { styles, problems } = checkSiteStyles({
      colors,
      text: [],
      space: { xs: 4, s: 8, m: 12, l: 20, xl: 32, '2xl': 48 },
      shadows,
    })
    if (!styles || problems.length) return refuse(problems.join('; ') + '.')
    for (const x of [...styles.colors, ...styles.shadows])
      if (!x.id.startsWith(`${namespace}-`))
        return refuse(`the style id "${x.id}" must start with "${namespace}-".`)
    return {
      namespace,
      styles: structuredClone({
        colors: styles.colors,
        shadows: styles.shadows,
      }),
    }
  }

  // A plug-in's looks: each passes the full Look schema, its id starts with the namespace, and the style ids and shadow colours it names belong to this plug-in's styles.
  function stageLooks(
    p: Plugin,
    plugin: string,
    stagedStyles:
      | { namespace: string; styles: Pick<SiteStyles, 'colors' | 'shadows'> }
      | undefined,
  ): Map<string, Look> {
    const field: unknown = p.looks
    const add = new Map<string, Look>()
    if (field === undefined) return add
    const refuse = (why: string): never => {
      throw new Error(`Plug-in "${plugin}": ${why}`)
    }
    if (!Array.isArray(field)) return refuse('its looks must be a list.')
    if (field.length && !stagedStyles)
      return refuse('looks need styles with a namespace.')
    const prefix = `${stagedStyles?.namespace}-`
    const fontOk = (f: unknown) =>
      isFontRef(f) &&
      !(f.startsWith('cat:') && !Object.hasOwn(FONTS, f.slice(4)))
    // one deep copy first, so what is checked is what is held; a function, a symbol or a getter that throws is refused here, not as a raw DOMException
    let copy: unknown[]
    try {
      copy = structuredClone(field)
    } catch {
      return refuse(
        'its looks must be plain data: no functions, symbols, proxies or getters that throw.',
      )
    }
    for (const x of copy) {
      if (!isObj(x)) return refuse('a look must be an object.')
      const id = typeof x.id === 'string' ? x.id : ''
      if (!id.startsWith(prefix))
        return refuse(`the look id "${id}" must start with "${prefix}".`)
      if (id.length <= prefix.length || !STYLE_ID_RE.test(id))
        return refuse(
          `the look id "${id}" needs 1 to 32 lowercase letters, digits or hyphens.`,
        )
      if (looks.has(id) || add.has(id))
        throw new Error(`Duplicate look "${id}".`)
      const badLook = (why: string) => refuse(`look "${id}": ${why}`)
      for (const k of Object.keys(x))
        if (!LOOK_KEYS.has(k))
          return badLook(
            `The look has a field this version does not know: ${k.slice(0, 40)}.`,
          )
      if (
        typeof x.name !== 'string' ||
        !x.name.trim() ||
        x.name.length > 60 ||
        /[\x00-\x1f\x7f]/.test(x.name)
      )
        return badLook('needs a name of up to 60 characters.')
      if (!fontOk(x.headingFont) || !fontOk(x.bodyFont))
        return badLook('The look is missing a colour, a font or its corners.')
      if (x.labelFont !== undefined && !fontOk(x.labelFont))
        return badLook('The look labelFont uses a font that is invalid.')
      if (
        typeof x.corners !== 'number' ||
        !Number.isFinite(x.corners) ||
        x.corners < 0 ||
        x.corners > 200
      )
        return badLook('The look corners must be a number from 0 to 200.')
      if (x.dark !== 'light' && x.dark !== 'dark' && x.dark !== 'auto')
        return badLook('The look dark scheme must be light, dark or auto.')
      if (x.custom !== undefined && x.custom !== true)
        return badLook('The look custom flag must be true.')
      const problems = checkLook(x as Look)
      if (problems.length) return badLook(problems.join(' '))
      const set = (x as Look).styles
      if (set) {
        const own = stagedStyles!.styles
        for (const [list, have] of [
          [set.colors, own.colors],
          [set.shadows, own.shadows],
        ] as const)
          for (const s of list ?? []) {
            if (!s.id.startsWith(prefix))
              return refuse(
                `look "${id}" sets "${s.id}", which is outside the namespace "${prefix}".`,
              )
            if (!have.some(h => h.id === s.id))
              return refuse(
                `look "${id}" sets "${s.id}", which it does not declare.`,
              )
          }
        for (const s of set.shadows ?? [])
          for (const m of missingRefs(
            { shadow: s.value },
            { colors: own.colors, shadows: [] },
          ))
            return badLook(
              `The look shadow "${s.id}" uses a ${m} it does not declare.`,
            )
      }
      add.set(id, x as Look)
    }
    return add
  }

  // A plug-in's measure hook: each property is read once, and the held copy is frozen, so what is checked is what runs.
  function stageMeasure(
    p: Plugin,
    { name: plugin, version, trust }: Declaration,
    namespace: string | undefined,
  ): RegisteredMeasure | undefined {
    const field: unknown = p.measure
    if (field === undefined) return undefined
    const refuse = (why: string): never => {
      throw new Error(`Plug-in "${plugin}": ${why}`)
    }
    if (!isObj(field)) return refuse('its measure must be an object.')
    const { probe, rules: given, checks } = field
    if (namespace === undefined)
      return refuse('measure needs styles with a namespace.')
    if (!isObj(given)) return refuse('measure needs "rules", an object.')
    const rules: PluginMeasure['rules'] = {}
    for (const [id, x] of Object.entries(given)) {
      if (!/^[a-z0-9-]+$/.test(id))
        return refuse(`the rule id "${id}" must match [a-z0-9-]+.`)
      if (!isObj(x)) return refuse(`rule "${id}" must be an object.`)
      const { class: cls, fix } = x
      if (cls !== 2 && cls !== 3)
        return refuse(`rule "${id}" needs class 2 or 3.`)
      if (
        fix !== undefined &&
        (typeof fix !== 'string' || fix.length > FIX_MAX)
      )
        return refuse(
          `rule "${id}" fix must be text of at most ${FIX_MAX} characters.`,
        )
      rules[id] = Object.freeze({
        class: cls,
        ...(fix !== undefined && { fix }),
      })
    }
    if (typeof checks !== 'function')
      return refuse('measure needs "checks", a function.')
    let held: { code: string } | undefined
    if (probe !== undefined) {
      const code = isObj(probe) ? probe.code : undefined
      if (typeof code !== 'string' || !code)
        return refuse('its measure probe needs "code", a non-empty string.')
      if (trust !== 'in-page')
        return refuse('a measure probe needs "trust" to be "in-page".')
      const bytes = new TextEncoder().encode(code).length
      if (bytes > MEASURE_PROBE_MAX)
        return refuse(
          `its measure probe is ${bytes} bytes; the most is ${MEASURE_PROBE_MAX}.`,
        )
      held = Object.freeze({ code })
    }
    return Object.freeze({
      plugin,
      namespace,
      version,
      measure: Object.freeze({
        ...(held && { probe: held }),
        rules: Object.freeze(rules),
        checks: checks as PluginMeasure['checks'],
      }),
    })
  }

  // A plug-in's check exceptions: known rules that are not class 1, on blocks the plug-in declares.
  function stageAllow(
    p: Plugin,
    plugin: string,
    declared: ReadonlyMap<string, BlockDef>,
  ): PluginAllow[] {
    const field: unknown = p.allow
    if (field === undefined) return []
    const refuse = (why: string): never => {
      throw new Error(`Plug-in "${plugin}": ${why}`)
    }
    if (!Array.isArray(field)) return refuse('its allow must be a list.')
    const out: PluginAllow[] = []
    for (const x of field as unknown[]) {
      if (!isObj(x)) return refuse('an allow entry must be an object.')
      if (
        Object.keys(x).some(
          k => !['rule', 'block', 'part', 'floor'].includes(k),
        )
      )
        return refuse(
          'an allow entry may hold only rule, block, part and floor.',
        )
      const { rule, block, part, floor } = x
      if (
        typeof rule !== 'string' ||
        (block !== undefined && typeof block !== 'string') ||
        (part !== undefined && typeof part !== 'string')
      )
        return refuse("an allow entry's rule, block and part must be text.")
      // an unknown id of the form `<namespace>.<rule>` may be a plug-in's (`taste.x`), whichever registers first; it matches only if that plug-in does
      if (
        !(CHECK_IDS as readonly string[]).includes(rule) &&
        !/^[a-z0-9-]+\.[a-z0-9-]+$/.test(rule)
      )
        return refuse(`allow names the unknown rule "${rule}".`)
      if ((CLASS_1_CHECKS as readonly string[]).includes(rule))
        return refuse(
          `allow "${rule}" is a class 1 rule, which cannot be allowed.`,
        )
      if (block !== undefined && !declared.has(block))
        return refuse(
          `allow names the block "${block}", which it does not declare.`,
        )
      if (rule === 'contrast' && (block === undefined || !part?.trim()))
        return refuse('allow "contrast" must name a block and a part.')
      if (part !== undefined && block === undefined)
        return refuse(`allow "${rule}" names a part, which needs a block.`)
      if (part !== undefined && !part.trim())
        return refuse(`allow "${rule}" part must not be empty.`)
      if (floor !== undefined && rule !== 'tap-target')
        return refuse(`allow "${rule}" takes no floor; only "tap-target" does.`)
      if (
        floor !== undefined &&
        !(typeof floor === 'number' && floor >= 16 && floor <= 24)
      )
        return refuse(
          'allow "tap-target" floor must be a number from 16 to 24 (px).',
        )
      out.push({
        rule: rule as PluginAllow['rule'],
        ...(block !== undefined && { block }),
        ...(part !== undefined && { part }),
        ...(floor !== undefined && { floor }),
      })
    }
    return out
  }

  return {
    get gpu() {
      return authority?.capability
    },
    limits,
    use(p) {
      // read once: what is checked is what is registered, even if the plug-in's properties are getters
      const d = {
        name: p?.name,
        version: p?.version,
        api: p?.api,
        runs: p?.runs,
        trust: p?.trust,
      }
      const problems = checkDeclaration(d)
      if (problems.length)
        throw new Error(
          `Plug-in refused: ${problems.map(x => x.message).join(' ')}`,
        )
      const { name, version } = d
      if (plugins.has(name)) throw new Error(`Duplicate plug-in "${name}".`)
      // Stage everything first so a refused plug-in registers nothing; read blocks and sources once so getters cannot change between check and hold.
      const rawBlocks = [...(p.blocks ?? [])]
      const rawSources = [...(p.sources ?? [])]
      for (const [what, name, guide] of [
        ...rawBlocks.map(x => ['Block', x.id, x.guide] as const),
        ...rawSources.map(x => ['Source', x.name, x.guide] as const),
      ])
        if (
          guide !== undefined &&
          (typeof guide !== 'string' || guide.length > GUIDE_MAX)
        )
          throw new Error(
            `${what} "${name}" has a guide that is not a string of at most ${GUIDE_MAX} characters.`,
          )
      for (const x of rawBlocks) checkParts(name, x)
      for (const { name, fields, key } of rawSources) {
        if (key === undefined) continue
        const type =
          typeof key === 'string' && isObj(fields) && Object.hasOwn(fields, key)
            ? fields[key]
            : undefined
        if (type !== 'text' && type !== 'number')
          throw new Error(
            `Source "${name}" has a key that does not name a text or number field.`,
          )
      }
      const b = stage(
        'block',
        blocks,
        rawBlocks.map(x => [x.id, x]),
      )
      const s = stage(
        'source',
        sources,
        rawSources.map(x => [x.name, x]),
      )
      const r = stage(
        'rule',
        rules,
        (p.rules ?? []).map(x => [x.name, x]),
      )
      const i = stage(
        'island',
        islands,
        (p.islands ?? []).map(x => [
          x?.name,
          Object.freeze({
            ...structuredClone(x),
            // a plug-in the project holds as a package is framed whatever it says of itself
            trust: held.has(name) ? ('framed' as const) : d.trust,
            plugin: name,
            ...(held.get(name)?.trusted && { trusted: true as const }),
            // a host-drawn one lacks what a page needs, and no page takes it
          } as RegisteredIsland),
        ]),
      )
      const k = stage('kind', kinds, Object.entries(p.kinds ?? {}), KINDS)
      const e = stage(
        'effect',
        effects,
        (p.effects ?? [])
          .map(d => {
            if (d?.tier !== 3) return checkedEffect(d)
            if (!authority)
              throw new Error('GPU effects require an enabled GPU registry.')
            return authority.register(d, name, version)
          })
          .map(d => [d.name, d]),
      )
      const f = stage(
        'setting function',
        fns,
        Object.entries(p.settingFns ?? {}),
      )
      const script = stageToolScript(p, d)
      const look = stageStyles(p, name)
      const shipped = stageLooks(p, name, look)
      const allow = stageAllow(p, name, b)
      const measure = stageMeasure(p, d, look?.namespace)
      plugins.set(name, version)
      if (measure) measured.push(measure)
      allows.set(name, allow)
      for (const id of b.keys()) owners.set(id, name)
      if (look) {
        namespaces.set(look.namespace, name)
        styleColors.push(...look.styles.colors)
        styleShadows.push(...look.styles.shadows)
      }
      for (const [id, l] of shipped) looks.set(id, l)
      if (script) toolScript = script
      for (const [m, add] of [
        [blocks, b],
        [sources, s],
        [rules, r],
        [effects, e],
        [kinds, k],
        [islands, i],
        [fns, f],
      ] as const)
        for (const [name, v] of add) (m as Map<string, unknown>).set(name, v)
    },
    block: id => blocks.get(id),
    blocks: () => [...blocks.values()],
    island: name => islands.get(name),
    islands: () => [...islands.values()],
    package: name => held.get(name),
    source: name => sources.get(name),
    sources: () => [...sources.values()],
    rules: () => [...rules.values()],
    effect: name => effects.get(name),
    effects: () => [...effects.values()],
    kinds: () => new Map(kinds),
    settingFn: name => fns.get(name),
    toolScript: () => toolScript,
    styles: () =>
      structuredClone({ colors: styleColors, shadows: styleShadows }),
    looks: () => structuredClone([...looks.values()]),
    measures: () => [...measured],
    checkIds: () => [
      ...CHECK_IDS,
      ...measured.flatMap(m =>
        Object.keys(m.measure.rules).map(id => `${m.namespace}.${id}`),
      ),
    ],
    pluginOf: id => owners.get(id),
    allowed: id =>
      structuredClone(
        (allows.get(owners.get(id) ?? '') ?? []).filter(
          a => a.block === undefined || a.block === id,
        ),
      ),
    plugins: () =>
      [...plugins]
        .map(([name, version]) => ({ name, version }))
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
  }
}
