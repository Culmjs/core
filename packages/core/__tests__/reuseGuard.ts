import { sectionsNamed } from '../src/document/sections.ts'
import { drawsPages, TOLD } from '../src/compile/reuse.ts'
import type { KeptPage, PageReuse } from '../src/index.ts'

/** What the key of a page holds of the registry (compile/reuse.ts), and the same by one name. */
const REGISTRY = new Set<PropertyKey>([
  'plugins',
  'kinds',
  'sources',
  'source',
  'effects',
  'effect',
  'islands',
  'island',
  'styles',
  'toolScript',
  'limits',
  'gpu',
])

/**
 * Compiles every page with what its key leaves out taken away: the blocks and the row of every other page, its title and all else it says of itself when the page has nothing that draws it, the rows of a source it does
 * not name, a source's sample, what else the registry answers, and whether another page has a part that nothing in the key names. A read of one throws, so the page fails, and is in `reads`.
 *
 * A failure here means that a kept page would go stale after an edit. Put what is read into the key in `pageKeys`, as an answer where the
 * whole would compile every page, and add the edit to `EDITS` in `compile/reuse.spec.ts`.
 *
 * It sees what `compileOne` (compile/site.ts) is given. It cannot see a fact of the site that `compileSite` works out itself and hands to
 * `compileOne` as a new argument, so none may be added there without its place in the key.
 */
export function guarded(): PageReuse & { reads: string[]; pages: number } {
  const reads: string[] = []
  const no = (what: string): never => {
    reads.push(what)
    throw new Error(`${what} is read and is not in the key of the page`)
  }
  const kept: KeptPage[] = []
  return {
    salt: '',
    reads,
    get pages() {
      return kept.length
    },
    get: () => undefined,
    set: (_, page) => void kept.push(page),
    watch(page, doc, options, others) {
      const named = JSON.stringify([
        page,
        doc.header,
        doc.footer,
        doc.components,
      ])
      const draws = drawsPages(
        JSON.stringify([
          page,
          doc.header,
          doc.footer,
          doc.components,
          doc.languages,
        ]),
      )
      const pages = doc.pages.map(p =>
        p === page
          ? p
          : new Proxy(p, {
              get(_, k) {
                // pages made from rows share one tree
                if (k === 'root' && p.root === page.root) return p.root
                if (k === 'root') no(`"${page.id}": the blocks of "${p.id}"`)
                if (k === 'row') no(`"${page.id}": the row of "${p.id}"`)
                if (!draws && !(TOLD as readonly PropertyKey[]).includes(k))
                  no(`"${page.id}": the ${String(k)} of "${p.id}"`)
                return Reflect.get(p, k) as unknown
              },
            }),
      )
      const given = options.data?.rows ?? {}
      const rows = Object.defineProperties(
        {},
        Object.fromEntries(
          Object.entries(given).map(([name, list]) => [
            name,
            {
              enumerable: true,
              get: () =>
                named.includes(JSON.stringify(name))
                  ? list
                  : no(`"${page.id}": the rows of "${name}"`),
            },
          ]),
        ),
      )
      const unsampled = <T extends object | undefined>(s: T): T =>
        s &&
        Object.defineProperty({ ...s }, 'sample', {
          enumerable: true,
          get: () => no(`"${page.id}": the sample of a source`),
        })
      const registry = new Proxy(options.registry, {
        get(r, k) {
          if (!REGISTRY.has(k)) no(`"${page.id}": registry.${String(k)}`)
          if (k === 'source') return (n: string) => unsampled(r.source(n))
          if (k === 'sources') return () => r.sources().map(unsampled)
          return Reflect.get(r, k) as unknown
        },
      })
      const asks = sectionsNamed(
        [page.root, { ...doc, pages: [] }, given, options.data?.values],
        doc.pages,
      )
      return [
        { ...doc, pages },
        {
          ...options,
          registry,
          ...(options.data && { data: { ...options.data, rows } }),
        },
        {
          // each answer the key holds, by name: a new one has to be put in the key, then here
          ...Object.fromEntries(
            Object.keys(others)
              .filter(k => !['asked', 'states', 'partAt'].includes(k))
              .map(k => [k, no(`"${page.id}": "${k}" of the other pages`)]),
          ),
          asked: others.asked,
          // the key holds every field of it
          states: others.states,
          partAt: (slug, id) =>
            slug === page.slug || asks.get(slug)?.has(id)
              ? others.partAt(slug, id)
              : no(`"${page.id}": whether "${slug}" has "${id}"`),
        },
      ]
    },
  }
}
