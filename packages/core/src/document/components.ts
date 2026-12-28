import { isObj, UNSAFE_FIELDS } from './rules.ts'
import { touched } from './samples.ts'
import type { Component, ControlField, Node, Override } from './types.ts'

export type ControlType =
  'text' | 'link' | 'asset' | 'color' | 'number' | 'switch'
/** Stored controls use these identifiers, never arbitrary object paths. */
export const CONTROL_FIELDS: Record<
  ControlField,
  { type: ControlType; path: readonly string[] }
> = {
  text: { type: 'text', path: ['props', 'runs'] },
  label: { type: 'text', path: ['props', 'label'] },
  link: { type: 'link', path: ['props', 'link'] },
  asset: { type: 'asset', path: ['props', 'assetId'] },
  alt: { type: 'text', path: ['props', 'alt'] },
  fallback: { type: 'text', path: ['props', 'fallback'] },
  summary: { type: 'text', path: ['props', 'summary'] },
  icon: { type: 'text', path: ['props', 'icon'] },
  opens: { type: 'text', path: ['props', 'opens'] },
  color: { type: 'color', path: ['style', 'base', 'color'] },
  background: { type: 'color', path: ['style', 'base', 'bg'] },
  fontSize: { type: 'number', path: ['style', 'base', 'size'] },
  gap: { type: 'number', path: ['style', 'base', 'gap'] },
  padding: { type: 'number', path: ['style', 'base', 'padding'] },
  hidden: { type: 'switch', path: ['style', 'base', 'hidden'] },
  limit: { type: 'number', path: ['repeat', 'max'] },
}
/** Which `bind` key carries data for a component property that writes each field; `text` binds through its runs instead. */
export const BIND_KEY: Partial<Record<ControlField, string>> = {
  label: 'label',
  link: 'link',
  alt: 'alt',
  fallback: 'fallback',
  summary: 'summary',
  asset: 'src',
}
/** The change a value for `field` makes to a part, shaped like an override, so one check holds it to the part's own limits. */
export function changeFor(
  field: ControlField,
  value: unknown,
  asText = false,
): Record<string, unknown> {
  // An on/off property means "shown", so it writes the opposite of `hidden`.
  const path = CONTROL_FIELDS[field].path
  const val =
    field === 'text' && asText && typeof value === 'string'
      ? [{ text: value }]
      : field === 'hidden'
        ? typeof value === 'boolean'
          ? !value
          : value
        : value
  const change: Record<string, unknown> = {}
  let at = change
  for (const k of path.slice(0, -1)) at = at[k] = {} as Record<string, unknown>
  at[path[path.length - 1]] = val
  return change
}

/** The change a value makes to ONE run of a part's text (its words for a text property, its link for a link one); null if there is no such run. */
export function runChange(
  runs: unknown,
  run: number,
  field: ControlField,
  value: unknown,
): Record<string, unknown> | null {
  const at = Array.isArray(runs) ? runs[run] : undefined
  if (!isObj(at)) return null
  const copy = (runs as Record<string, unknown>[]).map(r => ({ ...r }))
  const line = { ...copy[run] }
  if (field === 'text') {
    delete line.bind
    copy[run] = { ...line, text: value }
  } else {
    delete line.bindHref
    copy[run] = { ...line, link: value }
  }
  return { props: { runs: copy } }
}

/** Lays an override (an instance's, or a look's patch) onto a part: props merge, `hide` merges, style layers merge by layer and the `when`, `atWidth` and `has` lists are appended. Words set by it are the owner's. */
export function applyOverride(w: Node, o: Override) {
  if (o.props) w.props = { ...w.props, ...structuredClone(o.props) }
  // Words the owner set on a use are the owner's, whatever the master's text was.
  if (
    o.props &&
    ('runs' in o.props || 'label' in o.props || 'summary' in o.props) &&
    w.props
  )
    w.props = touched(w.props)
  if (o.hide) w.hide = { ...w.hide, ...o.hide }
  if (o.style) {
    const style = (w.style ??= {}) as Record<string, object>
    for (const [layer, decl] of Object.entries(structuredClone(o.style))) {
      if (UNSAFE_FIELDS.includes(layer)) continue
      if (layer === 'when' || layer === 'atWidth' || layer === 'has') {
        const prev = Array.isArray(style[layer])
          ? (style[layer] as unknown[])
          : []
        const next = Array.isArray(decl) ? decl : []
        style[layer] = [...prev, ...next] as never
      } else if (isObj(decl)) {
        const prev = isObj(style[layer]) ? style[layer] : {}
        style[layer] = { ...prev, ...decl }
      }
    }
  }
}

/** The looks of a component that apply under a use's `set`, in order: a choice with no value, or one the component lacks, is at its default. */
export function looksOn(c: Component, set: unknown): Component['variants'] {
  const given = isObj(set) ? set : {}
  const picked = new Map(
    (Array.isArray(c.props) ? c.props : []).map(p => {
      const v = Object.hasOwn(given, p.key) ? given[p.key] : undefined
      return [
        p.key,
        p.type !== 'choice'
          ? (v ?? p.default)
          : typeof v === 'string' && p.options?.includes(v)
            ? v
            : (p.default ?? p.options?.[0]),
      ]
    }),
  )
  return (Array.isArray(c.variants) ? c.variants : []).filter(v =>
    Object.entries(v.when).every(([k, x]) => picked.get(k) === x),
  )
}

/**
 * What the looks and overrides of a use hide of its component's top part, through a use that is itself on top. The `hide` written on a component's
 * own top block is not a use's and is left out, as the unroll leaves it out.
 */
export function topHide(
  components: ReadonlyMap<string, Component>,
  use: Node,
  seen: readonly string[] = [],
): Node['hide'] {
  const c = components.get(use.component as string)
  if (!c || seen.includes(c.id)) return undefined
  // the keys that name the top part: its id, then through each use on top the id below it
  const keys: string[] = []
  const been = new Set<string>()
  let at = ''
  for (let k: Component | undefined = c; k && !been.has(k.id);) {
    been.add(k.id)
    keys.push((at += (at && '.') + k.root.id))
    k =
      k.root.kind === 'instance'
        ? components.get(k.root.component as string)
        : undefined
  }
  const patches = [
    ...looksOn(c, use.set).map(v => v.patch[c.root.id]),
    ...keys.map(k => use.overrides?.[k]),
  ]
  return {
    ...(c.root.kind === 'instance'
      ? topHide(components, c.root, [...seen, c.id])
      : undefined),
    ...Object.assign({}, ...patches.map(o => o?.hide)),
  }
}
