import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { mcpAppsActionTool, mcpAppsResource } from '../src/mcpApps.ts'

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
    'https://p.example:65536',
    'https://-evil.example',
    'https://evil-.example',
    'https://a.-.b',
    'https://*.a.-',
    'https://p.example\n',
  ])
    assert.throws(() => mcpAppsResource({ origin }), TypeError, origin)
  assert.throws(
    () => mcpAppsResource({ origin: 123 as never }),
    TypeError,
    'non-string origin',
  )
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

test('a server on this machine may use http while it is developed, and nothing that only looks like it', () => {
  for (const origin of [
    'http://localhost',
    'http://localhost:4800',
    'http://127.0.0.1',
    'http://127.0.0.1:6190',
  ])
    assert.deepEqual(mcpAppsResource({ origin })._meta.ui.csp.resourceDomains, [
      origin,
    ])
  for (const origin of [
    'http://localhost.evil.example',
    'http://localhost.evil.example:4800',
    'http://127.0.0.1.evil.example',
    'http://localhost@evil.example',
    'http://localhost:80@evil.example',
    'http://evil.example#localhost',
    'http://evil-localhost',
    'http://*.localhost',
    'http://localhost.',
    'http://LOCALHOST',
    'http://127.0.0.2',
    'http://127x0.0.1',
    'http://127.1',
    'http://2130706433',
    'http://0.0.0.0',
    'http://[::1]',
    'http://localhost/',
    'http://localhost:4800/a',
    'http://localhost:',
    'http://localhost:65536',
    'http://localhost:4800; script-src *',
    'http://localhost\n',
    ' http://localhost',
    'ws://localhost',
    'http://example.com',
  ])
    assert.throws(() => mcpAppsResource({ origin }), TypeError, origin)
  // the refusal says it, and does not repeat a long value whole
  assert.throws(
    () => mcpAppsResource({ origin: 'http://' + 'x'.repeat(9000) }),
    (e: Error) =>
      /localhost\[:port\]/.test(e.message) && e.message.length < 400,
  )
  assert.throws(() => mcpAppsResource(undefined as never), TypeError)
})

test('the action tool takes each event of this mount and of an older one, and no other key', () => {
  const takes = new Ajv2020({ strict: false }).compile(
    mcpAppsActionTool().inputSchema,
  )
  const at = { surface: 's', v: 4, revision: 2 }
  for (const event of [
    { kind: 'submit', node: 'f', action: 'send', input: { a: 1, b: true } },
    { kind: 'press', node: 'b', row: 'k', action: 'go' },
    { kind: 'goTo', href: 'https://example.com/' },
  ]) {
    assert.ok(takes({ event }), `${event.kind} of beta.10`)
    assert.ok(
      takes({ event: { ...event, v: 4 } }),
      `${event.kind}, no revision`,
    )
    assert.ok(takes({ event: { ...event, ...at } }), event.kind)
    for (const wrong of [{ v: '4' }, { revision: -1 }, { v: 1.5 }, { x: 1 }])
      assert.ok(
        !takes({ event: { ...event, ...at, ...wrong } }),
        `${event.kind} ${JSON.stringify(wrong)}`,
      )
  }
})
