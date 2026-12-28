import type { RegisteredIsland } from '../registry/index.ts'
import { integrityOf, isKept, islandFile, runsIn } from '../registry/island.ts'
import { shownOn } from '../layout/placement.ts'
import type { Node, Problem } from '../document/index.ts'
import {
  ISLANDS_INTEGRITY,
  ISLANDS_PATH,
  ISLANDS_SCRIPT,
} from '../scripts/scriptsMin.ts'
import type { Attrs, Build } from './elementsBase.ts'
import { el } from './elementsBase.ts'
import { frameCap, frameDoc, frameLook, frameScript } from './frameIsland.ts'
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
 * as JSON in `data-i-c`, the live sources it may load from in `data-i-src`, and `data-i-keep` when its module mounts over the fallback
 * (`keep`). A persistent island carries `data-n-keep` and an id of its own name, so a change of page in place moves it instead of replacing
 * it. Both modes reserve the island's height.
 *
 * An island that runs in a frame (`runsIn`) is one `<iframe sandbox="allow-scripts">` whose `srcdoc` is its document; the islands script
 * brokers its messages (`data-f` names the island, `data-f-x` is the most the frame may grow to, `data-f-c` is what `init` tells it). The
 * editor and a measured page do not run it: they draw the fallback and the reserved height. A node that runs nowhere is the fallback alone.
 */
export function islandElement(b: Build): HtmlNode {
  const { p, ctx, attrs } = b
  const def =
    typeof p.island === 'string' ? ctx.islands?.get(p.island) : undefined
  const a: Attrs = { ...attrs }
  const where = def && !def.drawn ? runsIn(def, p) : 'refused'
  const reserve = (h: number) =>
    `${attrs.style ? attrs.style + ';' : ''}min-height:${h}px`
  // the mount puts the element the product draws in at the slot; until then, and without it, the slot shows the fallback
  if (ctx.surface)
    return el(
      'div',
      {
        ...a,
        ...(def && { style: reserve(def.size.h) }),
        'data-i': p.island as string,
        'data-i-c': JSON.stringify(p.settings ?? {}),
      },
      [el('slot', { name: `i-${attrs['data-id'] as string}` }, b.kids())],
    )
  // Fails closed: only an island that runs in the page is given to the page's script, and only one that runs framed gets a frame. Validation says why for the rest.
  if (def && where === 'page') {
    a.style = reserve(def.size.h)
    if (ctx.mode === 'live') {
      a['data-i'] = def.name
      a['data-i-load'] = def.load
      a['data-i-m'] = `/${islandFile(def).path}`
      if (p.settings && Object.keys(p.settings).length)
        a['data-i-c'] = JSON.stringify(p.settings)
      if (def.sources?.length) a['data-i-src'] = def.sources.join(' ')
      if (def.keep) a['data-i-keep'] = ''
      if (isKept(def, p)) {
        a['data-n-keep'] = ''
        a.id = `i-${def.name}`
      }
    }
  } else if (def && where === 'frame') {
    if (ctx.mode === 'live' && !ctx.ids && ctx.look)
      return el('iframe', {
        ...attrs,
        sandbox: 'allow-scripts',
        srcdoc: frameDoc(def, ctx.look),
        title: def.name,
        loading: 'lazy',
        height: def.size.h,
        style: `${attrs.style ? attrs.style + ';' : ''}border:0;width:100%`,
        'data-f': def.name,
        'data-f-x': frameCap(def),
        'data-f-c': JSON.stringify({
          s: p.settings ?? {},
          l: frameLook(ctx.look),
          // an auto site: the dark tokens too, for the island to take on a dark system (read once, at start)
          ...(ctx.look.dark === 'auto' && {
            d: frameLook({ ...ctx.look, dark: 'dark' }),
          }),
        }),
      })
    a.style = reserve(def.size.h)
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

/** A framed island a page draws, with the one script of its document. */
export type FrameUse = {
  def: RegisteredIsland
  script: ReturnType<typeof frameScript>
}

/** The frames the written page draws, one for each iframe written in the order met: each carries and runs its own copy of the script. */
export function usedFrames(
  site: HtmlNode,
  islands: ReadonlyMap<string, RegisteredIsland>,
): FrameUse[] {
  const found: FrameUse[] = []
  const visit = (e: HtmlNode | string) => {
    if (typeof e === 'string') return
    const name = e.tag === 'iframe' ? e.attrs?.['data-f'] : undefined
    const def = typeof name === 'string' ? islands.get(name) : undefined
    if (def) found.push({ def, script: frameScript(def) })
    for (const c of e.children ?? []) visit(c)
  }
  visit(site)
  return found
}

/**
 * The scripts of a page with islands: the islands script (a page with only frames has it too: it holds the broker), one module file for
 * each island in the page, and the hash of the one script of each frame document, which the site policy lists.
 */
/**
 * The page's import map: each module's address with its integrity. Chrome checks the islands script's `import()` against the policy even
 * for a module the page already loaded as a tag, and a hash-only `script-src` allows a request only by the integrity it carries; the map
 * gives the `import()` that integrity. The map is inline, so its own hash is in the policy too.
 */
const importMap = (used: IslandUse[]) =>
  JSON.stringify({
    integrity: Object.fromEntries(
      used.map(u => [`/${u.file.path}`, u.file.integrity]),
    ),
  })

/** The islands with a file each: those that share one count once. */
const withFiles = (used: IslandUse[]) => [
  ...new Map(used.map(u => [u.file.path, u])).values(),
]

export const islandScripts = (
  used: IslandUse[],
  frames: FrameUse[] = [],
): PageScript[] => [
  { name: 'islands', src: `/${ISLANDS_PATH}`, integrity: ISLANDS_INTEGRITY },
  ...(used.length
    ? [
        ((map: Uint8Array): PageScript => ({
          name: 'importmap',
          integrity: integrityOf(map),
          bytes: map.length,
        }))(new TextEncoder().encode(importMap(used))),
      ]
    : []),
  ...withFiles(used).map((u): PageScript => ({
    name: `islands/${u.def.name}`,
    src: `/${u.file.path}`,
    integrity: u.file.integrity,
  })),
  // the hash of a script is listed once, however many frames carry it
  ...[...new Map(frames.map(f => [f.def.name, f])).values()].map(
    (f): PageScript => ({
      name: `frames/${f.def.name}`,
      integrity: f.script.integrity,
      bytes: f.script.bytes,
    }),
  ),
]

/** The tags that load them: the import map, each module as a module script, then the islands script. */
export const islandTags = (used: IslandUse[]): HtmlNode[] => [
  ...(used.length
    ? [
        {
          tag: 'script',
          attrs: { type: 'importmap' },
          raw: { kind: 'script' as const, content: importMap(used) },
        },
      ]
    : []),
  ...[
    ...withFiles(used).map(u => ({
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
    raw: { kind: 'script' as const, content: '' },
  })),
]

/** The files these add to the site. */
export const islandAssets = (used: IslandUse[]) => [
  { path: ISLANDS_PATH, content: ISLANDS_SCRIPT },
  ...withFiles(used).map(u => ({ path: u.file.path, content: u.def.module })),
]

const LAYOUTS = ['desktop', 'tablet', 'phone'] as const

/**
 * A persistent island is one element with one id for the whole page, so nav can move it: a second one of the name, or one in a repeating
 * node (a copy for each row), is refused. Read from the trees as the page draws them, so a use of a component counts as the parts it puts in.
 */
export function persistentProblems(
  trees: Node[],
  islands: ReadonlyMap<string, RegisteredIsland>,
): Problem[] {
  const out: Problem[] = []
  const seen = new Set<string>()
  const visit = (w: Node, repeated: boolean) => {
    if (LAYOUTS.every(l => !shownOn(w, l))) return
    const name = w.kind === 'island' ? w.props?.island : undefined
    const def = typeof name === 'string' ? islands.get(name) : undefined
    if (def && isKept(def, w.props ?? {})) {
      const why = repeated
        ? 'sits in a repeating node, which draws a copy for each row'
        : seen.has(def.name)
          ? 'is used twice on one page (a use of a component counts)'
          : undefined
      seen.add(def.name)
      if (why)
        out.push({
          code: 'INVALID_NODE',
          message: `The persistent island "${def.name}" ${why}; a page keeps one.`,
          nodeId: w.id,
          path: 'props.island',
        })
    }
    for (const c of w.children ?? [])
      visit(c, repeated || w.repeat !== undefined)
  }
  for (const t of trees) visit(t, false)
  return out
}
