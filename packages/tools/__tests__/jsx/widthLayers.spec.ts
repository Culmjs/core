import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createRegistry,
  emptySite,
  find,
  plan,
  type Node,
  type SiteDocument,
} from '@culmjs/core'
import { LOOK } from '../../src/cli/blank.ts'
import { buildWrite } from '../../src/jsx/write.ts'
import { emit } from '../../src/jsx/tree.ts'

test('states={{ md, sm }} is the style.md and style.sm of the node, and emit writes it back the same way', () => {
  const doc = emptySite('S', LOOK)
  const registry = createRegistry()
  const b = buildWrite(doc, registry, {
    page: 'home',
    jsx: '<Row id="r" states={{ md: { gap: 12 }, sm: { gap: 6 } }}><Text id="t">Hi</Text></Row>',
  })
  assert.ok(b.ok, JSON.stringify(!b.ok && b.problems))
  assert.deepEqual(b.warnings, [])
  const node = b.ops.find(o => o.op === 'add')!.node as Node
  const style = node.style as Record<string, unknown>
  assert.deepEqual(style.md, { gap: 12 })
  assert.deepEqual(style.sm, { gap: 6 })
  const out = emit(node, '', registry)
  assert.match(out, /states=\{\{ md: \{ gap: 12 \}, sm: \{ gap: 6 \} \}\}/)
})

test('states={{ focusWithin }} is the style.focusWithin of a container, and emit writes it back the same way', () => {
  const doc = emptySite('S', LOOK)
  const registry = createRegistry()
  const b = buildWrite(doc, registry, {
    page: 'home',
    jsx: '<Column id="c" states={{ focusWithin: { borderColor: "brand" } }}><Text id="t">Hi</Text></Column>',
  })
  assert.ok(b.ok, JSON.stringify(!b.ok && b.problems))
  assert.deepEqual(b.warnings, [])
  const node = b.ops.find(o => o.op === 'add')!.node as Node
  assert.deepEqual((node.style as Record<string, unknown>).focusWithin, {
    borderColor: 'brand',
  })
  assert.match(
    emit(node, '', registry),
    /states=\{\{ focusWithin: \{ borderColor: "brand" \} \}\}/,
  )
})

test('a when entry keeps its hover, dark and darkHover: written, emitted, and changed or cleared on a block that is on the page', () => {
  const registry = createRegistry()
  const doc = emptySite('S', LOOK)
  const jsx = (when: string) =>
    `<Box id="c" state={[{ name: "s", values: "on-off", initial: "off" }]} states={{ when: [${when}] }}><Text id="t">Hi</Text></Box>`
  const first = buildWrite(doc, registry, {
    page: 'home',
    jsx: jsx(
      '{ state: "s", is: "on", decl: { bg: "line" }, hover: { background: "muted" }, dark: { bg: "ink" }, darkHover: { bg: "brand" } }',
    ),
  })
  assert.ok(first.ok, JSON.stringify(!first.ok && first.problems))
  const node = first.ops.find(o => o.op === 'add')!.node as Node
  const entry = {
    state: 's',
    is: 'on',
    decl: { bg: 'line' },
    hover: { bg: 'muted' },
    dark: { bg: 'ink' },
    darkHover: { bg: 'brand' },
  }
  assert.deepEqual(node.style!.when, [entry])
  assert.match(
    emit(node, '', registry),
    /hover: \{ bg: "muted" \}, dark: \{ bg: "ink" \}, darkHover: \{ bg: "brand" \}/,
  )
  doc.pages[0]!.root.children = [node]
  const second = buildWrite(doc, registry, {
    page: 'home',
    target: 'c',
    jsx: jsx(
      '{ state: "s", is: "on", decl: { bg: "line" }, hover: { bg: "ink" } }',
    ),
  } as never)
  assert.ok(second.ok, JSON.stringify(!second.ok && second.problems))
  const at = (layer: string) => ({ when: { state: 's', is: 'on', layer } })
  assert.deepEqual(
    second.ops
      .filter(o => o.op === 'setStyle')
      .map(o => [o.layer, o.decl] as unknown),
    [
      [at('hover'), { bg: 'ink' }],
      [at('dark'), { bg: null }],
      [at('darkHover'), { bg: null }],
    ],
  )
})

test('states={{ expanded }} is the style.expanded of a button that opens a layer, and emit writes it back the same way', () => {
  const registry = createRegistry()
  const b = buildWrite(emptySite('S', LOOK), registry, {
    page: 'home',
    jsx: '<Column id="c"><Button id="b" opens="p" command="toggle-popover" states={{ expanded: { bg: "muted" } }}>Open</Button><Column id="p" layer="popover-auto"><Text id="t">Hi</Text></Column></Column>',
  })
  assert.ok(b.ok, JSON.stringify(!b.ok && b.problems))
  const node = b.ops.find(o => o.op === 'add')!.node as Node
  assert.deepEqual(
    (node.children![0]!.style as Record<string, unknown>).expanded,
    {
      bg: 'muted',
    },
  )
  assert.match(
    emit(node, '', registry),
    /states=\{\{ expanded: \{ bg: "muted" \} \}\}/,
  )
})

test('a write onto a block that is on the page keeps the order of its when entries, whatever moves between their parts', () => {
  const registry = createRegistry()
  // a small seeded source, so a failure can be run again
  let seed = 1
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const PARTS = ['decl', 'hover', 'dark', 'darkHover']
  const BG = ['ink', 'line', 'muted', 'brand']
  /** Three entries, each with one part or more that sets something. */
  const entries = () =>
    ['a', 'b', 'c'].map(is => {
      const sure = PARTS[Math.floor(rnd() * 4)]
      const e: Record<string, unknown> = { state: 's', is, decl: {} }
      for (const part of PARTS)
        if (part === sure || rnd() < 0.3)
          e[part] = { bg: BG[Math.floor(rnd() * 4)] }
      return e
    })
  const jsx = (when: unknown) =>
    `<Box id="c" state={[{ name: "s", values: ["a", "b", "c"], initial: "a" }]} states={{ when: ${JSON.stringify(when)} }}><Text id="t">Hi</Text></Box>`
  const put = (doc: SiteDocument, when: unknown, more: object) => {
    const b = buildWrite(doc, registry, {
      page: 'home',
      jsx: jsx(when),
      ...more,
    } as never)
    assert.ok(b.ok, JSON.stringify(!b.ok && b.problems))
    if (!b.ops.length) return doc
    const r = plan(doc, registry, {
      site: 's',
      baseRevision: 0,
      key: 'k',
      ops: b.ops as never[],
    })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return r.doc
  }
  for (let i = 0; i < 300; i++) {
    const [from, to] = [entries(), entries()]
    const first = put(emptySite('S', LOOK), from, {})
    const second = put(first, to, { target: 'c' })
    const when = (doc: SiteDocument) =>
      find(doc.pages[0]!.root, 'c')!.style!.when
    assert.deepEqual(when(first), from)
    assert.deepEqual(when(second), to, JSON.stringify({ i, from }))
  }
})
