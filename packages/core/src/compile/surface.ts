import {
  walk,
  type Layout,
  type Node,
  type Problem,
  type SiteDocument,
  type SurfaceProfile,
} from '../document/index.ts'
import { whenDecls } from '../document/layers.ts'
import { shownOn, styleHidden } from '../document/visibility.ts'
import { isObj } from '../document/rules.ts'
import type { Data } from '../data/index.ts'
import type { Registry } from '../registry/index.ts'
import { surfaceBaseCss } from '../style/baseCss.ts'
import { fontFaceCss, fontNotices, type SiteFonts } from '../style/fonts.ts'
import { baseGroups, baseParts } from './baseGroups.ts'
import { surfaceActions, type SurfaceActionInfo } from '../validate/origins.ts'
import { submits } from '../validate/surface.ts'
import type { HtmlNode } from './html.ts'
import { glyph } from './elementsBase.ts'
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
      /** What is drawn as a system font or not at all, for want of a font or an icon of the caller's. */
      notices: Problem[]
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

/** The id a node has in the document: a row adds `~k…` to it. */
const storedId = (id: string) => id.replace(/~[^.~]+/g, '')

/** The icons that draw nothing: neither core's table nor the caller's `icons` has a drawing. One for each name in each setting. */
function iconNotices(shell: Node, icons?: SiteIcons): Problem[] {
  const out = new Map<string, Problem>()
  walk(shell, w => {
    const p = w.props ?? {}
    const icon: unknown = p.summaryIcon
    for (const [path, name] of [
      ['props.name', w.kind === 'icon' && p.name],
      ['props.icon', (w.kind === 'button' || w.kind === 'field') && p.icon],
      ['props.summaryIcon.name', isObj(icon) && icon.name],
    ] as const) {
      if (typeof name !== 'string' || !name || glyph(name, {}, icons)) continue
      const key = `${path} ${name}`
      if (!out.has(key))
        out.set(key, {
          code: 'UNSUPPORTED_CAPABILITY',
          nodeId: storedId(w.id),
          path,
          message: `There is no drawing for the icon "${name.slice(0, 80)}" here, or it cannot be read. Pass it in icons.`,
        })
    }
  })
  return [...out.values()]
}

/** The required boxes that a state, a field of the row, a width, the layout or the scheme can hide. Nobody can tick one then and it is never skipped, so its form cannot be sent. */
function consentNotices(shell: Node, layout: Layout): Problem[] {
  const out = new Map<string, Problem>()
  const visit = (w: Node, inForm: boolean, by?: string) => {
    const s = w.style
    if (inForm) {
      const state = s?.when?.find(x =>
        whenDecls(x).some(([, d]) => d.hidden !== undefined),
      )?.state
      if (state) by = `"${state}"`
      else if (s?.atWidth?.some(x => x.decl.hidden)) by = 'a width'
      else if (
        !shownOn(w, layout) ||
        styleHidden(s, layout) ||
        styleHidden(s, layout, true) ||
        (layout === 'tablet' && (s?.md?.hidden || s?.sm?.hidden))
      )
        by = 'its layout or scheme'
    }
    const p = w.props ?? {}
    if (
      by &&
      w.kind === 'field' &&
      p.required === true &&
      (p.input === 'checkbox' || p.input === 'switch')
    )
      out.set(storedId(w.id), {
        code: 'POLICY_VIOLATION',
        rule: 'surface.consent',
        nodeId: storedId(w.id),
        path: 'props.required',
        message: `The required box "${String(p.label ?? '').slice(0, 80)}" can be hidden by ${by}. While it is hidden its form cannot be sent, and nothing says why. Hide the whole form instead, or keep the box shown.`,
      })
    w.children?.forEach(c => visit(c, inForm || w.kind === 'form', by))
  }
  visit(shell, false)
  return [...out.values()]
}

/** The questions a state can hide while a button that sends their form still shows, as in a form of steps: what was typed there is then not sent. */
function stepNotices(shell: Node): Problem[] {
  const out = new Map<string, Problem>()
  type Hider = { state: string; key: string }
  const visit = (
    w: Node,
    by: Hider[],
    asked: [Node, Hider[]][],
    sent: Hider[][],
  ) => {
    if (w.kind === 'form') {
      asked = []
      sent = []
      by = []
    } else
      by = [
        ...by,
        ...(w.style?.when ?? []).flatMap(x => {
          const how = whenDecls(x).flatMap(([k, d]) =>
            d.hidden === undefined ? [] : [k, d.hidden],
          )
          return how.length && !x.state.startsWith('item.')
            ? [{ state: x.state, key: JSON.stringify([x.state, x.is, how]) }]
            : []
        }),
      ]
    const p = w.props ?? {}
    // a field with an action tells each change; a box that must be ticked holds the form back
    if (
      w.kind === 'field' &&
      !w.action &&
      !(p.required && (p.input === 'checkbox' || p.input === 'switch'))
    )
      asked.push([w, by])
    if (submits(w)) sent.push(by)
    w.children?.forEach(c => visit(c, by, asked, sent))
    if (w.kind !== 'form') return
    for (const [q, hiders] of asked) {
      const h = hiders.find(a => sent.some(s => !s.some(b => b.key === a.key)))
      if (h)
        out.set(storedId(q.id), {
          code: 'POLICY_VIOLATION',
          rule: 'surface.steps',
          nodeId: storedId(q.id),
          path: 'style.when',
          message: `The question "${String(q.props?.label ?? '').slice(0, 80)}" can be hidden by "${h.state}" while its form can still be sent. It is not asked then, and an answer already given is not sent. Use one form for each step, or give the question an action of its own.`,
        })
    }
  }
  visit(shell, [], [], [])
  return [...out.values()]
}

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
      {
        sources: new Map(registry.sources().map(s => [s.name, s])),
        layout: profile.layout,
        named,
      },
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
    const used = fontsOf(site, p.shell)
    return {
      ok: true,
      tree,
      // the reset first: the surface's own rules, some of no more weight, follow it
      css: `${surfaceReset([css, ...styles.keys()], p.rtl)}${css}${atRules}`,
      fonts: fontBase === undefined ? '' : fontFaceCss(used, fontBase, fonts),
      elements: countElements(tree),
      depth: p.depth,
      actions: surfaceActions(site, registry),
      notices: [
        ...fontNotices(used, fontBase, fonts),
        ...iconNotices(p.shell, icons),
        ...consentNotices(p.shell, profile.layout),
        ...stepNotices(p.shell),
      ],
    }
  } catch (e) {
    return refused(failed('home', e))
  }
}
