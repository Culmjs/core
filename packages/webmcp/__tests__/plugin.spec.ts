import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ACT_EVENT,
  BUDGETS,
  checkDeclaration,
  createRegistry,
} from '@culmjs/core'
import plugin from '../src/index.ts'
import { AGENT_SOURCE } from '../src/agentSource.ts'

test('the declaration is accepted', () => {
  assert.deepEqual(checkDeclaration(plugin), [])
  assert.deepEqual(
    [plugin.name, plugin.version, plugin.api, plugin.runs, plugin.trust],
    ['webmcp', 1, [2], ['build', 'browser'], 'in-page'],
  )
})

test('the shipped script parses, names the act event and is within the limit', () => {
  new Function(AGENT_SOURCE)
  assert.ok(AGENT_SOURCE.includes(ACT_EVENT))
  assert.ok(Buffer.byteLength(AGENT_SOURCE) <= BUDGETS.toolScript)
})

test("the registry holds the script as the site's tool script", () => {
  const registry = createRegistry()
  registry.use(plugin)
  assert.equal(registry.toolScript()?.plugin, 'webmcp')
  assert.equal(registry.toolScript()?.code, AGENT_SOURCE)
})

test('the shipped script runs: it registers the tools of a page', () => {
  const names: string[] = []
  const button = {
    checkVisibility: () => true,
    closest: () => null,
    getAttribute: () => null,
  }
  const table = [{ n: 'a', d: 'A.', i: {}, c: 'p', k: 'c' }]
  const watched: unknown[] = []
  const g = globalThis as { MutationObserver?: unknown }
  g.MutationObserver = class {
    observe = (...a: unknown[]) => watched.push(a)
  }
  new Function('document', 'window', AGENT_SOURCE)(
    {
      addEventListener: () => {},
      documentElement: 'root',
      modelContext: {
        registerTool: (t: { name: string }) => names.push(t.name),
      },
      getElementById: () => ({ textContent: JSON.stringify(table) }),
      querySelector: () => button,
      querySelectorAll: () => [],
    },
    { addEventListener: () => {} },
  )
  assert.deepEqual(names, ['a'])
  assert.deepEqual(watched, [
    ['root', { attributes: true, childList: true, subtree: true }],
  ])
  delete g.MutationObserver
})
