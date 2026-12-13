import { CHECK_IDS, CLASS_1_CHECKS } from '../document/checkIds.ts'
import { KINDS } from '../document/index.ts'
import type {
  KindSpec,
  Look,
  PluginAllow,
  PluginStyles,
  SiteStyles,
} from '../document/index.ts'
import { checkLook, checkSiteStyles } from '../style/index.ts'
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
  type IslandDef,
  type RegisteredIsland,
} from './island.ts'
import { hostLimits, type EffectiveLimits, type HostLimits } from './limits.ts'

export type Plugin = Declaration & {
  blocks?: BlockDef[]
  sources?: DataSource[]
  rules?: Rule[]
  effects?: RegisteredEffect[]
  islands?: IslandDef[]
  kinds?: Record<string, KindSpec>
  settingFns?: Record<string, SettingFn>
  /** Colours and shadows a page may use like its own; each id starts with the namespace and a hyphen. A site style with the same id wins. */
  styles?: PluginStyles
  /** Looks (themes) that set this plug-in's colours and shadows. Each id starts with the namespace and a hyphen, so a plug-in that ships looks declares `styles.namespace`. A site picks one with `setLook`. */
  looks?: Look[]
  /**
   * Check rules this plug-in's own blocks may break while still as inserted, for example `{rule:'tap-target'}` for 36 px buttons. `culm check`
   * still reports such a finding, marked as allowed by the plug-in, and does not fail on it. Never a class 1 rule; `contrast` names a block and a part.
   */
  allow?: PluginAllow[]
  /**
   * Experimental. Finished script text that runs in every visitor's browser on pages with tools. Only a plug-in that runs in the
   * browser, is `in-page` and is not named like a package of the project may supply it, one per site, at most `TOOL_SCRIPT_MAX` bytes.
   */
  toolScript?: { code: string }
}

/** The site's one tool script as the registry holds it, with the path it is served at. */
export type ToolScript = {
  plugin: string
  path: '_culm/agent.js'
  integrity: string
  bytes: number
  code: string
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
  /** The name of the plug-in that registered a block. */
  pluginOf(blockId: string): string | undefined
  /** The exceptions that cover a block: its plug-in's entries for every block of it and for this one. */
  allowed(blockId: string): PluginAllow[]
  /** Each registered plug-in's name and version, in name order. */
  plugins(): { name: string; version: number }[]
}

const GUIDE_MAX = 500

export function createRegistry({
  gpu,
  packages,
  limits: given,
}: {
  gpu?: GpuOptions
  packages?: PackageEntry[]
  /** Raises the depth (12 to 32) or app-script (12,000 to 48,000 bytes) ceiling of every page built with this registry. */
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
    const code = (field as { code?: unknown } | null)?.code
    if (typeof code !== 'string' || !code)
      return refuse('its tool script needs "code", a non-empty string.')
    if (!Array.isArray(runs) || !runs.includes('browser'))
      return refuse('a tool script needs "runs" to include "browser".')
    if (trust !== 'in-page')
      return refuse('a tool script needs "trust" to be "in-page".')
    if (held.has(plugin))
      return refuse(
        'it is named like a package of the project, and a package may not supply a tool script.',
      )
    const data = new TextEncoder().encode(code)
    if (data.length > TOOL_SCRIPT_MAX)
      return refuse(
        `its tool script is ${data.length} bytes; the most is ${TOOL_SCRIPT_MAX}.`,
      )
    if (toolScript)
      return refuse(
        `a site has one tool script, and plug-in "${toolScript.plugin}" already supplies it.`,
      )
    return Object.freeze({
      plugin,
      path: '_culm/agent.js',
      integrity: integrityOf(data),
      bytes: data.length,
      code,
    })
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

  // A plug-in's looks: each passes checkLook, its id starts with the namespace, and the style ids it sets belong to that namespace.
  function stageLooks(
    p: Plugin,
    plugin: string,
    namespace: string | undefined,
  ): Map<string, Look> {
    const field: unknown = p.looks
    const add = new Map<string, Look>()
    if (field === undefined) return add
    const refuse = (why: string): never => {
      throw new Error(`Plug-in "${plugin}": ${why}`)
    }
    if (!Array.isArray(field)) return refuse('its looks must be a list.')
    if (field.length && namespace === undefined)
      return refuse('looks need styles with a namespace.')
    const prefix = `${namespace}-`
    for (const x of structuredClone(field) as unknown[]) {
      if (!isObj(x)) return refuse('a look must be an object.')
      const id = typeof x.id === 'string' ? x.id : ''
      if (!id.startsWith(prefix))
        return refuse(`the look id "${id}" must start with "${prefix}".`)
      if (looks.has(id) || add.has(id))
        throw new Error(`Duplicate look "${id}".`)
      const problems = checkLook(x as Look)
      if (problems.length) return refuse(`look "${id}": ${problems.join(' ')}`)
      const set = (x as Look).styles
      for (const s of [...(set?.colors ?? []), ...(set?.shadows ?? [])])
        if (!s.id.startsWith(prefix))
          return refuse(
            `look "${id}" sets "${s.id}", which is outside the namespace "${prefix}".`,
          )
      add.set(id, x as Look)
    }
    return add
  }

  // A plug-in's check exceptions: known rules that are not class 1, on blocks the plug-in declares.
  function stageAllow(p: Plugin, plugin: string): PluginAllow[] {
    const field: unknown = p.allow
    if (field === undefined) return []
    const refuse = (why: string): never => {
      throw new Error(`Plug-in "${plugin}": ${why}`)
    }
    if (!Array.isArray(field)) return refuse('its allow must be a list.')
    const declared = new Set((p.blocks ?? []).map(x => x.id))
    return field.map(x => {
      if (!isObj(x)) return refuse('an allow entry must be an object.')
      if (Object.keys(x).some(k => !['rule', 'block', 'part'].includes(k)))
        return refuse('an allow entry may hold only rule, block and part.')
      const { rule, block, part } = x
      if (
        typeof rule !== 'string' ||
        (block !== undefined && typeof block !== 'string') ||
        (part !== undefined && typeof part !== 'string')
      )
        return refuse("an allow entry's rule, block and part must be text.")
      if (!(CHECK_IDS as readonly string[]).includes(rule))
        return refuse(`allow names the unknown rule "${rule}".`)
      if ((CLASS_1_CHECKS as readonly string[]).includes(rule))
        return refuse(
          `allow "${rule}" is a class 1 rule, which cannot be allowed.`,
        )
      if (block !== undefined && !declared.has(block))
        return refuse(
          `allow names the block "${block}", which it does not declare.`,
        )
      if (rule === 'contrast' && (block === undefined || part === undefined))
        return refuse('allow "contrast" must name a block and a part.')
      if (part !== undefined && block === undefined)
        return refuse(`allow "${rule}" names a part, which needs a block.`)
      return {
        rule: rule as PluginAllow['rule'],
        ...(block !== undefined && { block }),
        ...(part !== undefined && { part }),
      }
    })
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
      // Stage everything first so a refused plug-in registers nothing.
      for (const [what, name, guide] of [
        ...(p.blocks ?? []).map(x => ['Block', x.id, x.guide] as const),
        ...(p.sources ?? []).map(x => ['Source', x.name, x.guide] as const),
      ])
        if (
          guide !== undefined &&
          (typeof guide !== 'string' || guide.length > GUIDE_MAX)
        )
          throw new Error(
            `${what} "${name}" has a guide that is not a string of at most ${GUIDE_MAX} characters.`,
          )
      for (const { name, fields, key } of p.sources ?? []) {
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
        (p.blocks ?? []).map(x => [x.id, x]),
      )
      const s = stage(
        'source',
        sources,
        (p.sources ?? []).map(x => [x.name, x]),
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
          }),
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
      const shipped = stageLooks(p, name, look?.namespace)
      const allow = stageAllow(p, name)
      plugins.set(name, version)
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
    styles: () => ({ colors: [...styleColors], shadows: [...styleShadows] }),
    looks: () => structuredClone([...looks.values()]),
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
