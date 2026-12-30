import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { find } from '@culmjs/core'
import type { Problem } from '@culmjs/core'
import { MAX_REQUEST_CHARS } from '@culmjs/core/internal/projection'
import { buildSync } from 'esbuild'
import type { SurfaceStream } from '../src/index.ts'
import { openOutline } from '../src/outline.ts'
import { LOOK } from '../../core/__tests__/kit.ts'
import { markerRegistry } from '../../core/__tests__/surfaceKit.ts'
import {
  make,
  NOTES_PLUGIN,
  P,
  readStream,
  registry,
  STREAMS,
  text,
} from './kit.ts'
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
    // the metafile names inputs from here, whatever directory the test runs in
    absWorkingDir: fileURLToPath(new URL('../../..', import.meta.url)),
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
      snap: a.snapshot(),
    },
    outline: {
      did: did([...rb.lines, ...cb.lines]),
      patches: [...rb.patches, ...cb.patches],
      counts: [cb.applied, cb.refused],
      doc: b.state().document,
      snap: b.snapshot(),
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
      const at = `${name} inline=${inline}`
      assert.deepEqual(r.outline.doc, r.core.doc, at)
      if (inline) {
        // a style or action travels in its node's add, so the ops, patches and counts differ; the page drawn does not
        assert.deepEqual(r.outline.snap.css, r.core.snap.css, at)
        assert.deepEqual(r.outline.snap.nodes, r.core.snap.nodes, at)
      } else {
        assert.deepEqual(r.outline.did, r.core.did, at)
        assert.deepEqual(r.outline.patches, r.core.patches, at)
        assert.deepEqual(r.outline.counts, r.core.counts, at)
      }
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
  // the form's add with its action, the card's add with its style, then the setText
  assert.deepEqual(codes(next), [
    [3, true],
    [6, true],
    [9, true],
  ])
  const form = next.lines[0]!
  assert.ok(form.ok && form.op.op === 'add')
  assert.deepEqual(form.ok && form.op.op === 'add' && form.op.node, {
    id: 'f',
    kind: 'form',
    action: { name: 'contact', description: 'Send a message' },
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
  const card = next.lines[1]!
  assert.deepEqual(card.ok && card.op.op === 'add' && card.op.node.style, {
    base: { color: 'brand' },
  })
  const end = s.close()
  assert.deepEqual([end.lines, end.applied, end.refused], [[], 5, 0])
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
    [2, 'POLICY_VIOLATION'],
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
    [1, 5],
  )
  assert.ok(!r.lines[0]!.ok)
  const p = r.lines[0]!.ok ? undefined : r.lines[0]!.problems[0]!
  assert.equal(p?.nodeId, 'n3')
  // the blank lines are not counted: the field is the third line
  assert.match(p!.message, /\(line 3\)$/)
})

test('a line the decoder cannot read is refused by the surface with its own code, counted and numbered; prose and fences too', () => {
  const r = run(
    [
      '```json',
      'sure, here is the page',
      'button pay now',
      'Hello',
      '  deep',
      '```',
      '{"op":"add"',
    ].join('\n'),
  )
  assert.deepEqual(codes(r), [
    [1, 'INVALID_OPERATION'],
    [2, 'INVALID_OPERATION'],
    // read as a button with the settings pay and now: the surface refuses them
    [3, 'INVALID_NODE'],
    // a capitalised line is a text node, by the grammar; its section holds line 5, indented under nothing, so it is refused
    [5, 'INVALID_OPERATION'],
    [6, 'INVALID_OPERATION'],
    [7, 'INVALID_OPERATION'],
  ])
  assert.deepEqual(r.counts, [0, 6])
})

test('a cut last line is read at close', () => {
  const r = run('box.b\n button Sen')
  assert.deepEqual(codes(r), [[1, true]])
  const cut = run('Hello\n{"op":"setText","id":"n1"')
  assert.deepEqual(codes(cut), [
    [1, true],
    [2, 'INVALID_OPERATION'],
  ])
})

test('text with quotes, line breaks, unicode, braces and signs keeps its value', () => {
  const weird = [
    'He said "hi"',
    'line1\nline2',
    'ünï 日本語 🎉',
    '{brace} [x]',
    'a\\b',
    '  lead',
    'trail  ',
    '',
    '#hash',
    '$5',
    '|pipe',
    '^up',
    '!bang',
    '=eq',
    'k=v',
    '123',
    'true',
    'null',
    '"',
    '\t tab',
    'Capital "q" {x}',
    '-1.5e3',
    'a\u2028b',
    'Über',
  ]
  const lines = weird.flatMap((w, i) => [
    JSON.stringify({
      op: 'add',
      parent: 'homeroot',
      index: 3 * i,
      node: { id: `t${i}`, kind: 'text', props: { runs: [{ text: w }] } },
    }),
    JSON.stringify({
      op: 'add',
      parent: 'homeroot',
      index: 3 * i + 1,
      node: { id: `b${i}`, kind: 'button', props: { label: w || 'x' } },
    }),
    JSON.stringify({
      op: 'add',
      parent: 'homeroot',
      index: 3 * i + 2,
      node: {
        id: `i${i}`,
        kind: 'image',
        props: { alt: w, src: 'https://example.com/a.png' },
      },
    }),
    JSON.stringify({ op: 'setText', id: `t${i}`, text: w }),
  ])
  const out = encode(lines)
  assert.ok(
    !out.some(l => l.startsWith('{')),
    out.find(l => l.startsWith('{')),
  )
  const r = both(lines, out.join('\n') + '\n')
  assert.deepEqual(r.outline.did, r.core.did)
  assert.deepEqual(r.outline.doc, r.core.doc)
})

test('an add with empty children or empty props stays a JSON line, and a node with no lines below has no children', () => {
  const lines = [
    '{"op":"add","parent":"homeroot","index":0,"node":{"id":"e","kind":"box","children":[]}}',
    '{"op":"add","parent":"homeroot","index":1,"node":{"id":"p","kind":"box","props":{}}}',
  ]
  assert.deepEqual(encode(lines), lines)
  const r = both(lines, encode(lines).join('\n') + '\n')
  assert.deepEqual(r.outline.did, r.core.did)
  const plain = run('box.b\n')
  assert.ok(plain.lines[0]!.ok && plain.lines[0]!.op.op === 'add')
  assert.deepEqual(
    plain.lines[0]!.ok &&
      plain.lines[0]!.op.op === 'add' &&
      plain.lines[0]!.op.node,
    { id: 'b', kind: 'box' },
  )
})

test('a page at the ceilings is one section; one more element or level is refused', () => {
  // the surface counts three elements and one level of its own: 157 nodes 7 deep measure 160 elements, 8 levels
  const page = (nodes: number, levels: number) => {
    const chain = Array.from(
      { length: levels - 1 },
      (_, d) => ' '.repeat(d) + 'box',
    )
    const rest = Array.from(
      { length: nodes - levels + 1 },
      (_, i) => ' '.repeat(levels - 1) + 'Item ' + i,
    )
    return [...chain, ...rest].join('\n')
  }
  assert.deepEqual(codes(run(page(157, 7))), [[1, true]])
  const more = run(page(158, 7))
  const deeper = run(page(157, 8))
  assert.deepEqual(codes(more), [[1, 'RESOURCE_LIMIT_EXCEEDED']])
  assert.deepEqual(codes(deeper), [[1, 'RESOURCE_LIMIT_EXCEEDED']])
  assert.ok(!more.lines[0]!.ok && more.lines[0]!.problems[0]!.measured === 161)
  assert.ok(
    !deeper.lines[0]!.ok && deeper.lines[0]!.problems[0]!.measured === 9,
  )
})

test('500 ops are applied and the 501st stops the stream, as in core; after close a write is stopped', () => {
  const s = outline()
  const lines =
    [
      'text.t A',
      ...Array.from({ length: 499 }, (_, i) => `=t v${i}`),
      '=t over',
    ].join('\n') + '\n'
  const out = s.write(lines)
  assert.equal(out.lines.length, 500)
  assert.ok(out.lines.every(x => x.ok))
  assert.equal(out.stopped?.code, 'RESOURCE_LIMIT_EXCEEDED')
  assert.equal(s.write('=t later\n').stopped?.code, 'RESOURCE_LIMIT_EXCEEDED')
  const end = s.close()
  assert.deepEqual([end.applied, end.refused], [500, 0])
  assert.equal(s.write('=t closed\n').stopped?.code, 'INVALID_OPERATION')
  const closed = outline()
  closed.write('Hello')
  assert.deepEqual(codes(closed.close()), [[1, true]])
  assert.deepEqual(closed.write('Again\n').stopped?.path, 'stream')
})

test('a chunk that is not text throws a TypeError, and the stream is unchanged', () => {
  const s = outline()
  s.write('box.b\n Hel')
  for (const chunk of [new TextEncoder().encode('x\n'), ['x\n'], 42])
    assert.throws(
      () => s.write(chunk as never),
      (e: unknown) => e instanceof TypeError && /TextDecoder/.test(e.message),
    )
  s.write('lo\n')
  const end = s.close()
  assert.deepEqual(codes(end), [[1, true]])
  assert.ok(
    end.lines[0]!.ok && JSON.stringify(end.lines[0]!.op).includes('"Hello"'),
  )
})

test('the per-line cap holds for each model line, each emitted line, and a section', () => {
  const big = MAX_REQUEST_CHARS
  // a model line past the cap, whole or endless, is refused once and the next line applies; an indented one also
  // drops the section above it
  for (const c of ['x', ' ']) {
    const s = outline()
    const a = s.write('box.b\n' + c.repeat(big + 1))
    const b = s.write(c.repeat(big) + '\nHello\n')
    const all = [...a.lines, ...b.lines, ...s.close().lines]
    assert.deepEqual(codes({ lines: all }), [
      ...(c === 'x' ? [[1, true]] : []),
      [2, 'RESOURCE_LIMIT_EXCEEDED'],
      [3, true],
    ])
  }
  // each model line fits, the add they make does not
  const third = Math.floor(big / 3)
  const wide = run(
    ['box', ...[0, 1, 2].map(() => ' "' + 'a'.repeat(third) + '"')].join('\n'),
  )
  assert.deepEqual(codes(wide), [[1, 'RESOURCE_LIMIT_EXCEEDED']])
  assert.ok(!wide.lines[0]!.ok && wide.lines[0]!.problems[0]!.path === 'line')
  // a section's lines are held only up to the cap
  const long = run(
    ['box', ...Array.from({ length: 1200 }, () => ' ' + 'A'.repeat(1000))].join(
      '\n',
    ) + '\nHello',
  )
  assert.deepEqual(codes(long), [
    [1, 'RESOURCE_LIMIT_EXCEEDED'],
    [1202, true],
  ])
  const sect = long.lines[0]!
  assert.ok(!sect.ok)
  assert.equal(sect.problems[0]!.limit, MAX_REQUEST_CHARS)
  assert.ok(Number(sect.problems[0]!.measured) > MAX_REQUEST_CHARS)
})

test('3000-deep indentation is refused, never thrown', () => {
  const chain = Array.from(
    { length: 3000 },
    (_, d) => ' '.repeat(d) + 'box',
  ).join('\n')
  // one section, past the cap for a section: refused whole, and the next line applies
  assert.deepEqual(codes(run(chain + '\nHello')), [
    [1, 'RESOURCE_LIMIT_EXCEEDED'],
    [3001, true],
  ])
  assert.deepEqual(codes(run(' '.repeat(3000) + 'box\n')), [
    [1, 'INVALID_OPERATION'],
  ])
})

test('random lines never throw, and every line written is a result or part of one', () => {
  let seed = 7
  const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2 ** 31) % n
  const parts = [
    'box',
    'text',
    '.a',
    '.n1',
    ' ',
    '  ',
    '"',
    '"x"',
    '{',
    '}',
    '[',
    '=',
    '~',
    '*',
    '>',
    '-',
    '%',
    '!',
    '&',
    '^',
    ':',
    '|',
    '#',
    'Hello',
    'x=1',
    'k={"a":',
    '$repeat=',
    'h2',
    '\r',
    '\t',
    '😀',
    '\\',
    'n3',
    '0',
    '$__proto__={}',
    '\u2028',
  ]
  for (let k = 0; k < 300; k++) {
    const text = Array.from({ length: 1 + rnd(12) }, () =>
      Array.from({ length: 1 + rnd(6) }, () => parts[rnd(parts.length)]).join(
        '',
      ),
    ).join('\n')
    const r = run(
      text,
      [rnd(text.length + 1)].sort((a, b) => a - b),
    )
    const written = text
      .split('\n')
      .filter(l => l.replace(/\r$/, '').trim()).length
    assert.ok(
      r.lines.every(x => x.line >= 1 && x.line <= written),
      text,
    )
    assert.equal(r.counts[0]! + r.counts[1]!, r.lines.length, text)
  }
})

test('a stream cut anywhere gives the same results as one write', () => {
  const lines = encode(readStream('form'))
  const crlf =
    [...lines, '=h1 a😀b', 'box.c', ' Bye'].join('\r\n') + '\r\n=h1 last'
  const ref = run(crlf)
  assert.ok(ref.lines.length > 5)
  for (let i = 1; i < crlf.length; i++)
    assert.deepEqual(run(crlf, [i]), ref, `cut at ${i}`)
  assert.deepEqual(
    run(
      crlf,
      Array.from({ length: crlf.length - 1 }, (_, i) => i + 1),
    ),
    ref,
  )
  // every fixture, cut once in each kind of place: after and before a line break, between \r and \n, in an indent, in text, in JSON, in a pair
  for (const [name, fixture] of FIXTURES) {
    if (name === 'limit-500') continue
    const whole = encode(fixture).join('\r\n') + '\r\n'
    const want = run(whole)
    const kinds = [
      /\n./,
      /.\r/,
      /\r\n/,
      /\n  /,
      / [A-Z]/,
      /"./,
      /\{./,
      /[\uD800-\uDBFF]/,
    ]
    for (const re of kinds) {
      const m = re.exec(whole)
      if (m) assert.deepEqual(run(whole, [m.index + 1]), want, `${name} ${re}`)
    }
  }
})

test('a $__proto__ setting is refused, never taken as the node prototype', () => {
  // one refusal: the line below belongs to the refused section
  assert.deepEqual(codes(run('box $__proto__={"children":[]}\n Hello\n')), [
    [1, 'INVALID_OPERATION'],
  ])
  const mine = make({ id: 's' })
  const s = mine.stream({ spelling: 'outline' })
  s.write('box $__proto__={"children":[]}\n Hello\n')
  s.close()
  assert.ok(!JSON.stringify(mine.state().document).includes('Hello'))
})

test('line and paragraph separators inside text stay text on op lines and headings', () => {
  const r = run('text.t A\n=t a\u2028b\n# x\u2029y\n')
  assert.deepEqual(codes(r), [
    [1, true],
    [2, true],
    [3, true],
  ])
  assert.ok(
    r.lines[1]!.ok && JSON.stringify(r.lines[1]!.op).includes('a\u2028b'),
  )
})

test("the client entry's stream throws a TypeError for the outline spelling", async () => {
  const { createSurface } = await import('../src/create.ts')
  const made = createSurface({
    registry: registry(),
    profile: P,
    look: structuredClone(LOOK),
  })
  assert.ok(made.ok)
  assert.throws(
    () => made.surface.stream({ spelling: 'outline' }),
    (e: unknown) =>
      e instanceof TypeError &&
      /client entry; use @culmjs\/surface/.test(e.message),
  )
  assert.throws(
    () => made.surface.stream({ spelling: 'xml' as never }),
    (e: unknown) => e instanceof TypeError && /outline/.test(e.message),
  )
  assert.equal(
    made.surface.stream({ spelling: 'core' }).write('Hello\n').lines.length,
    1,
  )
})

test('an unnamed node counts every node line read before it, refused ones included', () => {
  const r = run('column.n5\n text A\ntext.n9 X\ntext Y\n')
  const last = r.lines.at(-1)!
  assert.equal(last.line, 4)
  assert.ok(last.ok && last.op.op === 'add' && last.op.node.id === 'n4')
})

test('bare text may start with $, on its own line and after a head', () => {
  for (const line of ['text $5 a month', '$5 a month']) {
    const r = run(line + '\n')
    assert.ok(r.lines[0]!.ok, line)
    assert.ok(
      JSON.stringify(r.lines[0]!.ok && r.lines[0]!.op).includes(
        '"runs":[{"text":"$5 a month"}]',
      ),
      line,
    )
  }
  // a $key= after a head is still a node field
  const f = run('list.l $repeat={"source":"tasks"}\n box\n')
  assert.ok(
    f.lines[0]!.ok &&
      f.lines[0]!.op.op === 'add' &&
      'repeat' in f.lines[0]!.op.node,
  )
})

test('unnamed nodes of two open streams, and of a stream and the host, never collide', () => {
  const surface = make()
  const [a, b] = [0, 1].map(() => surface.stream({ spelling: 'outline' }))
  a!.write('One\n')
  b!.write('box\n Two\n')
  const lines = [...a!.close().lines, ...b!.close().lines]
  const c = surface.stream({ spelling: 'outline' })
  c.write('Three\n')
  assert.ok(surface.apply([text('n5', 'host')]).ok)
  lines.push(...c.write('Four\n').lines, ...c.close().lines)
  assert.ok(
    lines.every(x => x.ok),
    JSON.stringify(lines),
  )
  assert.deepEqual(
    surface.state().document.pages[0]!.root.children!.map(n => n.id),
    ['n5', 'n1', 'n3', 'n6', 'n7'],
  )
})

test('a second outline stream on the same surface goes on after the n<k> ids already on the page', () => {
  const ids = (lines: Lines) =>
    lines.map(x =>
      x.ok && x.op.op === 'add' ? x.op.node.id : x.ok || x.problems[0]!.message,
    )
  const turns = () => {
    const surface = make({ id: 's' })
    const one = surface.stream({ spelling: 'outline' })
    const a = [...one.write('Hello\nbox\n World\n').lines, ...one.close().lines]
    const two = surface.stream({ spelling: 'outline' })
    const b = [...two.write('Again\n').lines, ...two.close().lines]
    return [ids(a), ids(b)]
  }
  assert.deepEqual(turns(), [['n1', 'n2'], ['n4']])
  assert.deepEqual(turns(), turns())
  // after core ops that use n7, the next unnamed node is n8; the model still may not write an n id itself
  const surface = make()
  assert.ok(surface.apply([text('n7', 'core')]).ok)
  const s = surface.stream({ spelling: 'outline' })
  const r = [...s.write('Next\ntext.n9 Mine\n').lines, ...s.close().lines]
  assert.deepEqual(codes({ lines: r }), [
    [1, true],
    [2, 'INVALID_OPERATION'],
  ])
  assert.equal(ids(r)[0], 'n8')

  // a large n<digits> id past MAX_SAFE_INTEGER still advances cleanly without colliding
  const huge = make()
  assert.ok(huge.apply([text('n9007199254740992', 'big')]).ok)
  const hs = huge.stream({ spelling: 'outline' })
  const hr = [...hs.write('First\nSecond\n').lines, ...hs.close().lines]
  assert.deepEqual(ids(hr), ['n9007199254740993', 'n9007199254740994'])
})

const QUOTES = 'goes in "quotes".'
const messages = (r: { lines: Lines }) =>
  r.lines.flatMap(x => (x.ok ? [] : x.problems.map(p => p.message)))

test('a section with a style on every node is one result, one patch and a few kilobytes', () => {
  const rows = Array.from(
    { length: 16 },
    (_, i) =>
      ` text.c${i} | size=${12 + i} weight=${100 * (1 + (i % 9))} C${i}`,
  )
  const src = ['column.t | gap=8', ...rows, 'text.after Done'].join('\n') + '\n'
  const r = run(src)
  assert.deepEqual(codes(r), [
    [1, true],
    [18, true],
  ])
  assert.equal(r.patches.length, 2)
  assert.deepEqual(r.counts, [2, 0])
  assert.ok(JSON.stringify(r.patches).length < 20000)
  // the same page as the two JSON adds
  const node = (id: string, text: string, size: number, weight: number) => ({
    id,
    kind: 'text',
    props: { runs: [{ text }] },
    style: { base: { size, weight } },
  })
  const json = make({ id: 's' })
  const jr = json.apply([
    {
      op: 'add',
      tree: { page: 'home' },
      parent: 'homeroot',
      index: 0,
      node: {
        id: 't',
        kind: 'column',
        style: { base: { gap: 8 } },
        children: rows.map((_, i) =>
          node(`c${i}`, `C${i}`, 12 + i, 100 * (1 + (i % 9))),
        ),
      },
    },
    {
      op: 'add',
      tree: { page: 'home' },
      parent: 'homeroot',
      index: 1,
      node: { id: 'after', kind: 'text', props: { runs: [{ text: 'Done' }] } },
    },
  ])
  assert.ok(jr.ok, JSON.stringify(jr))
  const mine = make({ id: 's' })
  const s = mine.stream({ spelling: 'outline' })
  s.write(src)
  s.close()
  assert.deepEqual(mine.state().document, json.state().document)
})

test('a bad style or action refuses the whole section, naming the node', () => {
  const bad = run('text.t | color=nope Hi\n')
  assert.deepEqual(codes(bad), [[1, 'INVALID_NODE']])
  const p = bad.lines[0]!.ok ? undefined : bad.lines[0]!.problems[0]
  assert.equal(p?.nodeId, 't')
  assert.equal(p?.path, 'style.base.color')
  assert.deepEqual(bad.counts, [0, 1])
  const surface = make({ id: 's' })
  const t = surface.stream({ spelling: 'outline' })
  t.write('text.t | color=nope Hi\n')
  t.close()
  assert.ok(!JSON.stringify(surface.state().document).includes('"t"'))
})

test('a form with an action carries it in its add', () => {
  const ok = run(
    'form.f !contact="Send"\n field key=email name=email input=email Email\n button Send\n',
  )
  assert.deepEqual(codes(ok), [[1, true]])
  const l = ok.lines[0]!
  assert.deepEqual(l.ok && l.op.op === 'add' && l.op.node.action, {
    name: 'contact',
    description: 'Send',
  })
  const no = run('form.f !go="Go"\n button.b !press="P" Go\n')
  assert.equal(no.lines.length, 1)
  assert.ok(!no.lines[0]!.ok)
  assert.ok(
    no.lines[0]!.problems.some(p => p.rule?.startsWith('surface.')),
    JSON.stringify(no.lines[0]),
  )
})

test('a bare !name keeps its section, as in beta.3, and only the action is refused, with its own reason', () => {
  for (const src of [
    'form.f !contact\n field key=email name=email input=email Email\n button Send\n',
    'button.b !go Go\n',
  ]) {
    const r = run(src)
    assert.deepEqual(codes(r), [
      [1, true],
      [1, 'INVALID_DOCUMENT'],
    ])
    const p = r.lines[1]!.ok ? undefined : r.lines[1]!.problems[0]
    assert.equal(p?.rule, 'surface.action')
    assert.match(p?.message ?? '', /!name="description"/)
    assert.deepEqual(r.counts, [1, 1])
    const l = r.lines[0]!
    assert.equal(l.ok && l.op.op === 'add' && l.op.node.action, undefined)
  }
  // no decoder message teaches the bare form
  assert.ok(messages(run('text.t !a !b Hi\n')).every(m => !/!name or/.test(m)))
})

test('a refused section sends none of its style and action ops', () => {
  const r = run('nosuchkind.a | color=brand !go="x"\n child.b | color=brand\n')
  assert.equal(r.lines.length, 1)
  assert.equal(r.lines[0]!.line, 1)
  assert.ok(!r.lines[0]!.ok)
  assert.deepEqual(r.counts, [0, 1])
  assert.ok(!messages(r).some(m => /No node/.test(m)))
})

test('a bad line refuses its section and the lines below it, once, and the next section is read afresh', () => {
  const src = [
    'column.a',
    ' text Revenue',
    ' -$184,600',
    ' text.late Later',
    '  text.deep Deeper',
    'column.b',
    ' text Fine',
    '',
  ].join('\n')
  const r = run(src)
  // no add for the first section, one refusal naming line 3, nothing for lines 4 and 5, the next section whole
  assert.deepEqual(codes(r), [
    [3, 'INVALID_OPERATION'],
    [6, true],
  ])
  assert.deepEqual(r.counts, [1, 1])
  assert.ok(!messages(r).some(m => /under nothing/.test(m)))
  const mine = make({ id: 's' })
  const s = mine.stream({ spelling: 'outline' })
  s.write(src)
  s.close()
  const doc = JSON.stringify(mine.state().document)
  assert.ok(!doc.includes('Revenue') && !doc.includes('Later'))
  assert.ok(doc.includes('Fine'))
  // the dropped section's nodes still count, so an unnamed node after it is n<written + 1>
  const ids = run('column.a\n text A\n -$1\n text B\ntext.after Z\n')
  assert.deepEqual(codes(ids), [
    [3, 'INVALID_OPERATION'],
    [5, true],
  ])
  const unnamed = make({ id: 's' })
  const u = unnamed.stream({ spelling: 'outline' })
  u.write('column.a\n text A\n -$1\n text B\nZ\n')
  u.close()
  // column.a, text A, the bad line and the swallowed text B are counted
  assert.ok(JSON.stringify(unnamed.state().document).includes('"n5"'))
})

test('a line over the length limit refuses its section too, and the section below it', () => {
  const long = ' text.x ' + 'a'.repeat(MAX_REQUEST_CHARS)
  const src = `column.a\n text Revenue\n${long}\n text Later\ncolumn.b\n text Fine\n`
  const r = run(src)
  assert.deepEqual(
    r.lines.map(x => [x.line, x.ok]),
    [
      [3, false],
      [5, true],
    ],
  )
  assert.ok(!messages(r).some(m => /under nothing/.test(m)))
  const mine = make({ id: 's' })
  const s = mine.stream({ spelling: 'outline' })
  s.write(src)
  s.close()
  const doc = JSON.stringify(mine.state().document)
  assert.ok(!doc.includes('Revenue') && !doc.includes('Later'))
  assert.ok(doc.includes('Fine'))
})

test('non-ascii text after a kind says to quote', () => {
  for (const src of [
    'h2 Φιλοσοφία\n',
    'text École\n',
    'text Литература\n',
    'text नमस्ते\n',
  ]) {
    const m = messages(run(src))
    assert.equal(m.length, 1, src)
    assert.ok(m[0]!.endsWith(QUOTES), `${src} ${m[0]}`)
  }
})

test('a line the decoder cannot read is refused with its own reason, not read as JSON', () => {
  const two = run('text.t "a" "b"\n')
  assert.equal(two.lines.length, 1)
  const p = two.lines[0]!.ok ? undefined : two.lines[0]!.problems[0]
  assert.equal(p?.code, 'INVALID_OPERATION')
  assert.equal(p?.path, 'line')
  assert.equal(p?.message, 'This is not an outline line: a line has one text.')
  assert.ok(!messages(two).some(m => m.includes('JSON object')))
  assert.deepEqual(
    messages(run('text.pt11 | font="sys:mono" size=13 c7g-ingress\n')),
    [
      `This is not an outline line: after | every word is key=value. Text that does not start with A to Z, a digit or $ ${QUOTES}`,
    ],
  )
  const col = run('column.c\n -12% latency\n')
  assert.deepEqual(codes(col), [[2, 'INVALID_OPERATION']])
  assert.ok(messages(col)[0]!.endsWith(QUOTES))
  const bare = run('c7g-ingress\n')
  assert.equal(bare.lines.length, 1)
  assert.ok(!bare.lines[0]!.ok)
  const kind = (bare.lines[0] as { problems: Problem[] }).problems.filter(
    x => x.code === 'UNKNOWN_KIND' || x.rule === 'surface.kind',
  )
  assert.ok(kind.length > 0)
  assert.ok(kind.every(x => x.message.endsWith(QUOTES)))
  // a JSON line keeps the core's message
  assert.deepEqual(messages(run('{"op":"add"\n')), [
    'A line is one op written as a JSON object.',
  ])
})

test('a null after | deletes the style, as a setStyle does', () => {
  const brand = { color: 'brand' }
  for (const [head, style] of [
    ['column.card | color=null', undefined],
    ['column.card | color=null padding=8', { base: { padding: 8 } }],
    [
      'column.card $style={"base":{"color":"brand","padding":8}} | color=null',
      { base: { padding: 8 } },
    ],
    [`column.card $style=${JSON.stringify({ base: brand })} | color=null`],
    [
      `column.card $style=${JSON.stringify({ hover: brand })} | color=null`,
      { hover: brand },
    ],
  ] as const) {
    const surface = make({ id: 's' })
    const stream = surface.stream({ spelling: 'outline' })
    const lines = [
      ...stream.write(`${head}\n text.t Hi\n`).lines,
      ...stream.close().lines,
    ]
    assert.ok(
      lines.every(l => l.ok),
      `${head}: ${JSON.stringify(lines)}`,
    )
    const card = surface.state().document.pages[0]!.root.children![0]!
    assert.deepEqual(card.style, style, head)
  }
})

test('an overlong node line in a section already dropped is dropped too, with no second refusal', () => {
  const long = ' text.u "' + 'a'.repeat(MAX_REQUEST_CHARS) + '"'
  const r = run(['column.a', ' text.t "a" "b"', long, 'Hello'].join('\n'))
  assert.deepEqual(codes(r), [
    [2, 'INVALID_OPERATION'],
    [4, true],
  ])
  // a first overlong line is still refused once
  assert.deepEqual(codes(run(['column.a', long, 'Hello'].join('\n'))), [
    [2, 'RESOURCE_LIMIT_EXCEEDED'],
    [3, true],
  ])
})

/** The results and the document of a source written in the chunks `parts`. */
const streamed = (parts: string[]) => {
  const m = make({ id: 's' })
  const s = m.stream({ spelling: 'outline' })
  const lines = parts.flatMap(p => s.write(p).lines)
  lines.push(...s.close().lines)
  return {
    codes: codes({ lines }),
    doc: JSON.stringify(m.state().document),
  }
}

test('in a dropped section an over-long line is read as a short one would be: a line that is no op is dropped and counted', () => {
  const head = 'column.a\n text.t "a" "b"\n'
  const short = streamed([head + ' -$aaa\nHello\n'])
  const long = streamed([
    head + ' -$' + 'a'.repeat(MAX_REQUEST_CHARS) + '\nHello\n',
  ])
  assert.deepEqual(long, short)
})

test('in a dropped section an over-long indented op-like line is dropped and counted, and removes nothing, whatever the chunks', () => {
  const src =
    'column.a\n text.t "a" "b"\n  -hero' +
    ' '.repeat(MAX_REQUEST_CHARS) +
    '\nHello\n'
  const read = (cut: number) => {
    const { surface, stream } = holding('hero', 'Welcome')
    const r = [
      ...stream.write(src.slice(0, cut)).lines,
      ...stream.write(src.slice(cut)).lines,
      ...stream.close().lines,
    ]
    assert.ok(find(surface.state().document.pages[0]!.root, 'hero'))
    return {
      codes: codes({ lines: r }),
      doc: JSON.stringify(surface.state().document),
    }
  }
  const whole = read(src.length)
  // the section's one refusal, then Hello (line 4) applies; the long line is dropped with its section
  assert.deepEqual(whole.codes, [
    [2, 'INVALID_OPERATION'],
    [4, true],
  ])
  // the unnamed Hello is n4: column.a, text.t and the long line are counted before it
  assert.ok(whole.doc.includes('"n4"'))
  for (const cut of [10, 40, 60, 100, 5000, src.length - 8])
    assert.deepEqual(read(cut), whole, String(cut))
})

test('a run of spaces past the limit waits for its first other character, whatever the chunks', () => {
  const head = 'column.a\n text.t "a" "b"\n'
  const spaces = ' '.repeat(MAX_REQUEST_CHARS + 1)
  const rest = '{"op":"remove","id":"a"}\nHello\n'
  const whole = streamed([head + spaces + rest])
  assert.deepEqual(streamed([head + spaces, rest]), whole)
  assert.deepEqual(streamed([head, spaces, rest]), whole)
})

test('an op-like line indented past the limit is a node line, read the same whatever the chunks', () => {
  const head = 'column.a\n text.t "a" "b"\n'
  const spaces = ' '.repeat(MAX_REQUEST_CHARS + 1)
  for (const rest of ['-a\nHello\n', '-$a\nHello\n', '-ab$\nHello\n']) {
    const whole = streamed([head + spaces + rest])
    for (let i = 1; i < rest.indexOf('\n'); i++)
      assert.deepEqual(
        streamed([head + spaces + rest.slice(0, i), rest.slice(i)]),
        whole,
        JSON.stringify([rest, i]),
      )
  }
})

test('spaces past the limit written one at a time are not read again on each write', () => {
  const s = make({ id: 's' }).stream({ spelling: 'outline' })
  s.write('column.a\n text.t "a" "b"\n' + ' '.repeat(MAX_REQUEST_CHARS + 1))
  const t = performance.now()
  for (let i = 0; i < 3000; i++) s.write(' ')
  // reading the whole run again on each write took seconds here
  assert.ok(performance.now() - t < 1000, `${performance.now() - t} ms`)
  s.close()
})

test('a CR inside an op-like line indented past the limit reads the same whatever the chunks; a CR that ends the line is the line end', () => {
  const head = 'column.a\n text.t "a" "b"\n'
  const spaces = ' '.repeat(MAX_REQUEST_CHARS + 1)
  for (const rest of ['-a\r$\nHello\n', '-a\r\nHello\n']) {
    const whole = streamed([head + spaces + rest])
    for (let i = 0; i < rest.indexOf('\n'); i++)
      assert.deepEqual(
        streamed([head + spaces + rest.slice(0, i), rest.slice(i)]),
        whole,
        JSON.stringify([rest, i]),
      )
  }
})

test('a line past the limit is refused with the length received when it was read', () => {
  const s = make({ id: 's' }).stream({ spelling: 'outline' })
  const r = s.write('X'.repeat(MAX_REQUEST_CHARS + 100))
  s.close()
  const l = r.lines[0]!
  assert.ok(!l.ok)
  assert.equal(l.problems[0]!.measured, MAX_REQUEST_CHARS + 100)
})

/** A surface that already holds a text node `id`, and an outline stream over it. */
const holding = (id: string, value: string) => {
  const surface = make({ id: 's' })
  assert.ok(surface.apply([text(id, value)]).ok)
  return { surface, stream: surface.stream({ spelling: 'outline' }) }
}
const textOf = (surface: ReturnType<typeof make>, id: string) =>
  JSON.stringify(find(surface.state().document.pages[0]!.root, id)?.props?.runs)

test('an indented op line never removes a live node: it is text, refused with the quote hint', () => {
  const { surface, stream } = holding('hero', 'Welcome')
  const r = [
    ...stream.write('column\n  -hero\n').lines,
    ...stream.close().lines,
  ]
  assert.ok(find(surface.state().document.pages[0]!.root, 'hero'))
  assert.deepEqual(codes({ lines: r }), [[2, 'INVALID_OPERATION']])
  assert.ok(messages({ lines: r })[0]!.endsWith(QUOTES))
})

test('an indented JSON op under a refused section never removes a live node', () => {
  const { surface, stream } = holding('hero', 'Welcome')
  stream.write('column.card\n  Child\n {"op":"remove","id":"hero"}\n')
  stream.close()
  assert.equal(textOf(surface, 'hero'), JSON.stringify([{ text: 'Welcome' }]))
})

test('an indented JSON op never removes a live node at any chunk boundary', () => {
  const src = 'column.card\n  Child\n {"op":"remove","id":"hero"}\n'
  for (let i = 0; i <= src.length; i++) {
    const { surface, stream } = holding('hero', 'Welcome')
    stream.write(src.slice(0, i))
    stream.write(src.slice(i))
    stream.close()
    assert.equal(
      textOf(surface, 'hero'),
      JSON.stringify([{ text: 'Welcome' }]),
      `split at ${i}`,
    )
  }
})

test('an indented JSON op or block line at the root is refused with the quote hint', () => {
  for (const line of [' {"op":"remove","id":"hero"}', ' &hero.b']) {
    const { surface, stream } = holding('hero', 'Welcome')
    const r = [...stream.write(`${line}\n`).lines, ...stream.close().lines]
    assert.equal(textOf(surface, 'hero'), JSON.stringify([{ text: 'Welcome' }]))
    assert.deepEqual(codes({ lines: r }), [[1, 'INVALID_OPERATION']], line)
    assert.ok(messages({ lines: r })[0]!.endsWith(QUOTES), line)
  }
})

test('an indented op line does not end skipping: it is dropped with its refused section', () => {
  const { surface, stream } = holding('expected', 'Before')
  const r = [
    ...stream.write('column.a\n text.t "a" "b"\n  =expected After\nHello\n')
      .lines,
    ...stream.close().lines,
  ]
  assert.equal(textOf(surface, 'expected'), '[{"text":"Before"}]')
  // the one refusal is the section's, and Hello applies
  assert.deepEqual(codes({ lines: r }), [
    [2, 'INVALID_OPERATION'],
    [4, true],
  ])
  assert.ok(!messages({ lines: r }).some(m => /under nothing/.test(m)))
})

test('a throwing node line still takes an auto id', () => {
  const ids = (src: string) =>
    run(src).lines.flatMap(x =>
      x.ok && x.op.op === 'add' ? [x.op.node.id] : [],
    )
  assert.deepEqual(ids('column\n text "a"\ntext "d"\n'), ['n1', 'n3'])
  assert.deepEqual(ids('column\n text "a" "b"\ntext "d"\n'), ['n3'])
})

const dotted = (...ids: string[]) => {
  const registry = markerRegistry()
  registry.use({
    ...NOTES_PLUGIN,
    name: 'dotted',
    blocks: ids.map(id => ({ ...NOTES_PLUGIN.blocks![0]!, id })),
  })
  return outline({ registry, profile: { ...P, blocks: ids } })
}
test("the & line reads the blocks the surface was made with, not a later change to the caller's list", () => {
  const registry = markerRegistry()
  registry.use({
    ...NOTES_PLUGIN,
    name: 'dotted',
    blocks: ['ui', 'ui.card'].map(id => ({ ...NOTES_PLUGIN.blocks![0]!, id })),
  })
  const blocks = ['ui']
  const surface = make({ registry, profile: { ...P, blocks } })
  blocks.push('ui.card')
  assert.deepEqual(
    sent(surface.stream({ spelling: 'outline' }), '&ui.card default\n'),
    [['ui', 'card', 'default']],
  )
})

/** What each line sent (block, id, look) or its refusal. */
const sent = (s: SurfaceStream, text: string) =>
  [...s.write(text).lines, ...s.close().lines].map(l =>
    !l.ok
      ? l.problems[0]!.message
      : l.op.op === 'insertBlock'
        ? [l.op.block, l.op.id, l.op.look]
        : l.op,
  )

test('the & line reads a dotted block id as the longest block the profile lists', () => {
  assert.deepEqual(sent(dotted('ui.card'), '&ui.card.c1 default\n'), [
    ['ui.card', 'c1', 'default'],
  ])
  assert.deepEqual(sent(dotted('ui.card'), '&ui.card default\n'), [
    ['ui.card', 'n1', 'default'],
  ])
  assert.deepEqual(sent(dotted('ui', 'ui.card'), '&ui.card.c1 default\n'), [
    ['ui.card', 'c1', 'default'],
  ])
  assert.deepEqual(sent(dotted('ui', 'ui.card'), '&ui.c1 default\n'), [
    ['ui', 'c1', 'default'],
  ])
})

test('the & line keeps its plain reading for a dotted name the profile does not list', () => {
  const bad = sent(dotted('card'), '&9x default\n')
  assert.equal(bad.length, 1)
  assert.equal(typeof bad[0], 'string')
  assert.deepEqual(sent(dotted('card'), '&ui.card.c1 default\n'), bad)
  assert.deepEqual(sent(dotted('card'), '&card.c1 default\n'), [
    ['card', 'c1', 'default'],
  ])
  assert.deepEqual(sent(dotted('ui.card'), '&ui.card.c1.x default\n'), bad)
})

test('a place may follow a dotted block with no look', () => {
  // the core refuses an insertBlock with no look, so a recording core shows what the outline sent
  const lines: string[] = []
  const step = { lines: [], patches: [] }
  const core = {
    write: (c: string) => (lines.push(c), step),
    close: () => ({ ...step, applied: 0, refused: 0 }),
  }
  openOutline(
    core,
    () => ({ document: { pages: [{ root: { id: 'homeroot' } }] } as never }),
    ['ui.card'],
  ).write('&ui.card.c1 ^homeroot:0\n')
  assert.deepEqual(
    lines.map(l => JSON.parse(l)),
    [
      {
        op: 'insertBlock',
        parent: 'homeroot',
        index: 0,
        block: 'ui.card',
        id: 'c1',
      },
    ],
  )
})

test('a & line two listed blocks could both read is refused, naming both readings', () => {
  const [r] = sent(dotted('ui', 'ui.card'), '&ui.card default\n')
  assert.match(
    String(r),
    /&ui\.card is block ui\.card, or block ui with id card/,
  )
  // the id makes it one reading
  assert.deepEqual(sent(dotted('ui', 'ui.card'), '&ui.card.c1 default\n'), [
    ['ui.card', 'c1', 'default'],
  ])
})

test('a listed name that is only a string prefix is not the block', () => {
  const bad = sent(dotted('card'), '&9x default\n')
  assert.deepEqual(sent(dotted('ui.c'), '&ui.card.c1 default\n'), bad)
})

test('settings, styles and actions written after the text are refused, not printed', () => {
  for (const [src, word] of [
    ['text.t Hello | color=brand', '| color='],
    ['button.b Save current=true', 'current='],
    ['button.b Save !save="Saves the entry"', '!save='],
    ['# Title size=40', 'size='],
    ['text.t Jul $slot={"grow":1}', '$slot='],
    ['Hello | color=brand', '| color='],
  ] as const) {
    const s = outline()
    const [r] = [...s.write(src + '\n').lines, ...s.close().lines]
    assert.ok(r && !r.ok, src)
    assert.match(r.problems[0]!.message, /come before the text/, src)
    assert.ok(r.problems[0]!.message.includes(word), src)
  }
  // a heading has no quotes of its own: it is told the line that takes them, and that line works
  const last = (src: string) => {
    const s = outline()
    return [...s.write(src + '\n').lines, ...s.close().lines][0]!
  }
  const h = last('# Solving x=2')
  assert.ok(
    !h.ok && h.problems[0]!.message.includes('write h1 "the whole text"'),
  )
  assert.ok(last('h1 "Solving x=2"').ok)
  // words that only look a little like one stay words, and quotes keep any text
  for (const src of [
    'text.t Menu | Home',
    'text.t E = mc2, and 5 > 3',
    'text.t See https://example.com/?a=b',
    'text.t "Write size=40 before the text"',
    'Rate is 5% | see below',
  ]) {
    const s = outline()
    const all = [...s.write(src + '\n').lines, ...s.close().lines]
    assert.ok(all.length === 1 && all[0]!.ok, src)
  }
})

test('close({ cut: true }) leaves out the line an answer stopped in, in both spellings', () => {
  const s = outline()
  s.write('column.c\n text.a Paid $12,400\n text.b Still owed $12,4')
  const end = s.close({ cut: true })
  assert.deepEqual(codes(end), [
    [1, true],
    [3, 'INVALID_OPERATION'],
  ])
  assert.deepEqual([end.applied, end.refused], [1, 1])
  const text = JSON.stringify(end.lines)
  assert.ok(text.includes('Paid $12,400') && !text.includes('Still owed'))
  const core = make({ id: 's' }).stream()
  core.write('{"op":"add","parent":"homeroot","index":0,"nod')
  const cut = core.close({ cut: true })
  assert.ok(!cut.lines[0]!.ok)
  assert.match(cut.lines[0]!.problems[0]!.message, /stopped in the middle/)
  // a whole last line is kept, with or without the option
  const whole = outline()
  whole.write('Hello\n')
  assert.deepEqual(codes(whole.close({ cut: true })), [[1, true]])
})

test('a block line takes its settings, and each line equals its JSON form', () => {
  const insert = (more: object) =>
    JSON.stringify({
      op: 'insertBlock',
      block: 'note',
      parent: 'homeroot',
      ...more,
    })
  const lines = [
    '&note.b1 default heading="Cash" ^homeroot:0',
    '&note.b2 heading="A long one" default',
    '&note.b3 ^homeroot:1 default heading=Bank',
  ]
  const r = both(
    [
      insert({
        index: 0,
        look: 'default',
        settings: { heading: 'Cash' },
        id: 'b1',
      }),
      insert({
        index: 1,
        look: 'default',
        settings: { heading: 'A long one' },
        id: 'b2',
      }),
      insert({
        index: 1,
        look: 'default',
        settings: { heading: 'Bank' },
        id: 'b3',
      }),
    ],
    lines.join('\n') + '\n',
  )
  assert.deepEqual(r.outline.counts, [3, 0])
  assert.deepEqual(r.outline.doc, r.core.doc)
  assert.match(JSON.stringify(r.outline.doc), /"Cash".*"Bank".*"A long one"/)

  assert.deepEqual(messages(run('&note.b1 default "Cash"\n')), [
    'This is not an outline line: a block takes no text: write its words as a setting, for example heading="...".',
  ])
  assert.deepEqual(messages(run('&note.b1 default ^homeroot ^homeroot:1\n')), [
    'This is not an outline line: a line has one place.',
  ])
  // a later bare word is a setting that is on; one the block does not have gets the sentence of insertBlock
  const core = make()
  const own = core.stream().write(
    insert({
      index: 0,
      look: 'default',
      settings: { wide: true },
      id: 'b1',
    }) + '\n',
  ).lines[0]!
  assert.ok(!own.ok)
  assert.deepEqual(
    messages(run('&note.b1 default wide\n')),
    own.problems.map(p => p.message),
  )
})

test('after the bar a style that is on or off may be a bare word, and any other word is still text without quotes', () => {
  const add = (id: string, kind: string, style: object, index: number) =>
    JSON.stringify({
      op: 'add',
      parent: 'homeroot',
      index,
      node: { id, kind, style: { base: style } },
    })
  const r = both(
    [
      add('r', 'row', { wrap: true, gap: 8 }, 0),
      add('q', 'row', { gap: 8, wrap: true, padding: 4 }, 1),
      add('t', 'text', { italic: true }, 2),
    ],
    'row.r | wrap gap=8\nrow.q | gap=8 wrap padding=4\ntext.t | italic\n',
  )
  assert.deepEqual(r.outline.counts, [3, 0], JSON.stringify(r.outline.did))
  assert.deepEqual(r.outline.doc, r.core.doc)
  for (const src of ['text.t | bold Hi\n', 'text.t | wrap up Hi\n']) {
    const m = messages(run(src))
    assert.equal(m.length, 1)
    assert.ok(m[0]!.endsWith(QUOTES), m[0])
  }
})

test('a line of nothing but spaces, longer than a text can be, is refused as any long one', () => {
  const stream = make().stream({ spelling: 'outline' })
  // a text of one engine holds at most about 536 million characters
  const spaces = ' '.repeat(2 ** 28)
  for (let i = 0; i < 3; i++) assert.deepEqual(stream.write(spaces).lines, [])
  const { lines } = stream.write('\nHello\n')
  assert.deepEqual(codes({ lines }), [[1, 'RESOURCE_LIMIT_EXCEEDED']])
  assert.equal(!lines[0]!.ok && lines[0]!.problems[0]!.measured, 3 * 2 ** 28)
})
