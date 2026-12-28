/**
 * One layer's rules, in their write order: a class's own rule (`tmpl` is its selector with the class written `\0`, `at` the at-rules
 * round it, outermost first), the text a function writes for a class, or for several classes that differ in it by their selector only, or any other text.
 */
export type RuleItem =
  | { cls: string; tmpl: string; body: string; at?: string[] }
  | { classes: string[]; write: (classes: string[]) => string }
  | string

/** @internal Off writes every rule alone, as pages were written before rules were shared: a test compares the two. */
export const sharing = { on: true }

/** Properties that cascade together although their names start differently: a shorthand and its longhands, a logical and a physical side, an alias. */
const FAMILY: Record<string, string> = {
  line: 'font',
  inset: 'inset',
  top: 'inset',
  right: 'inset',
  bottom: 'inset',
  left: 'inset',
  width: 'size',
  height: 'size',
  min: 'size',
  max: 'size',
  inline: 'size',
  block: 'size',
  row: 'gap',
  column: 'gap',
  columns: 'gap',
  place: 'align',
  justify: 'align',
  white: 'text',
  word: 'overflow',
  alignment: 'vertical',
  baseline: 'vertical',
  page: 'break',
}

/** The families a declaration of `prop` can touch: `all` touches every one. */
const families = (prop: string): string[] => {
  const p = prop.toLowerCase()
  if (p.startsWith('--')) return [p]
  if (p === 'all') return ['*']
  const first = p.replace(/^-(webkit|moz|ms|o)-/, '').split('-')[0]!
  const f = FAMILY[first] ?? first
  // `grid-gap` and its row and column forms are old names of `gap`
  return first === 'grid' && p.endsWith('gap') ? [f, 'gap'] : [f]
}

/** Every family a run of css text declares, over-counted: a declaration follows `{` or `;`, and so may text that is no declaration. */
export const touched = (css: string): Set<string> => {
  const out = new Set<string>()
  for (const m of css.matchAll(/(?:^|[{;])\s*(-{0,2}[A-Za-z][\w-]*)\s*:/g))
    for (const f of families(m[1]!)) out.add(f)
  return out
}

const meets = (a: Set<string>, b: Set<string>) => {
  if (a.size === 0 || b.size === 0) return false
  if (a.has('*') || b.has('*')) return true
  for (const x of a) if (b.has(x)) return true
  return false
}

/** `f`, each answer kept: a page says the same thing of many classes. */
const kept = <T>(f: (key: string) => T) => {
  const seen = new Map<string, T>()
  return (key: string) => {
    let v = seen.get(key)
    if (v === undefined) seen.set(key, (v = f(key)))
    return v
  }
}

/** Every selector of the list matches the element that carries the class (or that element's pseudo-element), never another element. */
const own = (tmpl: string) => {
  let bare = tmpl.replace(/"[^"]*"|'[^']*'/g, '')
  for (let was = ''; was !== bare;) {
    was = bare
    bare = bare.replace(/\([^()]*\)|\[[^[\]]*\]/g, '')
  }
  const list = bare.split(',')
  return (
    tmpl.split('\0').length === list.length + 1 &&
    list.every(s => /\0[^\s>+~]*$/.test(s))
  )
}

/** Splits the top-level rules of a stylesheet, reading through quoted strings; an at-rule with a block keeps its inner rules apart. */
export function ruleList(css: string): { head: string; body: string }[] {
  const out: { head: string; body: string }[] = []
  let depth = 0
  let start = 0
  let open = 0
  let quote = ''
  for (let i = 0; i < css.length; i++) {
    const ch = css[i]
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = ''
    } else if (ch === '"' || ch === "'") quote = ch
    else if (ch === '{') {
      if (depth++ === 0) open = i
    } else if (ch === '}' && --depth === 0) {
      out.push({ head: css.slice(start, open), body: css.slice(open + 1, i) })
      start = i + 1
    }
  }
  return out
}

/** The css with every dark rule kept to the screen, so that a page prints light: those of the visitor's own setting and those of a scheme button. */
export function darkOnScreen(css: string): string {
  let out = ''
  let held = ''
  const flush = () => {
    if (held) out += `@media screen{${held}}`
    held = ''
  }
  for (const { head, body } of ruleList(css)) {
    if (!head.startsWith('@') && head.includes('.s-scheme-dark')) {
      held += `${head}{${body}}`
      continue
    }
    flush()
    out += /^@media.*prefers-color-scheme: ?dark/.test(head)
      ? `${head.replace('@media', '@media screen and')}{${body}}`
      : /^@(media|supports|container|starting-style)\b/.test(head)
        ? `${head}{${darkOnScreen(body)}}`
        : `${head}{${body}}`
  }
  flush()
  return out
}

/** One rule on its way out. */
type Rule = {
  /** The at-rules round it, outermost first, a line each. */
  at: string
  /** The selector, or the whole text where there is no `body`, with the class written `\0`. */
  tmpl: string
  body?: string
  classes: Set<string>
  /** The nodes that carry the classes, once something asks. */
  nodes?: Set<string>
  own: boolean
  /** A rule equal but for its class may join it. */
  share: boolean
  fam: Set<string>
}

const named = (css: string, cls: string) => css.split('\0').join(cls)
/** Text written as it is. */
const asIs = (at: string, text: string): Rule => ({
  at,
  tmpl: text,
  classes: new Set(['']),
  own: false,
  share: false,
  fam: touched(text),
})

/**
 * The rules of a class's text, its selector written `.\0`. Only a rule on the class's own element can be shared; a selector with `:has`,
 * a body or an at-rule that names the class and any at-rule but the conditions and `@starting-style` stay as they are.
 */
function read(
  css: string,
  owns: typeof own,
  touches: typeof touched,
  at = '',
): Rule[] {
  const rules = ruleList(css)
  // not all rules (a statement, a comment): one piece
  if (
    rules.reduce((n, r) => n + r.head.length + r.body.length + 2, 0) !==
    css.length
  )
    return [asIs(at, css)]
  return rules.flatMap(({ head, body }) => {
    if (
      /^@(media|supports|container|starting-style)\b/.test(head) &&
      !head.includes('\0')
    )
      return read(body, owns, touches, at ? `${at}\n${head}` : head)
    const text = `${head}{${body}}`
    // it declares no element's property, and its name says its body, so it is written once
    if (head.startsWith('@position-try '))
      return [{ ...asIs(at, ''), tmpl: text, share: true }]
    if (head.startsWith('@') || /[{}\0]/.test(body)) return [asIs(at, text)]
    const isOwn = !head.includes(':has(') && owns(head)
    return [
      {
        at,
        tmpl: head,
        body,
        classes: new Set<string>(),
        own: isOwn,
        share: isOwn,
        fam: touches(body),
      },
    ]
  })
}

/** The rules as css: neighbours under the same at-rules are in one block. */
function write(rules: (Rule | undefined)[]): string {
  const css: string[] = []
  let at = ''
  let open: string[] = []
  for (const r of rules) {
    if (!r) continue
    const each = [...r.classes].map(c => named(r.tmpl, c))
    if (r.at !== at) {
      const now = r.at ? r.at.split('\n') : []
      let same = 0
      while (same < open.length && open[same] === now[same]) same++
      css.push('}'.repeat(open.length - same))
      for (const a of now.slice(same)) css.push(a, '{')
      at = r.at
      open = now
    }
    if (r.body === undefined) css.push(...new Set(each))
    else css.push(each.join(','), '{', r.body, '}')
  }
  css.push('}'.repeat(open.length))
  return css.join('')
}

/** The rules and nodes one move may look at, or the time grows with the square of the page; a rule that would need more stays where it is, which is always right. */
const MAX_STEPS = 2000

/**
 * Writes the items, with a rule whose selector differs from an earlier one's only by its class, and whose body and at-rules are the
 * same, joined to that earlier rule as one selector list: at the earlier one's place, or else at its own. The rule that moves passes
 * what is written between only where nothing there can change a value it sets: text that declares none of its properties, or a rule
 * of a class that never shares an element with it, both matching their own class's element. The selectors of one list differ only by a
 * class name, so a browser keeps or drops them together. `nodes` gives the nodes a class is on: two classes
 * with none in common are never on one element; without it any may be.
 */
export function shareRules(
  items: RuleItem[],
  nodes?: (cls: string) => Iterable<string>,
): string {
  if (!sharing.on)
    return items
      .map(i => {
        if (typeof i === 'string') return i
        if ('write' in i) return i.write(i.classes)
        const rule = `${named(i.tmpl, i.cls)}{${i.body}}`
        return (i.at ?? []).reduceRight((css, a) => `${a}{${css}}`, rule)
      })
      .join('')
  const out: (Rule | undefined)[] = []
  const places = new Map<string, number>()
  const on = (r: Rule, classes: Iterable<string>) => {
    const set = (r.nodes ??= new Set())
    for (const c of classes) for (const n of nodes!(c)) set.add(n)
    return set
  }
  let steps = 0
  const apart = (a: Rule, b: Rule) => {
    if (!nodes) return false
    const x = a.nodes ?? on(a, a.classes)
    const y = b.nodes ?? on(b, b.classes)
    const [few, many] = x.size < y.size ? [x, y] : [y, x]
    steps += few.size
    if (steps > MAX_STEPS) return false
    for (const n of few) if (many.has(n)) return false
    return true
  }
  const join = (was: Rule, r: Rule) => {
    for (const c of r.classes) was.classes.add(c)
    if (was.nodes) on(was, r.classes)
  }
  // `r` can pass everything written after `place`; from the end, where its own class's rules are
  const clear = (place: number, r: Rule) => {
    steps = out.length - 1 - place
    if (steps > MAX_STEPS) return false
    for (let i = out.length - 1; i > place; i--) {
      const o = out[i]
      if (o && meets(o.fam, r.fam) && !(r.own && o.own && apart(o, r)))
        return false
    }
    return true
  }
  const put = (r: Rule) => {
    const key = r.share ? `${r.at}{${r.tmpl}{${r.body}` : ''
    const place = places.get(key)
    const was = place === undefined ? undefined : out[place]
    if (was) {
      if (r.body === undefined) return
      if (clear(place!, r)) {
        join(was, r)
        return
      }
      if (clear(place!, was)) {
        out[place!] = undefined
        join(was, r)
        r = was
      }
    }
    if (key) places.set(key, out.length)
    out.push(r)
  }
  const [owns, touches] = [kept(own), kept(touched)]
  const reads = kept(css => read(css, owns, touches))
  for (const it of items)
    if (typeof it === 'string') {
      if (it) put(asIs('', it))
    } else if ('write' in it) {
      // only the class's selector is taken out: a name made from the class (a counter, keyframes) stays, so two such rules never share
      const css = it
        .write([it.classes[0]!])
        .replace(new RegExp(`\\.${it.classes[0]}(?![\\w-])`, 'g'), '.\0')
      for (const r of reads(css)) put({ ...r, classes: new Set(it.classes) })
    } else
      put({
        at: (it.at ?? []).join('\n'),
        tmpl: it.tmpl,
        body: it.body,
        classes: new Set([it.cls]),
        own: owns(it.tmpl),
        share: true,
        fam: touches(it.body),
      })
  return write(out)
}
