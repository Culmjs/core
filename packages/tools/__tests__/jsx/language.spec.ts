import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRegistry, emptySite, find } from '@culmjs/core'
import { plan } from '@culmjs/core/ops'
import { LOOK } from '../../src/cli/blank.ts'
import { buildWrite } from '../../src/jsx/write.ts'

test('a code text takes its language in JSX', () => {
  for (const [open, close] of [
    ['<Text id="c" level="code" language="ts">', '</Text>'],
  ]) {
    const registry = createRegistry()
    const doc = emptySite('Ada', LOOK)
    const b = buildWrite(doc, registry, {
      page: 'home',
      jsx: `<Column id="k">${open}{"const a = 1"}${close}</Column>`,
    })
    assert.ok(b.ok, JSON.stringify(b))
    const r = plan(doc, registry, {
      site: 'x',
      baseRevision: 0,
      key: 'x',
      ops: b.ops as never[],
    })
    assert.ok(r.ok, JSON.stringify(r))
    const c = find(r.doc.pages[0]!.root, 'c')
    assert.deepEqual(
      [c?.props?.level, c?.props?.language],
      ['code', 'ts'],
      JSON.stringify(c),
    )
  }
})

test('a menu takes its addresses and levels in JSX', () => {
  const registry = createRegistry()
  const doc = emptySite('Ada', LOOK)
  doc.pages[0]!.group = 'Start'
  const b = buildWrite(doc, registry, {
    page: 'home',
    jsx: `<Column id="k"><Menu id="g" which="groups" under={['/', '/docs']} /><Menu id="t" which="page" levels={[2]} /></Column>`,
  })
  assert.ok(b.ok, JSON.stringify(b))
  const r = plan(doc, registry, {
    site: 'x',
    baseRevision: 0,
    key: 'x',
    ops: b.ops as never[],
  })
  assert.ok(r.ok, JSON.stringify(r))
  const at = (id: string) => find(r.doc.pages[0]!.root, id)?.props
  assert.deepEqual(at('g')?.under, ['/', '/docs'])
  assert.deepEqual(at('t')?.levels, [2])
})
