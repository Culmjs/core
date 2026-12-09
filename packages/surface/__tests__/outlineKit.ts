// An encoder from core op lines to the outline spelling, for round-trip tests only. An add is never folded into an
// earlier section. With `inline` false each core line is exactly one emitted op, so results line up op for op; with it
// true a style or action the shadow surface applied goes on its node's line and travels in that node's add. A line it
// cannot spell stays a JSON line, which the outline spelling passes through.
import { find } from '@culmjs/core'
import { make } from './kit.ts'

type Rec = Record<string, unknown>
type Action = { name: string; description?: string }
const ROOT = 'homeroot'
const PRIMARY: Record<string, string> = {
  text: 'runs',
  button: 'label',
  field: 'label',
  details: 'summary',
  image: 'alt',
  icon: 'name',
}
const ID = /^[A-Za-z0-9_-]+$/
const AUTO = /^n[0-9]+$/
const KIND = /^[a-z][a-z0-9-]*$/
const KEY = /^(?:--)?[A-Za-z_][\w-]*$/
const LIT = /^(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)$/

const isRec = (v: unknown): v is Rec =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const only = (o: Rec, keys: string[]) =>
  Object.keys(o).every(k => keys.includes(k))
const fail = (): never => {
  throw new Error('not spellable')
}
/** A value after `=`: bare when it cannot be read as anything else. */
const val = (v: unknown) =>
  typeof v === 'string' && /^[^\s"{[][^\s"]*$/.test(v) && !LIT.test(v)
    ? v
    : JSON.stringify(v)
const oneLine = (s: string) => s === s.trimEnd() && !/[\r\n]/.test(s)
/** Text at the end of a line: bare when it starts with a capital or digit. */
const txt = (s: string) =>
  /^[A-Z0-9]/.test(s) && oneLine(s) ? s : JSON.stringify(s)
/** `key=value` words; a bare `key` (true) when `flags`. */
const pairs = (o: Rec, flags: boolean) =>
  Object.entries(o).map(([k, v]) => {
    if (!KEY.test(k)) fail()
    return flags && v === true && /^[a-z_-]/.test(k) ? k : `${k}=${val(v)}`
  })
const action = (a: unknown): Action =>
  isRec(a) &&
  only(a, ['name', 'description']) &&
  typeof a.name === 'string' &&
  /^[\w.-]+$/.test(a.name) &&
  (a.description === undefined || typeof a.description === 'string')
    ? (a as Action)
    : fail()
const actionWord = (a: Action) =>
  a.description === undefined
    ? a.name
    : `${a.name}=${JSON.stringify(a.description)}`
const id = (v: unknown) => (typeof v === 'string' && ID.test(v) ? v : fail())
const index = (v: unknown) =>
  Number.isInteger(v) && (v as number) >= 0 ? (v as number) : fail()

/** One node line before its inline style and action are known. */
type Entry = {
  depth: number
  id: string
  head: string
  words: string[]
  text?: string
  /** The line with no inline ops, when a shorthand fits. */
  short?: string
  style?: Rec
  action?: Action
}

/** Core op lines in the outline spelling. `inline` puts a style or action that follows an add on its node's line. */
export function encode(lines: string[], inline = true): string[] {
  const shadow = make({ id: 'shadow' })
  const applied = shadow.stream()
  const out: string[] = []
  let written = 0
  // the section last written, kept open for a style or action that follows it
  let open: { entries: Entry[] } | undefined

  const childCount = (parent: string) =>
    find(shadow.state().document.pages[0]!.root, parent)?.children?.length ?? 0
  const place = (parent: string, at: number) => {
    const def = childCount(parent)
    if (parent === ROOT && at === def) return []
    return [`^${parent === ROOT ? '' : parent}${at === def ? '' : ':' + at}`]
  }
  /** `name` or `name.id`: the id is left out when it is the one the decoder gives. */
  const head = (name: string, given: unknown) => {
    written++
    const i = id(given)
    if (i === `n${written}`) return { i, h: name, auto: true }
    if (AUTO.test(i)) fail()
    return { i, h: `${name}.${i}`, auto: false }
  }

  const entries = (n: unknown, depth: number, at: string[], acc: Entry[]) => {
    if (!isRec(n) || typeof n.kind !== 'string' || !KIND.test(n.kind))
      return fail()
    if (/^h[1-6]$/.test(n.kind)) fail()
    if (
      n.props !== undefined &&
      (!isRec(n.props) || !Object.keys(n.props).length)
    )
      fail()
    if (
      n.children !== undefined &&
      (!Array.isArray(n.children) || !n.children.length)
    )
      fail()
    const kind = n.kind
    const props = { ...(n.props as Rec | undefined) }
    let text: string | undefined
    const p = PRIMARY[kind]
    const v = p === undefined ? undefined : props[p]
    if (kind === 'text') {
      if (
        Array.isArray(v) &&
        v.length === 1 &&
        isRec(v[0]) &&
        only(v[0], ['text']) &&
        typeof v[0].text === 'string'
      )
        text = v[0].text
    } else if (typeof v === 'string') text = v
    if (text !== undefined) delete props[p!]
    let level = ''
    if (
      kind === 'text' &&
      typeof props.level === 'string' &&
      /^h[1-6]$/.test(props.level)
    ) {
      level = props.level
      delete props.level
    }
    const { i, h, auto } = head(level || kind, n.id)
    const extra = Object.keys(n).filter(
      k => !['id', 'kind', 'props', 'children'].includes(k),
    )
    const words = [
      ...pairs(props, true),
      ...extra.map(k =>
        KEY.test(k) ? `$${k}=${JSON.stringify(n[k])}` : fail(),
      ),
      ...at,
    ]
    const e: Entry = { depth, id: i, head: h, words, text }
    if (auto && kind === 'text' && !words.length && text !== undefined) {
      if (level && text && text === text.trim() && oneLine(text))
        e.short = `${'#'.repeat(+level[1]!)} ${text}`
      else if (!level && /^[A-Z0-9$]/.test(text) && oneLine(text))
        e.short = text
    }
    acc.push(e)
    for (const c of (n.children as unknown[] | undefined) ?? [])
      entries(c, depth + 1, [], acc)
    return acc
  }

  const render = (e: Entry) => {
    const inl = [
      ...(e.action ? [`!${actionWord(e.action)}`] : []),
      ...(e.style ? ['|', ...pairs(e.style, false)] : []),
    ]
    const line =
      e.short !== undefined && !inl.length
        ? e.short
        : [
            e.head,
            ...e.words,
            ...inl,
            ...(e.text === undefined ? [] : [txt(e.text)]),
          ].join(' ')
    return ' '.repeat(e.depth) + line
  }
  const close = () => {
    if (open) out.push(...open.entries.map(render))
    open = undefined
  }

  /** A style or action on a node of the open section. */
  const inlined = (o: Rec) => {
    if (!inline || !open) return false
    const e = open.entries.find(x => x.id === o.id)
    if (!e) return false
    try {
      if (o.op === 'setStyle') {
        if (
          e.style ||
          !only(o, ['op', 'id', 'layer', 'decl']) ||
          o.layer !== 'base' ||
          !isRec(o.decl) ||
          !Object.keys(o.decl).length
        )
          return false
        pairs(o.decl, false)
        e.style = o.decl
      } else if (o.op === 'setAction') {
        if (e.action || !only(o, ['op', 'id', 'action'])) return false
        e.action = action(o.action)
      } else return false
    } catch {
      return false
    }
    return true
  }

  /** An op as its line or lines. */
  const spell = (o: Rec): string[] | Entry[] => {
    const keys = (...k: string[]) => only(o, ['op', ...k]) || fail()
    switch (o.op) {
      case 'add': {
        keys('parent', 'index', 'node')
        return entries(o.node, 0, place(id(o.parent), index(o.index)), [])
      }
      case 'insertBlock': {
        keys('parent', 'index', 'block', 'look', 'id')
        if (typeof o.block !== 'string' || !KIND.test(o.block)) fail()
        if (
          o.look !== undefined &&
          (typeof o.look !== 'string' || !/^[a-z][\w-]*$/.test(o.look))
        )
          fail()
        const at = place(id(o.parent), index(o.index))
        const look = o.look === undefined ? [] : [o.look as string]
        return [
          ['&' + head(o.block as string, o.id).h, ...look, ...at].join(' '),
        ]
      }
      case 'setProps':
        keys('id', 'props')
        if (!isRec(o.props) || !Object.keys(o.props).length) fail()
        return [[`~${id(o.id)}`, ...pairs(o.props as Rec, true)].join(' ')]
      case 'setText': {
        keys('id', 'text')
        const t = typeof o.text === 'string' ? o.text : fail()
        const bare = t && t[0] !== '"' && oneLine(t)
        return [`=${id(o.id)} ${bare ? t : JSON.stringify(t)}`]
      }
      case 'setStyle': {
        keys('id', 'layer', 'decl')
        if (typeof o.layer !== 'string' || !/^[\w-]+$/.test(o.layer)) fail()
        if (!isRec(o.decl) || !Object.keys(o.decl).length) fail()
        const layer = o.layer === 'base' ? [] : [`@${o.layer}`]
        return [
          [`*${id(o.id)}`, ...layer, ...pairs(o.decl as Rec, false)].join(' '),
        ]
      }
      case 'move':
        keys('id', 'parent', 'index')
        return [`>${id(o.id)} ${id(o.parent)} ${index(o.index)}`]
      case 'remove':
        keys('id')
        return [`-${id(o.id)}`]
      case 'setBlockSetting':
        keys('id', 'key', 'value')
        if (typeof o.key !== 'string' || !KEY.test(o.key)) fail()
        if (o.value === undefined) fail()
        return [`%${id(o.id)} ${o.key}=${val(o.value)}`]
      case 'setAction':
        keys('id', 'action')
        return [`!${id(o.id)} ${actionWord(action(o.action))}`]
    }
    return fail()
  }

  for (const line of lines) {
    // written to the shadow surface once, before the spelling for a style or action (it needs no page state), after it
    // for every other op (an add's default place reads the page before the add)
    let result: { ok: boolean } | undefined
    const shadow1 = () =>
      (result ??= applied.write(line + '\n').lines[0] ?? { ok: false })
    let op: unknown
    try {
      op = JSON.parse(line)
    } catch {
      op = undefined
    }
    let done = false
    if (
      isRec(op) &&
      (!('tree' in op) || JSON.stringify(op.tree) === '{"page":"home"}')
    ) {
      const o = { ...op }
      delete o.tree
      // a style or action the shadow surface refused stays its own line: inlined, it would refuse its whole section
      if (
        (o.op === 'setStyle' || o.op === 'setAction') &&
        shadow1().ok &&
        inlined(o)
      )
        done = true
      else {
        const saved = written
        try {
          const got = spell(o)
          close()
          if (typeof got[0] === 'string') out.push(...(got as string[]))
          else open = { entries: got as Entry[] }
          done = true
        } catch {
          written = saved
        }
      }
    }
    if (!done) {
      close()
      out.push(line)
    }
    shadow1()
  }
  close()
  return out
}
