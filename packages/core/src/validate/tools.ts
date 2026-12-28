/** The refusals of a declared `tool`, and of what tools and acts share: one name to a page. `acts` has its own in `islands.ts`. */
import {
  walk,
  type Code,
  type Node,
  type SiteDocument,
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
import { addComposed, type Ctx, type Tree } from './common.ts'
import {
  originsOf,
  postedFields,
  sharedPostNames,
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
    'Its triggers or form setting cannot run a tool: that takes a click trigger that only changes the page (a set, toggle, step, scrollTo, filter, more, turn or scheme), or a form that posts with no submit trigger or live part.',
  secondTrigger:
    'It does more than the one thing the tool runs: a second trigger on the event, a link or a command of its own (on a live form, any submit trigger).',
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
}

/** The one thing wrong with a declaration that has an origin, or sits where it cannot be offered. */
function placedBad(f: Found & { origin?: unknown }): [string, string?] | null {
  const path = f.node.tool === undefined ? 'acts' : 'tool'
  if (f.inRepeat)
    return ['It is inside a repeating node, so its name would repeat.']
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
      k => !['name', 'description', 'confirm', 'returns'].includes(k),
    ) ||
    (tool.confirm !== undefined && tool.confirm !== 'visitor')
  )
    return [
      'A tool is a name, a description and, on a form, confirm: "visitor".',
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
  // the others have no answer to wait for: a static form leaves the page, and a form that waits for the visitor has sent nothing yet
  if (
    tool.returns !== undefined &&
    (tool.returns !== 'text' ||
      (kind !== 'liveForm' && kind !== 'triggerLoaded') ||
      tool.confirm !== undefined)
  )
    return [
      'Its returns can only be "text", on a live form without confirm or on a node a trigger loads: remove it.',
      'tool.returns',
    ]
  return null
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
function toolProblems(doc: SiteDocument, registry: Registry, say: Say) {
  if (!declared(doc)) return
  const told = new Set<string>()
  const tell: Say = (w, message, path, code) => {
    const key = `${w.id} ${message}`
    if (!told.has(key)) say(w, message, path, code)
    told.add(key)
  }
  for (const { doc: targetDoc, pageId } of pagesOf(doc)) {
    const names = new Set<string>()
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
      const bad = placedBad(f)
      if (bad) {
        tell(f.node, bad[0], bad[1] ?? path)
        continue
      }
      for (const name of f.origin.kind === 'islandActs'
        ? f.origin.acts.map(a => a.name)
        : [f.node.tool!.name]) {
        if (names.has(name))
          tell(
            f.node,
            `The name "${name.slice(0, 40)}" is already used by a tool or act on this page (the header and footer count).`,
            path,
          )
        names.add(name)
      }
    }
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
    'replaceWith append insertBefore scrollIntoView getBoundingClientRect toString valueOf hasOwnProperty'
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
    for (const w of postedFields(d, registry, pageId))
      if (FORM_OWN.has(w.props?.post as string) && !ownTold.has(w.id)) {
        ownTold.add(w.id)
        say(
          w,
          `A field cannot post under "${w.props?.post}": the form uses that name itself (its id, its spam trap, or a property its scripts read). Choose another post name.`,
          'props.post',
        )
      }
    for (const w of strayPosts(d, registry, pageId))
      if (!strayTold.has(w.id)) {
        strayTold.add(w.id)
        say(
          w,
          "A field's post name only applies in a static form, which posts it to an address; in a live form or outside a form it would do nothing. Remove post.",
          'props.post',
        )
      }
    for (const w of sharedPostNames(d, registry, pageId))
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
  toolProblems(doc, reg, saySite)
  postNameProblems(doc, reg, saySite)
}
