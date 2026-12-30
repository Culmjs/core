import {
  find,
  isRequired,
  walk,
  type Node,
  type Problem,
  type SiteDocument,
} from '@culmjs/core'
import type { Allow } from '@culmjs/core/ops'

const veto = (message: string, rule: string, more: Partial<Problem> = {}) =>
  ({ code: 'POLICY_VIOLATION', message, rule, ...more }) as Problem

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** JSON with the keys of every object in order, so two equal values give equal text. */
const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, x) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => cmp(a, b)))
      : x,
  )

const SECRET_MESSAGE =
  "Marking a value as a secret, or changing where it is sent or how long it is kept, is a person's change to the project."

/** The secret bindings of a list of values, as `name -> backend, keep`, in a fixed order: the part of a value only a person decides (a secret kept longer is exposed longer). */
const secrets = (values: unknown): string =>
  stable(
    (Array.isArray(values) ? values : [])
      .filter(
        (v): v is { name: unknown; secret: unknown } =>
          typeof v === 'object' && v !== null && 'secret' in v && !!v.secret,
      )
      .map(v => [v.name, v.secret, (v as { keep?: unknown }).keep])
      .sort((a, b) => cmp(String(a[0]), String(b[0]))),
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
      .sort((a, b) => cmp(stable(a), stable(b))),
  )
}

const CONSENT_MESSAGE =
  "The words of the cookie prompt are set by a person: edit the language's labels in site.json by hand, outside the agent, then read the site again."

/** The four labels of the cookie prompt a language sets, as `[label, words]` pairs. */
const wordsOf = (l: { labels?: Record<string, unknown> } | undefined) =>
  ['consent', 'consentText', 'accept', 'decline']
    .filter(k => l?.labels?.[k] !== undefined)
    .map(k => [k, l!.labels![k]])

/** The refusal for a list that leaves prompt words out, or undefined. Nobody asked to change them, so the way out is to send them, not a person. */
function leftOut(
  doc: SiteDocument,
  languages: readonly unknown[],
): string | undefined {
  const all = languages as ({ code?: unknown } & Parameters<
    typeof wordsOf
  >[0])[]
  const gone = (doc.languages ?? []).flatMap(l => {
    const now = wordsOf(all.find(x => x?.code === l.code)).map(([k]) => k)
    const less = wordsOf(l).flatMap(([k]) => (now.includes(k) ? [] : [k]))
    return less.length ? [`"${l.code}" (${less.join(', ')})`] : []
  })
  return gone.length
    ? `The list leaves out words of the cookie prompt, which are labels of the language ${gone.join(', ')}. Send them again unchanged: describe {languages:true} gives them. To change or remove them, a person edits site.json by hand, outside the agent.`
    : undefined
}

/** The cookie prompt's words in each language that sets any of them, as `code -> labels`, and the first language's: the words a visitor's choice rests on. A folder build prompts in the first language, so putting one without labels first changes the prompt too. */
const promptWords = (languages: unknown): string => {
  const all = Array.isArray(languages) ? languages : []
  return stable([
    wordsOf(all[0]),
    all.flatMap(l => {
      const words = wordsOf(l)
      return words.length ? [[l?.code, words]] : []
    }),
  ])
}

/** The root of a tree of `doc`, or undefined. */
export function rootOf(doc: SiteDocument, tree: unknown): Node | undefined {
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

/** Every tree root of `doc` by a stable key (`header`, `footer`, `page:<id>`, `component:<id>`). */
const docRoots = (doc: SiteDocument): [string, Node][] => [
  ...(doc.header ? [['header', doc.header] as [string, Node]] : []),
  ...(doc.footer ? [['footer', doc.footer] as [string, Node]] : []),
  ...(Array.isArray(doc.pages)
    ? doc.pages.map(p => [`page:${p.id}`, p.root] as [string, Node])
    : []),
  ...(Array.isArray(doc.components)
    ? doc.components.map(c => [`component:${c.id}`, c.root] as [string, Node])
    : []),
]

/** First node required in `head` that still exists in `doc` without its required mark, or undefined. */
function lostRequired(
  head: SiteDocument,
  doc: SiteDocument,
): string | undefined {
  const targets = new Map(docRoots(doc))
  for (const [k, headRoot] of docRoots(head)) {
    const targetRoot = targets.get(k)
    if (!targetRoot) continue
    let lost: string | undefined
    const go = (n: Node, form?: Node): void => {
      if (lost !== undefined) return
      if (
        isRequired(n, form) &&
        find(targetRoot, n.id) &&
        !required(targetRoot, n.id)
      ) {
        lost = n.id
        return
      }
      for (const c of n.children ?? []) go(c, n.kind === 'form' ? n : form)
    }
    go(headRoot)
    if (lost !== undefined) return lost
  }
  return undefined
}

/** Refusal when `now` removes or widens `was` (the site's text size range), or undefined. */
const textRangeProblem = (
  was: { min: number; max: number; displayMax?: number } | undefined,
  now: unknown,
  path: string,
): Problem | undefined => {
  if (!was) return undefined
  if (now === null || now === undefined || typeof now !== 'object')
    return veto('The text size range cannot be removed.', 'textRange', { path })
  const r = now as { min?: number; max?: number; displayMax?: number }
  if (
    (r.min ?? was.min) < was.min ||
    (r.max ?? was.max) > was.max ||
    (r.displayMax ?? r.max ?? was.max) > (was.displayMax ?? was.max)
  )
    return veto(
      `The text size range ${was.min} to ${was.max} cannot be widened.`,
      'textRange',
      { path },
    )
  return undefined
}

/**
 * The default guard (`allow`): the mark `required` cannot be taken off a node that has it, the site's text size range cannot be
 * removed or widened, no backend or allowed origin can be declared or changed, no value can be marked a secret, unmarked, sent elsewhere or kept differently,
 * no grant (what a framed island may read) can be set, nor a source it is granted redefined, and no language's cookie prompt labels (`consent`, `consentText`, `accept`, `decline`) can be changed — including through `restore`. Everything else is allowed. Core refuses hiding a required node; in a batch it also refuses removing one or putting it under a condition, and a restore is refused for the condition.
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
  // The words of the cookie prompt are what a visitor's choice rests on: swapping Accept and Decline would turn a refusal into consent.
  if (
    op.op === 'setSite' &&
    op.languages !== undefined &&
    promptWords(doc.languages) !== promptWords(op.languages)
  )
    return veto(
      (Array.isArray(op.languages) && leftOut(doc, op.languages)) ||
        CONSENT_MESSAGE,
      'consent',
      { path: 'languages' },
    )
  if (
    op.op === 'restore' &&
    head &&
    promptWords(doc.languages) !== promptWords(head.languages)
  )
    return veto(CONSENT_MESSAGE, 'consent', { path: 'to' })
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
  if (op.op === 'restore' && head) {
    const lost = lostRequired(head, doc)
    if (lost !== undefined)
      return veto(
        `"${lost}" is required; its mark cannot be taken off.`,
        'protected',
        { nodeId: lost, path: 'to' },
      )
    const range = textRangeProblem(
      head.styles?.textRange,
      doc.styles?.textRange,
      'to',
    )
    if (range) return range
  }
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
  )
    return textRangeProblem(
      doc.styles?.textRange,
      op.styles.textRange,
      'styles.textRange',
    )
  return undefined
}

/**
 * The guard on turning declared tools on: no `setAgents` that turns them on, and no `restore` to a revision that has them on when the
 * site now has not. `protect` does not cover this; chain both. Any value but `null` counts as on, since a guard runs before the operation
 * judges it; a `restore` with no `head` to compare is refused.
 */
export const toolsOnGuard: Allow = (op, doc, head) => {
  const turnsOn =
    op.op === 'setAgents'
      ? op.agents !== null && doc.agents === undefined
      : op.op === 'restore' &&
        doc.agents !== undefined &&
        head?.agents === undefined
  if (turnsOn)
    return veto(
      'Turning tools on is a person\'s change to the project: run `culm agents on`, or set "agents": { "mayTurnToolsOn": true } in culm.json to let an agent do it.',
      'agents',
      { path: op.op === 'restore' ? 'to' : 'agents' },
    )
  return undefined
}

/**
 * The guard for a folder with packages. The pieces of an approved package are the package's, as a person approved them: no operation
 * changes, moves into, removes, detaches or makes a component from one (`isPackage` says which component ids those are); a use of one is
 * the project's own and stays open. And a live source that culm.json binds for a package (`bound` gives its name and the package) is not
 * dropped or renamed: the project would stop loading, and the cause would be in site.json while the person is pointed at culm.json.
 */
export const lockPackages =
  (
    isPackage: (componentId: string) => boolean,
    bound: () => Record<string, string> = () => ({}),
  ): Allow =>
  (op, doc, head) => {
    const o = op as {
      op: string
      tree?: unknown
      id?: unknown
      component?: unknown
    }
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
    const refuse = (what: string, path: string) =>
      veto(
        `${what} belongs to an approved package; its content is not changed, copied out or turned into another component here. A package changes when a person adds a new version and approves it.`,
        'package',
        { path },
      )
    if (target !== undefined && isPackage(target))
      return refuse(
        `The component ${target}`,
        typeof inside === 'string' ? 'tree' : 'component',
      )
    // a detach copies the package's nodes into a page (including through nested user components),
    // and a new component made from a tree that holds a use of one carries them along
    if (
      (o.op === 'detach' || o.op === 'makeComponent') &&
      typeof o.id === 'string'
    ) {
      const root = rootOf(doc, o.tree)
      const node = root && find(root, o.id)
      const comps = new Map(
        (doc.components ?? []).map(c => [c.id, c.root] as const),
      )
      const visited = new Set<string>()
      let hit: string | undefined
      const scan = (n: Node) => {
        walk(n, w => {
          if (
            hit !== undefined ||
            w.kind !== 'instance' ||
            typeof w.component !== 'string'
          )
            return
          if (isPackage(w.component)) {
            hit = w.component
            return
          }
          if (!visited.has(w.component)) {
            visited.add(w.component)
            const master = comps.get(w.component)
            if (master) scan(master)
          }
        })
      }
      if (node) scan(node)
      if (hit !== undefined) return refuse(`The component ${hit}`, 'id')
    }
    // a source a package is bound to stays under its name and as it is: where it goes is what the package's data is
    type Src = { name?: unknown } & Record<string, unknown>
    const sourcesOf = (d: { liveSources?: unknown } | undefined): Src[] =>
      Array.isArray(d?.liveSources) ? (d.liveSources as Src[]) : []
    const wanted = bound()
    const frozen = (x: Src | undefined) =>
      x === undefined
        ? undefined
        : stable([x.backend, x.path, x.method ?? 'GET', x.cookies ?? false])
    // `now` is what the operation would leave, `was` what the site holds now
    const changed = (now: Src[], was: Src[] | undefined) =>
      Object.keys(wanted).find(n => {
        const had = was?.find(x => x?.name === n)
        if (was && !had) return false
        const next = now.find(x => x?.name === n)
        return (
          next === undefined ||
          (had !== undefined && frozen(had) !== frozen(next))
        )
      })
    const changedSource =
      o.op === 'setLiveSources'
        ? changed(
            Array.isArray((op as { sources?: unknown }).sources)
              ? (op as { sources: Src[] }).sources
              : [],
            sourcesOf(doc),
          )
        : o.op === 'restore' && head
          ? changed(sourcesOf(doc), sourcesOf(head))
          : undefined
    if (changedSource !== undefined)
      return veto(
        `The live source "${changedSource}" is bound to the package "${wanted[changedSource]}" in culm.json; it cannot be dropped, renamed or pointed elsewhere here.`,
        'package',
        { path: 'sources' },
      )
  }
