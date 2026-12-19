/**
 * One layer's rules, in their write order: a class's own rule (`tmpl` is its selector with the class written `\0`), or any other text.
 */
export type RuleItem = { cls: string; tmpl: string; body: string } | string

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

/** The selector matches the element that carries the class (or that element's pseudo-element), never another element. */
const own = (tmpl: string) => {
  const at = tmpl.indexOf('\0')
  if (at < 0 || tmpl.indexOf('\0', at + 1) >= 0) return false
  let rest = tmpl.slice(at + 1).replace(/"[^"]*"|'[^']*'/g, '')
  for (let was = ''; was !== rest;) {
    was = rest
    rest = rest.replace(/\([^()]*\)|\[[^[\]]*\]/g, '')
  }
  return !/[\s>+~,]/.test(rest)
}

type Head = {
  at: number
  tmpl: string
  own: boolean
  classes: string[]
  body: string
  fam: Set<string>
}

/**
 * Writes the items, with a class rule whose selector differs from an earlier one's only by its class and whose body is the same
 * joined to that earlier rule as one selector list. The rule moves up past what is written between only where nothing there can
 * change a value it sets: text that declares none of its properties, or a rule of a class that `apart` says never shares an element
 * with it, both matching their own class's element. The selectors of one list differ only by a class name, so a browser keeps or
 * drops them together.
 */
export function shareRules(
  items: RuleItem[],
  apart: (a: string, b: string) => boolean = () => false,
): string {
  if (!sharing.on)
    return items
      .map(i =>
        typeof i === 'string'
          ? i
          : `${i.tmpl.split('\0').join(i.cls)}{${i.body}}`,
      )
      .join('')
  const out: (Head | { css: string; fam: Set<string> })[] = []
  const heads = new Map<string, Head>()
  // nothing written between `h` and the end can change a value the rule of class `cls` sets
  const clear = (h: Head, cls: string, ownRule: boolean, fam: Set<string>) => {
    for (let i = h.at + 1; i < out.length; i++) {
      const o = out[i]!
      if (!meets(o.fam, fam)) continue
      if (
        !('tmpl' in o) ||
        !ownRule ||
        !o.own ||
        !o.classes.every(c => apart(c, cls))
      )
        return false
    }
    return true
  }
  for (const it of items) {
    if (typeof it === 'string') {
      if (it) out.push({ css: it, fam: touched(it) })
      continue
    }
    const key = `${it.tmpl}{${it.body}}`
    const fam = touched(it.body)
    const isOwn = own(it.tmpl)
    const h = heads.get(key)
    if (h && clear(h, it.cls, isOwn, fam)) {
      h.classes.push(it.cls)
      continue
    }
    const head = {
      at: out.length,
      tmpl: it.tmpl,
      own: isOwn,
      classes: [it.cls],
      body: it.body,
      fam,
    }
    heads.set(key, head)
    out.push(head)
  }
  return out
    .map(o =>
      'tmpl' in o
        ? `${o.classes.map(c => o.tmpl.split('\0').join(c)).join(',')}{${o.body}}`
        : o.css,
    )
    .join('')
}
