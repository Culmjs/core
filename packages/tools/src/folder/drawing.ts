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
const FUNCTIONS = words(`url rgb rgba hsl hsla oklch oklab lab lch translate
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

/** What keeps an attribute's value from being one that only draws, or undefined. A backslash and a character reference could spell a function another way. */
const badValue = (v: string) => {
  if (/[\\\x00-\x08\x0b\x0c\x0e-\x1f]|&#/.test(v)) return true
  for (const [, name] of v.matchAll(/([\w-]*)\s*\(/g))
    if (!FUNCTIONS.has(name!)) return true
  return v.replace(/url\(\s*#[\w.-]+\s*\)/g, '').includes('url(')
}

/**
 * An SVG file written again from its tokens, as `siteIcon` does for an icon but with colours, words, gradients and filters. A file under
 * assets/ can be opened by itself, where a script or a handler would run, so only the elements and attributes above pass, and an address
 * is one inside the file. Comments and the XML line are dropped. `bad` names the first thing refused.
 */
export function drawing(text: string): { svg: string } | { bad: string } {
  let rest = text.replace(/^\uFEFF/, '').trim()
  rest = rest.replace(/^<\?xml\s[^>]*\?>/, '')
  const open: string[] = []
  let svg = ''
  let done = false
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
      if (open.length) svg += words.replace(STRAY, '&amp;')
      continue
    }
    const close = CLOSE.exec(rest)
    if (close) {
      if (open.pop() !== close[1]) return { bad: `a stray </${close[1]}>` }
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
    if (!self) open.push(tag!)
    else done ||= !open.length
    rest = rest.slice(whole!.length)
  }
  if (open.length) return { bad: `<${open.at(-1)}> with no end` }
  return done ? { svg: `${svg}\n` } : { bad: 'no <svg>' }
}
