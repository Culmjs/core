import { chromeRoots } from '../document/languages.ts'
import { canonicalJson, sha256 } from '../document/hash.ts'
import type { Node, SiteDocument } from '../document/index.ts'
import { motionsOf } from '../document/tree.ts'
import type { Data } from '../data/query.ts'
import type { GpuEffectDef, Registry } from '../registry/index.ts'
import { SCRIPTS_DIGEST } from '../scripts/scriptsMin.ts'
import { decodeBase64, sha256BytesHex } from '../registry/sha256.ts'

function collectUsedGpu(doc: SiteDocument): {
  active: boolean
  names: Set<string>
} {
  const names = new Set<string>()
  let active = (doc.customEffects?.length ?? 0) > 0
  const seen = new Set<unknown>()
  function walk(node: Node | undefined) {
    if (!node || typeof node !== 'object' || seen.has(node)) return
    seen.add(node)
    for (const m of motionsOf(node))
      if ('gpu' in m && typeof m.gpu === 'string') {
        active = true
        names.add(m.gpu)
      }
    if (Array.isArray(node.children)) for (const c of node.children) walk(c)
  }
  for (const p of doc.pages ?? []) walk(p?.root)
  chromeRoots(doc).forEach(walk)
  for (const c of Object.values(doc.components ?? {})) walk(c?.root)
  return { active, names }
}

function gpuIdentity(doc: SiteDocument, registry: Registry) {
  const cap = registry.gpu
  if (!cap?.enabled) return undefined
  const { active, names } = collectUsedGpu(doc)
  if (!active) return undefined
  const registered = registry
    .effects()
    .filter((e): e is GpuEffectDef => e.tier === 3 && names.has(e.name))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map(e => {
      let modHash: string | null = null
      if (e.wasm) {
        try {
          modHash = sha256BytesHex(decodeBase64(e.wasm.bytesBase64))
        } catch {
          modHash = null
        }
      }
      return [e.name, modHash, cap.isReviewed(e)]
    })
  const custom = [...(doc.customEffects ?? [])]
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map(c => [c.name, cap.isReviewed(c)])
  return [registered, custom]
}

/**
 * Every island the document draws, whole (its module text included), by name: a changed module is another build. Undefined when the site draws none.
 * An island is named by a node, by an instance's `overrides`, or by a component's variant patches; those are all the ways a document can name one.
 */
function islandIdentity(doc: SiteDocument, registry: Registry) {
  const names = new Set<string>()
  const seen = new Set<unknown>()
  const named = (o: { props?: Record<string, unknown> } | undefined) => {
    if (typeof o?.props?.island === 'string') names.add(o.props.island)
  }
  function walk(node: Node | undefined) {
    if (!node || typeof node !== 'object' || seen.has(node)) return
    seen.add(node)
    if (node.kind === 'island') named(node)
    if (node.kind === 'instance')
      for (const o of Object.values(node.overrides ?? {})) named(o)
    if (Array.isArray(node.children)) for (const c of node.children) walk(c)
  }
  for (const p of doc.pages ?? []) walk(p?.root)
  chromeRoots(doc).forEach(walk)
  for (const c of Object.values(doc.components ?? {})) {
    walk(c?.root)
    for (const v of c?.variants ?? [])
      for (const o of Object.values(v?.patch ?? {})) named(o)
  }
  const used = registry
    .islands()
    .filter(i => names.has(i.name))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  return used.length ? used : undefined
}

/** The framework version; a test holds it equal to the version in package.json. */
export const FRAMEWORK_VERSION = '0.0.1-beta.10'

/**
 * One SHA-256 (lower-case hex) over the document, the rows and values, the framework version, the digest of the shipped scripts, every plug-in's name and version in name order, and the
 * font and asset files passed (sorted by path, then by hash, so the same set of pairs in any order is the same build). Pass the same rows the compiler
 * gets: they are hashed as given, so the same rows in another order are another build.
 *
 * What is hashed is the JSON form of the rows and values (`canonicalJson`), not the values themselves, so a value JSON cannot represent does not tell
 * two builds apart: a function or `undefined` in an object is left out, a `Date` is its ISO text, a `Map` or a `Set` is `{}`, and `values: null` is the
 * same as no `values`. Rows are the caller's and are not checked. A value that cannot be written as JSON at all (a cycle, a BigInt, nesting thousands
 * deep) rejects with an Error.
 */
export async function buildIdentity(
  doc: SiteDocument,
  data: Data,
  registry: Registry,
  files?: readonly { path: string; sha256: string }[],
  scriptsDigest: string = SCRIPTS_DIGEST,
  /** compile options from outside the document that change what is served (a folder's `analytics` and `head`); none or empty keeps the identity */
  options?: object,
): Promise<string> {
  const plugins = registry.plugins().map(p => [p.name, p.version])
  const sorted = files
    ?.map(f => [f.path, f.sha256])
    .sort(([a, x], [b, y]) =>
      a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0,
    )
  const gpu = gpuIdentity(doc, registry)
  const islands = islandIdentity(doc, registry)
  // a changed tool script at the same plug-in version is another build; a site without tools keeps its identity
  const tool = doc.agents?.tools === true ? registry.toolScript() : undefined
  let text: string
  try {
    const opts =
      options && canonicalJson(options) !== '{}' ? options : undefined
    text = canonicalJson([
      doc,
      data.rows,
      data.values ?? null,
      FRAMEWORK_VERSION,
      scriptsDigest,
      plugins,
      sorted ?? null,
      ...(gpu ? [gpu] : []),
      ...(islands ? [['islands', islands]] : []),
      ...(tool
        ? [
            [
              'toolScript',
              tool.plugin,
              tool.integrity,
              ...(tool.more ? [tool.more.integrity] : []),
            ],
          ]
        : []),
      ...(opts ? [['options', opts]] : []),
    ])
  } catch {
    throw new Error(
      'The build identity cannot be hashed: the document, rows or values cannot be written as JSON.',
    )
  }
  return sha256(text)
}
