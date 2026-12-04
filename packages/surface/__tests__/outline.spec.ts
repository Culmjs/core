import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import { make, readStream, STREAMS } from './kit.ts'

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
