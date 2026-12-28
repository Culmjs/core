/** What each language changes in the header and the footer: its shape, and then the site as that language draws it. */
import type { Problem, SiteDocument } from '../document/index.ts'
import {
  changedLanguages,
  changedNode,
  chromeNodes,
  langOf,
  languageProblem,
  MAX_LANGUAGE_CHANGES,
} from '../document/languages.ts'
import { isObj } from '../document/rules.ts'

const KEYS = ['props', 'style', 'hide', 'text', 'set']
const kindSaid = (kind: string) =>
  kind === 'instance' ? 'a use of a piece' : `a block of kind "${kind}"`

function shapeProblems(doc: SiteDocument): Problem[] {
  const out: Problem[] = []
  const nodes = chromeNodes(doc)
  for (const [i, l] of (doc.languages ?? []).entries()) {
    const changes: unknown = l.overrides
    if (changes === undefined) continue
    const at = `languages.${i}.overrides`
    const bad = (message: string, path: string) =>
      void out.push({ code: 'INVALID_DOCUMENT', message, path })
    if (!isObj(changes) || Object.keys(changes).length > MAX_LANGUAGE_CHANGES) {
      bad(
        `${at} is an object of at most ${MAX_LANGUAGE_CHANGES} changes, each under the id of a block of the header or the footer.`,
        at,
      )
      continue
    }
    for (const [key, change] of Object.entries(changes)) {
      const id = key.slice(0, 60)
      const here = `${at}.${key}`
      const hit = changedNode(nodes, key)
      if (!hit) {
        bad(
          `The language "${l.code}" changes "${id}", which is no block of the header or the footer. Write the id of one, or take it out of its overrides.`,
          here,
        )
        continue
      }
      if (!isObj(change)) {
        bad(
          `${at}."${id}" is an object: "props", "style", "hide", "text" or "set".`,
          here,
        )
        continue
      }
      const other = Object.keys(change).find(k => !KEYS.includes(k))
      if (other !== undefined) {
        bad(
          `${at}."${id}" has "${other.slice(0, 40)}". It takes "props", "style", "hide", "text" and "set".`,
          `${here}.${other.slice(0, 40)}`,
        )
        continue
      }
      const { node, part } = hit
      const use = node.kind === 'instance' && part === undefined
      if (change.set !== undefined && !use)
        bad(
          `"set" is for a use of a piece, and "${id}" is ${part === undefined ? kindSaid(node.kind) : 'a part of one'}. Write "text" or "props".`,
          `${here}.set`,
        )
      else if (change.set !== undefined && !isObj(change.set))
        bad(
          `"set" is an object: a value for each setting of the piece.`,
          `${here}.set`,
        )
      const own = use && ['props', 'style', 'text'].find(k => k in change)
      if (own)
        bad(
          `"${id}" is a use of a piece, which has no "${own}" of its own. Write "set", or name the part: "${id}.<part>".`,
          `${here}.${own}`,
        )
      if (change.text !== undefined) {
        if (typeof change.text !== 'string')
          bad(`"text" is the words, in quotes.`, `${here}.text`)
        else if (isObj(change.props) && 'runs' in change.props)
          bad(
            'It has "text" and "props.runs", which are the same. Keep one.',
            `${here}.text`,
          )
        else if (part === undefined && !use && node.kind !== 'text')
          bad(
            `The language "${l.code}" gives "${id}" a "text", and "${id}" is ${kindSaid(node.kind)}, not a text. Write "props", or take it out of its overrides.`,
            `${here}.text`,
          )
      }
      for (const k of ['props', 'style', 'hide'])
        if (change[k] !== undefined && !isObj(change[k]))
          bad(`"${k}" is an object.`, `${here}.${k}`)
    }
  }
  return out
}

/**
 * Asked of a site with no other problem. `check` is the check of a whole site. Each language is judged on its own pages, since no other
 * page draws its header: the others are there without what is in them.
 */
export function languageProblems(
  doc: SiteDocument,
  check: (doc: SiteDocument) => Problem[],
): Problem[] {
  if (!doc.languages?.some(l => l.overrides !== undefined)) return []
  const shape = shapeProblems(doc)
  if (shape.length) return shape
  const languages = doc.languages.map(l => ({ ...l, overrides: undefined }))
  return changedLanguages(doc).flatMap(l => {
    const { code } = doc.languages![l.index]!
    const pages = doc.pages.map(p =>
      langOf(doc, p) === code ? p : { ...p, root: { ...p.root, children: [] } },
    )
    let found = check({ ...l.doc, languages, pages })
    // a page whose top block may not be empty is refused for that alone, which may hide a real problem: then all pages are judged whole
    if (found.length && check({ ...doc, languages, pages }).length)
      found = check({ ...l.doc, languages })
    return found.map(p => ({
      ...languageProblem(l, p),
      message: `${p.message} That is with the overrides of the language "${code}".`,
    }))
  })
}
