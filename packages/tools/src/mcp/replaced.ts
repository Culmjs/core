import {
  find,
  kindSpec,
  walk,
  type Node,
  type Registry,
  type SiteDocument,
} from '@culmjs/core'
import type { Entry } from '../jsx/tree.ts'
import { isObj } from '../shared.ts'
import { rootOf } from './protect.ts'

/** What a replaced block keeps, what has a sentence of its own (`accept`, `required`), and what is read part by part. */
const APART = [
  'id',
  'kind',
  'name',
  'slot',
  'children',
  'component',
  'origin',
  'accept',
  'required',
  'props',
  'style',
]
/** Settings that say the same thing on two kinds: a button's label is a text's words. */
const SAME: Record<string, string> = { label: 'text', src: 'assetId' }
const same = (k: string) => SAME[k] ?? k
const holds = (v: unknown) =>
  Array.isArray(v)
    ? v.length > 0
    : isObj(v)
      ? Object.keys(v).length > 0
      : v !== undefined && v !== null && v !== '' && v !== false

type Part = Partial<Pick<Node, 'props' | 'style' | 'bind'>>

/** The names of what a block says, in the words an author writes. */
const said = (n: Part): string[] => [
  ...Object.keys(n).filter(k => !APART.includes(k)),
  ...Object.keys(n.props ?? {}).map(k => (k === 'runs' ? 'text' : k)),
  ...(Array.isArray(n.props?.runs) &&
  (n.props.runs as unknown[]).some(r => isObj(r) && r.link !== undefined)
    ? ['link']
    : []),
  ...Object.keys(n.style ?? {}).map(k =>
    k === 'base' ? 'style' : `style.${k}`,
  ),
]

/** One warning for each block these operations replaced, naming the settings it had that the new block does not give. */
export function replacedLosses(
  entries: Pick<Entry, 'op' | 'want'>[],
  before: SiteDocument,
  after: SiteDocument,
  registry: Registry,
): { nodeId: string; message: string }[] {
  const at = (doc: SiteDocument, op: Entry['op']) => {
    const root = rootOf(doc, op.tree)
    return root && find(root, op.id as string)
  }
  const out = new Map<string, string>()
  for (const { op, want } of entries) {
    if (op.op !== 'replace') continue
    const was = at(before, op)
    const now = at(after, op)
    if (!was || !now) continue
    // an empty value is how a write says the block has none, so what was written counts beside what is stored
    const given = new Set(
      [
        now,
        op.node as Part,
        { ...want?.extras, props: want?.props, style: want?.layers } as Part,
      ]
        .flatMap(n => [...said(n), ...Object.keys(n.bind ?? {})])
        .map(same),
    )
    const fields = kindSpec(was.kind, registry.kinds())?.props ?? {}
    // what moved into a block inside is not gone: a button's label is the text of a row's child
    const inside = new Set<string>()
    walk(now, n => {
      const { runs, ...rest } = n.props ?? {}
      for (const v of [runs, ...Object.values(rest)])
        inside.add(JSON.stringify(v))
      for (const r of Array.isArray(runs) ? (runs as unknown[]) : [])
        if (isObj(r))
          for (const v of [r.text, r.link]) inside.add(JSON.stringify(v))
    })
    // a number, a switch or a choice is how a kind is laid out, not what it says
    const content = Object.entries(was.props ?? {}).filter(
      ([k, v]) =>
        !['number', 'switch', 'select'].includes(fields[k]?.type ?? '') &&
        !inside.has(JSON.stringify(v)),
    )
    const full = (o: object | undefined) =>
      Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => holds(v)))
    const gone = said({
      ...full(was),
      props: full(Object.fromEntries(content)) as Node['props'],
      style: full(was.style),
    }).filter(k => !given.has(same(k)))
    if (gone.length)
      out.set(
        was.id,
        `"${was.id}" was replaced (${was.kind} to ${now.kind}), and the new block does not give these settings of the old one, so they are gone: ${[...new Set(gone)].join(', ')}. Write them again if they should stay.`,
      )
  }
  return [...out].map(([nodeId, message]) => ({ nodeId, message }))
}
