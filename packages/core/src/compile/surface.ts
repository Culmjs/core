import type {
  FontRef,
  Problem,
  SiteDocument,
  SurfaceProfile,
} from '../document/index.ts'
import { isObj } from '../document/rules.ts'
import type { Data } from '../data/index.ts'
import type { Registry } from '../registry/index.ts'
import { baseCss } from '../style/baseCss.ts'
import { checkSiteFont, fontFaceCss, type SiteFonts } from '../style/fonts.ts'
import { baseGroups } from './baseGroups.ts'
import type { HtmlNode } from './html.ts'
import type { Links } from './links.ts'
import { countElements } from './live.ts'
import {
  checkedInputWith,
  cutProblems,
  lostTagProblems,
  failed,
  fontsOf,
  prepare,
  siteElement,
  type CompileOptions,
} from './page.ts'
import { iconElements, type SiteIcons } from './siteIcon.ts'
import {
  declarations,
  forLayout,
  LAYOUT_WIDTH,
  surfaceReset,
  vwToPx,
} from './surfaceCss.ts'

export type SurfaceCompileOptions = {
  registry: Registry
  profile: SurfaceProfile
  data?: Data
  /** `file` is the only source of a file address; `form` is never asked for. */
  links?: Links
  icons?: SiteIcons
  fonts?: SiteFonts
  /** Where the font files are served; without it `fonts` is empty. */
  fontBase?: string
}

export type CompiledSurface =
  | {
      ok: true
      tree: HtmlNode
      css: string
      /** The `@font-face` rules, apart from `css`. */
      fonts: string
      elements: number
      depth: number
    }
  | { ok: false; problems: Problem[] }

const refused = (problems: Problem[]) => ({ ok: false as const, problems })

/** A font that is used and not given, or given and not readable: it would draw as the system's without a word. */
const fontProblems = (used: FontRef[], fonts: SiteFonts = {}): Problem[] => {
  const wrong = Object.keys(fonts).filter(k => !checkSiteFont(fonts[k]))
  return [
    ...wrong.map(k => ({
      path: `fonts.${k}`,
      message: `The font "${k}" cannot be used: give what its font.json holds, { family, kind, licence, source, files }, each file named by weight, as "400.woff2" or "200-900-italic.woff2".`,
    })),
    ...used
      .filter(f => f.startsWith('up:') && !Object.hasOwn(fonts, f.slice(3)))
      .map(f => ({
        path: `fonts.${f.slice(3)}`,
        message: `The font "${f}" is used but not given: pass its font.json as fonts["${f.slice(3)}"], or choose another font.`,
      })),
  ].map(p => ({ code: 'INVALID_DOCUMENT' as const, ...p }))
}

// Checked here because without a profile the document would be judged as a site, which allows addresses a surface refuses.
const profileOk = (p: unknown) =>
  isObj(p) &&
  [p.kinds, p.blocks].every(
    l => Array.isArray(l) && l.every(x => typeof x === 'string'),
  ) &&
  typeof p.layout === 'string' &&
  Object.hasOwn(LAYOUT_WIDTH, p.layout) &&
  Number.isInteger(p.elements) &&
  Number.isInteger(p.depth) &&
  (p.pieces === undefined ||
    (Array.isArray(p.pieces) && p.pieces.every(x => typeof x === 'string')))

/** Writes the tree as a renderer that takes no markup needs it: icons as elements, `vw` as pixels, and each style attribute as a class (`styles` maps the style to it, in the order first seen). */
function finish(e: HtmlNode, width: number, styles: Map<string, string>) {
  if (e.raw) {
    if (e.raw.kind !== 'icon')
      throw new Error(`A surface cannot hold raw ${e.raw.kind}.`)
    e.children = iconElements(e.raw.content)
    delete e.raw
  }
  const style = e.attrs?.style
  if (typeof style === 'string') {
    const px = vwToPx(style, width)
    if (!styles.has(px)) styles.set(px, `s-at${styles.size}`)
    const at = styles.get(px)!
    delete e.attrs!.style
    e.attrs!.class = e.attrs!.class ? `${e.attrs!.class} ${at}` : at
  }
  for (const c of e.children ?? [])
    if (typeof c !== 'string') finish(c, width, styles)
}

/**
 * A runtime surface as an element tree and its CSS, for one layout, to be drawn inside another product's page. The profile's
 * `elements` and `depth` ceilings are the caller's to hold against the ones returned.
 */
export function compileSurface(
  doc: SiteDocument,
  options: SurfaceCompileOptions,
): CompiledSurface {
  try {
    const { registry, profile, data, links, icons, fonts, fontBase } = options
    if (!profileOk(profile))
      return refused([
        {
          code: 'INVALID_DOCUMENT',
          path: 'profile',
          message:
            'A surface profile has the lists kinds and blocks, a layout of desktop, tablet or phone, and the whole numbers elements and depth.',
        },
      ])
    // built field by field: no `mode`, `lang` or `links.form` of the caller's gets through
    const given: CompileOptions = {
      registry,
      data,
      icons,
      fonts,
      fontBase,
      mode: 'measure',
      ...(links && {
        links: {
          page: slug => links.page(slug),
          file: id => links.file(id),
        },
      }),
    }
    const checked = checkedInputWith(doc, given, profile, undefined)
    if (checked.problems.length) return refused(checked.problems)
    const site = checked.doc
    const page = site.pages[0]!
    const p = prepare(
      site,
      [page.root, site.header, site.footer],
      given,
      undefined,
      // what makes the elements a surface's: keyed row ids, and no addresses or names on forms
      { sources: new Map(registry.sources().map(s => [s.name, s])) },
    )
    const used = fontsOf(site, p.shell)
    const lost = fontProblems(used, fonts)
    if (lost.length) return refused(lost)
    if (p.over) return refused(cutProblems(p.over, registry.limits.depth))
    if (p.lostTags.length) return refused(lostTagProblems(p.lostTags))
    const tree = siteElement(site, page, p, { used: false })
    const width = LAYOUT_WIDTH[profile.layout]
    const styles = new Map<string, string>()
    finish(tree, width, styles)
    const css = vwToPx(
      forLayout(baseCss(baseGroups(tree)) + p.sheet().css, profile.layout),
      width,
    )
    // `!important` keeps the cascade a style attribute had: it beat every other author rule
    const atRules = [...styles]
      .map(
        ([style, c]) =>
          `.${c}{${declarations(style)
            .map(d => `${d.replace(/\s*!important$/i, '')}!important`)
            .join(';')}}`,
      )
      .join('')
    return {
      ok: true,
      tree,
      // the reset first: the surface's own rules, some of no more weight, follow it
      css: `${surfaceReset([css, ...styles.keys()], p.rtl)}${css}${atRules}.s-site{min-height:0}`,
      fonts: fontBase === undefined ? '' : fontFaceCss(used, fontBase, fonts),
      elements: countElements(tree),
      depth: p.depth,
    }
  } catch (e) {
    return refused(failed('home', e))
  }
}
