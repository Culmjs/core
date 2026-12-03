// Generative UI spike (stage 9, part A): replays hand-written streams, one op per line, into a surface and prints every refusal.
//   node --conditions=@culmjs/source --import tsx scripts/stream-spike.ts
import { pathToFileURL } from 'node:url'
import type { Problem, SurfaceOp, SurfaceProfile } from '@culmjs/core'
import {
  make,
  readStream,
  rows,
  STREAMS,
} from '../packages/surface/__tests__/kit.ts'
import { ask, type Outcome } from './surface-spike.ts'

export type Replayed = { line: number; ok: boolean; problems?: Problem[] }

/** The spike's stand-in for the writer: each line is its own batch on one surface. */
export function replay(
  lines: string[],
  o: { profile?: SurfaceProfile } = {},
): Replayed[] {
  const surface = make({
    data: rows(['a', 'Write the report'], ['b', 'Send the invoice']),
    ...(o.profile && { profile: o.profile }),
  })
  return lines.map((text, i) => {
    const line = i + 1
    let op: SurfaceOp
    try {
      op = JSON.parse(text)
    } catch (e) {
      return {
        line,
        ok: false,
        problems: [
          {
            code: 'INVALID_OPERATION',
            message: `The line is not JSON: ${(e as Error).message}`,
          },
        ],
      }
    }
    const r = surface.apply([op])
    return r.ok ? { line, ok: true } : { line, ok: false, problems: r.problems }
  })
}

type Added = { id?: unknown; children?: Added[] }
/** Calls `visit` on an added node and every node under it. */
export function walkAdded(node: Added, visit: (n: Added) => void): void {
  visit(node)
  for (const c of node.children ?? []) walkAdded(c, visit)
}

/** What the natural-order run found, in plain words: each is a rule about the order of lines, for the writer's description. */
export const ORDER_RULES: string[] = [
  "A form with an action must arrive with its submit button in the same add: put the button, a button with no action, in the form's children. A button added to the form later comes too late, and the form is refused.",
  'A list must arrive with its row, at least one child, in the same add. An empty list is refused.',
  'A field can only be added inside a form that is already there.',
  'A node whose add was refused is not in the page: every later line that names it as a parent or target is refused, and every later index in the same parent is one too high.',
]

type Obj = Record<string, unknown>
const HOME = { page: 'home' }
const LAYER_KEYS = ['phone', 'tablet', 'hover', 'dark']

/** A node in the authoring profile's flat style: `text` for one plain run, `level`, `style` for the base layer, `phone` and the other layers as keys. */
function flatNode(n: Obj): Obj {
  const { props, style, children, ...rest } = n as {
    props?: Obj
    style?: Obj
    children?: Obj[]
  } & Obj
  const out: Obj = { ...rest }
  if (props) {
    const { runs, level, ...more } = props as {
      runs?: Obj[]
      level?: unknown
    } & Obj
    const plain =
      Array.isArray(runs) &&
      runs.length === 1 &&
      Object.keys(runs[0]!).join() === 'text'
    if (plain) out.text = runs[0]!.text
    if (level !== undefined) out.level = level
    const left = { ...more, ...(plain || runs === undefined ? {} : { runs }) }
    if (Object.keys(left).length) out.props = left
  }
  if (style) {
    const { base, ...layers } = style as { base?: Obj } & Obj
    if (base) out.style = base
    Object.assign(out, layers)
  }
  if (children) out.children = children.map(flatNode)
  return out
}
function coreNode(n: Obj): Obj {
  const { text, level, style, children, props, ...rest } = n as {
    text?: unknown
    level?: unknown
    style?: Obj
    children?: Obj[]
    props?: Obj
  } & Obj
  const out: Obj = {}
  const layers: Obj = {}
  for (const k of Object.keys(rest))
    if (LAYER_KEYS.includes(k)) layers[k] = rest[k]
    else out[k] = rest[k]
  const p: Obj = { ...props }
  if (text !== undefined) p.runs = [{ text }]
  if (level !== undefined) p.level = level
  if (Object.keys(p).length) out.props = p
  if (style || Object.keys(layers).length)
    out.style = { ...(style && { base: style }), ...layers }
  if (children) out.children = children.map(coreNode)
  return out
}

/** The spike's short spelling of one op: the nine core ops as the authoring profile writes them (`insert` and `update`, no `tree`, a flat node). */
export function shortOf(op: SurfaceOp): unknown {
  const { tree, ...o } = op as Obj & { tree: unknown }
  if (JSON.stringify(tree) !== JSON.stringify(HOME))
    throw new Error('The short spelling covers the home page only.')
  switch (o.op) {
    case 'add': {
      return { ...o, op: 'insert', node: flatNode(o.node as Obj) }
    }
    case 'setProps': {
      const { props, ...rest } = o
      return { ...rest, op: 'update', set: props }
    }
    case 'setText':
    case 'setAction': {
      return { ...o, op: 'update' }
    }
    case 'setStyle': {
      const { id, layer, decl } = o as Obj & { layer: unknown }
      const key = typeof layer === 'string' ? layer : ''
      if (key === 'base') return { op: 'update', id, style: decl }
      if (LAYER_KEYS.includes(key)) return { op: 'update', id, [key]: decl }
      return { op: 'update', id, style: decl, layer }
    }
    default:
      return o
  }
}

/** The inverse of `shortOf`: proves the short spelling drops nothing. */
export function expandOf(short: unknown): SurfaceOp {
  const s = short as Obj
  const tree = HOME
  if (s.op === 'insert') {
    const { node, ...rest } = s
    return {
      ...rest,
      op: 'add',
      tree,
      node: coreNode(node as Obj),
    } as SurfaceOp
  }
  if (s.op !== 'update') return { ...s, tree } as SurfaceOp
  const { id, set, text, action, style, layer, ...rest } = s
  if ('set' in s)
    return { op: 'setProps', tree, id, props: set, ...rest } as SurfaceOp
  if ('text' in s) return { op: 'setText', tree, id, text } as SurfaceOp
  if ('action' in s) return { op: 'setAction', tree, id, action } as SurfaceOp
  if (layer !== undefined)
    return { op: 'setStyle', tree, id, layer, decl: style } as SurfaceOp
  const k = LAYER_KEYS.find(k => k in s)
  if (k) return { op: 'setStyle', tree, id, layer: k, decl: s[k] } as SurfaceOp
  return { op: 'setStyle', tree, id, layer: 'base', decl: style } as SurfaceOp
}

const QUESTIONS: [string, () => Promise<Omit<Outcome, 'question'>>][] = [
  [
    'natural streams',
    async () => {
      const out: string[] = []
      for (const name of STREAMS) {
        const lines = readStream(name)
        const result = replay(lines)
        const bad = result.filter(r => !r.ok)
        out.push(
          `${name}: ${lines.length - bad.length}/${lines.length} accepted`,
        )
        for (const r of bad)
          for (const p of r.problems!)
            out.push(
              `  line ${r.line}: ${p.code} rule=${p.rule ?? '-'} node=${p.nodeId ?? '-'} ${p.message}`,
            )
      }
      return { verdict: 'figures', detail: out.join('\n') }
    },
  ],
]

async function main() {
  const outcomes: Outcome[] = []
  for (const [question, run] of QUESTIONS)
    outcomes.push(await ask(question, run))
  for (const o of outcomes) {
    console.log(`${o.question}: ${o.verdict}`)
    console.log(o.detail)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main()
