import type {
  Problem,
  SiteDocument,
  SurfaceProfile,
} from '../document/index.ts'
import { isObj } from '../document/rules.ts'
import type { Data } from '../data/index.ts'
import type { Registry } from '../registry/index.ts'
import { surfaceBaseCss } from '../style/baseCss.ts'
import { fontFaceCss, type SiteFonts } from '../style/fonts.ts'
import { baseGroups, baseParts } from './baseGroups.ts'
import { surfaceActions, type SurfaceActionInfo } from '../validate/origins.ts'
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
import { classNames } from './stylesRules.ts'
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
      /** What its forms, buttons, fields and states report. */
      actions: SurfaceActionInfo[]
    }
  | { ok: false; problems: Problem[] }

const refused = (problems: Problem[]) => ({ ok: false as const, problems })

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
    (Array.isArray(p.pieces) && p.pieces.every(x => typeof x === 'string'))) &&
  (p.islands === undefined ||
    (Array.isArray(p.islands) && p.islands.every(x => typeof x === 'string')))

/** Writes the tree as a renderer that takes no markup needs it: icons as elements, `vw` as pixels, and each style attribute as a class (`styles` maps the style to it, in the order first seen). */
function finish(
  e: HtmlNode,
  width: number,
  styles: Map<string, string>,
  named: ReturnType<typeof classNames>,
) {
  if (e.raw) {
    if (e.raw.kind !== 'icon')
      throw new Error(`A surface cannot hold raw ${e.raw.kind}.`)
    e.children = iconElements(e.raw.content)
    delete e.raw
  }
  const style = e.attrs?.style
  if (typeof style === 'string') {
    const px = vwToPx(style, width)
    if (!styles.has(px)) styles.set(px, named('s-at', px))
    const at = styles.get(px)!
    delete e.attrs!.style
    e.attrs!.class = e.attrs!.class ? `${e.attrs!.class} ${at}` : at
  }
  for (const c of e.children ?? [])
    if (typeof c !== 'string') finish(c, width, styles, named)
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
    const named = classNames()
    const p = prepare(
      site,
      [page.root, site.header, site.footer],
      given,
      undefined,
      // what makes the elements a surface's: keyed row ids, and no addresses or names on forms
      { sources: new Map(registry.sources().map(s => [s.name, s])), named },
    )
    if (p.over) return refused(cutProblems(p.over, registry.limits.depth))
    if (p.lostTags.length) return refused(lostTagProblems(p.lostTags))
    const tree = siteElement(site, page, p, { used: false })
    const width = LAYOUT_WIDTH[profile.layout]
    const styles = new Map<string, string>()
    finish(tree, width, styles, named)
    const css = vwToPx(
      forLayout(
        surfaceBaseCss(baseGroups(tree), baseParts(tree)) + p.sheet().css,
        profile.layout,
      ),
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
      css: `${surfaceReset([css, ...styles.keys()], p.rtl)}${css}${atRules}`,
      fonts:
        fontBase === undefined
          ? ''
          : fontFaceCss(fontsOf(site, p.shell), fontBase, fonts),
      elements: countElements(tree),
      depth: p.depth,
      actions: surfaceActions(site, registry),
    }
  } catch (e) {
    return refused(failed('home', e))
  }
}
