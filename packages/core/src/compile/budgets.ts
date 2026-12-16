import type { Problem } from '../document/index.ts'
import { ISLAND_MODULE_MAX, TOOL_SCRIPT_MAX } from '../registry/island.ts'
import { HOST_LIMITS } from '../registry/limits.ts'
import type { Registry } from '../registry/registry.ts'

export const BUDGETS = {
  /** Base, states, timeline and the GPU loader and host. 20,000 until 0.0.1-beta.3, 20,112 then (the loop), and 20,427 in 0.0.1-beta.4 (a split keeps its kerning: the timeline grew by 320, 7,335 to 7,655), so the largest page was 20,427 bytes, at the ceiling. 0.0.1-beta.9: 20,427 to 21,097 (R03 one state write, tab keys, roving tabindex with a tab stop always, modified keys left to the browser; owner ruling 2026-12-13), then 21,097 to 21,760 (audit hardening of statesHost: prototype form calls, file: goTo guard, visible/enabled tab stops, Shift modifier, Escape stopPropagation and invoking-toggle focus, focusout containment): the states script grew from 2,348 to 3,011, so the largest page is 21,760 bytes, at the ceiling; then 21,760 to 21,853 (owner ruling 2026-12-14: a selected tab in a hidden tab list keeps the tab stop, and a hidden tab stop at load hands it to a visible tab): the states script grew from 2,991 to 3,104, so the largest page is 21,853 bytes, at the ceiling; then 21,853 to 21,871 (0.0.1-beta.10: a submit trigger that changes a state lets a form with an address post): the states script grew from 3,104 to 3,122, so the largest page is 21,871 bytes, at the ceiling. */
  sharedScripts: 21_871,
  /** Live, nav, islands, pointer and tools together with the frame runtime and every island module the page loads or frames. A page pays for these only when it opts in. A host may raise it (`createRegistry({ limits })`). */
  appScripts: HOST_LIMITS.appScripts.from,
  liveScript: 6_000,
  navScript: 2_500,
  islandsScript: 3_500,
  /** The pointer script (`track`), on a page with a tracked container. */
  pointerScript: 1_500,
  /** The page-view beacon (`_culm/beacon.js`), on every page of a site that names Plausible or Umami. A reported row of its own, outside `appScripts` and `sharedScripts`; its ceiling is its measured size, with no slack. */
  beaconScript: 746,
  /** The list tools script (`copy`, `progress`, `filter`, `more`, `turn`, `scheme`), on a page that uses one. */
  toolsScript: 4_500,
  /** One island module, unless it declares less. */
  islandModule: ISLAND_MODULE_MAX,
  /** The one tool script of a site; checked when its plug-in registers, so `checkBudgets` has no row for it. */
  toolScript: TOOL_SCRIPT_MAX,
  baseScript: 10_000,
  statesScript: 6_193,
  /** The vendor loader (`_culm/vendors.js`), on every page of a site that names GA4, Tag Manager, Meta Pixel, Fathom or Cloudflare. A reported row of its own, outside `appScripts` and `sharedScripts`; its ceiling is its measured size, with no slack. */
  vendorsScript: 2_230,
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
  /** Bytes of `styleBytes` the `css` limit does not count: the skip link's rule and the cookie prompt's, which Culm adds for the visitor. */
  styleExempt?: number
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
    /** The page-view beacon, on every page of a site that names Plausible or Umami. Reported with its own ceiling, and not part of `appScripts`: a site that counts page views pays for it on every page. */
    beacon?: number
    /** The vendor loader, on every page of a site that names a vendor script. Reported with its own ceiling, and not part of `appScripts`. */
    vendors?: number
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
    beacon = 0,
    vendors = 0,
    frame = 0,
    modules = 0,
  } = stats.scriptBytes
  const measured: [keyof typeof BUDGETS, number][] = [
    ['css', stats.styleBytes - (stats.styleExempt ?? 0)],
    ['baseScript', base],
    ['statesScript', states],
    ['timelineScript', timeline],
    ['gpuHostScript', gpuHost],
    ['liveScript', live],
    ['navScript', nav],
    ['islandsScript', islands],
    ['pointerScript', pointer],
    ['toolsScript', tools],
    ['beaconScript', beacon],
    ['vendorsScript', vendors],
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
