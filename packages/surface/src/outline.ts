// The outline spelling of a stream: an indented outline, one line per node, decoded line by line into the nine core ops and run
// through the core stream, which keeps its own checks, counts and ceilings. Grammar: docs/app/generative-ui.md.
import { DECL_SCHEMAS, find, KINDS, walk } from '@culmjs/core'
import type { Problem, SiteDocument } from '@culmjs/core'
import { MAX_REQUEST_CHARS } from '@culmjs/core/internal/projection'
import { CUT } from './stream.ts'
import type { LineResult, StreamStep, SurfaceStream } from './types.ts'

const MAX = MAX_REQUEST_CHARS
const ROOT = 'homeroot'
/** The setting a line's text fills, by kind. */
const PRIMARY: Record<string, string> = {
  text: 'runs',
  button: 'label',
  field: 'label',
  details: 'summary',
  image: 'alt',
  icon: 'name',
}
const LIT = /^(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)$/
const ID = '[A-Za-z0-9_-]+'
const KEY = /^(?:--)?[A-Za-z_][\w-]*$/
/** Kept for nodes written without an id. */
export const AUTO_ID = /^n[0-9]+$/

type Rec = Record<string, unknown>
const rec = (): Rec => Object.create(null) as Rec

/** A line the decoder reads but the surface must refuse with this reason. */
class Refusal {
  constructor(readonly problem: Problem) {}
}
const OWN_ID: Problem = {
  code: 'INVALID_OPERATION',
  path: 'line',
  message:
    'An id of n and digits is the name of a node written without an id: give this node another id, for example card2.',
}
/** Reasons whose usual cause is text that is not in quotes, and the sentence that says what to do. */
const QUOTE_REASONS = new Set([
  'a word holds a "',
  'two tokens are not separated by a space',
  'text stands where settings go',
  'a node line starts with a lower-case kind, #, or text',
  'after | every word is key=value',
  'a removal is -id alone',
  'a setting name is not a letter followed by letters, digits, _ or -',
])
/** What looks like a setting, a style or an action inside words that are not in quotes: the words run to the end of the line, so it would be printed. */
const IN_WORDS = /(?:^| )((?:\| )?[!$]?[a-z][\w-]*=)(?=\S)/
const IN_LINE = /(?:^| )(\| [a-z][\w-]*=)(?=\S)/
const plainWords = (
  s: string,
  looks = IN_WORDS,
  fix = 'move it before the text, or put the whole text in "quotes"',
) => {
  const m = looks.exec(s)
  if (m)
    throw new Error(
      `settings, styles and actions come before the text, and "${m[1]}" stands after it: ${fix}`,
    )
  return s
}
/** What starts a text without quotes: A to Z, a digit or a currency sign, unless it is the `$` of a `$key=` node field. */
const BARE = /^(?:[A-Z0-9]|(?!\$[A-Za-z_][\w-]*=)\p{Sc})/u
/** The indent of a line, tabs included so that a tabbed line is refused as part of its section. */
const INDENT = /^[ \t]/
const QUOTE_HINT =
  ' Text that does not start with A to Z, a digit or $ goes in "quotes".'
const tooBig = (measured: number): Problem => ({
  code: 'RESOURCE_LIMIT_EXCEEDED',
  path: 'line',
  measured,
  limit: MAX,
  message: `A section holds at most ${MAX} characters.`,
})

type Tok = { text: string } | { word: string } | { key: string; value: unknown }

/** The tokens of a line after its head: `key=value`, bare words, and the text, which is last. */
function tokens(t: string): Tok[] {
  const out: Tok[] = []
  const n = t.length
  const quoted = (i: number) => {
    let j = i + 1
    while (j < n && t[j] !== '"') j += t[j] === '\\' ? 2 : 1
    if (j >= n) throw new Error('a quoted text has no closing "')
    return j + 1
  }
  const nested = (i: number) => {
    let depth = 0
    for (let j = i; j < n; j++) {
      const c = t[j]
      if (c === '"') j = quoted(j) - 1
      else if (c === '{' || c === '[') depth++
      else if ((c === '}' || c === ']') && --depth === 0) return j + 1
    }
    throw new Error('a { or [ value is not closed')
  }
  let i = 0
  for (;;) {
    while (t[i] === ' ') i++
    if (i >= n) return out
    if (BARE.test(t.slice(i))) {
      out.push({ text: plainWords(t.slice(i).trimEnd()) })
      return out
    }
    let e: number
    if (t[i] === '"') {
      e = quoted(i)
      out.push({ text: JSON.parse(t.slice(i, e)) as string })
    } else {
      let j = i
      while (j < n && t[j] !== ' ' && t[j] !== '=') j++
      const word = t.slice(i, j)
      if (word.includes('"')) throw new Error('a word holds a "')
      if (t[j] !== '=') {
        out.push({ word })
        e = j
      } else {
        const v = j + 1
        if (t[v] === '"') e = quoted(v)
        else if (t[v] === '{' || t[v] === '[') e = nested(v)
        else for (e = v; e < n && t[e] !== ' ';) e++
        const raw = t.slice(v, e)
        if (
          !raw ||
          (raw.includes('"') && t[v] !== '"' && t[v] !== '{' && t[v] !== '[')
        )
          throw new Error('a value after = is empty or holds a stray "')
        const json =
          t[v] === '"' || t[v] === '{' || t[v] === '[' || LIT.test(raw)
        out.push({ key: word, value: json ? JSON.parse(raw) : raw })
      }
    }
    if (e < n && t[e] !== ' ')
      throw new Error('two tokens are not separated by a space')
    i = e
  }
}

const keyOf = (k: string) => {
  if (!KEY.test(k))
    throw new Error(
      'a setting name is not a letter followed by letters, digits, _ or -',
    )
  return k
}

/** `key=value` and bare `key` (true) into one object, for `~` and `*`. */
function settings(toks: Tok[]): Rec {
  const out = rec()
  for (const t of toks) {
    if ('text' in t) throw new Error('text stands where settings go')
    if ('word' in t) out[keyOf(t.word)] = true
    else out[keyOf(t.key)] = t.value
  }
  return out
}

type Place = { parent: string; index?: number }
const placeOf = (word: string): Place => {
  const m = new RegExp(`^\\^(${ID})?(?::(\\d+))?$`).exec(word)
  if (!m || word === '^') throw new Error('a place is ^parent or ^parent:index')
  return { parent: m[1] ?? ROOT, index: m[2] === undefined ? undefined : +m[2] }
}

type NodeLine = {
  node: Rec & { id?: string; kind: string }
  style?: Rec
  action?: Rec
  place?: Place
  /** The settings written as a bare word, which is most often text without its quotes. */
  bare: string[]
}

/** A style that is on or off. */
const takesTrue = (style: string) => {
  const schema = Object.hasOwn(DECL_SCHEMAS, style)
    ? (DECL_SCHEMAS as Record<string, { type?: unknown; const?: unknown }>)[
        style
      ]
    : undefined
  return schema?.type === 'boolean' || schema?.const === true
}
const isSetting = (kind: string, key: string) =>
  Object.hasOwn(KINDS, kind) &&
  Object.hasOwn(KINDS[kind as keyof typeof KINDS].props, key)
/** Where the words go that stand on the line of a kind with no text of its own. */
const noText = (kind: string) =>
  `a ${kind} takes no text: ${
    Object.hasOwn(KINDS, kind) &&
    KINDS[kind as keyof typeof KINDS].role === 'leaf'
      ? 'remove the words'
      : 'write the words on a line of their own below it, one space deeper'
  }`

/** A node line: `kind.id settings... !action ^place | style... Text`, `# Title`, or a line that is only text. */
function nodeLine(t: string, known: (kind: string) => boolean): NodeLine {
  const props = rec()
  let kind = 'text'
  let id: string | undefined
  let rest = t
  if (t[0] === '#') {
    const m = /^(#{1,6}) (.*\S.*)$/s.exec(t)
    if (!m) throw new Error('a heading is # to ###### then a space and words')
    props.level = `h${m[1]!.length}`
    props.runs = [
      {
        text: plainWords(
          m[2]!.trim(),
          IN_WORDS,
          `write h${m[1]!.length} in place of the #, then it, then the text, or write h${m[1]!.length} "the whole text"`,
        ),
      },
    ]
    rest = ''
  } else if (/^[A-Z0-9\p{Sc}]/u.test(t)) {
    props.runs = [{ text: plainWords(t.trimEnd(), IN_LINE) }]
    rest = ''
  } else if (t[0] !== '"') {
    const m = new RegExp(`^([a-z][a-z0-9-]*)(?:\\.(${ID}))?(?= |$)`).exec(t)
    if (!m)
      throw new Error('a node line starts with a lower-case kind, #, or text')
    kind = m[1]!
    id = m[2]
    rest = t.slice(m[0].length)
    if (/^h[1-6]$/.test(kind)) {
      props.level = kind
      kind = 'text'
    }
  }
  const out: NodeLine = { node: { kind }, bare: [] }
  const extra = rec()
  let text: string | undefined
  for (const tok of tokens(rest)) {
    if ('text' in tok) {
      if (text !== undefined) throw new Error('a line has one text')
      text = tok.text
      continue
    }
    const name = 'word' in tok ? tok.word : tok.key
    if (name[0] === '^' && 'word' in tok) {
      if (out.place) throw new Error('a line has one place')
      out.place = placeOf(name)
    } else if (name[0] === '!') {
      if (out.action || name.length < 2)
        throw new Error('an action is !name="description"')
      out.action = { name: name.slice(1) }
      if ('key' in tok) {
        if (typeof tok.value !== 'string')
          throw new Error('an action\'s description is a "quoted" text')
        out.action.description = tok.value
      }
    } else if (name === '|' && 'word' in tok) {
      if (out.style) throw new Error('a line has one |')
      out.style = rec()
    } else if (out.style) {
      // a style that is on or off may be a bare word; any other word is most often text without its quotes
      if (!('key' in tok) && !takesTrue(name))
        throw new Error('after | every word is key=value')
      out.style[keyOf(name)] = 'key' in tok ? tok.value : true
    } else if ('word' in tok) {
      if (kind === 'text' && /^h[1-6]$/.test(name)) props.level = name
      else {
        props[keyOf(name)] = true
        out.bare.push(name)
      }
    } else if (name[0] === '$') {
      const k = keyOf(name.slice(1))
      if (['id', 'kind', 'props', 'children', '__proto__'].includes(k))
        throw new Error('$id, $kind, $props and $children cannot be set')
      extra[k] = tok.value
    } else props[keyOf(name)] = tok.value
  }
  if (out.style && !Object.keys(out.style).length)
    throw new Error('| is followed by no key=value')
  if (text !== undefined) {
    const k = PRIMARY[kind]
    // a kind the surface does not have is refused as that, not for its text
    if (!k && known(kind)) throw new Error(noText(kind))
    if (k) props[k] = kind === 'text' ? [{ text }] : text
  }
  if (id !== undefined) out.node.id = id
  if (Object.keys(props).length) out.node.props = props
  Object.assign(out.node, extra)
  return out
}

/** An op line, `~ = * > - % !` and an id, as its core op. */
function opLine(t: string): Rec | undefined {
  const m = new RegExp(`^([~=*>%!-])(${ID})(?: (.*))?$`, 's').exec(t)
  if (!m) return undefined
  const [, c, id, rest = ''] = m
  const toks = () => tokens(rest)
  switch (c) {
    case '~':
      return { op: 'setProps', id, props: settings(toks()) }
    case '=': {
      if (!rest) throw new Error('=id is followed by the text')
      const text: unknown = rest[0] === '"' ? JSON.parse(rest) : rest.trimEnd()
      if (typeof text !== 'string')
        throw new Error('=id is followed by the text')
      return { op: 'setText', id, text }
    }
    case '*': {
      const layer = /^@([\w-]+)(?: |$)/.exec(rest)
      const decl = settings(tokens(layer ? rest.slice(layer[0].length) : rest))
      return { op: 'setStyle', id, layer: layer?.[1] ?? 'base', decl }
    }
    case '>': {
      const to = new RegExp(`^(${ID}) (\\d+)$`).exec(rest)
      if (!to) throw new Error('a move is >id parent index')
      return { op: 'move', id, parent: to[1], index: +to[2]! }
    }
    case '-':
      if (rest) throw new Error('a removal is -id alone')
      return { op: 'remove', id }
    case '%': {
      const [k, ...more] = toks()
      if (!k || !('key' in k) || more.length)
        throw new Error('%id is followed by one key=value')
      return { op: 'setBlockSetting', id, key: keyOf(k.key), value: k.value }
    }
    default: {
      const [a, ...more] = toks()
      if (!a || 'text' in a || more.length)
        throw new Error('an action is !name="description"')
      if ('word' in a) return { op: 'setAction', id, action: { name: a.word } }
      if (typeof a.value !== 'string')
        throw new Error('an action\'s description is a "quoted" text')
      return {
        op: 'setAction',
        id,
        action: { name: a.key, description: a.value },
      }
    }
  }
}

/** What core says to write in JSON, as this spelling writes it; `style` is what comes before a style there. */
const inOutline = (message: string, style: string) =>
  message
    .replace(
      / "(\w+)" is a style: write it in style\.base\./,
      ` "$1" is a style: write ${style}$1=<value>.`,
    )
    .replace(
      /it goes beside style, in the node's slot: "slot":([^.]+)\./,
      "it goes in the node's slot, on the line that adds the node: $slot=$1.",
    )
    .replace(
      /A text binds in its runs: "props": \{ "runs": (.+\]) \}\./,
      'A text binds in its runs: runs=$1.',
    )

/** A top-level node and the lines indented below it, sent as one add when it ends. */
type Group = {
  line: number
  place?: Place
  /** Each node with its line, in the order written. */
  items: (NodeLine & { line: number })[]
  /** The open node at each depth. */
  stack: Rec[]
  size: number
}

/**
 * The outline spelling over a core stream. A node line with the lines indented below it is one `add`, sent when the next
 * top-level line, op line or `close` arrives, so a section is applied one line late. Each result names the model's line.
 * Default indexes are read from the surface, so they follow what it accepted, not what was written.
 */
export function openOutline(
  core: SurfaceStream,
  state: () => { document: SiteDocument },
  blocks: readonly string[] = [],
  kinds?: readonly string[],
): SurfaceStream {
  const known = (kind: string) => !kinds || kinds.includes(kind)
  let buffer = ''
  let dropping = false
  /**
   * A line past the limit, read a character at a time only until its first character that is not a space: whether it is
   * indented and what that character is. take reads no more of it, so chunks that cut it anywhere read the same.
   */
  let over:
    | {
        indented: boolean
        head?: string
        /** Characters received, which the refusal reports. */
        length: number
      }
    | undefined
  const feed = (s: string) => {
    const o = over!
    o.length += s.length
    if (o.head !== undefined) return
    o.indented ||= s[0] === ' '
    o.head = /[^ ]/.exec(s)?.[0]
  }
  /** Hands take the line as it reads it: its start, one character past the limit, however much was received, with how much that was. */
  const takeOver = () => {
    const o = over!
    over = undefined
    take(
      `${o.indented ? ' ' : ''}${o.head ?? ''}`.padEnd(MAX + 1, ' '),
      o.length,
    )
  }
  let line = 0
  // the highest n<k> already on the page plus the nodes and blocks written so far: an unnamed one is n<written + 1>,
  // so a second stream on the same surface never reuses an id
  let written = 0n
  /** Moves `written` past every n<k> on the page, and returns those. */
  const onPage = () => {
    const ids = new Set<unknown>()
    walk(state().document.pages[0]!.root, w => {
      if (!AUTO_ID.test(w.id)) return
      ids.add(w.id)
      const k = BigInt(w.id.slice(1))
      if (k > written) written = k
    })
    return ids
  }
  onPage()
  /** Another open stream or the host may have added a node under a name given here: the nodes about to be sent then take the next free ones. */
  const rename = (nodes: Rec[]) => {
    const before = written
    const ids = onPage()
    if (!nodes.some(n => ids.has(n.id))) return void (written = before)
    for (const n of nodes)
      if (AUTO_ID.test(n.id as string)) n.id = `n${++written}`
  }
  let group: Group | undefined
  // set by a refused line: the rest of its section is read and dropped, not applied or refused line by line
  let skipping = false
  let halted: Problem | undefined
  let closed = false
  let step: StreamStep = { lines: [], patches: [] }

  /** One core line, applied and counted by the core stream; its result names `at`. */
  const send = (text: string, at: number): LineResult | undefined => {
    const r = core.write(text + '\n')
    step.patches.push(...r.patches)
    halted = r.stopped
    if (!r.lines[0]) return undefined
    const result = { ...r.lines[0], line: at }
    step.lines.push(result)
    return result
  }
  const sendOp = (op: Rec, at: number) => {
    const r = send(JSON.stringify(op), at)
    if (r && !r.ok)
      for (const p of r.problems)
        p.message = inOutline(
          p.message,
          op.op === 'setProps' ? `*${String(op.id)} ` : '| ',
        )
    return r
  }
  // counted as a refused op like any other: a line the core stream refuses, given this reason instead
  const refuse = (problem: Problem, at: number) => {
    const r = send('x', at)
    if (r && !r.ok) r.problems = [{ ...problem }]
  }
  const childCount = (parent: string) =>
    find(state().document.pages[0]!.root, parent)?.children?.length ?? 0

  const flush = () => {
    const g = group
    group = undefined
    if (!g) return
    if (g.size > MAX) return refuse(tooBig(g.size), g.line)
    rename(g.items.map(x => x.node))
    const parent = g.place?.parent ?? ROOT
    const index = g.place?.index ?? childCount(parent)
    // a style and an action travel in the node's add: `style.base` is what a later base setStyle merges into
    for (const x of g.items) {
      if (x.style) {
        const style = x.node.style as Rec | undefined
        const base: Rec = { ...(style?.base as Rec), ...x.style }
        // as in setStyle: a null deletes, and an empty layer or style is left out
        for (const k in x.style) if (x.style[k] === null) delete base[k]
        const next: Rec = { ...style, base }
        if (!Object.keys(base).length) delete next.base
        x.node.style = Object.keys(next).length ? next : undefined
      }
      // a bare !name is refused on its own line after the add, so its section stays
      if (x.action?.description !== undefined) x.node.action = x.action
    }
    const r = sendOp(
      { op: 'add', parent, index, node: g.items[0]!.node },
      g.line,
    )
    if (r?.ok)
      for (const x of g.items)
        if (x.action && x.action.description === undefined)
          refuse(
            {
              code: 'INVALID_DOCUMENT',
              rule: 'surface.action',
              nodeId: x.node.id as string,
              path: 'action',
              message:
                'A surface action is !name="description": it needs its description.',
            } as Problem,
            x.line,
          )
    if (r && !r.ok) {
      let hinted = false
      for (const p of r.problems) {
        const item = g.items.find(x => x.node.id === p.nodeId)
        const at = item?.line
        if (at !== undefined && at !== g.line) p.message += ` (line ${at})`
        // a kind that is not one is most often text written without its quotes
        if (
          at !== undefined &&
          (p.code === 'UNKNOWN_KIND' || p.rule === 'surface.kind')
        )
          p.message += QUOTE_HINT
        // so is a word that is no setting of its kind; said once, on the first
        const word = item?.bare.find(
          // core cuts a long name
          b => p.path === `props.${b.slice(0, 40)}`,
        )
        if (word !== undefined)
          p.message = p.message.replace(/\| (\w+)=<value>\./, (all, style) =>
            takesTrue(style as string) ? `| ${style}=true.` : all,
          )
        if (
          word !== undefined &&
          !hinted &&
          !/ is a style: write \| \w+=true\./.test(p.message) &&
          !isSetting(item!.node.kind, word)
        ) {
          p.message += QUOTE_HINT
          hinted = true
        }
      }
    }
  }

  const named = (id: string | undefined) => {
    written++
    if (id !== undefined && AUTO_ID.test(id)) throw new Refusal(OWN_ID)
    return id ?? `n${written}`
  }

  const decode = (text: string, at: number) => {
    const depth = /^ */.exec(text)![0].length
    const t = text.slice(depth)
    if (skipping) {
      // every indented line belongs to the refused section; only a root line ends it
      if (depth || t[0] === '\t') return void written++
      skipping = false
    }
    // an indented line is text, never an op or a block: a removal must not be reachable from inside a section
    if (!depth && t[0] === '{') {
      flush()
      return void send(text, at)
    }
    const op = depth ? undefined : opLine(t)
    if (op) {
      flush()
      return void sendOp(op, at)
    }
    if (!depth && t[0] === '&') {
      // a listed block name may hold dots: the longest one that is the first word, or starts it before a `.`, is the block
      const word = /^&(\S+)(?= |$)/.exec(t)?.[1] ?? ''
      const listed = blocks
        .filter(b => word === b || word.startsWith(`${b}.`))
        .sort((a, b) => b.length - a.length)[0]
      const rest = listed === undefined ? '' : word.slice(listed.length + 1)
      const plain = new RegExp(
        `^&([a-z][a-z0-9-]*)(?:\\.(${ID}))?(?= |$)`,
      ).exec(t)
      const m =
        listed === undefined
          ? plain
          : word === listed || new RegExp(`^${ID}$`).test(rest)
            ? ([`&${word}`, listed, rest || undefined] as const)
            : null
      if (!m) throw new Error('a block line is &block.id look key=value ^place')
      // a bare listed name another listed block could read as its own id: refuse, never pick one silently
      const other =
        word === listed
          ? blocks.find(
              b =>
                word.startsWith(`${b}.`) &&
                new RegExp(`^${ID}$`).test(word.slice(b.length + 1)),
            )
          : undefined
      if (other !== undefined)
        throw new Error(
          `&${word} is block ${word}, or block ${other} with id ${word.slice(other.length + 1)}: give the id (&${word}.<id>), or spell the line as core JSON.`,
        )
      let look: string | undefined
      let place: Place | undefined
      const set = rec()
      for (const tok of tokens(t.slice(m[0].length))) {
        if ('text' in tok)
          throw new Error(
            'a block takes no text: write its words as a setting, for example heading="..."',
          )
        if ('key' in tok) set[keyOf(tok.key)] = tok.value
        else if (tok.word[0] === '^') {
          if (place) throw new Error('a line has one place')
          place = placeOf(tok.word)
        } else if (look === undefined) look = tok.word
        else set[keyOf(tok.word)] = true
      }
      flush()
      const it: Rec = { id: named(m[2]) }
      rename([it])
      const parent = place?.parent ?? ROOT
      return void sendOp(
        {
          op: 'insertBlock',
          parent,
          index: place?.index ?? childCount(parent),
          block: m[1],
          ...(look !== undefined && { look }),
          ...(Object.keys(set).length && { settings: set }),
          ...it,
        },
        at,
      )
    }
    let n: NodeLine
    try {
      if (t[0] === '\t')
        throw new Error(
          'a line is indented with spaces, one for each level, not tabs',
        )
      n = nodeLine(t, known)
    } catch (e) {
      // a node line read is counted, refused or not, so later unnamed ids stay as the model counts them
      written++
      throw e
    }
    if (depth === 0) {
      flush()
      n.node.id = named(n.node.id)
      group = {
        line: at,
        place: n.place,
        items: [{ ...n, line: at }],
        stack: [n.node],
        size: text.length,
      }
      return
    }
    // past the cap the section is refused whole: its lines are counted, not held or checked
    const over = group !== undefined && group.size > MAX
    if (!group || n.place || (!over && depth > group.stack.length)) {
      // a node line read is counted, refused or not, so later unnamed ids stay as the model counts them
      written++
      throw new Error(
        !group
          ? 'the line is indented under nothing: a top-level line starts with no space'
          : n.place
            ? 'only a top-level line takes a ^place: a line below one goes inside it'
            : `the line is indented by ${depth} spaces, and the most here is ${group.stack.length}: write one space for each level`,
      )
    }
    n.node.id = named(n.node.id)
    if ((group.size += text.length) > MAX) return
    group.stack.length = depth
    const parent = group.stack[depth - 1]!
    ;((parent.children ??= []) as Rec[]).push(n.node)
    group.stack.push(n.node)
    group.items.push({ ...n, line: at })
  }

  const take = (raw: string, length = raw.length) => {
    const text = raw.endsWith('\r') ? raw.slice(0, -1) : raw
    if (raw.length <= MAX && !text.trim()) return
    const at = ++line
    if (raw.length > MAX) {
      // an indented line of a section already dropped is dropped with it, as decode does with a short one
      if (skipping && INDENT.test(text)) return void written++
      // as for a line the decoder cannot read: below a section's first line it drops the section
      if (INDENT.test(raw)) group = undefined
      else flush()
      skipping = true
      // the core stream refuses it as too long
      const r = send(raw, at)
      if (r && !r.ok) r.problems[0]!.measured = length
      return
    }
    try {
      decode(text, at)
    } catch (e) {
      // a section is applied whole or not at all: a bad line below its first drops it. A bad first line has no group yet
      if (INDENT.test(text)) group = undefined
      else flush()
      skipping = true
      if (e instanceof Refusal) refuse(e.problem, at)
      else {
        // a line the decoder cannot read is refused here with the reason, not passed on to be misread as JSON
        const reason =
          e instanceof SyntaxError
            ? 'a quoted text or a JSON value is not valid JSON'
            : (e as Error).message
        refuse(
          {
            code: 'INVALID_OPERATION',
            path: 'line',
            message: `This is not an outline line: ${reason}.${QUOTE_REASONS.has(reason) ? QUOTE_HINT : ''}`,
          },
          at,
        )
      }
    }
  }

  const ended = () => (halted ? { ...step, stopped: halted } : step)

  return {
    write(chunk) {
      // the core stream throws the same TypeError for a chunk that is not text
      if (typeof chunk !== 'string') return core.write(chunk)
      if (halted || closed) return core.write('')
      step = { lines: [], patches: [] }
      let start = 0
      for (let end; !halted && (end = chunk.indexOf('\n', start)) >= 0;) {
        const part = chunk.slice(start, end)
        start = end + 1
        if (dropping) dropping = false
        else if (over) {
          feed(part)
          takeOver()
        } else {
          const raw = buffer + part
          buffer = ''
          take(raw)
        }
      }
      if (halted || dropping) return ended()
      if (!over) {
        buffer += chunk.slice(start)
        if (buffer.length <= MAX) return ended()
        over = { indented: false, length: 0 }
        feed(buffer)
        buffer = ''
      } else feed(chunk.slice(start))
      if (over.head !== undefined) {
        takeOver()
        dropping = true
      }
      return ended()
    },
    close(o) {
      step = { lines: [], patches: [] }
      if (!halted && !closed) {
        if (o?.cut && !over && !dropping && buffer.trim()) {
          // the lines before it are whole: their section is applied, and only the line the answer stopped in is left out
          flush()
          if (!halted) refuse({ ...CUT }, ++line)
        } else if (over) takeOver()
        else if (!dropping && buffer) take(buffer)
        if (!halted) flush()
      }
      buffer = ''
      over = undefined
      closed = true
      const last = core.close()
      return {
        ...ended(),
        ...(last.stopped && { stopped: last.stopped }),
        applied: last.applied,
        refused: last.refused,
      }
    },
  }
}
