import type { RegisteredIsland } from '../registry/index.ts'
import { islandFile } from '../registry/island.ts'
import {
  ISLANDS_INTEGRITY,
  ISLANDS_PATH,
  ISLANDS_SCRIPT,
} from '../scripts/scriptsMin.ts'
import type { Attrs, Build } from './elementsBase.ts'
import { el } from './elementsBase.ts'
import type { PageScript } from './gpuPolicy.ts'
import type { HtmlNode } from './html.ts'

/** An island a page draws, with the file its module is served as. */
export type IslandUse = {
  def: RegisteredIsland
  file: ReturnType<typeof islandFile>
}

/**
 * The element of an island node: its children are the fallback the page shows until the module mounts, and again if it fails. A published
 * page writes what the islands script reads: `data-i` (the name), `data-i-load` (when to mount), `data-i-m` (the module's file), the settings
 * as JSON in `data-i-c`, the live sources it may load from in `data-i-src`. A persistent island carries `data-n-keep` and an id of its own
 * name, so a change of page in place moves it instead of replacing it. Both modes reserve the island's height.
 */
export function islandElement(b: Build): HtmlNode {
  const { p, ctx, attrs } = b
  const def =
    typeof p.island === 'string' ? ctx.islands?.get(p.island) : undefined
  const a: Attrs = { ...attrs }
  // Fails closed: only an island of an in-page plug-in, not asked to run framed, is given to the page's script. Validation says why for the rest.
  if (def?.trust === 'in-page' && p.run !== 'framed') {
    a.style = `${attrs.style ? attrs.style + ';' : ''}min-height:${def.size.h}px`
    if (ctx.mode === 'live') {
      a['data-i'] = def.name
      a['data-i-load'] = def.load
      a['data-i-m'] = `/${islandFile(def).path}`
      if (p.settings && Object.keys(p.settings).length)
        a['data-i-c'] = JSON.stringify(p.settings)
      if (def.sources?.length) a['data-i-src'] = def.sources.join(' ')
      if (def.persistent) {
        a['data-n-keep'] = ''
        a.id = `i-${def.name}`
      }
    }
  }
  return el('div', a, b.kids())
}

/** The islands the written page draws (a node that is not drawn adds none), once each, in the order met. */
export function usedIslands(
  site: HtmlNode,
  islands: ReadonlyMap<string, RegisteredIsland>,
): IslandUse[] {
  const found = new Map<string, IslandUse>()
  const visit = (e: HtmlNode | string) => {
    if (typeof e === 'string') return
    const name = e.attrs?.['data-i']
    const def = typeof name === 'string' ? islands.get(name) : undefined
    if (def && !found.has(def.name))
      found.set(def.name, { def, file: islandFile(def) })
    for (const c of e.children ?? []) visit(c)
  }
  visit(site)
  return [...found.values()]
}

/** The script files of a page with islands: the islands script and one module file for each island. */
export const islandScripts = (used: IslandUse[]): PageScript[] => [
  { name: 'islands', src: `/${ISLANDS_PATH}`, integrity: ISLANDS_INTEGRITY },
  ...used.map((u): PageScript => ({
    name: `islands/${u.def.name}`,
    src: `/${u.file.path}`,
    integrity: u.file.integrity,
  })),
]

/** The tags that load them: each module as a module script first (it is what lets the policy allow the script's own `import()`), then the islands script. */
export const islandTags = (used: IslandUse[]): HtmlNode[] =>
  [
    ...used.map(u => ({
      type: 'module' as const,
      src: `/${u.file.path}`,
      integrity: u.file.integrity,
    })),
    {
      type: undefined,
      src: `/${ISLANDS_PATH}`,
      integrity: ISLANDS_INTEGRITY,
    },
  ].map(({ type, ...a }) => ({
    tag: 'script',
    attrs: { ...(type ? { type } : { defer: true }), ...a },
    raw: { kind: 'script', content: '' },
  }))

/** The files these add to the site. */
export const islandAssets = (used: IslandUse[]) => [
  { path: ISLANDS_PATH, content: ISLANDS_SCRIPT },
  ...used.map(u => ({ path: u.file.path, content: u.def.module })),
]
