import { fillFields } from '../document/each.ts'
import {
  CODES,
  SCHEMA_VERSION,
  type Component,
  type Language,
  type Look,
  type Page,
  type Problem,
  type SiteDocument,
  type SiteStyles,
  type SurfaceProfile,
  LOOK_FAMILIES,
} from '../document/index.ts'
import { ID_RE } from '../document/kinds.ts'
import { textBad } from '../document/tools.ts'
import { LANG_RE } from '../document/languages.ts'
import { isObj, SLUG_RE } from '../document/rules.ts'
import { onlyScheme } from '../document/scheme.ts'
import { type Registry } from '../registry/index.ts'
import { FONTS, checkLook, checkSiteStyles } from '../style/index.ts'
import { missingRefs } from '../style/decl.ts'
import { lookStylesOk } from '../style/look.ts'
import { isFontRef } from '../style/fonts.ts'
import {
  choices,
  diagnosticId,
  fieldsOf,
  isStr,
  oneOf,
  type SiteChecks,
} from './common.ts'
import { checkShown } from './required.ts'
import { checkTrees } from './tree.ts'
import {
  appKeyProblems,
  isMoot,
  onSurface,
  surfaceProblems,
} from './surface.ts'
import { checkCustomEffects, type CheckedEffect } from './gpu.ts'
import { SITE } from './siteChecks.ts'

export const TOP_KEYS = fieldsOf<SiteDocument>({
  schemaVersion: true,
  name: true,
  pages: true,
  header: true,
  footer: true,
  components: true,
  customEffects: true,
  fonts: true,
  styles: true,
  look: true,
  languages: true,
  centreMaxWidth: true,
  backends: true,
  origins: true,
  values: true,
  liveSources: true,
  grants: true,
  navigation: true,
  cache: true,
  redirects: true,
  dnsPrefetch: true,
  hideEmails: true,
  print: true,
  url: true,
  agents: true,
})
export const PAGE_KEYS = fieldsOf<Page>({
  id: true,
  title: true,
  slug: true,
  icon: true,
  navLabel: true,
  group: true,
  search: true,
  cache: true,
  dnsPrefetch: true,
  description: true,
  image: true,
  jsonLd: true,
  titleOnly: true,
  each: true,
  lang: true,
  translationOf: true,
  notFound: true,
  on: true,
  inMenu: true,
  inFooter: true,
  root: true,
})
export const LOOK_KEYS = fieldsOf<Look>({
  id: true,
  name: true,
  family: true,
  brand: true,
  ink: true,
  bg: true,
  headingFont: true,
  bodyFont: true,
  corners: true,
  dark: true,
  accent: true,
  darkBg: true,
  darkInk: true,
  darkBrand: true,
  labelFont: true,
  edge: true,
  shadow: true,
  texture: true,
  textureStrength: true,
  labelCase: true,
  headingCase: true,
  fontSmoothing: true,
  headingWeight: true,
  headingTracking: true,
  typeScale: true,
  buttonShape: true,
  styles: true,
  custom: true,
})
export const SPACE_KEYS = fieldsOf<SiteStyles['space']>({
  xs: true,
  s: true,
  m: true,
  l: true,
  xl: true,
  '2xl': true,
})
/** The fields a site-style entry may hold, by list. */
export const STYLE_ENTRY_KEYS = {
  colors: fieldsOf<SiteStyles['colors'][number]>({
    id: true,
    name: true,
    value: true,
    darkValue: true,
  }),
  text: fieldsOf<SiteStyles['text'][number]>({
    id: true,
    name: true,
    decl: true,
  }),
  shadows: fieldsOf<SiteStyles['shadows'][number]>({
    id: true,
    name: true,
    value: true,
  }),
}

export const LANGUAGE_KEYS = fieldsOf<Language>({
  code: true,
  name: true,
  dir: true,
  labels: true,
  overrides: true,
})
export const LABEL_KEYS = fieldsOf<NonNullable<Language['labels']>>({
  siteMenu: true,
  footerMenu: true,
  menu: true,
  languages: true,
  breadcrumb: true,
  pages: true,
  onThisPage: true,
  previous: true,
  next: true,
  searchCount: true,
  searchNone: true,
  searchFailed: true,
  skip: true,
  trap: true,
  missing: true,
  wrong: true,
  wrongDay: true,
  consent: true,
  consentText: true,
  accept: true,
  decline: true,
})
export const COMPONENT_KEYS = fieldsOf<Component>({
  id: true,
  name: true,
  root: true,
  props: true,
  variants: true,
})

export const MAX_COMPONENTS = 100

/** Checks a site document against the registry and returns every problem found. Never throws and never changes `doc`. With `surface`, the document is judged as a runtime surface. */
export function validateSite(
  doc: unknown,
  registry: Registry,
  surface?: SurfaceProfile,
): Problem[] {
  return checkedSite(doc, registry, surface).problems
}

/** Build consumes this private projection instead of running a checked factory again after expansion. Runs the site's own checks too. */
export function checkedSite(
  doc: unknown,
  registry: Registry,
  surface?: SurfaceProfile,
) {
  return checkedCore(doc, registry, surface, SITE)
}

const judged = new WeakMap<
  object,
  {
    registry: Registry
    plugins: number
    result: ReturnType<typeof checkedCore>
  }
>()
/**
 * `validateSite` for a caller that compiles this very object next, with this registry, and changes neither in between: the compile then
 * takes this answer and does not check the site again.
 */
export function validateOnce(doc: SiteDocument, registry: Registry): Problem[] {
  const result = checkedSite(doc, registry)
  judged.set(doc, { registry, plugins: registry.plugins().length, result })
  return result.problems
}
/** The answer `validateOnce` gave for this object and this registry. */
export function judgedAlready(doc: unknown, registry: Registry) {
  const was = isObj(doc) ? judged.get(doc) : undefined
  return was?.registry === registry && was.plugins === registry.plugins().length
    ? was.result
    : undefined
}

/** `checkedSite` with the site's checks given: a surface's path passes none. */
export function checkedCore(
  doc: unknown,
  registry: Registry,
  surface: SurfaceProfile | undefined,
  site: SiteChecks | undefined,
) {
  const out: Problem[] = []
  try {
    return {
      ...checkDocument(doc, registry, out, surface, site),
      problems: out,
    }
  } catch {
    out.push({
      code: 'INVALID_DOCUMENT',
      message: 'The document could not be checked.',
    })
  }
  return { doc: undefined, problems: out }
}

export function checkDocument(
  doc: unknown,
  registry: Registry,
  out: Problem[],
  surface: SurfaceProfile | undefined,
  site: SiteChecks | undefined,
) {
  // a surface plays no effect, and registration has checked each one
  const effects =
    site?.checkedRegistrations?.(registry, out) ??
    new Map<string, CheckedEffect>()
  const beforeDocument = out.length
  const bad = (message: string, path?: string) =>
    void out.push({
      code: 'INVALID_DOCUMENT',
      message,
      ...(path === undefined ? {} : { path }),
    })
  if (!isObj(doc)) return bad('The document must be an object.')
  for (const k of Object.keys(doc))
    if (!TOP_KEYS.has(k))
      bad(
        `The document has a field this version does not know: ${k.slice(0, 40)}.`,
        k,
      )
  const v = doc.schemaVersion
  if (v !== SCHEMA_VERSION)
    return bad(
      typeof v === 'number' && v > SCHEMA_VERSION
        ? `The document is from a newer schema version (${v}) than this one (${SCHEMA_VERSION}); upgrade @culmjs/core and @culmjs/tools to open it.`
        : 'The document has no valid schemaVersion.',
      'schemaVersion',
    )
  if (!isStr(doc.name, 200)) bad('The name must be text.', 'name')

  if (!Array.isArray(doc.pages)) bad('The pages must be a list.', 'pages')
  else {
    const ids = new Set<unknown>(),
      slugs = new Set<unknown>()
    doc.pages.forEach((p: unknown, i) => {
      const at = `pages.${i}`
      if (!isObj(p)) return bad('A page must be an object.', at)
      for (const k of Object.keys(p))
        if (!PAGE_KEYS.has(k))
          bad(
            `A page has a field this version does not know: ${k.slice(0, 40)}.`,
            `${at}.${k}`,
          )
      for (const k of ['title', 'icon'] as const)
        if (!isStr(p[k])) bad(`A page ${k} must be text.`, `${at}.${k}`)
      for (const k of ['navLabel', 'group'] as const) {
        const v = p[k]
        if (v !== undefined && (!isStr(v, 60) || !v || v !== v.trim()))
          bad(
            `A page ${k} is 1 to 60 characters of text, with no space at either end.`,
            `${at}.${k}`,
          )
      }
      if (p.search !== undefined && typeof p.search !== 'boolean')
        bad('A page search must be on or off.', `${at}.search`)
      for (const k of ['on', 'inMenu', 'inFooter'] as const)
        if (typeof p[k] !== 'boolean')
          bad(`A page ${k} must be on or off.`, `${at}.${k}`)
      if (!isStr(p.id, 100) || !p.id) bad('A page id must be text.', `${at}.id`)
      else if (!ID_RE.test(p.id) || p.id === 'header' || p.id === 'footer')
        bad(
          'A page id is 1 to 20 lowercase letters or digits, and not header or footer.',
          `${at}.id`,
        )
      else if (ids.has(p.id))
        bad(`Two pages have the id "${p.id}".`, `${at}.id`)
      else ids.add(p.id)
      if (
        !isStr(p.slug, 200) ||
        !SLUG_RE.test(
          p.each === undefined
            ? p.slug
            : fillFields(p.slug, () =>
                // a field may hold the whole address
                (p.slug as string).startsWith('{') ? '/x' : 'x',
              ),
        )
      )
        bad(
          'A page slug is a path beginning with a slash, like / or /about/team, with no trailing slash.',
          `${at}.slug`,
        )
      else if (slugs.has(p.slug))
        bad(`Two pages have the slug "${p.slug}".`, `${at}.slug`)
      else slugs.add(p.slug)
      if (!isObj(p.root)) bad('A page needs a top block.', `${at}.root`)
    })
  }
  for (const k of ['header', 'footer'] as const)
    if (!isObj(doc[k])) bad(`The ${k} must be a block.`, k)
  if (!Array.isArray(doc.components) || doc.components.length > MAX_COMPONENTS)
    bad(
      `The components must be a list of at most ${MAX_COMPONENTS}.`,
      'components',
    )
  else {
    const cids = new Set<unknown>()
    doc.components.forEach((k: unknown, i) => {
      const at = `components.${i}`
      if (!isObj(k)) return bad('A component must be an object.', at)
      for (const key of Object.keys(k))
        if (!COMPONENT_KEYS.has(key))
          bad(
            `A component has a field this version does not know: ${key.slice(0, 40)}.`,
            `${at}.${key}`,
          )
      if (typeof k.id !== 'string' || !ID_RE.test(k.id) || cids.has(k.id))
        bad(
          'A component id must be 1 to 20 lowercase letters and digits, and used once.',
          `${at}.id`,
        )
      else cids.add(k.id)
      if (!isStr(k.name, 100) || !k.name.trim())
        bad('A component needs a name.', `${at}.name`)
      if (!isObj(k.root)) bad('A component needs a top block.', `${at}.root`)
      for (const key of ['props', 'variants'] as const)
        if (!Array.isArray(k[key]) || k[key].length > 32)
          bad(
            `A component's ${key} must be a list of at most 32.`,
            `${at}.${key}`,
          )
    })
  }

  if (!Array.isArray(doc.fonts)) bad('The fonts must be a list.', 'fonts')
  else
    doc.fonts.forEach((f: unknown, i) => {
      if (
        !isFontRef(f) ||
        (f.startsWith('cat:') && !Object.hasOwn(FONTS, f.slice(4)))
      )
        bad(
          `The font ${typeof f === 'string' ? choices([f]) : 'here'} is not one of ${choices(['sys:sans', 'sys:serif', 'sys:mono'])}, a catalogue font (cat:<name>: ${Object.keys(FONTS).join(', ')}) or a held font (up:<name>); on a folder site, culm add font "<Family>" fetches a Google family, and so does setFonts with {google}; both then name it up:<name>.`,
          `fonts.${i}`,
        )
    })
  const look = doc.look
  if (!isObj(look)) bad('The look must be an object.', 'look')
  else if (
    !isFontRef(look.headingFont) ||
    !isFontRef(look.bodyFont) ||
    ['id', 'name', 'family', 'brand', 'ink', 'bg', 'dark'].some(
      k => typeof look[k] !== 'string',
    ) ||
    typeof look.corners !== 'number'
  )
    bad('The look is missing a colour, a font or its corners.', 'look')
  else {
    for (const k of Object.keys(look))
      if (!LOOK_KEYS.has(k))
        bad(
          `The look has a field this version does not know: ${k.slice(0, 40)}.`,
          `look.${k.slice(0, 40)}`,
        )
    if (look.dark !== 'light' && look.dark !== 'dark' && look.dark !== 'auto')
      bad('The look dark scheme must be light, dark or auto.', 'look.dark')
    if (
      !Number.isFinite(look.corners) ||
      look.corners < 0 ||
      look.corners > 200
    )
      bad('The look corners must be a number from 0 to 200.', 'look.corners')
    if (look.custom !== undefined && look.custom !== true)
      bad('The look custom flag must be true.', 'look.custom')
    const docFonts = new Set(Array.isArray(doc.fonts) ? doc.fonts : [])
    for (const fk of ['headingFont', 'bodyFont', 'labelFont'] as const) {
      const f = look[fk]
      if (f === undefined) continue
      if (
        !isFontRef(f) ||
        (f.startsWith('cat:') && !Object.hasOwn(FONTS, f.slice(4))) ||
        (f.startsWith('up:') && !docFonts.has(f))
      )
        bad(
          `The look ${fk} uses the font ${choices([f])}, which is invalid or missing from fonts. It takes ${choices(['sys:sans', 'sys:serif', 'sys:mono', ...[...docFonts].filter(x => typeof x === 'string' && !x.startsWith('sys:'))])}.`,
          `look.${fk}`,
        )
    }
    for (const m of checkLook(look as Look, onlyScheme(doc) !== 'light')) {
      bad(m, 'look')
      if (m.startsWith('The family ')) out.at(-1)!.allowed = [...LOOK_FAMILIES]
    }
    // the shape holds (checkLook said so): each id it sets must be one a plug-in of this site declares
    const set = (look as Look).styles
    if (set && lookStylesOk(set)) {
      const known = registry.styles()
      // the site's own colours are unchecked here (styles are judged below), so only entries with an id count
      const colors = [
        ...known.colors,
        ...(isObj(doc.styles) && Array.isArray(doc.styles.colors)
          ? doc.styles.colors.filter(
              (c): c is { id: string } => isObj(c) && typeof c.id === 'string',
            )
          : []),
      ] as SiteStyles['colors']
      for (const [list, have] of [
        [set.colors, known.colors],
        [set.shadows, known.shadows],
      ] as const)
        for (const s of list ?? [])
          if (!have.some(h => h.id === s.id))
            bad(
              `The look sets "${s.id}", which no plug-in of this site declares.`,
              `look.styles.${s.id}`,
            )
      for (const s of set.shadows ?? [])
        for (const m of missingRefs(
          { shadow: s.value },
          { colors, shadows: [] },
        ))
          bad(
            `The look shadow "${s.id}" uses a ${m} the site does not have.`,
            `look.styles.${s.id}`,
          )
    }
  }
  if (doc.styles !== undefined) {
    unknownStyleFields(doc.styles, bad)
    const pluginColors = new Set(registry.styles().colors.map(c => c.id))
    for (const m of checkSiteStyles(doc.styles, pluginColors).problems)
      bad(m, 'styles')
  }
  if (
    doc.centreMaxWidth !== undefined &&
    doc.centreMaxWidth !== 'all' &&
    typeof doc.centreMaxWidth !== 'boolean'
  )
    bad('centreMaxWidth must be true, false or "all".', 'centreMaxWidth')
  for (const k of ['hideEmails', 'print'] as const)
    if (doc[k] !== undefined && typeof doc[k] !== 'boolean')
      bad(`${k} must be true or false, or left out.`, k)
  const agents = doc.agents
  if (
    agents !== undefined &&
    !(
      isObj(agents) &&
      Object.keys(agents).length === 1 &&
      agents.tools === true
    )
  )
    bad('agents must be { "tools": true }, or left out.', 'agents')
  if (site?.checkApp) site.checkApp(doc, out, registry)
  else appShape(doc, out)
  if (doc.languages !== undefined) {
    if (!Array.isArray(doc.languages) || doc.languages.length > 50)
      bad('The languages must be a list of at most 50.', 'languages')
    else {
      const codes = new Set<unknown>()
      doc.languages.forEach((l: unknown, i) => {
        const at = `languages.${i}`
        if (
          !isObj(l) ||
          Object.keys(l).some(k => !LANGUAGE_KEYS.has(k)) ||
          typeof l.code !== 'string' ||
          !LANG_RE.test(l.code) ||
          (l.name !== undefined &&
            (textBad(l.name) || (l.name as string).length > 40)) ||
          (l.dir !== undefined && l.dir !== 'rtl')
        )
          bad(
            'A language is a code, and may have a name of 1 to 40 characters and read right to left.',
            at,
          )
        else if (codes.has(l.code)) bad('A language is listed twice.', at)
        else {
          codes.add(l.code)
          const { labels } = l
          if (surface && l.overrides !== undefined)
            bad(
              'A surface has no header or footer for a language to change.',
              `${at}.overrides`,
            )
          if (
            labels !== undefined &&
            (!isObj(labels) ||
              Object.entries(labels).some(
                ([k, w]) =>
                  !LABEL_KEYS.has(k) ||
                  textBad(w) ||
                  (w as string).length > (k === 'consentText' ? 200 : 60),
              ))
          )
            bad(
              "A language's labels are words a page shows for its menus and links: each is plain text of at most 60 characters (consentText, a sentence, at most 200), and only siteMenu, footerMenu, menu, languages, breadcrumb, pages, onThisPage, previous, next, searchCount, searchNone, searchFailed, skip, trap, missing, wrong, consent, consentText, accept and decline are known.",
              `${at}.labels`,
            )
        }
      })
    }
  }
  const hasSiteShape = out.length === beforeDocument
  const custom = checkCustomEffects(doc.customEffects, registry, out)
  if (!hasSiteShape) return
  for (const [name, d] of custom) effects.set(name, d)
  const definitionsOk = !out.length
  const firstTree = out.length
  const projected = checkTrees(
    doc as unknown as SiteDocument,
    registry,
    out,
    new Map([...effects].map(([name, d]) => [name, d.settings])),
    // a surface refuses a form in a form in its own words
    surface && site ? { ...site, nestedForms: undefined } : site,
  )
  // Even when a definition was refused, the attachment reports on its authored owner.
  if (!definitionsOk) return
  // On a surface, its refusals lead the tree's own problems, which offer nothing the surface refuses.
  if (surface) {
    const own = surfaceProblems(
      doc as unknown as SiteDocument,
      registry,
      surface,
    )
    out.push(
      ...own,
      ...out
        .splice(firstTree)
        .filter(p => !isMoot(p, own))
        .map(p => onSurface(p, registry, surface)),
    )
  } else
    out.push(
      ...(site?.siteActionProblems?.(
        doc as unknown as SiteDocument,
        registry,
      ) ?? []),
    )
  // The two checks below assume a well-formed tree.
  if (!out.length) {
    out.push(...checkShown(doc as unknown as SiteDocument, registry, !!surface))
    out.push(
      ...(site?.imageOriginProblems?.(doc as unknown as SiteDocument) ?? []),
    )
  }
  runRules(doc as unknown as SiteDocument, registry, out)
  // with the checks given here: naming `validateSite` would bring every site check into a surface's client
  if (!out.length)
    out.push(
      ...(site?.languageProblems?.(
        doc as unknown as SiteDocument,
        d => checkedCore(d, registry, surface, site).problems,
      ) ?? []),
    )
  if (projected)
    return {
      doc:
        doc.customEffects !== undefined
          ? { ...projected, customEffects: [...custom.values()] }
          : projected,
      effects,
    }
}

/** What a surface keeps of `checkApp`: its refusals of a wrong shape, in its words and order. Else any entry at all is refused as `surfaceProblems` refuses it, so no tree check reads an entry nothing checked. */
function appShape(doc: Record<string, unknown>, out: Problem[]) {
  const before = out.length
  const wrong = (message: string, path: string) =>
    void out.push({ code: 'INVALID_DOCUMENT', message, path })
  for (const k of ['values', 'liveSources', 'grants'])
    if (doc[k] !== undefined && !Array.isArray(doc[k]))
      wrong(`The ${k} must be a list.`, k)
  if (![undefined, 'swap', 'prefetch'].includes(doc.navigation as string))
    wrong('navigation must be "swap" or "prefetch".', 'navigation')
  if (doc.backends !== undefined && !Array.isArray(doc.backends))
    wrong('The backends must be a list.', 'backends')
  if (doc.origins !== undefined && !isObj(doc.origins))
    wrong('The origins must be an object.', 'origins')
  if (out.length > before) return
  out.push(...appKeyProblems(doc))
}

/** A rule's problem, copied field by field: a rule is outside code, so only the known fields, short and of the right type, reach the result. */
const known = (p: Problem, rule: string): Problem => ({
  code: p.code,
  message: p.message.slice(0, 500),
  ...(typeof p.nodeId === 'string' ? { nodeId: diagnosticId(p.nodeId) } : {}),
  ...(typeof p.path === 'string' ? { path: p.path.slice(0, 200) } : {}),
  ...(Array.isArray(p.allowed) &&
  p.allowed.length <= 50 &&
  p.allowed.every(a => typeof a === 'string')
    ? { allowed: p.allowed.map(a => a.slice(0, 40)) }
    : {}),
  rule,
})

/** Each rule gets its own copy of the document, and its problems are stamped with its name. */
export function runRules(doc: SiteDocument, reg: Registry, out: Problem[]) {
  for (const rule of reg.rules()) {
    try {
      const found: unknown = rule.check(structuredClone(doc))
      if (
        !Array.isArray(found) ||
        !found.every(
          p =>
            isObj(p) && oneOf(p.code, CODES) && typeof p.message === 'string',
        )
      )
        throw new Error('not problems')
      for (const p of found as Problem[]) out.push(known(p, rule.name))
    } catch {
      out.push({
        code: 'POLICY_VIOLATION',
        message: `The rule "${rule.name}" could not be applied.`,
        rule: rule.name,
      })
    }
  }
}

/** A field in a site-style entry or in the spacing scale that this version does not know. */
function unknownStyleFields(
  styles: unknown,
  bad: (message: string, path?: string) => void,
) {
  if (!isObj(styles)) return
  for (const [list, keys] of Object.entries(STYLE_ENTRY_KEYS)) {
    const entries = styles[list]
    if (Array.isArray(entries))
      entries.forEach((e: unknown, i) => {
        if (isObj(e))
          for (const k of Object.keys(e))
            if (!keys.has(k))
              bad(
                `A site style has a field this version does not know: ${k.slice(0, 40)}.`,
                `styles.${list}.${i}.${k.slice(0, 40)}`,
              )
      })
  }
  if (isObj(styles.space))
    for (const k of Object.keys(styles.space))
      if (!SPACE_KEYS.has(k))
        bad(
          `The spacing scale has a step this version does not know: ${k.slice(0, 40)}.`,
          `styles.space.${k.slice(0, 40)}`,
        )
}
