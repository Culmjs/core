import assert from 'node:assert/strict'
import { test } from 'node:test'
import { brotliCompressSync } from 'node:zlib'
import { renderClient } from '../build-client.ts'

test('client.js is self-contained, deterministic and at most 135,000 bytes Brotli', t => {
  const text = renderClient()
  assert.equal(text, renderClient())
  const brotli = brotliCompressSync(text).length
  t.diagnostic(
    `client.js: ${Buffer.byteLength(text)} B raw, ${brotli} B Brotli`,
  )
  assert.ok(
    brotli <= 135_000,
    `${brotli} B Brotli is over 135,000 B (ruling 11, raised by the owner on 2026-12-02): shrink core or ask the owner`,
  )
  assert.doesNotMatch(text, /\bimport\s*[\s{("'*]/) // same regex as the mount.js test
  assert.doesNotMatch(text, /\beval\(|new Function\b/)
  // the final statement only: the bundle's strings contain `export { name as default }`
  const tail = text.match(/export\s*\{([^}]*)\};?\s*$/)
  assert.ok(tail, 'ends in one export statement')
  assert.deepEqual(
    tail[1]!
      .split(',')
      .map(s => s.split(' as ').pop()!.trim())
      .sort(),
    ['API_VERSION', 'createRegistry', 'createSurface'],
  )
})
