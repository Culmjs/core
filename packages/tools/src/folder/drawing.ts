const words = (s: string) => new Set(s.split(/\s+/))
const ELEMENTS = words(`svg g defs symbol use title desc path circle ellipse
  rect line polyline polygon text tspan textPath linearGradient radialGradient
  stop clipPath mask pattern marker filter feBlend feColorMatrix
  feComponentTransfer feFuncR feFuncG feFuncB feFuncA feComposite
  feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight
  feDropShadow feFlood feGaussianBlur feMerge feMergeNode feMorphology feOffset
  fePointLight feSpecularLighting feSpotLight feTile feTurbulence`)
const ATTRS = words(`id class role aria-label aria-labelledby aria-describedby
  aria-hidden lang version viewBox preserveAspectRatio x y x1 y1 x2 y2 cx cy r
  rx ry fx fy fr dx dy width height d points pathLength transform
  transform-origin rotate textLength lengthAdjust startOffset method spacing
  side fill fill-opacity fill-rule stroke stroke-width stroke-linecap
  stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset
  stroke-opacity opacity color display visibility overflow paint-order
  vector-effect shape-rendering text-rendering color-interpolation
  color-interpolation-filters mix-blend-mode isolation clip-path clip-rule mask
  mask-type filter marker-start marker-mid marker-end font-family font-size
  font-weight font-style font-variant font-stretch letter-spacing word-spacing
  text-anchor text-decoration dominant-baseline alignment-baseline
  baseline-shift direction unicode-bidi writing-mode offset stop-color
  stop-opacity gradientUnits gradientTransform spreadMethod patternUnits
  patternContentUnits patternTransform clipPathUnits maskUnits maskContentUnits
  filterUnits primitiveUnits markerUnits markerWidth markerHeight refX refY
  orient in in2 result mode type values tableValues slope intercept amplitude
  exponent operator k1 k2 k3 k4 order kernelMatrix divisor bias targetX targetY
  edgeMode preserveAlpha surfaceScale diffuseConstant specularConstant
  specularExponent lighting-color flood-color flood-opacity stdDeviation radius
  scale xChannelSelector yChannelSelector baseFrequency numOctaves seed
  stitchTiles azimuth elevation pointsAtX pointsAtY pointsAtZ
  limitingConeAngle z xml:space`)
const FUNCTIONS = words(`url rgb rgba hsl hsla oklch oklab lch translate
  translateX translateY scale scaleX scaleY rotate skewX skewY matrix calc`)
const WORDY = words('title desc text tspan textPath')
const SVG_NS = 'http://www.w3.org/2000/svg'
const XLINK_NS = 'http://www.w3.org/1999/xlink'
const OPEN =
  /^<([A-Za-z][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/
const CLOSE = /^<\/([A-Za-z][\w:.-]*)\s*>/
const ATTR = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
/** A reference the XML reader knows with no document type. */
const STRAY = /&(?!(?:amp|lt|gt|quot|apos|#\d{1,7}|#x[\da-fA-F]{1,6});)/g

/** The characters XML 1.0 has. A browser shows a file with another one, or with a reference to one, as a broken picture. */
const CHAR = '\\t\\n\\r\\x20-\\uD7FF\\uE000-\\uFFFD\\u{10000}-\\u{10FFFF}'
const NOT_XML = new RegExp(`[^${CHAR}]`, 'u')
const notXml = (text: string) => {
  if (NOT_XML.test(text)) return 'a character that XML does not have'
  for (const [ref, hex, dec] of text.matchAll(
    /&#(?:x([\da-fA-F]{1,6})|(\d{1,7}));/g,
  )) {
    const n = hex ? parseInt(hex, 16) : Number(dec)
    if (n > 0x10ffff || NOT_XML.test(String.fromCodePoint(n))) return ref
  }
  return undefined
}

const MAX_DEPTH = 200
/** How long a chain of parts that name each other may be; each link takes a few calls of the stack. */
const MAX_CHAIN = 1000
/** What a drawing may come to when each `use` and each pattern, mask, marker or filter is drawn where it is named. */
const MAX_DRAWN = 10_000
/** What takes the paint of the elements around it, wherever it is named from. */
const PAINTED = words('pattern marker mask')
/** Filter steps that only move, mix or recolour pixels. */
const LIGHT = words(`feBlend feColorMatrix feComponentTransfer feComposite
  feFlood feMerge feOffset feTile`)
/** What belongs to another step. */
const PARTS = words(`feFuncR feFuncG feFuncB feFuncA feDistantLight feMergeNode
  fePointLight feSpotLight`)
const BLURS = words('feGaussianBlur feDropShadow')
const numbers = (s = '') => s.match(/\d*\.\d+|\d+/g)?.length ?? 0
/** No fewer than there are: a point has two numbers, but for one of `h` or `v`, and the end of a closed shape has none. */
const pointsOf = (s = '') =>
  numbers(s) / (/[hv]/i.test(s) ? 1 : 2) + (s.match(/z/gi)?.length ?? 0)

/** The largest of the numbers of an attribute; one that is no number counts as the largest there is. */
const most = (s: string | undefined, none: number) =>
  s === undefined
    ? none
    : Math.max(
        ...s
          .trim()
          .split(/[\s,]+/)
          .map(n => (n === '' || isNaN(+n) ? Infinity : +n)),
      )

/** How much larger than written a length may be drawn, in a drawing shown 2,000 px wide. */
const enlargedBy = (text: string) => {
  if (/scale\w*\(|matrix\(|objectBoundingBox|viewBox[^]*viewBox/.test(text))
    return Infinity
  const box = /viewBox\s*=\s*["']\s*[^\s,]+[\s,]+[^\s,]+[\s,]+([\d.]+)/.exec(
    text,
  )
  return box ? 2000 / Number(box[1]) : 1
}

/**
 * What an element counts as. A filter step goes over each pixel of its area: over 2,000 x 2,000 pixels Chrome takes about 0.1 s for a
 * blur of a few pixels, 0.5 s for a wider one or nine octaves of noise, 1.5 s for one over 100 px, 12 s for a wide `feMorphology` and 0.08 s for each number of a kernel. A
 * radius is no bound for `feMorphology`, since a transform makes it larger. A long path counts by its length, and so do words.
 */
const weight = (
  tag: string,
  at: Map<string, string>,
  points: number,
  enlarged: number,
) => {
  if (!tag.startsWith('fe') || PARTS.has(tag)) return 1 + points / LONG
  if (LIGHT.has(tag)) return 50
  if (tag === 'feMorphology') return 4500
  if (tag === 'feConvolveMatrix')
    return 500 + 100 * numbers(at.get('kernelMatrix'))
  if (tag === 'feTurbulence')
    return Math.max(500, 100 * most(at.get('numOctaves'), 1))
  if (!BLURS.has(tag)) return 500
  const wide = (most(at.get('stdDeviation'), 0) || 1) * enlarged
  return wide > 100 ? 1500 : wide > 20 ? 500 : 150
}
/** So many points or letters take as long as one more element. */
const LONG = 100

type Shape = {
  tag: string
  id?: string
  up?: Shape
  kids: Shape[]
  use?: string
  weight: number
  /** The most points it has, each of which may get a marker. */
  points: number
  /** What it names by the attribute that names it. */
  paint: [attr: string, id: string][]
}
type Cost = { n: number; points: number }

/** Why a drawing of a few lines may be too much to draw: a part that names one twice, which names another twice, and so on. */
function tooMuch(root: Shape): string | undefined {
  const byId = new Map<string, Shape>()
  const index = (s: Shape) => {
    if (s.id !== undefined && !byId.has(s.id)) byId.set(s.id, s)
    s.kids.forEach(index)
  }
  index(root)
  const known = new Map<Shape, Cost>()
  const wanted = new Map<Shape, number>()
  const inside = new Set<Shape>()
  const asked = new Set<Shape>()
  let bad: string | undefined
  const itself = (s: Shape) => {
    bad ??= `a part that draws itself${s.id === undefined ? '' : ` (#${s.id.slice(0, 40)})`}`
  }
  // kept finite: without an end, times no points, is no number at all
  const upTo = (n: number) => Math.min(n, MAX_DRAWN + 1)
  /** `n` with the markers and the paint each shape in it takes from `s`. */
  const taking = ({ n, points }: Cost, s: Shape, but?: Shape) => {
    const sum = (of: RegExp) => {
      let all = 0
      for (const [attr, id] of s.paint)
        if (of.test(attr) && byId.get(id) !== but) all += named(id)
      return all
    }
    // markers first: one can be filled with the paint of the shape it is on
    const marked = upTo(n * (1 + sum(/^marker-(?:start|end)$/)))
    const all = upTo(marked + points * sum(/^marker-mid$/))
    return upTo(all * (1 + sum(/^(?:fill|stroke)$/)))
  }
  const named = (id: string): number => {
    const s = byId.get(id)
    if (!s || bad) return 0
    const had = wanted.get(s)
    if (had !== undefined) return had
    if (asked.has(s)) {
      itself(s)
      return 0
    }
    asked.add(s)
    const { points, ...of } = drawn(s)
    // a gradient is a colour, however many stops it has
    let n = /Gradient$/.test(s.tag) ? 1 : of.n
    if (PAINTED.has(s.tag))
      for (let up = s.up; up; up = up.up) n = taking({ n, points }, up, s)
    asked.delete(s)
    wanted.set(s, n)
    return n
  }
  const drawn = (s: Shape): Cost => {
    const had = known.get(s)
    if (had || bad) return had ?? { n: 0, points: 0 }
    if (inside.has(s)) {
      itself(s)
      return { n: 0, points: 0 }
    }
    inside.add(s)
    if (inside.size + asked.size > MAX_CHAIN) {
      bad ??= `references over ${MAX_CHAIN.toLocaleString('en')} deep`
      return { n: 0, points: 0 }
    }
    let { weight: n, points } = s
    const used = s.use === undefined ? undefined : byId.get(s.use)
    for (const k of used ? [used, ...s.kids] : s.kids) {
      const of = drawn(k)
      n += of.n
      points += of.points
    }
    n = taking({ n, points }, s)
    // a mask, a clip path and a filter go over the whole of an element once
    for (const [attr, id] of s.paint)
      if (!/^(?:marker-|fill$|stroke$)/.test(attr))
        n += named(id) + (attr === 'mask' ? 50 : 0)
    inside.delete(s)
    if (!(n <= MAX_DRAWN))
      bad ??= `references and filters that draw as much as ${MAX_DRAWN.toLocaleString('en')} elements`
    const cost = { n: upTo(n), points: Math.min(points, 1e9) }
    known.set(s, cost)
    return cost
  }
  drawn(root)
  return bad
}

/** What keeps an attribute's value from being one that only draws, or undefined. A backslash and a character reference could spell a function another way. */
const badValue = (v: string) => {
  if (/[\\\x00-\x08\x0b\x0c\x0e-\x1f]|&#/.test(v)) return true
  // the word before each bracket; every name that passes is shorter than 12 letters, and a longer look back would be slow on a long value
  for (const before of v.split('(').slice(0, -1))
    if (!FUNCTIONS.has(/[\w-]*$/.exec(before.trimEnd().slice(-12))![0]))
      return true
  return v.replace(/url\(\s*#[\w.-]+\s*\)/g, '').includes('url(')
}

/**
 * An SVG file written again from its tokens, as `siteIcon` does for an icon but with colours, words, gradients and filters. A file under
 * assets/ can be opened by itself, where a script or a handler would run, so only the elements and attributes above pass, and an address
 * is one inside the file. What a browser cannot show, or not in a moment, does not pass either. Comments and the XML line are dropped. `bad` names the first thing refused.
 */
export function drawing(text: string): { svg: string } | { bad: string } {
  let rest = text.replace(/^\uFEFF/, '').trim()
  const stray = notXml(rest)
  if (stray) return { bad: stray }
  rest = rest.replace(/^<\?xml\s[^>]*\?>/, '')
  const enlarged = enlargedBy(rest)
  const open: string[] = []
  let svg = ''
  let done = false
  const top: Shape = { tag: '', kids: [], weight: 0, points: 0, paint: [] }
  const shapes = [top]
  while (rest) {
    if (rest.startsWith('<!--')) {
      const end = rest.indexOf('-->')
      if (end < 0) return { bad: 'a comment that does not end' }
      rest = rest.slice(end + 3)
      continue
    }
    if (!rest.startsWith('<')) {
      const end = rest.indexOf('<')
      const words = end < 0 ? rest : rest.slice(0, end)
      rest = end < 0 ? '' : rest.slice(end)
      if (words.trim() && !WORDY.has(open.at(-1) ?? ''))
        return { bad: 'words outside a <text>' }
      shapes.at(-1)!.weight += words.trim().length / LONG
      if (open.length)
        svg += words.replace(STRAY, '&amp;').replaceAll('>', '&gt;')
      continue
    }
    const close = CLOSE.exec(rest)
    if (close) {
      if (open.pop() !== close[1]) return { bad: `a stray </${close[1]}>` }
      shapes.pop()
      svg += `</${close[1]}>`
      done = !open.length
      rest = rest.slice(close[0].length)
      continue
    }
    const m = OPEN.exec(rest)
    if (!m) {
      const name = /^<[!?]?[\w:.-]*/.exec(rest)![0].slice(0, 40)
      return { bad: `${name}${/^<\w/.test(name) ? '>' : ''}` }
    }
    const [whole, tag, attrs, self] = m as unknown as string[]
    if (!ELEMENTS.has(tag!)) return { bad: `<${tag!.slice(0, 40)}>` }
    if (done || (!open.length && tag !== 'svg'))
      return { bad: `<${tag}> outside the one <svg>` }
    const seen = new Map<string, string>()
    for (const [, k, a, b] of attrs!.matchAll(ATTR)) {
      const v = (a ?? b)!
      const said = `${k!.slice(0, 40)}="${v.slice(0, 40)}"`
      const fine =
        k === 'xmlns'
          ? v === SVG_NS
          : k === 'xmlns:xlink'
            ? v === XLINK_NS
            : k === 'href' || k === 'xlink:href'
              ? /^#[\w.-]+$/.test(v)
              : ATTRS.has(k!) && (k!.startsWith('aria-') || !badValue(v))
      if (!fine) return { bad: said }
      if (seen.has(k!)) return { bad: `${k} twice` }
      seen.set(k!, v)
    }
    const points =
      tag === 'line'
        ? 2
        : pointsOf(seen.get('d')) + pointsOf(seen.get('points'))
    const shape: Shape = {
      tag: tag!,
      up: shapes.at(-1),
      weight: weight(tag!, seen, points, enlarged),
      points,
      id: seen.get('id'),
      kids: [],
      use: (seen.get('href') ?? seen.get('xlink:href'))?.slice(1),
      paint: [...seen].flatMap(([k, v]) =>
        k.startsWith('aria-')
          ? []
          : [...v.matchAll(/url\(\s*#([\w.-]+)/g)].map(
              (m): [string, string] => [k, m[1]!],
            ),
      ),
    }
    shapes.at(-1)!.kids.push(shape)
    // a file served by itself is an SVG only with its namespace
    if (!open.length) {
      seen.delete('xmlns')
      if (!seen.has('xmlns:xlink') && /\sxlink:href\s*=/.test(rest))
        seen.set('xmlns:xlink', XLINK_NS)
      svg += `<svg xmlns="${SVG_NS}"`
    } else svg += `<${tag}`
    for (const [k, v] of seen)
      svg += ` ${k}="${v.replace(STRAY, '&amp;').replaceAll('"', '&quot;')}"`
    svg += self ? '/>' : '>'
    if (!self) {
      if (open.push(tag!) > MAX_DEPTH)
        return { bad: `elements over ${MAX_DEPTH} deep` }
      shapes.push(shape)
    } else done ||= !open.length
    rest = rest.slice(whole!.length)
  }
  if (open.length) return { bad: `<${open.at(-1)}> with no end` }
  if (!done) return { bad: 'no <svg>' }
  const much = tooMuch(top)
  return much ? { bad: much } : { svg: `${svg}\n` }
}
