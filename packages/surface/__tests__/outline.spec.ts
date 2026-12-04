import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import type { SurfaceStream } from '../src/index.ts'
import { make, readStream, STREAMS } from './kit.ts'
import { encode } from './outlineKit.ts'

test('stream() and stream({ spelling: "core" }) give the same results', () => {
  for (const name of [...STREAMS, 'refused']) {
    const whole = readStream(name).join('\n') + '\n'
    const a = make({ id: 's' }).stream()
    const b = make({ id: 's' }).stream({ spelling: 'core' })
    assert.deepEqual(b.write(whole), a.write(whole), name)
    assert.deepEqual(b.close(), a.close(), name)
  }
})

test('a spelling that is neither core nor outline throws a TypeError', () => {
  assert.throws(
    () => make().stream({ spelling: 'xml' as never }),
    (e: unknown) => e instanceof TypeError && /outline/.test(e.message),
  )
})

test('the client entry does not bundle the outline decoder', () => {
  const built = buildSync({
    entryPoints: [fileURLToPath(new URL('../src/client.ts', import.meta.url))],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    conditions: ['@culmjs/source'],
    metafile: true,
    write: false,
  })
  const inputs = Object.keys(built.metafile.inputs)
  assert.ok(inputs.some(f => f.endsWith('surface/src/create.ts')))
  assert.ok(!inputs.some(f => f.endsWith('surface/src/outline.ts')))
})

type Lines = ReturnType<SurfaceStream['write']>['lines']
/** What a stream did, without the line numbers: each op as applied, or its refusal codes. */
const did = (lines: Lines) =>
  lines.map(r => (r.ok ? r.op : r.problems.map(p => p.code)))

function both(core: string[], outline: string) {
  const a = make({ id: 's' })
  const b = make({ id: 's' })
  const sa = a.stream()
  const sb = b.stream({ spelling: 'outline' })
  const ra = sa.write(core.join('\n') + '\n')
  const rb = sb.write(outline)
  const ca = sa.close()
  const cb = sb.close()
  return {
    core: {
      did: did([...ra.lines, ...ca.lines]),
      patches: [...ra.patches, ...ca.patches],
      counts: [ca.applied, ca.refused],
      doc: a.state().document,
    },
    outline: {
      did: did([...rb.lines, ...cb.lines]),
      patches: [...rb.patches, ...cb.patches],
      counts: [cb.applied, cb.refused],
      doc: b.state().document,
    },
  }
}

const RECORDED = JSON.parse(
  readFileSync(new URL('./streams/recorded.json', import.meta.url), 'utf8'),
) as { id: string; lines: string[] }[]
const FIXTURES: [string, string[]][] = [
  ...[...STREAMS, 'refused', 'limit-500'].map(
    n => [n, readStream(n)] as [string, string[]],
  ),
  ...RECORDED.map(r => [r.id, r.lines] as [string, string[]]),
]

// `limit-500` is 500 ops, about three seconds a run: spelled one way only
test('every fixture and recorded output gives the same ops, patches, refusals and page in both spellings', () => {
  let json = 0
  let all = 0
  for (const [name, lines] of FIXTURES)
    for (const inline of name === 'limit-500' ? [true] : [false, true]) {
      const outline = encode(lines, inline)
      all += outline.length
      json += outline.filter(l => l.startsWith('{')).length
      const r = both(lines, outline.join('\n') + '\n')
      assert.deepEqual(r.outline.did, r.core.did, `${name} inline=${inline}`)
      assert.deepEqual(r.outline.patches, r.core.patches, name)
      assert.deepEqual(r.outline.counts, r.core.counts, name)
      assert.deepEqual(r.outline.doc, r.core.doc, name)
    }
  // the encoder spells nearly every line as outline: the comparison is of the outline, not of JSON passed through
  console.log(`outline fixtures: ${json} JSON lines of ${all}`)
  assert.ok(json / all < 0.05, `${json} of ${all}`)
})

const outline = (more: Parameters<typeof make>[0] = {}) =>
  make(more).stream({ spelling: 'outline' })
/** Writes `whole` cut at `cuts`, then closes; every step's results run together. */
function run(whole: string, cuts: number[] = []) {
  const s = outline({ id: 's' })
  const at = [0, ...cuts, whole.length]
  const steps = at.slice(1).map((end, i) => s.write(whole.slice(at[i], end)))
  const last = s.close()
  steps.push(last)
  return {
    lines: steps.flatMap(x => x.lines),
    patches: steps.flatMap(x => x.patches),
    stopped: steps.flatMap(x => (x.stopped ? [x.stopped] : [])),
    counts: [last.applied, last.refused],
  }
}
const codes = (r: { lines: Lines }) =>
  r.lines.map(x => [x.line, x.ok || x.problems[0]!.code])

const CONTACT = [
  '# Contact us',
  'We answer within two days.',
  'form.f !contact="Send a message"',
  ' field key=email name=email input=email required Email',
  ' button Send',
  'box.card | color=brand',
  ' ## Team',
  ' "12 dollars a month"',
  '=n2 Write to us',
]

test('a section is one add of the node and the lines below it, sent when the next top-level or op line arrives', () => {
  const s = outline()
  const first = s.write(CONTACT.slice(0, 5).join('\n') + '\n')
  // the form is still open: it may get more children
  assert.deepEqual(codes(first), [
    [1, true],
    [2, true],
  ])
  const next = s.write(CONTACT.slice(5).join('\n') + '\n')
  // the form's add, then its action; the card's add, then its style; then the setText
  assert.deepEqual(codes(next), [
    [3, true],
    [3, true],
    [6, true],
    [6, true],
    [9, true],
  ])
  const form = next.lines[0]!
  assert.ok(form.ok && form.op.op === 'add')
  assert.deepEqual(form.ok && form.op.op === 'add' && form.op.node, {
    id: 'f',
    kind: 'form',
    children: [
      {
        id: 'n4',
        kind: 'field',
        props: {
          key: 'email',
          name: 'email',
          input: 'email',
          required: true,
          label: 'Email',
        },
      },
      { id: 'n5', kind: 'button', props: { label: 'Send' } },
    ],
  })
  assert.deepEqual(next.lines[1]!.ok && next.lines[1]!.op, {
    op: 'setAction',
    tree: { page: 'home' },
    id: 'f',
    action: { name: 'contact', description: 'Send a message' },
  })
  const end = s.close()
  assert.deepEqual([end.lines, end.applied, end.refused], [[], 7, 0])
})

test('unnamed nodes are n1, n2, ... counting every node and block written; an id of n and digits is refused', () => {
  const r = run(
    [
      'Hello',
      '&note default',
      'box',
      ' Inside',
      'text.k9 Named',
      'text.12 Digits',
      '=n4 Changed',
      '=12 Also',
    ].join('\n'),
  )
  assert.ok(
    r.lines.every(x => x.ok),
    JSON.stringify(r.lines),
  )
  const ids = r.lines.flatMap(x =>
    x.ok && 'id' in x.op
      ? [x.op.id]
      : x.ok && x.op.op === 'add'
        ? [x.op.node.id]
        : [],
  )
  assert.deepEqual(ids, ['n1', 'n2', 'n3', 'k9', '12', 'n4', '12'])
  const own = run('text.n7 Mine\nbox.card\n&note.n9\n')
  assert.deepEqual(codes(own), [
    [1, 'INVALID_OPERATION'],
    [2, true],
    [3, 'INVALID_OPERATION'],
  ])
  assert.ok(
    !own.lines[0]!.ok && /another id/.test(own.lines[0]!.problems[0]!.message),
  )
})

test('default indexes follow what the surface accepted: a refused add does not shift the next one', () => {
  const r = run(
    [
      'text.a A',
      'nosuchkind.q',
      'text.b B',
      '{"op":"add","parent":"homeroot","index":2,"node":{"id":"j","kind":"text","props":{"runs":[{"text":"J"}]}}}',
      'text.c C',
      'box.x',
      ' text.y Y',
      '-a',
      'text.d D',
    ].join('\n'),
  )
  assert.deepEqual(codes(r), [
    [1, true],
    [2, 'UNKNOWN_KIND'],
    [3, true],
    [4, true],
    [5, true],
    [6, true],
    [8, true],
    [9, true],
  ])
  const index = (id: string) => {
    const x = r.lines.find(
      l => l.ok && l.op.op === 'add' && l.op.node.id === id,
    )
    return x?.ok && x.op.op === 'add' ? x.op.index : -1
  }
  // q was refused: b goes at 1, after the JSON add j at 2 comes c at 3; a removed, d at 4
  assert.deepEqual(['b', 'c', 'x', 'd'].map(index), [1, 3, 4, 4])
})

test('results name the model line: blank lines are not counted, a section names its first line and a refusal inside it names the inner line', () => {
  const r = run(
    [
      '',
      'form.f !go="Go"',
      '',
      ' field key=a name=name A',
      ' field key=b name=nope B',
      ' button Go',
      '',
      '=f x',
    ].join('\n'),
  )
  assert.deepEqual(
    codes(r).map(x => x[0]),
    [1, 1, 5],
  )
  assert.ok(!r.lines[0]!.ok)
  const p = r.lines[0]!.ok ? undefined : r.lines[0]!.problems[0]!
  assert.equal(p?.nodeId, 'n3')
  // the blank lines are not counted: the field is the third line
  assert.match(p!.message, /\(line 3\)$/)
})
