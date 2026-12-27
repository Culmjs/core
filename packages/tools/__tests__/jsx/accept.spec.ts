import test from 'node:test'
import assert from 'node:assert/strict'
import { createRegistry, emptySite, find, type Node } from '@culmjs/core'
import { plan } from '@culmjs/core/ops'
import { LOOK } from '../../src/cli/blank.ts'
import { buildWrite } from '../../src/jsx/write.ts'

const registry = createRegistry()
const why = { overlap: 'The stamp sits on the card.' }
const words = (id: string, text = 'Words'): Node =>
  ({
    id,
    kind: 'text',
    name: id,
    slot: { grow: 0, align: 'stretch' },
    props: { level: 'p', runs: [{ text }] },
    accept: { 'orphan-heading': 'Short on purpose.' },
  }) as Node
const card = (children: Node[]): Node =>
  ({
    id: 'card',
    kind: 'column',
    name: 'card',
    slot: { grow: 0, align: 'stretch' },
    accept: why,
    children,
  }) as Node

/** The site after a write over a page of `kids` (a column `card` and a text in it, each with a finding it accepts), and the write's warnings about them. */
const written = (
  jsx: string,
  kids: Node[] = [card([words('t')])],
  whole = false,
) => {
  const doc = emptySite('Ada', LOOK)
  doc.pages[0]!.root.children = kids
  const b = buildWrite(doc, registry, {
    ...(whole ? {} : { page: 'home' }),
    jsx,
  })
  assert.ok(b.ok, JSON.stringify(b))
  const r = plan(doc, registry, {
    site: 'x',
    baseRevision: 0,
    key: 'x',
    ops: b.ops as never[],
  })
  assert.ok(r.ok, JSON.stringify(r))
  const roots = [r.doc.pages[0]!.root, r.doc.footer].filter(x => !!x)
  const accepting: string[] = []
  const read = (n: Node) => {
    if (n.accept) accepting.push(n.id)
    n.children?.forEach(read)
  }
  roots.forEach(read)
  return {
    accept: (id: string) => roots.map(x => find(x, id)).find(x => x)?.accept,
    accepting,
    gone: b.warnings.map(w => w.message).filter(m => /accepted/.test(m)),
  }
}

test('a rewrite from JSX keeps what a block accepts by its id, in place or moved', () => {
  for (const jsx of [
    '<Column id="card" style={{ gap: 9 }}><Text id="t">Other words</Text></Column>',
    '<Text id="t">Words</Text><Column id="card"><Text>New</Text></Column>',
  ]) {
    const r = written(jsx)
    assert.deepEqual(r.accept('card'), why, jsx)
    assert.ok(r.accept('t'), jsx)
    assert.deepEqual(r.gone, [], jsx)
  }
})

test('a rewrite that drops the id of a block that accepts a finding says so', () => {
  const r = written('<Column id="card"><Text>Words</Text></Column>')
  assert.deepEqual(r.accept('card'), why)
  assert.equal(r.gone.length, 1)
  assert.match(r.gone[0]!, /"t" is gone.*orphan-heading.*write.*id="t"/)
  assert.equal(written('<Text>Words</Text>').gone.length, 2)
})

test('a block written with no id takes no reason, also when the id made for it is that of the block it replaces', () => {
  const r = written('<Text>Prices are per person and rise in summer</Text>', [
    words('textpricesareper', 'Prices are per night'),
  ])
  assert.ok(
    'accept' in r && r.accept('textpricesareper') === undefined,
    'the made-up id is the old one',
  )
  assert.deepEqual(r.accepting, [])
  assert.equal(r.gone.length, 1)
})

test('a block of another kind does not take the reason of the one its id named, and the write says so', () => {
  for (const jsx of [
    // the child stays, so the row is stored under a new id
    '<Row id="card"><Text id="t">Words</Text></Row>',
    '<Row id="card"><Text>Words</Text></Row><Text id="t">Words</Text>',
  ]) {
    const r = written(jsx)
    assert.deepEqual(r.accepting, ['t'], jsx)
    assert.equal(r.gone.length, 1, jsx)
    assert.match(r.gone[0]!, /"card" is gone.*overlap.*of another kind/)
  }
})

test('of two blocks written with one id, neither takes the reason unless only one is of its kind', () => {
  const two = written('<Text id="t">New</Text><Text id="t">Words</Text>', [
    words('t'),
  ])
  assert.deepEqual(two.accepting, [])
  assert.equal(two.gone.length, 1)
  assert.match(two.gone[0]!, /"t" is gone.*one of two with that id/)
  const clear = written(
    '<Button id="t" label="Go" /><Text id="t">Words</Text>',
    [words('t')],
  )
  assert.deepEqual(clear.accepting, ['t'])
  assert.deepEqual(clear.gone, [])
})

test('a block moved from a page to the footer in one write loses its reason, and the write says so', () => {
  const r = written(
    '<Page path="/"><Text>Hello</Text></Page><Footer><Text id="t">Words</Text></Footer>',
    [words('t')],
    true,
  )
  assert.deepEqual(r.accepting, [])
  assert.equal(r.gone.length, 1)
  assert.match(r.gone[0]!, /"t" is gone.*in another tree/)
})
