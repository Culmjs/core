import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRegistry, emptySite, type Node } from '@culmjs/core'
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
