import { whenDecls } from '../document/layers.ts'
import {
  emptySite,
  walk,
  type FontRef,
  type Look,
  type Node,
  type Problem,
  type SiteDocument,
  type ShapeGeometry,
  type SiteStyles,
} from '../document/index.ts'
import {
  darkOf,
  lineOf,
  luminance,
  mutedOf,
  siteColors,
} from '../style/colors.ts'
import { dropShadowText, SIZE_RANGE } from '../style/decl.ts'
import { lookVars, onAccent } from '../style/look.ts'
import { resolveStyles } from '../style/resolveStyles.ts'
import { stylesOf } from '../style/siteStyles.ts'
import { geometryBad } from '../validate/tree.ts'
import { compilePage, type CompileOptions } from './page.ts'

export type FrameInput = {
  node: Node
  width: number
  height: number
  look?: Look
  fonts?: FontRef[]
  styles?: SiteStyles
  transparent?: boolean
  dark?: boolean
  format?: 'html' | 'svg'
}

export type CompiledFrame =
  | {
      ok: true
      format: 'html' | 'svg'
      width: number
      height: number
      html?: string
      svg?: string
      doc: SiteDocument
      problems: Problem[]
    }
  | { ok: false; problems: Problem[] }

const DEFAULT_LOOK: Look = {
  id: 'frame',
  name: 'Frame',
  family: 'Minimal',
  brand: '#b45309',
  ink: '#1c1917',
  bg: '#fafaf9',
  headingFont: 'sys:sans',
  bodyFont: 'sys:sans',
  corners: 8,
  dark: 'light',
}

function tokenMap(
  look: Look,
  styles: SiteStyles | undefined,
  plugin: Pick<SiteStyles, 'colors' | 'shadows'>,
  dark: boolean,
): Record<string, string> {
  const { light, dark: darkPalette } = siteColors(look)
  const pal = dark ? darkPalette : light
  const deep =
    luminance(pal.ink) < luminance(pal.bg)
      ? [pal.ink, pal.bg]
      : [pal.bg, pal.ink]
  const vars: Record<string, string> = {
    ...lookVars(look),
    '--s-brand': pal.brand,
    '--s-ink': pal.ink,
    '--s-bg': pal.bg,
    '--s-muted': mutedOf(pal),
    '--s-line': lineOf(pal),
    '--s-deep': deep[0]!,
    '--s-on-deep': deep[1]!,
  }
  if (look.accent) {
    vars['--s-accent'] = look.accent
    vars['--s-on-accent'] = onAccent(look)
  }
  const resolved = resolveStyles(stylesOf({ styles, look }), look, plugin)
  for (const c of resolved.colors)
    vars[`--s-c-${c.id}`] = dark
      ? (c.darkValue ?? darkOf(look, c.value))
      : c.value
  for (const sh of resolved.shadows)
    vars[`--s-shd-${sh.id}`] = dropShadowText(sh.value)
  return vars
}

const SVG_TAGS: Record<string, string> = {
  lineargradient: 'linearGradient',
  radialgradient: 'radialGradient',
  fegaussianblur: 'feGaussianBlur',
  feturbulence: 'feTurbulence',
  fecolormatrix: 'feColorMatrix',
  fecomposite: 'feComposite',
  feblend: 'feBlend',
  textpath: 'textPath',
}
const SVG_ATTRS: Record<string, string> = {
  stddeviation: 'stdDeviation',
  basefrequency: 'baseFrequency',
  numoctaves: 'numOctaves',
  startoffset: 'startOffset',
  filterunits: 'filterUnits',
}

/** Restore SVG XML camelCase tag and attribute names lowercased for HTML5 output. */
function svgXmlCase(svg: string): string {
  return svg.replace(
    /<(\/?)([a-z]+)([^>]*)>/g,
    (_m, close: string, tag: string, attrs: string) => {
      const fixedTag = Object.hasOwn(SVG_TAGS, tag) ? SVG_TAGS[tag]! : tag
      if (close || !attrs) return `<${close}${fixedTag}${attrs}>`
      const fixedAttrs = attrs.replace(
        /(\s+)([a-zA-Z][a-zA-Z0-9:-]*)(="[^"]*")/g,
        (_a, sp: string, name: string, val: string) =>
          `${sp}${Object.hasOwn(SVG_ATTRS, name) ? SVG_ATTRS[name]! : name}${val}`,
      )
      return `<${fixedTag}${fixedAttrs}>`
    },
  )
}

function resolveVars(text: string, vars: Record<string, string>): string {
  let out = text
  for (let pass = 0; pass < 4; pass++) {
    const next = out.replace(
      /var\((--s-[a-z0-9-]+)(?:,((?:[^()]|\([^()]*\))+))?\)/g,
      (full, name: string, fallback?: string) =>
        Object.hasOwn(vars, name)
          ? vars[name]!
          : fallback !== undefined
            ? fallback.trim()
            : full,
    )
    if (next === out) break
    out = next
  }
  return out
}

/** Compile any single node or shape into a fixed-size HTML frame or a self-contained SVG string. */
export function compileFrame(
  input: FrameInput,
  options: CompileOptions,
): CompiledFrame {
  if (!input?.node || typeof input.node !== 'object')
    return {
      ok: false,
      problems: [
        {
          code: 'INVALID_DOCUMENT',
          message: 'Frame node must be an object.',
        },
      ],
    }

  const w = Math.round(input.width)
  const h = Math.round(input.height)
  if (
    !Number.isFinite(w) ||
    !Number.isFinite(h) ||
    w < 16 ||
    h < 16 ||
    w > 4096 ||
    h > 4096
  )
    return {
      ok: false,
      problems: [
        {
          code: 'INVALID_DOCUMENT',
          message: 'Frame width and height must be integers from 16 to 4096.',
        },
      ],
    }

  const format = input.format ?? 'html'
  if (format === 'svg' && input.node.kind !== 'shape')
    return {
      ok: false,
      problems: [
        {
          code: 'INVALID_DOCUMENT',
          message:
            'SVG export requires a shape root node; use png or webp for layout frames.',
          nodeId: input.node.id,
        },
      ],
    }

  const dark = input.dark === true
  const baseLook: Look = {
    ...(input.look ?? DEFAULT_LOOK),
    dark: dark ? 'dark' : 'light',
  }
  const doc = emptySite('Frame', baseLook)
  if (input.styles) doc.styles = input.styles
  const fonts = new Set<FontRef>([
    ...doc.fonts,
    ...(input.fonts ?? []),
    ...(baseLook.labelFont ? [baseLook.labelFont] : []),
  ])
  doc.fonts = [...fonts]
  doc.header = {
    ...doc.header,
    hide: { desktop: true, tablet: true, phone: true },
  }
  doc.footer = {
    ...doc.footer,
    hide: { desktop: true, tablet: true, phone: true },
  }

  // A frame may be larger than a node's style may say. Such a size is not written as a style: the page gets it as a rule of its own
  // below, and an svg states it in its own width and height.
  const styled = Math.max(w, h) <= SIZE_RANGE.px[1]
  const size = styled
    ? ({
        width: { n: w, unit: 'px' },
        height: { n: h, unit: 'px' },
      } as const)
    : {}
  // The frame's root is a column: the node's place in its old parent (a grid cell, a free box) does not apply.
  const lifted: Node = { ...input.node, slot: {} }
  const child: Node =
    input.node.kind === 'shape' && format === 'svg'
      ? {
          ...lifted,
          style: {
            ...input.node.style,
            base: { ...input.node.style?.base, ...size },
          },
        }
      : lifted

  // no style sheet goes with an svg file to hide one of two drawings
  const once = (n: Node): Node => {
    const g = n.props?.geometry as ShapeGeometry | undefined
    const two = g?.type === 'chart' && g.phone && !geometryBad(g)
    return {
      ...n,
      ...(two
        ? { props: { ...n.props, geometry: { ...g, phone: undefined } } }
        : {}),
      ...(Array.isArray(n.children) ? { children: n.children.map(once) } : {}),
    }
  }
  const usedIds = new Set<string>()
  // A follow reads the pointer from a container with track around it; the frame's column is that container. A still frame never moves.
  let follows = false
  walk(input.node, n => {
    if (typeof n.id === 'string') usedIds.add(n.id)
    const { when, atWidth, has, ...layers } = n.style ?? {}
    // not validated yet: a malformed style is left to `compilePage` below
    follows ||= [
      ...Object.values(layers),
      ...(Array.isArray(when) ? when : []).flatMap(w =>
        whenDecls(w).map(([, d]) => d),
      ),
      ...[atWidth, has].flatMap(l =>
        (Array.isArray(l) ? l : []).map(w => w?.decl),
      ),
    ].some(d => d?.follow)
  })
  let rootId = 'homeroot'
  for (let i = 0; usedIds.has(rootId); i++)
    rootId = i === 0 ? 'frameroot' : `frameroot${i}`

  doc.pages[0]!.root = {
    id: rootId,
    kind: 'column',
    name: 'Frame',
    slot: {},
    ...(follows ? { props: { track: true } } : {}),
    style: {
      base: {
        ...size,
        overflow: 'clip',
        ...(input.transparent ? {} : { bg: 'bg' }),
      },
    },
    children: [format === 'svg' ? once(child) : child],
  }

  const compiled = compilePage(doc, 'home', options)
  if (!compiled.ok) return { ok: false, problems: compiled.problems }

  if (format === 'svg') {
    const m = /<svg\b[^>]*>[\s\S]*<\/svg>/i.exec(compiled.html)
    if (!m)
      return {
        ok: false,
        problems: [
          {
            code: 'INVALID_DOCUMENT',
            message: 'Could not extract SVG markup from compiled frame.',
          },
        ],
      }
    const vars = tokenMap(
      baseLook,
      input.styles,
      options.registry.styles(),
      dark,
    )
    const rawSvg = svgXmlCase(resolveVars(m[0], vars)).replace(
      /<svg\b([^>]*)>/i,
      (_tag, attrs: string) => {
        const cleaned = attrs
          .replace(/\s+class="[^"]*"/gi, '')
          .replace(/\s+data-id="[^"]*"/gi, '')
          .replace(/\s+xmlns="[^"]*"/gi, '')
          .replace(/\s+width="[^"]*"/gi, '')
          .replace(/\s+height="[^"]*"/gi, '')
        return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"${cleaned}>`
      },
    )
    return {
      ok: true,
      format: 'svg',
      width: w,
      height: h,
      svg: rawSvg,
      doc,
      problems: compiled.problems,
    }
  }

  const frameReset = `html,body{margin:0;padding:0;width:${w}px;height:${h}px;overflow:hidden${input.transparent ? ';background:transparent!important' : ''}}.s-site,.s-site main{min-height:0!important${input.transparent ? ';background:transparent!important' : ''}}${styled ? '' : `.s-site main>*{width:${w}px;height:${h}px}`}`
  const html = compiled.html.replace('</style>', `${frameReset}</style>`)
  return {
    ok: true,
    format: 'html',
    width: w,
    height: h,
    html,
    doc,
    problems: compiled.problems,
  }
}
