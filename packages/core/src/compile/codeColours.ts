import type { Color, Look, Node, Run, SiteStyles } from '../document/index.ts'
import { isObj } from '../document/rules.ts'
import { walk } from '../document/tree.ts'
import {
  codeLanguage,
  type CodeLanguage,
  type CodePart,
} from '../document/codeLanguages.ts'
import {
  contrast,
  darkOf,
  lineOf,
  luminance,
  mix,
  mutedOf,
  siteColors,
} from '../style/colors.ts'

const words = (s: string) => new Set(s.split(' '))
const C_STRING = `"(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'`
const C_COMMENT = `//[^\\n]*|/\\*[^]*?(?:\\*/|$)`
const NUMBER = `(?<![\\w$])\\d[\\w.]*`
const WORD = `[\\p{L}_$@][\\p{L}\\p{N}_$]*`

/**
 * A language as one pattern with a group for each part it has. A `word` is a keyword when the language has it as one, and a name
 * where a bracket follows. An escape outside a string is passed over as a pair, so a quote after a backslash never starts one:
 * without that a text of `\"` alone would be read to its end from every quote. What looks back looks a bounded way back.
 */
const lang = (
  parts: Partial<Record<CodePart | 'word', string>>,
  keys = '',
) => ({
  re: new RegExp(
    [...Object.entries(parts).map(([k, v]) => `(?<${k}>${v})`), '\\\\[^]'].join(
      '|',
    ),
    'gmu',
  ),
  keys: words(keys),
})
const c = (keys: string, string = C_STRING) =>
  lang(
    { comment: C_COMMENT, string, number: NUMBER, word: WORD },
    keys +
      ' true false null if else for while do switch case default break continue return',
  )

const LANGS: Record<Exclude<CodeLanguage, 'html'>, ReturnType<typeof lang>> = {
  js: c(
    'const let var function class extends implements interface type enum new delete typeof instanceof in of import export from as async await yield throw try catch finally this super static get set public private protected readonly void undefined declare namespace satisfies',
    `${C_STRING}|\`(?:\\\\[^]|[^\`\\\\])*\``,
  ),
  json: lang({
    comment: C_COMMENT,
    name: `"(?:\\\\.|[^"\\\\\\n])*"(?=\\s*:)`,
    string: `"(?:\\\\.|[^"\\\\\\n])*"`,
    number: `-?\\b\\d[\\d.eE+-]*`,
    keyword: '\\b(?:true|false|null)\\b',
  }),
  css: lang({
    comment: '/\\*[^]*?(?:\\*/|$)',
    string: C_STRING,
    keyword: '@[\\w-]+|![\\w-]+',
    // a hex colour, or a number with its unit; not one inside a word
    number: `(?<![\\w-])(?:#[\\da-fA-F]{3,8}\\b|-?\\d[\\w.%]*)`,
    name: `(?<![\\w-])[\\w-]+(?=\\s*:[^:\\w])|--[\\w-]+`,
  }),
  sh: lang(
    {
      comment: '(?<!\\S)#[^\\n]*',
      string: `"(?:\\\\[^]|[^"\\\\])*"|'[^']*'`,
      name: '\\$(?:\\{[^}\\n]{0,99}\\}|\\w+|[@#?*!$-])',
      // the first word of a line is its command
      word: '(?<=^[ \\t]{0,40}(?:\\$ )?)[\\w./-]+|[\\w-]+',
    },
    'if then else elif fi for do done while until case esac in function return export local set',
  ),
  py: lang(
    {
      comment: '#[^\\n]*',
      string: `"""[^]*?(?:"""|$(?![^]))|'''[^]*?(?:'''|$(?![^]))|${C_STRING}`,
      number: NUMBER,
      word: WORD,
    },
    'def class return if elif else for while in not and or is import from as with try except finally raise pass break continue lambda yield async await global nonlocal del assert None True False match case self',
  ),
  go: c(
    'package import func var const type struct interface map chan go defer select range fallthrough goto nil iota',
    `${C_STRING}|\`[^\`]*\``,
  ),
  rust: c(
    'fn let mut const static struct enum impl trait pub use mod crate self Self super match loop in as ref move where async await dyn unsafe type extern',
    // a character, not a lifetime
    `"(?:\\\\[^]|[^"\\\\])*"|'(?:\\\\[^'\\n]+|[^'\\\\\\n])'`,
  ),
  java: c(
    'package import class interface enum record extends implements new public private protected static final abstract void int long double float boolean char byte short var this super throw throws try catch finally instanceof synchronized',
  ),
  sql: lang(
    {
      comment: '--[^\\n]*|/\\*[^]*?(?:\\*/|$)',
      string: `'(?:''|[^'])*'`,
      number: NUMBER,
      word: WORD,
    },
    'select from where and or not in is null as join left right inner outer full cross on group by order having limit offset insert into values update set delete create alter drop table view index primary key foreign references unique default constraint if exists distinct union all case when then else end asc desc with returning like between true false begin commit rollback',
  ),
  yaml: lang({
    comment: '(?<!\\S)#[^\\n]*',
    // a key at the start of its line, and nothing after a colon: an address has one too
    name: `(?<=^[ \\t]{0,40}(?:- {1,4}){0,4})(?:"[^"\\n]*"|'[^'\\n]*'|[^\\s"'#:-][^\\n\\r\\u2028\\u2029:#]*)(?=:(?:\\s|$))`,
    string: `"(?:\\\\.|[^"\\\\\\n])*"|(?<!\\S)'[^'\\n]*'`,
    keyword: '(?<=[:-] {1,4})(?:true|false|null|yes|no)(?=\\s|$)',
    number: '(?<=[:-] {1,4})-?\\d[\\d.]*(?=\\s|$)',
  }),
  diff: lang({
    comment: '^(?:diff|index|---|\\+\\+\\+)[^\\n]*',
    name: '^@@[^\\n]*',
    string: '^\\+[^\\n]*',
    keyword: '^-[^\\n]*',
  }),
}
const HTML = lang({
  comment: '<!--[^]*?(?:-->|$(?![^]))',
  keyword: '</?[\\w:-]+|<!\\w+',
})
const TAG = lang({
  string: `"[^"]*"|'[^']*'`,
  // from its first letter only: a long name with no value would be read again from each letter
  name: '(?<![^\\s"\'<>/=])[^\\s"\'<>/=]+(?=\\s*=)',
  keyword: '/?>',
})

type Piece = [text: string, part?: CodePart]

/** `code` in pieces, each with the part of the language it is; the texts together are `code`, letter for letter. */
export function codePieces(code: string, language: CodeLanguage): Piece[] {
  const out: Piece[] = []
  const add = (text: string, part?: CodePart) => {
    const last = out.at(-1)
    if (!text) return
    // two pieces of one part, and the spaces between them, are one: each piece is an element
    if (last && last[1] === part) last[0] += text
    else out.push([text, part])
  }
  let at = 0
  let l = language === 'html' ? HTML : LANGS[language]
  for (;;) {
    l.re.lastIndex = at
    const m = l.re.exec(code)
    if (!m) break
    add(code.slice(at, m.index))
    at = m.index + m[0].length
    const [group] = Object.entries(m.groups ?? {}).find(g => g[1]) ?? []
    const word = group === 'word' || (language === 'sh' && group === 'keyword')
    add(
      m[0],
      !word
        ? (group as CodePart | undefined)
        : l.keys.has(language === 'sql' ? m[0].toLowerCase() : m[0])
          ? 'keyword'
          : code[at] === '(' || (language === 'sh' && startsLine(code, m.index))
            ? 'name'
            : undefined,
    )
    if (l === HTML && group === 'keyword') l = TAG
    else if (l === TAG && group === 'keyword') l = HTML
  }
  add(code.slice(at))
  return out
}
const startsLine = (code: string, i: number) =>
  /(?:^|\n)[ \t]*(?:\$ )?$/.test(code.slice(Math.max(0, i - 40), i))

/** The two default sets: the first for a light ground, the second for a dark one. */
export const CODE_SETS: Record<CodePart, `#${string}`>[] = [
  {
    comment: '#59616e',
    string: '#1a6334',
    keyword: '#8a2482',
    number: '#8f3f0a',
    name: '#1b4fa8',
  },
  {
    comment: '#a4adba',
    string: '#9ad9a6',
    keyword: '#eeabe6',
    number: '#f3b68a',
    name: '#a3c8ff',
  },
]

type Theme = 'light' | 'dark'
const hex6 = /^#[\da-f]{6}$/i
/** A block's ground as a hex, over the ground it stands on; undefined where the build cannot know it. */
function groundOf(
  c: Color,
  under: string | undefined,
  look: Look,
  styles: SiteStyles,
  theme: Theme,
): string | undefined {
  const own = siteColors(look)[theme]
  const site = (id: string) => {
    const s = styles.colors.find(x => x.id === id)
    return (
      s &&
      (theme === 'light' ? s.value : (s.darkValue ?? darkOf(look, s.value)))
    )
  }
  const over = (hex: string | undefined, alpha = 1) => {
    if (!hex) return undefined
    const a = alpha * (hex.length > 7 ? parseInt(hex.slice(7), 16) / 255 : 1)
    if (a === 1) return hex.slice(0, 7)
    return under && mix(under, hex.slice(0, 7), a)
  }
  if (typeof c === 'object') {
    if ('mix' in c) {
      const [a, b] = [site(c.mix[0].style), site(c.mix[1].style)]
      return a && b && over(mix(a, b, c.mix[2] / 100))
    }
    return over(site(c.style), 'alpha' in c ? c.alpha : 1)
  }
  const accent = look.accent ?? own.brand
  const named: Record<string, () => string> = {
    brand: () => own.brand,
    ink: () => own.ink,
    bg: () => own.bg,
    muted: () => mutedOf(own as Look),
    line: () => lineOf(own as Look),
    accent: () => accent,
    accentSoft: () => mix(own.bg, accent, 0.12),
    deep: () => (luminance(own.ink) < luminance(own.bg) ? own.ink : own.bg),
    'on-deep': () =>
      luminance(own.ink) < luminance(own.bg) ? own.bg : own.ink,
    'on-accent': () => own.bg,
  }
  return Object.hasOwn(named, c) ? named[c]!() : over(c)
}

/**
 * Colours the code texts that name a `language`, as runs with a light and a dark colour: `styles.code` where the site has a part's
 * colour, else the default set that has 4.5:1 on the ground of the block, in each scheme a visitor can see. Where neither has, or the
 * ground is a picture or a gradient, those parts stay in the colour of the text.
 */
export function colourCode(root: Node, look: Look, styles: SiteStyles): void {
  const bg = siteColors(look)
  // the one scheme there is; a button may turn a fixed one, and so may the code of an island
  let only = look.dark === 'auto' ? undefined : look.dark
  walk(root, w => {
    if (w.kind === 'island' || w.on?.some(t => isObj(t.do) && 'scheme' in t.do))
      only = undefined
  })
  const visit = (w: Node, above: Record<Theme, string | undefined>) => {
    const { base, dark } = w.style ?? {}
    const ground = { ...above }
    for (const t of ['light', 'dark'] as const) {
      const c = (t === 'dark' ? dark?.bg : undefined) ?? base?.bg
      if (
        [base, t === 'dark' ? dark : undefined].some(
          d => d?.bgImage ?? d?.gradient,
        )
      )
        ground[t] = undefined
      else if (c !== undefined)
        ground[t] = groundOf(c, above[t], look, styles, t)
    }
    const language =
      w.kind === 'text' && w.props?.level === 'code'
        ? codeLanguage(w.props.language)
        : undefined
    if (language) paint(w, language, ground)
    for (const x of w.children ?? []) visit(x, ground)
  }
  const paint = (
    w: Node,
    language: CodeLanguage,
    ground: Record<Theme, string | undefined>,
  ) => {
    const runs = (w.props!.runs ?? []) as Run[]
    // a mistake here has its own sentence (validate/tree.ts)
    if (
      !Array.isArray(runs) ||
      runs.some(r => !isObj(r) || r.style || r.dark || r.bind)
    )
      return
    const set = (t: Theme) =>
      CODE_SETS.find(
        s =>
          ground[t] !== undefined &&
          hex6.test(ground[t]) &&
          Object.values(s).every(x => contrast(x, ground[t]!) >= 4.5),
      )
    const seen = only && set(only)
    const [light, dark] = [set('light') ?? seen, set('dark') ?? seen]
    const run = ([text, part]: Piece): Run => {
      const own = part && styles.code?.[part]
      if (own) return { text, style: { color: own } }
      return part && light && dark && (!only || seen)
        ? {
            text,
            style: { color: light[part] },
            ...(dark === light ? {} : { dark: dark[part] }),
          }
        : { text }
    }
    w.props = {
      ...w.props,
      runs: codePieces(
        runs.map(r => (r.br ? '\n' : (r.text ?? ''))).join(''),
        language,
      ).map(run),
    }
  }
  visit(root, { light: bg.light.bg, dark: bg.dark.bg })
}
