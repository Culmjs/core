import {
  type Code,
  type Component,
  type Node,
  type StateDecl,
} from '../document/index.ts'
import { slotOf } from '../document/components.ts'
import { LAYERS } from '../document/kinds.ts'
import { panelShows, tabSets, tabsOf } from '../document/tabs.ts'
import { choices, isObj } from '../document/rules.ts'
import {
  isListTool,
  LIST_TOOLS,
  SCHEMES,
  tagLost,
  tagWords,
  toolEvent,
  byData,
  type ListTool,
} from '../document/listTools.ts'
import { RESERVED, STATE_NAME, lastsOk, stateNameOk } from '../style/decl.ts'
import {
  MAX_TRIGGERS,
  add,
  isInt,
  oneOf,
  only,
  OTHER_ROW,
  otherRow,
  sheetBad,
  type Ctx,
  type Entry,
  type Obj,
  type TCtx,
  type Tree,
} from './common.ts'
import { filterBad, rowsBad, sortBad } from './listActions.ts'
import { linkBad } from './tree.ts'
import { valueTriggerBad } from './live.ts'
import { runLists } from '../document/whenProps.ts'
import { followable, followedAs, hides, valuesOf } from '../document/follows.ts'

export const EVENTS = [
  'click',
  'hover',
  'enter-view',
  'leave-view',
  'submit',
  'scroll',
  'change',
]
/** What a trigger does: the one key of its `do` that is not a setting of it. */
export const ACTIONS = [
  'set',
  'toggle',
  'step',
  'scrollTo',
  'goTo',
  'open',
  'close',
  'play',
  'pause',
  'value',
  'clear',
  'load',
  ...LIST_TOOLS,
] as const
export const MAX_STATES = 8
export const MAX_STATE_VALUES = 16

export const declIn = (list: unknown, name: unknown): StateDecl | undefined =>
  Array.isArray(list) ? list.find(x => isObj(x) && x.name === name) : undefined

/** The states a component's master holds, through the masters nested in it, with their names. They are local to the use: only its slot children see them. Computed once per component. */
export function masterStates(
  c: Ctx,
  comp: Component | undefined,
): { list: StateDecl[]; names: ReadonlySet<string> } {
  const none = { list: [], names: new Set<string>() }
  if (!comp) return none
  const known = c.stateMemo.get(comp.id)
  if (known) return known
  const list: StateDecl[] = []
  const seen = new Set<string>()
  const visit = (k: Component | undefined) => {
    const tree = k && c.compTrees.get(k.id)
    if (!k || !tree || seen.has(k.id)) return
    seen.add(k.id)
    for (const { w } of tree.entries) {
      if (Array.isArray(w.state))
        for (const s of w.state) if (isObj(s)) list.push(s as StateDecl)
      if (w.kind === 'instance') visit(c.comps.get(w.component as string))
    }
  }
  visit(comp)
  const out = { list, names: new Set(list.map(s => s.name)) }
  c.stateMemo.set(comp.id, out)
  return out
}

/** States held on the ancestor chain leading to a component's slot part (never unrelated sibling branches). */
export function slotStates(
  c: Ctx,
  comp: Component | undefined,
  /** The child that sits in the slot, which may name one. */
  child?: Node,
  seen = new Set<string>(),
): StateDecl[] {
  if (!comp || seen.has(comp.id)) return []
  seen.add(comp.id)
  const tree = c.compTrees.get(comp.id)
  if (!tree) return []
  const slot = slotOf(comp, child)
  const entry = slot && tree.entries.find(e => e.w.id === slot.part)
  if (!entry) return []
  const list: StateDecl[] = []
  // a slot handed to a use inside: what goes in it goes in that setting of the use
  let below: Node | undefined =
    slot.setting === undefined
      ? undefined
      : ({ slot: { into: slot.setting } } as unknown as Node)
  for (let a: Entry | null = entry; a; a = a.parent) {
    if (Array.isArray(a.w.state))
      for (const s of a.w.state) if (isObj(s)) list.push(s as StateDecl)
    if (a.w.kind === 'instance' && typeof a.w.component === 'string')
      list.push(...slotStates(c, c.comps.get(a.w.component), below, seen))
    below = a.w
  }
  return list
}

/** Whether the element a node draws carries a state of that name: its own, or for a use one on its component's top part, through uses at the top. */
function holds(
  c: Ctx,
  w: Node,
  name: string,
  seen = new Set<string>(),
): boolean {
  if (declIn(w.state, name)) return true
  const id = w.component as string
  const top = w.kind === 'instance' ? c.compTrees.get(id)?.root : undefined
  return !!top && !seen.has(id) && holds(c, top, name, seen.add(id))
}

/** Whether any node in a tree holds a state of that name, or uses a component whose master does. */
export const heldIn = (c: Ctx, t: Tree | undefined, name: string) =>
  !!t?.entries.some(
    ({ w }) =>
      !!declIn(w.state, name) ||
      (w.kind === 'instance' &&
        masterStates(c, c.comps.get(w.component as string)).names.has(name)),
  )

/** The scope needed for lookup, also available on composed nodes which have no authored Entry. */
export type StateScope = { w: Node; parent: StateScope | null }
/**
 * The nearest state of that name held by this node or an ancestor, with its values. A use's slot children also see the states of its component.
 * The header root's states are site-wide, so a page or the footer sees them too.
 */
export function stateIn(
  c: Ctx,
  t: Tree,
  e: StateScope | null,
  name: unknown,
  headerStates = c.header?.root.state,
): { s: StateDecl; values: string[] } | undefined {
  const found = (s: StateDecl) => ({
    s,
    values:
      s.values === 'on-off'
        ? ['on', 'off']
        : Array.isArray(s.values)
          ? s.values
          : [],
  })
  let below: Node | undefined
  for (let a = e; a; a = a.parent) {
    const s =
      declIn(a.w.state, name) ??
      (a.w.kind === 'instance'
        ? slotStates(c, c.comps.get(a.w.component as string), below).find(
            x => x.name === name,
          )
        : undefined)
    if (s) return found(s)
    below = a.w
  }
  const site =
    t.which === 'page' || t.which === 'footer'
      ? declIn(headerStates, name)
      : undefined
  if (site) return found(site)
}

/**
 * The list tools' settings are written as `data-s-<name>`, which a state of that name on the same node or around it also writes, and the
 * states script finds a state by the nearest such attribute. A button's words are written in a `data-s-label` span as well.
 */
const claims: [string, string, string[]][] = [
  ['props.tag', 'tag', ['tag']],
  ['bind.tag', 'tag', ['tag']],
  ['props.chunk', 'chunk', ['chunk']],
  ['props.done', 'done', ['done', 'label']],
  ['props.busy', 'busy', ['busy', 'label']],
]
const claimed = (w: Node, path: string) => {
  const [from, key] = path.split('.')
  const set = w[from as 'props' | 'bind']
  return isObj(set) && set[key!] !== undefined
}

const claimedAbove = (e: StateScope, path: string) => {
  for (let a = e.parent; a; a = a.parent) if (claimed(a.w, path)) return true
  return false
}

/** The settings of a node, raw or composed, whose word a state held on it or around it also writes. */
export function claimProblems(
  c: Ctx,
  t: Tree,
  e: StateScope,
  say: (message: string, path: string) => void,
  headerStates?: StateDecl[],
) {
  const { w } = e
  for (const [path, prop, names] of claims) {
    if (!claimed(w, path)) continue
    const name = names.find(n => stateIn(c, t, e, n, headerStates))
    if (name)
      say(
        `Its ${prop} is written as data-s-${name}, which the state "${name}" held here or around it also uses; rename the state.`,
        path,
      )
  }
}

/** Why a node may not hold a state of that name: a block around it writes the same word for a setting. */
export const heldBad = (e: StateScope, name: string): string | undefined => {
  const hit = claims.find(
    ([path, , ns]) => ns.includes(name) && claimedAbove(e, path),
  )
  return (
    hit &&
    `The state "${name}" would read the data-s-${name} an ancestor writes for its ${hit[1]}; rename the state.`
  )
}

/** Why an action may not sit on its button: it reads a word a state held there also writes. */
const readBad = (c: Ctx, w: Node, trig: unknown): string | undefined => {
  const off = ownRead(c, w, trig)
  return (
    off &&
    `This action reads data-s-${off} on its own button, which the state "${off}" held here also writes; rename the state.`
  )
}

/** The state words of a composed node: its settings, the states it holds and what its own actions read. */
export function stateWordProblems(
  c: Ctx,
  t: Tree,
  e: StateScope,
  say: (message: string, path: string) => void,
  headerStates?: StateDecl[],
) {
  claimProblems(c, t, e, say, headerStates)
  for (const { name } of e.w.state ?? []) {
    const m = heldBad(e, name)
    if (m) say(m, 'state')
  }
  e.w.on?.forEach((trig, i) => {
    const m = readBad(c, e.w, trig)
    if (m) say(m, `on.${i}.do`)
  })
}

/** Why nothing but its field may set a state, if it follows one. */
export const followsField = (s: StateDecl | undefined): string | undefined =>
  s?.follows === undefined
    ? undefined
    : `The state "${s.name}" follows a field, so nothing else can set it: change the field.`

/** Why a state may not follow the node it names: it is not inside the holder, is drawn more than once, or has other values. */
function followsBad(
  c: Ctx,
  t: Tree,
  e: Entry,
  s: StateDecl,
): string | undefined {
  const says = `The state "${s.name}"`
  const named = `${says} follows ${choices([s.follows])}`
  const inside = t.entries.find(x => x.w.id === s.follows)
  let copied = false
  let a: Entry | null | undefined = inside
  for (; a && a.w !== e.w; a = a.parent) copied ||= a.w.repeat !== undefined
  if (!inside || !a || inside.w === e.w)
    return `${named}, which is not inside this block: put the state on a block that holds the field.`
  if (copied)
    return `${named}, which is drawn more than once: follow a field that is there once.`
  if (!followable(inside.w))
    return `${named}, which is neither a field nor a block with fields: a row, column, grid, box or form.`
  const { w } = inside
  const as = followedAs(w)
  const p = isObj(w.props) ? w.props : {}
  if (as !== 'pick' && s.values !== 'on-off')
    return `${says} follows a ${w.kind === 'field' ? (as === 'tick' ? String(p.input) : 'field that is filled or not') : 'block'}, so its values are "on-off".`
  if (as === 'right') return
  let starts = p.checked === true ? 'on' : 'off'
  if (as === 'pick') {
    const options = (Array.isArray(p.options) ? p.options : []).map(o =>
      isObj(o) ? (o as Obj).value : undefined,
    )
    const odd = valuesOf(s).find(x => x !== s.initial && !options.includes(x))
    if (odd !== undefined)
      return `${says} follows a field with no option "${odd}": its values are the field's options, and one more for "none chosen".`
    starts = valuesOf(s).find(x => x === p.value) ?? s.initial
  }
  // a value the page brings is there only when it runs
  const bound = isObj(w.bind) && (w.bind.value ?? w.bind.checked)
  // a question asked after another starts with nothing chosen (validate/follows.ts)
  let asked = false
  for (a = inside; a; a = a.parent)
    asked ||= hides(a.w).some(name => stateIn(c, t, a!, name)?.s.follows)
  if (!bound && !asked && starts !== s.initial)
    return `${says} starts as "${s.initial}", but its field starts as "${starts}".`
}

export function checkStates(
  c: Ctx,
  t: TCtx,
  e: Entry,
  say: (message: string, path?: string, code?: Code) => void,
) {
  const { w } = e
  if (w.kind === 'instance') {
    const comp = c.comps.get(w.component as string)
    for (const name of masterStates(c, comp).names)
      if (stateIn(c, t, e.parent, name))
        say(
          `${comp!.name} has a state called ${name}, which this part of the page already has.`,
          'state',
        )
  }
  if (w.state !== undefined) {
    const list = w.state as unknown
    if (!Array.isArray(list) || list.length > MAX_STATES)
      say(`Its states are not a list of at most ${MAX_STATES}.`, 'state')
    else {
      const names = new Set<string>()
      for (const s of list) {
        const v = isObj(s) ? s.values : undefined
        const values =
          v === 'on-off'
            ? ['on', 'off']
            : Array.isArray(v) &&
                v.length >= 2 &&
                v.length <= MAX_STATE_VALUES &&
                v.every(x => typeof x === 'string' && STATE_NAME.test(x)) &&
                new Set(v).size === v.length
              ? (v as string[])
              : null
        if (
          isObj(s) &&
          typeof s.name === 'string' &&
          STATE_NAME.test(s.name) &&
          RESERVED.has(s.name)
        ) {
          say(
            `${s.name} is a word the site uses itself; pick another name.`,
            'state',
          )
          continue
        }
        if (
          !isObj(s) ||
          !only(s, ['name', 'values', 'initial', 'follows', 'lasts']) ||
          !stateNameOk(s.name) ||
          !values ||
          typeof s.initial !== 'string' ||
          !values.includes(s.initial)
        ) {
          say(
            'A state it holds is { "name", "values", "initial" }: a name, "on-off" or 2 to 16 different values, and in "initial" the value it starts at, all of 1 to 32 lowercase letters, digits and dashes.',
            'state',
          )
          continue
        }
        const name = s.name
        if (names.has(name)) say(`It holds the state "${name}" twice.`, 'state')
        // The header root's names are site-wide: no page or footer holder, nested or not, may reuse one, and the header can't take a name they hold.
        else if (
          (t.which === 'page' || t.which === 'footer') &&
          declIn(c.header?.root.state, name)
        )
          say(`The header already has a state called ${name}.`, 'state')
        else if (
          t.which === 'header' &&
          !e.parent &&
          [...c.pages, c.footer].some(x => heldIn(c, x, name))
        )
          say(
            `A page or the footer already has a state called ${name}.`,
            'state',
          )
        else if (stateIn(c, t, e.parent, name))
          say(
            `The state "${name}" is already held by a node around it.`,
            'state',
          )
        else if (
          w.kind === 'instance' &&
          masterStates(c, c.comps.get(w.component as string)).names.has(name)
        )
          say(`Its state "${name}" is already held by its component.`, 'state')
        else {
          // a state of a tool prop's name would read the `data-s-<name>` an ancestor writes for it
          const m = heldBad(e, name)
          if (m) say(m, 'state')
        }
        const lost =
          s.follows !== undefined &&
          followsBad(c, t, e, s as unknown as StateDecl)
        if (lost) say(lost, 'state')
        if (s.lasts !== undefined)
          if (!lastsOk(s.lasts)) say('A state lasts 3000 to 60000 ms.', 'state')
          else if (s.follows !== undefined)
            say(
              `The state "${name}" follows a field, so it cannot also have lasts.`,
              'state',
            )
        names.add(name)
      }
    }
  }
  claimProblems(c, t, e, say)
  tagProblems(w, say)
  if (w.kind === 'video') filmProblems(c, t, e, say)
  if (w.on !== undefined) {
    if (!Array.isArray(w.on) || w.on.length > MAX_TRIGGERS)
      say(`Its triggers are not a list of at most ${MAX_TRIGGERS}.`, 'on')
    else
      w.on.forEach((trig, i) => {
        const m = triggerBad(c, t, e, trig)
        const off = readBad(c, w, trig)
        if (off) say(off, `on.${i}.do`)
        const read = listRead(c, t, trig)
        if (read) say(listReadSaid(read), `on.${i}.do`)
        if (typeof m === 'string') say(m, `on.${i}`)
        else if (m)
          say(m.message, m.path ? `on.${i}.${m.path}` : `on.${i}`, m.code)
      })
  }
}

/** A film that starts by itself is silent, and a visitor can stop it. */
function filmProblems(
  c: Ctx,
  t: TCtx,
  e: Entry,
  say: (message: string, path: string) => void,
) {
  const p = isObj(e.w.props) ? e.w.props : {}
  if (p.autoplay !== true) {
    if (p.playing !== undefined)
      say(
        'playing says whether a film with autoplay plays: add autoplay, or remove playing.',
        'props.playing',
      )
    return
  }
  if (p.muted !== true)
    say('A browser starts only a silent video: add muted.', 'props.autoplay')
  const stops = (x: Entry) =>
    Array.isArray(x.w.on) &&
    x.w.on.some(
      k => k?.on === 'click' && isObj(k.do) && (k.do as Obj).pause === e.w.id,
    )
  if (
    p.controls === false &&
    ![t, ...(t.comp ? [] : [c.header, c.footer])].some(x =>
      x?.entries.some(stops),
    )
  )
    say(
      `A film that plays by itself needs a way to stop it: leave its controls on, or add a button with do: { "pause": ${JSON.stringify(e.w.id ?? 'the id of the video')} }.`,
      'props.controls',
    )
  if (
    p.playing !== undefined &&
    stateIn(c, t, e, p.playing)?.s.values !== 'on-off'
  )
    say(
      'playing names an on or off state that this node or the nodes around it hold.',
      'props.playing',
    )
}

const tagKinds = ['box', 'row', 'column', 'grid', 'button']
const tagLostMessage = (lost: string[]) =>
  `Its tag loses "${lost
    .slice(0, 3)
    .map(x => x.slice(0, 20))
    .join(
      '", "',
    )}": a tag word is 1 to 32 of a-z, 0-9 and "-", at most 12 words. Rewrite the tag with plain words.`

/** Tag word-loss and single-word filter checks for a node (raw or composed). */
export function tagProblems(
  w: Node,
  say: (message: string, path: string) => void,
): void {
  const tag = isObj(w.props) ? w.props.tag : undefined
  const lost = tagKinds.includes(w.kind) ? tagLost(tag) : []
  if (lost.length) say(tagLostMessage(lost), 'props.tag')
  if (
    Array.isArray(w.on) &&
    w.on.some(
      trig =>
        isObj(trig) &&
        isObj(trig.do) &&
        'filter' in trig.do &&
        !byData(trig.on, trig.do),
    ) &&
    tagWords(tag).includes(' ')
  )
    say('A filter button takes one word as its tag.', 'props.tag')
}

/** What each action reads off its own button (scripts/toolsHost.ts), so a state of that name there is misread even when the setting is absent. */
const READS: Record<string, string[]> = {
  copy: ['done'],
  more: ['done', 'busy'],
  filter: ['tag'],
}

/** The first of those names a state on `w` also writes. A setting that is there is refused above, at the setting. */
function ownRead(c: Ctx, w: Node, trig: unknown): string | undefined {
  const verb = isObj(trig) && isObj(trig.do) ? Object.keys(trig.do)[0]! : ''
  const set = { ...(isObj(w.props) ? w.props : {}), ...w.bind } as Obj
  // an own key only: a stored verb may be any word, "constructor" included
  if (!Object.hasOwn(READS, verb)) return undefined
  return READS[verb]!.find(name => set[name] === undefined && holds(c, w, name))
}

export const listReadSaid = (read: string) =>
  `This action reads data-s-${read} on the list, which the state "${read}" held there also writes; rename the state.`
/** The same for what an action reads off another node: a filtered list's rows (`tag`) and a turned list's own `chunk`. */
export function listRead(c: Ctx, t: TCtx, trig: unknown): string | undefined {
  const d = isObj(trig) && isObj(trig.do) ? trig.do : {}
  const list = (id: unknown) =>
    typeof id === 'string' ? t.targets.get(id) : undefined
  if (list(d.filter)?.children?.some(r => holds(c, r, 'tag'))) return 'tag'
  const turned = list(d.turn)
  const set = isObj(turned?.props) ? turned.props.chunk : undefined
  if (turned && set === undefined && holds(c, turned, 'chunk')) return 'chunk'
  return undefined
}

export function triggerBad(
  c: Ctx,
  t: TCtx,
  e: Entry,
  trig: unknown,
): string | { message: string; code?: Code; path?: string } | null {
  const { w } = e
  if (
    !isObj(trig) ||
    !only(trig, ['on', 'do']) ||
    !oneOf(trig.on, EVENTS) ||
    !isObj(trig.do)
  )
    return 'A trigger needs an event and an action.'
  if (trig.on === 'click' && w.kind !== 'button')
    return 'Click can only go on a button or a link, so everything stays reachable by keyboard.'
  if (trig.on === 'submit' && w.kind !== 'form')
    return 'Submit can only go on a form.'
  // The action's own key, whatever order stored JSON keeps its keys in.
  const d = trig.do
  const verb = ACTIONS.find(k => Object.hasOwn(d, k))
  if ((verb === 'open' || verb === 'close') && trig.on !== 'click')
    return 'Open and close work on a click.'
  if (verb === 'goTo' && trig.on !== 'click' && trig.on !== 'submit')
    return 'Going to another page works on a click or when a form is sent.'
  if (trig.on === 'change' && w.kind !== 'field')
    return 'Change can only go on a field.'
  if (
    trig.on === 'change' &&
    !oneOf(verb, ['value', 'clear', 'load', 'filter', 'sort'])
  )
    return 'A change of a field sets or clears a site value, loads a live node, or filters or sorts a list: { value, from } keeps what was chosen.'
  if (trig.on === 'scroll' && verb !== 'progress')
    return 'Scrolling only sizes a progress bar.'
  if (isListTool(verb)) return listToolBad(c, t, e, trig.on, verb, d)
  const target = (id: unknown) =>
    typeof id === 'string' ? t.targets.get(id) : undefined
  if (d.valid !== undefined && (verb === 'set' || verb === 'step')) {
    let a: Entry | null = e
    while (a && a.w.kind !== 'form') a = a.parent
    if (d.valid !== true || trig.on !== 'click' || (!a && !t.comp))
      return 'valid is true, on a click inside a form: the step moves only when the fields that show are right.'
    if (w.kind !== 'button' || w.props?.link !== undefined)
      return 'valid works on a button with no link: remove link, or valid.'
    if (a?.w.props?.validate === 'server')
      return 'valid asks the browser to check the fields, and this form leaves that to the server: remove valid, or validate.'
  }
  if (oneOf(verb, ['set', 'toggle', 'step'])) {
    const m = followsField(stateIn(c, t, e, d[verb])?.s)
    if (m) return m
  }
  switch (verb) {
    case 'set': {
      const st = only(d, ['set', 'to', 'valid'])
        ? stateIn(c, t, e, d.set)
        : undefined
      if (!st)
        return 'A trigger sets a state that this node and the nodes around it do not hold.'
      return typeof d.to === 'string' && st.values.includes(d.to)
        ? null
        : 'A trigger sets a state to a value it does not have.'
    }
    case 'step': {
      const st = only(d, ['step', 'by', 'over', 'valid'])
        ? stateIn(c, t, e, d.step)
        : undefined
      if (!st || st.s.values === 'on-off')
        return 'A step moves a list state that this node and the nodes around it hold.'
      const same =
        Array.isArray(d.over) &&
        d.over.length === st.values.length &&
        d.over.every((x, i) => x === st.values[i])
      return (d.by === 1 || d.by === -1) && same
        ? null
        : "A step goes one value forward or back, over the state's own values."
    }
    case 'toggle': {
      const st = only(d, ['toggle']) ? stateIn(c, t, e, d.toggle) : undefined
      return st?.s.values === 'on-off'
        ? null
        : 'A trigger can switch only an on or off state that this node or the nodes around it hold.'
    }
    case 'scrollTo':
      return only(d, ['scrollTo']) && target(d.scrollTo)
        ? null
        : 'A trigger scrolls to a node that does not exist.'
    case 'goTo':
      return only(d, ['goTo']) && !linkBad(d.goTo)
        ? null
        : `A trigger's goTo ${linkBad(d.goTo) ?? 'has a key beside it that it does not take.'}`
    case 'open':
    case 'close': {
      const id = d[verb]
      const layer =
        only(d, [verb]) &&
        typeof id === 'string' &&
        isObj(t.here.get(id)?.props)
          ? (t.here.get(id)!.props as Obj).layer
          : undefined
      if (typeof layer !== 'string' || !LAYERS.includes(layer))
        return `A trigger ${verb}s a node that is not a popover or dialog in this tree.`
      if (otherRow(c, t, e, id as string)) return OTHER_ROW
      const no = verb === 'open' && sheetBad(t, e, id as string)
      if (no) return no
      if (trig.on === 'click') {
        const p = isObj(w.props) ? w.props : {}
        const commands = (w.on ?? []).filter(
          x =>
            x?.on === 'click' &&
            isObj(x.do) &&
            ('open' in x.do || 'close' in x.do),
        ).length
        if (
          p.link !== undefined ||
          p.command !== undefined ||
          p.action !== undefined ||
          commands > 1
        )
          return 'A button that opens or closes a layer can have only that one command, and no link.'
      }
      return null
    }
    case 'play':
    case 'pause': {
      const id = d[verb]
      return only(d, [verb]) &&
        typeof id === 'string' &&
        target(id)?.kind === 'video'
        ? null
        : `A trigger ${verb}s a node that is not a video.`
    }
    case 'value':
    case 'clear':
    case 'load':
      return valueTriggerBad(c, t, e, d, trig.on)
    default:
      return 'A trigger has an action this site does not know.'
  }
}

/**
 * The list tools (scripts/toolsHost.ts). Each has its one event; the action itself is refused at `do`: a node that does not exist, a list that
 * does not repeat (or repeats live rows, which arrive after the script has wired the page), a `more` with no `chunk`, or a field it does not take.
 */
function listToolBad(
  c: Ctx,
  t: TCtx,
  e: Entry,
  on: unknown,
  verb: ListTool,
  d: Obj,
): string | { message: string; path: string } | null {
  const node = typeof d[verb] === 'string' ? t.targets.get(d[verb]) : undefined
  if (byData(on, d) && (on === 'click' || on === 'change'))
    return (verb === 'sort' ? sortBad : filterBad)(c, t, e, on, d, node)
  if (on !== toolEvent(verb))
    return verb === 'progress'
      ? 'A progress bar follows scrolling.'
      : `A ${verb} action works on a click.`
  const at = (message: string) => ({ message, path: 'do' })
  const rows = (says: string) => rowsBad(verb, d, node, says)
  switch (verb) {
    case 'copy':
      return only(d, ['copy']) && (d.copy === 'address' || node)
        ? null
        : at('A copy button copies a node of this page, or its "address".')
    case 'progress':
      return only(d, ['progress']) && (d.progress === 'page' || node)
        ? null
        : at('A progress bar follows a node of this page, or the "page".')
    case 'filter':
    case 'sort': {
      const says = 'A filter button filters a list that repeats its rows.'
      return only(d, ['filter']) ? rows(says) : at(says)
    }
    case 'turn': {
      const says =
        'A turn button moves a list that repeats its rows one row forward or back (by 1 or -1).'
      return only(d, ['turn', 'by']) && (d.by === 1 || d.by === -1)
        ? rows(says)
        : at(says)
    }
    case 'more': {
      const says =
        'A more button needs a list that repeats its rows and has a chunk: how many it shows at a time.'
      return only(d, ['more']) && isInt(node?.props?.chunk, 1, 50)
        ? rows(says)
        : at(says)
    }
    case 'scheme':
      return only(d, ['scheme']) && oneOf(d.scheme, SCHEMES)
        ? null
        : at(
            'A scheme button makes the site light, dark or auto, or toggles it.',
          )
  }
}

/** A tab (`aria-selected`) and a filter or scheme button (`aria-pressed`) already say their own state, so `current` is refused on them; a block is no link, so it takes `auto` alone. */
export function currentProblem(w: Node): string | undefined {
  const current = isObj(w.props) ? w.props.current : undefined
  if (current !== true && current !== 'auto') return undefined
  if (w.kind !== 'button')
    return current === true && w.kind !== 'text'
      ? 'A block is not a link: write current "auto" to mark the links inside it.'
      : undefined
  if (tabsOf(w) === 'tab')
    return 'A tab is marked by its panel being open, not as the current page: remove current.'
  return Array.isArray(w.on) &&
    w.on.some(
      x =>
        isObj(x) &&
        isObj(x.do) &&
        ('filter' in x.do || 'scheme' in x.do || 'sort' in x.do),
    )
    ? 'A filter, sort or scheme button is marked while it is pressed, not as the current page: remove current.'
    : undefined
}

export function checkCurrentButton(c: Ctx, t: Tree) {
  for (const { w } of t.entries) {
    const m = currentProblem(w)
    if (m) add(c, w, m, 'props.current')
  }
}

// ---- tabs ----

/** Tabs: a tab sits in a list and sets a state; a panel hides to start with and shows on one value; one list per state holder; each value has one tab and one panel. */
export function checkTabs(c: Ctx, t: Tree) {
  if (!t.entries.some(e => tabsOf(e.w))) return
  const say = (w: Node, message: string, path = 'props.tabs') =>
    add(c, w, message, path)
  const listOf = new Map<StateDecl, Node>()
  const stateOf = new Map<Node, StateDecl>()
  const tabsOn = new Map<StateDecl, { w: Node; to: string }[]>()
  const panelsOn = new Map<StateDecl, { w: Node; is: string }[]>()
  // A state held by the header's root is site-wide: a tab or panel that relies on it would pair across the header and the page.
  const sitewide = (s: StateDecl) =>
    t.which !== 'header' &&
    Array.isArray(c.header?.root.state) &&
    c.header.root.state.includes(s)
  for (const e of t.entries) {
    const w = e.w
    const kind = tabsOf(w)
    if (kind === 'tab') {
      let list: Entry | undefined
      for (let a = e.parent; a && !list; a = a.parent)
        if (tabsOf(a.w) === 'list') list = a
      const bp = isObj(w.props) ? w.props : {}
      if (
        bp.link !== undefined ||
        bp.command !== undefined ||
        bp.opens !== undefined ||
        bp.action !== undefined
      )
        say(w, 'A tab only switches its panel.')
      if (!list) {
        say(w, 'A tab needs to sit inside a tab list.')
        continue
      }
      const set = tabSets(w)
      const st = set && stateIn(c, t, e, set.state)
      if (!set || !st) {
        say(
          w,
          "A tab needs to set the list's state: one click that sets a state this node holds or sits inside.",
          'on',
        )
        continue
      }
      if (sitewide(st.s)) {
        say(w, 'A tab and its panel need to be in the same part of the page.')
        continue
      }
      if (listOf.get(st.s) && listOf.get(st.s) !== list.w)
        say(w, 'Use one tab list for each state.')
      listOf.set(st.s, list.w)
      if (stateOf.get(list.w) && stateOf.get(list.w) !== st.s)
        say(w, 'Every tab in a list needs to set the same state.', 'on')
      stateOf.set(list.w, st.s)
      tabsOn.set(st.s, [...(tabsOn.get(st.s) ?? []), { w, to: set.to }])
    } else if (kind === 'panel') {
      const shows = panelShows(w)
      const st = shows && stateIn(c, t, e, shows.state)
      if (!shows || !st)
        say(
          w,
          'A tab panel needs to be hidden to start with and shown when a state has one value.',
          'style',
        )
      else if (sitewide(st.s))
        say(w, 'A tab and its panel need to be in the same part of the page.')
      else
        panelsOn.set(st.s, [...(panelsOn.get(st.s) ?? []), { w, is: shows.is }])
    } else if (kind === 'list') {
      const lp = isObj(w.props) ? w.props : {}
      if (
        lp.as === 'nav' ||
        lp.as === 'breadcrumb' ||
        e.parent?.w.kind === 'list'
      )
        say(w, "A tab list can't also be a menu or a list item.")
      let tabCount = 0
      let loose = false
      for (const x of t.entries) {
        let inside = false
        for (let a = x.parent; a; a = a.parent) if (a === e) inside = true
        if (!inside) continue
        if (tabsOf(x.w) === 'tab') tabCount++
        else if (
          x.w.kind === 'button' ||
          (x.w.kind === 'text' &&
            runLists(x.w).some(([, runs]) =>
              runs.some(r => isObj(r) && r.link !== undefined),
            ))
        )
          loose = true
      }
      if (lp.keys !== undefined)
        say(
          w,
          'A tab list already moves with the arrow keys: remove keys.',
          'props.keys',
        )
      if (!tabCount) say(w, 'A tab list needs at least one tab.')
      if (loose)
        say(w, 'A tab list can only hold tabs, with no other buttons or links.')
    }
  }
  // Each tab value is set by one tab and shown by one panel.
  for (const [decl, tabs] of tabsOn) {
    const panels = panelsOn.get(decl) ?? []
    for (const x of tabs) {
      if (tabs.filter(y => y.to === x.to).length > 1)
        say(x.w, 'Two tabs set the same value.', 'on')
      else if (panels.filter(p => p.is === x.to).length !== 1)
        say(x.w, 'Each tab needs exactly one panel.', 'on')
    }
    for (const p of panels)
      if (tabs.filter(x => x.to === p.is).length !== 1)
        say(p.w, 'Each panel needs exactly one tab.', 'style')
  }
  for (const e of t.entries) {
    const shows = tabsOf(e.w) === 'panel' ? panelShows(e.w) : undefined
    const st = shows && stateIn(c, t, e, shows.state)
    if (st && !sitewide(st.s) && !listOf.has(st.s))
      say(e.w, 'A tab panel needs a tab list that sets its state.')
  }
}
