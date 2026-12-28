import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import {
  applySetting,
  checkRows,
  compilePage,
  emptySite,
  insertBlock,
  readSettings,
  validateSite,
  type Data,
  type Problem,
  type Registry,
  type SiteDocument,
} from '@culmjs/core'
import { PLAIN } from '../shared.ts'
import { loadPluginFolder } from './pluginFolder.ts'
import { loadPlugins, type Located } from './plugins.ts'

export type PluginTrial = {
  name: string
  registry: Registry
  /** One page for each look of each block. */
  doc: SiteDocument
  data: Data
  /** What a page shows, by its id. */
  block: Map<string, string>
  problems: Problem[]
  said: string
}

/** The nearest folder up from the plug-in with a `node_modules`: where the packages it imports are found. */
const homeOf = (folder: string): string => {
  for (let d = folder; ; d = dirname(d)) {
    if (existsSync(join(d, 'node_modules'))) return d
    if (d === dirname(d)) return folder
  }
}

/** Every font a tree names, wherever it stands: in a style, a run or a mark. */
const fontsIn = (v: unknown, into: Set<string>): Set<string> => {
  if (typeof v === 'object' && v !== null)
    for (const [k, x] of Object.entries(v))
      if (k === 'font' && typeof x === 'string') into.add(x)
      else fontsIn(x, into)
  return into
}

/**
 * A code plug-in tried by itself, with no site: each look of each of its blocks on an empty page, with its default settings. It runs
 * the plug-in's code, so only a person's command line may name the folder.
 */
export async function tryPlugin(
  cwd: string,
  folder: string,
): Promise<PluginTrial | { problems: Located[] }> {
  const root = resolve(cwd, folder)
  const dir = homeOf(root)
  const own = await loadPluginFolder(dir, root)
  if ('problem' in own) return { problems: [own.problem] }
  if (!own.plugin)
    return {
      problems: [
        {
          code: 'INVALID_DOCUMENT',
          message:
            "The plug-in's entry has no default export. Export the plug-in as default.",
        },
      ],
    }
  const { registry, problems } = await loadPlugins(
    dir,
    new Map([['culm.json', '{ "plugins": [] }']]),
    { states: new Map(), problems: [], key: '' },
    [root],
  )
  if (problems.length) return { problems }

  const wrong: Problem[] = []
  const sources = registry.sources()
  for (const s of sources)
    for (const p of checkRows(s, s.sample))
      wrong.push({ ...p, message: `Source "${s.name}": ${p.message}` })
  const data: Data = {
    rows: Object.fromEntries(sources.map(s => [s.name, s.sample])),
  }
  const doc = emptySite(own.name, PLAIN)
  const [first] = doc.pages
  const fonts = new Set<string>(doc.fonts)
  const block = new Map<string, string>()
  doc.pages = []
  for (const b of registry.blocks())
    for (const look of b.looks) {
      const said = `Block "${b.id}"${b.looks.length > 1 ? `, look "${look.id}",` : ''} with its default settings: `
      const say = (message: string, p?: Problem) =>
        wrong.push({
          ...(p ?? { code: 'INVALID_DOCUMENT' }),
          message: `${said}${message}`,
        })
      const n = doc.pages.length + 1
      try {
        const made = insertBlock(registry, b.id, look.id, `b${n}`)
        if (!made.ok) {
          for (const p of made.problems) say(p.message, p)
          continue
        }
        for (const [key, value] of Object.entries(
          readSettings(registry, made.root),
        )) {
          const set = applySetting(registry, made.root, key, value!)
          if (!set.ok) for (const p of set.problems) say(p.message, p)
          else if (
            !isDeepStrictEqual(readSettings(registry, set.root)[key], value)
          )
            say(
              `"${key}" starts at ${JSON.stringify(value).slice(0, 80)}, a value the setting itself does not take.`,
            )
        }
        const page = structuredClone(first!)
        page.id = `p${n}`
        page.title = b.name
        page.slug = n === 1 ? '/' : `/p${n}`
        page.root.id = `root${n}`
        page.root.children = [{ ...made.root, slot: {} }]
        // the site that uses the block adds its fonts
        doc.fonts = [...fontsIn(made.root, fonts)] as SiteDocument['fonts']
        const alone = { ...doc, pages: [{ ...page, slug: '/' }] }
        const found = validateSite(alone, registry)
        const compiled = found.length
          ? undefined
          : compilePage(alone, page.id, {
              registry,
              data,
              links: { page: slug => slug, file: src => src },
            })
        const all = compiled && !compiled.ok ? compiled.problems : found
        for (const p of all) say(p.message, p)
        if (all.length) continue
        block.set(page.id, b.id)
        doc.pages.push(page)
      } catch (e) {
        // the block's own functions run here
        say(e instanceof Error ? e.message : String(e))
      }
    }
  const asked = [...fonts].filter(f => !f.startsWith('sys:'))
  const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`
  const ids = registry.blocks().map(b => b.id)
  return {
    name: own.name,
    registry,
    doc,
    data,
    block,
    problems: wrong,
    said: `${count(ids.length, 'block')}${ids.length ? ` (${ids.join(', ')})` : ''}, ${count(registry.looks().length, 'look')}, ${count(sources.length, 'source')}. Each block was tried with its default settings.${asked.length ? ` A site that uses it needs the font${asked.length === 1 ? '' : 's'} ${asked.join(', ')}.` : ''}`,
  }
}
