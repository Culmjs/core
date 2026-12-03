// Generative UI spike (stage 9, part A): replays hand-written streams, one op per line, into a surface and prints every refusal.
//   node --conditions=@culmjs/source --import tsx scripts/stream-spike.ts
import { loadavg } from 'node:os'
import { pathToFileURL } from 'node:url'
import {
  compileSurface,
  plan,
  type Problem,
  type SiteDocument,
  type SurfaceOp,
  type SurfaceProfile,
} from '@culmjs/core'
import {
  make,
  P,
  readStream,
  registry,
  rows,
  STREAMS,
} from '../packages/surface/__tests__/kit.ts'
import { openProduct } from '../packages/surface/__browser__/fixtures/page.ts'
import { changed, entries } from '../packages/surface/src/patch.ts'
import { ask, percentile, type Outcome } from './surface-spike.ts'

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
    return { ...rest, op: 'setProps', tree, id, props: set } as SurfaceOp
  if ('text' in s) return { op: 'setText', tree, id, text } as SurfaceOp
  if ('action' in s) return { op: 'setAction', tree, id, action } as SurfaceOp
  if (layer !== undefined)
    return { op: 'setStyle', tree, id, layer, decl: style } as SurfaceOp
  const k = LAYER_KEYS.find(k => k in s)
  if (k) return { op: 'setStyle', tree, id, layer: k, decl: s[k] } as SurfaceOp
  return { op: 'setStyle', tree, id, layer: 'base', decl: style } as SurfaceOp
}

/** 500 accepted lines: 157 text adds take the surface to the 160-element ceiling (three elements are already there), then `setText` and `setStyle` cycle over those nodes. */
export function longStream(): string[] {
  const tree = HOME
  const adds = 157
  const lines: unknown[] = []
  for (let i = 0; i < adds; i++)
    lines.push({
      op: 'add',
      tree,
      parent: 'homeroot',
      index: i,
      node: {
        id: `t${i}`,
        kind: 'text',
        props: { runs: [{ text: `Line ${i}` }] },
      },
    })
  const colors = ['brand', 'ink', 'muted']
  for (let j = 0; lines.length < 500; j++) {
    const id = `t${j % adds}`
    lines.push(
      j % 2 === 0
        ? { op: 'setText', tree, id, text: `Edit ${j}` }
        : {
            op: 'setStyle',
            tree,
            id,
            layer: 'base',
            decl: { color: colors[j % 3] },
          },
    )
  }
  return lines.map(l => JSON.stringify(l))
}

// ---- stream cost ----
const COST_PROFILE = { ...P, elements: 160 }
const RUNS = 5
const f = (x: number) => x.toFixed(2)

type Cost = {
  planMs: number
  drawMs: number
  patchMs: number
  bytes: number
  patches: unknown[]
  chunks: number
  drawRefused: number
  fallbackNamed: number
  planRefused: number
}

/** The spike's own copy of what `apply` does, in two steps so each can be timed: `plan` per op on a running document, one `draw` (compile and ceilings) per chunk, one patch per chunk. A refused chunk draw falls back to a draw per op to name the line. `blockProblems`, internal to the surface, is not run. */
function costRun(lines: string[], k: number): Cost {
  const reg = registry()
  const data = rows(['a', 'Write the report'], ['b', 'Send the invoice'])
  const s = make({ data, profile: COST_PROFILE })
  const draw = (doc: SiteDocument) => {
    const c = compileSurface(doc, {
      registry: reg,
      profile: COST_PROFILE,
      data: data,
    })
    if (!c.ok) return { ok: false as const }
    if (c.elements > COST_PROFILE.elements || c.depth > COST_PROFILE.depth)
      return { ok: false as const }
    return {
      ok: true as const,
      nodes: entries(c.tree),
      css: c.css,
      fonts: c.fonts,
    }
  }
  const first = draw(s.state().document)
  if (!first.ok) throw new Error('the start state does not draw')
  let held = { doc: s.state().document, drawn: first, v: 1, rev: 0 }
  const out: Cost = {
    planMs: 0,
    drawMs: 0,
    patchMs: 0,
    bytes: 0,
    patches: [],
    chunks: 0,
    drawRefused: 0,
    fallbackNamed: 0,
    planRefused: 0,
  }
  for (let at = 0; at < lines.length; at += k) {
    out.chunks++
    let doc = held.doc
    const steps: SiteDocument[] = []
    let t0 = performance.now()
    for (const text of lines.slice(at, at + k)) {
      let op: unknown
      try {
        op = JSON.parse(text)
      } catch {
        out.planRefused++ // not JSON: named by its line before any plan
        continue
      }
      const r = plan(
        doc,
        reg,
        {
          site: 'surface',
          key: 'surface',
          baseRevision: held.rev,
          ops: [op as SurfaceOp],
        },
        undefined,
        COST_PROFILE,
      )
      if (r.ok) {
        doc = r.doc
        steps.push(doc)
      } else out.planRefused++
    }
    out.planMs += performance.now() - t0
    t0 = performance.now()
    const next = draw(doc)
    out.drawMs += performance.now() - t0
    if (!next.ok) {
      out.drawRefused++
      // the chunk is refused as a whole; a draw per op names the line
      for (const d of steps) if (!draw(d).ok) break
      out.fallbackNamed++
      continue
    }
    t0 = performance.now()
    const nodes = changed(held.drawn.nodes, next.nodes)
    const css = next.css !== held.drawn.css
    const fonts = next.fonts !== held.drawn.fonts
    const moved = css || fonts || Object.keys(nodes).length
    const patch = {
      surface: 's1',
      from: held.v,
      v: moved ? held.v + 1 : held.v,
      ...(css && { css: next.css }),
      ...(fonts && { fonts: next.fonts }),
      nodes,
    }
    out.patchMs += performance.now() - t0
    out.bytes += Buffer.byteLength(JSON.stringify(patch))
    out.patches.push(patch)
    held = { doc, drawn: next, v: patch.v, rev: held.rev + steps.length }
  }
  return out
}

/** Real `apply([op])` per line: the surface's own total. */
function applyRun(lines: string[]): number {
  const s = make({
    data: rows(['a', 'Write the report'], ['b', 'Send the invoice']),
    profile: COST_PROFILE,
  })
  const ops = lines.map(l => JSON.parse(l))
  const t0 = performance.now()
  for (const op of ops) s.apply([op])
  return performance.now() - t0
}

const stat = (xs: number[]) =>
  `${f(percentile(xs, 50))} / ${f(Math.max(...xs))}`

export async function streamCost(): Promise<Omit<Outcome, 'question'>> {
  const lines = longStream()
  const out: string[] = []
  const load = () =>
    loadavg()
      .map(x => x.toFixed(2))
      .join(' ')
  out.push(`load average at start (1/5/15 min): ${load()}`)
  out.push(`node ${process.version}, ${process.platform} ${process.arch}`)
  out.push('median / worst total over 5 runs (after 1 warm-up run), ms')
  const methods: [string, number][] = [
    ['per op', 1],
    ['k=4', 4],
    ['k=16', 16],
  ]
  costRun(lines, 1)
  applyRun(lines)
  const apply = Array.from({ length: RUNS }, () => applyRun(lines))
  out.push(`node  real apply([op]) per line: ${stat(apply)}`)
  const runs = new Map<string, Cost[]>()
  for (const [name, k] of methods)
    runs.set(
      name,
      Array.from({ length: RUNS }, () => costRun(lines, k)),
    )
  for (const [name] of methods) {
    const r = runs.get(name)!
    const n = lines.length
    out.push(
      `node  ${name}: total ${stat(r.map(x => x.planMs + x.drawMs + x.patchMs))}; plan ${stat(r.map(x => x.planMs))} (${f(
        percentile(
          r.map(x => x.planMs),
          50,
        ) / n,
      )} per op); draw ${stat(r.map(x => x.drawMs))} (${f(
        percentile(
          r.map(x => x.drawMs),
          50,
        ) / n,
      )} per op); patch build ${stat(r.map(x => x.patchMs))}; patches ${r[0]!.patches.length}; patch bytes ${r[0]!.bytes}`,
    )
  }
  // the browser: patch plus layout per patch, as time.spec.ts
  const p = await openProduct()
  try {
    for (const [name] of methods) {
      const totals: number[] = []
      for (const cost of runs.get(name)!) {
        await p.load()
        await p.mount()
        const s = make({
          data: rows(['a', 'Write the report'], ['b', 'Send the invoice']),
          profile: COST_PROFILE,
        })
        if (!(await p.send(s.snapshot()))) throw new Error('snapshot refused')
        await p.page.evaluate('document.body.offsetHeight')
        const [ms, okAll] = await p.page.evaluate<[number, boolean]>(
          `(() => {
            const patches = JSON.parse(${JSON.stringify(JSON.stringify(cost.patches))})
            let ms = 0, ok = true
            for (const patch of patches) {
              const t0 = performance.now()
              ok = window.views.host.patch(patch) && ok
              document.body.offsetHeight
              ms += performance.now() - t0
            }
            return [ms, ok]
          })()`,
        )
        if (!okAll) throw new Error(`${name}: a patch was refused by the mount`)
        totals.push(ms)
      }
      out.push(`chrome ${name}: patch + layout total ${stat(totals)}`)
    }
    out.push(`chrome: ${await p.page.evaluate('navigator.userAgent')}`)
  } finally {
    await p.close()
  }
  // how often a refused chunk draw needs the per-op fallback to name its line
  const over = [
    ...lines,
    ...[0, 1, 2].map(i =>
      JSON.stringify({
        op: 'add',
        tree: HOME,
        parent: 'homeroot',
        index: 0,
        node: { id: `x${i}`, kind: 'text', props: { runs: [{ text: 'x' }] } },
      }),
    ),
  ]
  const streams: [string, string[]][] = [
    ['limit-500', lines],
    ['limit-500 + 3 adds over the ceiling', over],
    ...STREAMS.map((n): [string, string[]] => [n, readStream(n)]),
    ['refused', readStream('refused')],
  ]
  out.push(
    'chunk refusals (chunks / plan-refused ops / chunk draws refused / per-op fallbacks run)',
  )
  for (const [name, ls] of streams)
    for (const k of [4, 16]) {
      const c = costRun(ls, k)
      out.push(
        `  ${name} k=${k}: ${c.chunks} / ${c.planRefused} / ${c.drawRefused} / ${c.fallbackNamed}`,
      )
    }
  out.push(`load average at end: ${load()}`)
  return { verdict: 'figures', detail: out.join('\n') }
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
  ['stream cost', streamCost],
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
