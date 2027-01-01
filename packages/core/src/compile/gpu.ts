import { canonicalJson } from '../document/hash.ts'
import type { GpuMotion, Look, Node } from '../document/index.ts'
import { gpuMotion, walk } from '../document/tree.ts'
import { declPaths, declsOf } from '../document/layers.ts'
import { floating } from '../layout/placement.ts'
import { renderedFacts } from './scrollScene.ts'
import { NO, StateAnalysisLimit, StateConditions } from './stateConditions.ts'
import { moduleBytes, reviewedSnapshot } from '../registry/gpu.ts'
import { decodeBase64, sha256BytesHex } from '../registry/sha256.ts'
import type { CheckedEffect } from '../validate/gpu.ts'
import { visibleText } from '../validate/required.ts'
import { byteLength } from './budgets.ts'
import type { HtmlNode } from './html.ts'
import { knownMedia } from './links.ts'
import type { GpuCapability } from '../registry/gpu.ts'

/** Text is counted on the actual emitted element. For non-text media require
 * a confirmed file, labelled drawing, or both the icon link and its rendered glyph. */
function mediaWitness(
  el: HtmlNode,
  w: Node | undefined,
  available: ReadonlySet<string> | undefined,
) {
  if (el.tag === 'img' || el.tag === 'video')
    return knownMedia(el.attrs?.src, available)
  if (el.tag === 'svg') return visibleText(el.attrs?.['aria-label'])
  return (
    w?.kind === 'icon' &&
    el.tag === 'a' &&
    visibleText(el.attrs?.['aria-label']) &&
    el.children?.some(
      c => typeof c !== 'string' && c.tag === 'svg' && c.raw?.kind === 'icon',
    )
  )
}

/** The blocks with a blend that no layer keeps from a shader, each with the block of that shader. The host judges every frame what is drawn (`mixers` in gpuHost.ts); this says it at the build. */
function blendsThatReach(trees: readonly Node[], regions: readonly Node[]) {
  const holds = (n: Node, region: Node) => {
    let found = false
    walk(n, x => {
      found ||= x === region
    })
    return found
  }
  // the blocks written with `isolation: isolate`; a region is one
  const layer = (n: Node) =>
    regions.includes(n) ||
    n.kind === 'free' ||
    n.props?.pattern !== undefined ||
    declsOf(n.style).some(
      d => d.grain !== undefined || d.spotlight !== undefined,
    ) ||
    !!n.children?.some(c => floating(c) || floating(c, true))
  const out: {
    id: string
    path: string
    region: string
    /** a layer keeps it from every shader, in Chromium; only the first of a page is told */
    held: boolean
    /** it is a popover or a dialog, which no layer holds */
    top: boolean
  }[] = []
  for (const tree of trees) {
    const chain: Node[] = []
    walk(tree, (w, _parent, depth) => {
      chain[depth] = w
      // no shader runs in print
      const path = declPaths(w.style).find(
        ([k, d]) => d.blend !== undefined && k !== 'style.print',
      )?.[0]
      if (!path) return
      // an open popover or dialog is painted above the page, out of every layer around it
      const from = chain
        .slice(0, depth + 1)
        .findLastIndex(n => n.props?.layer !== undefined)
      const around = chain.slice(Math.max(0, from), depth)
      const region = regions.find(
        r => !around.some(n => layer(n) && !holds(n, r)),
      )
      const near = region ?? regions[0]
      if (near && (region || !out.some(b => b.held)))
        out.push({
          id: w.id,
          path: path + '.blend',
          region: near.id,
          held: !region,
          top: from === depth,
        })
    })
  }
  return out
}

/** Only HTML descendants of the emitted site can earn delivery. Structural wrappers, empty
 * text runs and a source node that drew no element are not fallback content. */
export function lowerGpu(
  site: HtmlNode,
  rendered: Map<Node, HtmlNode>,
  view: {
    trees: Node[]
    classOf: ReadonlyMap<string, string>
    scheme: Look['dark']
  },
  effects: ReadonlyMap<string, CheckedEffect>,
  /** how many elements the page has left */
  room: number,
  availableMedia?: ReadonlySet<string>,
  authority?: GpuCapability,
) {
  const { trees, classOf, scheme } = view
  const { facts } = renderedFacts(
    trees,
    trees[1],
    site,
    rendered,
    classOf,
    scheme,
    new StateConditions(),
  )
  const source = new Map([...rendered].map(([w, e]) => [e, w]))
  const owners = new Map<HtmlNode, GpuMotion>()
  function visit(
    el: HtmlNode | string,
    parent: number,
    inside: boolean,
  ): number {
    if (typeof el === 'string') return visibleText(el) ? parent : 0
    const w = source.get(el)
    const motion = w && gpuMotion(w)
    inside ||= !!motion
    // facts intersect the CSS predicates of all actual holders along this path
    // before reducing each layout/scheme to "has a reachable assignment".
    const mask =
      w && inside
        ? parent &
          facts(w).reduce(
            (bits, f, i) => (f.visible === NO ? bits : bits | (1 << i)),
            0,
          )
        : parent
    if (!mask) return 0
    if (motion) owners.set(el, motion)
    let found = inside && mediaWitness(el, w, availableMedia) ? mask : 0
    for (const child of el.children ?? []) found |= visit(child, mask, inside)
    if (found !== mask) owners.delete(el)
    return found
  }
  try {
    visit(site, -1, false) // every width and scheme
  } catch (e) {
    // No region has been marked yet. Over-complex display conditions keep the static fallback.
    if (e instanceof StateAnalysisLimit) return
    throw e
  }
  if (!owners.size) return
  const definitions: (CheckedEffect & { reviewed?: true })[] = []
  const indices = new Map<string, number>()
  const regions = []
  // Only a region of main, and of nested ones only the innermost.
  // Make this selection once; loader, host and policy all consume its result.
  const runnable = new Set<HtmlNode>()
  function select(el: HtmlNode): boolean {
    let nested = false
    for (const child of el.children ?? [])
      if (typeof child !== 'string' && select(child)) nested = true
    const m = owners.get(el)
    if (!nested && m) runnable.add(el)
    return nested || !!m
  }
  for (const strip of site.children ?? [])
    if (typeof strip !== 'string' && strip.tag === 'main') select(strip)
  const worker = runnable.size > 0
  // No runnable region: ship neither loader nor host, and mark nothing.
  // the data and the two scripts, and a canvas in each region
  if (!worker || runnable.size + 2 > room) return // keep the complete static page
  const stats = { shaderBytes: 0, wasmBytes: 0, wasmTransportBytes: 0 }
  for (const [el, m] of owners) {
    if (!runnable.has(el)) continue
    const def = effects.get(m.gpu)
    if (!def) throw new Error('Missing checked GPU definition.')
    let definition = indices.get(m.gpu)
    if (definition === undefined) {
      definition = definitions.length
      indices.set(m.gpu, definition)
      // The host appends its own main() right after this text: a trailing
      // line comment must not swallow it.
      const source = def.source.endsWith('\n') ? def.source : def.source + '\n'
      definitions.push({
        ...def,
        source,
        ...(reviewedSnapshot(authority, def) && { reviewed: true as const }),
      })
      stats.shaderBytes += byteLength(source)
      if (def.wasm) {
        stats.wasmBytes += moduleBytes(def.wasm.bytesBase64)
        stats.wasmTransportBytes += byteLength(def.wasm.bytesBase64)
      }
    }
    const owner: string = String(regions.length)
    ;(el.attrs ??= {})['data-culm-gpu'] = owner
    const settings = Object.fromEntries(
      Object.entries(def.settings).map(([k, s]) => [
        k,
        m.settings?.[k] ?? s.default,
      ]),
    )
    el.attrs['data-gpu-run'] = def.builtin ? settings.speed : 'custom'
    regions.push({
      owner,
      definition,
      // The checked worker consumes native uniform vectors. Normalize the
      // already-validated values here; authored declarations stay round-trippable.
      settings: Object.fromEntries(
        Object.entries(settings).map(([k, v]) => [
          'set_' + k,
          typeof v === 'number'
            ? [v]
            : v
                .slice(1)
                .match(/../g)!
                .map(hex => parseInt(hex, 16) / 255),
        ]),
      ),
      ...(m.poster && { poster: m.poster }),
    })
  }
  const element: HtmlNode = {
    tag: 'script',
    attrs: { type: 'application/json', id: 'culm-gpu' },
    raw: { kind: 'json', content: canonicalJson({ definitions, regions }) },
  }
  // `pixelated`: each pixel of the screen shows one of the drawing, so it changes as little as that one does; a blend of two adds its rounding
  const css =
    ':where([data-culm-gpu]){position:relative}[data-culm-gpu]{isolation:isolate}.culm-plane{position:absolute!important;inset:0;width:100%;height:100%;z-index:-999;border-radius:inherit;pointer-events:none;image-rendering:pixelated}'
  const wasmByName = new Map<
    string,
    { name: string; sha256: string; bytes: number; transportBytes: number }
  >()
  for (const el of runnable) {
    const gpuName = owners.get(el)?.gpu
    const def = gpuName ? effects.get(gpuName) : undefined
    if (def?.wasm && !wasmByName.has(def.name)) {
      wasmByName.set(def.name, {
        name: def.name,
        sha256: sha256BytesHex(decodeBase64(def.wasm.bytesBase64)),
        bytes: moduleBytes(def.wasm.bytesBase64),
        transportBytes: byteLength(def.wasm.bytesBase64),
      })
    }
  }
  const wasmModules = [...wasmByName.values()]
  return {
    element,
    stats,
    worker,
    css,
    usesWasm: wasmModules.length > 0,
    wasmModules,
    blends: blendsThatReach(
      trees,
      [...runnable].flatMap(el => source.get(el) ?? []),
    ),
  }
}
