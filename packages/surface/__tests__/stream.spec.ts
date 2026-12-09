import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MAX_REQUEST_CHARS } from '@culmjs/core/internal/projection'
import type { StreamStep } from '../src/index.ts'
import { make, P, readStream, REFUSED_EXPECTED, STREAMS, text } from './kit.ts'

const bare = (l: string) => {
  const o = JSON.parse(l)
  delete o.tree
  return JSON.stringify(o)
}

/** Streams whose lines all come in an order the surface accepts; `form` and `list` do not (ORDER_RULES). */
const IN_ORDER = ['cards', 'settings', 'summary', 'wizard']

/** Three adds that take a 5-element surface past its ceiling on the third, then a change to the first. */
const OVER_ELEMENTS = [
  ...['a', 'b', 'c'].map(id => bare(JSON.stringify(text(id, id)))),
  '{"op":"setText","id":"a","text":"still here"}',
]

/** Writes `whole` cut at `cuts`, then closes; every step's results run together. */
function run(whole: string, cuts: number[]) {
  const s = make().stream()
  const at = [0, ...cuts, whole.length]
  const steps: StreamStep[] = at
    .slice(1)
    .map((end, i) => s.write(whole.slice(at[i], end)))
  const last = s.close()
  steps.push(last)
  return {
    lines: steps.flatMap(x => x.lines),
    patches: steps.flatMap(x => x.patches),
    stopped: steps.flatMap(x => (x.stopped ? [x.stopped] : [])),
    counts: [last.applied, last.refused],
  }
}

test('each recorded stream applies line by line, with a patch per applied op', () => {
  for (const name of STREAMS) {
    const lines = readStream(name)
    const step = make()
      .stream()
      .write(lines.map(l => l + '\n').join(''))
    assert.equal(step.lines.filter(r => r.ok).length, step.patches.length)
    assert.deepEqual(
      step.lines.map(r => r.line),
      lines.map((_, i) => i + 1),
      name,
    )
    for (const r of step.lines)
      if (!r.ok) assert.ok(r.problems[0]!.code, `${name} line ${r.line}`)
    assert.equal(step.stopped, undefined)
  }
  // natural order: the form and the list are refused after line 2
  for (const name of ['form', 'list']) {
    const r = make()
      .stream()
      .write(readStream(name).join('\n') + '\n').lines
    assert.deepEqual(
      r.slice(0, 3).map(x => x.ok),
      [true, true, false],
      name,
    )
  }
  for (const name of IN_ORDER) {
    const r = make()
      .stream()
      .write(readStream(name).join('\n') + '\n').lines
    assert.ok(
      r.every(x => x.ok),
      `${name}: ${JSON.stringify(r.find(x => !x.ok))}`,
    )
  }
})

test('a line without tree is applied on the home page, the same as with it', () => {
  for (const name of STREAMS) {
    const a = make({ id: 's' })
      .stream()
      .write(readStream(name).join('\n') + '\n')
    const b = make({ id: 's' })
      .stream()
      .write(readStream(name).map(bare).join('\n') + '\n')
    assert.deepEqual(b, a, name)
  }
  const wrong = make()
    .stream()
    .write('{"op":"setText","tree":{"page":"away"},"id":"x","text":"y"}\n')
  assert.equal(wrong.lines[0]!.ok, false)
})

test('a refused line is reported with its line, code, node and path, and later lines still apply', () => {
  const r = make()
    .stream()
    .write(readStream('refused').join('\n') + '\n').lines
  const bad = r.filter(x => !x.ok)
  assert.deepEqual(
    bad.map(x => [x.line, x.problems[0]!.code]),
    REFUSED_EXPECTED,
  )
  assert.equal(bad[1]!.problems[0]!.rule, 'surface.password')
  assert.equal(bad[2]!.problems[0]!.nodeId, 'fpw')
  assert.ok(bad.some(x => x.problems[0]!.nodeId && x.problems[0]!.path))
  assert.ok(r.at(-1)!.ok)
})

test('a line that is not a JSON object is refused at path line', () => {
  const r = make().stream().write('nope\n[1]\n"x"\nnull\n').lines
  assert.deepEqual(
    r.map(x => !x.ok && [x.line, x.problems[0]!.code, x.problems[0]!.path]),
    [1, 2, 3, 4].map(i => [i, 'INVALID_OPERATION', 'line']),
  )
})

test('refused lines count toward the limit, blank and whitespace-only lines do not, and the stream stops at 500', () => {
  const s = make().stream()
  const out = s.write(' \t\n\r\n'.repeat(3) + 'nope\n'.repeat(501))
  assert.deepEqual([out.lines.length, out.lines[0]!.line], [500, 1])
  assert.deepEqual(
    [out.stopped!.code, out.stopped!.path],
    ['RESOURCE_LIMIT_EXCEEDED', 'stream'],
  )
  assert.deepEqual([out.stopped!.measured, out.stopped!.limit], [501, 500])
  const later = s.write(readStream('summary')[0] + '\n')
  assert.deepEqual(
    [later.lines, later.patches, later.stopped!.code],
    [[], [], 'RESOURCE_LIMIT_EXCEEDED'],
  )
  const closed = s.close()
  assert.deepEqual([closed.applied, closed.refused], [0, 500])
  assert.deepEqual(
    [s.write('\n').stopped!.code, s.write('\n').stopped!.path],
    ['INVALID_OPERATION', 'stream'],
  )
})

test('500 lines are all applied; nothing stops', () => {
  const s = make().stream()
  const first = readStream('summary')[0]!
  const set = (i: number) => `{"op":"setText","id":"h1","text":"v${i}"}\n`
  let all = first + '\n'
  for (let i = 1; i < 500; i++) all += set(i)
  const out = s.write(all)
  assert.deepEqual([out.lines.length, out.stopped], [500, undefined])
  assert.ok(out.lines.every(x => x.ok))
  assert.deepEqual([s.close().applied], [500])
})

test('a line that takes the surface past its element or depth ceiling is refused on that line, and later lines apply', () => {
  const r = make({ profile: { ...P, elements: 5 } })
    .stream()
    .write(OVER_ELEMENTS.join('\n') + '\n').lines
  assert.equal(r.find(x => !x.ok)!.problems[0]!.code, 'RESOURCE_LIMIT_EXCEEDED')
  assert.equal(r.find(x => !x.ok)!.line, 3)
  assert.ok(r.at(-1)!.ok)
})

test('a line split anywhere gives the same results as the whole line', () => {
  const whole =
    readStream('form').map(bare).join('\r\n') +
    '\r\n' +
    '{"op":"setText","id":"h1","text":"a😀b"}'
  const ref = run(whole, [whole.length])
  // the last line has no newline: `close` applies it
  assert.ok(ref.lines.at(-1)!.ok)
  assert.equal(ref.lines.length, readStream('form').length + 1)
  for (let i = 1; i < whole.length; i++)
    assert.deepEqual(run(whole, [i]), ref, `split at ${i}`)
  // one character at a time
  assert.deepEqual(
    run(
      whole,
      Array.from({ length: whole.length - 1 }, (_, i) => i + 1),
    ),
    ref,
  )
})

test('an endless line, whitespace or not, is refused once, and the next line applies', () => {
  for (const c of ['x', ' ']) {
    const s = make().stream()
    const a = s.write(c.repeat(MAX_REQUEST_CHARS + 1))
    const more = s.write(c.repeat(MAX_REQUEST_CHARS))
    const b = s.write(c.repeat(10) + '\n' + readStream('summary')[0] + '\n')
    const all = [...a.lines, ...more.lines, ...b.lines]
    assert.deepEqual(
      all.map(x => x.ok),
      [false, true],
      JSON.stringify(c),
    )
    assert.ok(!all[0]!.ok)
    assert.deepEqual(
      [all[0]!.problems[0]!.code, all[0]!.problems[0]!.path, all[1]!.line],
      ['RESOURCE_LIMIT_EXCEEDED', 'line', 2],
    )
    assert.deepEqual(
      [all[0]!.problems[0]!.measured, all[0]!.problems[0]!.limit],
      [MAX_REQUEST_CHARS + 1, MAX_REQUEST_CHARS],
    )
  }
  // a whole line past the cap is refused the same way
  const whole = make()
    .stream()
    .write('x'.repeat(MAX_REQUEST_CHARS + 1) + '\n').lines
  assert.deepEqual(
    whole.map(x => !x.ok && x.problems[0]!.code),
    ['RESOURCE_LIMIT_EXCEEDED'],
  )
})

test('apply and setData between writes come in call order, and the next line plans on top of them', () => {
  const surface = make()
  const s = surface.stream()
  assert.ok(surface.apply([text('t', 'one')]).ok)
  const data = surface.setData({ rows: { tasks: [] } })
  assert.ok(data.ok)
  const r = s.write('{"op":"setText","id":"t","text":"two"}\n')
  assert.ok(r.lines[0]!.ok)
  assert.equal(r.patches[0]!.from, data.patch.v)
  assert.equal(surface.state().revision, 2)
})

test('a chunk that is not text throws, and the stream is unchanged', () => {
  const s = make().stream()
  s.write('{"op":"add","parent":"homeroot","index":0,')
  for (const chunk of [
    new TextEncoder().encode('{"op":"x"}\n'),
    ['{"op":"x"}\n'],
    42,
  ])
    assert.throws(
      () => s.write(chunk as never),
      (e: unknown) => e instanceof TypeError && /TextDecoder/.test(e.message),
    )
  const r = s.write(
    '"node":{"id":"a","kind":"text","props":{"runs":[{"text":"a"}]}}}\n',
  )
  assert.deepEqual(
    r.lines.map(x => [x.line, x.ok]),
    [[1, true]],
  )
})
