import assert from 'node:assert/strict'
import test from 'node:test'
import {
  readStream,
  REFUSED_EXPECTED,
  STREAMS,
} from '../../packages/surface/__tests__/kit.ts'
import { expandOf, replay, shortOf, walkAdded } from '../stream-spike.ts'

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
