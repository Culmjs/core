// CUJ 10: a product streams a model's ops into a surface, one line at a time, and the page draws each patch in a frame.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_REQUEST_CHARS } from '@culmjs/core/internal/projection'
import { OP_NAMES } from '../../core/src/ops/plan.ts'
import { counter, registryWith } from '../../core/__tests__/islandKit.ts'
import {
  make,
  P,
  readStream,
  REFUSED_EXPECTED,
  registry,
  STREAMS,
  text,
} from '../__tests__/kit.ts'
import { describeSurface } from '../src/index.ts'
import type { Patch, StreamStep, SurfaceOptions } from '../src/index.ts'
import { openProduct, type Product } from './fixtures/page.ts'

let p: Product
before(async () => {
  p = await openProduct()
})
after(async () => {
  await p?.close()
})

const ID = 'cuj10'
const NINE = [
  'add',
  'setProps',
  'setText',
  'setStyle',
  'move',
  'remove',
  'setAction',
  'insertBlock',
  'setBlockSetting',
]
const bare = (l: string) => {
  const o = JSON.parse(l)
  delete o.tree
  return JSON.stringify(o)
}
type Shaped = { id?: unknown; children?: Shaped[] }
const ids = (n: Shaped): string[] => [
  ...(typeof n.id === 'string' ? [n.id] : []),
  ...(Array.isArray(n.children) ? n.children.flatMap(ids) : []),
]
const parse = (l: string): Record<string, unknown> | undefined => {
  try {
    return JSON.parse(l)
  } catch {
    return undefined
  }
}

/** Writes each line on its own, then closes; one step per write. */
function replay(lines: string[], more: Partial<SurfaceOptions> = {}) {
  const s = make({ id: ID, ...more })
  const snapshot = s.snapshot()
  const stream = s.stream()
  const steps: StreamStep[] = lines.map(l => stream.write(l + '\n'))
  steps.push(stream.close())
  return { snapshot, steps, patches: steps.flatMap(x => x.patches) }
}

/** A fresh page with the surface mounted at `snapshot`, and a queue the page drains in one animation frame, each `patch` synchronous. */
async function fresh(snapshot: Patch) {
  await p.load()
  await p.mount()
  await p.page.evaluate(`{
    window.q = []
    window.drain = () => new Promise(r => requestAnimationFrame(() => r(window.q.splice(0).map(x => window.views.host.patch(x)))))
  }`)
  assert.equal(await p.send(snapshot), true)
}
const queue = (patches: Patch[]) =>
  p.page.evaluate(
    `void window.q.push(...JSON.parse(${JSON.stringify(JSON.stringify(patches))}))`,
  )
const drain = () => p.page.evaluate<boolean[]>('window.drain()')
/** The node ids the shadow root shows, a row's key cut off. */
const shown = async () =>
  new Set(
    await p.page.evaluate<string[]>(
      `[...window.root.querySelectorAll('[data-id]')].map(e => e.getAttribute('data-id').split('~')[0])`,
    ),
  )
const q = (id: string, inner = '') =>
  `window.root.querySelector('[data-id=${JSON.stringify(id)}]${inner}')`

test('CUJ 10: each recorded stream, one line at a time, reaches the page before the last line, and no refused node is ever shown', async () => {
  for (const name of [...STREAMS, 'refused']) {
    const lines = readStream(name)
    const s = make({ id: ID })
    await fresh(s.snapshot())
    const stream = s.stream()
    const accepted = new Set<string>()
    const refused = new Set<string>()
    let early = 0
    for (const [i, l] of lines.entries()) {
      const step = stream.write(l + '\n')
      assert.deepEqual(
        step.lines.map(r => r.line),
        [i + 1],
        `${name} line ${i + 1}`,
      )
      const r = step.lines[0]!
      const op = parse(l)
      const added =
        op?.op === 'add' && typeof op.node === 'object' && op.node
          ? ids(op.node as Shaped)
          : []
      for (const id of added) (r.ok ? accepted : refused).add(id)
      await queue(step.patches)
      const res = await drain()
      assert.deepEqual(
        res,
        step.patches.map(() => true),
        `${name} line ${i + 1}`,
      )
      if (i < lines.length - 1) early += res.length
      const dom = await shown()
      for (const id of refused)
        if (!accepted.has(id))
          assert.ok(!dom.has(id), `${name} line ${i + 1}: ${id} is shown`)
      if (r.ok && added[0]) assert.ok(dom.has(added[0]), `${name}: ${added[0]}`)
    }
    assert.ok(early > 0, `${name}: nothing applied before the last line`)
    // the check above is not empty where a stream has refused adds
    if (['form', 'list', 'refused'].includes(name))
      assert.ok(
        [...refused].some(id => !accepted.has(id)),
        `${name}: no refused node to look for`,
      )
  }
})

test('CUJ 10: a stream drained in one frame gives the same page as its patches one at a time', async () => {
  for (const name of [...STREAMS, 'refused']) {
    const { snapshot, patches } = replay(readStream(name))
    assert.ok(patches.length > 0, name)
    await fresh(snapshot)
    await queue(patches)
    assert.deepEqual(
      await drain(),
      patches.map(() => true),
      name,
    )
    const once = await p.dom()
    await fresh(snapshot)
    for (const patch of patches) assert.equal(await p.send(patch), true, name)
    assert.deepEqual(await p.dom(), once, name)
  }
})

test('CUJ 10: refused.jsonl gives REFUSED_EXPECTED, each refusal with its code, node and path', () => {
  const lines = replay(readStream('refused')).steps.flatMap(x => x.lines)
  const bad = lines.filter(x => !x.ok)
  assert.deepEqual(
    bad.map(x => [x.line, x.problems[0]!.code]),
    REFUSED_EXPECTED,
  )
  for (const x of bad)
    for (const problem of x.problems)
      assert.equal(typeof problem.code, 'string', `line ${x.line}`)
  assert.deepEqual(
    bad.map(x => [x.problems[0]!.nodeId, x.problems[0]!.path]),
    [
      [undefined, 'line'],
      ['fpw', 'props.input'],
      ['fpw', 'id'],
    ],
  )
  assert.ok(lines.at(-1)!.ok)
})

test('CUJ 10: each recorded stream without tree on any line gives the same steps', () => {
  for (const name of [...STREAMS, 'refused', 'limit-500']) {
    const lines = readStream(name)
    const stripped = lines.map(l => (parse(l) ? bare(l) : l))
    assert.ok(
      stripped.some((l, i) => l !== lines[i]),
      name,
    )
    assert.deepEqual(replay(stripped).steps, replay(lines).steps, name)
  }
  // natural order: the form and the list are refused from line 3, the same with or without tree
  for (const name of ['form', 'list'])
    assert.deepEqual(
      replay(readStream(name))
        .steps.flatMap(x => x.lines)
        .slice(0, 3)
        .map(x => x.ok),
      [true, true, false],
      name,
    )
})

test('CUJ 10: a line past the element or depth ceiling is refused on that line, and the page keeps the rest', async () => {
  const over = [
    ...['a', 'b', 'c'].map(id => bare(JSON.stringify(text(id, id)))),
    '{"op":"setText","id":"a","text":"still here"}',
  ]
  const e = replay(over, { profile: { ...P, elements: 5 } })
  const lines = e.steps.flatMap(x => x.lines)
  assert.deepEqual(
    lines.map(x => [x.line, x.ok || x.problems[0]!.code]),
    [
      [1, true],
      [2, true],
      [3, 'RESOURCE_LIMIT_EXCEEDED'],
      [4, true],
    ],
  )
  await fresh(e.snapshot)
  await queue(e.patches)
  assert.deepEqual(await drain(), [true, true, true])
  const dom = await shown()
  assert.deepEqual(
    ['a', 'b', 'c'].map(id => dom.has(id)),
    [true, true, false],
  )
  assert.equal(await p.page.evaluate(`${q('a')}.textContent`), 'still here')

  const box = (id: string, parent: string) =>
    JSON.stringify({
      op: 'add',
      parent,
      index: 0,
      node: { id, kind: 'box' },
    })
  const deep = replay(
    [
      box('d1', 'homeroot'),
      box('d2', 'd1'),
      box('d3', 'd2'),
      box('d4', 'd3'),
      bare(JSON.stringify(text('after', 'after'))),
    ],
    { profile: { ...P, depth: 4 } },
  )
  const dl = deep.steps.flatMap(x => x.lines)
  assert.deepEqual(
    dl.map(x => [x.line, x.ok || x.problems[0]!.code]),
    [
      [1, true],
      [2, true],
      [3, true],
      [4, 'RESOURCE_LIMIT_EXCEEDED'],
      [5, true],
    ],
  )
  await fresh(deep.snapshot)
  await queue(deep.patches)
  assert.ok((await drain()).every(Boolean))
  const deepDom = await shown()
  assert.ok(deepDom.has('after'))
  assert.ok(!deepDom.has('d4'))
})

test('CUJ 10: whitespace-only lines change nothing; a line one past the cap is refused once and the next applies', async () => {
  for (const name of STREAMS) {
    const lines = readStream(name)
    const s1 = make({ id: ID }).stream()
    const s2 = make({ id: ID }).stream()
    const plain = s1.write(lines.join('\n') + '\n')
    const spaced = s2.write(
      ' \t\n\r\n' + lines.join('\n   \n\t\r\n\n') + '\n \n',
    )
    assert.deepEqual(spaced, plain, name)
  }
  const first = bare(readStream('summary')[0]!)
  const r = replay(['x'.repeat(MAX_REQUEST_CHARS + 1), first])
  const lines = r.steps.flatMap(x => x.lines)
  assert.deepEqual(
    lines.map(x => [x.line, x.ok || x.problems[0]!.code]),
    [
      [1, 'RESOURCE_LIMIT_EXCEEDED'],
      [2, true],
    ],
  )
  await fresh(r.snapshot)
  await queue(r.patches)
  assert.deepEqual(await drain(), [true])
  assert.ok((await shown()).has('h1'))
})

test('CUJ 10: limit-500.jsonl plus one more line: the 501st line stops the stream', () => {
  const lines = readStream('limit-500')
  assert.equal(lines.length, 500)
  const stream = make({ id: ID }).stream()
  const steps = lines.map(l => stream.write(l + '\n'))
  assert.ok(steps.every(x => x.lines.length === 1 && !x.stopped))
  const more = stream.write('{"op":"setText","id":"t0","text":"one more"}\n')
  assert.deepEqual(
    [more.lines, more.patches, more.stopped?.code, more.stopped?.path],
    [[], [], 'RESOURCE_LIMIT_EXCEEDED', 'stream'],
  )
  const closed = stream.close()
  assert.equal(closed.applied + closed.refused, 500)
})

test('CUJ 10: two replays of each recorded stream with the same id give the same steps, patches included', () => {
  for (const name of [...STREAMS, 'refused', 'limit-500']) {
    const a = replay(readStream(name))
    const b = replay(readStream(name))
    assert.ok(a.patches.length > 0, name)
    assert.deepEqual(b.steps, a.steps, name)
    assert.deepEqual(b.snapshot, a.snapshot, name)
  }
})

test('CUJ 10: replay compute of the 500-op stream (Node apply plus mount patch)', async t => {
  const lines = readStream('limit-500')
  const s = make({ id: ID })
  await fresh(s.snapshot())
  const stream = s.stream()
  const t0 = performance.now()
  const patches = lines.flatMap(l => stream.write(l + '\n').patches)
  const node = performance.now() - t0
  await queue(patches)
  const [page, oks] = await p.page.evaluate<[number, boolean[]]>(
    `new Promise(r => requestAnimationFrame(() => {
      const t0 = performance.now()
      const oks = window.q.splice(0).map(x => window.views.host.patch(x))
      document.body.offsetHeight
      r([performance.now() - t0, oks])
    }))`,
  )
  assert.deepEqual(
    oks,
    patches.map(() => true),
  )
  const total = node + page
  t.diagnostic(
    `500 ops: ${total.toFixed(1)} ms (node ${node.toFixed(1)}, page ${page.toFixed(1)}), ${patches.length} patches`,
  )
  if (process.env.CULM_REFERENCE === '1')
    assert.ok(total <= 5000, `500 ops took ${total.toFixed(1)} ms, over 5000`)
  else
    t.diagnostic(
      '5000 ms not asserted: set CULM_REFERENCE=1 on the reference machine',
    )
})

test('CUJ 10: the form arrives whole in refused.jsonl, and a submit reaches onAction with typed values', async () => {
  const form = replay(readStream('form')).steps.flatMap(x => x.lines)
  assert.deepEqual([form.length, form.filter(x => x.ok).length], [8, 2])
  const r = replay(readStream('refused').slice(0, 3))
  assert.ok(r.steps.flatMap(x => x.lines).every(x => x.ok))
  await fresh(r.snapshot)
  await queue(r.patches)
  assert.deepEqual(await drain(), [true, true, true])
  const values = {
    fname: 'Ada',
    femail: 'ada@example.com',
    fmsg: 'Hello there',
  }
  for (const [id, v] of Object.entries(values))
    await p.page.evaluate(
      `${q(id, ' [data-key]')}.value = ${JSON.stringify(v)}`,
    )
  await p.page.evaluate(`${q('fsend')}.click()`)
  assert.deepEqual(await p.events(), [
    {
      host: 'host',
      kind: 'submit',
      node: 'f',
      action: 'contact',
      input: {
        name: 'Ada',
        email: 'ada@example.com',
        message: 'Hello there',
      },
    },
  ])
})

test('CUJ 10: every op outside the nine is refused, and an island, live data or an embed is a policy violation', () => {
  const others = OP_NAMES.filter(o => !NINE.includes(o))
  assert.equal(others.length, OP_NAMES.length - 8)
  const r = replay(others.map(op => JSON.stringify({ op })))
  const lines = r.steps.flatMap(x => x.lines)
  assert.equal(r.patches.length, 0)
  assert.deepEqual(
    lines.map(x => !x.ok && x.problems[0]!.code),
    others.map(() => 'INVALID_OPERATION'),
  )
  assert.ok(r.steps.every(x => !x.stopped))

  const add = (node: object) =>
    JSON.stringify({ op: 'add', parent: 'homeroot', index: 0, node })
  // the island is registered here, so only the surface's rule refuses it
  const cases: [string, object, Partial<SurfaceOptions>, string, string[]][] = [
    [
      'island',
      { id: 'x', kind: 'island', props: { island: 'counter' } },
      { registry: registryWith(counter()) },
      'surface.island',
      ['POLICY_VIOLATION'],
    ],
    [
      'embed',
      {
        id: 'y',
        kind: 'embed',
        props: { provider: 'youtube', id: 'dQw4w9WgXcQ' },
      },
      {},
      'surface.embed',
      ['POLICY_VIOLATION'],
    ],
    // a surface has no op to declare a live source, so the source is unknown as well
    [
      'live',
      { id: 'z', kind: 'box', live: { source: 'feed', load: 'view' } },
      {},
      'surface.backend',
      ['POLICY_VIOLATION', 'UNKNOWN_SOURCE'],
    ],
  ]
  for (const [what, node, more, rule, codes] of cases) {
    const c = replay([add(node)], more)
    const line = c.steps.flatMap(x => x.lines)[0]!
    assert.ok(!line.ok, what)
    assert.deepEqual(
      line.problems.map(x => x.code),
      codes,
      what,
    )
    assert.ok(
      line.problems.some(x => x.code === 'POLICY_VIOLATION' && x.rule === rule),
      what,
    )
    assert.equal(c.patches.length, 0, what)
  }
})

test('CUJ 10: describeSurface for the test registry fits in 6,000 characters', t => {
  const d = describeSurface(registry(), P)
  assert.ok(d.ok, JSON.stringify(!d.ok && d.problems))
  t.diagnostic(`describeSurface length: ${d.text.length}`)
  assert.ok(d.text.length <= 6000, `${d.text.length} characters`)
})
