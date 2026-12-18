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
