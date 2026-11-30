import assert from 'node:assert/strict'
import { test } from 'node:test'
import { API_VERSION, checkDeclaration } from '../../src/registry/index.ts'
import type { Declaration } from '../../src/registry/index.ts'

const decl = (more: Partial<Declaration> = {}): Declaration => ({
  name: 'p',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  ...more,
})

test('a plug-in built for another API version is refused', () => {
  for (const api of [[API_VERSION - 1], [API_VERSION + 1]])
    assert.equal(checkDeclaration(decl({ api }))[0]?.code, 'POLICY_VIOLATION')
  assert.deepEqual(checkDeclaration(decl()), [])
})

test('the refusal says what was declared, bounded for a hostile list', () => {
  const said = (api: unknown) =>
    checkDeclaration(decl({ api: api as number[] }))[0]?.message
  const start = 'Plug-in was not built for API version 2; it declares '
  assert.equal(said([1]), `${start}[1].`)
  assert.equal(said([]), `${start}[].`)
  const hostile = {
    toString() {
      throw new Error('read')
    },
  }
  assert.equal(
    said([Symbol('s'), 10n, hostile, 'x'.repeat(10_000)]),
    `${start}[?, ?, ?, ?].`,
  )
  assert.equal(said(Array(10_000).fill(7)), `${start}[${'7, '.repeat(8)}...].`)
})

test('the API version is 2', () => {
  assert.equal(API_VERSION, 2)
})

test('a bad name or version is an invalid document', () => {
  for (const bad of [
    { name: '' },
    { name: 3 },
    { version: 0 },
    { version: 1.5 },
  ]) {
    const p = checkDeclaration(decl(bad as unknown as Partial<Declaration>))
    assert.equal(p[0]?.code, 'INVALID_DOCUMENT')
  }
})

test('checkDeclaration never throws', () => {
  for (const bad of [null, 'x', {}, { name: 'p', version: 1, api: 'x' }]) {
    assert.ok(checkDeclaration(bad as unknown as Declaration).length > 0)
  }
})
