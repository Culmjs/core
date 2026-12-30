import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { isAsyncFunction } from 'node:util/types'

test('--version and the folderMcpOptions export do not load the MCP SDK', async t => {
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      assert.doesNotMatch(specifier, /^@modelcontextprotocol\/sdk\//)
      return nextResolve(specifier, context)
    },
  })
  t.after(() => hooks.deregister())

  const { main, folderMcpOptions } = await import('@culmjs/tools/cli')
  assert.equal(typeof folderMcpOptions, 'function')
  assert.equal(isAsyncFunction(folderMcpOptions), false)
  assert.equal(await main(['--version'], { out: () => {} }), 0)
})
