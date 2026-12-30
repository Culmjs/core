import type { Problem } from '../document/index.ts'
import {
  ISLAND_MODULE_MAX,
  SURFACE_MODULE_MAX,
  SURFACE_TOOLS_MAX,
  TOOL_SCRIPT_MAX,
} from '../registry/island.ts'
import { HOST_LIMITS } from '../registry/limits.ts'
import type { Registry } from '../registry/registry.ts'

export const BUDGETS = {
  /** Live, nav, islands, pointer, tools and search together with the frame runtime and every island module the page loads or frames. A page pays for these only when it opts in. A host may raise it (`createRegistry({ limits })`). */
  appScripts: HOST_LIMITS.appScripts.from,
  /** One island module, unless it declares less. */
  islandModule: ISLAND_MODULE_MAX,
  /** The page module of `@culmjs/surface`, on a page with a surface. It is not part of `appScripts`. */
  surface: SURFACE_MODULE_MAX,
  /** The one tool script of a site; checked when its plug-in registers, so `checkBudgets` has no row for it. */
  toolScript: TOOL_SCRIPT_MAX,
  /** The script of `@culmjs/surface` that makes page tools of a surface; checked when the folder loads, so `checkBudgets` has no row for it. */
  surfaceTools: SURFACE_TOOLS_MAX,
  /** Inline shader source per page. WASM sizes are enforced at registration. */
  gpuShaderData: 16_384,
  css: 40_000,
  elements: 2_000,
  /** A host may raise it (`createRegistry({ limits })`). */
  depth: HOST_LIMITS.depth.from,
} as const

/** Where a ceiling is moved, or what lowers the figure. */
const raised = (key: keyof typeof HOST_LIMITS) =>
  `raise it with limits.${key} in culm.json (createRegistry({ limits }) for a host), ${HOST_LIMITS[key].to} at most`
const WAY: Record<string, string> = {
  css: 'raise it with limits.css in culm.json (the limits option of a compile)',
  appScripts: `it counts the scripts and island modules the page loads; ${raised('appScripts')}`,
  surface: 'use the @culmjs/surface of the same version as Culm',
  gpuShaderData: 'use fewer or shorter shaders on the page',
  elements: 'put fewer blocks or repeated rows on the page',
  depth: `nest fewer blocks, or ${raised('depth')}`,
}

/** What a site may change about the ceilings. Only the CSS ceiling is a site's to move: a number raises or lowers it, `false` removes it. */
export type Limits = { css?: number | false }

export type PageStats = {
  bytes: number
  styleBytes: number
  /** Bytes of `styleBytes` the `css` limit does not count: the skip link's rule and the cookie prompt's, which Culm adds for the visitor. */
  styleExempt?: number
  scriptBytes: {
    base: number
    states: number
    /** The picture script, on a page with a picture that waits in a block that scrolls or opens. Reported, and not part of `appScripts`. */
    pictures?: number
    timeline?: number
    gpuLoader?: number
    gpuHost?: number
    live?: number
    nav?: number
    /** The rows script, on a page whose rows follow their data in the page. Reported, and not part of `appScripts`. */
    rows?: number
    islands?: number
    /** The pointer script, on a page with a tracked container. */
    pointer?: number
    /** The list tools script, on a page with a list, clipboard, scheme or progress action. */
    tools?: number
    /** The search script, on a page with a search list. */
    search?: number
    /** The page-view beacon, on every page of a site that names Plausible or Umami. Reported, and not part of `appScripts`: a site that counts page views pays for it on every page. */
    beacon?: number
    /** The vendor loader, on every page of a site that names a vendor script. Reported, and not part of `appScripts`. */
    vendors?: number
    /** The runtime of the frame documents, once for each frame the page draws: every iframe carries its own copy. */
    frame?: number
    /** The bytes of the island modules the page loads, together. */
    modules?: number
    /** The page module of `@culmjs/surface`, once, however many surfaces the page has. It has its own ceiling and is not part of `appScripts`. */
    surface?: number
    /** The site's tool script, on a page that carries a tool table, the second one where a tool of the page needs it, and the one of a surface that offers its act. Reported, and not part of `appScripts`. */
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
  // the ceiling figure: Culm's skip link and cookie prompt are not counted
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
    live = 0,
    nav = 0,
    islands = 0,
    pointer = 0,
    tools = 0,
    search = 0,
    frame = 0,
    modules = 0,
    surface = 0,
  } = stats.scriptBytes
  const measured: [keyof typeof BUDGETS, number][] = [
    ['css', stats.styleBytes - (stats.styleExempt ?? 0)],
    [
      'appScripts',
      live + nav + islands + pointer + tools + search + frame + modules,
    ],
    ['surface', surface],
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
      message: `${key} is ${n}, the ceiling is ${ceiling(key)}: ${WAY[key]}.`,
      measured: n,
      limit: ceiling(key),
    }))
}
