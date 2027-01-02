import type { Code, Node, SiteDocument, StateDecl } from '../document/index.ts'
import { itemStateOk, MIN_EVERY, nameOk, siteStateOk } from '../document/app.ts'
import {
  UNSAFE_FIELDS,
  choices,
  isNum,
  isObj,
  VALUE_WORD_MAX,
} from '../document/rules.ts'
import { templateIndex } from '../document/tree.ts'
import { isListTool } from '../document/listTools.ts'
import {
  add,
  addComposed,
  idOf,
  oneOf,
  only,
  type AppScope,
  type Ctx,
  type Entry,
  type TCtx,
  type Tree,
} from './common.ts'
import { lookup, rowWhenBad } from './data.ts'
import { followsField, stateIn } from './states.ts'

const LIVE_KEYS = ['source', 'load', 'send', 'rows', 'then', 'else']
const LOADS = ['view', 'enter-view', 'trigger', 'submit']
const MAX_REPLIES = 8
const MAX_SEND = 16
/** The most values one `store` map keeps. */
const MAX_STORE = 32
const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/
/** A name of a field of an answer: plain, and never one that reaches a prototype. */
const fieldNameOk = (v: unknown): v is string =>
  typeof v === 'string' && FIELD_NAME.test(v) && !UNSAFE_FIELDS.includes(v)
/** The values of the reserved state a live node holds. */
export const LIVE_VALUES = ['loading', 'sending', 'ready', 'empty', 'error']
const LIVE_DECL: StateDecl = {
  name: 'live',
  values: LIVE_VALUES,
  initial: 'loading',
}
/** The unsupported settings of a live list: the backend does these through `send`. */
const LIST_ONLY = ['filter', 'exclude', 'sort', 'group', 'skip']

/** The maps a live node, a reply and a trigger are judged against. */
export const appScope = (doc: SiteDocument): AppScope => ({
  values: new Map((doc.values ?? []).map(v => [v.name, v])),
  sources: new Map((doc.liveSources ?? []).map(s => [s.name, s])),
  // one made from each row is many pages, so nothing goes to it by its id
  pages: new Set(doc.pages.filter(p => p.each === undefined).map(p => p.id)),
  swap: doc.navigation === 'swap',
})

/** The state `live` of this node or the nearest node around it that has a live setting. */
export function liveStateIn(
  e: { w: Node; parent: unknown } | null,
  name: unknown,
): { s: StateDecl; values: string[] } | undefined {
  if (name !== 'live') return undefined
  for (
    let a = e as { w: Node; parent: typeof e } | null;
    a;
    a = a.parent as typeof a
  )
    if (isObj(a.w.live)) return { s: LIVE_DECL, values: LIVE_VALUES }
}

/** Why a `when` layer on a site value is wrong, with the values it could take: null when it is fine. */
export function siteWhenBad(
  c: Ctx,
  state: string,
  is: string,
): { message: string; allowed?: string[] } | null {
  const v = c.app.values.get(state.slice(5))
  if (!v)
    return {
      message: `Its style reacts to "${state.slice(0, 40)}", a value the site has not declared.`,
    }
  if (v.secret)
    return oneOf(is, ['set', 'unset'])
      ? null
      : {
          message: 'A secret value reads only as set or unset.',
          allowed: ['set', 'unset'],
        }
  return v.type === 'boolean' && !oneOf(is, ['true', 'false'])
    ? {
        message: 'A boolean value reads as true or false.',
        allowed: ['true', 'false'],
      }
    : null
}

type Say = (message: string, path?: string, code?: Code) => void

/** Why what a node does for a state (its style, or an act it offers) names one it cannot see, or a value that one does not have. */
export function whenBad(
  c: Ctx,
  t: TCtx,
  e: Entry,
  x: { state: string; is: string | number | boolean },
  what: 'style' | 'act' = 'style',
): { message: string; allowed?: string[] } | null {
  if (what === 'style' && itemStateOk(x.state)) {
    const m = rowWhenBad(e.items, x.state, x.is)
    return m === undefined ? null : { message: m }
  }
  const is = String(x.is)
  if (siteStateOk(x.state)) {
    const m = siteWhenBad(c, x.state, is)
    return m && { ...m, message: m.message.replace('Its style', `Its ${what}`) }
  }
  const st = stateIn(c, t, e, x.state) ?? liveStateIn(e, x.state)
  if (!st)
    return {
      message: `Its ${what} reacts to "${x.state}", a state that this node and the nodes around it do not hold.`,
    }
  return st.values.includes(is)
    ? null
    : {
        message: `Its ${what} reacts to "${x.state}" being "${is}", which is not a value of that state.`,
      }
}

/** The `when` layers of a style that read a site value wrongly (a secret by anything but set or unset, a value never declared), or a field of the row (`items`, the rows around the part), each as a problem on `w` at `at`. */
export function siteWhenProblems(
  c: Ctx,
  w: Node,
  style: unknown,
  at: string,
  items: Entry['items'] = [],
) {
  if (!isObj(style) || !Array.isArray(style.when)) return
  for (const x of style.when as unknown[]) {
    if (isObj(x) && itemStateOk(x.state)) {
      const m = rowWhenBad(items, x.state, x.is)
      if (m) add(c, w, m, at)
      continue
    }
    if (!isObj(x) || !siteStateOk(x.state) || typeof x.is !== 'string') continue
    const m = siteWhenBad(c, x.state, x.is)
    if (m)
      c.out.push({
        code: 'INVALID_NODE',
        message: m.message,
        nodeId: idOf(w),
        path: at,
        ...(m.allowed ? { allowed: m.allowed } : {}),
      })
  }
}

/** The rows around a part of a component, by the part's id: none but those the component repeats itself. */
const itemsOf = (c: Ctx, comp: unknown, part: string): Entry['items'] =>
  c.compTrees.get(comp as string)?.entries.find(e => e.w.id === part)?.items ??
  []

/** The same check on the layers a component's looks (`variants`) carry in their patches. */
export function checkVariantWhen(
  c: Ctx,
  w: Node,
  variants: unknown,
  comp?: string,
) {
  if (!Array.isArray(variants)) return
  variants.forEach((v: unknown, i) => {
    if (!isObj(v) || !isObj(v.patch)) return
    for (const [id, o] of Object.entries(v.patch))
      if (isObj(o))
        siteWhenProblems(
          c,
          w,
          o.style,
          `variants.${i}.patch.${id.slice(0, 40)}.style.when`,
          itemsOf(c, comp, id),
        )
  })
}

/** The checks of the field props `key` and `input`, and of a node's `live` setting, on the authored node. */
export function checkLive(c: Ctx, t: TCtx, e: Entry, say: Say) {
  const { w } = e
  const pr = isObj(w.props) ? w.props : {}
  if (w.kind === 'field' && pr.key !== undefined && !nameOk(pr.key))
    say(
      'Its key is a lower-case letter and then up to 31 letters or digits.',
      'props.key',
    )
  if (w.kind === 'field' && pr.post !== undefined && !nameOk(pr.post))
    say(
      "A field's post name is a lower-case letter then up to 31 letters or digits, the name the form sends it under.",
      'props.post',
    )
  // a use's overrides are a second way to author a `when` layer
  if (w.kind === 'instance' && isObj(w.overrides))
    for (const [id, o] of Object.entries(w.overrides))
      if (isObj(o))
        siteWhenProblems(
          c,
          w,
          o.style,
          `overrides.${id.slice(0, 40)}.style.when`,
          // the part's own list first, as `expand` reads the nearest row
          [...itemsOf(c, w.component, id), ...e.items],
        )
  if (w.live === undefined) return
  const live = w.live as unknown
  const at = (p: string) => `live.${p}`
  if (!isObj(live)) return say('Its live setting must be an object.', 'live')
  if (w.kind === 'instance')
    return say('A component use has no live setting of its own.', 'live')
  for (const k of Object.keys(live))
    if (!LIVE_KEYS.includes(k))
      say(
        `Its live setting has a field this version does not know: ${k.slice(0, 40)}.`,
        at(k.slice(0, 40)),
      )
  if (!(typeof live.source === 'string' && c.app.sources.has(live.source)))
    say(
      'Its live setting names a live source the site has not declared.',
      at('source'),
      'UNKNOWN_SOURCE',
    )
  const load = live.load
  if (typeof load === 'string') {
    if (!LOADS.includes(load))
      say(
        'It loads on view, enter-view, trigger, submit or every n seconds.',
        at('load'),
      )
    else if (load === 'submit' && w.kind !== 'form')
      say('Loading on submit belongs to a form.', at('load'))
  } else if (isObj(load)) {
    for (const k of Object.keys(load))
      if (k !== 'every')
        say(
          `A load has a field this version does not know: ${k.slice(0, 40)}.`,
          at(`load.${k.slice(0, 40)}`),
        )
    if (!isNum(load.every, MIN_EVERY, 86400))
      c.out.push({
        code: 'INVALID_NODE',
        message: `A node reloads at most every ${MIN_EVERY} seconds, at most daily.`,
        nodeId: idOf(w),
        path: at('load.every'),
        limit: MIN_EVERY,
      })
  } else
    say(
      'It loads on view, enter-view, trigger, submit or every n seconds.',
      at('load'),
    )
  if (live.rows !== undefined && !fieldNameOk(live.rows))
    say('rows names the field of the answer that holds the rows.', at('rows'))
  checkSend(c, w, live.send, say)
  if (load !== 'submit' && load !== 'trigger' && linkWrites(c, w))
    say(LINK_WRITES, at('load'), 'POLICY_VIOLATION')
  for (const key of ['then', 'else'] as const)
    if (live[key] !== undefined) checkReplies(c, t, e, live[key], key, say)
  if (
    Array.isArray(w.state) &&
    w.state.some(s => isObj(s) && s.name === 'live')
  )
    say('A live node holds the state "live" itself.', 'state')
  if (w.repeat !== undefined && isObj(w.repeat)) {
    const r = w.repeat as Record<string, unknown>
    for (const k of LIST_ONLY)
      if (r[k] !== undefined)
        say(
          `A live list takes repeat.max only: ${k} is something the backend does through send.`,
          `repeat.${k}`,
          'UNSUPPORTED_CAPABILITY',
        )
    if (typeof r.source !== 'string')
      say(
        'A live list names a registered source, not a field of an enclosing row.',
        'repeat.source',
        'UNKNOWN_SOURCE',
      )
  }
}

/** Whether what a live node asks for is a write with the visitor's own cookies that sends a value any link can set. */
export function linkWrites(c: Ctx, w: Node | undefined): boolean {
  const live = w?.live as unknown
  if (!isObj(live) || !isObj(live.send)) return false
  const s = c.app.sources.get(String(live.source))
  return (
    s?.method === 'POST' &&
    s.cookies === true &&
    Object.values(live.send).some(
      x => isObj(x) && c.app.values.get(String(x.value))?.query !== undefined,
    )
  )
}
export const LINK_WRITES =
  'A link could make this request as the visitor: load it on submit.'

function checkSend(c: Ctx, w: Node, send: unknown, say: Say) {
  if (send === undefined) return
  if (!isObj(send)) return say('send must be an object.', 'live.send')
  const entries = Object.entries(send)
  if (entries.length > MAX_SEND)
    return say(
      `A request sends at most ${MAX_SEND} things.`,
      'live.send',
      'RESOURCE_LIMIT_EXCEEDED',
    )
  for (const [k, v] of entries) {
    const at = `live.send.${k.slice(0, 40)}`
    if (!nameOk(k))
      say(
        'A sent name is a lower-case letter and then up to 31 letters or digits.',
        at,
      )
    else if (!isObj(v) || Object.keys(v).length !== 1)
      say('A sent thing is { value }, { field } or { text }.', at)
    else if ('value' in v) {
      const x =
        typeof v.value === 'string' ? c.app.values.get(v.value) : undefined
      if (!x) say('It sends a value the site has not declared.', `${at}.value`)
      else if (x.secret)
        say(
          'A secret value is sent only as the Authorization header, never in the request.',
          `${at}.value`,
          'POLICY_VIOLATION',
        )
    } else if ('field' in v) {
      if (w.kind !== 'form') say('Only a form sends a field.', `${at}.field`)
      else if (!nameOk(v.field))
        say('A sent field is the key of a field.', `${at}.field`)
    } else if ('text' in v) {
      if (!(
        (typeof v.text === 'string' && v.text.length <= 200) ||
        typeof v.text === 'boolean' ||
        isNum(v.text, -1e12, 1e12)
      ))
        say('A sent text is a short text, a number or a boolean.', `${at}.text`)
    } else say('A sent thing is { value }, { field } or { text }.', at)
  }
}

export const NO_LAYER =
  'It closes the dialog or popover this block is in, and it is in none.'

function checkReplies(
  c: Ctx,
  t: TCtx,
  e: Entry,
  list: unknown,
  key: 'then' | 'else',
  say: Say,
) {
  const base = `live.${key}`
  if (!Array.isArray(list)) return say(`${key} must be a list.`, base)
  if (list.length > MAX_REPLIES)
    return say(
      `A live node has at most ${MAX_REPLIES} replies in ${key}.`,
      base,
      'RESOURCE_LIMIT_EXCEEDED',
    )
  const goTos = new Set<unknown>()
  let viewStore: string | undefined
  // the values stored so far, and whether a map stored each: two single entries for one value are allowed, as before maps
  const kept = new Map<string, boolean>()
  const store = (name: string, at: string, map: boolean) => {
    const v = c.app.values.get(name)
    if (!v) return say('It stores into a value the site has not declared.', at)
    if (kept.has(name) && (map || kept.get(name)))
      say(`${key} stores into the value "${name}" twice.`, at)
    kept.set(name, map || !!kept.get(name))
    if (v.keep === 'view') viewStore ??= at
  }
  list.forEach((reply: unknown, i) => {
    const at = `${base}.${i}`
    if (!isObj(reply)) return say('A reply must be an object.', at)
    const { status, ...r } = reply
    if (
      status !== undefined &&
      !(
        key === 'else' &&
        Number.isInteger(status) &&
        (status === 0 || isNum(status, 300, 599))
      )
    )
      say(
        key === 'then'
          ? 'Only a reply in else has a status: then runs for an answer that came.'
          : 'status is the status of the refusal, 300 to 599, or 0 for no answer or one that cannot be read.',
        `${at}.status`,
      )
    if ('store' in r && isObj(r.store)) {
      const pairs = Object.entries(r.store)
      if (r.field !== undefined)
        say('A store map names its fields itself: remove field.', `${at}.field`)
      else if (!only(r, ['store']) || !pairs.length || pairs.length > MAX_STORE)
        say(
          `A store map is { store: { value: field } }, with 1 to ${MAX_STORE} values and nothing beside it.`,
          at,
        )
      else if (status !== undefined)
        say(
          'A reply for one status stores one value: { status, store, field }.',
          `${at}.status`,
        )
      else
        for (const [name, field] of pairs) {
          const here = `${at}.store.${name.slice(0, 40)}`
          if (!fieldNameOk(field))
            say('A store map gives each value a field of the answer.', here)
          else store(name, here, true)
        }
    } else if ('store' in r) {
      if (!only(r, ['store', 'field']) || !fieldNameOk(r.field))
        say('A store reply is { store, field }.', at)
      else store(String(r.store), `${at}.store`, false)
    } else if ('clear' in r) {
      if (!only(r, ['clear'])) say('A clear reply is { clear }.', at)
      else if (typeof r.clear !== 'string' || !c.app.values.has(r.clear))
        say('It clears a value the site has not declared.', `${at}.clear`)
    } else if ('show' in r) {
      if (!only(r, ['show', 'is']) || typeof r.is !== 'string')
        return say('A show reply is { show, is }.', at)
      const st = stateIn(c, t, e, r.show)
      if (!st)
        say(
          'It sets a state that this node and the nodes around it do not hold.',
          `${at}.show`,
        )
      else if (!st.values.includes(r.is))
        say('It sets a state to a value it does not have.', `${at}.is`)
      else {
        const m = followsField(st.s)
        if (m) say(m, `${at}.show`)
      }
    } else if ('close' in r) {
      if (!only(r, ['close']) || r.close !== true)
        say('A close reply is { close: true }.', at)
      else if (!t.comp) {
        let a: Entry | null = e
        while (a && a.w.props?.layer === undefined) a = a.parent
        if (!a) say(NO_LAYER, `${at}.close`)
      }
    } else if ('goTo' in r) {
      if (!only(r, ['goTo'])) say('A goTo reply is { goTo }.', at)
      else if (typeof r.goTo !== 'string' || !c.app.pages.has(r.goTo))
        say(
          `It goes to a page the site does not have: a reply names the page by its id alone, for example "goTo": "${[...c.app.pages][0] ?? 'home'}". The site has ${choices(c.app.pages)}.`,
          `${at}.goTo`,
        )
      else if (
        goTos.has(status) ||
        goTos.has(undefined) ||
        (status === undefined && goTos.size)
      )
        say(
          'A list of replies has one goTo at most, or one for each status.',
          `${at}.goTo`,
        )
      else goTos.add(status)
    } else say('A reply is store, clear, show, close or goTo.', at)
  })
  if (viewStore && goTos.size && !c.app.swap)
    say(
      'It stores into a value kept for the view and then goes to a page, which loads in full and drops the value: keep the value for the "tab", or set the site\'s navigation to "swap".',
      viewStore,
    )
}

/** What a trigger's `value`, `clear` and `load` actions name. A message, with a code other than INVALID_NODE when it has one; null when fine. */
export function valueTriggerBad(
  c: Ctx,
  t: TCtx,
  e: Entry,
  d: Record<string, unknown>,
  on: unknown,
): string | { message: string; code: Code } | null {
  if ('clear' in d)
    return only(d, ['clear']) &&
      typeof d.clear === 'string' &&
      c.app.values.has(d.clear)
      ? null
      : 'A trigger clears a value the site has not declared.'
  if ('load' in d) {
    const target =
      typeof d.load === 'string' ? t.targets.get(d.load) : undefined
    if (!only(d, ['load']) || !isObj(target?.live))
      return 'A trigger loads a node that has no live setting in this tree.'
    // these fire with no press of the visitor's
    return ['enter-view', 'leave-view', 'hover'].includes(on as string) &&
      linkWrites(c, target)
      ? { message: LINK_WRITES, code: 'POLICY_VIOLATION' }
      : null
  }
  const v = typeof d.value === 'string' ? c.app.values.get(d.value) : undefined
  if (!v) return 'A trigger changes a value the site has not declared.'
  const arms = ['to', 'from', 'by'].filter(k => k in d)
  if (arms.length !== 1 || Object.keys(d).length !== 2)
    return 'A trigger changes a value with one of to, from or by.'
  if ('to' in d) {
    if (v.secret)
      return {
        message: 'A secret value is never written into a page.',
        code: 'POLICY_VIOLATION',
      }
    if (isObj(d.to)) {
      const type = d.to.from === 'item' ? lookup(d.to, e.items) : 'shape'
      const field = String(d.to.field).slice(0, 40)
      if (type === 'shape')
        return 'A trigger takes a value from a field of the row: write "to": { "from": "item", "field": "…" }.'
      if (!e.items.length)
        return 'A trigger sets a value from a field of a row, and this block is in no row: put it inside a list that repeats a source.'
      return !type
        ? `A trigger sets a value from "${field}", a field the row does not have. The row has ${choices(Object.keys(e.items[(d.to.outer as number) ?? 0] ?? {}))}.`
        : type === v.type
          ? null
          : `The value "${v.name}" is a ${v.type} and the field "${field}" is a ${typeof type === 'string' ? type : 'list of rows'}.`
    }
    return (v.type === 'text' &&
      typeof d.to === 'string' &&
      d.to.length <= VALUE_WORD_MAX) ||
      (v.type === 'number' && isNum(d.to, -1e12, 1e12)) ||
      (v.type === 'boolean' && typeof d.to === 'boolean')
      ? null
      : `A trigger sets a ${v.type} value to something of another type.`
  }
  if ('by' in d)
    return v.type === 'number' && (d.by === 1 || d.by === -1)
      ? null
      : 'A trigger steps a number value by 1 or -1.'
  if (!nameOk(d.from)) return 'A trigger copies from the key of a field.'
  for (let a: Entry | null = e; a; a = a.parent)
    if (a.w.kind === 'form') return null
  return e.w.kind === 'field' && e.w.props?.key === d.from
    ? null
    : 'A trigger copies a field only inside a form; a field outside one copies itself, by its own key.'
}

// ---- after expansion

/** Whether a node itself has something the composed pass judges: a live setting, a field with a key, or a trigger that copies a field. */
/** The index of the first trigger that is a list tool's action, or -1. */
const toolAt = (w: Node): number =>
  Array.isArray(w.on)
    ? w.on.findIndex(
        x => isObj(x) && isObj(x.do) && Object.keys(x.do).some(isListTool),
      )
    : -1

const judged = (w: Node) =>
  w.live !== undefined ||
  toolAt(w) !== -1 ||
  (w.kind === 'field' && w.props?.key !== undefined) ||
  (Array.isArray(w.on) &&
    w.on.some(x => isObj(x) && isObj(x.do) && 'from' in x.do))

/** The first live block inside a block. */
const liveIn = (w: Node): Node | undefined => {
  for (const k of w.children ?? []) {
    const found = k.live ? k : liveIn(k)
    if (found) return found
  }
  return undefined
}

/**
 * What depends on the composed tree: a form's fields (their keys, and the keys `send` and `from` read) and a live list's surroundings
 * (no repeat around it or inside it). A problem on a part from a component is reported on the authored node that contributes it.
 */
export function checkComposedLive(
  c: Ctx,
  trees: Tree[],
  composed: (t: Tree) => { tree: Node; over: boolean },
): void {
  // A tree is composed only when it, or a component it uses, holds something to judge: composing every tree would cost a site of many components its time for nothing.
  const memo = new Map<Tree, boolean>()
  const needs = (t: Tree): boolean => {
    if (!memo.has(t)) {
      memo.set(t, false) // a component that uses itself adds nothing new
      memo.set(
        t,
        t.entries.some(({ w }) => {
          if (judged(w)) return true
          const used =
            w.kind === 'instance' && typeof w.component === 'string'
              ? c.compTrees.get(w.component)
              : undefined
          return used !== undefined && needs(used)
        }),
      )
    }
    return memo.get(t)!
  }
  for (const t of trees) {
    if (!needs(t)) continue
    const before = c.out.length
    let tree = t.root
    if (t.entries.some(e => e.w.kind === 'instance')) {
      const x = composed(t)
      if (x.over) continue
      tree = x.tree
    }
    const authored = new Map(t.entries.map(e => [e.w.id, e.w]))
    const say = (w: Node, message: string, path: string, code?: Code) =>
      tree === t.root
        ? add(c, w, message, path, code)
        : addComposed(c, t, authored, tree, w, message, path, code)
    const go = (
      w: Node,
      around: {
        repeat: boolean
        list: boolean
        row?: boolean
        form?: Map<string, Node>
      },
    ) => {
      const list = w.live !== undefined && w.repeat !== undefined
      if (around.row && toolAt(w) !== -1)
        say(
          w,
          'A live list copies its row after the tools script has wired the page, so a list action cannot sit in the row.',
          `on.${toolAt(w)}.do`,
        )
      if (list && around.repeat)
        say(
          w,
          'A live list cannot sit inside a repeating node.',
          'repeat',
          'UNSUPPORTED_CAPABILITY',
        )
      if (w.repeat !== undefined && around.list)
        say(
          w,
          'A repeating node cannot sit inside a live list.',
          'repeat',
          'UNSUPPORTED_CAPABILITY',
        )
      let form = around.form
      if (w.kind === 'form') {
        form = new Map()
        const keys = form
        // a surface refuses every file field
        const inner = c.site && !w.live && liveIn(w)
        const scan = (n: Node) => {
          if (
            c.site &&
            (w.live || inner) &&
            n.kind === 'field' &&
            n.props?.input === 'file'
          )
            say(
              n,
              w.live
                ? 'A live form sends JSON, which holds no file: send the form to an address instead, without live.'
                : `The page does not send a form around a live block, so its file would go nowhere: move "${(inner as Node).id}" out of the form.`,
              'props.input',
            )
          if (n.kind === 'field' && nameOk(n.props?.key)) {
            if (keys.has(n.props!.key as string))
              say(n, 'Two fields of one form have the same key.', 'props.key')
            else keys.set(n.props!.key as string, n)
          }
          for (const k of n.children ?? []) scan(k)
        }
        scan(w)
        const sent: unknown = w.live?.send
        const source =
          typeof w.live?.source === 'string'
            ? c.app.sources.get(w.live.source)
            : undefined
        if (isObj(sent))
          for (const [k, v] of Object.entries(sent)) {
            if (!(isObj(v) && nameOk(v.field))) continue
            const at = `live.send.${k.slice(0, 40)}.field`
            const f = keys.get(v.field)
            if (!f)
              say(
                w,
                'It sends a field that no field of this form has as its key.',
                at,
              )
            else if (
              f.props?.input === 'password' &&
              source &&
              source.method !== 'POST'
            )
              say(
                w,
                'A password is sent in the body of a POST, never in a web address.',
                at,
                'POLICY_VIOLATION',
              )
          }
      }
      if (Array.isArray(w.on))
        w.on.forEach((x, i) => {
          const d = isObj(x) ? x.do : undefined
          if (isObj(d) && 'value' in d && 'from' in d && nameOk(d.from)) {
            // outside a form a field copies itself
            const f = form ? form.get(d.from) : w
            if (!f)
              say(
                w,
                'A trigger copies from a field that this form does not have.',
                `on.${i}`,
              )
            else if (f.props?.input === 'password')
              say(
                w,
                'A password is never copied into a value that is kept.',
                `on.${i}`,
                'POLICY_VIOLATION',
              )
            else if (Array.isArray(f.props?.value))
              say(
                w,
                'A range with more than one handle has no single value to copy: use one range for each number.',
                `on.${i}`,
              )
            else if (f.props?.input === 'file')
              say(w, 'A file is no value that can be copied.', `on.${i}`)
          }
        })
      const tpl = list ? w.children?.[templateIndex(w)] : undefined
      for (const k of w.children ?? [])
        go(k, {
          repeat: around.repeat || w.repeat !== undefined,
          list: around.list || list,
          // the repeated child of a live list is the row it copies
          row: around.row || k === tpl,
          form,
        })
    }
    go(tree, { repeat: false, list: false })
    c.site?.own?.(c.out, before, t.origRoot ?? t.root)
  }
}
