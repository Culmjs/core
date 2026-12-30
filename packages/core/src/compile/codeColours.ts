import type { Color, Look, Node, Run, SiteStyles } from '../document/index.ts'
import { isObj } from '../document/rules.ts'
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
/** The end of the text: `$` alone is the end of a line. What is not closed is read to it, once. */
const END = '$(?![^])'
const BLOCK_COMMENT = `/\\*[^]*?(?:\\*/|${END})`
const C_COMMENT = `//[^\\n]*|${BLOCK_COMMENT}`
const TRIPLE = `"""[^]*?(?:"""|${END})`
const START = '(?<=^[ \\t]{0,40})'
/** A line of the C preprocessor starts with one, and a compiler condition of Swift and C#. */
const DIRECTIVE = `${START}#[ \\t]{0,9}[a-z]+`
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
const c = (
  keys: string,
  string = C_STRING,
  more: Partial<Record<CodePart, string>> = {},
) =>
  lang(
    { comment: C_COMMENT, string, number: NUMBER, word: WORD, ...more },
    keys +
      ' true false null if else for while do switch case default break continue return',
  )

const CSS = {
  comment: BLOCK_COMMENT,
  string: C_STRING,
  keyword: '@[\\w-]+|![\\w-]+',
  // a hex colour, or a number with its unit; not one inside a word
  number: `(?<![\\w-])(?:#[\\da-fA-F]{3,8}\\b|-?\\d[\\w.%]*)`,
  name: `(?<![\\w-])[\\w-]+(?=\\s*:[^:\\w])|--[\\w-]+`,
}
const C_KEYS =
  'auto char const double enum extern float goto inline int long register short signed sizeof static struct typedef union unsigned void volatile bool'
const C_INCLUDE = `(?<=#[ \\t]{0,9}include[ \\t]{0,9})<[^<>\\n]*>`
const MATRICES =
  'mat2x2 mat2x3 mat2x4 mat3x2 mat3x3 mat3x4 mat4x2 mat4x3 mat4x4'.split(' ')
const GLSL_RESOURCES =
  '1D 2D 3D Cube 2DRect 1DArray 2DArray CubeArray Buffer 2DMS 2DMSArray'
    .split(' ')
    .map(
      s =>
        `sampler${s} isampler${s} usampler${s} image${s} iimage${s} uimage${s}`,
    )
    .join(' ')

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
  css: lang(CSS),
  scss: lang({
    ...CSS,
    // not the address in `url(https://…)` or `url(//…)`
    comment: `${CSS.comment}|(?<![:(])//[^\\n]*`,
    name: `[$%][\\w-]+|${CSS.name}`,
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
  kotlin: c(
    'package import class interface object data sealed enum companion fun val var when is in as by throw try catch finally this super override open abstract final private protected public internal lateinit suspend inline operator infix typealias constructor init out reified vararg const',
    `${TRIPLE}|${C_STRING}`,
  ),
  swift: c(
    'import class struct enum protocol extension func let var guard in is as throw throws try catch defer repeat where self Self super init deinit nil static private fileprivate internal public open override final mutating lazy weak unowned some any async await actor associatedtype typealias subscript inout rethrows fallthrough',
    `${TRIPLE}|${C_STRING}`,
    { keyword: DIRECTIVE },
  ),
  c: c(`${C_KEYS} restrict NULL`, `${C_INCLUDE}|${C_STRING}`, {
    keyword: DIRECTIVE,
  }),
  cpp: c(
    `${C_KEYS} class public private protected virtual override final namespace using template typename new delete this throw try catch noexcept constexpr consteval constinit concept requires nullptr operator friend explicit mutable decltype static_cast dynamic_cast const_cast reinterpret_cast static_assert co_await co_return co_yield`,
    // shortcut: a raw string with no word of its own before the bracket; one with it is read as a plain string
    `${C_INCLUDE}|R"\\([^]*?(?:\\)"|${END})|${C_STRING}`,
    // 1'000'000 is one number
    { keyword: DIRECTIVE, number: `(?<![\\w$])\\d(?:'?[\\w.])*` },
  ),
  csharp: c(
    'using namespace class struct interface enum record delegate event new public private protected internal static readonly const abstract sealed virtual override partial void bool byte char decimal double float int long object short string uint ulong var dynamic this base throw try catch finally lock foreach in is as out ref params typeof nameof sizeof get set init value async await yield where when with required unsafe checked unchecked operator implicit explicit',
    // a raw string ends at as many quotes as it starts with
    `(?<quotes>"{3,})[^]*?(?:\\k<quotes>|${END})|(?:\\$?@|@\\$)"(?:""|[^"])*(?:"|${END})|${C_STRING}`,
    { keyword: DIRECTIVE },
  ),
  glsl: c(
    'const in out inout uniform buffer shared attribute varying layout centroid flat smooth noperspective patch sample invariant precise subroutine coherent volatile restrict readonly writeonly precision highp mediump lowp discard struct void bool int uint float double atomic_uint ' +
      'vec2 vec3 vec4 ivec2 ivec3 ivec4 uvec2 uvec3 uvec4 bvec2 bvec3 bvec4 dvec2 dvec3 dvec4 mat2 mat3 mat4 dmat2 dmat3 dmat4 ' +
      MATRICES.map(m => `${m} d${m}`).join(' ') +
      ' sampler1DShadow sampler2DShadow samplerCubeShadow sampler2DRectShadow sampler1DArrayShadow sampler2DArrayShadow samplerCubeArrayShadow ' +
      GLSL_RESOURCES,
    C_STRING,
    { keyword: DIRECTIVE },
  ),
  wgsl: c(
    'alias const const_assert continuing diagnostic discard enable fn let loop override requires struct var ' +
      '@align @binding @blend_src @builtin @compute @diagnostic @fragment @group @id @interpolate @invariant @location @must_use @size @vertex @workgroup_size ' +
      'function private workgroup uniform storage read write read_write array atomic ptr bool f16 f32 i32 u32 ' +
      'sampler sampler_comparison texture_1d texture_2d texture_2d_array texture_3d texture_cube texture_cube_array texture_multisampled_2d texture_depth_2d texture_depth_2d_array texture_depth_cube texture_depth_cube_array texture_depth_multisampled_2d texture_storage_1d texture_storage_2d texture_storage_2d_array texture_storage_3d texture_external ' +
      'vec2 vec3 vec4 vec2f vec3f vec4f vec2h vec3h vec4h vec2i vec3i vec4i vec2u vec3u vec4u ' +
      MATRICES.map(m => `${m} ${m}f ${m}h`).join(' '),
  ),
  php: c(
    'namespace use class interface trait enum extends implements function fn new public private protected static final abstract readonly const echo print global foreach as elseif endif endforeach endfor endwhile match try catch finally throw instanceof insteadof isset unset empty require require_once include include_once int float string bool array void mixed self parent and or xor yield from declare clone exit die',
    C_STRING,
    {
      // #[ starts an attribute
      comment: `${C_COMMENT}|#(?!\\[)[^\\n]*`,
      keyword: '<\\?(?:php\\b|=)?|\\?>',
    },
  ),
  ruby: lang(
    {
      comment: `(?<!\\S)#[^\\n]*|^=begin\\b[^]*?(?:^=end\\b|${END})`,
      string: `${C_STRING}|(?<![\\w:]):[a-zA-Z_]\\w*`,
      number: NUMBER,
      word: `${WORD}[?!]?`,
    },
    'def end class module if elsif else unless case when then while until for do in begin rescue ensure raise return yield self super nil true false and or not break next redo retry alias undef defined? lambda proc require require_relative include extend attr_accessor attr_reader attr_writer private protected public',
  ),
  graphql: lang(
    {
      comment: '#[^\\n]*',
      string: `${TRIPLE}|"(?:\\\\.|[^"\\\\\\n])*"`,
      number: `-?${NUMBER}`,
      name: `\\$\\w+|@\\w+|\\b[a-zA-Z_]\\w*(?=\\s{0,40}:)`,
      word: WORD,
    },
    'query mutation subscription fragment on type interface union enum input scalar directive extend schema implements repeatable true false null',
  ),
  sql: lang(
    {
      comment: `--[^\\n]*|${BLOCK_COMMENT}`,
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
  toml: lang({
    comment: '#[^\\n]*',
    // the name of a table; a list of numbers has commas
    keyword: `${START}\\[\\[?[\\w."' -]+\\]\\]?(?=[ \\t]{0,40}(?:#|$))|\\b(?:true|false|inf|nan)\\b(?!-?\\w|[ \\t]{0,40}=)`,
    name: `(?<=(?:^|[{,])[ \\t]{0,40})(?:[\\w.-]+|"[^"\\n]*"|'[^'\\n]*')(?=[ \\t]{0,40}=)`,
    string: `${TRIPLE}|'''[^]*?(?:'''|${END})|"(?:\\\\.|[^"\\\\\\n])*"|'[^'\\n]*'`,
    // a date and a time too
    number: `(?<![\\w$.-])[+-]?\\d[\\w.:+-]*`,
  }),
  hcl: lang(
    {
      comment: `#[^\\n]*|${C_COMMENT}`,
      string: `"(?:\\\\.|[^"\\\\\\n])*"`,
      number: NUMBER,
      name: `(?<![\\w-])[a-zA-Z_][\\w-]*(?=[ \\t]{0,40}=(?![=>]))`,
      word: '[\\p{L}_][\\p{L}\\p{N}_-]*',
    },
    'resource data variable output module provider terraform locals moved import for in if else endif endfor true false null',
  ),
  dockerfile: lang({
    comment: `${START}#[^\\n]*`,
    string: C_STRING,
    keyword: `${START}(?:ADD|ARG|CMD|COPY|ENTRYPOINT|ENV|EXPOSE|FROM|HEALTHCHECK|LABEL|MAINTAINER|ONBUILD|RUN|SHELL|STOPSIGNAL|USER|VOLUME|WORKDIR)(?=\\s|$)|(?<=\\s)AS(?=\\s)`,
    name: '\\$(?:\\{[^}\\n]{0,99}\\}|\\w+)|(?<!\\S)--[a-z][\\w-]*',
    number: '(?<!\\S)\\d+(?!\\S)',
  }),
  http: lang({
    comment: '^#[^\\n]*',
    keyword:
      '^(?:GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS|CONNECT|TRACE)(?= )|\\bHTTP/\\d(?:\\.\\d)?',
    name: '^[\\w-]+(?=:[ \\t])',
    string: `"(?:\\\\.|[^"\\\\\\n])*"`,
    // the status, or the whole value of a header or a key
    number: '(?<=(?:HTTP/[\\d.]{1,3}|:) {1,4})\\d+(?=[\\s,}]|$)',
  }),
  md: lang({
    comment: `<!--[^]*?(?:-->|${END})`,
    // a fence ends at a line of as many marks as it starts with, or more, and nothing else
    string: `${START}(?<fence>\`{3,}|~{3,})[^]*?(?:\\n[ \\t]{0,40}\\k<fence>[\`~]*[ \\t]*$|${END})|\`[^\`\\n]+\``,
    keyword: `^#{1,6}[ \\t][^\\n]*|${START}(?:[*+>-]|\\d{1,9}[.)])(?=[ \\t])`,
    name: '!?\\[[^\\[\\]\\n]*\\]\\([^()\\n]*\\)',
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
export function colourCode(
  root: Node,
  look: Look,
  styles: SiteStyles,
  /** Something on the page may change the scheme of the site (`schemeTurns`). */
  turns?: boolean,
): void {
  const bg = siteColors(look)
  // the one scheme there is
  const only = look.dark === 'auto' || turns ? undefined : look.dark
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
