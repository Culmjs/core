/** What differs between a site and a runtime surface: `checkDocument` runs one of these two. */
import { whenDecls } from '../document/layers.ts'
import { MAX_DEPTH, MAX_NODES } from '../document/index.ts'
import type {
  Code,
  Node,
  Problem,
  SiteDocument,
  SurfaceProfile,
} from '../document/index.ts'
import { nameOk } from '../document/app.ts'
import { isObj } from '../document/rules.ts'
import { isListTool } from '../document/listTools.ts'
import { isToolName, textBad } from '../document/tools.ts'
import { templateIndex } from '../document/tree.ts'
import { ASSET_RE } from '../style/decl.ts'
import type { Registry } from '../registry/index.ts'
import { idOf, type Obj } from './common.ts'
import { unrollEnv, unrollInstances } from './unroll.ts'

/** What is around a node. */
type Around = {
  actionForm: boolean
  forms: number
  repeat: boolean
  conditional: boolean
  /** In a component's own tree, or in a use of one: the form around it may be on the other side. */
  piece: boolean
}

/** Drawn only when a show condition holds. */
const conditional = (w: Obj) =>
  w.showIf !== undefined || w.showIfAny !== undefined

/**
 * A node object and everything below it. It may run on trees `checkTrees` has refused, so it assumes nothing about a node and bounds the
 * nodes it visits and its depth, at `depthLimit`: the registry's limit.
 */
function visit(
  root: unknown,
  depthLimit: number,
  fn: (w: Obj, around: Around) => void,
  piece = false,
) {
  const stack: [unknown, number, Around][] = [
    [
      root,
      1,
      { actionForm: false, forms: 0, repeat: false, conditional: false, piece },
    ],
  ]
  for (let seen = 0; stack.length && seen < MAX_NODES; seen++) {
    const [w, depth, around] = stack.pop()!
    if (!isObj(w) || depth > depthLimit) continue
    fn(w, around)
    const { children } = w
    if (!Array.isArray(children) || children.length > MAX_NODES) continue
    const inner = {
      actionForm:
        around.actionForm || (w.kind === 'form' && w.action !== undefined),
      forms: around.forms + (w.kind === 'form' ? 1 : 0),
      repeat: around.repeat || w.repeat !== undefined,
      conditional: around.conditional || conditional(w),
      piece: around.piece || w.kind === 'instance',
    }
    for (let i = children.length - 1; i >= 0; i--)
      stack.push([children[i], depth + 1, inner])
  }
}

/** Every node of every tree. The top-level site shape (`header`, `footer`, `pages`, `components`) must already have passed. */
function eachNode(
  doc: SiteDocument,
  depthLimit: number,
  fn: (w: Obj, around: Around) => void,
) {
  for (const root of [doc.header, doc.footer, ...doc.pages.map(p => p.root)])
    visit(root, depthLimit, fn)
  for (const { root } of doc.components) visit(root, depthLimit, fn, true)
}

/** Whether the node or anything below it passes. */
function holds(
  root: unknown,
  depthLimit: number,
  test: (w: Obj, around: Around) => boolean,
) {
  let hit = false
  visit(root, depthLimit, (w, around) => {
    hit ||= test(w, around)
  })
  return hit
}

/** Set, and not an empty list or object. */
const present = (v: unknown) =>
  v !== undefined &&
  !(typeof v === 'object' && v !== null && !Object.keys(v).length)
const objects = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : [])
/** A declaration that takes its block out of the surface and fixes it to the window. */
/** The refusal of `toggle` on a menu that does not fold on phone: a site (`rows.ts`) and a surface give it in these words. */
export const TOGGLE =
  'The button style toggle only applies to a menu that folds on phone: set foldOn to "phone", or remove toggle.'
const pinned = (decl: unknown) =>
  isObj(decl) && (decl.pin !== undefined || decl.position === 'fixed')

/** A decl that reads the pointer, which a surface does not track. */
const followsPointer = (decl: unknown) =>
  isObj(decl) && (decl.follow !== undefined || decl.spotlight !== undefined)

/** A decl driven by the page's scroll. */
const scrolls = (decl: unknown) => isObj(decl) && decl.appearAfter !== undefined
/** A file named by anything but a plain asset id could reach the host as an address. */
const notAsset = (v: unknown) =>
  v !== undefined && !(typeof v === 'string' && ASSET_RE.test(v))
const badFile = (link: unknown) => isObj(link) && notAsset(link.file)

const linked = (w: Obj) =>
  (isObj(w.props) && w.props.link !== undefined) ||
  (isObj(w.bind) && w.bind.link !== undefined)
const actionOk = (a: unknown) =>
  isObj(a) &&
  Object.keys(a).length === 2 &&
  isToolName(a.name) &&
  !textBad(a.description)
const isField = (w: Obj) => w.kind === 'field'
/** Presses the form: nothing else happens on it. The compiler writes `type="submit"` by this too. */
export const submits = (w: Obj) =>
  w.kind === 'button' &&
  w.action === undefined &&
  !present(w.on) &&
  !linked(w) &&
  !(isObj(w.props) && w.props.type === 'button')
/** Holds something typed, opened, played or pressed, which a redraw must give back to the same row. */
const interactive = (w: Obj) =>
  isField(w) ||
  w.kind === 'details' ||
  w.kind === 'menu' ||
  w.kind === 'video' ||
  w.action !== undefined ||
  present(w.on) ||
  present(w.state)
/** A button the form itself always draws once: not one of a form inside it, of repeated rows, or under a show condition inside the form. */
const hasSubmit = (form: Obj, depthLimit: number) =>
  holds(
    { ...form, showIf: undefined, showIfAny: undefined },
    depthLimit,
    (w, a) =>
      submits(w) &&
      a.forms === 1 &&
      !a.repeat &&
      !a.conditional &&
      !conditional(w),
  )
/** What a repeating node copies for each row. */
const templateOf = (w: Obj) =>
  Array.isArray(w.children)
    ? w.children[templateIndex(w as unknown as Node)]
    : undefined

const APP_RULES: [keyof SiteDocument, string][] = [
  ['backends', 'backend'],
  ['origins', 'backend'],
  ['liveSources', 'backend'],
  ['grants', 'backend'],
  ['values', 'value'],
]
const TOP_RULES: [keyof SiteDocument, string][] = [
  ['agents', 'tool'],
  ...APP_RULES,
  ['customEffects', 'motion'],
]

/** The app keys a document fills, refused as `surfaceProblems` refuses them: one problem to a rule. */
export function appKeyProblems(doc: Obj): Problem[] {
  const rules = new Set<string>()
  const out: Problem[] = []
  for (const [key, rule] of APP_RULES)
    if (present(doc[key]) && !rules.has(rule)) {
      rules.add(rule)
      out.push({
        code: 'POLICY_VIOLATION',
        message: `A surface cannot have ${key}.`,
        rule: `surface.${rule}`,
      })
    }
  return out
}

/** A length written in `vh`, at any depth: every authored size is an object with a `unit`, and no field takes CSS as text. */
const usesVh = (v: unknown, depth = 0): boolean =>
  typeof v === 'object' &&
  v !== null &&
  depth <= MAX_DEPTH &&
  ((v as Obj).unit === 'vh' || Object.values(v).some(x => usesVh(x, depth + 1)))

/** What a generated panel inside another product's page must not hold. */
export function surfaceProblems(
  doc: SiteDocument,
  registry: Registry,
  profile: SurfaceProfile,
): Problem[] {
  const out: Problem[] = []
  const seen = new Set<string>()
  const { depth } = registry.limits
  const refuse = (
    rule: string,
    message: string,
    nodeId?: string,
    code: Code = 'POLICY_VIOLATION',
  ) => {
    const key = `${rule} ${nodeId ?? ''}`
    if (seen.has(key)) return
    seen.add(key)
    out.push({
      code,
      message,
      rule: `surface.${rule}`,
      ...(nodeId === undefined ? {} : { nodeId }),
    })
  }

  // a string would match by substring
  const own = (id: string) =>
    Array.isArray(profile.pieces) && profile.pieces.includes(id)

  const shape = 'A surface is one page, home, with the top block homeroot.'
  const [page] = doc.pages
  if (doc.pages.length !== 1 || page!.id !== 'home') refuse('document', shape)
  else if (page!.root.id !== 'homeroot')
    refuse('document', shape, idOf(page!.root))
  if (doc.navigation !== undefined)
    refuse('document', 'A surface cannot set navigation.')
  for (const k of ['cache', 'dnsPrefetch'] as const)
    if ((page?.[k] ?? doc[k]) !== undefined)
      refuse('document', `A surface cannot set ${k}.`)
  if (doc.url !== undefined) refuse('document', 'A surface cannot set url.')
  for (const k of [
    'description',
    'image',
    'jsonLd',
    'titleOnly',
    'each',
    'lang',
    'translationOf',
    'notFound',
  ] as const)
    if (page?.[k] !== undefined)
      refuse('document', `A surface cannot set ${k}.`)
  // a piece is a component the host names; a surface never adds or removes one
  for (const c of doc.components)
    if (!own(c.id))
      refuse(
        'document',
        'A surface cannot have a component its profile does not name.',
      )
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

  // `vh` would size against the product's window
  const noHeight =
    'A surface has no set height, so nothing in it is sized in vh.'

  const keyed = (repeat: unknown) =>
    isObj(repeat) &&
    typeof repeat.source === 'string' &&
    repeat.group === undefined &&
    !!registry.source(repeat.source)?.key

  const check = (w: Obj, around: Around) => {
    const id = idOf(w)
    const no = (rule: string, what: string) =>
      refuse(rule, `A surface cannot have ${what}.`, id)
    const { kind } = w
    if (kind === 'island') no('island', 'an island')
    else if (kind === 'embed') no('embed', 'an embed')
    else if (kind === 'instance') {
      if (!own(w.component as string))
        no('piece', 'a piece its profile does not name')
    } else if (!profile.kinds.includes(kind as string))
      no('kind', 'a kind its profile does not list')
    if (w.tool !== undefined || w.acts !== undefined) no('tool', 'tools')
    if (w.live !== undefined) no('backend', 'live data')
    // the children are visited on their own
    if (usesVh({ ...w, children: undefined })) refuse('height', noHeight, id)
    if (w.motion !== undefined) no('motion', 'motion')
    if (w.accept !== undefined) no('accept', 'accepted findings')
    if (
      w.required === true &&
      (around.repeat || around.conditional || conditional(w))
    )
      refuse(
        'required',
        'A required node cannot be in repeated rows or under a show condition.',
        id,
      )

    const p = isObj(w.props) ? w.props : {}
    if (w.action !== undefined) {
      if (!actionOk(w.action))
        refuse(
          'action',
          'An action is a name and a plain-text description, and nothing else.',
          id,
          'INVALID_DOCUMENT',
        )
      else if (kind !== 'form' && kind !== 'button')
        refuse('action', 'Only a form or a button can have an action.', id)
    }
    if (around.actionForm && isField(w) && !nameOk(p.key))
      refuse('fieldKey', 'A field of a form with an action needs a key.', id)
    if (kind === 'form' && around.forms)
      refuse('nestedForm', 'A form cannot be inside another form.', id)
    if (kind === 'form' && w.action !== undefined && !hasSubmit(w, depth))
      refuse(
        'submit',
        'A form with an action needs a button with no action, trigger or link, and not of type "button", outside repeated rows and show conditions.',
        id,
      )
    if (
      kind === 'button' &&
      w.action !== undefined &&
      (around.actionForm || linked(w))
    )
      refuse(
        'buttonAction',
        'A button in a form with an action, or with a link, cannot have its own action.',
        id,
      )
    if (w.repeat !== undefined) {
      const template = templateOf(w)
      if (
        around.actionForm &&
        holds(template, depth, x => isField(x) || submits(x))
      )
        refuse(
          'formRepeat',
          'A form with an action cannot repeat its fields or submit buttons.',
          id,
        )
      if (
        holds(template, depth, interactive) &&
        (around.repeat || !keyed(w.repeat))
      )
        refuse(
          'rowKey',
          'Rows that can be used need a top-level, ungrouped repeat over a source with a key.',
          id,
        )
    }
    // the compiler writes a submit button only in a form with an action, so anywhere else the setting does nothing
    if (
      kind === 'button' &&
      p.type === 'submit' &&
      !around.actionForm &&
      !around.piece
    )
      refuse(
        'submit',
        'A surface submits only a form with an action, so type "submit" does nothing here. Give the form an action, or remove type.',
        id,
      )
    const runs = objects(p.runs)
    if (kind === 'field' && p.input === 'password')
      no('password', 'a password field')
    // a switch is a checkbox with a track: `surface.control` keeps its frozen message, which does not name one
    if (kind === 'field' && p.input === 'switch') no('switch', 'a switch field')
    // the surface host draws no select, fieldset, option or slider, and takes no min, max or step
    if (
      kind === 'field' &&
      (['select', 'checkbox', 'radio', 'range'].includes(p.input as string) ||
        ['min', 'max', 'step'].some(k => p[k] !== undefined))
    )
      no(
        'control',
        'a select, checkbox or radio field, or a field with a bound',
      )
    // a surface posts nothing, so a post name has nowhere to go (its own rule: `surface.control` keeps its frozen message)
    if (kind === 'field' && p.post !== undefined)
      refuse(
        'post',
        "A surface does not post its fields, so a field's post name does nothing here. Remove post.",
        id,
      )
    // a surface's mount takes no `dir` (surface/describe.ts leaves it out), so a text's direction would do nothing
    if (kind === 'text' && p.dir !== undefined)
      refuse(
        'dir',
        "A surface does not write a text's direction, so dir does nothing here. Remove dir.",
        id,
      )
    if (
      (kind === 'text' || kind === 'button') &&
      (p.lang !== undefined || runs.some(r => r.lang !== undefined))
    )
      refuse(
        'lang',
        "A surface does not write a text's language, so lang does nothing here. Remove lang.",
        id,
      )
    if (kind === 'text' && p.anchor !== undefined)
      refuse(
        'anchor',
        'A surface is not a page of its own address, so a heading there has no anchor. Remove anchor.',
        id,
      )
    // a surface menu folds on phone and draws the toggle like a page's, so the same rule holds (its own rule: no frozen message changes)
    if (kind === 'menu' && p.toggle !== undefined && p.foldOn !== 'phone')
      refuse('toggle', TOGGLE, id)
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
      p.command !== undefined ||
      (kind === 'button' && p.openOn !== undefined)
    )
      no('overlay', 'a layer or a command that opens one')
    if (isObj(p.pattern) && p.pattern.cursor !== undefined)
      no('cursor', 'a pattern that follows the pointer')
    // the arrow keys are the base script's, which a surface does not run; a plug-in kind keeps its own `keys`
    if (
      ['box', 'row', 'column', 'list'].includes(kind as string) &&
      p.keys !== undefined
    )
      no('trigger', 'a setting that moves focus with the arrow keys')
    // a surface runs no pointer or list-tools script, so these would do nothing
    if (
      [p.tag, p.chunk, p.showFirst, p.done, p.busy].some(
        v => v !== undefined,
      ) ||
      (isObj(w.bind) && w.bind.tag !== undefined)
    )
      no('trigger', 'a list, clipboard, scheme or progress setting')

    for (const t of objects(w.on)) {
      if (t.on !== 'click') no('trigger', 'a trigger other than a click')
      if (!isObj(t.do)) continue
      if ('value' in t.do || 'clear' in t.do || 'load' in t.do)
        no('trigger', 'an action on values or live data')
      if (badFile(t.do.goTo)) no('src', 'an image or file address')
      if ('open' in t.do || 'close' in t.do)
        no('overlay', 'a trigger that opens or closes a layer')
      // the list tools are a page script of their own, which a surface does not run
      if (Object.keys(t.do).some(isListTool))
        no('trigger', 'a list, clipboard, scheme or progress action')
    }

    let cursor = p.track !== undefined
    if (isObj(w.style))
      for (const [layer, v] of Object.entries(w.style))
        for (const decl of layer === 'when'
          ? objects(v).flatMap(x => whenDecls(x).map(([, d]) => d))
          : layer === 'atWidth' || layer === 'has'
            ? objects(v).map(x => x.decl)
            : [v]) {
          if (followsPointer(decl)) cursor = true
          if (pinned(decl)) no('overlay', 'a pinned or fixed block')
          if (scrolls(decl)) no('trigger', 'a style that reacts to scrolling')
        }
    if (cursor) no('cursor', 'a block that follows the pointer')
  }
  eachNode(doc, depth, check)
  // an instance's overrides and settings are not stored nodes: check what it draws
  if (doc.components.length) {
    const env = unrollEnv(doc, registry.kinds(), registry.styles())
    for (const root of [doc.header, doc.footer, ...doc.pages.map(p => p.root)])
      visit(unrollInstances(root, doc.components, env), depth, check)
  }
  return out
}

/** `action` belongs to runtime surfaces. */
export function siteActionProblems(
  doc: SiteDocument,
  registry: Registry,
): Problem[] {
  const out: Problem[] = []
  eachNode(doc, registry.limits.depth, w => {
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
