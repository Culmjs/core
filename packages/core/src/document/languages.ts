import { applyOverride } from './components.ts'
import type { Problem } from './problems.ts'
import { hasAddress } from './sections.ts'
import type {
  LanguageChange,
  Node,
  Page,
  SiteDocument,
  UseOverride,
} from './types.ts'

/** A language code: `fa`, `en-GB`, `zh-Hant`. */
export const LANG_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/

type Doc = Pick<SiteDocument, 'pages' | 'languages'>

/** The language a page is written in: its own `lang`, else the first of the site's. */
export const langOf = (doc: Doc, page: Pick<Page, 'lang'>): string =>
  page.lang ?? doc.languages?.[0]?.code ?? 'en'

/** The page in each of the site's languages, itself included, in the order the site lists them; none when it is in one language. */
export function translations(
  doc: Doc,
  page: Page,
): { code: string; name: string; page: Page }[] {
  const of = (p: Page) => p.translationOf ?? p.id
  const same = doc.pages.filter(p => hasAddress(p) && of(p) === of(page))
  if (same.length < 2 || !hasAddress(page)) return []
  return (doc.languages ?? []).flatMap(l => {
    const found = same.find(p => langOf(doc, p) === l.code)
    return found ? [{ code: l.code, name: l.name ?? l.code, page: found }] : []
  })
}

type Chrome = Pick<SiteDocument, 'pages' | 'languages' | 'header' | 'footer'>
type Changes = Record<string, LanguageChange>

export const MAX_LANGUAGE_CHANGES = 100

/** Every block of the header and the footer, by id. */
export function chromeNodes(
  doc: Pick<Chrome, 'header' | 'footer'>,
): Map<string, Node> {
  const out = new Map<string, Node>()
  const go = (n: Node) => {
    out.set(n.id, n)
    n.children?.forEach(go)
  }
  go(doc.header)
  go(doc.footer)
  return out
}

/** The block a key of `languages[].overrides` names, and the part of it when it is a use of a piece. An id may hold a dot itself. */
export function changedNode(
  nodes: ReadonlyMap<string, Node>,
  key: string,
): { node: Node; part?: string } | undefined {
  const own = nodes.get(key)
  if (own) return { node: own }
  for (let i = key.lastIndexOf('.'); i > 0; i = key.lastIndexOf('.', i - 1)) {
    const node = nodes.get(key.slice(0, i))
    if (node)
      return node.kind === 'instance'
        ? { node, part: key.slice(i + 1) }
        : undefined
  }
  return undefined
}

/** The block of the header or the footer a key of `languages[].overrides` is about, by id. */
export const languageTarget = (
  doc: Pick<Chrome, 'header' | 'footer'>,
  key: string,
): string | undefined => changedNode(chromeNodes(doc), key)?.node.id

function changed(
  root: Node,
  changes: Map<string, [string?, Changes[string]?][]>,
) {
  const go = (n: Node): Node => {
    const children = n.children?.map(go)
    const same = !children || children.every((c, i) => c === n.children![i])
    const own = changes.get(n.id)
    if (!own) return same ? n : { ...n, children: children! }
    const out: Node = {
      ...n,
      ...(n.style && { style: { ...n.style } }),
      ...(children && { children }),
    }
    for (const [part, change] of own) {
      const { text, set, ...rest } = change!
      const o: UseOverride =
        text === undefined
          ? rest
          : { ...rest, props: { ...rest.props, runs: [{ text }] } }
      if (part !== undefined) {
        const had = structuredClone(out.overrides?.[part] ?? {}) as Node
        applyOverride(had, o)
        out.overrides = { ...out.overrides, [part]: had }
      } else applyOverride(out, o)
      if (set) out.set = { ...out.set, ...set }
    }
    return out
  }
  return go(root)
}

/** The site a document in one language was made from: what is asked of it in another language is asked of the site. */
const wholes = new WeakMap<object, object>()

/** The site with the header and the footer a page in `lang` draws. The same object when the language changes nothing. */
export function inLanguage<D extends Chrome>(doc: D, lang: string): D {
  const whole = (wholes.get(doc) as D | undefined) ?? doc
  const said = whole.languages?.find(l => l.code === lang)?.overrides
  if (!said || !Object.keys(said).length) return whole
  const nodes = chromeNodes(whole)
  const changes = new Map<string, [string?, Changes[string]?][]>()
  for (const [key, change] of Object.entries(said)) {
    const at = changedNode(nodes, key)
    if (at)
      changes.set(at.node.id, [
        ...(changes.get(at.node.id) ?? []),
        [at.part, change],
      ])
  }
  const next = {
    ...whole,
    header: changed(whole.header, changes),
    footer: changed(whole.footer, changes),
  }
  wholes.set(next, whole)
  return next
}

/** The site as `page` draws it. A document that is in a language already stays in it. */
export const asDrawn = <D extends Chrome>(
  doc: D,
  page: Pick<Page, 'lang'> | undefined,
): D => (wholes.has(doc) ? doc : inLanguage(doc, langOf(doc, page ?? {})))

/** Whether a language changes the header or the footer: an empty list of changes is none. */
export const changesChrome = (l: { overrides?: Changes }): boolean =>
  Object.keys(l.overrides ?? {}).length > 0

/** The site in each language that changes its header or footer. */
export const changedLanguages = <D extends Chrome>(
  doc: D,
): { index: number; changes: Changes; doc: D }[] =>
  (doc.languages ?? []).flatMap((l, index) =>
    changesChrome(l)
      ? [{ index, changes: l.overrides!, doc: inLanguage(doc, l.code) }]
      : [],
  )

/** The header and the footer, as written and as each language changes them: every tree some page may draw around its own. */
export function chromeRoots(doc: Chrome): Node[] {
  const whole = (wholes.get(doc) as Chrome | undefined) ?? doc
  return [
    ...new Set([
      whole.header,
      whole.footer,
      ...changedLanguages(whole).flatMap(l => [l.doc.header, l.doc.footer]),
    ]),
  ]
}

/** A problem of the site in one language, said at the change that made it. */
export function languageProblem(
  { index, changes, doc }: ReturnType<typeof changedLanguages>[number],
  { nodeId, ...p }: Problem,
): Problem {
  const at = `languages.${index}.overrides`
  const keys = Object.keys(changes).sort((a, b) => b.length - a.length)
  if (nodeId === undefined) return { ...p, path: at }
  const full = [nodeId, p.path?.replace(/^(overrides|parts)\./, '')]
    .filter(Boolean)
    .join('.')
  const key = keys.find(k => full === k || full.startsWith(`${k}.`))
  if (key !== undefined) {
    const rest = full.slice(key.length + 1)
    const change = changes[key]!
    if (change.text !== undefined && rest.startsWith('props.runs'))
      return { ...p, path: `${at}.${key}.text` }
    return {
      ...p,
      path: Object.hasOwn(change, rest.split('.')[0]!)
        ? `${at}.${key}.${rest}`
        : `${at}.${key}`,
    }
  }
  // the block itself is as written: what is around it, or in it, was changed
  const around: string[] = []
  const go = (n: Node, up: string[]): void => {
    if (nodeId === n.id || nodeId.startsWith(`${n.id}.`)) around.push(...up)
    n.children?.forEach(c => go(c, [n.id, ...up]))
  }
  go(doc.header, [])
  go(doc.footer, [])
  const near = around.find(id => keys.includes(id))
  return { ...p, path: near === undefined ? at : `${at}.${near}` }
}
