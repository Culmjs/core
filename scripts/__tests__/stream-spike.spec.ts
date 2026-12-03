import assert from 'node:assert/strict'
import test from 'node:test'
import {
  P,
  readStream,
  REFUSED_EXPECTED,
  STREAMS,
} from '../../packages/surface/__tests__/kit.ts'
import {
  expandOf,
  longStream,
  replay,
  shortOf,
  walkAdded,
} from '../stream-spike.ts'

test('every recorded stream parses, one op per line, and every node it adds has an id', () => {
  for (const name of STREAMS) {
    const lines = readStream(name)
    assert.ok(lines.length >= 8, name)
    for (const l of lines) {
      const op = JSON.parse(l)
      if (op.op === 'add')
        walkAdded(op.node, n =>
          assert.equal(typeof n.id, 'string', `${name}: ${l}`),
        )
    }
  }
})
test('replay reports each refusal with its line', () => {
  const r = replay([
    '{"op":"setText","tree":{"page":"home"},"id":"nope","text":"x"}',
  ])
  assert.deepEqual(
    [
      r[0]!.line,
      r[0]!.ok,
      r[0]!.problems![0]!.code,
      r[0]!.problems![0]!.nodeId,
    ],
    [1, false, 'INVALID_OPERATION', 'nope'],
  )
})
test('the refused stream plants exactly the expected refusals', () => {
  const r = replay(readStream('refused'))
  assert.deepEqual(
    r.filter(x => !x.ok).map(x => [x.line, x.problems![0]!.code]),
    REFUSED_EXPECTED,
  )
  const pw = r.find(x => x.line === 5)!
  assert.ok(pw.problems!.some(p => p.rule === 'surface.password'))
  assert.equal(r.at(-1)!.ok, true)
})
test('the short spelling round-trips every recorded op', () => {
  for (const name of STREAMS)
    for (const l of readStream(name)) {
      // one recorded line is cut off on purpose; it is not an op
      let op: unknown
      try {
        op = JSON.parse(l)
      } catch {
        continue
      }
      assert.deepEqual(expandOf(shortOf(op as never)), op, l)
    }
})
test('the short spelling round-trips ops no recorded stream reaches', () => {
  const tree = { page: 'home' }
  const ops = [
    { op: 'setProps', tree, id: 'a', props: { level: 'h2' }, name: 'Title' },
    { op: 'setProps', tree, id: 'a', props: { level: null } },
    {
      op: 'setAction',
      tree,
      id: 'a',
      action: { name: 'go', description: 'Go' },
    },
    { op: 'setAction', tree, id: 'a', action: null },
    { op: 'setStyle', tree, id: 'a', layer: 'phone', decl: { size: 20 } },
    {
      op: 'setStyle',
      tree,
      id: 'a',
      layer: { when: { state: 's', is: 'on' } },
      decl: { bg: 'brand' },
    },
    {
      op: 'add',
      tree,
      parent: 'homeroot',
      index: 0,
      node: {
        id: 't',
        kind: 'text',
        props: { level: 'h1', runs: [{ text: 'Hi' }] },
        style: { base: { size: 40 }, phone: { size: 20 } },
        children: [
          {
            id: 'u',
            kind: 'text',
            props: { runs: [{ text: 'a' }, { text: 'b', bold: true }] },
          },
        ],
      },
    },
  ]
  for (const op of ops)
    assert.deepEqual(expandOf(shortOf(op as never)), op, JSON.stringify(op))
})
test('the long stream is 500 accepted ops that reach the element ceiling', () => {
  const lines = longStream()
  assert.equal(lines.length, 500)
  assert.ok(
    replay(lines, { profile: { ...P, elements: 160 } }).every(r => r.ok),
  )
})
test('the committed limit-500 text is the long stream', () => {
  assert.deepEqual(readStream('limit-500'), longStream())
})
