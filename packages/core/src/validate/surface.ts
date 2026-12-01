/** What differs between a site and a runtime surface: `checkDocument` runs one of these two. */
import { MAX_DEPTH, MAX_NODES } from '../document/index.ts'
import type {
  Problem,
  SiteDocument,
  SurfaceProfile,
} from '../document/index.ts'
import { isObj } from '../document/rules.ts'
import { ASSET_RE } from '../style/decl.ts'
import type { Registry } from '../registry/index.ts'
import { idOf, type Obj } from './common.ts'

/** Every node object of every tree. The top-level site shape (`header`, `footer`, `pages`, `components`) must already have passed; below it this may run on trees `checkTrees` has refused, so it assumes nothing about a node and bounds its depth and the nodes it visits. */
function eachNode(doc: SiteDocument, fn: (w: Obj) => void) {
  for (const root of [
    doc.header,
    doc.footer,
    ...doc.pages.map(p => p.root),
    ...doc.components.map(c => c.root),
  ]) {
    const stack: [unknown, number][] = [[root, 1]]
    for (let seen = 0; stack.length && seen < MAX_NODES; seen++) {
      const [w, depth] = stack.pop()!
      if (!isObj(w) || depth > MAX_DEPTH) continue
      fn(w)
      const { children } = w
      if (Array.isArray(children) && children.length <= MAX_NODES)
        for (let i = children.length - 1; i >= 0; i--)
          stack.push([children[i], depth + 1])
    }
  }
}

/** Set, and not an empty list or object. */
const present = (v: unknown) =>
  v !== undefined &&
  !(typeof v === 'object' && v !== null && !Object.keys(v).length)
const objects = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : [])
/** A declaration that takes its block out of the surface and fixes it to the window. */
const pinned = (decl: unknown) =>
  isObj(decl) && (decl.pin !== undefined || decl.position === 'fixed')

/** A decl driven by the page's scroll. */
const scrolls = (decl: unknown) => isObj(decl) && decl.appearAfter !== undefined
/** A file named by anything but a plain asset id could reach the host as an address. */
const notAsset = (v: unknown) =>
  v !== undefined && !(typeof v === 'string' && ASSET_RE.test(v))
const badFile = (link: unknown) => isObj(link) && notAsset(link.file)

const TOP_RULES: [keyof SiteDocument, string][] = [
  ['agents', 'tool'],
  ['backends', 'backend'],
  ['origins', 'backend'],
  ['liveSources', 'backend'],
  ['grants', 'backend'],
  ['values', 'value'],
  ['customEffects', 'motion'],
]

/** What a generated panel inside another product's page must not hold. */
export function surfaceProblems(
  doc: SiteDocument,
  registry: Registry,
  profile: SurfaceProfile,
): Problem[] {
  void registry
  const out: Problem[] = []
  const seen = new Set<string>()
  const refuse = (rule: string, message: string, nodeId?: string) => {
    const key = `${rule} ${nodeId ?? ''}`
    if (seen.has(key)) return
    seen.add(key)
    out.push({
      code: 'POLICY_VIOLATION',
      message,
      rule: `surface.${rule}`,
      ...(nodeId === undefined ? {} : { nodeId }),
    })
  }

  const shape = 'A surface is one page, home, with the top block homeroot.'
  const [page] = doc.pages
  if (doc.pages.length !== 1 || page!.id !== 'home') refuse('document', shape)
  else if (page!.root.id !== 'homeroot')
    refuse('document', shape, idOf(page!.root))
  if (doc.navigation !== undefined)
    refuse('document', 'A surface cannot set navigation.')
  if (doc.components.length)
    refuse('document', 'A surface cannot have components.')
  for (const part of [doc.header, doc.footer]) {
    const { children, props, style, state, on } = part
    if ([children, props, style, state, on].some(present))
      refuse(
        'document',
        'A surface has an empty header and footer.',
        idOf(part),
      )
  }
  for (const [key, rule] of TOP_RULES)
    if (present(doc[key])) refuse(rule, `A surface cannot have ${key}.`)
  for (const t of objects(doc.styles?.text)) {
    if (pinned(t.decl))
      refuse('overlay', 'A surface text style cannot pin or fix a block.')
    if (scrolls(t.decl))
      refuse('trigger', 'A surface text style cannot react to scrolling.')
  }

  eachNode(doc, w => {
    const id = idOf(w)
    const no = (rule: string, what: string) =>
      refuse(rule, `A surface cannot have ${what}.`, id)
    const { kind } = w
    if (kind === 'island') no('island', 'an island')
    else if (kind === 'embed') no('embed', 'an embed')
    else if (!profile.kinds.includes(kind as string))
      no('kind', 'a kind its profile does not list')
    if (w.tool !== undefined || w.acts !== undefined) no('tool', 'tools')
    if (w.live !== undefined) no('backend', 'live data')
    if (w.motion !== undefined) no('motion', 'motion')

    const p = isObj(w.props) ? w.props : {}
    const runs = objects(p.runs)
    if (kind === 'field' && p.input === 'password')
      no('password', 'a password field')
    if (runs.some(r => r.math !== undefined)) no('math', 'math')
    if (
      p.src !== undefined ||
      (isObj(w.bind) && w.bind.src !== undefined) ||
      notAsset(p.assetId) ||
      notAsset(p.poster) ||
      [p.link, p.viewAll, ...runs.map(r => r.link)].some(badFile)
    )
      no('src', 'an image or file address')
    if (
      p.layer !== undefined ||
      p.opens !== undefined ||
      p.command !== undefined
    )
      no('overlay', 'a layer or a command that opens one')
    if (isObj(p.pattern) && p.pattern.cursor !== undefined)
      no('cursor', 'a pattern that follows the pointer')

    for (const t of objects(w.on)) {
      if (t.on !== 'click') no('trigger', 'a trigger other than a click')
      if (!isObj(t.do)) continue
      if ('value' in t.do || 'clear' in t.do || 'load' in t.do)
        no('trigger', 'an action on values or live data')
      if (badFile(t.do.goTo)) no('src', 'an image or file address')
      if ('open' in t.do || 'close' in t.do)
        no('overlay', 'a trigger that opens or closes a layer')
    }

    if (isObj(w.style))
      for (const [layer, v] of Object.entries(w.style))
        for (const decl of layer === 'when'
          ? objects(v).map(x => x.decl)
          : [v]) {
          if (pinned(decl)) no('overlay', 'a pinned or fixed block')
          if (scrolls(decl)) no('trigger', 'a style that reacts to scrolling')
        }
  })
  return out
}

/** `action` belongs to runtime surfaces. */
export function siteActionProblems(doc: SiteDocument): Problem[] {
  const out: Problem[] = []
  eachNode(doc, w => {
    if (w.action !== undefined)
      out.push({
        code: 'POLICY_VIOLATION',
        message: 'Only a runtime surface can have an action.',
        rule: 'surface.action',
        nodeId: idOf(w),
        path: 'action',
      })
  })
  return out
}
