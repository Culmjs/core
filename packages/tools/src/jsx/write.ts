// `write`: the JSX of a page, header or footer -> the operations that make the tree so. Pure: it reads the document and returns operations;
// the server sends them through core `apply`, so every check core makes still runs.
import {
  defaultSiteStyles,
  find,
  FONTS,
  fontSlug,
  walk,
  type Node,
  type Problem,
  type Registry,
  type SiteDocument,
  type SiteStyles,
} from '@culmjs/core'
import { plan, type Allow } from '@culmjs/core/ops'
import { planTwice, type Ahead } from '@culmjs/core/internal/projection'
import { ID_RE, isObj } from '../shared.ts'
import { LOOK } from '../cli/blank.ts'
import { rewriteImageOps } from '../image/generate.ts'
import { JsxError, type El } from './parse.ts'
import { safeData, sourceElements, start, type Source } from './formats.ts'
import { KINDS } from '@culmjs/core'
import { treesOf } from './find.ts'
import { inJson, reconcile, want, type Plan, type Want } from './tree.ts'
import {
  colour,
  firstFamily,
  normalise,
  pxOf,
  splitLost,
  type FontNeed,
  type Warning,
} from './normalise.ts'

export type { Warning }
type Obj = Record<string, unknown>
function mergeFonts(list: unknown[]) {
  const merged = new Map<unknown, unknown>()
  for (const f of list) {
    const ref =
      isObj(f) && typeof f.google === 'string' ? `up:${fontSlug(f.google)}` : f
    const before = merged.get(ref)
    if (
      isObj(f) &&
      isObj(before) &&
      Array.isArray(f.weights) &&
      Array.isArray(before.weights)
    )
      merged.set(ref, {
        ...before,
        // an italic the author asked for stays strict, whichever entry comes first; one only the compiler asked for stays automatic
        ...(before.italic || f.italic
          ? {
              italic: true,
              autoItalic:
                (!before.italic || before.autoItalic) &&
                (!f.italic || f.autoItalic)
                  ? true
                  : undefined,
            }
          : {}),
        weights: [...new Set([...before.weights, ...f.weights])].sort(
          (a, b) => a - b,
        ),
      })
    else if (!merged.has(ref) || isObj(f)) merged.set(ref, f)
  }
  return [...merged.values()]
}
export type Tree = 'header' | 'footer' | { page: string }
export type Built =
  | {
      ok: true
      ops: Obj[]
      /** Every tree this write changes, in the order of the JSX. */
      trees: Tree[]
      /** The node replaced, in a write with a `target`. */
      target?: string
      plan: Plan
      offset: number
      /** The <Site> element, where the look's problems belong. */
      siteAt?: JsxError['at']
      /** Everything wrong in the JSX itself (an unknown element, a setting that is not one); the rest of the tree is still built. */
      errors: Problem[]
      /** Things that were written but will probably not look as meant; the write goes ahead. */
      warnings: Warning[]
    }
  | { ok: false; problems: Problem[] }

/** Two or more `width: "fill"` children of a row, none growing: they size by their content, not in equal parts. */
function fillWarnings(ws: Want[], out: Warning[] = []): Warning[] {
  for (const w of ws) {
    const row =
      w.kind === 'row' &&
      (w.layers.base as Obj | undefined)?.direction !== 'column'
    const fill = w.children.filter(
      c =>
        (c.layers.base as Obj | undefined)?.width === 'fill' &&
        !(c.extras.slot as Obj | undefined)?.grow,
    )
    if (row && fill.length > 1)
      out.push({
        message: `${fill.length} children of this row have width "fill"; they share the row by their content, not in equal parts. For equal parts use <Grid cols={${fill.length}}>, or slot={{grow:1}} on each child.`,
        jsx: { path: w.path, line: w.at.line, column: w.at.col },
      })
    fillWarnings(w.children, out)
  }
  return out
}

const problem = (
  message: string,
  jsx?: { line: number; col: number },
  path?: string,
) =>
  ({
    code: 'INVALID_OPERATION',
    message,
    ...(path ? { path } : {}),
    ...(jsx ? { jsx: { line: jsx.line, column: jsx.col } } : {}),
  }) as Problem
const jsxProblem = (e: JsxError) =>
  ({
    code: 'INVALID_OPERATION',
    message: e.message,
    jsx: {
      ...(e.path ? { path: e.path } : {}),
      line: e.at.line,
      column: e.at.col,
    },
  }) as Problem

/** The words for corners the compact write accepts, as a radius in px: the two agents write. */
const CORNER_WORDS: Record<string, number> = { soft: 8, rounded: 12 }

/** The site fonts a theme sets: the role `fonts` names, and the look field it becomes. */
const FONT_ROLES = [
  ['heading', 'headingFont'],
  ['body', 'bodyFont'],
  ['label', 'labelFont'],
] as const

/** `theme.text`: the text presets merged by id into the site's; `decl: null` takes one away. */
function textPresets(
  have: SiteStyles['text'],
  given: unknown,
  doc: SiteDocument,
): Obj[] {
  const bad = (message: string, path = '') =>
    new JsxError(message, start, `theme.text${path}`)
  if (!Array.isArray(given) || !given.length)
    throw bad(
      'theme.text takes a list of text styles: [{id:"lead", name:"Lead", decl:{size:22}}].',
    )
  let next: Obj[] = have.map(t => ({ ...t }))
  for (const [i, t] of (given as unknown[]).entries()) {
    const at = `[${i}]`
    if (!isObj(t) || typeof t.id !== 'string')
      throw bad('A text style needs an id.', at)
    const extra = Object.keys(t).find(k => !['id', 'name', 'decl'].includes(k))
    if (extra !== undefined)
      throw bad(
        `A text style has id, name and decl; "${extra.slice(0, 40)}" is not one.`,
        at,
      )
    const old = next.find(x => x.id === t.id)
    if (t.decl === null) {
      if (!old) throw bad(`There is no text style "${t.id}" to remove.`, at)
      const users: string[] = []
      for (const [, root] of treesOf(doc))
        walk(root, n => {
          if ((n.props as Obj | undefined)?.textStyle === t.id) users.push(n.id)
        })
      if (users.length)
        throw bad(
          `Text style "${t.id}" is used by ${users.length} ${users.length === 1 ? 'block' : 'blocks'} (${users.slice(0, 8).join(', ')}${users.length > 8 ? ', …' : ''}). Change ${users.length === 1 ? 'it' : 'them'} first.`,
          at,
        )
      next = next.filter(x => x !== old)
      continue
    }
    if (t.decl !== undefined && !isObj(t.decl))
      throw bad('decl is an object of style keys, or null to remove it.', at)
    if (!old && (t.name === undefined || t.decl === undefined))
      throw bad(`"${t.id}" is a new text style: give it a name and a decl.`, at)
    const decl: Obj = { ...(old?.decl as Obj | undefined), ...t.decl }
    for (const [k, v] of Object.entries(decl)) if (v === null) delete decl[k]
    if (decl.color !== undefined) decl.color = colour(decl.color) ?? decl.color
    const made = {
      ...old,
      id: t.id,
      ...(t.name === undefined ? {} : { name: t.name }),
      decl,
    }
    if (old) next[next.indexOf(old)] = made
    else next.push(made)
  }
  return next
}

/** `<Site fonts colors look />`: the setFonts, setLook and setSiteStyles that follow from it. */
function siteOps(
  el: El,
  doc: SiteDocument,
  registry: Registry,
  weights: (
    refs: Record<string, 'heading' | 'body'>,
    moved: (t: { id: string }) => unknown,
  ) => Record<'heading' | 'body', number[]>,
  theme?: unknown,
  conv: {
    convert?: boolean
    fetchFonts?: boolean
    say?: (message: string) => void
    /** The nodes this write brings, as JSON: a font they name is in use. */
    incoming?: string
    /** `theme.text`, as written. */
    text?: unknown
  } = {},
): Obj[] {
  const ops: Obj[] = []
  const a = (k: string) => el.attrs.get(k)
  for (const [k, v] of el.attrs)
    if (!['fonts', 'colors', 'look', 'values', 'liveSources'].includes(k))
      throw new JsxError(
        `<Site> has fonts, colors, look, values and liveSources; "${k}" is not one.${k === 'name' ? ' The name of the site is "name" in site.json, the site operation of culm mcp, or setSite of culm mcp --full.' : ''}`,
        v.at,
      )
  if (el.children.length || el.text !== undefined || el.parts)
    throw new JsxError(
      '<Site /> holds nothing between the tags: close it with /> and write the pages after it.',
      el.at,
    )
  const objOf = (k: string) => {
    const x = a(k)
    if (x && !isObj(x.value))
      throw new JsxError(`${k} must be an object: {{ ... }}.`, x.at)
    return x ? (x.value as Obj) : undefined
  }
  const look: Obj = { ...objOf('look') }
  // a look a plug-in ships replaces the site's: merging would leave the old look's accent, texture and styles behind. Any other look merges.
  const shipped = registry.looks().find(l => l.id === look.id)
  const fonts: Obj = { ...objOf('fonts') }
  /** The font role a theme change moves a text preset to, by the preset's id: the heading levels, title and heading follow the heading font, every other preset the body font. */
  const presetRole = (t: { id: string }) => {
    if (!isObj(theme)) return undefined
    if (/^(h[1-6]|title|heading)$/.test(t.id))
      return theme.headingFont !== undefined ? 'headingFont' : undefined
    // eyebrow and meta follow the label font, else the body font
    if (/^(eyebrow|meta)$/.test(t.id) && theme.labelFont !== undefined)
      return 'labelFont'
    return theme.bodyFont !== undefined ? 'bodyFont' : undefined
  }
  for (const [role, field] of FONT_ROLES) {
    if (look[field] !== undefined) {
      fonts[role] = look[field]
      delete look[field]
    } else if (
      shipped &&
      fonts[role] === undefined &&
      shipped[field] !== undefined
    ) {
      fonts[role] = shipped[field]
    }
    const value = fonts[role]
    if (typeof value === 'string' && !/^(?:sys|up|cat|google):/.test(value)) {
      const family = firstFamily(value)
      fonts[role] = family.startsWith('sys:')
        ? family
        : Object.hasOwn(FONTS, fontSlug(family)) && !conv.fetchFonts
          ? `cat:${fontSlug(family)}`
          : `google:${family}`
    }
  }
  if (look.corners !== undefined) {
    // the compact write also takes the words an author uses for rounded corners
    const key =
      typeof look.corners === 'string' ? look.corners.trim().toLowerCase() : ''
    const word =
      conv.convert && Object.hasOwn(CORNER_WORDS, key)
        ? CORNER_WORDS[key]
        : undefined
    const n =
      look.corners === 'square'
        ? 0
        : word !== undefined
          ? word
          : pxOf(look.corners)
    if (n === undefined || n < 0)
      throw new JsxError(
        conv.convert
          ? 'look.corners needs a nonnegative radius: "square", a number, "8px", or soft, rounded.'
          : 'look.corners needs a nonnegative radius, e.g. "square", 0 or "8px".',
        el.at,
        'look.corners',
      )
    if (word !== undefined && look.corners !== 'square')
      conv.say?.(
        `theme.value.corners ${JSON.stringify(look.corners)} was set as ${word}px; next time use a number or "8px".`,
      )
    look.corners = n
  }
  for (const k of [
    'brand',
    'ink',
    'bg',
    'accent',
    'darkBg',
    'darkInk',
    'darkBrand',
  ])
    if (look[k] !== undefined) look[k] = colour(look[k]) ?? look[k]
  if (typeof look.dark === 'boolean') look.dark = look.dark ? 'dark' : 'light'
  if (Object.keys(fonts).length) {
    const list: unknown[] = []
    const refs: Record<string, unknown> = {}
    const roles: Record<string, 'heading' | 'body'> = {}
    const later: [{ weights: number[] }, 'heading' | 'body'][] = []
    for (const [role, field] of FONT_ROLES) {
      const f = fonts[role]
      if (f === undefined) continue
      if (typeof f !== 'string')
        throw new JsxError(
          `fonts.${role} must be a text like "google:Roboto Slab" or "sys:serif".`,
          el.at,
        )
      if (f.startsWith('google:')) {
        const family = f.slice(7)
        if (!/^[A-Za-z0-9 ]{1,64}$/.test(family) || !fontSlug(family))
          throw new JsxError(
            `fonts.${role}: "${family}" is not a family name (letters, digits, spaces).`,
            el.at,
          )
        refs[field] = `up:${fontSlug(family)}`
        // the label has no weights of its own: it takes the body's
        const weighed = role === 'heading' ? role : 'body'
        roles[refs[field] as string] = weighed
        const entry = { google: family, weights: [] as number[] }
        later.push([entry, weighed])
        list.push(entry)
      } else {
        refs[field] = f
        list.push(f)
      }
    }
    const wt = weights(roles, presetRole)
    for (const [entry, role] of later) entry.weights = wt[role]
    for (const k of Object.keys(fonts))
      if (!FONT_ROLES.some(([role]) => role === k))
        throw new JsxError(
          `fonts has heading, body and label; "${k}" is not one.`,
          a('fonts')!.at,
        )
    // an up: font the look no longer names and nothing else in the site uses leaves the list (its files stay, for a restore)
    const named = Object.values({ ...(shipped ?? doc.look), ...refs })
    // the text presets a theme font rewrites below no longer name the old one
    const presets = (doc.styles?.text ?? []).filter(t => !presetRole(t))
    const used =
      JSON.stringify({
        ...doc,
        fonts: 0,
        look: 0,
        styles: doc.styles && { ...doc.styles, text: presets },
      }) + (conv.incoming ?? '')
    const keep = doc.fonts.filter(
      f =>
        !Object.values(refs).includes(f) &&
        !(
          typeof f === 'string' &&
          f.startsWith('up:') &&
          !named.includes(f) &&
          !used.includes(JSON.stringify(f))
        ),
    )
    ops.push({ op: 'setFonts', fonts: mergeFonts([...list, ...keep]) })
    Object.assign(look, refs)
  }
  if (Object.keys(look).length)
    ops.push({ op: 'setLook', look: { ...(shipped ?? doc.look), ...look } })
  const colors = objOf('colors')
  if (colors) {
    const have = (doc.styles ?? defaultSiteStyles(doc.look)).colors
    const next = have.map(c => ({ ...c }))
    for (const [id, value] of Object.entries(colors)) {
      if (!id)
        throw new JsxError(
          'A colour needs a name: colors.<name> is "#rrggbb".',
          a('colors')!.at,
        )
      // "#rrggbb", or { value, darkValue? } for a colour that changes in the dark scheme
      const spec = isObj(value) ? value : { value }
      for (const k of Object.keys(spec))
        if (k !== 'value' && k !== 'darkValue')
          throw new JsxError(
            `colors.${id} has value and darkValue; "${k}" is not one.`,
            a('colors')!.at,
          )
      for (const k of ['value', 'darkValue'])
        if (
          spec[k] !== undefined
            ? typeof spec[k] !== 'string' &&
              !(k === 'darkValue' && spec[k] === null)
            : k === 'value'
        )
          throw new JsxError(
            `colors.${id}${isObj(value) ? `.${k}` : ''} must be a #rrggbb text${isObj(value) ? (k === 'darkValue' ? ', or null' : '') : ', or { value, darkValue }'}.`,
            a('colors')!.at,
          )
      const made = {
        value: (colour(spec.value) ?? spec.value) as never,
        ...(spec.darkValue === undefined || spec.darkValue === null
          ? {}
          : { darkValue: (colour(spec.darkValue) ?? spec.darkValue) as never }),
      }
      const c = next.find(x => x.id === id)
      if (c) {
        Object.assign(c, made)
        // darkValue: null clears the dark value
        if (spec.darkValue === null) delete c.darkValue
      } else
        next.push({ id, name: id[0]!.toUpperCase() + id.slice(1), ...made })
    }
    ops.push({ op: 'setSiteStyles', styles: { colors: next } })
  }
  if (isObj(theme) && doc.styles) {
    // Registered blocks may refer to named colours and text presets instead of
    // look tokens. Keep only the explicitly changed roles in sync.
    const preset: Obj = {}
    if (FONT_ROLES.some(([, field]) => theme[field] !== undefined)) {
      preset.text = doc.styles.text.map(t => {
        const role = presetRole(t)
        return role ? { ...t, decl: { ...t.decl, font: look[role] } } : t
      })
    }
    const existing = ops.find(op => op.op === 'setSiteStyles')
    if (['brand', 'ink', 'bg', 'accent'].some(k => theme[k] !== undefined)) {
      const palette =
        (existing?.styles as { colors: typeof doc.styles.colors } | undefined)
          ?.colors ?? doc.styles.colors
      preset.colors = palette.map(c => {
        const role = c.id === 'canvas' ? 'bg' : c.id
        return ['brand', 'ink', 'bg', 'accent'].includes(role) &&
          theme[role] !== undefined &&
          colors?.[c.id] === undefined
          ? { ...c, value: look[role] }
          : c
      })
    }
    if (Object.keys(preset).length) {
      if (existing) Object.assign(existing.styles as Obj, preset)
      else ops.push({ op: 'setSiteStyles', styles: preset })
    }
  }
  if (conv.text !== undefined) {
    const existing = ops.find(op => op.op === 'setSiteStyles')
    const have =
      (existing?.styles as Partial<SiteStyles> | undefined)?.text ??
      (doc.styles ?? defaultSiteStyles({ ...doc.look, ...look })).text
    const text = textPresets(have, conv.text, doc)
    if (existing) Object.assign(existing.styles as Obj, { text })
    else ops.push({ op: 'setSiteStyles', styles: { text } })
  }
  // the site's values and live sources, as the lists the operations replace
  for (const [k, op, key] of [
    ['values', 'setValues', 'values'],
    ['liveSources', 'setLiveSources', 'sources'],
  ] as const) {
    const x = a(k)
    if (!x) continue
    if (!Array.isArray(x.value))
      throw new JsxError(`${k} must be a list: {[ ... ]}.`, x.at)
    ops.push({ op, [key]: x.value })
  }
  return ops
}

/**
 * The font weights (100 to 900) each role of the site writes, found in the wants and the site's text styles. A heading Text (h1 to h6), and any
 * node whose `font` is the role's family, counts for that role; everything else is body. Both roles always get 400 and 700; a weight the
 * family lacks is skipped by the fetch, so asking for too many is harmless but asking for the wrong role's is not needed.
 */
function weightsByRole(wants: Want[], doc: SiteDocument) {
  const found = { heading: new Set([400, 700]), body: new Set([400, 700]) }
  const ok = (x: unknown): x is number =>
    typeof x === 'number' && x % 100 === 0 && x >= 100 && x <= 900
  const fonts = (n: { layers?: Obj }) =>
    Object.values(n.layers ?? {}).flatMap(l =>
      isObj(l) && typeof l.font === 'string' ? [l.font] : [],
    )
  const weights = (n: { layers?: Obj; props?: Obj }) => [
    ...Object.values(n.layers ?? {}).flatMap(l =>
      isObj(l) && ok(l.weight) ? [l.weight] : [],
    ),
    // a mark inside a Text (<b>, a style on a <span>) has a weight of its own
    ...(Array.isArray(n.props?.runs)
      ? (n.props.runs as unknown[])
      : []
    ).flatMap(r =>
      isObj(r) && isObj(r.style) && ok(r.style.weight) ? [r.style.weight] : [],
    ),
  ]
  const walk = (ws: Want[], refs: Record<string, 'heading' | 'body'>) => {
    for (const w of ws) {
      const own = fonts(w)
        .map(f => refs[f])
        .find(Boolean)
      const role =
        own ??
        (w.kind === 'text' && /^h[1-6]$/.test(String(w.props.level))
          ? 'heading'
          : 'body')
      for (const x of weights(w)) found[role].add(x)
      walk(w.children, refs)
    }
  }
  return (
    refs: Record<string, 'heading' | 'body'>,
    moved: (t: { id: string }) => unknown,
  ) => {
    walk(wants, refs)
    for (const t of doc.styles?.text ?? []) {
      // the same roles a theme font moves the presets by; a preset left on a font this write names weighs on that font
      const own = /^(h[1-6]|title|heading)$/.test(t.id) ? 'heading' : 'body'
      const role = (!moved(t) && t.decl.font && refs[t.decl.font]) || own
      if (ok(t.decl.weight)) found[role].add(t.decl.weight)
    }
    const sorted = (x: Set<number>) => [...x].sort((a, b) => a - b)
    return { heading: sorted(found.heading), body: sorted(found.body) }
  }
}

const SITE_PARTS = ['Header', 'Footer', 'Page']
const pageIdOf = (path: string) =>
  path === '/'
    ? 'home'
    : path
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 20)

/** What one tree is to hold, in the author's words. */
type Raw = {
  key: 'header' | 'footer' | { page: string; title?: string; slug?: string }
  wants: Want[]
  /** A write with `target`: the node replaced, its parent and its place there. */
  tgt?: { parent: Node; old: Node; shift: number }
}
const findParent = (n: Node, id: string): Node | undefined => {
  for (const c of n.children ?? []) {
    if (c.id === id) return n
    const r = findParent(c, id)
    if (r) return r
  }
}

/** Whether the site holds italic text after the ops: a run or a decl layer with `italic: true`, in the document or in the ops (a font entry's own `italic` is not text). */
export function usesItalic(doc: SiteDocument, ops: Obj[]): boolean {
  const walk = (v: unknown): boolean =>
    Array.isArray(v)
      ? v.some(walk)
      : isObj(v) && (v.italic === true || Object.values(v).some(walk))
  return walk(doc) || ops.some(o => o.op !== 'setFonts' && walk(o))
}

/** The Google families a write adds get their italic faces when the site uses italic text; `autoItalic` marks the request as Culm's own, so a family with no italic keeps its upright faces. shortcut: italic text added later, under a family fetched earlier, does not refetch its italic face; upgrade when the writer can read held fonts. */
export function italicFonts(ops: Obj[], doc: SiteDocument): void {
  if (!ops.some(o => o.op === 'setFonts') || !usesItalic(doc, ops)) return
  for (const o of ops)
    if (o.op === 'setFonts')
      o.fonts = (o.fonts as unknown[]).map(f =>
        isObj(f) && typeof f.google === 'string' && f.italic === undefined
          ? { ...f, italic: true, autoItalic: true }
          : f,
      )
}

export function buildWrite(...args: Parameters<typeof build>): Built {
  const b = build(...args)
  if (args[2].json === undefined) return b
  const say = <T extends { message: string }>(x: T): T => ({
    ...x,
    message: inJson(x.message),
  })
  return b.ok
    ? { ...b, errors: b.errors.map(say), warnings: b.warnings.map(say) }
    : { ok: false, problems: b.problems.map(say) }
}
function build(
  doc: SiteDocument,
  registry: Registry,
  a: Source & {
    page?: string
    theme?: unknown
    title?: string
    path?: string
    target?: string
    append?: boolean
    /** Put the one block of the source in the place of this one, on `page`; with `use`, as that use of a piece. */
    replace?: { id: string; use?: Obj }
  },
  opts: {
    convert?: boolean
    fetchFonts?: boolean
    /** The rest of the batch this write is one edit of, as JSON: a font it names stays in use. */
    batch?: string
  } = {},
): Built {
  let els: El[]
  /** What the site's palette and text presets are synced to: the theme as written, or as converted. */
  let theme: unknown = a.theme
  let presets: unknown
  const errs: JsxError[] = []
  const warns: Warning[] = []
  try {
    els = sourceElements(a, errs, warns)
    if (a.theme !== undefined) {
      if (!isObj(a.theme))
        throw new JsxError('theme must be an object.', start, 'theme')
      safeData(a.theme, 'theme')
      const { text, ...given } = a.theme
      presets = text
      theme = given
      if (els[0]?.name === 'Site' && els[0].attrs.has('look'))
        throw new JsxError(
          'Supply theme or Site.look, not both.',
          start,
          'theme',
        )
      if (els[0]?.name !== 'Site')
        els.unshift({ name: 'Site', at: start, attrs: new Map(), children: [] })
      const site = els[0]!.attrs
      if (!opts.convert) site.set('look', { at: start, value: given })
      else {
        // An agent writes the Site props inside `theme`: colors and fonts go where they belong, and the reply says so.
        const { colors, fonts, ...look } = given
        const say = (message: string) =>
          warns.push({
            message,
            jsx: { path: 'theme', line: start.line, column: start.col },
          })
        if (isObj(colors) && !site.has('colors')) {
          const rest: Obj = {}
          const kept: string[] = []
          let tokens = false
          for (const [k, v] of Object.entries(colors)) {
            // a colour with a dark value is a site colour, never the look's token
            if (!['brand', 'ink', 'bg', 'accent'].includes(k) || isObj(v))
              rest[k] = v
            else if (!(k in look)) {
              look[k] = v
              tokens = true
            } else {
              rest[k] = v
              kept.push(k)
            }
          }
          if (Object.keys(rest).length)
            site.set('colors', { at: start, value: rest })
          if (tokens || kept.length)
            say(
              'theme.colors was applied (brand, ink, bg, accent to the look; other keys as site colours); next time use theme {brand, ink, bg}.' +
                (kept.length
                  ? ` theme.colors.${kept.join(', ')} stayed a site colour because theme.${kept.join(', ')} already sets the look.`
                  : ''),
            )
        } else if (colors !== undefined) look.colors = colors
        if (
          isObj(fonts) &&
          Object.keys(fonts).every(k => FONT_ROLES.some(([role]) => role === k))
        ) {
          let changed = false
          for (const [role, field] of FONT_ROLES)
            if (fonts[role] !== undefined && !(field in look)) {
              look[field] = fonts[role]
              changed = true
            }
          if (changed)
            say(
              'theme.fonts was applied as the site fonts; next time use theme {headingFont, bodyFont}.',
            )
        } else if (fonts !== undefined) look.fonts = fonts
        site.set('look', { at: start, value: look })
        theme = look
      }
    }
  } catch (e) {
    if (e instanceof JsxError) return { ok: false, problems: [jsxProblem(e)] }
    throw e
  }
  const first = els[0]?.name === 'Site' ? els.shift()! : undefined
  const siteMode = els.some(e => SITE_PARTS.includes(e.name))
  const refuse = (
    message: string,
    at?: JsxError['at'],
    path?: string,
  ): Built => ({
    ok: false,
    problems: [
      at
        ? jsxProblem(new JsxError(message, at, path))
        : problem(message, undefined, path),
    ],
  })
  const wantsOf = (list: El[], prefix: string) =>
    list.flatMap((e, i) => {
      const w = want(e, i, prefix, errs, warns, registry, opts.convert)
      return w ? [w] : []
    })

  const raws: Raw[] = []
  let target = a.target
  if (
    a.append &&
    (siteMode || a.target !== undefined || !a.page || !els.length)
  )
    return refuse(
      'append takes a page id and one or more section elements.',
      undefined,
      'append',
    )
  if (siteMode) {
    if (a.target !== undefined)
      return refuse(
        'A write with target takes one element, not <Header>, <Footer> or <Page>.',
        undefined,
        'target',
      )
    const seen = new Set<string>()
    for (const [i, e] of els.entries()) {
      if (!SITE_PARTS.includes(e.name))
        return refuse(
          `A whole-site write holds <Site>, <Header>, <Footer> and <Page> only; <${e.name}> goes inside one of them.`,
          e.at,
        )
      const prefix = `${e.name}[${i}]`
      if (e.text !== undefined || e.parts)
        return refuse(`<${e.name}> holds elements, not text.`, e.at, prefix)
      const known = e.name === 'Page' ? ['id', 'path', 'title'] : []
      for (const [k, v] of e.attrs)
        if (!known.includes(k))
          return refuse(
            e.name === 'Page'
              ? `<Page> has id, path and title; "${k}" is not one.`
              : `<${e.name}> has no attributes; "${k}" is not one.`,
            v.at,
            prefix,
          )
      let key: Raw['key']
      if (e.name === 'Page') {
        const text = (k: string) => {
          const v = e.attrs.get(k)
          if (v && typeof v.value !== 'string')
            throw new JsxError(`${k} must be a text.`, v.at, prefix)
          return v?.value as string | undefined
        }
        try {
          const path =
            text('path') ??
            a.path ??
            (a.page
              ? (doc.pages.find(p => p.id === a.page)?.slug ??
                (a.page === 'home' ? '/' : `/${a.page}`))
              : '/')
          const title = text('title')
          key = {
            page:
              text('id') ??
              a.page ??
              doc.pages.find(p => p.slug === path)?.id ??
              pageIdOf(path),
            ...(title !== undefined || a.title !== undefined
              ? { title: title ?? a.title }
              : {}),
            slug: path,
          }
        } catch (x) {
          if (x instanceof JsxError)
            return { ok: false, problems: [jsxProblem(x)] }
          throw x
        }
      } else key = e.name.toLowerCase() as 'header' | 'footer'
      const id = typeof key === 'string' ? key : key.page
      if (seen.has(id))
        return refuse(`"${id}" is written twice in this write.`, e.at, prefix)
      seen.add(id)
      raws.push({ key, wants: wantsOf(e.children, prefix) })
    }
  } else if (target !== undefined) {
    if (els.length !== 1)
      return refuse(
        'A write with target holds exactly one element: the one that replaces it.',
        els[1]?.at,
      )
    const trees: [Raw['key'], Node][] = [
      ['header', doc.header],
      ['footer', doc.footer],
      ...doc.pages.map(p => [{ page: p.id }, p.root] as [Raw['key'], Node]),
    ]
    if (
      target.endsWith('.root') &&
      !trees.some(([, root]) => findParent(root, target!))
    )
      target = target.slice(0, -5)
    for (const [key, root] of trees) {
      const parent = findParent(root, target)
      if (!parent) continue
      const name = typeof key === 'string' ? key : key.page
      if (typeof a.page === 'string' && a.page !== name)
        return refuse(
          `"${a.target}" is in "${name}", not in "${a.page}"; leave page out.`,
          undefined,
          'page',
        )
      const old = parent.children!.find(c => c.id === target)!
      const wants = wantsOf(els, '')
      if (wants[0] && wants[0].id === undefined) wants[0].id = target
      raws.push({
        key,
        wants,
        tgt: { parent, old, shift: parent.children!.indexOf(old) },
      })
      break
    }
    if (!raws.length) {
      const rootHit = trees.find(
        ([, root]) => root.id === a.target || root.id === target,
      )
      if (rootHit) {
        const treeName =
          typeof rootHit[0] === 'string' ? rootHit[0] : rootHit[0].page
        return refuse(
          `"${a.target}" is the root of "${treeName}" and cannot be targeted directly; use page: "${treeName}" instead of target.`,
          undefined,
          'target',
        )
      }
      return refuse(
        `There is no node with id "${a.target}". Use find to get the id.`,
        undefined,
        'target',
      )
    }
  } else if (!first || els.length) {
    const page =
      a.page ??
      (a.html !== undefined || a.json !== undefined ? 'home' : undefined)
    if (typeof page !== 'string')
      return refuse(
        'page must be a page id, "header" or "footer".',
        undefined,
        'page',
      )
    raws.push({
      key:
        page === 'header' || page === 'footer'
          ? page
          : {
              page,
              ...(a.title !== undefined ? { title: a.title } : {}),
              ...(a.path !== undefined ? { slug: a.path } : {}),
            },
      wants: wantsOf(els, ''),
    })
  }

  const all = raws.flatMap(r => r.wants)
  // CSS-style values into Culm's forms (a font the site lacks is added to its fonts)
  const siteRefs = new Set<string>()
  const fa = first?.attrs.get('fonts')?.value
  if (isObj(fa))
    for (const v of Object.values(fa))
      if (typeof v === 'string')
        siteRefs.add(v.startsWith('google:') ? `up:${fontSlug(v.slice(7))}` : v)
  const la = first?.attrs.get('look')?.value
  if (isObj(la)) {
    const shippedLook = registry.looks().find(l => l.id === la.id)
    for (const [, field] of FONT_ROLES) {
      const v = la[field] ?? shippedLook?.[field]
      if (typeof v === 'string')
        siteRefs.add(v.startsWith('google:') ? `up:${fontSlug(v.slice(7))}` : v)
    }
  }
  const needs = new Map<string, FontNeed | 'cat'>()
  const aliases = new Map<string, { count: number; first: Warning }>()
  normalise(all, {
    doc,
    registry,
    siteRefs,
    warns,
    needs,
    convert: opts.convert,
    fetchFonts: opts.fetchFonts,
    aliases,
  })
  if (aliases.size)
    warns.push({
      message:
        `CSS names were read as style keys: ${[...aliases].map(([k, a]) => `${k} (${a.count})`).join(', ')}. Write the style keys to skip this warning.`.slice(
          0,
          220,
        ),
      jsx: [...aliases.values()][0]!.first.jsx,
    })

  let site: Obj[] = []
  let siteAt: JsxError['at'] | undefined
  // a new site's page is white, as a page written in CSS is (LOOK's off-white is for sites that never had a write)
  const base =
    doc.look.bg === LOOK.bg
      ? { ...doc, look: { ...doc.look, bg: '#ffffff' } }
      : doc
  if (first) {
    siteAt = first.at
    try {
      site = siteOps(first, base, registry, weightsByRole(all, doc), theme, {
        convert: opts.convert,
        fetchFonts: opts.fetchFonts,
        text: presets,
        incoming: JSON.stringify(all) + (opts.batch ?? ''),
        say: message =>
          warns.push({
            message,
            jsx: { path: 'theme', line: first.at.line, column: first.at.col },
          }),
      })
    } catch (e) {
      if (!(e instanceof JsxError)) throw e
      errs.push(new JsxError(e.message, e.at, e.path ?? 'Site[0]'))
    }
  }
  // the site centres a block with a max width, as a web page does
  const pre: Obj[] = [
    ...(doc.centreMaxWidth ? [] : [{ op: 'setSite', centreMaxWidth: true }]),
    ...(base !== doc && !site.some(o => o.op === 'setLook')
      ? [{ op: 'setLook', look: base.look }]
      : []),
    ...site,
  ]
  if (needs.size) {
    const added = [...needs].map(([ref, n]) =>
      n === 'cat'
        ? ref
        : {
            google: n.family,
            weights: [...n.weights].sort((x, y) => x - y),
            // inferred from the text, so a family with no italic keeps its upright faces
            ...(n.italic ? { italic: true, autoItalic: true } : {}),
          },
    )
    const op = pre.find(o => o.op === 'setFonts')
    if (op) op.fonts = mergeFonts([...(op.fonts as unknown[]), ...added])
    else pre.push({ op: 'setFonts', fonts: [...doc.fonts, ...added] })
  }

  // where each tree's root is, and what comes before its operations
  type Spec = { tree: Tree; root: Node; pre: Obj[]; raw: Raw }
  const specs: Spec[] = []
  const adds: Obj[] = []
  for (const raw of raws) {
    const { key } = raw
    if (raw.tgt) {
      const tree: Tree = typeof key === 'string' ? key : { page: key.page }
      specs.push({
        tree,
        root: { ...raw.tgt.parent, children: [raw.tgt.old] },
        pre: [],
        raw,
      })
    } else if (typeof key === 'string') {
      const root = doc[key]
      const stripped: Obj[] = []
      // the blank site's header and footer are padded, ruled, centred; JSX cannot reach the root, so the author's first element fills the bar
      if (!a.append)
        for (const L of ['base', 'tablet', 'phone'] as const) {
          const have = (root.style?.[L] ?? {}) as Obj
          const decl = Object.fromEntries(
            ['padding', 'border', 'align']
              .filter(k => have[k] !== undefined)
              .map(k => [k, null]),
          )
          if (Object.keys(decl).length)
            stripped.push({
              op: 'setStyle',
              tree: key,
              id: root.id,
              layer: L,
              decl,
            })
        }
      specs.push({ tree: key, root, pre: stripped, raw })
    } else {
      if (!ID_RE.test(key.page))
        return refuse(
          'page must be "header", "footer" or a page id of 1 to 20 lowercase letters or digits.',
          undefined,
          'page',
        )
      const have = doc.pages.find(p => p.id === key.page)
      if (have) {
        const set: Obj = {}
        if (key.title !== undefined && key.title !== have.title)
          set.title = key.title
        if (key.slug !== undefined && key.slug !== have.slug)
          set.slug = key.slug
        specs.push({
          tree: { page: key.page },
          root: have.root,
          pre: Object.keys(set).length
            ? [{ op: 'setPage', page: key.page, ...set }]
            : [],
          raw,
        })
      } else {
        adds.push({
          op: 'addPage',
          page: key.page,
          title: key.title ?? key.page[0]!.toUpperCase() + key.page.slice(1),
          slug: key.slug ?? (key.page === 'home' ? '/' : `/${key.page}`),
          inMenu: true,
        })
        specs.push({
          tree: { page: key.page },
          root: undefined as never,
          pre: [],
          raw,
        })
      }
    }
  }
  if (adds.length) {
    // the new pages' root ids are core's to choose: ask it, with all the pages at once
    const r = plan(doc, registry, {
      site: 'x',
      baseRevision: 0,
      key: 'x',
      ops: adds as never[],
    })
    if (!r.ok) return { ok: false, problems: r.problems }
    for (const sp of specs)
      if (!sp.root && typeof sp.tree === 'object')
        sp.root = r.doc.pages.find(
          p => p.id === (sp.tree as { page: string }).page,
        )!.root
  }
  // the ids already taken in the id space of header, footer and pages
  const used = new Set<string>()
  const nodes = new Map<string, Node>()
  const collect = (n: Node) => {
    used.add(n.id)
    nodes.set(n.id, n)
    n.children?.forEach(collect)
  }
  for (const r of [doc.header, doc.footer, ...doc.pages.map(p => p.root)])
    collect(r)
  const entries: Plan['entries'] = [...pre, ...adds].map(op => ({ op }))
  const byId = new Map<string, Want>()
  const kinds = new Map<string, string>()
  // the ids written that are stored under another, and those of the blocks that stay what they are
  const stored = new Set<string>()
  const kept = new Set<string>()
  for (const sp of specs) {
    used.add(sp.root.id)
    const swap = a.replace
    const old = swap && find(sp.root, swap.id)
    if (swap && old) {
      const stays = !isObj(a.json) || a.json.children === undefined
      // the ids of what goes are free for what comes
      walk(stays ? { ...old, children: [] } : old, n => void used.delete(n.id))
      delete sp.raw.wants[0]!.id
    }
    entries.push(...sp.pre.map(op => ({ op })))
    // Reconcile new sections against an empty slice, not against existing siblings.
    const made = reconcile(
      sp.tree,
      a.append || swap ? { ...sp.root, children: [] } : sp.root,
      sp.raw.wants,
      used,
      errs,
      // an optional part of a block's look: it comes back through the block's setting, never under a new id
      id => {
        const block = nodes.get(id.slice(0, id.indexOf('.')))
        const b = block?.origin && registry.block(block.origin.block)
        const part = id.slice(id.indexOf('.') + 1)
        const look = b?.looks.find(l => l.id === block!.origin!.look)
        if (!look?.optional?.includes(part)) return undefined
        const s = b!.settings.find(s =>
          s.actions?.some(
            x =>
              x.do === 'choose' &&
              Object.values(x.options).some(o => o.parts?.includes(part)),
          ),
        )
        return `"${id}" is an optional part of the block ${block!.id} and a write cannot put it back: ${s ? `turn it on with the block's setting "${s.key}"` : "it comes back only through the block's setting"}.`
      },
    )
    const shift = a.append ? (sp.root.children?.length ?? 0) : sp.raw.tgt?.shift
    if (shift)
      // the replaced node's place among its siblings
      for (const e of made.entries)
        if (
          (e.op.op === 'add' || e.op.op === 'move') &&
          e.op.parent === sp.root.id
        )
          e.op.index = (e.op.index as number) + shift
    if (swap)
      for (const e of made.entries) {
        const node = e.op.node as Obj
        delete node.id
        if (isObj(a.json) && Array.isArray(a.json.children))
          node.children ??= []
        e.op = {
          op: 'replace',
          tree: sp.tree,
          id: swap.id,
          node: { ...node, ...swap.use },
        }
        made.byId.set(swap.id, e.want!)
      }
    entries.push(...made.entries)
    for (const { from, want: w } of made.renamed) {
      stored.add(from)
      warns.push({
        message: `${w.path}: id "${from}" is stored as "${w.id}", ${
          !ID_RE.test(from)
            ? 'since an id is 1 to 20 lower-case letters and digits'
            : 'since another block has that id'
        }.`,
        jsx: { path: w.path, line: w.at.line, column: w.at.col },
      })
    }
    made.byId.forEach((w, id) => byId.set(id, w))
    made.kept.forEach(id => kept.add(id))
    made.kinds.forEach((k, id) => kinds.set(id, k))
  }
  const ops = entries.map(e => e.op)
  for (const op of ops)
    // of the one block of an op `replace`, `mcp/replaced.ts` says what goes
    if (op.op === 'remove' || (op.op === 'replace' && !a.replace))
      walk(nodes.get(op.id as string)!, n => {
        // a block of another kind in a page takes its place, not what it accepted; those in it are judged by their own operation
        const gone = op.op === 'remove' ? !kept.has(n.id) : n.id === op.id
        if (n.accept && gone)
          warns.push({
            message: `"${n.id}" is gone, and with it the findings it accepted (${Object.keys(n.accept).join(', ')}): ${
              byId.has(n.id) || stored.has(n.id)
                ? 'the block written with its id is of another kind, in another tree, or one of two with that id, and accepts none.'
                : `write the block with id="${n.id}" to keep them.`
            }`,
            jsx: { path: n.id, line: start.line, column: start.col },
          })
      })
  if (opts.fetchFonts) italicFonts(ops, doc)
  if (
    base !== doc &&
    isObj(a.theme) &&
    a.theme.bg === undefined &&
    // a shipped look brings its own
    pre.some(
      o => o.op === 'setLook' && isObj(o.look) && o.look.bg === '#ffffff',
    )
  )
    warns.push({
      message:
        'The page background is now white (#ffffff), as this site had not been written before: give bg in theme for another.',
      jsx: { path: 'theme', line: start.line, column: start.col },
    })
  // a page pasted as HTML was written for a browser, not for Culm: what it loses stays a warning
  const lost =
    'html' in a && a.html !== undefined ? undefined : splitLost(warns)
  return {
    ok: true,
    ops,
    trees: specs.map(sp => sp.tree),
    ...(target !== undefined ? { target } : {}),
    plan: { entries, byId, kinds },
    offset: 0,
    ...(siteAt ? { siteAt } : {}),
    errors: [...errs.map(jsxProblem), ...(lost?.problems ?? [])],
    warnings: [...(lost?.warnings ?? warns), ...fillWarnings(all)],
  }
}

const STYLE_LAYER = /^style\.(\w+)\.(\w+)/
const nameOfKind = (k: string) =>
  k
    .split('-')
    .map(s => s[0]!.toUpperCase() + s.slice(1))
    .join('')

// shortcut: a private copy of core's WCAG contrast and mix (core does not export them, and the public names are pinned); delete it if core exports them.
const luminance = (h: string) => {
  const [r, g, b] = [1, 3, 5].map(i => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}
const mix = (a: string, b: string, t: number) =>
  '#' +
  [1, 3, 5]
    .map(i =>
      Math.round(
        parseInt(a.slice(i, i + 2), 16) * (1 - t) +
          parseInt(b.slice(i, i + 2), 16) * t,
      )
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')

/** The compact write's refusal of a look that fails the contrast rule, with the rule, the way out, and a colour that passes. */
export function contrastHint(
  p: Problem,
  look?: { brand?: string; ink?: string; bg?: string },
): Problem {
  const m = /^In (light|dark), the (.*) is too faint on the background: /.exec(
    p.message,
  )
  if (!m) return p
  // A passing colour is offered for the light palette only: the dark one is derived from it.
  const key =
    m[2] === 'brand colour'
      ? 'brand'
      : m[2] === 'text colour'
        ? 'ink'
        : undefined
  const c = key && look?.[key]
  const bg = look?.bg
  const HEXC = /^#[0-9a-f]{6}$/i
  let fix: string | undefined
  if (m[1] === 'light' && c && bg && HEXC.test(c) && HEXC.test(bg)) {
    const to =
      contrast(bg, '#000000') >= contrast(bg, '#ffffff') ? '#000000' : '#ffffff'
    for (let t = 0.05; t <= 1.0001 && !fix; t += 0.05)
      if (contrast(mix(c, to, t), bg) >= 4.5) fix = mix(c, to, t)
  }
  return {
    ...p,
    message: `${p.message} Pick a darker colour or a lighter background (in dark, the reverse).${fix ? ` For example ${key} ${fix} on ${bg}.` : ''}`,
  }
}

/** A problem of core with the element and the place in the JSX it belongs to, and a way to put it right where one is known. */
export function locate(b: Extract<Built, { ok: true }>, p: Problem): Problem {
  const x = p as Problem & { fix?: string; jsx?: unknown }
  const entry = p.op === undefined ? undefined : b.plan.entries[p.op - b.offset]
  let w: Want | undefined = p.nodeId ? b.plan.byId.get(p.nodeId) : undefined
  if (!w && p.op !== undefined) {
    w = entry?.want
    const m = /^node((?:\.children\.\d+)*)/.exec(p.path ?? '')
    if (w && m?.[1])
      for (const i of m[1].split('.children.').slice(1))
        w = w.children[Number(i)] ?? w
  }
  const kind = w?.kind ?? (p.nodeId ? b.plan.kinds.get(p.nodeId) : undefined)
  const spec = kind ? KINDS[kind as keyof typeof KINDS] : undefined
  const style = STYLE_LAYER.exec(p.path ?? '')
  if (spec && style) {
    const key = style[2]!
    if (/not a style property|does not apply/.test(p.message))
      x.fix =
        Object.hasOwn(spec.props, key) || /^(tablet|phone)?[cC]ols$/.test(key)
          ? `"${key}" is a setting, not a style: write it as an attribute of <${nameOfKind(kind!)}> (${Object.keys(spec.props).join(', ')}).`
          : `<${nameOfKind(kind!)}> takes these styles: ${spec.styles.join(', ')}.`
  }
  if (p.path?.endsWith('.font') && !x.fix)
    x.fix = `Set a Google family once in ${w?.path.startsWith('json') ? 'the theme, {headingFont:"google:Name",bodyFont:"google:Name"},' : '<Site fonts={{ heading: "google:Name", body: "google:Name" }} />'} and write it in a style as font: "up:name-in-lower-case-dashes"; sys:sans, sys:serif and sys:mono need nothing.`
  if (p.path === 'look' && b.siteAt)
    x.jsx = { path: 'Site[0]', line: b.siteAt.line, column: b.siteAt.col }
  else if (w) x.jsx = { path: w.path, line: w.at.line, column: w.at.col }
  if (p.rule === 'required' && p.nodeId && !w && b.plan.kinds.has(p.nodeId))
    x.fix = `Keep it: write <${nameOfKind(b.plan.kinds.get(p.nodeId)!)} id="${p.nodeId}" ... /> inside this tree (read format jsx shows it); its place and the layout round it are yours.`
  if (
    /must be 1 to 20 lowercase letters and digits/.test(p.message) &&
    p.nodeId?.includes('.')
  )
    x.fix =
      'An id with a dot lives inside the block the tree came with. Keep the first element of the read (its id has no dot, such as "hd") as the top element and put the rest inside it.'
  if (/cannot hold other nodes/.test(p.message))
    x.fix =
      'A Text, Image, Icon, Divider, Menu or Field holds no elements; put them beside it.'
  if (x.fix && w?.path.startsWith('json')) x.fix = inJson(x.fix)
  // Core/veto paths remain canonical. Validation of the projected document
  // belongs to the compact item that emitted the failing operation.
  return {
    ...x,
    ...(entry?.editIndex !== undefined && { op: entry.editIndex }),
    ...(entry?.editPath &&
      p.code !== 'POLICY_VIOLATION' && {
        path: entry.editPath + (p.path ? '.' + p.path : ''),
      }),
  }
}

/** Every problem of a write at once: what is wrong in the JSX itself, then what core refuses when the rest is checked as `apply` checks it. Sorted by place. */
export function diagnose(
  b: Extract<Built, { ok: true }>,
  doc: SiteDocument,
  registry: Registry,
  allow?: Allow,
  /** Told the plan of a batch core takes. */
  told?: (made: Ahead) => void,
): Problem[] {
  const out = [...b.errors]
  if (b.ops.length) {
    // a Google family is fetched by the server later; core is asked about the name it will get
    const ops = previewOps(b.ops)
    const r = planTwice(
      doc,
      registry,
      { site: 'x', baseRevision: 0, key: 'x', ops: ops as never },
      allow,
      { told },
    )
    if (!r.ok)
      out.push(
        ...r.problems
          // a node lost only because its element had an error is not a second problem
          .filter(p => !(b.errors.length && p.rule === 'required'))
          .map(p => locate(b, p)),
      )
  }
  const at = (p: Problem) =>
    (p as { jsx?: { line: number; column: number } }).jsx
  const seen = new Set<string>()
  return out
    .filter(p => {
      const k = `${p.message}|${JSON.stringify((p as { jsx?: unknown }).jsx)}|${p.path}|${p.nodeId}`
      return seen.has(k) ? false : (seen.add(k), true)
    })
    .sort(
      (p, q) =>
        (at(p)?.line ?? 0) - (at(q)?.line ?? 0) ||
        (at(p)?.column ?? 0) - (at(q)?.column ?? 0),
    )
}

export const previewOps = (ops: Obj[]) =>
  rewriteImageOps(
    ops.map(o =>
      o.op === 'setFonts'
        ? {
            ...o,
            fonts: (o.fonts as unknown[]).map(f =>
              isObj(f) && typeof f.google === 'string'
                ? `up:${fontSlug(f.google)}`
                : f,
            ),
          }
        : o,
    ),
    new Map(),
  ) as Obj[]
