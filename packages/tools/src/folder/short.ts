/**
 * The short spellings a file may use, and the long form of each: what a document keeps. Only exact forms: MCP also clamps and corrects
 * and says so in its reply, while a file has nobody to tell.
 * A new setting, layer or declaration needs no row here: they are read from the kinds. A new short form is a row of `KEYS` or of
 * `VALUES`, and a line in `kindDef` or `declSchema` of the editor's schema.
 */
import { DECL_SCHEMAS, LAYER_NAMES, fontSlug } from '@culmjs/core'
import type { KindSpec } from '@culmjs/core'
import { NODE_KEYS } from '@culmjs/core/internal/projection'
import { isLayered } from '../jsx/formats.ts'
import { linkOf } from '../jsx/parse.ts'
import { STYLE_LISTS, WHEN_PARTS } from '../jsx/tree.ts'
import { isObj } from '../shared.ts'
import type { JsonPath } from './jsonc.ts'

type Obj = Record<string, unknown>
const own = Object.hasOwn

/** The style layers and lists that may stand beside `style`. */
export const BESIDE: readonly string[] = [
  ...LAYER_NAMES.filter(k => k !== 'base'),
  ...STYLE_LISTS,
]
/** Whether a number alone is a size in px: a declaration that takes px sizes and has no number of its own. */
export const takesPx = (decl: string): boolean => {
  const s = own(DECL_SCHEMAS, decl)
    ? (DECL_SCHEMAS[decl as keyof typeof DECL_SCHEMAS] as { anyOf?: Obj[] })
    : undefined
  return (
    !!s?.anyOf?.some(x => isObj(x.properties) && own(x.properties, 'unit')) &&
    !s.anyOf.some(x => x.type === 'number' || x.type === 'integer')
  )
}

/** A key of a block that is not a node key: where its value goes, or undefined when it is no short form of this kind. */
type KeyRow = (
  key: string,
  value: unknown,
  kind: string,
  spec: KindSpec,
) => { to: [string, string]; value: unknown } | undefined
const KEYS: readonly KeyRow[] = [
  (k, v, _kind, spec) =>
    k === 'text' && own(spec.props, 'runs') && typeof v === 'string'
      ? { to: ['props', 'runs'], value: [{ text: v }] }
      : undefined,
  (k, v, kind) =>
    k === 'chart' && kind === 'shape' && isObj(v)
      ? { to: ['props', 'geometry'], value: { ...v, type: 'chart' } }
      : undefined,
  // before the settings: `disabled` is a switch of a button as well, and no switch is an object
  (k, v) =>
    BESIDE.includes(k) && (isObj(v) || Array.isArray(v))
      ? { to: ['style', k], value: v }
      : undefined,
  (k, v, _kind, spec) =>
    own(spec.props, k) ? { to: ['props', k], value: v } : undefined,
]

export type Refused = { message: string; path: JsonPath }
type Fonts = ReadonlySet<string>
/** A value of a declaration, in the long form; `refuse` says why there is none. */
const VALUES: readonly ((
  decl: string,
  value: unknown,
  fonts: Fonts,
  refuse: (message: string) => void,
) => unknown)[] = [
  (k, v) =>
    typeof v === 'number' && takesPx(k) ? { n: v, unit: 'px' } : undefined,
  (k, v, fonts, refuse) => {
    const family =
      k === 'font' && typeof v === 'string'
        ? /^google:\s*(.*\S)/.exec(v)?.[1]
        : undefined
    if (family === undefined) return undefined
    const slug = fontSlug(family)
    const held = ['up', 'cat'].map(x => `${x}:${slug}`).find(x => fonts.has(x))
    if (!held)
      refuse(
        `"google:${family}" is not in the site's fonts. Run culm add font ${/\s/.test(family) ? `"${family}"` : family}.`,
      )
    return held
  },
]

const quoted = (keys: string[]) => keys.map(k => `"${k}"`).join(', ')

export type Long = {
  node: Obj
  /** Each long place that a file wrote otherwise, dotted, with the place in the file. */
  short: [long: string, written: string][]
  refused: Refused[]
}

/** A block of a file in the long form. The node that comes in is not changed. */
export function longForm(
  raw: Obj,
  kind: string,
  spec: KindSpec | undefined,
  fonts: Fonts,
): Long {
  const short: Long['short'] = []
  const refused: Refused[] = []
  if (!spec) return { node: raw, short, refused }
  const node: Obj = { ...raw }
  const style = raw.style
  // `size` beside no layer is the base layer
  if (isObj(style) && !isLayered(style)) {
    const keys = Object.keys(style)
    const plain = keys.filter(k => own(DECL_SCHEMAS, k))
    const layers = keys.filter(
      k => k !== 'focus' && (k === 'base' || BESIDE.includes(k)),
    )
    if (plain.length && layers.length) {
      node.style = Object.fromEntries(
        Object.entries(style).filter(([k]) => !plain.includes(k)),
      )
      refused.push({
        message: `Its style mixes layers (${quoted(layers)}) and plain keys (${quoted(plain)}). Put ${quoted(plain)} in "base".`,
        path: ['style', plain[0]!],
      })
    } else if (plain.length) {
      node.style = { base: style }
      short.push(['style.base', 'style'])
    }
  }
  for (const [k, v] of Object.entries(raw)) {
    if (NODE_KEYS.has(k)) continue
    const to = KEYS.map(row => row(k, v, kind, spec)).find(x => x)
    if (!to) continue
    const [group, key] = to.to
    const held = node[group]
    // what is no object is refused where it is
    if (held !== undefined && !isObj(held)) continue
    if (held && own(held, key)) {
      refused.push({
        message: `It has "${k}" and "${group}.${key}", which are the same. Keep one.`,
        path: [k],
      })
      delete node[k]
      continue
    }
    node[group] = { ...held, [key]: to.value }
    delete node[k]
    short.push([`${group}.${key}`, k])
  }
  /** The place in the file of a place in the long form. */
  const at = (path: JsonPath) => writtenAt(short, path)
  const decls = (d: unknown, path: JsonPath): unknown => {
    if (!isObj(d)) return d
    const out: Obj = { ...d }
    for (const [k, v] of Object.entries(d))
      for (const row of VALUES) {
        const long = row(k, v, fonts, message => {
          // told once: the check would refuse the short form again
          delete out[k]
          refused.push({ message, path: at([...path, k]) })
        })
        if (long !== undefined) out[k] = long
      }
    return out
  }
  if (isObj(node.style)) {
    const layers: Obj = { ...node.style }
    for (const [l, d] of Object.entries(layers))
      layers[l] = !STYLE_LISTS.includes(l)
        ? decls(d, ['style', l])
        : Array.isArray(d)
          ? d.map((e: unknown, i) =>
              isObj(e)
                ? {
                    ...e,
                    ...Object.fromEntries(
                      WHEN_PARTS.filter(p => own(e, p)).map(p => [
                        p,
                        decls(e[p], ['style', l, i, p]),
                      ]),
                    ),
                  }
                : e,
            )
          : d
    node.style = layers
  }
  if (isObj(node.props)) {
    const props: Obj = { ...node.props }
    for (const [k, v] of Object.entries(props))
      if (typeof v === 'string' && spec.props[k]?.type === 'link')
        props[k] = linkOf(v)
    if (own(spec.props, 'runs') && Array.isArray(props.runs))
      props.runs = props.runs.map((r: unknown, i) =>
        isObj(r)
          ? {
              ...r,
              ...(typeof r.link === 'string' && { link: linkOf(r.link) }),
              ...(own(r, 'style') && {
                style: decls(r.style, ['props', 'runs', i, 'style']),
              }),
            }
          : r,
      )
    node.props = props
  }
  return { node, short, refused }
}

/** What a use changes of its parts: only `text` is short there, since every other key could be a setting. */
export function longOverrides(v: unknown): Omit<Long, 'node'> & {
  overrides: unknown
} {
  const short: Long['short'] = []
  const refused: Refused[] = []
  if (!isObj(v)) return { overrides: v, short, refused }
  const overrides = Object.fromEntries(
    Object.entries(v).map(([part, o]) => {
      if (!isObj(o) || typeof o.text !== 'string') return [part, o]
      const { text, ...rest } = o
      if (rest.props !== undefined && !isObj(rest.props)) return [part, o]
      if (rest.props && own(rest.props, 'runs')) {
        refused.push({
          message: `Its change to "${part}" has "text" and "props.runs", which are the same. Keep one.`,
          path: ['overrides', part, 'text'],
        })
        return [part, rest]
      }
      short.push([`overrides.${part}.props.runs`, `overrides.${part}.text`])
      return [part, { ...rest, props: { ...rest.props, runs: [{ text }] } }]
    }),
  )
  return { overrides, short, refused }
}

/** The place in the file of a place in the long form: `props.runs.0.text` is at `text`. */
export function writtenAt(
  short: Long['short'] | undefined,
  path: JsonPath,
): JsonPath {
  for (const [long, written] of short ?? []) {
    const n = long.split('.').length
    if (path.slice(0, n).join('.') === long)
      return [...written.split('.'), ...path.slice(n)]
  }
  return path
}
