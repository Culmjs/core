import {
  find,
  isRequired,
  type Node,
  type Problem,
  type SiteDocument,
} from '@culmjs/core'
import type { Allow } from '@culmjs/core/ops'

const veto = (message: string, rule: string, more: Partial<Problem> = {}) =>
  ({ code: 'POLICY_VIOLATION', message, rule, ...more }) as Problem

/** JSON with the keys of every object in order, so two equal values give equal text. */
const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, x) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(
          Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : x,
  )

const SECRET_MESSAGE =
  "Marking a value as a secret, or changing where it is sent, is a person's change to the project."

/** The secret bindings of a list of values, as `name -> backend`, in a fixed order: the part of a value only a person decides. */
const secrets = (values: unknown): string =>
  stable(
    (Array.isArray(values) ? values : [])
      .filter(
        (v): v is { name: unknown; secret: unknown } =>
          typeof v === 'object' && v !== null && 'secret' in v && !!v.secret,
      )
      .map(v => [v.name, v.secret])
      .sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1)),
  )

const GRANT_MESSAGE =
  "Granting a framed island a source is a person's change to the project."
const GRANTED_MESSAGE =
  "A source a framed island is granted is a person's to change: it cannot be changed or removed here."

/** The grants of a site, each with the live source it names as the site defines it: what a framed island is allowed to read. */
const grantsOf = (doc: { grants?: unknown; liveSources?: unknown }): string => {
  const sources = Array.isArray(doc.liveSources) ? doc.liveSources : []
  return stable(
    (Array.isArray(doc.grants) ? doc.grants : [])
      .map(g => [
        g,
        sources.find(
          s => typeof s === 'object' && s !== null && s.name === g?.source,
        ) ?? null,
      ])
      .sort((a, b) => (stable(a) < stable(b) ? -1 : 1)),
  )
}

/** The root of a tree of `doc`, or undefined. */
function rootOf(doc: SiteDocument, tree: unknown): Node | undefined {
  if (tree === 'header' || tree === 'footer') return doc[tree]
  const t = tree as { page?: string; component?: string } | null
  if (typeof t?.page === 'string')
    return doc.pages?.find(p => p.id === t.page)?.root
  if (typeof t?.component === 'string')
    return doc.components?.find(c => c.id === t.component)?.root
  return undefined
}

/** Whether the node `id` of `root` is required, by core's rule (`isRequired`, with its enclosing form). */
function required(root: Node, id: string): boolean {
  let out = false
  const go = (n: Node, form?: Node): void => {
    if (n.id === id) out = isRequired(n, form)
    for (const c of n.children ?? []) go(c, n.kind === 'form' ? n : form)
  }
  go(root)
  return out
}

/**
 * The default guard (`allow`): the mark `required` cannot be taken off a node that has it, the site's text size range cannot be
 * removed or widened, no backend or allowed origin can be declared or changed, no value can be marked a secret, unmarked or sent elsewhere,
 * and no grant (what a framed island may read) can be set, nor a source it is granted redefined. Everything else, `restore` included, is allowed; core already refuses removing or hiding a required node.
 */
export const protect: Allow = (op, doc, head) => {
  // The addresses a page may call and the origins it may load from are a person's change to the project.
  if (op.op === 'setBackends' || op.op === 'setOrigins')
    return veto(
      "Declaring a backend is a person's change to the project.",
      'backends',
      { path: op.op === 'setBackends' ? 'backends' : 'origins' },
    )
  // A restore that brings back other backends or origins than the site has now changes them as surely as the operations do.
  if (
    op.op === 'restore' &&
    head &&
    stable([doc.backends, doc.origins]) !==
      stable([head.backends, head.origins])
  )
    return veto(
      "Declaring a backend is a person's change to the project.",
      'backends',
      { path: 'to' },
    )
  // What a framed island may read is a person's decision, and so is the definition of a source it is granted.
  if (op.op === 'setGrants')
    return veto(GRANT_MESSAGE, 'grants', { path: 'grants' })
  if (
    op.op === 'setLiveSources' &&
    grantsOf(doc) !== grantsOf({ ...doc, liveSources: op.sources })
  )
    return veto(GRANTED_MESSAGE, 'grants', { path: 'sources' })
  if (op.op === 'restore' && head && grantsOf(doc) !== grantsOf(head))
    return veto(GRANT_MESSAGE, 'grants', { path: 'to' })
  // Which backend a secret goes to is a person's decision: no value is marked, unmarked or moved by an agent.
  if (op.op === 'setValues' && secrets(op.values) !== secrets(doc.values))
    return veto(SECRET_MESSAGE, 'secret', { path: 'values' })
  if (
    op.op === 'restore' &&
    head &&
    secrets(doc.values) !== secrets(head.values)
  )
    return veto(SECRET_MESSAGE, 'secret', { path: 'to' })
  if (op.op === 'setRequired' && op.required !== true) {
    const root = rootOf(doc, op.tree)
    if (root && find(root, op.id) && required(root, op.id))
      return veto(
        `"${op.id}" is required; its mark cannot be taken off.`,
        'protected',
        { nodeId: op.id, path: 'required' },
      )
  }
  if (
    op.op === 'setSiteStyles' &&
    typeof op.styles === 'object' &&
    op.styles !== null &&
    'textRange' in op.styles
  ) {
    const was = doc.styles?.textRange
    const now = op.styles.textRange
    if (was && (now === null || now === undefined || typeof now !== 'object'))
      return veto('The text size range cannot be removed.', 'textRange', {
        path: 'styles.textRange',
      })
    if (
      was &&
      ((now?.min ?? was.min) < was.min ||
        (now?.max ?? was.max) > was.max ||
        (now?.displayMax ?? now?.max ?? was.max) > (was.displayMax ?? was.max))
    )
      return veto(
        `The text size range ${was.min} to ${was.max} cannot be widened.`,
        'textRange',
        { path: 'styles.textRange' },
      )
  }
  return undefined
}

/**
 * The guard for a folder with packages: the pieces of an approved package are the package's, as a person approved them. No operation
 * changes, moves into, or removes one (`isPackage` says which component ids those are); a use of one is the project's own and stays open.
 */
export const lockPackages =
  (isPackage: (componentId: string) => boolean): Allow =>
  op => {
    const o = op as { op: string; tree?: unknown; component?: unknown }
    const t = o.tree
    const inside =
      typeof t === 'object' && t !== null && 'component' in t
        ? (t as { component: unknown }).component
        : undefined
    const target =
      typeof inside === 'string'
        ? inside
        : o.op === 'removeComponent' && typeof o.component === 'string'
          ? o.component
          : undefined
    if (target !== undefined && isPackage(target))
      return veto(
        `The component ${target} belongs to an approved package; its content is not changed here. A package changes when a person adds a new version and approves it.`,
        'package',
        { path: typeof inside === 'string' ? 'tree' : 'component' },
      )
  }
