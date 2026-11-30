import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readFiles } from '../check-layers.ts'
import { ROOTS } from '../check-terms.ts'

const root = join(import.meta.dirname, '../..')

test('no source, package file or lint rule names the starter', () => {
  const files = [
    ...ROOTS.flatMap(dir =>
      readFiles(join(root, dir)).map(f => ({ ...f, path: `${dir}/${f.path}` })),
    ),
    ...[
      'packages/core/package.json',
      'packages/tools/package.json',
      'package.json',
      'eslint.config.js',
    ].map(path => ({ path, source: readFileSync(join(root, path), 'utf8') })),
  ]
  for (const dir of ['packages/core/src/', 'packages/tools/src/'])
    assert.ok(
      files.some(f => f.path.startsWith(dir)),
      dir,
    )
  assert.deepEqual(
    files.flatMap(f => (/starter/i.test(f.source) ? [f.path] : [])),
    [],
  )
})
