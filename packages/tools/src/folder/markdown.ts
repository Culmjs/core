import { posix } from 'node:path'
import {
  Lexer,
  Marked,
  Tokenizer,
  type Token,
  type Tokens,
  type TokensList,
} from 'marked'
import { CODE_NAMES, type ComponentProp } from '@culmjs/core'
import {
  ANCHOR_RE,
  oneSpelling,
  PAGE_KEYS,
  SLUG_RE,
} from '@culmjs/core/internal/projection'
import { derivedId } from './ids.ts'
import {
  MAX_NESTING,
  parseFile,
  tooDeep,
  type JsonPath,
  type Place,
} from './jsonc.ts'

type Raw = Record<string, unknown>
type Run = { text: string; code?: true; link?: Raw; style?: Raw } | { br: true }
type Refusal = { message: string; line: number }

// ---------------------------------------------------------------- the lines between `---`

const KEY_LINE = /^([A-Za-z][\w-]*)[ \t]*:[ \t]*(.*)$/
const isRule = (line: string | undefined) => line?.trimEnd() === '---'
const linesOf = (text: string) =>
  text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)

/**
 * What a Markdown page may hold. The time to read a text grows with its length times its marks, so both have an end; a page of the
 * longest text is read in seconds. The longest text of this repo's docs has 11,177 characters, the longest file 311,000, the most marks
 * in one text are 36, the longest list item 37,689 characters, the most lines of a quote 201 and the deepest nest 3.
 */
export const MD_LIMITS = {
  /** characters of the file */
  file: 500_000,
  /** characters of a paragraph, a heading or a cell */
  text: 20_000,
  /** characters of a list item or a quote, all that is in it included: each level reads them again */
  inside: 50_000,
  /** lines of one */
  lines: 1000,
  /** times a quote goes on after a line with no `>` */
  broken: 50,
  /** groups of `*`, `_` and `~` in one that could start or end a style */
  marks: 100,
  /** cells of a table: a page holds as many blocks */
  cells: 2000,
  /** lists, quotes and styles inside each other */
  depth: 10,
}
/** The runs a text holds (`runs` of the text block), where each change of style starts one, and their characters. */
const MAX_RUNS = 50
const MAX_CHARS = 5000
const SPLIT = {
  paragraph: 'Split it into two paragraphs or a list.',
  heading: 'Make it short and plain, and put the rest in a paragraph below it.',
  'list item': 'Split it into two items.',
  'table cell':
    'Split it into two cells or rows, or write the table as a list.',
}
const count = (n: number) => n.toLocaleString('en')

/** A value as a line holds it: `true`, `false`, a number, JSON, or else the text itself. Throws on broken JSON. */
const readValue = (v: string): unknown =>
  /^(true|false|-?(0|[1-9]\d*)(\.\d+)?|["[{].*)$/.test(v) ? JSON.parse(v) : v

export type Front = {
  fields: Map<string, { value: unknown; line: number }>
  body: string
  /** the line of the file the body starts at, from 1 */
  bodyLine: number
  problems: Refusal[]
}

export function readFront(text: string): Front {
  const lines = linesOf(text)
  const out: Front = { fields: new Map(), body: '', bodyLine: 1, problems: [] }
  const no = (message: string, line: number) =>
    void out.problems.push({ message, line })
  if (text.length > MD_LIMITS.file) {
    no(
      `This page has ${count(text.length)} characters; a Markdown page holds ${count(MD_LIMITS.file)} at most. Make two pages of it.`,
      1,
    )
    return out
  }
  if (!isRule(lines[0])) return { ...out, body: lines.join('\n') }
  const end = lines.findIndex((l, i) => i > 0 && isRule(l))
  if (end < 0) {
    no('The front matter is not closed: add a line of three dashes.', 1)
    return out
  }
  for (let i = 1; i < end; i++) {
    if (!lines[i]!.trim()) continue
    // the end is cut first: a pattern that looks for it tries every space of the line
    const m = KEY_LINE.exec(lines[i]!.trimEnd())
    if (!m) {
      no(
        'A line of the front matter is "key: value", with the value on the same line.',
        i + 1,
      )
      continue
    }
    const [, key, v] = m as unknown as [string, string, string]
    if (out.fields.has(key)) no(`"${key}" is written twice.`, i + 1)
    if (/^[[{]/.test(v) && tooDeep(v) !== undefined) {
      no(
        `The value of "${key}" is nested more than ${MAX_NESTING} deep.`,
        i + 1,
      )
      continue
    }
    try {
      out.fields.set(key, { value: readValue(v), line: i + 1 })
    } catch {
      no(
        `The value of "${key}" starts as JSON and is not JSON on one line. Put a text that starts with a quote or a bracket in double quotes.`,
        i + 1,
      )
    }
  }
  return { ...out, body: lines.slice(end + 1).join('\n'), bodyLine: end + 2 }
}

/** The file with these keys of its front matter changed, each on its own line; `undefined` takes a key away. Every other line stays as it is. */
export function editFront(text: string, change: Raw): string {
  // each line keeps the end it has, as `linesOf` reads them
  const eol = /\r\n|\r|\n/.exec(text)?.[0] ?? '\n'
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : ''
  const lines = text.slice(bom.length).split(/(?<=\r\n|\r(?!\n)|\n)/)
  // a page with no front matter gets one, unless there is nothing to put in it
  if (!isRule(lines[0]) && Object.values(change).every(v => v === undefined))
    return text
  if (!isRule(lines[0])) lines.unshift(`---${eol}`, `---${eol}`)
  for (const [key, v] of Object.entries(change)) {
    const end = lines.findIndex((l, i) => i > 0 && isRule(l))
    const at = lines.findIndex(
      (l, i) => i > 0 && i < end && KEY_LINE.exec(l.trimEnd())?.[1] === key,
    )
    let shown = JSON.stringify(v)
    if (typeof v === 'string' && v === v.trim() && !/[\r\n]/.test(v))
      try {
        if (readValue(v) === v) shown = v
      } catch {
        // it would read as broken JSON, so it stays in quotes
      }
    const line = v === undefined ? [] : [`${key}: ${shown}${eol}`]
    if (at > 0) lines.splice(at, 1, ...line)
    else lines.splice(end, 0, ...line)
  }
  return bom + lines.join('')
}

// ---------------------------------------------------------------- the page

/** A piece the words go into: its file, and what a use of it may set. */
export type MdPiece = {
  /** how a page of `pages/` names it: `<package>/<component>`, or undefined for a piece file */
  ref?: string
  file: string
  props: ComponentProp[]
  root: object
}
export type MdSite = {
  layout?: MdPiece
  code?: MdPiece
  callout?: MdPiece
  tab?: MdPiece
  text: Record<string, unknown>
  /** the id of a page that states none, when its path gives one */
  id?: string
  /** the address of the page in this file */
  slugOf(file: string): string | undefined
  /** whether a page has this address */
  hasPage(slug: string): boolean
  /** whether something is at this address of the site: a page, with a query or a part, a redirect, or what may be a file */
  answers(href: string): boolean
}

/** The address of a page file that states none: its path, and for `index.md` its folder. */
export const mdSlug = (file: string) =>
  '/' + file.slice('pages/'.length, -'.md'.length).replace(/(^|\/)index$/, '')

// shortcut: the names people write by hand; another name stays as it is typed, so add it here when a page needs it
const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  ensp: '\u2002',
  emsp: '\u2003',
  thinsp: '\u2009',
  shy: '\u00ad',
  zwnj: '\u200c',
  zwj: '\u200d',
  lrm: '\u200e',
  rlm: '\u200f',
  copy: '©',
  reg: '®',
  trade: '™',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  laquo: '«',
  raquo: '»',
  times: '×',
  middot: '·',
  bull: '•',
  deg: '°',
  euro: '€',
  pound: '£',
  larr: '←',
  uarr: '↑',
  rarr: '→',
  darr: '↓',
}
/** The lexer leaves `&lt;` as it is typed, for HTML that Culm does not write: the page escapes the text itself. */
const decoded = (s: string) =>
  s
    .replaceAll(GONE, '')
    .replace(
      /&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]{2,6}));/gi,
      (all, hex?: string, dec?: string, name?: string) => {
        if (name) return Object.hasOwn(NAMED, name) ? NAMED[name]! : all
        const n = hex ? parseInt(hex, 16) : Number(dec)
        return n === 0 || n > 0x10ffff || (n >= 0xd800 && n < 0xe000)
          ? '\ufffd'
          : String.fromCodePoint(n)
      },
    )

/** Stands for each line a comment that was taken out went over: the lines keep their numbers, and what is around it stays one text. */
const GONE = '\v'
const linesIn = (s: string) => s.split(/[\n\v]/).length - 1
const px = (n: number) => ({ n, unit: 'px' })
const CALLOUT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(.*)(?:\n|$)/i

/** Why a list item or a quote is not read, or nothing. */
const tooMuch = (chars: number, lines: number) => {
  const [has, most, of] =
    chars > MD_LIMITS.inside
      ? [chars, MD_LIMITS.inside, 'characters']
      : [lines, MD_LIMITS.lines, 'lines']
  return has > most
    ? `This list item or quote has ${count(has)} ${of}; one holds ${count(most)} at most. Make several of it, or put a part of it outside.`
    : undefined
}
/** The first line of a list item and of a quote, and another line at the margin that ends both. */
const ITEM = /^ {0,3}(?:[*+-]|\d{1,9}[.)])(?:[ \t]|$)/
const QUOTE = /^ {0,3}>/
const ENDS = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|```|~~~|<(?:[a-z].*>|!--))/i

/** What is left of raw HTML after the comments and blanks it starts with. A loop: a pattern would look for the end of each `<!--` anew. */
function afterComments(raw: string): string {
  let rest = raw.trimStart()
  while (rest.startsWith('<!--')) {
    const end = commentEnd(rest)
    if (end < 0) break
    rest = rest.slice(end).trimStart()
  }
  return rest
}
/** Where the comment at `start` ends, or -1. One that holds another `<!--` was not closed: it would hide all up to the end of that one, which may stand in code. */
function commentEnd(s: string, start = 0): number {
  // `<!-->` is a whole comment
  const end = s.indexOf('-->', start + 2) + 3
  return end < 3 || commentsIn(s.slice(start + 4, end)).length ? -1 : end
}
const NO_END =
  'This comment has no end: add "-->" before the next "<!--", or write "\\<!--" where these are words.'
const isComment = (t: Token | undefined) =>
  t?.type === 'html' && !afterComments(t.raw)

/** Where each `<!--` stands that no backslash escapes. It goes forward over the escapes: to look back from each would read a long run of backslashes again and again. */
const commentsIn = (s: string) =>
  [...s.matchAll(/\\[^]|<!--/g)].flatMap(m => (m[0] === '<!--' ? m.index : []))
/** For each of them in the order of the file, whether the lexer read it as words: a comment ends for it at an empty line, and a heading or a cell at the end of its line. In a callout one of several lines counts too: its title is its first line. */
function readAsWords(t: Token, titled = false): boolean[] {
  const { tokens, items, header, rows } = t as Tokens.Generic & {
    items?: Token[]
    header?: { tokens: Token[] }[]
    rows?: { tokens: Token[] }[][]
  }
  const inner = header
    ? [header, ...rows!].flat().flatMap(cell => cell.tokens)
    : (items ?? tokens)
  const here = commentsIn(t.raw).length
  titled ||=
    t.type === 'blockquote' && CALLOUT.test((t as Tokens.Blockquote).text)
  const found = inner?.flatMap(x => readAsWords(x, titled)) ?? []
  const words =
    t.type === 'text' ||
    (titled &&
      t.type === 'html' &&
      !(t as Tokens.HTML).block &&
      linesIn(t.raw) > 0)
  // what is left is in no words of it, such as the address of a link
  while (found.length < here) found.push(!inner && words)
  return found
}
/**
 * The tokens of a page without the comments that start inside a line, whatever they hold: a writer does not see where Markdown ends one. The
 * lines keep their numbers. A comment may hide a fence, so what stands below one is read again once it is gone, in a piece that starts at the
 * block it is in and grows only while nothing is taken out.
 */
function lexed(body: string): TokensList {
  body = body.replaceAll(GONE, ' ')
  /** where the block being read starts, and up to where each comment is known */
  let from = 0
  let known = 0
  let work = 0
  for (let size = PIECE; body.includes('<!--', known); size *= 2) {
    // a piece ends at an empty line, where no words are cut
    EMPTY.lastIndex = body.indexOf('<!--', known) + size
    const cut = EMPTY.exec(body) ? EMPTY.lastIndex : body.length
    const piece = body.slice(from, cut)
    // shortcut: many comments in one long list or quote, each read with all of it; make the piece start at its item when a page needs it
    if ((work += piece.length) > 20 * MD_LIMITS.file) {
      const tokens = new Reader(0).lex(body.slice(0, from))
      tokens.push(unread(body.slice(from), TOO_MANY))
      return tokens
    }
    const tokens = new Reader(0).lex(piece)
    const words = tokens.flatMap(t => readAsWords(t))
    const starts = commentsIn(piece)
    // a piece that is not understood is left as it is, and refused where a comment shows
    const at = starts.findIndex(
      (s, i) => words.length === starts.length && words[i] && from + s >= known,
    )
    const block = from
    let next = known
    if (at < 0) next = cut
    else {
      const start = from + starts[at]!
      const end = commentEnd(body, start)
      if (end < 0) break
      const gone = GONE.repeat(linesIn(body.slice(start, end)))
      const blanks = /\s/.test(body[start - 1] ?? ' ')
        ? /^[ \t]*/.exec(body.slice(end, end + 1000))![0].length
        : 0
      const after = end + blanks
      body = body.slice(0, start) + gone + body.slice(after)
      next = start + gone.length
      size = PIECE / 2
    }
    // what is above the block it is in is read; with none, the last block may go on below
    const till = at < 0 ? cut : block + starts[at]!
    let start = block
    for (const t of tokens) {
      if (start < till && t.type !== 'space') from = start
      start += t.raw.length
    }
    known = next
  }
  return new Reader(0).lex(body)
}
const PIECE = 500
const EMPTY = /\n[ \t]*\n/g
const TOO_MANY =
  'From here on this page has too many comments that start inside a line. Put them on lines of their own, or make two pages of it.'

/** A letter that is not Latin, or a digit that is not 0 to 9. */
const OTHER_SCRIPT =
  /(?![\p{Script=Latin}\p{Script=Common}])\p{L}|(?![0-9０-９𝟎-𝟿])\p{Nd}/u
/** The letters of Latin that are no letter with an accent, as they are written without them; any other stays. */
const PLAIN: Record<string, string> = {
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  þ: 'th',
  ı: 'i',
  ȷ: 'j',
  đ: 'd',
  ð: 'd',
  ø: 'o',
  ł: 'l',
  ħ: 'h',
  ŋ: 'n',
  ŧ: 't',
}

/** `{#install}` at the end of a heading, after its words. */
const OWN_ANCHOR = /(^|\s)\{#([^{}]*)\}\s*$/

/** What the reader leaves unread, in place of its tokens: `runsOf` and `blocks` refuse it at its line. */
const unread = (raw: string, why: string, below = 0): Token =>
  ({ type: 'unread', raw, text: why, below }) as Tokens.Generic

/** `*`, `_` and `~` where they may start or end a style: a `_` inside a word cannot. */
const marksIn = (s: string) =>
  s
    .replace(/(?<=[\p{L}\p{N}\p{M}\p{Cf}])_+(?=[\p{L}\p{N}])/gu, '')
    .match(/[*_~]+/g)?.length ?? 0

/** The lexer of `marked`, which reads no text it would take long over and goes no deeper than a page can. */
class Reader extends Lexer {
  constructor(
    /** how deep the text it reads already is */
    public level: number,
    links?: TokensList['links'],
  ) {
    // `marked.use` elsewhere in this process changes its shared defaults, not these
    super({ ...new Marked().defaults, tokenizer: new Tables() })
    if (links) this.tokens.links = links
  }
  override blockTokens(
    src: string,
    tokens = [] as unknown as TokensList,
    clipped?: boolean,
  ) {
    const why = this.level ? tooMuch(src.length, linesIn(src)) : undefined
    if (why) {
      tokens.push(unread(src, why))
      return tokens
    }
    return this.deeper(
      src,
      tokens,
      () => super.blockTokens(src, tokens, clipped) as TokensList,
    )
  }
  override inlineTokens(src: string, tokens: Token[] = []) {
    if (this.tokenizer instanceof Plain)
      return this.deeper(src, tokens, () => super.inlineTokens(src, tokens))
    const long = src.length > MD_LIMITS.text
    let marks = marksIn(src)
    if (!long && marks > MD_LIMITS.marks) marks = this.marksOutside(src)
    const why = long
      ? `This text has ${count(src.length)} characters with its marks and addresses; a paragraph, a heading or a cell is read up to ${count(MD_LIMITS.text)}, and draws 5,000. Split it with an empty line.`
      : marks > MD_LIMITS.marks
        ? `This text has ${count(marks)} groups of "*", "_" or "~"; a paragraph, a heading or a cell holds ${MD_LIMITS.marks} at most. Split it with an empty line, or put it in a fence.`
        : undefined
    if (why === undefined)
      return this.deeper(src, tokens, () => super.inlineTokens(src, tokens))
    tokens.push(unread(src, why))
    return tokens
  }
  /** The marks of a text outside its code and addresses, which only the lexer itself can tell apart: it reads the text once with no style. */
  private marksOutside(src: string) {
    const { tokenizer } = this
    const state = { ...this.state }
    // the lexer gives its own tokenizer these when it is made
    this.tokenizer = Object.assign(new Plain(), { rules: tokenizer.rules })
    try {
      let n = 0
      const add = (tokens: Token[]) => {
        for (const t of tokens)
          if ('tokens' in t && t.tokens) add(t.tokens)
          else if (t.type === 'text' || t.type === 'unread') n += marksIn(t.raw)
      }
      add(this.inlineTokens(src))
      return n
    } finally {
      this.tokenizer = tokenizer
      Object.assign(this.state, state)
    }
  }
  private deeper<T extends Token[]>(src: string, tokens: T, read: () => T): T {
    if (this.level >= MD_LIMITS.depth) {
      tokens.push(
        unread(
          src,
          `This is nested more than ${MD_LIMITS.depth} deep. Put fewer lists, quotes or styles inside each other.`,
        ),
      )
      return tokens
    }
    this.level++
    try {
      return read()
    } finally {
      this.level--
    }
  }
}
/** Reads no style, so it takes no time over a mark. */
class Plain extends Tokenizer {
  override emStrong() {
    return undefined
  }
  override del() {
    return undefined
  }
}
/**
 * A row of a table is filled up to the cells of its head, so a wide head over many rows is counted before a cell is made. It is counted
 * where a heading is looked for, just before a table: `marked` reads a long list item in a line with its length only while `table` is
 * its own, and keeps the tabs of code in a list only while no extension reads blocks.
 */
class Tables extends Tokenizer {
  override heading(src: string) {
    return super.heading(src) ?? this.wide(src) ?? this.long(src)
  }
  /** What was left of the file after the list or quote looked at last: its lines are not gone through again. */
  private left = Infinity
  /**
   * A list item or a quote that `marked` would take long over before anything is asked of it: it puts the lines of an item together one by
   * one, and reads all that is above once more each time a quote goes on after a line with no `>`.
   */
  private long(src: string) {
    const quote = QUOTE.test(src)
    // a list further in was looked at with the item it is in
    const top = (this.lexer as Reader).level === 1
    if (top ? src.length > this.left || !(quote || ITEM.test(src)) : !quote)
      return undefined
    let item = 0
    let end = 0
    let blank = false
    let bare = false
    let times = 0
    let lines = 0
    let above = 0
    while (end < src.length) {
      const next = src.indexOf('\n', end) + 1 || src.length
      const line = src.slice(end, next).trimEnd()
      const marked = QUOTE.test(line)
      const starts = ITEM.test(line)
      if (quote) {
        if (!line || (!marked && (starts || ENDS.test(line)))) break
        if (marked && bare) times++
        bare = !marked
      } else if (starts) {
        if (tooMuch(end - item, lines - above)) break
        item = end
        above = lines
      } else if (marked || ENDS.test(line) || (blank && /^\S/.test(line))) break
      blank = !line
      lines += linesIn(src.slice(end, next)) || 1
      end = next
    }
    if (top) this.left = src.length - end
    const why =
      tooMuch(end - item, lines - above) ??
      (times > MD_LIMITS.broken
        ? `This quote goes on ${count(times)} times after a line with no ">". Put ">" before each of its lines.`
        : undefined)
    return why === undefined
      ? undefined
      : (unread(src.slice(0, end), why, above) as Tokens.Heading)
  }
  private wide(src: string) {
    // the line of dashes, which is cheap to look for
    if (!/^.*\n[ \t|:-]+(?:\n|$)/.test(src)) return undefined
    const { block } = this.rules
    const raw = block.table.exec(src)?.[0]
    if (raw === undefined) return undefined
    const cells = raw.split('\n', 1)[0]!.split('|').length * linesIn(raw)
    if (
      cells <= MD_LIMITS.cells ||
      // these are looked for before a table
      [block.hr, block.blockquote, block.list, block.html, block.def].some(r =>
        r.test(src),
      )
    )
      return undefined
    return unread(
      raw,
      `This table has about ${count(cells)} cells; one holds ${count(MD_LIMITS.cells)} at most. Make smaller tables of it.`,
    ) as Tokens.Heading
  }
}

/**
 * A Markdown page as the page object its JSON file would hold, with the place of each part. It is made from the lexer's tokens alone:
 * `marked` never writes HTML here, and a token this does not know is refused, so nothing of the file reaches the page unread.
 */
export function readMarkdown(file: string, front: Front, site: MdSite) {
  const problems: Refusal[] = [...front.problems]
  /** What is said and does not stop a build. */
  const notes: Refusal[] = []
  const no = (message: string, line: number) =>
    void problems.push({ message, line })
  const places = new Map<string, number>()
  const embedded: {
    path: JsonPath
    line: number
    at(path: JsonPath): Place | undefined
  }[] = []

  const tokens = lexed(front.body)
  /** How many callouts the words being read stand in: each is read by a reader of its own. */
  let callouts = 0

  const node = (path: JsonPath, line: number, rest: Raw): Raw => {
    places.set(JSON.stringify(path), line)
    // written, so it is no notice; it changes with its place, as the id of any node that states none
    return { id: derivedId(file, path), ...rest }
  }
  const useOf = (p: MdPiece) =>
    p.ref ?? posix.relative(posix.dirname(file), p.file)
  const takes = (p: MdPiece | undefined, key: string) =>
    p?.props.some(x => x.key === key && x.type !== 'slot') ?? false

  // ---- words
  /** A path of the project that a link or picture of this file names, or undefined when it is another kind of address. */
  const pathOf = (href: string) => {
    if (/^([a-z][a-z0-9+.-]*:|\/|#|\\)/i.test(href)) return undefined
    const [, path, part] = /^([^?#]*)(.*)$/s.exec(href)!
    let plain = path!
    try {
      plain = decodeURIComponent(path!)
    } catch {
      // not an encoded path: read as it is
    }
    return {
      path: posix.normalize(posix.join(posix.dirname(file), plain)),
      part: part!,
    }
  }
  function linkOf(typed: string, line: number): Raw | undefined {
    if (typed.length > 2000) {
      no('This address has more than 2,000 characters.', line)
      return undefined
    }
    const href = decoded(typed)
    if (/^(https?:|mailto:|#)/i.test(href)) return { url: href }
    // a browser reads a backslash as a slash, so it may name another host
    if (/^\/(?!\/)[^\\\p{Cc}]*$/u.test(href)) {
      if (site.hasPage(href)) return { page: href }
      if (site.answers(href)) return { url: href }
      const page = href.split(/[?#]/)[0]!.replace(/(?<=.)\/$/, '')
      // written as a page, so that it is said as in a JSON page
      if (SLUG_RE.test(page)) return { page }
      notes.push({
        message: `It links to "${href.slice(0, 80)}", which no page of the site can have as its address, so its words are drawn with no link. If another app answers there, write its full address (https:).`,
        line,
      })
      return undefined
    }
    const to = pathOf(href)
    if (to?.path.endsWith('.md')) {
      const slug = site.slugOf(to.path)
      if (slug !== undefined)
        return to.part ? { url: slug + to.part } : { page: slug }
      no(
        `This link points at "${href.slice(0, 80)}", which is no page of the site.`,
        line,
      )
      return undefined
    }
    if (to?.path.startsWith('assets/') && !to.part)
      return { file: to.path.slice('assets/'.length) }
    no(
      `A link goes to a .md page, a file of assets/, an address of this site such as /about, or an https: or mailto: address, not to "${href.slice(0, 80)}".`,
      line,
    )
    return undefined
  }
  /** A comment is for whoever reads the file, and is left out; any other HTML is refused. */
  function html(raw: string, line: number) {
    const rest = afterComments(raw)
    if (!rest) return
    no(
      rest.startsWith('<!--')
        ? NO_END
        : rest !== raw.trimStart() && !rest.startsWith('<')
          ? `Words on the last line of a comment are not read: "${rest.trim().slice(0, 40)}". Put them on the next line.`
          : `HTML is not read in a Markdown page: "${(/<[^>]*>/.exec(rest.slice(0, 200))?.[0] ?? rest.trim()).slice(0, 40)}". Use a culm block for it.`,
      line + linesIn(raw.slice(0, raw.length - rest.length)),
    )
  }

  function runsOf(list: Token[], line: number, style: Raw = {}, link?: Raw) {
    const out: Run[] = []
    const add = (run: Run) => {
      const last = out.at(-1)
      // one run for words of one look: a text holds 50 runs
      if (
        last &&
        'text' in last &&
        'text' in run &&
        JSON.stringify({ ...last, text: '' }) ===
          JSON.stringify({ ...run, text: '' })
      )
        last.text += run.text
      else out.push(run)
    }
    const say = (text: string, code?: true) =>
      add({
        text,
        ...(code ? { code } : {}),
        ...(link ? { link } : {}),
        ...(Object.keys(style).length ? { style } : {}),
      })
    for (const t of list as (Tokens.Generic & { tokens?: Token[] })[]) {
      const within = (more: Raw, to = link) =>
        runsOf(t.tokens ?? [], line, { ...style, ...more }, to).forEach(add)
      switch (t.type) {
        case 'text':
          if (t.tokens) within({})
          else if (t.raw.includes('<!--'))
            no(NO_END, line + linesIn(t.raw.slice(0, t.raw.indexOf('<!--'))))
          else say(decoded(t.text as string).replace(/\n/g, ' '))
          break
        case 'escape':
          say(t.text as string)
          break
        case 'strong':
          within({ weight: 700 })
          break
        case 'em':
          within({ italic: true })
          break
        case 'del':
          within({ strike: true })
          break
        case 'codespan':
          say((t.text as string).replaceAll(GONE, ''), true)
          break
        case 'br':
          add({ br: true })
          break
        case 'link':
          within({}, linkOf(t.href as string, line))
          break
        // its list says whether it is ticked
        case 'checkbox':
          break
        case 'html':
          html(t.raw, line)
          break
        case 'unread':
          no(t.text as string, line)
          break
        case 'image':
          no(
            'A picture stands in a paragraph of its own: put an empty line before and after it.',
            line,
          )
          break
        default:
          no(`"${t.type}" is not read in a Markdown page.`, line)
      }
      line += linesIn(t.raw)
    }
    return out
  }
  /** The runs of one text, refused in a writer's words where they are more than a text holds. */
  function fit(runs: Run[], line: number, what: keyof typeof SPLIT): Run[] {
    const chars = runs.reduce(
      (n, r) => n + ('text' in r ? r.text.length : 0),
      0,
    )
    if (chars > MAX_CHARS) {
      no(
        `This ${what} is too long: ${count(chars)} characters, and ${count(MAX_CHARS)} fit. ${SPLIT[what]}`,
        line,
      )
      return []
    }
    if (runs.length <= MAX_RUNS) return runs
    const pieces = runs.filter(r => 'br' in r || r.code || r.link || r.style)
    no(
      `This ${what} changes its style too often: ${pieces.length} pieces of code, bold, italic, links or line breaks, and about ${MAX_RUNS / 2} fit with words between them. ${SPLIT[what]}`,
      line,
    )
    // refused once, not again as a block
    return runs.slice(0, MAX_RUNS / 2)
  }
  const plain = (runs: Run[]) =>
    runs.map(r => ('text' in r ? r.text : ' ')).join('')

  const styleFor = (...names: string[]) => {
    const id = names.map(n => site.text[n]).find(x => x !== undefined)
    return id === undefined ? {} : { textStyle: id }
  }
  const text = (
    path: JsonPath,
    line: number,
    level: string,
    runs: Run[],
    props: Raw,
    style?: Raw,
  ) =>
    node(path, line, {
      kind: 'text',
      props: { level, runs, ...props },
      ...(style ? { style: { base: style } } : {}),
    })

  const anchors = new Map<string, number>()
  /** A heading's address from its words. Words with no letter or digit give `section`. */
  function anchorOf(words: string): string {
    const plain = OTHER_SCRIPT.test(words)
      ? oneSpelling(words.toLowerCase())
          .replace(/['’]/g, '')
          .replace(/[^\p{Ll}\p{Lo}\p{Lm}\p{M}\p{N}]+/gu, '-')
      : words
          .normalize('NFKD')
          .replace(/[\p{M}'’]/gu, '')
          .toLowerCase()
          .replace(/[ßæœþıȷđðøłħŋŧ]/g, x => PLAIN[x]!)
          .replace(/[^\p{Script=Latin}0-9]+/gu, '-')
    const made = plain
      .slice(0, 50)
      // half a letter, where the cut went through one
      .replace(/\p{Cs}$/u, '')
      .replace(/^-|-$/g, '')
    const base = ANCHOR_RE.test(made)
      ? made
      : ['section', made].filter(Boolean).join('-')
    for (;;) {
      const n = (anchors.get(base) ?? 0) + 1
      anchors.set(base, n)
      const id = n > 1 ? `${base}-${n}` : base
      if (n === 1 || !anchors.has(id)) {
        if (n > 1) anchors.set(id, 1)
        return id
      }
    }
  }

  /** The headings of the page in order: each gets its address when all are read, so that one a writer gave is taken by no other. */
  const heads: { props: Raw; words: string; own?: string }[] = []
  function nameHeads() {
    const given = new Set(heads.map(h => h.own))
    // each has its place in the count, so an address given to one heading changes no other
    for (const [h, made] of heads.map(h => [h, anchorOf(h.words)] as const)) {
      let id = h.own ?? made
      while (h.own === undefined && given.has(id)) id = anchorOf(h.words)
      h.props.anchor = id
    }
  }
  /** The words of a heading, and the address it gives itself: `## Install {#install}`. */
  function ownAnchor(all: Token[], line: number): [Token[], string?] {
    // a comment after it counts for nothing, nor does one before it
    const ended = (list: Token[]) => {
      while (
        list.length > 1 &&
        (isComment(list.at(-1)) || !list.at(-1)!.raw.trim())
      )
        list = list.slice(0, -1)
      const last = list.at(-1)
      if (last?.type !== 'text') return list
      const text = last.raw.trimEnd()
      return [...list.slice(0, -1), { ...last, raw: text, text }]
    }
    const list = ended(all)
    const last = list.at(-1)
    const m = last?.type === 'text' && OWN_ANCHOR.exec(last.raw)
    if (!m || (list.length === 1 && !m.index)) return [list]
    const id = oneSpelling(m[2]!)
    if (!ANCHOR_RE.test(id) || id.length > 64)
      no(
        `"{#${id.slice(0, 40)}}" is no address of a heading: 1 to 64 lower-case letters, digits and single dashes, such as {#old-history}, and not "top", "main" or a word that starts with "w-" or "culm-". To write it as words, put a backslash before it.`,
        line,
      )
    const text = last.raw.slice(0, m.index)
    return [
      ended([
        ...list.slice(0, -1),
        ...(text ? [{ ...last, raw: text, text }] : []),
      ]),
      id,
    ]
  }

  // ---- blocks
  type Inner = (into: JsonPath, first: number) => Raw[]
  /** A use of `piece` with `inner` in its slot; what of `values` the piece has no setting for is left out, but for a title, which then stands above. */
  function inPiece(
    piece: MdPiece,
    path: JsonPath,
    line: number,
    values: Raw,
    inner: Inner,
  ): Raw {
    const into = [...path, 'children']
    const above =
      values.title !== undefined && !takes(piece, 'title')
        ? [titleText([...into, 0], line, values.title as string)]
        : []
    return node(path, line, {
      use: useOf(piece),
      ...Object.fromEntries(
        Object.entries(values).filter(
          ([k, v]) => v !== undefined && takes(piece, k),
        ),
      ),
      children: [...above, ...inner(into, above.length)],
    })
  }
  const titleText = (path: JsonPath, line: number, title: string) =>
    text(path, line, 'p', [{ text: title }], styleFor('p'), { weight: 700 })

  function culmBlock(path: JsonPath, line: number, source: string): Raw {
    const f = parseFile(source, 1)
    const e = f.errors[0]
    if (e) no(`Invalid JSON: ${e.message}.`, line + e.line)
    embedded.push({ path, line, at: f.at })
    return f.value as Raw
  }

  /** The words after ``` : the language, `title="…"`, and what is left. */
  const infoOf = (t: Tokens.Code) => {
    const info = decoded(t.lang ?? '')
    const m = /(?:^|\s)title="([^"]*)"/.exec(info)
    const words = (m ? info.replace(m[0], ' ') : info)
      .split(/\s+/)
      .filter(Boolean)
    return { words, title: m?.[1] || undefined }
  }
  function codeBlock(path: JsonPath, line: number, t: Tokens.Code): Raw {
    const { words, title } = infoOf(t)
    const language = words[0]?.toLowerCase()
    if (language === 'culm') return culmBlock(path, line, t.text)
    // the lexer keeps the last line's end of code that is indented
    const source =
      t.codeBlockStyle === 'indented' ? t.text.replace(/\n$/, '') : t.text
    const code: Inner = (into, first) => [
      text(
        [...into, first],
        line,
        'code',
        // a run holds 5,000 characters
        (source.match(/[\s\S]{1,2500}/gu) ?? ['']).map(x => ({ text: x })),
        language && CODE_NAMES.includes(language) ? { language } : {},
        site.code
          ? undefined
          : {
              overflow: 'scroll-x',
              padding: 16,
              radius: 8,
              border: { width: 1, color: 'line' },
            },
      ),
    ]
    if (site.code) return inPiece(site.code, path, line, { title }, code)
    if (!title) return code(path.slice(0, -1), path.at(-1) as number)[0]!
    const into = [...path, 'children']
    return node(path, line, {
      kind: 'column',
      style: { base: { gap: 6 } },
      children: [titleText([...into, 0], line, title), ...code(into, 1)],
    })
  }

  function callout(
    path: JsonPath,
    line: number,
    type: string,
    title: string | undefined,
    rest: string,
    /** how many lines its title took */
    above: number,
  ): Raw {
    const inner: Inner = (into, first) => {
      callouts++
      const read = new Reader(callouts, tokens.links).lex(rest)
      const out = blocks(read, line + above, into, ['p'], first)
      callouts--
      return out
    }
    if (site.callout)
      return inPiece(site.callout, path, line, { type, title }, inner)
    const into = [...path, 'children']
    return node(path, line, {
      kind: 'column',
      style: { base: { gap: 6, padding: 16, radius: 8, bg: 'accentSoft' } },
      children: [
        titleText(
          [...into, 0],
          line,
          title ?? type[0]!.toUpperCase() + type.slice(1),
        ),
        ...inner(into, 1),
      ],
    })
  }

  let sets = 0
  function tabs(
    path: JsonPath,
    line: number,
    fences: { t: Tokens.Code; line: number }[],
  ): Raw {
    const name = `tabs${++sets}`
    const into = [...path, 'children']
    const master = site.tab?.root as Raw | undefined
    /** The button's own parts, with ids of their own in each tab. */
    const parts = (list: unknown, under: JsonPath): Raw =>
      Array.isArray(list)
        ? {
            children: list.map((c: Raw, i) => ({
              ...c,
              id: derivedId(file, [...under, 'children', i]),
              ...parts(c.children, [...under, 'children', i]),
            })),
          }
        : {}
    return node(path, line, {
      kind: 'column',
      state: [
        { name, values: fences.map((_, i) => `t${i + 1}`), initial: 't1' },
      ],
      style: { base: { gap: 8 } },
      children: [
        node([...into, 0], line, {
          kind: 'row',
          props: { tabs: 'list' },
          style: {
            base: { gap: 4, wrap: true },
            phone: { direction: 'row' },
          },
          children: fences.map((f, i) => {
            const at = [...into, 0, 'children', i]
            const label = infoOf(f.t).words.at(-1)
            if (label === undefined)
              no(
                'A fence of ":::tabs" ends its first line with the word its tab shows: ```bash npm.',
                f.line,
              )
            return node(at, f.line, {
              ...(master
                ? {
                    kind: 'button',
                    ...(master.style ? { style: master.style } : {}),
                    ...parts(master.children, at),
                  }
                : {
                    kind: 'button',
                    style: {
                      base: { padding: [8, 12, 8, 12], radius: 6 },
                      current: { bg: 'accentSoft' },
                      phone: { minHeight: px(44) },
                    },
                  }),
              props: {
                ...(master?.props as Raw | undefined),
                tabs: 'tab',
                label: label ?? '',
              },
              on: [{ on: 'click', do: { set: name, to: `t${i + 1}` } }],
            })
          }),
        }),
        ...fences.map((f, i) =>
          node([...into, i + 1], f.line, {
            kind: 'column',
            props: { tabs: 'panel' },
            style: {
              base: { hidden: true },
              when: [{ state: name, is: `t${i + 1}`, decl: { hidden: false } }],
            },
            children: [codeBlock([...into, i + 1, 'children', 0], f.line, f.t)],
          }),
        ),
      ],
    })
  }

  function list(path: JsonPath, line: number, t: Tokens.List): Raw {
    const task = t.items.some(i => i.task)
    return node(path, line, {
      kind: 'list',
      props: {
        marker: t.ordered ? 'decimal' : task ? 'none' : 'disc',
        ...(t.ordered && t.start !== 1 ? { start: t.start } : {}),
      },
      style: { base: { gap: 6 } },
      children: t.items.map((item, i) => {
        const at = [...path, 'children', i]
        const start = line
        line += linesIn(item.raw)
        const children = blocks(
          item.tokens.filter(x => x.type !== 'checkbox'),
          start,
          [...at, 'children'],
          ['list', 'p'],
        )
        if (item.task) {
          const box = { text: item.checked ? '☑ ' : '☐ ' }
          const first = children[0] as { props?: { runs?: Run[] } } | undefined
          if (first?.props?.runs)
            first.props.runs = fit(
              [box, ...first.props.runs],
              start,
              'list item',
            )
          else
            children.push(
              text([...at, 'children', children.length], start, 'p', [box], {
                ...styleFor('list', 'p'),
              }),
            )
        }
        return node(at, start, {
          kind: 'column',
          style: { base: { gap: 6 } },
          children,
        })
      }),
    })
  }

  function table(path: JsonPath, line: number, t: Tokens.Table): Raw {
    let next = line
    // where each line of it stands in the file: a comment taken out of a cell may have gone over several
    const lines = t.raw.split('\n').map(x => {
      const own = next
      next += linesIn(x) + 1
      return own
    })
    const at = [...path, 'children', 0]
    // a cell may break a word anywhere, so a column of short words keeps them whole and one of sentences keeps a width to read; the block scrolls when they do not fit
    const short = t.header.map((_, c) =>
      [t.header, ...t.rows].every(row => (row[c]?.text.length ?? 0) <= 24),
    )
    return node(path, line, {
      kind: 'column',
      style: { base: { overflow: 'scroll-x', width: 'fill' } },
      children: [
        node(at, line, {
          kind: 'table',
          props: { header: true },
          style: { base: { width: 'fill' } },
          children: [t.header, ...t.rows].map((row, r) => {
            const own = [...at, 'children', r]
            // the line of dashes is between the head and the first row
            const here = lines[r ? r + 1 : 0] ?? line
            return node(own, here, {
              kind: 'table-row',
              children: row.map((cell, c) => {
                const its = [...own, 'children', c]
                const runs = fit(runsOf(cell.tokens, here), here, 'table cell')
                return node(its, here, {
                  kind: 'table-cell',
                  style: {
                    base: {
                      padding: [8, 12, 8, 12],
                      borderBottom: { width: 1, color: 'line' },
                    },
                  },
                  children: runs.length
                    ? [
                        text(
                          [...its, 'children', 0],
                          here,
                          'p',
                          runs,
                          styleFor('table', 'p'),
                          {
                            textAlign:
                              cell.align === 'right'
                                ? 'end'
                                : cell.align === 'center'
                                  ? 'center'
                                  : 'start',
                            ...(r ? {} : { weight: 700 }),
                            ...(short[c]
                              ? { nowrap: true }
                              : { minWidth: px(200) }),
                          },
                        ),
                      ]
                    : [],
                })
              }),
            })
          }),
        }),
      ],
    })
  }

  /** The picture a paragraph is, alone or in a link. */
  function picture(path: JsonPath, line: number, only: Token): Raw | undefined {
    const link = only.type === 'link' ? (only as Tokens.Link) : undefined
    const inner = link ? link.tokens : [only]
    if (inner.length !== 1 || inner[0]!.type !== 'image') return undefined
    const image = inner[0] as Tokens.Image
    const href = decoded(image.href)
    const to = pathOf(href)
    if (!to?.path.startsWith('assets/') || to.part)
      no(
        `This picture is at "${href.slice(0, 80)}". A Markdown page shows the files of assets/, by their path from this file: use a culm block for another.`,
        line,
      )
    const goes = link && linkOf(link.href, line)
    return node(path, line, {
      kind: 'image',
      // its own size, not the width of the column
      slot: { grow: 0, align: 'start' },
      props: {
        assetId: to?.path.slice('assets/'.length) ?? '',
        alt: image.tokens
          ? plain(runsOf(image.tokens, line))
          : decoded(image.text),
        ...(goes ? { link: goes } : {}),
      },
    })
  }

  function blocks(
    list_: Token[],
    line: number,
    into: JsonPath,
    /** whose text style a paragraph here takes, the nearest first */
    words: string[],
    first = 0,
  ): Raw[] {
    const out: Raw[] = []
    for (let i = 0; i < list_.length; i++) {
      const t = list_[i]!
      const start = line
      const path = [...into, first + out.length]
      line += linesIn(t.raw)
      switch (t.type) {
        case 'space':
        // a link that names it has its address
        case 'def':
          break
        case 'heading': {
          const [inline, own] = ownAnchor(t.tokens ?? [], start)
          const runs = fit(runsOf(inline, start), start, 'heading')
          const level = `h${(t as Tokens.Heading).depth}`
          const head = text(path, start, level, runs, {
            ...styleFor(level),
            anchor: '',
          })
          heads.push({ props: head.props as Raw, words: plain(runs), own })
          out.push(head)
          break
        }
        case 'text':
        case 'paragraph': {
          const inline = t.tokens ?? [t]
          if (t.raw.startsWith(':::')) {
            let end = i + 1
            while (
              ['code', 'space'].includes(list_[end]?.type ?? '') ||
              isComment(list_[end])
            )
              end++
            const between = list_.slice(i + 1, end)
            if (
              t.raw.trim() !== ':::tabs' ||
              list_[end]?.raw.trim() !== ':::' ||
              between.filter(x => x.type === 'code').length < 2
            ) {
              no(
                'Only ":::tabs" is read here: that line, then two fences of code or more, then a line of ":::" with an empty line after it.',
                start,
              )
              break
            }
            const fences: { t: Tokens.Code; line: number }[] = []
            for (const x of between) {
              if (x.type === 'code') fences.push({ t: x as Tokens.Code, line })
              line += linesIn(x.raw)
            }
            line += linesIn(list_[end]!.raw)
            i = end
            out.push(tabs(path, start, fences))
            break
          }
          const [only, more] = inline.filter(x => !isComment(x) && x.raw.trim())
          out.push(
            (only && !more && picture(path, start, only)) ||
              text(
                path,
                start,
                'p',
                fit(
                  runsOf(inline, start),
                  start,
                  words[0] === 'list' ? 'list item' : 'paragraph',
                ),
                styleFor(...words),
              ),
          )
          break
        }
        case 'list':
          out.push(list(path, start, t as Tokens.List))
          break
        case 'table':
          out.push(table(path, start, t as Tokens.Table))
          break
        case 'blockquote': {
          const inside = (t as Tokens.Blockquote).text
          const m = CALLOUT.exec(inside)
          if (m) {
            const title = m[2]!.trim()
            out.push(
              callout(
                path,
                start,
                m[1]!.toLowerCase(),
                title
                  ? plain(
                      runsOf(
                        new Reader(callouts, tokens.links).inlineTokens(title),
                        start,
                      ),
                    ).trim() || undefined
                  : undefined,
                inside.slice(m[0].length),
                linesIn(m[0]),
              ),
            )
          } else
            out.push(
              node(path, start, {
                kind: 'column',
                props: { as: 'blockquote' },
                style: { base: { gap: 8, padding: [0, 20, 0, 20] } },
                children: blocks(
                  t.tokens ?? [],
                  start,
                  [...path, 'children'],
                  ['quote', 'p'],
                ),
              }),
            )
          break
        }
        case 'code':
          out.push(codeBlock(path, start, t as Tokens.Code))
          break
        case 'hr':
          out.push(node(path, start, { kind: 'divider' }))
          break
        case 'html':
          html(t.raw, start)
          break
        case 'unread':
          no(
            (t as Tokens.Generic).text as string,
            start + ((t as Tokens.Generic).below as number),
          )
          break
        default:
          no(`"${t.type}" is not read in a Markdown page.`, start)
      }
    }
    return out
  }

  // ---- the page
  const page: Raw = {
    id: site.id ?? derivedId(file, []),
    slug: mdSlug(file),
  }
  const settings: Raw = {}
  for (const [key, { value, line }] of front.fields) {
    if (key === 'layout') continue
    const ofPage = key !== 'root' && PAGE_KEYS.has(key)
    const ofLayout = takes(site.layout, key)
    if (ofPage) page[key] = value
    if (ofLayout) settings[key] = value
    if (!ofPage && !ofLayout)
      no(
        `"${key}" is no key of a page${site.layout ? ` and no setting of ${site.layout.file}` : ', and this page has no layout that could take it'}.`,
        line,
      )
    places.set(JSON.stringify([key]), line)
    places.set(JSON.stringify(['root', key]), line)
  }
  if ((page.title ?? '') === '' && !front.problems.length)
    no(
      'A Markdown page starts with its title: "title: …" between two lines of three dashes.',
      1,
    )
  const words = (into: JsonPath, first = 0) =>
    blocks(tokens, front.bodyLine, into, ['p'], first)
  if (site.layout)
    page.root = node(['root'], front.bodyLine, {
      ...settings,
      use: useOf(site.layout),
      children: words(['root', 'children']),
    })
  else {
    const column: JsonPath = ['root', 'children', 0]
    const into = [...column, 'children']
    page.root = node(['root'], front.bodyLine, {
      kind: 'column',
      style: { base: { align: 'center', padding: [32, 20, 64, 20] } },
      children: [
        node(column, front.bodyLine, {
          kind: 'column',
          style: { base: { gap: 16, width: 'fill', maxWidth: px(720) } },
          children: [
            text(
              [...into, 0],
              front.fields.get('title')?.line ?? 1,
              'h1',
              [{ text: String(page.title ?? '') }],
              styleFor('h1'),
            ),
            ...words(into, 1),
          ],
        }),
      ],
    })
  }

  nameHeads()

  return {
    problems,
    notes,
    parsed: {
      value: page as unknown,
      errors: [],
      at(path: JsonPath): Place | undefined {
        if (!path.length) return { offset: 0, line: 1, column: 1 }
        const line = places.get(JSON.stringify(path))
        if (line !== undefined) return { offset: 0, line, column: 1 }
        for (const e of embedded) {
          if (!e.path.every((s, i) => path[i] === s)) continue
          const p = e.at(path.slice(e.path.length))
          return p && { ...p, line: p.line + e.line }
        }
        return undefined
      },
    },
  }
}

export const isMarkdown = (file: string | undefined): boolean =>
  /^pages\/.+\.md$/.test(file ?? '')
/** `markdown` of `site.json`: its keys that name a piece. */
export const MD_PIECES = ['layout', 'code', 'callout', 'tab'] as const
export const MD_TEXT = [
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'list',
  'table',
  'quote',
]
