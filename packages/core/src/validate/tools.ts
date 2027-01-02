/** The refusals of a declared `tool`, and of what tools and acts share: one name to a page. `acts` has its own in `islands.ts`. */
import {
  walk,
  type Code,
  type Node,
  type SiteDocument,
  type SiteStyles,
} from '../document/index.ts'
import { nameOk } from '../document/app.ts'
import { isObj } from '../document/rules.ts'
import {
  isToolName,
  postedName,
  textBad,
  TOOL_NAME_RULE,
} from '../document/tools.ts'
import type { Registry } from '../registry/index.ts'
import { add, addComposed, type Ctx, type Tree } from './common.ts'
import { unseenValues } from './sentValues.ts'
import {
  originsOf,
  compose,
  postedFields,
  sharedPostNames,
  storedBy,
  strayPosts,
  type Found,
  type Origin,
  type Reason,
} from './origins.ts'

type Say = (w: Node, message: string, path: string, code?: Code) => void

/** A field by the words its author wrote, then its id: an id no file holds would not be found by itself. */
const fieldSaid = (w: Node) => {
  const said = [w.props?.label, w.props?.placeholder, w.props?.key].find(
    x => typeof x === 'string' && x !== '',
  )
  return `${said === undefined ? '' : `"${String(said).slice(0, 60)}", id `}"${w.id.slice(0, 41)}"`
}

/** Nothing here: the island checks report these. */
type Elsewhere = 'actsNotIsland' | 'actsAndTool' | 'actUndeclared' | 'badIsland'

const WHY: Record<Exclude<Reason, Elsewhere>, string> = {
  noOrigin:
    'It has a tool but nothing a tool can run (a component use cannot carry one; put it on a part).',
  manyOrigins:
    'It could run a tool in more than one way; it needs exactly one.',
  notOffered:
    'Its triggers or form setting cannot run a tool: that takes a click trigger that only changes the page (a set, toggle, step, scrollTo, goTo, filter, more, turn, sort or scheme), a link, a button that opens or closes a layer, or a form that posts with no submit trigger or live part.',
  secondTrigger:
    'It does more than the one thing the tool runs: a second trigger on the event, a link or a command of its own (on a live form, any submit trigger).',
  linkAway:
    'A tool can follow a link to a page of this site only, not a file, an email or another site.',
  linkBound:
    'Its link comes from data, so a tool cannot say where it goes: give it a page.',
  noFire: 'No trigger loads it, so nothing can run the tool.',
  manyFires: 'More than one node loads it; the tool needs exactly one.',
  fireSecondTrigger:
    'The node that loads it does more than that: a second trigger on the event, a link, a command or a live load of its own.',
  fireInRepeat: 'Its firing node is inside a repeating node.',
  fireHidden: 'Its firing node is hidden on every layout.',
  off: 'It is a disabled button, so a tool has nothing to press.',
  fireOff:
    'The button that loads it is disabled, so a tool has nothing to press.',
  submitOff:
    'Every submit button of the form it would send is disabled, so no visitor can send it: enable one, or remove the tool.',
  sharedName: 'Two of its visible fields post under one name',
  sharedControl: 'Two of its parameters fill one field',
  undescribed: 'A field of it has no description, label or placeholder',
  consent:
    'A form it sends has a required checkbox or switch, which only the visitor may set: write tool.confirm: "visitor" on the form (a tool on a node a trigger loads cannot wait: move it to the form, or remove it)',
  unfillable:
    'A required radio of its form has no starting value and is no parameter, so no call could choose it: add it to live.send, or on a form write tool.confirm: "visitor"',
  password:
    'A tool cannot be on, inside or run through a form that holds a password',
  handles:
    'A tool cannot be on, inside or run through a form with a range that has more than one handle: use one range for each number',
  file: 'A tool cannot be on, inside or run through a form with a field that takes a file: only the visitor can choose one',
  rowSends:
    'Its click may load only a block with live.load: "trigger" and no field in its form: a call would send what the visitor typed, or a form that waits for them. Load a block outside the form, or remove the tool.',
  unconfirmed:
    'It asks the visitor to confirm, but it can be sent without their press: a trigger other than a click loads it. Remove that trigger, or tool.confirm.',
  fieldSends:
    'It asks the visitor to confirm, but a call that fills this field would already send with no press: its change trigger, one that copies the field, or a block that it brings into sight loads a block that writes, sets a value that such a block sends, sets or clears a sign-in, or goes to another page, itself or by a reply. Do that with a button, or remove the trigger',
}

const RETURNS =
  'Its returns is "text", or a list of 1 to 8 site values that the node\'s then or else stores.'

/** What is wrong with `returns`. */
function returnsBad(
  doc: SiteDocument,
  { node }: Found,
  { kind }: Origin,
): string | null {
  const tool = node.tool!
  const { returns } = tool
  if (returns === undefined) return null
  if (kind === 'staticForm')
    return 'A form that posts to an address leaves the page, so there is no answer to return: make it a live form, or remove returns.'
  if (kind !== 'liveForm' && kind !== 'triggerLoaded')
    return 'Its returns can only be on a live form or on a node a trigger loads: remove it.'
  if (returns === 'text') return null
  if (
    !Array.isArray(returns) ||
    !returns.length ||
    returns.length > 8 ||
    returns.some(n => typeof n !== 'string') ||
    new Set(returns).size < returns.length
  )
    return RETURNS
  const stored = [...storedBy(node.live?.then), ...storedBy(node.live?.else)]
  const stray = returns.find(n => !stored.includes(n))
  if (stray !== undefined)
    return `Its returns names "${stray.slice(0, 40)}", which neither then nor else of this node stores.`
  const secret = returns.find(
    n => doc.values?.find(v => v.name === n)?.secret !== undefined,
  )
  return secret === undefined
    ? null
    : `Its returns names "${secret}", a secret: an agent never reads one.`
}

/** The one thing wrong with a declaration that has an origin, or sits where it cannot be offered. */
function placedBad(
  doc: SiteDocument,
  f: Found & { origin?: unknown },
): [string, string?] | null {
  const path = f.node.tool === undefined ? 'acts' : 'tool'
  // the tool of a row's button stands on its list, once
  if (f.inRepeat && (f.origin as Origin | undefined)?.kind !== 'rowButton')
    return [
      `It is inside a repeating node, so its name would repeat${path === 'tool' ? ': move it out, or let the button set a site value from its row' : ''}.`,
    ]
  if (f.uses > 1)
    return [
      'Its component is used more than once on the page, so its name would repeat.',
    ]
  if (f.hidden) return ['It is hidden on every layout, so it offers nothing.']
  if (path === 'acts' || !('origin' in f)) return null
  const tool: unknown = f.node.tool
  if (
    !isObj(tool) ||
    Object.keys(tool).some(
      k => !['name', 'description', 'confirm', 'returns', 'fields'].includes(k),
    ) ||
    (tool.confirm !== undefined && tool.confirm !== 'visitor')
  )
    return [
      'A tool is a name, a description and, on a form, confirm: "visitor". A live form or a loaded block may have returns, and a tool that only reads fields.',
    ]
  if (!isToolName(tool.name)) return [TOOL_NAME_RULE, 'tool.name']
  if (textBad(tool.description))
    return [
      'A tool description must be plain text, and not empty.',
      'tool.description',
    ]
  const { kind } = f.origin as Origin
  if (
    tool.confirm !== undefined &&
    kind !== 'liveForm' &&
    kind !== 'staticForm'
  )
    return [
      "Only a form's tool can ask the visitor to confirm.",
      'tool.confirm',
    ]
  const { fields } = f.node.tool!
  if (fields) {
    const o = f.origin as Origin
    if (o.kind !== 'triggerLoaded' || !o.reads)
      return [
        'Only a tool that reads a list can ask questions of its own; a form asks with its fields.',
        'tool.fields',
      ]
    const twice = fields.find(q => {
      const v = Object.hasOwn(o.node.live?.send ?? {}, q.key)
        ? o.node.live!.send![q.key]
        : undefined
      return isObj(v) && 'field' in v
    })
    if (twice)
      return [
        `"${twice.key}" is already filled from a field of the form.`,
        `tool.fields.${fields.indexOf(twice)}`,
      ]
  }
  const returns = returnsBad(doc, f, f.origin as Origin)
  return returns ? [returns, 'tool.returns'] : null
}

/** Whether a use's overrides give a part a tool. */
export const givesTool = (overrides: unknown): boolean =>
  isObj(overrides) &&
  Object.values(overrides).some(o => isObj(o) && isObj(o.tool))

/** Whether anything declares a tool or acts: `originsOf` unrolls every page, which a site without them should not pay for. */
function declared(doc: SiteDocument) {
  let any = false
  for (const root of [
    doc.header,
    doc.footer,
    ...doc.pages.map(p => p.root),
    ...doc.components.map(c => c.root),
  ])
    walk(root, w => {
      any ||=
        w.tool !== undefined || w.acts !== undefined || givesTool(w.overrides)
    })
  return any
}

/** Each page to judge; a site with none is judged as one empty page, so its header and footer still are. */
function pagesOf(doc: SiteDocument) {
  return doc.pages.length
    ? doc.pages.map(p => ({ doc, pageId: p.id }))
    : [
        {
          doc: {
            ...doc,
            pages: [
              {
                id: 'home',
                title: '',
                slug: '/',
                icon: '',
                on: true,
                inMenu: false,
                inFooter: false,
                root: { id: '__empty', kind: 'column', name: '', slot: {} },
              },
            ],
          },
          pageId: 'home',
        },
      ]
}

/** Expects a tree that has passed the tree checks. A header or footer is judged on every page, and each problem is told once. */
function toolProblems(
  doc: SiteDocument,
  registry: Registry,
  styles: SiteStyles,
  say: Say,
) {
  if (!declared(doc)) return
  const told = new Set<string>()
  const tell: Say = (w, message, path, code) => {
    const key = `${w.id} ${message}`
    if (!told.has(key)) say(w, message, path, code)
    told.add(key)
  }
  for (const { doc: targetDoc, pageId } of pagesOf(doc)) {
    const names = new Set<string>()
    // `<name>.` belongs to an act that changes: its acts of the moment are named so
    const owned: string[] = []
    for (const f of originsOf(targetDoc, registry, pageId)) {
      const path = f.node.tool === undefined ? 'acts' : 'tool'
      if ('reason' in f) {
        if (!Object.hasOwn(WHY, f.reason)) continue
        const why = WHY[f.reason as keyof typeof WHY]
        // what is wrong is the field's own words or name: said at the field
        const at = ['undescribed', 'sharedName', 'sharedControl'].includes(
          f.reason,
        )
          ? f.field
          : undefined
        tell(
          at ?? f.node,
          f.field ? `${why} (field ${fieldSaid(f.field)}).` : why,
          at ? 'props' : path,
          f.reason === 'password' ? 'POLICY_VIOLATION' : undefined,
        )
        continue
      }
      const bad = placedBad(targetDoc, f)
      if (bad) {
        tell(f.node, bad[0], bad[1] ?? path)
        continue
      }
      for (const { name, changes } of f.origin.kind === 'islandActs'
        ? f.origin.acts
        : [{ name: f.node.tool!.name, changes: undefined }]) {
        if (
          names.has(name) ||
          owned.some(o => name.startsWith(o)) ||
          (changes && [...names].some(n => n.startsWith(`${name}.`)))
        )
          tell(
            f.node,
            `The name "${name.slice(0, 40)}" is already used by a tool or act on this page (the header and footer count).${
              f.origin.kind === 'islandActs'
                ? ` Give this one its own: { "act": "${f.origin.acts.find(a => a.name === name)!.act.slice(0, 40)}", "name": "…" }.`
                : ''
            }`,
            path,
          )
        names.add(name)
        if (changes) owned.push(`${name}.`)
      }
    }
  }
  for (const { form, value, field, path, tight } of unseenValues(
    doc,
    registry,
    styles,
  )) {
    const add = `a text to the form with the run { "text": "", "bind": { "from": "value", "field": "${value}" } }, outside its steps, an island and anything that hides, folds, cuts or repeats, with nothing on or around the form that cuts it, and no style or motion that leaves it faint, moved, turned or small.`
    const room =
      tight &&
      `has too little room there: in a window of ${tight.page} px, the "${tight.key}" of the block "${tight.id.slice(0, 41)}" takes the most, and ${tight.left} px are left of the ${tight.least} px it needs. Give it more room, or`
    tell(
      field ?? form,
      room
        ? `The form "${form.id.slice(0, 41)}" waits for the visitor and sends the site value "${value}", but ${field ? `the field that shows it, ${fieldSaid(field)},` : 'the text that shows it'} ${room} add ${add}`
        : field
          ? `The field ${fieldSaid(field)} follows the site value "${value}" in the form "${form.id.slice(0, 41)}", which waits for the visitor, but a step, a state, a layer or a style can hide the field, so their press could send what they never saw. Move the field out of the steps and of what hides it, or add ${add}`
          : `The form "${form.id.slice(0, 41)}" waits for the visitor and sends the site value "${value}", but no text in the form always shows it, so their press could send what they never saw. Add ${add} A field does not show it: to send what a field holds, send the field.`,
      path,
    )
  }
}

/**
 * Names a static form's own inputs post under (`form`, `website`), its submit members, and the members of an element that Culm's page
 * scripts and the agent tools host read on a `<form>`: a control named one of them shadows it there (HTML forms let a named control override their own members).
 * shortcut: a fixed list of what the scripts in core/src/scripts and the agent tools host read today; extend it when a script reads another form member.
 */
const FORM_OWN: ReadonlySet<string> = new Set(
  (
    'form website action method elements submit reset requestSubmit checkValidity reportValidity addEventListener removeEventListener ' +
    'dispatchEvent click focus closest contains matches checkVisibility getAttribute setAttribute hasAttribute removeAttribute querySelector ' +
    'querySelectorAll tagName textContent innerText isConnected parentNode firstElementChild children className hidden cloneNode remove ' +
    'replaceWith append insertBefore scrollIntoView getBoundingClientRect toString valueOf hasOwnProperty oninput autocomplete'
  ).split(' '),
)

/** A checkbox or radio in a static form posts under a name no other field there uses, on every page, with component uses unrolled. */
function postNameProblems(doc: SiteDocument, registry: Registry, say: Say) {
  // a cheap gate before every page is composed: a tick box can come from a node, a component's variant, or a use's override or the values it sets
  const tick = (v: unknown) =>
    /"(checkbox|radio|post)"/.test(JSON.stringify(v) ?? '')
  let any = doc.components.some(c => tick(c.variants))
  for (const root of [
    doc.header,
    doc.footer,
    ...doc.pages.map(p => p.root),
    ...doc.components.map(c => c.root),
  ])
    walk(root, w => {
      any ||=
        w.props?.input === 'checkbox' ||
        w.props?.input === 'radio' ||
        w.props?.input === 'switch' ||
        w.props?.post !== undefined ||
        (w.kind === 'instance' && tick([w.overrides, w.set]))
    })
  if (!any) return
  const told = new Set<string>()
  const strayTold = new Set<string>()
  const ownTold = new Set<string>()
  for (const { doc: d, pageId } of pagesOf(doc)) {
    const page = compose(d, registry, pageId)
    for (const w of postedFields(page))
      if (FORM_OWN.has(w.props?.post as string) && !ownTold.has(w.id)) {
        ownTold.add(w.id)
        say(
          w,
          `A field cannot post under "${w.props?.post}": the form uses that name itself (its id, its spam trap, or a property its scripts read). Choose another post name.`,
          'props.post',
        )
      }
    for (const w of strayPosts(page))
      if (!strayTold.has(w.id)) {
        strayTold.add(w.id)
        say(
          w,
          "A field's post name only applies in a static form, which posts it to an address; in a live form or outside a form it would do nothing. Remove post.",
          'props.post',
        )
      }
    for (const w of sharedPostNames(page))
      if (!told.has(w.id)) {
        told.add(w.id)
        say(
          w,
          `Another field of its form also posts as "${postedName({ ...w.props })}"; a field posts under its post name, else under email, message or subject when it has that name, and as "name" otherwise, so give this field a post name of its own.`,
          nameOk(w.props?.post) ? 'props.post' : 'props.name',
        )
      }
  }
}

/** What a tool, and what a form posts, is refused with: each at the node its author wrote. */
export function checkTools(
  c: Ctx,
  trees: Tree[],
  doc: SiteDocument,
  reg: Registry,
) {
  // ids are unique across the header, footer and pages, so one map finds the authored node a composed one came from
  const authored = new Map<string, Node>()
  const treeOf = new Map<string, Tree>()
  for (const t of trees)
    if (!t.comp)
      for (const e of t.entries) {
        authored.set(e.w.id, e.w)
        treeOf.set(e.w.id, t)
      }
  const saySite = (w: Node, message: string, path?: string, code?: Code) => {
    const before = c.out.length
    addComposed(c, c.header!, authored, c.header!.root, w, message, path, code)
    const ot = treeOf.get(c.out[before]?.nodeId ?? '')
    if (ot) c.site?.own?.(c.out, before, ot.origRoot ?? ot.root)
  }
  // a question has no field on the page for the script that knows the visitor's day, and a date input takes no such word
  for (const t of trees) {
    const before = c.out.length
    for (const { w } of t.entries) {
      const fields: unknown = isObj(w.tool) ? w.tool.fields : undefined
      if (!Array.isArray(fields)) continue
      fields.forEach((f, i) => {
        for (const k of ['min', 'max'])
          if (isObj(f) && f.input === 'date' && f[k] === 'today')
            add(
              c,
              w,
              `Its ${k} cannot be "today": only a date field on the page knows the visitor's day. Leave ${k} out, say the limit in the description, and let the server check it.`,
              `tool.fields.${i}.${k}`,
            )
      })
    }
    c.site?.own?.(c.out, before, t.origRoot ?? t.root)
  }
  toolProblems(doc, reg, c.styles, saySite)
  postNameProblems(doc, reg, saySite)
}
