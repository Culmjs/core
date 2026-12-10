import type { Problem } from '../document/index.ts'
import { ISLAND_MODULE_MAX, TOOL_SCRIPT_MAX } from '../registry/island.ts'
import { HOST_LIMITS } from '../registry/limits.ts'
import type { Registry } from '../registry/registry.ts'

export const BUDGETS = {
  /** Base, states, timeline and the GPU loader and host. 20,000 until 0.0.1-beta.3, 20,112 then (the loop), and 20,673 in 0.0.1-beta.4 (a split keeps its kerning: the timeline grew by 323, to 20,443; then 42 more so that a refused split still plays: the timeline grew by 55 in all, 7,658 to 7,713; then 45 more so that its moves add to the text's own filter, rotate and scale: 7,713 to 7,758; then 11 more so that an inline text whose split is refused stays still: 7,758 to 7,769; then 132 more so that its fade keeps the text's own opacity and a state that starts it out of view leaves it unmoved: 7,769 to 7,901), so the largest page is 20,673 bytes, at the ceiling. */
  sharedScripts: 20_673,
  /** Live, nav, islands, pointer and tools together with the frame runtime and every island module the page loads or frames. A page pays for these only when it opts in. A host may raise it (`createRegistry({ limits })`). */
  appScripts: HOST_LIMITS.appScripts.from,
  liveScript: 6_000,
  navScript: 2_500,
  islandsScript: 3_500,
  /** The pointer script (`track`), on a page with a tracked container. */
  pointerScript: 1_500,
  /** The list tools script (`copy`, `progress`, `filter`, `more`, `turn`, `scheme`), on a page that uses one. */
  toolsScript: 4_500,
  /** One island module, unless it declares less. */
  islandModule: ISLAND_MODULE_MAX,
  /** The one tool script of a site; checked when its plug-in registers, so `checkBudgets` has no row for it. */
  toolScript: TOOL_SCRIPT_MAX,
  baseScript: 10_000,
  statesScript: 6_193,
  timelineScript: 8_192,
  gpuHostScript: 9_513,
  /** Inline shader source per page. WASM sizes are enforced at registration. */
  gpuShaderData: 16_384,
  css: 16_000,
  elements: 2_000,
  /** A host may raise it (`createRegistry({ limits })`). */
  depth: HOST_LIMITS.depth.from,
} as const

/** What a site may change about the ceilings. Only the CSS ceiling is a site's to move: a number raises or lowers it, `false` removes it. */
export type Limits = { css?: number | false }

export type PageStats = {
  bytes: number
  styleBytes: number
  scriptBytes: {
    base: number
    states: number
    timeline?: number
    gpuLoader?: number
    gpuHost?: number
    live?: number
    nav?: number
    islands?: number
    /** The pointer script, on a page with a tracked container. */
    pointer?: number
    /** The list tools script, on a page with a list, clipboard, scheme or progress action. */
    tools?: number
    /** The runtime of the frame documents, once for each frame the page draws: every iframe carries its own copy. */
    frame?: number
    /** The bytes of the island modules the page loads, together. */
    modules?: number
    /** The site's tool script, on a page that carries a tool table. Reported, and not part of `appScripts`. */
    tool?: number
    /** The scripts a host adds, together. Reported, and not part of `appScripts`: the host sets its own ceiling. */
    host?: number
  }
  /** The tool table's JSON as written, on a page that carries one. */
  toolTableBytes?: number
  /** Inert data, once per used definition. The two module counts describe the same bytes. */
  gpuData?: {
    shaderBytes: number
    wasmBytes: number
    wasmTransportBytes: number
  }
  elements: number
  depth: number
}

const encoder = new TextEncoder()
/** UTF-8 bytes; core has no Buffer. */
export const byteLength = (s: string): number => encoder.encode(s).length

/**
 * One problem per ceiling passed, path = the key in BUDGETS, with the `measured` figure and the `limit` it passed. Exactly at a ceiling
 * passes. `limits` is the site's (the CSS ceiling); `registry` holds the host's depth and app-script ceilings.
 */
export function checkBudgets(
  stats: PageStats,
  limits?: Limits,
  registry?: Pick<Registry, 'limits'>,
): Problem[] {
  const {
    base,
    states,
    timeline = 0,
    gpuLoader = 0,
    gpuHost = 0,
    live = 0,
    nav = 0,
    islands = 0,
    pointer = 0,
    tools = 0,
    frame = 0,
    modules = 0,
  } = stats.scriptBytes
  const measured: [keyof typeof BUDGETS, number][] = [
    ['css', stats.styleBytes],
    ['baseScript', base],
    ['statesScript', states],
    ['timelineScript', timeline],
    ['gpuHostScript', gpuHost],
    ['liveScript', live],
    ['navScript', nav],
    ['islandsScript', islands],
    ['pointerScript', pointer],
    ['toolsScript', tools],
    ['sharedScripts', base + states + timeline + gpuLoader + gpuHost],
    ['appScripts', live + nav + islands + pointer + tools + frame + modules],
    ['gpuShaderData', stats.gpuData?.shaderBytes ?? 0],
    ['elements', stats.elements],
    ['depth', stats.depth],
  ]
  const ceiling = (key: keyof typeof BUDGETS): number =>
    key === 'css' && limits?.css !== undefined
      ? limits.css === false
        ? Infinity
        : Number.isFinite(limits.css)
          ? limits.css
          : BUDGETS.css
      : (key === 'depth' || key === 'appScripts') && registry
        ? registry.limits[key]
        : BUDGETS[key]
  return measured
    .filter(([key, n]) => n > ceiling(key))
    .map(([key, n]) => ({
      code: 'RESOURCE_LIMIT_EXCEEDED',
      path: key,
      message: `${key} is ${n}, the ceiling is ${ceiling(key)}`,
      measured: n,
      limit: ceiling(key),
    }))
}
