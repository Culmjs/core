/** What differs between a site and a runtime surface: `checkDocument` runs one of these two. */
import { foldsOn, whenDecls } from '../document/layers.ts'
import { MAX_DEPTH, MAX_NODES } from '../document/index.ts'
import type {
  Node,
  Problem,
  SiteDocument,
  SurfaceProfile,
} from '../document/index.ts'
import { nameOk } from '../document/app.ts'
import { PAGE_MENUS } from '../document/pageMenus.ts'
import { choices, isObj, oneOf } from '../document/rules.ts'
import { isListTool } from '../document/listTools.ts'
import { isToolName, textBad } from '../document/tools.ts'
import { DIR_CONTAINERS, kindSpec } from '../document/kinds.ts'
import { templateIndex } from '../document/tree.ts'
import { ASSET_RE, checkColor } from '../style/decl.ts'
import type { Registry } from '../registry/index.ts'
import { idOf, type Obj } from './common.ts'
import { startBad } from './consent.ts'
import {
  ANCHOR_ONLY,
  anchorsOf,
  BACKDROP_ONLY,
  CLOSEDBY_ONLY,
  EXPANDED_ONLY,
} from './opening.ts'
import { unrollEnv, unrollInstances } from './unroll.ts'
import { runLists } from '../document/whenProps.ts'

/** What `unitHover` is refused with on a text no motion splits. */
export const UNIT_HOVER =
  'A per-unit hover needs a motion that splits this text into letters or words.'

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
export function eachNode(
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
/** The refusal of `toggle` on a menu that does not fold: a site (`rows.ts`) and a surface give it in these words. */
export const TOGGLE =
  'The button style toggle only applies to a menu that folds: set foldOn to "phone", "sm", "md" or "tablet", or remove toggle.'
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
/** Whether a setting of an island the product draws could hand its code an address; one of type text is only words, which the docs tell it. */
const settingAddress = (type: string | undefined, v: unknown) =>
  type === 'asset'
    ? notAsset(v)
    : type === 'link'
      ? !isObj(v) || badFile(v)
      : type === 'color' && checkColor(v) === undefined

const linked = (w: Obj) =>
  (isObj(w.props) && w.props.link !== undefined) ||
  (isObj(w.bind) && w.bind.link !== undefined)
const actionOk = (a: unknown): a is Obj =>
  isObj(a) &&
  Object.keys(a).every(k =>
    ['name', 'description', 'value', 'moves'].includes(k),
  ) &&
  isToolName(a.name) &&
  !textBad(a.description)
const rowKey =
  'Rows that can be used need a top-level, ungrouped repeat over a source with a key.'
/** Whether a person can use it so that it reports: a form, a button, a field, a details, or a block whose state a click changes. */
const reports = (w: Obj) =>
  ['form', 'button', 'field', 'details'].includes(w.kind as string) ||
  present(w.state)
/** A half of a pair of characters is no text: it changes on its way to the server. */
const valueOk = (v: unknown) =>
  typeof v === 'string' &&
  v.length > 0 &&
  v.length <= 200 &&
  !/[\ud800-\udfff]/u.test(v)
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

/** The path of a length written in `vh`, at any depth: every authored size is an object with a `unit`, and no field takes CSS as text. */
const vhPath = (v: unknown, path = '', depth = 0): string | undefined => {
  if (typeof v !== 'object' || v === null || depth > MAX_DEPTH) return undefined
  if ((v as Obj).unit === 'vh') return path
  for (const [k, x] of Object.entries(v)) {
    const hit = vhPath(x, path ? `${path}.${k}` : k, depth + 1)
    if (hit !== undefined) return hit
  }
  return undefined
}

/** The kinds a node of this surface can be: those its profile lists that exist, without the two a surface always refuses. */
function kindsOf(registry: Registry, profile: SurfaceProfile): string[] {
  const kinds = profile.kinds.filter(
    k =>
      !['embed', 'island', 'instance'].includes(k) &&
      kindSpec(k, registry.kinds()),
  )
  if (profile.pieces?.length) kinds.push('instance')
  if (profile.islands?.length) kinds.push('island')
  return [...new Set(kinds)].slice(0, 50)
}

/** The tree's own refusals whose way out a surface refuses too (a layer to open, a motion): the rule, and what the setting needs. */
const NO_WAY_OUT = new Map<string, readonly [string, string]>([
  ...[EXPANDED_ONLY, ANCHOR_ONLY, BACKDROP_ONLY, CLOSEDBY_ONLY].map(
    m => [m, ['overlay', 'opens no layer']] as const,
  ),
  [UNIT_HOVER, ['motion', 'has no motion']] as const,
])

/** Core's advice on a setting this surface refuses as a whole, beside that refusal. */
const MOOT =
  /not a popover or dialog|the site has not declared|has no live setting|toggle-popover|command and its target go together|container with track around it/
/** Whether a problem of the tree's own checks has nothing left to say beside the surface's refusals of the same node. */
export const isMoot = (p: Problem, own: readonly Problem[]) =>
  own.some(
    o =>
      o.nodeId !== undefined &&
      o.nodeId === p.nodeId &&
      // the binding of a required box, which the tree's checks refuse in the same words
      ((o.rule === 'surface.consent' && o.path === p.path) ||
        // a node whose kind has to change is not told to complete that kind; a form in a form keeps its kind: it moves
        (o.path === 'kind'
          ? o.rule !== 'surface.nestedForm' && p.path?.startsWith('props.')
          : /^surface\.(overlay|trigger|cursor)$/.test(o.rule ?? '') &&
            MOOT.test(p.message))),
  )

/** The list of choices in a sentence without those a surface refuses. */
const without = (message: string, names: readonly string[]) =>
  names.reduce(
    (m, x) => m.replace(`, "${x}"`, '').replace(`"${x}", `, ''),
    message,
  )

/** A problem of the tree's own checks as a surface says it: it offers nothing this surface refuses (a layer, a `vh`, a site value). */
export function onSurface(
  found: Problem,
  registry: Registry,
  profile: SurfaceProfile,
): Problem {
  const p = {
    ...found,
    message: found.message
      .replace(/"vh"\|/g, '')
      .replace(/vh and vw/g, 'vw')
      .replace(
        'Use a when layer on site.<name> with hidden instead.',
        'Use a field of the row, or a when layer on a state with hidden.',
      ),
  }
  const way = NO_WAY_OUT.get(p.message)
  if (way) {
    const key = p.path?.split('.').pop()
    return {
      ...p,
      code: 'POLICY_VIOLATION',
      rule: `surface.${way[0]}`,
      message: `A surface ${way[1]}, so ${key} does nothing here. Remove ${key}.`,
    }
  }
  if (p.path === 'props.input')
    return { ...p, message: without(p.message, ['password', 'file']) }
  if (p.path?.startsWith('bind.'))
    return { ...p, message: without(p.message, ['src', 'tag']) }
  if (!p.allowed || p.path !== 'kind') return p
  const kinds = kindsOf(registry, profile)
  if (p.code === 'UNKNOWN_KIND') return { ...p, allowed: kinds }
  const allowed = p.allowed.filter(k => kinds.includes(k))
  const message = p.message.replace(
    choices(p.allowed),
    allowed.length ? choices(allowed) : 'no kind this surface has',
  )
  return {
    ...p,
    message: allowed.includes('box')
      ? message
      : message.replace(/: put the [^.]* in a box\.$/, '.'),
    allowed,
  }
}

/** How many places of one node are told for one sentence. */
const MAX_PLACES = 5

/** What a generated panel inside another product's page must not hold. */
export function surfaceProblems(
  doc: SiteDocument,
  registry: Registry,
  profile: SurfaceProfile,
): Problem[] {
  const out: Problem[] = []
  /** The places one sentence holds for in one node (a rule may have several, each its own fault): the first few are told, the last of them says how many more there are. */
  const seen = new Map<string, { at: Set<string>; last: Problem }>()
  const { depth } = registry.limits
  const refuse = (
    rule: string,
    message: string,
    nodeId?: string,
    more: Partial<Problem> = {},
  ) => {
    const key = `${rule} ${nodeId ?? ''} ${more.path === undefined ? '' : message}`
    const path = more.path ?? ''
    const told = seen.get(key)
    if (told && (told.at.has(path) || told.at.size >= MAX_PLACES))
      return void told.at.add(path)
    const last: Problem = {
      code: 'POLICY_VIOLATION',
      message,
      rule: `surface.${rule}`,
      ...(nodeId === undefined ? {} : { nodeId }),
      ...more,
    }
    out.push(last)
    if (told) {
      told.at.add(path)
      told.last = last
    } else seen.set(key, { at: new Set([path]), last })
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
  for (const k of ['hideEmails', 'print', 'url', 'redirects'] as const)
    if (doc[k] !== undefined) refuse('document', `A surface cannot set ${k}.`)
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
    'A surface has no set height, so nothing in it is sized in vh. Use px, or leave the size out.'

  const keyed = (repeat: unknown) =>
    isObj(repeat) &&
    typeof repeat.source === 'string' &&
    repeat.group === undefined &&
    !!registry.source(repeat.source)?.key

  const hosted = profile.islands ?? []
  for (const name of hosted)
    if (registry.island(name)?.drawn !== 'host')
      refuse(
        'island',
        `The profile lists the island "${name.slice(0, 40)}", which is not registered with drawn "host".`,
        undefined,
        { code: 'INVALID_DOCUMENT', path: 'profile.islands' },
      )
  const kinds = kindsOf(registry, profile)
  const check = (w: Obj, around: Around) => {
    const id = idOf(w)
    /** What it cannot have, where, and what to do: unless `fix` says more, take away the setting the path ends in. */
    const no = (
      rule: string,
      what: string,
      path: string,
      fix = `Remove ${path.split('.').pop()}.`,
      allowed?: string[],
    ) =>
      refuse(rule, `A surface cannot have ${what}. ${fix}`, id, {
        path,
        ...(allowed && { allowed: [...allowed] }),
      })
    const { kind } = w
    const OTHER = 'Use one of the allowed kinds.'
    if (kind === 'island' && (!hosted.length || around.piece))
      no('island', 'an island', 'kind', OTHER, kinds)
    else if (kind === 'island') {
      if (!hosted.includes((w.props as Obj | undefined)?.island as string))
        no(
          'island',
          'an island its profile does not list',
          'props.island',
          'Use one of the allowed islands.',
          hosted.slice(0, 50),
        )
      else if (around.repeat)
        no(
          'island',
          'an island in repeated rows',
          'kind',
          'Move it out of them.',
        )
    } else if (kind === 'embed')
      no(
        'embed',
        'an embed',
        'kind',
        'Link to its address, or use one of the allowed kinds.',
        kinds,
      )
    else if (kind === 'instance') {
      if (!own(w.component as string))
        no(
          'piece',
          'a piece its profile does not name',
          'component',
          profile.pieces?.length
            ? 'Use one of the allowed pieces.'
            : 'It names none, so remove this node.',
          Array.isArray(profile.pieces) ? profile.pieces.slice(0, 50) : [],
        )
    } else if (!profile.kinds.includes(kind as string))
      no('kind', 'a kind its profile does not list', 'kind', OTHER, kinds)
    if (w.tool !== undefined || w.acts !== undefined)
      no('tool', 'tools', w.tool !== undefined ? 'tool' : 'acts')
    if (w.live !== undefined) no('backend', 'live data', 'live')
    if (objects(w.state).some(s => s.follows !== undefined))
      refuse(
        'trigger',
        'A surface runs no form script, so a state there cannot follow a field: set it with a button.',
        id,
        { path: 'state' },
      )
    if (objects(w.state).some(s => s.lasts !== undefined))
      refuse(
        'trigger',
        'A surface runs no timer, so a state there cannot have lasts: set it back with a button.',
        id,
        { path: 'state' },
      )
    if (isObj(w.style))
      objects(w.style.when).forEach((x, i) => {
        for (const k of ['disabled', 'current'])
          if (isObj(x.props) && x.props[k] !== undefined)
            refuse(
              'trigger',
              'A surface runs no script for this: show one of two buttons with hidden.',
              id,
              { path: `style.when.${i}.props.${k}` },
            )
      })
    if (w.each !== undefined)
      no(
        'backend',
        'a layer filled by the page script',
        'each',
        'Send the row to show as values, and open the layer from an action.',
      )
    if (
      isObj(w.props) &&
      objects(w.props.runs).some(r => isObj(r.bind) && r.bind.from === 'list')
    )
      no(
        'backend',
        'a count kept by the page script',
        'props.runs',
        'Send the number as a value.',
      )
    // the children are visited on their own
    const vh = vhPath({ ...w, children: undefined })
    if (vh !== undefined) refuse('height', noHeight, id, { path: vh })
    if (w.motion !== undefined)
      no(
        'motion',
        'motion',
        'motion',
        'Remove motion; the styles animate and transition work here.',
      )
    if (w.accept !== undefined) no('accept', 'accepted findings', 'accept')
    if (
      w.required === true &&
      (around.repeat || around.conditional || conditional(w))
    )
      refuse(
        'required',
        'A required node cannot be in repeated rows or under a show condition.',
        id,
        { path: 'required' },
      )

    const p = isObj(w.props) ? w.props : {}
    /** The first of these props that is set, as a path, and all of them, for the sentence. */
    const setOf = (keys: string[], more: string[] = []) => {
      const set = keys.filter(k => p[k] !== undefined)
      return set.length
        ? {
            path: `props.${set[0]}`,
            fix: `Remove ${[...set, ...more].join(' and ')}.`,
          }
        : undefined
    }
    if (w.action !== undefined) {
      if (!actionOk(w.action))
        refuse(
          'action',
          'An action is a name, a plain-text description and, on a button, a value or moves.',
          id,
          { code: 'INVALID_DOCUMENT', path: 'action' },
        )
      else if (!reports(w))
        refuse(
          'action',
          'Only a form, a button, a field, a details or a block with a state can have an action.',
          id,
          { path: 'action' },
        )
      else if (
        (w.action.value !== undefined || w.action.moves !== undefined) &&
        kind !== 'button'
      )
        refuse(
          'action',
          "Only a button's action has a value. A field and a state report their own.",
          id,
          {
            path: `action.${w.action.value !== undefined ? 'value' : 'moves'}`,
          },
        )
      else if (w.action.moves !== undefined && w.action.moves !== 'row')
        refuse('action', 'moves is "row", or leave it out.', id, {
          path: 'action.moves',
        })
      else if (w.action.moves && w.action.value !== undefined)
        refuse(
          'action',
          'A button that moves its row reports the row, so it has no value. Remove value.',
          id,
          { path: 'action.value' },
        )
      else if (w.action.moves && !around.repeat && !around.piece)
        refuse('rowKey', rowKey, id, { path: 'action.moves' })
      else if (w.action.value !== undefined && !valueOk(w.action.value))
        refuse(
          'action',
          "An action's value is a text of 1 to 200 characters.",
          id,
          { path: 'action.value' },
        )
    }
    if (around.actionForm && isField(w) && !nameOk(p.key))
      refuse('fieldKey', 'A field of a form with an action needs a key.', id, {
        path: 'props.key',
      })
    if (kind === 'form' && around.forms)
      refuse(
        'nestedForm',
        'A form cannot be inside another form. Move it outside the form.',
        id,
        { path: 'kind' },
      )
    if (kind === 'form' && w.action !== undefined && !hasSubmit(w, depth))
      refuse(
        'submit',
        'A form with an action needs a button with no action, trigger or link, and not of type "button", outside repeated rows and show conditions.',
        id,
        { path: 'children' },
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
        { path: 'action' },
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
          { path: 'repeat' },
        )
      if (
        holds(template, depth, interactive) &&
        (around.repeat || !keyed(w.repeat))
      )
        refuse('rowKey', rowKey, id, { path: 'repeat' })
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
        { path: 'props.type' },
      )
    /** Where a run holds one of these keys. */
    const inRun = (key: string) => {
      for (const [at, runs] of runLists(w as unknown as Node)) {
        const i = runs.findIndex(r => isObj(r) && key in r)
        if (i >= 0) return `${at}.${i}.${key}`
      }
    }
    if (kind === 'field' && p.input === 'password')
      no(
        'password',
        'a password field',
        'props.input',
        'Remove the field: a password is asked for on a page of the product.',
      )
    else {
      const start = startBad(w as unknown as Node)
      if (start) refuse('consent', start[1], id, { path: start[0] })
    }
    if (kind === 'field' && p.input === 'file')
      no(
        'file',
        'a field that takes a file',
        'props.input',
        'Remove the field: a surface sends JSON, which holds no file.',
      )
    // a surface posts nothing, so a post name has nowhere to go
    if (kind === 'field' && p.post !== undefined)
      refuse(
        'post',
        "A surface does not post its fields, so a field's post name does nothing here. Remove post.",
        id,
        { path: 'props.post' },
      )
    if (kind === 'field' && p.calendar !== undefined)
      refuse(
        'trigger',
        "A surface runs no date script, so a field there takes the browser's calendar: remove calendar.",
        id,
        { path: 'props.calendar' },
      )
    if (
      kind === 'field' &&
      (p.orientation === 'vertical' || Array.isArray(p.value))
    )
      refuse(
        'range',
        'A surface draws a range that lies flat and has one handle.',
        id,
        { path: Array.isArray(p.value) ? 'props.value' : 'props.orientation' },
      )
    if (kind === 'field')
      for (const k of ['days', 'min', 'max'])
        if (k === 'days' ? p.days !== undefined : p[k] === 'today')
          refuse('trigger', 'A surface runs no date script: give a date.', id, {
            path: `props.${k}`,
          })
    // a surface's mount takes no `dir` (surface/describe.ts leaves it out), so a text's direction would do nothing
    if (kind === 'text' && p.dir !== undefined)
      refuse(
        'dir',
        "A surface does not write a text's direction, so dir does nothing here. Remove dir.",
        id,
        { path: 'props.dir' },
      )
    if (kind === 'text' || kind === 'button') {
      const path = p.lang !== undefined ? 'props.lang' : inRun('lang')
      if (path)
        refuse(
          'lang',
          "A surface does not write a text's language, so lang does nothing here. Remove lang.",
          id,
          { path },
        )
    }
    if (p.announce !== undefined)
      refuse(
        'trigger',
        'A surface announces its own changes: remove announce.',
        id,
        { path: 'props.announce' },
      )
    if (p.role === 'status' && oneOf(kind, DIR_CONTAINERS))
      refuse(
        'trigger',
        'A surface announces its own changes: remove the role "status".',
        id,
        { path: 'props.role' },
      )
    if (p.current === 'auto')
      refuse(
        'current',
        'A surface has no pages, so no link in it is the open one: remove current.',
        id,
        { path: 'props.current' },
      )
    if (kind === 'text' && p.anchor !== undefined)
      refuse(
        'anchor',
        'A surface is not a page of its own address, so a heading there has no anchor. Remove anchor.',
        id,
        { path: 'props.anchor' },
      )
    // a surface menu folds and draws the toggle like a page's, so the same rule holds (its own rule: no frozen message changes)
    if (kind === 'menu' && p.toggle !== undefined && !foldsOn(p.foldOn))
      refuse('toggle', TOGGLE, id, { path: 'props.toggle' })
    if (kind === 'menu' && oneOf(p.which, PAGE_MENUS))
      refuse(
        'menu',
        `A surface is one page, so a menu with "which": "${String(p.which)}" has nothing to list: remove it.`,
        id,
        { path: 'props.which' },
      )
    const math = inRun('math')
    if (math) no('math', 'math', math, 'Write it as text.')
    const file = [
      p.src !== undefined && 'props.src',
      isObj(w.bind) && w.bind.src !== undefined && 'bind.src',
      notAsset(p.assetId) && 'props.assetId',
      notAsset(p.poster) && 'props.poster',
      badFile(p.link) && 'props.link.file',
      badFile(p.viewAll) && 'props.viewAll.file',
      ...runLists(w as unknown as Node).flatMap(([at, runs]) =>
        runs.map(
          (r, i) => isObj(r) && badFile(r.link) && `${at}.${i}.link.file`,
        ),
      ),
    ].find(x => typeof x === 'string')
    const FILE =
      'Name a file the product supplies by its plain id (an image takes it as assetId), or leave it out.'
    if (file) no('src', 'an image or file address', file, FILE)
    if (kind === 'island' && isObj(p.settings)) {
      const types = new Map(
        registry
          .island(p.island as string)
          ?.settings?.map(s => [s.key, s.type] as const),
      )
      for (const [key, v] of Object.entries(p.settings))
        if (settingAddress(types.get(key), v))
          no(
            'src',
            types.get(key) === 'color'
              ? 'a colour Culm does not know'
              : 'an image or file address',
            `props.settings.${key}`,
            types.get(key) === 'color'
              ? 'Write #rrggbb, #rrggbbaa or a colour name of the look such as brand, or leave it out.'
              : FILE,
          )
    }
    const LAYER = ['layer', 'opens', 'command']
    if (kind === 'button') LAYER.push('openOn')
    // what is left behind without the layer is refused next, so it is named with it
    const layer =
      setOf(LAYER) &&
      setOf(
        [...LAYER, 'closedBy'],
        [
          ...(isObj(w.style) && w.style.expanded !== undefined
            ? ['style.expanded']
            : []),
          ...(isObj(w.style) &&
          isObj(w.style.base) &&
          w.style.base.backdrop !== undefined
            ? ['style.base.backdrop']
            : []),
          ...anchorsOf(w).map(l => `style.${l}.anchor`),
        ],
      )
    if (layer)
      no(
        'overlay',
        'a layer or a command that opens one',
        layer.path,
        `${layer.fix} To show and hide a block, let a click toggle a state.`,
      )
    if (kind === 'list' && p.search !== undefined)
      refuse(
        'trigger',
        'A surface has no pages to search: remove search.',
        id,
        { path: 'props.search' },
      )
    if (isObj(p.pattern) && p.pattern.cursor !== undefined)
      no('cursor', 'a pattern that follows the pointer', 'props.pattern.cursor')
    if (
      isObj(w.style) &&
      isObj(w.style.base) &&
      w.style.base.arrow !== undefined
    )
      no(
        'overlay',
        'a block that points at the button of a popover',
        'style.base.arrow',
      )
    // the arrow keys are the base script's, which a surface does not run; a plug-in kind keeps its own `keys`
    if (
      ['box', 'row', 'column', 'list'].includes(kind as string) &&
      p.keys !== undefined
    )
      no(
        'trigger',
        'a setting that moves focus with the arrow keys',
        'props.keys',
      )
    if (kind === 'button' && p.shortcut !== undefined)
      no('trigger', 'a key that presses a button', 'props.shortcut')
    // the base script starts a film, and a surface does not run it
    if (kind === 'video') {
      const film = setOf(['autoplay', 'playing'])
      if (film)
        no(
          'trigger',
          'a film that starts by itself',
          film.path,
          `${film.fix} Leave its controls on, or let a button play it.`,
        )
    }
    // a surface runs no pointer or list-tools script, so these would do nothing
    const tools = setOf(['tag', 'chunk', 'showFirst', 'done', 'busy'])
    const TOOLS = 'a list, clipboard, scheme or progress setting'
    if (tools) no('trigger', TOOLS, tools.path, tools.fix)
    else if (isObj(w.bind) && w.bind.tag !== undefined)
      no('trigger', TOOLS, 'bind.tag')

    const CLICK =
      'A click can set, toggle or step a state, scroll to a node or go to a link.'
    for (const [i, t] of (Array.isArray(w.on) ? w.on : []).entries()) {
      if (!isObj(t)) continue
      if (t.on !== 'click')
        no(
          'trigger',
          'a trigger other than a click',
          `on.${i}.on`,
          'Write "click", or remove the trigger.',
        )
      if (!isObj(t.do)) continue
      const does = (test: (k: string) => boolean) => {
        const k = Object.keys(t.do as Obj).find(test)
        return k && `on.${i}.do.${k}`
      }
      const value = does(k => ['value', 'clear', 'load'].includes(k))
      if (value) no('trigger', 'an action on values or live data', value, CLICK)
      if (badFile(t.do.goTo))
        no('src', 'an image or file address', `on.${i}.do.goTo.file`, FILE)
      const opens = does(k => k === 'open' || k === 'close')
      if (opens)
        no('overlay', 'a trigger that opens or closes a layer', opens, CLICK)
      // the list tools are a page script of their own, which a surface does not run
      const tool = does(isListTool)
      if (tool)
        no(
          'trigger',
          'a list, clipboard, scheme or progress action',
          tool,
          CLICK,
        )
    }

    const CURSOR = 'a block that follows the pointer'
    if (p.track !== undefined) no('cursor', CURSOR, 'props.track')
    if (isObj(w.style))
      for (const [layer, v] of Object.entries(w.style))
        for (const [at, decl] of layer === 'when'
          ? objects(v).flatMap((x, i) =>
              whenDecls(x).map(([k, d]) => [`when.${i}.${k}`, d] as const),
            )
          : layer === 'atWidth' || layer === 'has'
            ? objects(v).map((x, i) => [`${layer}.${i}.decl`, x.decl] as const)
            : [[layer, v] as const]) {
          if (!isObj(decl)) continue
          const path = `style.${at}`
          if (followsPointer(decl))
            no(
              'cursor',
              CURSOR,
              `${path}.${decl.follow !== undefined ? 'follow' : 'spotlight'}`,
            )
          if (pinned(decl))
            no(
              'overlay',
              'a pinned or fixed block',
              `${path}.${decl.pin !== undefined ? 'pin' : 'position'}`,
            )
          // laid over a button, it would show other words and let the click through to it
          if (decl.pointerEvents === 'none')
            no(
              'overlay',
              'a block that lets a click through',
              `${path}.pointerEvents`,
            )
          if (scrolls(decl))
            no(
              'trigger',
              'a style that reacts to scrolling',
              `${path}.appearAfter`,
            )
        }
  }
  eachNode(doc, depth, check)
  // an instance's overrides and settings are not stored nodes: check what it draws
  if (doc.components.length) {
    const env = unrollEnv(doc, registry.kinds(), registry.styles())
    for (const root of [doc.header, doc.footer, ...doc.pages.map(p => p.root)])
      visit(unrollInstances(root, doc.components, env), depth, check)
  }
  for (const { at, last } of seen.values()) {
    const more = at.size - MAX_PLACES
    if (more > 0)
      last.message += ` The same is wrong in ${more} more ${more === 1 ? 'place' : 'places'} of this block.`
  }
  return out
}
