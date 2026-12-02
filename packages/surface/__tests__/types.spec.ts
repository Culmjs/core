import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { mountSurface as Declared } from '../src/mount.js'
import { mountSurface } from '../src/mountHost.ts'

test('mount.d.ts declares the mount as written', () => {
  const same: typeof Declared = mountSurface
  assert.equal(typeof same, 'function')
})
