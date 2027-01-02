/**
 * Where each declared tool and act comes from: every origin rule, for `toolsOf` and for validation. It is in `validate` rather than
 * `registry` because it reads the composed trees, and `unrollInstances` is above the registry.
 */
import {
  walk,
  type Link,
  type Node,
  type SiteDocument,
  type Tool,
  type ToolField,
} from '../document/index.ts'
import { LAYERS, isOff } from '../document/kinds.ts'
import { flatReplies, nameOk } from '../document/app.ts'
import { resolveHas } from '../document/has.ts'
import { isObj } from '../document/rules.ts'
import { pathOf } from '../document/sections.ts'
import {
  actName,
  fieldRole,
  fieldType,
  postedName,
  settingType,
} from '../document/tools.ts'
import { shownAtLayout } from '../document/visibility.ts'
import { valuesOf } from '../document/follows.ts'
import type { Registry } from '../registry/index.ts'
import { islandProblems, runsIn, type IslandAct } from '../registry/island.ts'
import {
  chain,
  isFormSpot,
  onlyReads,
  putsAway,
  quiet,
  fillSends,
  sendsAlone,
  stirs,
  turns,
  triggers,
  type Spot,
} from './effects.ts'
import { unrollEnv, unrollInstances, type Budget } from './unroll.ts'

/** `left`: the required fields that are no parameter, which the visitor must set before the form can go. */
export type Origin =
  | {
      kind: 'liveForm' | 'staticForm'
      form: Node
      fields: Node[]
      left: Node[]
      asked?: ReadonlyMap<Node, Asked>
    }
  | {
      kind: 'triggerLoaded'
      node: Node
      fire: Node
      fields: Node[]
      left: Node[]
      asked?: ReadonlyMap<Node, Asked>
      /** Its own request writes nothing, whatever else a call sets off. */
      reads: boolean
      class: 'read' | 'page' | 'send'
    }
  /** A click trigger, or the button's own command, that only changes the page. */
  | { kind: 'clickTrigger'; node: Node }
  /** A link, or a click that does `goTo`, to a page of the site. */
  | { kind: 'link'; node: Node }
  /** A button in the rows of `list` that sets a site value from its row's `field`, and may then load a block. */
  | {
      kind: 'rowButton'
      node: Node
      list: Node
      field: string
      type: 'string' | 'number' | 'boolean'
      class: 'page' | 'send'
    }
  | { kind: 'islandActs'; node: Node; acts: OfferedAct[] }

/** An act as a page offers it, under the name and description it has there; `act` is the island's own name for it. */
type OfferedAct = IslandAct & { act: string }

export type Reason =
  | 'noOrigin'
  | 'manyOrigins'
  /** Its triggers or form setting make none of the origins. */
  | 'notOffered'
  | 'secondTrigger'
  /** Its link leads to a file, an email or another site. */
  | 'linkAway'
  /** Its link is a field of the data. */
  | 'linkBound'
  | 'noFire'
  | 'manyFires'
  | 'fireSecondTrigger'
  | 'fireInRepeat'
  | 'fireHidden'
  /** It is a disabled button, or the button that loads it is. */
  | 'off'
  | 'fireOff'
  /** Every submit button of the form it sends is disabled. */
  | 'submitOff'
  /** Two fields of a static form post under one name; `field` is the second. */
  | 'sharedName'
  /** Two parameters fill one field (the tool table gives them one key); `field` is the second's. */
  | 'sharedControl'
  /** `field` has no description, label or placeholder. */
  | 'undescribed'
  /** A required checkbox or switch `field` is the visitor's to set, and the form does not wait for them. */
  | 'consent'
  /** A required radio `field` with no starting value is no parameter, and the form does not wait for the visitor. */
  | 'unfillable'
  /** The node, or its fire node, is on or inside a form that holds a password `field`. */
  | 'password'
  /** The same, of a range whose value is a list. */
  | 'handles'
  /** The same, of a field that takes a file. */
  | 'file'
  /** The block a row's button loads does not wait for a trigger, or has a field in or around it. */
  | 'rowSends'
  /** Its form asks the visitor to confirm, but something else than their press sends it. */
  | 'unconfirmed'
  /** Its form asks the visitor to confirm, but a change of its `field` makes another block send. */
  | 'fieldSends'
  | 'actsNotIsland'
  | 'actsAndTool'
  | 'actUndeclared'
  /** The island's own declaration has problems, which the island checks report. */
  | 'badIsland'

export type Found = {
  /** As composed: a component part has the id `<use>.<part>`. */
  node: Node
  /** Something around it repeats. */
  inRepeat: boolean
  /** How often the component it came from is used on the page; 1 for a node of the page itself. */
  uses: number
  /** Hidden on every layout, by itself or by something around it. */
  hidden: boolean
} & ({ origin: Origin } | { reason: Reason; field?: Node })

export type JsonSchema = {
  type: 'object'
  /** What the visitor must set on the page, by the words it shows. */
  description?: string
  properties: Record<
    string,
    {
      type: 'string' | 'number' | 'boolean'
      description: string
      enum?: (string | number)[]
      minimum?: number
      maximum?: number
      format?: 'date' | 'email'
      multipleOf?: number
      maxLength?: number
      /** What the field starts with. */
      default?: string | number | boolean
    }
  >
  required?: string[]
}

export type ToolEntry = {
  name: string
  description: string
  input: JsonSchema
  class: 'read' | 'page' | 'send'
  /** The node that carries the declaration. */
  node: string
  /** The node whose trigger loads a live node. */
  fire?: string
  confirm?: 'visitor'
  returns?: 'text' | string[]
  /** It stands for acts an island offers while the page is open: each is a tool named `<name>.<act>`, which nothing can list before. */
  changes?: true
}

/** A tool and how it is performed on its page. */
export type ToolPlan = ToolEntry & {
  kind: 'click' | 'form' | 'trigger' | 'act'
  /** A live form or a trigger-loaded tool. */
  live: boolean
  /** How each parameter's field is found: by its `data-key`, or by the name it posts under. */
  params: { name: string; by: 'key' | 'name'; value: string }[]
  /** The state a click changes. */
  state?: string
  /** What a click does to the rows of a list (`filter`, `more`, `turn`, `sort`), or `scheme`. */
  verb?: string
  /** An island's act: the name the island hears. */
  act?: string
  /** The tool's own questions, each as the input that checks it. */
  asks?: Record<string, Record<string, unknown>>
  /** It goes to another page or part, whose address the call answers. */
  goes?: true
  /** The list whose rows hold the button it presses, and the field that says which row. */
  rows?: { list: string; field: string }
  /** The site values it answers with: those `then` stores, and those `else` does. */
  values?: [string[], string[]]
}

/** Marks a node of a composed tree with the component it was copied from. */
const FROM = '__from'
const LAYOUTS = ['desktop', 'tablet', 'phone'] as const

const hidden = (s: Spot) => {
  const around = chain(s)
  return !LAYOUTS.some(l => around.every(a => shownAtLayout(a.node, l)))
}
const lists = (s: Spot) => chain(s.up).filter(a => a.node.repeat !== undefined)
const repeated = (s: Spot) => lists(s).length > 0
const declares = (n: Node) => n.tool !== undefined || n.acts !== undefined

/** The header, the page and the footer with every component use unrolled, and the declarations a use itself carries, which the unroll drops. */
export function compose(doc: SiteDocument, registry: Registry, pageId: string) {
  const page = doc.pages.find(p => p.id === pageId)
  if (!page) return
  const ids = new Map(doc.components.map(c => [c.root, c.id]))
  const calls = new Map<string, number>()
  const marked = new Map<Node, Node>()
  const dropped: Spot[] = []
  const spots: Spot[] = []
  const visit = (node: Node, up: Spot | null, into: Spot[], uses = false) => {
    const spot = { node, up }
    if (!uses || (node.kind === 'instance' && declares(node))) into.push(spot)
    for (const k of node.children ?? []) visit(k, spot, into, uses)
  }
  const env = {
    ...unrollEnv(doc, registry.kinds(), registry.styles()),
    masterRoot: (root: Node) => {
      const id = ids.get(root)!
      // a use written inside a master loses its own declaration the same way; reported once, however often the master is used
      if (!calls.has(id)) visit(root, null, dropped, true)
      calls.set(id, (calls.get(id) ?? 0) + 1)
      let copy = marked.get(root)
      if (!copy) {
        copy = structuredClone(root)
        walk(copy, n => void Object.assign(n, { [FROM]: id }))
        marked.set(root, copy)
      }
      // the unroll copies it for each use
      return copy
    },
    // it repeats as often as the component the use is in, and not as the part's
    toolOf: (part: Node, use: Node) =>
      void Object.assign(part, {
        [FROM]: (use as Node & { [FROM]?: string })[FROM],
      }),
  }
  const budget: Budget = { n: 0, over: false }
  for (const root of [doc.header, page.root, doc.footer]) {
    visit(root, null, dropped, true)
    // a `has` entry that hides a block counts as its base layer does
    visit(
      resolveHas(unrollInstances(root, doc.components, env, budget)),
      null,
      spots,
    )
  }
  const uses = (n: Node) =>
    calls.get((n as Node & { [FROM]?: string })[FROM]!) ?? 1
  return { spots, dropped, uses }
}

type Composed = ReturnType<typeof compose>

/** Each checkbox or radio of a static form, as composed (a component part has the id `<use>.<part>`), that posts under a name another field of its form posts under too (a form holds no list, so no field of it repeats). A tick box hidden on every layout can never be ticked, so it posts nothing. A text field hidden by its style still posts. */
export function sharedPostNames(page: Composed): Node[] {
  if (!page) return []
  const tick = (n: Node) =>
    n.props?.input === 'checkbox' ||
    n.props?.input === 'radio' ||
    n.props?.input === 'switch'
  const out: Node[] = []
  for (const form of page.spots) {
    if (form.node.kind !== 'form' || isObj(form.node.live)) continue
    const posting: Node[] = []
    for (const s of page.spots) {
      if (s.node.kind !== 'field') continue
      if (chain(s.up).includes(form) && !(tick(s.node) && hidden(s)))
        posting.push(s.node)
    }
    const name = (n: Node) => postedName({ ...n.props })
    // an explicit post name is unique in its form; the four default names may repeat, as they always could
    for (const n of posting)
      if (
        (tick(n) || nameOk(n.props?.post)) &&
        posting.filter(f => name(f) === name(n)).length > 1
      )
        out.push(n)
  }
  return out
}

/** Each field of a page, as composed (component uses unrolled, with their overrides, variants and set values), that has a `post` name. */
export function postedFields(page: Composed): Node[] {
  return page
    ? page.spots
        .filter(
          s => s.node.kind === 'field' && s.node.props?.post !== undefined,
        )
        .map(s => s.node)
    : []
}

/** Each field of a page, as composed, that has a `post` name but is in a live form or in no form: only a static form posts to an address, so the name would do nothing. */
export function strayPosts(page: Composed): Node[] {
  if (!page) return []
  return page.spots
    .filter(s => s.node.kind === 'field' && s.node.props?.post !== undefined)
    .filter(s => {
      const form = chain(s.up).find(a => a.node.kind === 'form')
      return !form || isObj(form.node.live)
    })
    .map(s => s.node)
}

const found = (s: Spot, uses: number) => ({
  node: s.node,
  inRepeat: repeated(s),
  uses,
  hidden: hidden(s),
})

/** Every node of a page, header and footer that declares a tool or acts, with its one origin or why it has none. */
export function originsOf(
  doc: SiteDocument,
  registry: Registry,
  pageId: string,
): Found[] {
  const page = compose(doc, registry, pageId)
  if (!page) return []
  const { spots, dropped, uses } = page
  return [
    ...dropped.map(s => ({
      ...found(s, 1),
      reason: (s.node.tool === undefined
        ? 'actsNotIsland'
        : 'noOrigin') as Reason,
    })),
    ...spots
      .filter(s => declares(s.node))
      .map(s => ({
        ...found(s, uses(s.node)),
        ...originOf(doc, registry, spots, s),
      })),
  ]
}

type Judged = { origin: Origin } | { reason: Reason; field?: Node }

/** The fields of a form; by default the nearest one at or above a node. */
function fieldsBy(
  spot: Spot,
  spots: Spot[],
  form = chain(spot).find(isFormSpot),
) {
  return form
    ? spots.filter(s => s.node.kind === 'field' && chain(s).includes(form))
    : []
}
// the outermost form, which holds the fields of every form around the node
const noTypeBy = (spot: Spot, spots: Spot[]) =>
  fieldsBy(spot, spots, chain(spot).findLast(isFormSpot)).find(
    s => fieldType({ ...s.node.props }) === 'refused',
  )?.node
/** The password, the range with several handles or the file field in the form around a node. */
const refusedBy = (spot: Spot, spots: Spot[]): Judged | undefined => {
  const field = noTypeBy(spot, spots)
  return (
    field && {
      reason:
        field.props?.input === 'password' || field.props?.input === 'file'
          ? field.props.input
          : 'handles',
      field,
    }
  )
}

/** Whether a button submits the form it is in, by the rule the compiler writes `type="submit"` by (`button` in compile/elementsText.ts). */
export const submitsForm = (n: Node) => {
  const p = n.props ?? {}
  return (
    n.kind === 'button' &&
    p.link === undefined &&
    n.bind?.link === undefined &&
    p.tabs !== 'tab' &&
    p.type !== 'button' &&
    (p.command === undefined ||
      (p.command === 'close' && p.type === 'submit')) &&
    !triggers(n).some(t => t.on === 'click')
  )
}
/** Whether a form has submit buttons and all are disabled: a visitor cannot send it, while a tool's `requestSubmit` would. */
const submitOff = (form: Spot, spots: Spot[]) => {
  const all = spots.filter(
    s => submitsForm(s.node) && chain(s).find(isFormSpot) === form,
  )
  return all.length > 0 && all.every(s => isOff(s.node))
}

/** A required checkbox or switch: consent, which only the visitor gives. */
const consents = ({ props }: Node) =>
  props?.required === true && fieldType({ ...props }) === 'boolean'
/** A required field the browser refuses until something is written; a slider always has a value. */
const startsEmpty = ({ props }: Node) =>
  props?.required === true && !props.value && props.input !== 'range'

/** Whether a click on the node does more than its one trigger `d`: it follows a link, or runs a command of its own. */
const alsoActs = (n: Node, d: unknown) =>
  n.props?.link !== undefined ||
  n.bind?.link !== undefined ||
  // `open` and `close` are held to `offered`'s rule: their command is the trigger itself
  (n.props?.command !== undefined &&
    !(isObj(d) && ('open' in d || 'close' in d)))

/** A field that a state following another field hides: the fields that state looks at, and in words when the field is asked. */
type Asked = { after: Node[]; when: string }
function askedOf(form: Node, fields: Spot[], spots: Spot[]) {
  const asked = new Map<Node, Asked>()
  for (const s of fields)
    for (const a of chain(s)) {
      const hides = (
        Array.isArray(a.node.style?.when) ? a.node.style.when : []
      ).filter(x => x.decl?.hidden !== undefined)
      for (const name of new Set(hides.map(x => x.state))) {
        const holder = chain(a).find(h =>
          h.node.state?.some(x => x.name === name),
        )
        const state = holder?.node.state?.find(x => x.name === name)
        const by = spots.find(
          x => x.node.id === state?.follows && chain(x).includes(holder!),
        )
        if (!state || !by) continue
        const shows = valuesOf(state).filter(
          v =>
            !(
              hides.findLast(x => x.state === name && x.is === v)?.decl
                ?.hidden ?? a.node.style?.base?.hidden === true
            ),
        )
        const had = asked.get(s.node)
        const after = spots
          .filter(x => x.node.kind === 'field' && chain(x).includes(by))
          .map(x => x.node)
        const when =
          by.node.kind === 'field'
            ? `${wordOf(form, by.node)} is ${shows.join(' or ')}`
            : 'the questions before it are answered'
        asked.set(s.node, {
          after: [...(had?.after ?? []), ...after],
          when: had ? `${had.when} and ${when}` : when,
        })
      }
    }
  return asked
}
/** What a tool calls a field: the name it is sent under, else its label. */
const wordOf = (form: Node, field: Node): string => {
  const sent = isObj(form.live)
    ? Object.entries(form.live.send ?? {}).find(
        ([, v]) => isObj(v) && 'field' in v && v.field === field.props?.key,
      )?.[0]
    : postedName({ ...field.props })
  return sent ?? `"${describe(field) ?? ''}"`
}

function originOf(
  doc: SiteDocument,
  registry: Registry,
  spots: Spot[],
  spot: Spot,
): Judged {
  const { node } = spot
  // the fields of the form the node is on or inside
  const inForm = fieldsBy(spot, spots)
  const refused = refusedBy(spot, spots)
  if (refused) return refused

  if (node.acts !== undefined) {
    if (node.tool !== undefined) return { reason: 'actsAndTool' }
    const def =
      node.kind === 'island'
        ? registry.island(node.props?.island as string)
        : undefined
    if (!def || runsIn(def, node.props) !== 'page')
      return { reason: 'actsNotIsland' }
    if (islandProblems(def).length) return { reason: 'badIsland' }
    const acts = Array.isArray(node.acts)
      ? node.acts.map(x => {
          const own = def.acts?.find(a => a.name === actName(x))
          return (
            own && {
              ...own,
              ...(isObj(x) && typeof x.name === 'string' && { name: x.name }),
              ...(isObj(x) &&
                typeof x.description === 'string' && {
                  description: x.description,
                }),
              act: own.name,
            }
          )
        })
      : [undefined]
    return acts.every(a => a !== undefined)
      ? { origin: { kind: 'islandActs', node, acts } }
      : { reason: 'actUndeclared' }
  }

  const on = triggers(node)
  const clicks = on.filter(t => t.on === 'click')
  const goes = clicks
    .map(t => t.do)
    .find((d): d is { goTo: Link } => isObj(d) && 'goTo' in d)
  const links = node.props?.link !== undefined || node.bind?.link !== undefined
  // beside a click trigger, a command of its own is one thing more than the tool runs
  const commands =
    !clicks.length &&
    node.kind === 'button' &&
    node.props?.opens !== undefined &&
    node.props.command !== undefined
  const picks = clicks.filter(
    t =>
      isObj(t.do) && 'to' in t.do && isObj(t.do.to) && t.do.to.from === 'item',
  )
  if (node.kind === 'button' && picks.length && lists(spot).length === 1)
    return rowButton(doc, spots, spot, clicks, picks[0]!)
  const isForm = node.kind === 'form'
  const kinds = [
    isForm && node.live?.load === 'submit' && 'liveForm',
    // a submit trigger runs beside the post (or stops it), and the page's scripts stop a native submit on a form with a live node at or inside it
    isForm &&
      !on.some(t => t.on === 'submit') &&
      !spots.some(s => s.node.live !== undefined && chain(s).includes(spot)) &&
      'staticForm',
    node.live?.load === 'trigger' && 'triggerLoaded',
    (commands || clicks.some(t => offered(t.do, node, spots))) &&
      'clickTrigger',
    (goes || (links && !clicks.length && !commands)) && 'link',
  ].filter(k => typeof k === 'string') as Origin['kind'][]
  if (kinds.length > 1) return { reason: 'manyOrigins' }
  const kind = kinds[0]
  if (!kind) return { reason: on.length ? 'notOffered' : 'noOrigin' }

  if ((kind === 'clickTrigger' || kind === 'link') && isOff(node))
    return { reason: 'off' }
  if (kind === 'link') {
    if (
      clicks.length > 1 ||
      node.props?.command !== undefined ||
      (goes && alsoActs(node, goes))
    )
      return { reason: 'secondTrigger' }
    if (!goes && node.bind?.link !== undefined) return { reason: 'linkBound' }
    return onSite(goes ? goes.goTo : node.props!.link, doc)
      ? { origin: { kind, node } }
      : { reason: 'linkAway' }
  }
  if (commands)
    return links || node.props!.type === 'submit'
      ? { reason: 'secondTrigger' }
      : { origin: { kind: 'clickTrigger', node } }
  if (kind === 'clickTrigger')
    return clicks.length > 1 || alsoActs(node, clicks[0]!.do)
      ? { reason: 'secondTrigger' }
      : { origin: { kind, node } }
  // a submit trigger would run beside the load
  if (kind === 'liveForm' && on.some(t => t.on === 'submit'))
    return { reason: 'secondTrigger' }

  if (isForm && kind !== 'triggerLoaded' && submitOff(spot, spots))
    return { reason: 'submitOff' }

  // a disabled field is not read: the browser leaves it out of a post and the live script out of a send
  const enabled = inForm.filter(s => s.node.props?.disabled !== true)
  const shown = enabled
    .filter(s => !hidden(s) && !consents(s.node))
    .map(s => s.node)
  const sent = Object.values(node.live?.send ?? {})
  const read = shown.filter(
    f =>
      nameOk(f.props?.key) &&
      sent.some(v => isObj(v) && 'field' in v && v.field === f.props!.key),
  )
  // whose required tick would stop the request
  let asks = enabled
  let origin: Origin
  if (kind === 'triggerLoaded') {
    const loads = (n: Node) =>
      triggers(n).find(
        t =>
          (t.on === 'click' || t.on === 'submit') &&
          isObj(t.do) &&
          'load' in t.do &&
          t.do.load === node.id,
      )
    const fires = spots.filter(s => s.node !== node && loads(s.node))
    // the tool is run through the fire node, so its form counts too
    const there = fires.map(s => refusedBy(s, spots)).find(Boolean)
    if (there) return there
    if (fires.length !== 1)
      return { reason: fires.length ? 'manyFires' : 'noFire' }
    const fire = fires[0]!.node
    const load = loads(fire)!
    if (
      triggers(fire).filter(t => t.on === load.on).length > 1 ||
      // its own live node would run on the same event (only `submit` is an event a load shares with a trigger)
      fire.live?.load === load.on ||
      alsoActs(fire, load.do)
    )
      return { reason: 'fireSecondTrigger' }
    // the node's own placement is the nearer cause, and `placedBad` names it
    if (repeated(fires[0]!) && !repeated(spot))
      return { reason: 'fireInRepeat' }
    if (hidden(fires[0]!) && !hidden(spot)) return { reason: 'fireHidden' }
    if (isOff(fire)) return { reason: 'fireOff' }
    if (load.on === 'submit' && submitOff(fires[0]!, spots))
      return { reason: 'submitOff' }
    if (load.on === 'submit') asks = [...asks, ...fieldsBy(fires[0]!, spots)]
    origin = {
      kind,
      node,
      fire,
      fields: read,
      left: [],
      reads: onlyReads(node, doc),
      class:
        !onlyReads(node, doc) ||
        // a call that fills the field sets its triggers off
        read.some(f => triggers(f).some(t => !quiet(t.do, { doc, spots })))
          ? 'send'
          : putsAway(node, spots) ||
              stirs({ doc, spots }) ||
              read.some(f => turns(f, { doc, spots }))
            ? 'page'
            : 'read',
    }
  } else
    origin = {
      kind: kind as 'liveForm' | 'staticForm',
      form: node,
      fields: kind === 'liveForm' ? read : shown,
      left: [],
    }

  const asked = askedOf(node, inForm, spots)
  if (asked.size) origin = { ...origin, asked } as Origin

  const names = new Set<string>()
  const keys = new Set<string>()
  for (const { name, field, key } of paramsOf(origin)) {
    if (names.has(name)) return { reason: 'sharedName', field }
    if (keys.has(key)) return { reason: 'sharedControl', field }
    names.add(name)
    keys.add(key)
    if (!describe(field)) return { reason: 'undescribed', field }
  }
  const filled = paramsOf(origin).map(p => p.field)
  const left = enabled
    .map(s => s.node)
    .filter(n => consents(n) || (startsEmpty(n) && !filled.includes(n)))
  const judged = { origin: { ...origin, left } }
  if (kind !== 'triggerLoaded' && node.tool?.confirm === 'visitor') {
    if (goesAlone(node, spots)) return { reason: 'unconfirmed' }
    const alone = enabled.find(f => fillSends(f, { doc, spots }))?.node
    if (alone) return { reason: 'fieldSends', field: alone }
    const field = left.find(n => consents(n) && !describe(n))
    return field ? { reason: 'undescribed', field } : judged
  }
  const consent = asks.find(
    s => s.node.props?.disabled !== true && consents(s.node),
  )?.node
  if (consent) return { reason: 'consent', field: consent }
  // the visitor may have filled any other field before the call
  const radio = left.find(n => n.props?.input === 'radio')
  return radio ? { reason: 'unfillable', field: radio } : judged
}

/** Whether a trigger that is no press sends a form: a value a call wrote, or a part that a tool brought into view. Only the form itself sends its fields. */
const goesAlone = (form: Node, spots: Spot[]) =>
  spots.some(s =>
    triggers(s.node).some(
      t =>
        t.on !== 'click' &&
        isObj(t.do) &&
        'load' in t.do &&
        t.do.load === form.id,
    ),
  )

/** A row's button whose click `pick` sets a site value from the row: with nothing beside it but the load of one block. */
function rowButton(
  doc: SiteDocument,
  spots: Spot[],
  spot: Spot,
  clicks: ReturnType<typeof triggers>,
  pick: ReturnType<typeof triggers>[number],
): Judged {
  const { node } = spot
  const { value, to } = pick.do as { value: string; to: { field: string } }
  const more = clicks.filter(t => t !== pick)
  if (
    more.length > 1 ||
    more.some(t => !isObj(t.do) || !('load' in t.do)) ||
    alsoActs(node, pick.do)
  )
    return { reason: 'secondTrigger' }
  if (isOff(node)) return { reason: 'off' }
  const id = (more[0]?.do as { load: string } | undefined)?.load
  const block = spots.find(s => s.node.id === id)
  // the load checks no field and names none that the visitor filled
  if (
    block &&
    (block.node.live?.load !== 'trigger' ||
      fieldsBy(block, spots, chain(block).findLast(isFormSpot)).length)
  )
    return { reason: 'rowSends' }
  const type = doc.values?.find(v => v.name === value)?.type
  return {
    origin: {
      kind: 'rowButton',
      node,
      list: lists(spot)[0]!.node,
      field: to.field,
      type: type === 'number' || type === 'boolean' ? type : 'string',
      class:
        (block?.node.live && !onlyReads(block.node, doc)) ||
        sendsAlone(pick.do, { doc, spots })
          ? 'send'
          : 'page',
    },
  }
}

/** Whether a link leads to a page of the site, or to a part of one. */
const onSite = (link: unknown, doc: SiteDocument) => {
  if (!isObj(link)) return false
  if (typeof link.page === 'string') return true
  const { url } = link
  return (
    typeof url === 'string' &&
    (url.startsWith('#') ||
      (/^\/(?!\/)/.test(url) && doc.pages.some(p => p.slug === pathOf(url))))
  )
}

/** The clicks that change which rows of a list show, or their order: their tools answer with counts. */
const LIST_VERBS = ['filter', 'more', 'turn', 'sort']

/** Whether a click doing `d` only changes the page. */
function offered(d: unknown, node: Node, spots: Spot[]): boolean {
  if (!isObj(d)) return false
  if (
    ['set', 'toggle', 'step', 'scrollTo', ...LIST_VERBS, 'scheme'].some(
      k => k in d,
    )
  )
    return true
  // `open` and `close`: only as the browser's own command on a button (see `nativeCommand` in compile)
  const id = d.open ?? d.close
  if (node.kind !== 'button' || node.props?.command !== undefined) return false
  const layer = spots.find(s => s.node.id === id)?.node.props?.layer
  return typeof layer === 'string' && LAYERS.includes(layer)
}

/** A form tool's parameters: the name each is called by, its field, and the key the tool table finds that field by. */
function paramsOf(o: Origin): FormParam[] {
  const params = declared(o)
  const asked = 'asked' in o ? o.asked : undefined
  if (!asked) return params
  // a question goes before the fields its answer shows, whatever the order they are sent in: one that does not show cannot be filled
  const out = new Set<FormParam>()
  const put = (p: FormParam, above: FormParam[] = []) => {
    if (above.includes(p)) return
    for (const f of asked.get(p.field)?.after ?? [])
      for (const x of params) if (x.field === f) put(x, [...above, p])
    out.add(p)
  }
  for (const p of params) put(p)
  return [...out]
}
type FormParam = { name: string; field: Node; key: string }
function declared(o: Origin): FormParam[] {
  if (
    o.kind === 'clickTrigger' ||
    o.kind === 'link' ||
    o.kind === 'rowButton' ||
    o.kind === 'islandActs'
  )
    return []
  if (o.kind === 'staticForm')
    return o.fields.map(field => {
      const name = postedName({ ...field.props })
      return { name, field, key: name }
    })
  const { live } = o.kind === 'triggerLoaded' ? o.node : o.form
  return Object.entries(live?.send ?? {}).flatMap(([name, v]) => {
    const field =
      isObj(v) && 'field' in v
        ? o.fields.find(f => f.props!.key === v.field)
        : undefined
    return field ? [{ name, field, key: field.props!.key as string }] : []
  })
}

const describe = ({ props }: Node) =>
  [props?.description, props?.label, props?.placeholder].find(
    (s): s is string => typeof s === 'string' && s.trim() !== '',
  )

/** Where a browser puts a slider with no value: half way, on the nearest step, the higher of two. */
const middle = (min: number, max: number, step: number) => {
  // a sum of steps such as 0.1 is not quite the number the browser counts with
  const exact = (n: number) => Number(n.toFixed(9))
  const at = min + Math.round(exact((max - min) / 2 / step)) * step
  return exact(exact(at) > max ? at - step : at)
}

type Param = {
  name: string
  type: 'string' | 'number' | 'boolean'
  description: string
  required?: boolean
  enum?: string[]
  minimum?: number
  maximum?: number
  format?: 'date' | 'email'
  multipleOf?: number
  maxLength?: number
  default?: string | number | boolean
}

function schema(
  params: Param[],
  left: Node[] = [],
  /** The call answers after the visitor's press. */
  open = false,
): JsonSchema {
  const required = params.filter(p => p.required).map(p => p.name)
  // the label is what the visitor reads; a tick box's `description` may not say what is agreed to
  const words = left
    .filter(describe)
    .map(n => `"${String(n.props!.label || describe(n))}"`)
  const said = [
    words.length &&
      `Only the visitor can set, on the page: ${words.join(', ')}.`,
    open &&
      'The call stays open until the visitor sends the form, at most 5 minutes.',
  ].filter(Boolean)
  return {
    type: 'object',
    ...(said.length && { description: said.join(' ') }),
    properties: Object.fromEntries(
      params.map(p => [
        p.name,
        {
          type: p.type,
          description: p.description,
          ...(p.enum && { enum: p.enum }),
          ...(p.minimum !== undefined && { minimum: p.minimum }),
          ...(p.maximum !== undefined && { maximum: p.maximum }),
          ...(p.format && { format: p.format }),
          ...(p.multipleOf !== undefined && { multipleOf: p.multipleOf }),
          ...(p.maxLength && { maxLength: p.maxLength }),
          ...(p.default !== undefined && { default: p.default }),
        },
      ]),
    ),
    ...(required.length ? { required } : {}),
  }
}

/** What a call may say for a field of the form. */
function param(
  { name, field }: { name: string; field: Node },
  /** The form waits for the visitor. */
  waits = false,
  asked?: Asked,
): Param {
  const {
    input,
    options,
    min: low,
    max: high,
    step,
    value,
    checked,
  } = field.props!
  // a slider with no bound of its own still has one: the browser's
  const slider = input === 'range'
  const min = low ?? (slider ? 0 : undefined)
  const max = high ?? (slider ? 100 : undefined)
  const type = fieldType({ ...field.props }) as Param['type']
  const num = type === 'number'
  const tick = type === 'boolean'
  const date = input === 'date'
  const time = input === 'time'
  // the browser checks an address in what compile draws as `type=email`
  const mail =
    input === 'email' ||
    ((input === undefined || input === 'text') &&
      fieldRole({ ...field.props }) === 'email')
  const choices =
    (input === 'select' || input === 'radio') && Array.isArray(options)
      ? (options as { value: string; label: string; group?: string }[])
      : undefined
  // a browser gives a number field with no step a step of 1
  const stepped = num ? (typeof step === 'number' ? step : 1) : 0
  // HTML counts steps from the `min` the field writes, else from its `value`, else from 0; and a validator's float division refuses 0.3 for a step of 0.1, so only a step that binary holds exactly (1024ths) is a `multipleOf`
  const from = num ? Number(low ?? value ?? 0) : 0
  const multiple =
    stepped && from % stepped === 0 && Number.isInteger(stepped * 1024)
      ? stepped
      : 0
  // JSON Schema has no date or local time bound; JSON Schema `format: "time"` requires a timezone offset, which HTML `<input type="time">` refuses
  // an HTML date step counts days from `min`, else from the epoch; a step of 1 is the default
  const days = date && typeof step === 'number' && step > 1 ? step : 0
  // an HTML time step counts seconds from `min`, else from `value`, else from 00:00; a step of 60 is the default, and goes without saying where it counts from a whole minute
  // a field an answer shows is drawn without its `value`, which a script sets later, so the browser does not count from that
  const start = String(min || (!asked && value) || '00:00')
  const tempo = time ? (typeof step === 'number' ? step : 60) : 0
  const secs =
    tempo !== 60 ||
    [start, value].some(v => Number(String(v).split(':')[2] ?? 0) !== 0)
      ? tempo
      : 0
  // what a value must be able to say: a part of a second, where a bound, the start or the step has one
  const split =
    tempo % 1 !== 0 ||
    [min, max, value].some(v => typeof v === 'string' && /\.0*[1-9]/.test(v))
  const timeFormat =
    time &&
    (split
      ? 'HH:MM:SS.sss'
      : (typeof min === 'string' && min.length > 5) ||
          (typeof max === 'string' && max.length > 5) ||
          (typeof value === 'string' && value.length > 5) ||
          (secs > 0 && secs % 60 !== 0)
        ? 'HH:MM:SS'
        : 'HH:MM')
  const note = [
    days && `every ${days} days from ${min || value || '1970-01-01'}`,
    date && !days && typeof min === 'string' && `from ${min}`,
    date && typeof max === 'string' && `to ${max}`,
    date &&
      Array.isArray(field.props!.days) &&
      `on ${(field.props!.days as string[]).join(', ')}`,
    timeFormat,
    secs && `every ${secs} second${secs === 1 ? '' : 's'} from ${start}`,
    time && !secs && typeof min === 'string' && `from ${min}`,
    time && typeof max === 'string' && `to ${max}`,
    stepped &&
      !multiple &&
      `steps of ${stepped}${from || typeof low === 'number' ? ` from ${from}` : ''}`,
    // the words a visitor picks by, where the value does not say them already
    choices
      ?.filter(o => o.group || o.label !== o.value)
      .map(o => `${o.value} = ${o.group ? `${o.group}: ` : ''}${o.label}`)
      .join('; '),
  ].filter(Boolean)
  // in a form that waits, a choice left out is the visitor's to make
  const open = waits && input === 'radio' && !!field.props!.required
  return {
    name,
    // a password has already refused the whole declaration
    type,
    description:
      describe(field)! +
      (note.length ? ` (${note.join(' ')})` : '') +
      (open ? ' Left out, the visitor chooses.' : '') +
      (asked ? ` Asked only when ${asked.when}.` : ''),
    required: !!field.props!.required && !open && !asked,
    ...(choices && {
      // the blank first choice: an optional select can be cleared, a radio group cannot
      enum: [
        ...(field.props!.required || input === 'radio' ? [] : ['']),
        ...choices.map(o => o.value),
      ],
    }),
    ...(num && typeof min === 'number' && { minimum: min }),
    ...(num && typeof max === 'number' && { maximum: max }),
    ...(date && { format: 'date' as const }),
    ...(mail && { format: 'email' as const }),
    ...(multiple && { multipleOf: multiple }),
    // one that follows a site value has no start value a tool could know
    ...(!field.bind?.value &&
      !field.bind?.checked &&
      (tick
        ? { default: checked === true }
        : value !== undefined && value !== ''
          ? { default: num ? Number(value) : String(value) }
          : slider && {
              default: middle(Number(min), Number(max), stepped),
            })),
    // the browser checks it only for what is typed
    ...(fieldRole({ ...field.props }) === 'subject' &&
      type === 'string' &&
      !choices &&
      !date &&
      !time && { maxLength: 200 }),
  }
}

/** What a call may say for a question of the tool's own. Left out, the node sends what it always does: the script knows no default. */
const question = (q: ToolField): Param => ({
  ...param({
    name: q.key,
    field: { props: q } as unknown as Node,
  }),
  default: undefined,
  // it goes in an address, which a server takes up to some 8,000 bytes; a visitor's own field shows them what it holds
  ...(/^(text|email)$/.test(q.input ?? 'text') && { maxLength: 1000 }),
})

/** The questions a tool asks beside its form's fields. */
const questionsOf = (o: Origin): ToolField[] =>
  o.kind === 'triggerLoaded' && o.reads ? (o.node.tool?.fields ?? []) : []

function entries(f: Found): ToolEntry[] {
  if (!('origin' in f)) return []
  const { origin: o, node } = f
  if (o.kind === 'islandActs')
    return o.acts.map(a => ({
      name: a.name,
      description: a.description,
      class: a.class,
      node: node.id,
      ...(a.changes && { changes: a.changes }),
      // `badIsland` has left out every input whose type has no row
      input: schema(
        (a.input ?? []).map(s => ({
          name: s.key,
          type: settingType(s.type) as Param['type'],
          description: s.label,
          ...(s.type === 'select' && {
            enum: (s.options ?? []).map(o => o.value),
          }),
          // `badIsland` has left out every number whose bounds are not finite
          // `schema` leaves out an absent bound
          ...(s.type === 'number' && { minimum: s.min, maximum: s.max }),
        })),
      ),
    }))
  const tool = node.tool as Tool | null
  if (typeof tool?.name !== 'string' || typeof tool.description !== 'string')
    return []
  const isForm = o.kind === 'liveForm' || o.kind === 'staticForm'
  const waits = isForm && tool.confirm === 'visitor'
  const returns =
    (o.kind === 'liveForm' || o.kind === 'triggerLoaded') &&
    (tool.returns === 'text' || Array.isArray(tool.returns))
      ? tool.returns
      : undefined
  return [
    {
      name: tool.name,
      description: tool.description,
      class:
        o.kind === 'clickTrigger' || o.kind === 'link'
          ? 'page'
          : o.kind === 'triggerLoaded' || o.kind === 'rowButton'
            ? o.class
            : 'send',
      node: node.id,
      input: schema(
        [
          ...paramsOf(o).map(p =>
            param(p, waits, 'asked' in o ? o.asked?.get(p.field) : undefined),
          ),
          ...questionsOf(o).map(question),
          ...(o.kind === 'rowButton'
            ? [
                {
                  name: o.field,
                  type: o.type,
                  description: `Which row: its ${o.field}`,
                  required: true,
                },
              ]
            : []),
        ],
        'left' in o ? o.left : [],
        waits && !!returns,
      ),
      ...(o.kind === 'triggerLoaded' ? { fire: o.fire.id } : {}),
      ...(waits ? { confirm: 'visitor' as const } : {}),
      ...(returns && { returns }),
    },
  ]
}

/** One action of a surface: what it is called by, and what its event will carry. */
export type SurfaceActionInfo = {
  /** The node that carries it, as an event names it. */
  node: string
  name: string
  description: string
  /** None for a press that carries no value. */
  input?: JsonSchema
}

/** What fields fill, by the rules of a form's own tool: a box only the visitor may tick is no property, and the description names it. */
function fieldsInput(form: Node, fields: [name: string, field: Node][]) {
  const on = fields.filter(([, f]) => f.props?.disabled !== true)
  const asked = on.filter(([, f]) => !consents(f))
  return entries({
    node: { ...form, tool: { name: '', description: '' } } as Node,
    inRepeat: false,
    uses: 1,
    hidden: false,
    origin: {
      kind: 'liveForm',
      form: {
        ...form,
        live: {
          send: Object.fromEntries(
            asked.map(([name]) => [name, { field: name }]),
          ),
        },
      } as Node,
      fields: asked.map(
        ([key, f]) => ({ ...f, props: { ...f.props, key } }) as Node,
      ),
      left: on.filter(([, f]) => consents(f)).map(([, f]) => f),
    },
  })[0]!.input
}

/** The actions of a surface in tree order, one for a node, whatever it repeats; its pieces included. `doc` has passed validation. */
export function surfaceActions(
  doc: SiteDocument,
  registry: Registry,
): SurfaceActionInfo[] {
  const spots = compose(doc, registry, doc.pages[0]!.id)?.spots ?? []
  const one = (name: string, description: string, words: string[]) => ({
    name,
    type: 'string' as const,
    description,
    enum: [...new Set(words)],
    required: true,
  })
  return spots.flatMap(s => {
    const { node: w } = s
    if (!w.action) return []
    const { name, description, value, moves } = w.action
    let input: JsonSchema | undefined
    if (w.kind === 'form')
      input = fieldsInput(
        w,
        fieldsBy(s, spots, s).map(f => [f.node.props!.key as string, f.node]),
      )
    else if (w.kind === 'field') input = fieldsInput(w, [['value', w]])
    else if (moves)
      input = schema([
        {
          name: 'after',
          type: 'string',
          description: 'The key of the row before its new place.',
        },
        {
          name: 'before',
          type: 'string',
          description: 'The key of the row after its new place.',
        },
      ])
    else if (w.kind === 'button')
      input =
        value === undefined
          ? undefined
          : schema([one('value', describe(w) ?? value, [value])])
    else {
      const states = [
        ...(w.kind === 'details'
          ? [{ name: 'open', values: 'on-off' as const }]
          : []),
        ...(w.state ?? []),
      ]
      input = schema([
        one(
          'state',
          'What changed.',
          states.map(x => x.name),
        ),
        one(
          'value',
          'What it changed to.',
          states.flatMap(x =>
            x.values === 'on-off' ? ['on', 'off'] : x.values,
          ),
        ),
      ])
    }
    return [{ node: w.id, name, description, ...(input && { input }) }]
  })
}

const KINDS = {
  clickTrigger: 'click',
  link: 'click',
  rowButton: 'act',
  liveForm: 'form',
  staticForm: 'form',
  triggerLoaded: 'trigger',
  islandActs: 'act',
} as const

/** The state the click trigger of a click tool sets, toggles or steps. */
function stateOf(node: Node): string | undefined {
  const d = triggers(node).find(t => t.on === 'click')?.do as
    { set?: unknown; toggle?: unknown; step?: unknown } | undefined
  const name = d?.set ?? d?.toggle ?? d?.step
  return typeof name === 'string' ? name : undefined
}

/** The verb of a click tool whose answer comes from the list or the scheme it changes. */
const verbOf = (node: Node) => {
  const d = triggers(node).find(t => t.on === 'click')?.do
  return isObj(d) ? [...LIST_VERBS, 'scheme'].find(k => k in d) : undefined
}

/** The site values a list of replies stores. */
export const storedBy = (replies: unknown): string[] =>
  flatReplies(Array.isArray(replies) ? replies : []).flatMap(r =>
    isObj(r) && typeof r.store === 'string' ? [r.store] : [],
  )

function plans(f: Found): ToolPlan[] {
  if (!('origin' in f)) return []
  const { origin: o } = f
  const live = o.kind === 'liveForm' || o.kind === 'triggerLoaded'
  const params: ToolPlan['params'] = paramsOf(o).map(({ name, key }) => ({
    name,
    by: live ? 'key' : 'name',
    value: key,
  }))
  const state = o.kind === 'clickTrigger' ? stateOf(o.node) : undefined
  const verb = o.kind === 'clickTrigger' ? verbOf(o.node) : undefined
  const { returns } = f.node.tool ?? {}
  const values = [f.node.live?.then, f.node.live?.else].map(replies => {
    const stored = storedBy(replies)
    return Array.isArray(returns) ? returns.filter(n => stored.includes(n)) : []
  }) as [string[], string[]]
  return entries(f).map((entry, i) => ({
    ...entry,
    kind: KINDS[o.kind],
    live,
    params,
    ...(state === undefined ? {} : { state }),
    ...(verb && { verb }),
    ...(live && Array.isArray(returns) && { values }),
    ...(o.kind === 'link' && { goes: true as const }),
    ...(o.kind === 'rowButton' && {
      rows: { list: o.list.id, field: o.field },
    }),
    ...(questionsOf(o).length && {
      asks: Object.fromEntries(
        questionsOf(o).map(
          ({ key, input = 'text', required, min, max, step }) => [
            key,
            // the choices and a switch are checked by the schema alone
            input === 'select' || input === 'switch'
              ? {}
              : { type: input, required, min, max, step },
          ],
        ),
      ),
    }),
    ...(o.kind === 'islandActs' && { act: o.acts[i]!.act }),
  }))
}

/** The tools a page declares, whether or not the site has them on. Never throws; a declaration with no single origin is left out. */
export function toolsOf(
  doc: SiteDocument,
  registry: Registry,
  pageId: string,
): ToolEntry[] {
  try {
    return originsOf(doc, registry, pageId).flatMap(entries)
  } catch {
    // a document too broken to read: `validateSite` says why
    return []
  }
}

/** `toolsOf`, each with how it is performed on the page. Never throws. */
export function toolPlans(
  doc: SiteDocument,
  registry: Registry,
  pageId: string,
): ToolPlan[] {
  try {
    return originsOf(doc, registry, pageId).flatMap(plans)
  } catch {
    return []
  }
}
