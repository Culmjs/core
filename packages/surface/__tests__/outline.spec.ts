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
