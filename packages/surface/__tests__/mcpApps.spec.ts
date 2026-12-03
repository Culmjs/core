import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mcpAppsResource } from '../src/mcpApps.ts'

test('the resource origin must be a bare https origin: it goes into the host policy', () => {
  for (const origin of [
    '*',
    'https:',
    'https://x; script-src *',
    'http://p.example',
    'https://p.example/a',
  ])
    assert.throws(() => mcpAppsResource({ origin }), TypeError, origin)
  assert.deepEqual(
    mcpAppsResource({ origin: 'https://p.example' })._meta.ui.csp
      .resourceDomains,
    ['https://p.example'],
  )
})
