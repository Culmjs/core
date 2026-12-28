import type { Problem, TreeRef } from '@culmjs/core'
import type { JsonPath, Place } from './jsonc.ts'
import type { ShaderFiles } from './shaders.ts'
import { writtenAt, type Long } from './short.ts'

export type Origin = {
  file: string
  path: JsonPath
  form: 'node' | 'short' | 'in-short' | 'use' | 'in-piece'
  /** For a part a block brought in, which no file of the site holds: the block, and the plug-in it is from. */
  block?: string
  /** the id is in the file */
  written: boolean
  /** The places the file spells short, each with its long form. */
  short?: Long['short']
  /** The node is in a file of an approved package: which one, and the version approved. */
  package?: { name: string; version: string }
}
type Spot = { file: string; line: number; column: number }
export type SourceMap = {
  origin(tree: TreeRef, id: string): Origin | undefined
  locate(tree: TreeRef, id: string, field?: string): Spot | undefined
  /** `tree` is the tree the problem was found in, where the caller knows it: two pieces may each hold a part of one id. */
  locateProblem<P extends Problem>(
    p: P,
    tree?: TreeRef,
    /** For an id used more than twice: which of its refusals in this tree this is, from 0. */
    nth?: number,
  ): P & Partial<Omit<Spot, never>>
  pageFile(pageId: string): string | undefined
  pieceFile(componentId: string): string | undefined
  /** `shop/price-table` for the piece file of that component of a package, undefined for any other file. */
  packageRef(file: string): string | undefined
}

export const treeKey = (t: TreeRef): string =>
  typeof t === 'string'
    ? t
    : 'page' in t
      ? `page:${t.page}`
      : `component:${t.component}`

const steps = (dotted: string): JsonPath =>
  dotted.split('.').map(s => (/^\d+$/.test(s) ? +s : s))
const SITE_KEYS = [
  'name',
  'look',
  'fonts',
  'styles',
  'languages',
  'centreMaxWidth',
  'customEffects',
  'backends',
  'origins',
  'values',
  'liveSources',
  'grants',
  'agents',
  'navigation',
  'cache',
  'dnsPrefetch',
  'hideEmails',
  'print',
  'url',
  'redirects',
]

/** What the loader recorded, as the lookups of {@link SourceMap}. `at` finds a place in a parsed file. */
export type Recorded = {
  origins: Map<string, Origin>
  /** node id -> its trees; document trees come before components */
  trees: Map<string, TreeRef[]>
  /** page id -> file, in the order of the pages list */
  pages: Map<string, string>
  pieces: Map<string, string>
  /** piece file of a package component -> how a `use` names it */
  refs?: Map<string, string>
  shaders?: ShaderFiles[]
  /** Every node of a tree that was written with one id, in order: `origins` holds the last. */
  uses?: Map<string, Origin[]>
  at(file: string, path: JsonPath): Place | undefined
}

export function makeSourceMap(r: Recorded): SourceMap {
  const origin = (tree: TreeRef, id: string) =>
    r.origins.get(`${treeKey(tree)}|${id}`)
  // The nearest place that exists: a path the file lacks falls back to its parent.
  const spot = (file: string, path: JsonPath): Spot => {
    // a Markdown page knows the places of its blocks, not of every step to them
    let known = path.length
    while (known && !r.at(file, path.slice(0, known))) known--
    let done = path.slice(0, known)
    let p = r.at(file, done)
    for (let i = known, n = 1; i + n <= path.length;) {
      // a key may hold a dot itself, such as `<use>.<part>`
      const step = n === 1 ? path[i]! : path.slice(i, i + n).join('.')
      const next = r.at(file, [...done, step])
      if (next) {
        p = next
        done = [...done, step]
        i += n
        n = 1
      } else n++
    }
    return { file, line: p?.line ?? 1, column: p?.column ?? 1 }
  }
  // A part of an instance (`visit1.line`) has no entry of its own: the outermost instance is where it comes from.
  const find = (tree: TreeRef, id: string) => {
    const own = origin(tree, id)
    if (own) return { o: own, exact: true }
    const segs = id.split('.')
    for (let k = 1; k < segs.length; k++) {
      const o = origin(tree, segs.slice(0, k).join('.'))
      if (o?.form === 'use') return { o, exact: false }
    }
    return undefined
  }
  const locate: SourceMap['locate'] = (tree, id, field) => {
    const hit = find(tree, id)
    if (!hit) return undefined
    const { o, exact } = hit
    if (!exact || o.form === 'in-short' || !field) return spot(o.file, o.path)
    return spot(o.file, [
      ...o.path,
      ...(o.form === 'short'
        ? [field]
        : // a use writes its values beside `use`, not in `set`
          writtenAt(
            o.short,
            steps(o.form === 'use' ? field.replace(/^set\./, '') : field),
          )),
    ])
  }
  // Ids are expected unique across header, footer and pages, though duplicates are preserved to avoid clobbering.
  const treesOf = (id: string): TreeRef[] => {
    const segs = id.split('.')
    for (let k = segs.length; k >= 1; k--) {
      const list = r.trees.get(segs.slice(0, k).join('.'))
      if (list?.length) return list
    }
    return []
  }
  const hintedTree = (
    path?: string,
  ): { tree: TreeRef; rest?: string } | undefined => {
    if (!path) return undefined
    const segs = path.split('.')
    if (segs[0] === 'header' || segs[0] === 'footer')
      return { tree: segs[0], rest: segs.slice(1).join('.') || undefined }
    if (segs[0] === 'pages' && segs[1] !== undefined) {
      const pageId = /^\d+$/.test(segs[1])
        ? [...r.pages.keys()][+segs[1]]
        : segs[1]
      if (pageId)
        return {
          tree: { page: pageId },
          rest: segs.slice(2).join('.') || undefined,
        }
    }
    return undefined
  }
  return {
    origin,
    locate,
    pageFile: id => r.pages.get(id),
    pieceFile: id => r.pieces.get(id),
    packageRef: file => r.refs?.get(file),
    locateProblem(p, owner, nth) {
      if (p.nodeId !== undefined) {
        const candidates = treesOf(p.nodeId)
        const hint = owner ? { tree: owner, rest: p.path } : hintedTree(p.path)
        // a component's settings and looks are beside its tree in the piece file
        const own = /^(props|variants)\.(\d.*)$/.exec(p.path ?? '')
        if (own && owner && typeof owner !== 'string' && 'component' in owner) {
          const file = r.pieces.get(owner.component)
          if (file)
            return {
              ...p,
              ...spot(file, [
                own[1] === 'props' ? 'settings' : 'variants',
                ...steps(own[2]!),
              ]),
            }
        }
        const tree =
          (hint && candidates.find(c => treeKey(c) === treeKey(hint.tree))) ??
          candidates[0]
        const rawField =
          hint &&
          tree === candidates.find(c => treeKey(c) === treeKey(hint?.tree))
            ? hint.rest
            : p.path
        const where =
          tree &&
          locate(
            tree,
            p.nodeId,
            rawField?.startsWith('parts.') ? undefined : rawField,
          )
        if (!where) return p
        // two nodes with one id: the problem is at the second, and says where the first is
        if (p.path === 'id' && tree && / is already used /.test(p.message)) {
          // in the order validation reads them; a component's ids are its own
          const order = [
            'header',
            'footer',
            ...[...r.pages.keys()].map(k => `page:${k}`),
          ]
          const key = treeKey(tree)
          const firstTree = order.includes(key)
            ? order.find(k => r.uses?.has(`${k}|${p.nodeId}`))
            : key
          const here = r.uses?.get(`${key}|${p.nodeId}`) ?? []
          const first = r.uses?.get(`${firstTree}|${p.nodeId}`)?.[0]
          const it = here[(nth ?? 0) + (firstTree === key ? 1 : 0)]
          if (first && it) {
            const at = spot(first.file, first.path)
            return {
              ...p,
              ...spot(it.file, it.path),
              message: `${p.message} The first is at ${at.file}:${at.line}.`,
            }
          }
        }
        const block = tree && origin(tree, p.nodeId)?.block
        return {
          ...p,
          ...where,
          ...(block ? { message: `In ${block}: ${p.message}` } : {}),
        }
      }
      const segs = p.path?.split('.') ?? []
      if (segs[0] === 'customEffects' && segs[1] !== undefined) {
        const origin = r.shaders?.[Number(segs[1])]
        if (origin) {
          if (segs[2] === 'source')
            return {
              ...p,
              file: origin.source,
              line: p.shaderLine ?? 1,
              column: 1,
            }
          return { ...p, ...spot(origin.descriptor, segs.slice(2)) }
        }
      }
      // a text style the file does not write breaks the range the file sets
      if (
        p.rule === 'textRange' &&
        segs[1] === 'text' &&
        !r.at('site.json', ['styles', 'text'])
      )
        return {
          ...p,
          path: 'styles.textRange',
          ...spot('site.json', ['styles', 'textRange']),
        }
      if (SITE_KEYS.includes(segs[0] ?? ''))
        return {
          ...p,
          ...spot(
            'site.json',
            // an old address is one key, whatever dots it has
            segs[0] === 'redirects' && segs.length > 1
              ? ['redirects', p.path!.slice('redirects.'.length)]
              : steps(p.path!),
          ),
        }
      // the feed is asked for in culm.json
      if (segs[0] === 'features') return { ...p, ...spot('culm.json', segs) }
      if (segs[0] === 'pages' && segs[1] !== undefined) {
        const file = /^\d+$/.test(segs[1])
          ? [...r.pages.values()][+segs[1]]
          : r.pages.get(segs[1])
        if (file)
          return {
            ...p,
            ...spot(
              file,
              steps(segs.slice(2).join('.')).filter(s => s !== ''),
            ),
          }
      }
      return p
    },
  }
}
