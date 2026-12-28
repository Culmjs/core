import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as core from '@culmjs/core'
import * as client from '../src/client.ts'
import * as node from '../src/index.ts'

test('every name of the client entry is in the Node entry, so code that makes a document runs with either', () => {
  assert.deepEqual(
    Object.keys(client).filter(k => !Object.hasOwn(node, k)),
    [],
  )
  // the product's own core, not a copy of it
  assert.equal(node.createRegistry, core.createRegistry)
  assert.equal(node.emptySite, core.emptySite)
  assert.deepEqual(
    [node.API_VERSION, node.SCHEMA_VERSION],
    [core.API_VERSION, core.SCHEMA_VERSION],
  )
})
