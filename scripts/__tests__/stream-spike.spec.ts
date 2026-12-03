import assert from 'node:assert/strict'
import test from 'node:test'
import { readStream, STREAMS } from '../../packages/surface/__tests__/kit.ts'
import { replay, walkAdded } from '../stream-spike.ts'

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
