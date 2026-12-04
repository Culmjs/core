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
    'https://*',
    'https://*.com',
    'https://x;script-src',
    'https://a,b.example',
    'https://x y.example',
    'https://p.*.example',
    'https://*.*.example',
    'https://p.example:99999x',
  ])
    assert.throws(() => mcpAppsResource({ origin }), TypeError, origin)
  assert.deepEqual(
    mcpAppsResource({ origin: 'https://p.example' })._meta.ui.csp
      .resourceDomains,
    ['https://p.example'],
  )
  // a host with a port, a single-label host and a wildcard subdomain of a real domain stay valid
  for (const origin of [
    'https://p.example:8443',
    'https://localhost:3000',
    'https://*.p.example',
  ])
    assert.deepEqual(mcpAppsResource({ origin })._meta.ui.csp.resourceDomains, [
      origin,
    ])
})
