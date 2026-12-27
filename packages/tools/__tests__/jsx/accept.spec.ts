import test from 'node:test'
import assert from 'node:assert/strict'
import { createRegistry, emptySite, find, type Node } from '@culmjs/core'
import { plan } from '@culmjs/core/ops'
import { LOOK } from '../../src/cli/blank.ts'
import { buildWrite } from '../../src/jsx/write.ts'

const registry = createRegistry()
const why = { overlap: 'The stamp sits on the card.' }
const words = (id: string): Node =>
  ({
    id,
    kind: 'text',
    name: id,
    slot: { grow: 0, align: 'stretch' },
    props: { level: 'p', runs: [{ text: 'Words' }] },
    accept: { 'orphan-heading': 'Short on purpose.' },
  }) as Node

/** The page after a write over a column `card` and a text in it, each with a finding it accepts, and the write's warnings. */
const written = (jsx: string) => {
  const doc = emptySite('Ada', LOOK)
  doc.pages[0]!.root.children = [
    {
      id: 'card',
      kind: 'column',
      name: 'card',
      slot: { grow: 0, align: 'stretch' },
      accept: why,
      children: [words('t')],
    } as Node,
  ]
  const b = buildWrite(doc, registry, { page: 'home', jsx })
  assert.ok(b.ok, JSON.stringify(b))
  const r = plan(doc, registry, {
    site: 'x',
    baseRevision: 0,
    key: 'x',
    ops: b.ops as never[],
  })
  assert.ok(r.ok, JSON.stringify(r))
  const root = r.doc.pages[0]!.root
  return {
    accept: (id: string) => find(root, id)?.accept,
    first: root.children![0]!,
    gone: b.warnings.map(w => w.message).filter(m => /accepted/.test(m)),
  }
}

test('a rewrite from JSX keeps what a block accepts by its id, in place, moved or as another kind', () => {
  for (const jsx of [
    '<Column id="card" style={{ gap: 9 }}><Text id="t">Other words</Text></Column>',
    '<Row id="card"><Button id="t" label="Go" /></Row>',
    '<Text id="t">Words</Text><Column id="card"><Text>New</Text></Column>',
  ]) {
    const r = written(jsx)
    assert.deepEqual(r.accept('card'), why, jsx)
    assert.ok(r.accept('t'), jsx)
    assert.deepEqual(r.gone, [], jsx)
  }
})

test('a block of another kind that keeps a child is stored under a new id, and keeps what it accepts', () => {
  const r = written('<Row id="card"><Text id="t">Words</Text></Row>')
  assert.equal(r.first.kind, 'row')
  assert.notEqual(r.first.id, 'card')
  assert.deepEqual(r.first.accept, why)
  assert.ok(r.accept('t'))
  assert.deepEqual(r.gone, [])
})

test('a rewrite that drops the id of a block that accepts a finding says so', () => {
  const r = written('<Column id="card"><Text>Words</Text></Column>')
  assert.deepEqual(r.accept('card'), why)
  assert.equal(r.gone.length, 1)
  assert.match(r.gone[0]!, /"t" is gone.*orphan-heading.*id="t"/)
  assert.equal(written('<Text>Words</Text>').gone.length, 2)
})
