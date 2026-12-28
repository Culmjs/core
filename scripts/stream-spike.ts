// Generative UI spike (stage 9, part A): replays hand-written streams, one op per line, into a surface and prints every refusal.
//   node --conditions=@culmjs/source --import tsx scripts/stream-spike.ts ['question name' ...]
import { loadavg } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildSync, transformSync } from 'esbuild'
import {
  compileSurface,
  plan,
  PROBE_SCRIPT,
  runChecks,
  type Problem,
  type SiteDocument,
  type SurfaceOp,
  type SurfaceProfile,
} from '@culmjs/core'
import type { ProbeRaw } from '../packages/core/src/measure/types.ts'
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
import { renderMount } from './gen-scripts.ts'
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

// ---- checks in a surface, pending content, probe bytes ----
/** The widths a surface draws at (not `WIDTH_OF`'s 1280/834/390). */
const SURFACE_WIDTH = { desktop: 1200, tablet: 800, phone: 390 } as const
type SurfaceLayout = keyof typeof SURFACE_WIDTH
const CANDIDATES = ['off-screen', 'overflow', 'h-scroll', 'tap-target']
/** The host sits this far from the window's left edge; the window is the host's width plus twice this, so the layer's media query still matches. */
const LEFT = 100
/** Written by `checks in a surface`: each check that finds its defect, and only its defect, in every layout it applies to, and clears on the repair. */
export const PROVED: string[] = []

const px = (n: number) => ({ n, unit: 'px' })
const addTo = (parent: string, index: number, node: object) =>
  ({ op: 'add', tree: HOME, parent, index, node }) as SurfaceOp
const words = (id: string, width: unknown) => ({
  id,
  kind: 'text',
  props: { runs: [{ text: 'Some words' }] },
  style: { base: { width } },
})
const button = (side: number) => ({
  id: 'go',
  kind: 'button',
  props: { label: 'Go' },
  style: {
    base: { width: px(side), height: px(side), padding: [0, 0, 0, 0] },
  },
})
type Planted = {
  check: string
  /** the block the finding names; '' for a page-wide finding */
  node: string
  layouts: readonly SurfaceLayout[]
  bad: SurfaceOp[]
  good: SurfaceOp[]
}
const ALL: readonly SurfaceLayout[] = ['desktop', 'tablet', 'phone']
/** One fixture per candidate check with its defect, and the same fixture repaired. Only a block wider than the host makes the surface wider, so `h-scroll` is planted as a block past the edge. */
const planted = (w: number): Planted[] => [
  {
    check: 'off-screen',
    node: 'wide',
    layouts: ALL,
    bad: [addTo('homeroot', 0, words('wide', px(w + 200)))],
    good: [addTo('homeroot', 0, words('wide', 'fill'))],
  },
  {
    check: 'overflow',
    node: 'kid',
    layouts: ALL,
    bad: [
      addTo('homeroot', 0, {
        id: 'box',
        kind: 'column',
        style: { base: { width: px(200) } },
      }),
      addTo('box', 0, words('kid', px(300))),
    ],
    good: [
      addTo('homeroot', 0, {
        id: 'box',
        kind: 'column',
        style: { base: { width: px(200) } },
      }),
      addTo('box', 0, words('kid', 'fill')),
    ],
  },
  {
    check: 'h-scroll',
    node: '',
    layouts: ALL,
    bad: [addTo('homeroot', 0, words('wide', px(w + 200)))],
    good: [addTo('homeroot', 0, words('wide', 'fill'))],
  },
  {
    check: 'tap-target',
    node: 'go',
    layouts: ['phone'], // runChecks runs tap-target on phone only
    bad: [addTo('homeroot', 0, button(30))],
    good: [addTo('homeroot', 0, button(48))],
  },
]

type Product = Awaited<ReturnType<typeof openProduct>>
/** Draws `ops` on a fresh surface in a host of the layout's width, `LEFT` px in, and returns the probe's reading of its shadow root. */
async function drawn(p: Product, layout: SurfaceLayout, ops: SurfaceOp[]) {
  const s = make()
  const c = s.apply(ops)
  if (!c.ok) throw new Error(`fixture refused: ${JSON.stringify(c.problems)}`)
  const w = SURFACE_WIDTH[layout]
  await p.load({ width: w, rules: `#host{margin-left:${LEFT}px}` })
  await p.page.setViewport(w + 2 * LEFT, 900)
  await p.mount()
  if (!(await p.send(s.snapshot()))) throw new Error('snapshot refused')
  const raw = await p.page.evaluate<ProbeRaw>(
    `(${PROBE_SCRIPT})(document, window, ${w}, { root: window.root, left: ${LEFT} })`,
  )
  return { raw, doc: s.state().document }
}

const found = (
  layout: SurfaceLayout,
  raw: ProbeRaw,
  doc: SiteDocument,
): { check: string; nodes: string[] }[] =>
  runChecks({
    revision: 0,
    page: 'home',
    dir: 'ltr',
    layouts: [{ layout, ...raw }],
    contrast: [],
    doc,
    registry: registry(),
    loaded: { fonts: true, assets: true },
  })
    .filter(f => CANDIDATES.includes(f.check))
    .map(f => ({ check: f.check, nodes: f.nodes }))

export async function checksInSurface(): Promise<Omit<Outcome, 'question'>> {
  const out: string[] = [
    '| check | layout | found defect | false positive | cleared on repair | all candidate findings (defect fixture) |',
    '|---|---|---|---|---|---|',
  ]
  const proved = new Map<string, boolean>()
  // a page-wide check stays alone if some defect fixture fires it without a check that names a block
  const alone = new Map<string, boolean>()
  const p = await openProduct()
  try {
    for (const layout of ALL)
      for (const d of planted(SURFACE_WIDTH[layout])) {
        if (!d.layouts.includes(layout)) {
          out.push(`| ${d.check} | ${layout} | not run | - | - | - |`)
          continue
        }
        const bad = await drawn(p, layout, d.bad)
        const good = await drawn(p, layout, d.good)
        const mine = (f: { check: string; nodes: string[] }[]) =>
          f.filter(x => x.check === d.check)
        const all = found(layout, bad.raw, bad.doc)
        const hits = mine(all)
        const isDefect = (x: { nodes: string[] }) =>
          d.node ? x.nodes.length === 1 && x.nodes[0] === d.node : true
        const hit = hits.some(isDefect)
        const falsePositive = hits.some(x => !isDefect(x)) || hits.length > 1
        const cleared = mine(found(layout, good.raw, good.doc)).length === 0
        for (const c of new Set(all.map(x => x.check)))
          if (!all.some(x => x.check !== c && x.nodes.length))
            alone.set(c, true)
        proved.set(
          d.check,
          (proved.get(d.check) ?? true) && hit && !falsePositive && cleared,
        )
        out.push(
          `| ${d.check} | ${layout} ${SURFACE_WIDTH[layout]} | ${hit} | ${falsePositive} | ${cleared} | ${all.map(x => `${x.check}[${x.nodes.join(',')}]`).join(' ') || 'none'} |`,
        )
      }
  } finally {
    await p.close()
  }
  // .s-site clips sideways, so a page-wide finding that only ever comes with a block's finding adds nothing
  const redundant = planted(0)
    .filter(d => !d.node && proved.get(d.check) && !alone.get(d.check))
    .map(d => d.check)
  PROVED.splice(
    0,
    PROVED.length,
    ...[...proved]
      .filter(x => x[1] && !redundant.includes(x[0]))
      .map(x => x[0]),
  )
  out.push(`PROVED: ${JSON.stringify(PROVED)}`)
  out.push(
    `REDUNDANT: ${JSON.stringify(redundant)} (fires only with off-screen; .s-site clips, so the surface never scrolls)`,
  )
  return { verdict: 'figures', detail: out.join('\n') }
}

export async function pendingContent(): Promise<Omit<Outcome, 'question'>> {
  const s = make()
  const c = s.apply([
    addTo('homeroot', 0, { id: 'col', kind: 'column' }),
    addTo('homeroot', 1, { id: 'txt', kind: 'text', props: { runs: [] } }),
  ])
  if (!c.ok) throw new Error(`fixture refused: ${JSON.stringify(c.problems)}`)
  const p = await openProduct()
  try {
    await p.load()
    await p.mount()
    if (!(await p.send(s.snapshot()))) throw new Error('snapshot refused')
    const read = await p.page.evaluate<Record<string, string | boolean>>(
      `Object.fromEntries(['col', 'txt'].flatMap(id => {
        const el = window.root.querySelector('[data-id="' + id + '"]')
        return [[id + ' :empty', el.matches(':empty')], [id + ' html', el.outerHTML]]
      }))`,
    )
    return {
      verdict:
        read['col :empty'] === true && read['txt :empty'] === true
          ? 'pass'
          : 'fail',
      detail: Object.entries(read)
        .map(([k, v]) => `${k}: ${v}`)
        .join('\n'),
    }
  } finally {
    await p.close()
  }
}

/** A prototype of the cut-down probe for a surface: id, box, clip, fixedOrSticky, tap, wide and docWidth, against the host's own box; no text, colour or visibility. */
const PROBE_SURFACE = `export function probeSurface(root: ShadowRoot, win: Window) {
  const host = root.host.getBoundingClientRect()
  const left = host.left, width = host.width
  const round = (n: number) => Math.round(n * 10) / 10
  const byId = new Map<string, any>()
  const wideBy = new Map<string, number>()
  for (const el of Array.from(root.querySelectorAll('[data-id]'))) {
    const id = (el.getAttribute('data-id') || '').replace(/~[^.~]+/g, '')
    const cs = win.getComputedStyle(el)
    const shown = el.getClientRects().length > 0 && el.checkVisibility({ checkVisibilityCSS: true })
    const r = el.getBoundingClientRect()
    const box = shown ? { x: round(r.left + win.scrollX), y: round(r.top + win.scrollY), w: round(r.width), h: round(r.height) } : null
    const node: any = {
      id,
      box,
      clip: ['hidden', 'clip'].includes(cs.overflowX) || ['hidden', 'clip'].includes(cs.overflowY),
      fixedOrSticky: cs.position === 'fixed' || cs.position === 'sticky',
    }
    if (box) {
      if (el.tagName === 'A' || el.tagName === 'BUTTON') node.tap = { w: box.w, h: box.h }
      let x0 = r.left, x1 = r.right, fixed = false
      for (let a: Element | null = el; a; a = a.parentElement) {
        const s = win.getComputedStyle(a)
        if (s.position === 'fixed') { fixed = true; break }
        if (a === el || s.overflowX === 'visible' || a.classList.contains('s-site')) continue
        const b = a.getBoundingClientRect()
        x0 = Math.max(x0, b.left)
        x1 = Math.min(x1, b.right)
      }
      if (!fixed && x1 > x0 && r.width > 0 && (x1 > left + width + 1 || (x0 < left - 1 && x1 > left + 1)))
        wideBy.set(id, Math.max(wideBy.get(id) ?? 0, Math.ceil(x1 > left + width + 1 ? x1 - left - width : left - x0)))
    }
    const prev = byId.get(id)
    if (!prev) { byId.set(id, node); continue }
    if (node.box) {
      const a = prev.box, b = node.box
      prev.box = a ? { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.max(a.x + a.w, b.x + b.w) - Math.min(a.x, b.x), h: Math.max(a.y + a.h, b.y + b.h) - Math.min(a.y, b.y) } : b
    }
    prev.clip = prev.clip || node.clip
    prev.fixedOrSticky = prev.fixedOrSticky || node.fixedOrSticky
    prev.tap = prev.tap ?? node.tap
  }
  return {
    width,
    docWidth: root.querySelector('.s-site')!.scrollWidth,
    nodes: Array.from(byId.values()),
    wide: Array.from(wideBy, ([id, by]) => ({ id, by })),
  }
}`
/** Minified as `renderProbe` minifies `measureNodes`. */
const probeSurfaceMin = () =>
  `(${transformSync(PROBE_SURFACE, {
    loader: 'ts',
    minify: true,
    target: 'es2018',
  })
    .code.trim()
    .replace(/^export function probeSurface/, 'function')})`

export async function probeBytes(): Promise<Omit<Outcome, 'question'>> {
  const min = probeSurfaceMin()
  const bytes = Buffer.byteLength(min)
  // the prototype must agree with measureNodes(…, { root, left }) on wide, box and tap, or its size means nothing
  const p = await openProduct()
  let agree: string
  try {
    const w = SURFACE_WIDTH.phone
    const ops = [...planted(w)[0]!.bad, ...planted(w)[3]!.bad]
    const { raw } = await drawn(p, 'phone', ops)
    const proto = await p.page.evaluate<ProbeRaw>(
      `(${min})(window.root, window)`,
    )
    const pick = (r: ProbeRaw) =>
      JSON.stringify({
        wide: r.wide,
        docWidth: r.docWidth,
        nodes: r.nodes.map(n => [n.id, n.box, n.tap ?? null]),
      })
    agree =
      pick(raw) === pick(proto)
        ? 'agrees'
        : `differs: ${pick(raw)} vs ${pick(proto)}`
  } finally {
    await p.close()
  }
  return {
    verdict: bytes <= 2000 ? 'pass' : 'fail',
    detail: `probeSurface prototype minified: ${bytes} B of the 2,000 B allowance (PROBE_SCRIPT is ${Buffer.byteLength(PROBE_SCRIPT)} B); with measureNodes(…, { root, left }) on the phone fixture: ${agree}`,
  }
}

// ---- frame bytes ----

/** A prototype MCP Apps view (SEP-1865, 2026-01-26): JSON-RPC over postMessage to the parent; the patch arrives as a tool result's `structuredContent`, and an action leaves as `tools/call` (a link as `ui/open-link`). */
const FRAME_BRIDGE = `import { mountSurface } from './mountHost.ts'
let id = 0
const wait = new Map()
const send = (method, params, reply) => {
  const m = { jsonrpc: '2.0', method, params }
  if (reply) wait.set((m.id = ++id), reply)
  parent.postMessage(m, '*')
}
const draw = r => r && r.structuredContent && view.patch(r.structuredContent)
const view = mountSurface(document.body.appendChild(document.createElement('div')), {
  onAction: e =>
    e.kind === 'goTo'
      ? send('ui/open-link', { url: e.href }, () => {})
      : send('tools/call', { name: e.action, arguments: e }, draw),
})
addEventListener('message', ({ source, data: m }) => {
  if (source !== parent || !m || m.jsonrpc !== '2.0') return
  if (m.method === undefined) {
    // a response: only these carry no method
    const reply = wait.get(m.id)
    if (reply) wait.delete(m.id), reply(m.result)
  } else if (m.id !== undefined) {
    // a host request (ping, ui/resource-teardown): answered with an empty result
    if (m.method === 'ui/resource-teardown') view.destroy()
    parent.postMessage({ jsonrpc: '2.0', id: m.id, result: {} }, '*')
  } else if (m.method === 'ui/notifications/tool-result') draw(m.params)
})
send('ui/initialize', { protocolVersion: '2026-01-26', appCapabilities: {}, clientInfo: { name: 'culm-surface', version: '0' } }, () => {
  send('ui/notifications/initialized', {})
  const d = document.documentElement
  new ResizeObserver(() => send('ui/notifications/size-changed', { width: d.scrollWidth, height: d.scrollHeight })).observe(d)
})`

/** The view as one HTML5 document, its script inline (the default CSP allows inline scripts only), built with `renderMount`'s settings. */
export function frameDocument(): string {
  const js = buildSync({
    stdin: {
      contents: FRAME_BRIDGE,
      resolveDir: fileURLToPath(
        new URL('../packages/surface/src/', import.meta.url),
      ),
      loader: 'ts',
    },
    bundle: true,
    format: 'esm',
    target: 'es2022',
    platform: 'browser',
    minify: true,
    conditions: ['@culmjs/source'],
    legalComments: 'none',
    write: false,
  }).outputFiles[0]!.text.trim()
  if (/<\/script/i.test(js)) throw new Error('the bundle closes its own script')
  return `<!doctype html><meta charset=utf-8><title>Surface</title><body><script type=module>${js}</script>`
}

export async function frameBytes(): Promise<Omit<Outcome, 'question'>> {
  const doc = frameDocument()
  const bytes = Buffer.byteLength(doc)
  const probe = Buffer.byteLength(probeSurfaceMin())
  const mount = Buffer.byteLength(await renderMount())
  // self-check: the document in a srcdoc frame (its script from a blob), this page playing host: handshake, one snapshot drawn, one press out
  const s = make()
  const c = s.apply([
    {
      op: 'add',
      tree: HOME,
      parent: 'homeroot',
      index: 0,
      node: {
        id: 'go',
        kind: 'button',
        props: { label: 'Go' },
        action: { name: 'save', description: 'Save it' },
      },
    },
  ] as SurfaceOp[])
  if (!c.ok) throw new Error(`fixture refused: ${JSON.stringify(c.problems)}`)
  const p = await openProduct()
  let ran: string
  try {
    await p.load()
    ran = await p.page.evaluate<string>(`new Promise(done => {
      const seen = []
      const f = document.createElement('iframe')
      // the measuring browser's policy allows 'self' and blob: scripts only, so the inline module moves to a blob here
      const [head, js] = ${JSON.stringify(doc)}.split('<script type=module>')
      const src = URL.createObjectURL(new Blob([js.slice(0, -'</script>'.length)], { type: 'text/javascript' }))
      f.srcdoc = head + '<script type=module src=' + src + '></script>'
      addEventListener('message', ({ data: m }) => {
        seen.push(m.method)
        if (m.method === 'ui/initialize') f.contentWindow.postMessage({ jsonrpc: '2.0', id: m.id, result: {} }, '*')
        if (m.method === 'ui/notifications/initialized') {
          f.contentWindow.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { content: [], structuredContent: ${JSON.stringify(s.snapshot())} } }, '*')
          setTimeout(() => f.contentDocument.querySelector('div').shadowRoot.querySelector('[data-id=go]').click(), 50)
        }
        // a ping with the id of the view's pending tools/call must be answered, not taken as that call's reply; then a teardown
        if (m.method === 'tools/call') {
          seen.push(JSON.stringify(m.params))
          f.contentWindow.postMessage({ jsonrpc: '2.0', id: m.id, method: 'ping' }, '*')
        }
        if (m.method === undefined && m.id !== 'down') {
          seen.push('answered ping ' + JSON.stringify(m))
          f.contentWindow.postMessage({ jsonrpc: '2.0', id: 'down', method: 'ui/resource-teardown', params: {} }, '*')
        }
        if (m.id === 'down') done(seen.join(' ') + ' answered teardown ' + JSON.stringify(m) + ', shadow root then has ' + f.contentDocument.querySelector('div').shadowRoot.childNodes.length + ' nodes')
      })
      setTimeout(() => done('timed out after: ' + seen.join(' ')), 3000)
      document.body.append(f)
    })`)
  } finally {
    await p.close()
  }
  return {
    verdict: bytes <= 11000 && bytes + probe <= 13000 ? 'pass' : 'fail',
    detail: [
      `frame document (mount + MCP Apps bridge, minified, inline module, with a title): ${bytes} B of 11,000 B (${11000 - bytes} B left); with the probe prototype (${probe} B): ${bytes + probe} B of 13,000 B (${13000 - bytes - probe} B left)`,
      `mount.js alone, as renderMount builds it: ${mount} B`,
      'bridge: ui/initialize -> ui/notifications/initialized; patch from ui/notifications/tool-result params.structuredContent and from tools/call results; press/submit -> tools/call { name: action, arguments: event }; goTo -> ui/open-link; ResizeObserver -> ui/notifications/size-changed; host requests (ping, ui/resource-teardown) answered with an empty result, teardown destroys the view; responses told from requests by having no method. NOT handled: ui/notifications/tool-input-partial, tool-input, tool-cancelled, host-context-changed (theme, display mode); handling them would very likely take the document over 11,000 B.',
      `run in a srcdoc frame, script from a blob: ${ran}`,
    ].join('\n'),
  }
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
  ['checks in a surface', checksInSurface],
  ['pending content', pendingContent],
  ['probe bytes', probeBytes],
  ['frame bytes', frameBytes],
]

async function main() {
  const outcomes: Outcome[] = []
  // names given on the command line run only those questions
  const only = process.argv.slice(2)
  for (const [question, run] of QUESTIONS)
    if (!only.length || only.includes(question))
      outcomes.push(await ask(question, run))
  for (const o of outcomes) {
    console.log(`${o.question}: ${o.verdict}`)
    console.log(o.detail)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main()
