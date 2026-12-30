import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { registerHooks } from 'node:module'
import test, { mock } from 'node:test'
import { compileSite as compile } from '@culmjs/core'
import type { Page } from '../../src/measure/browser.ts'
import { toolButton, toolSite } from '../fixtures.ts'

// Count whole-site compiles, leaving the separate measure-mode page compiles alone.
export * from '@culmjs/core'
export const compileSite = mock.fn(compile)

test('check compiles once and measures home under the policy that includes the script on about', async t => {
  const hook = registerHooks({
    resolve: (name, context, next) =>
      name === '@culmjs/core'
        ? { url: import.meta.url, shortCircuit: true }
        : next(name, context),
  })
  t.after(() => hook.deregister())
  const { main } = await import('../../src/cli/main.ts')
  const { runMeasure } = await import('../../src/measure/run.ts')
  const { edit } = await import('../cuj/kit.ts')
  const cwd = await toolSite()
  await edit(cwd, 'site.json', ['agents'], { tools: true })
  await edit(
    cwd,
    'pages/about.json',
    ['root', 'children', -1],
    toolButton('jump', 'abouttitle'),
  )

  let policy: string | undefined
  const page: Partial<Page> = {
    blocked: [],
    setReducedMotion: async () => {},
    answer: async serve => {
      policy = (await serve('https://site.culm.invalid/'))?.policy
    },
    goto: async () => ({ ok: false, problem: 'stop after reading the policy' }),
    close: async () => {},
  }
  const browser = {
    version: 'Fake/1',
    newPage: async () => page as Page,
    close: async () => {},
  }
  await main(['check', '--pages', 'home'], {
    cwd,
    out: () => {},
    err: () => {},
    measure: input => runMeasure({ ...input, browser }),
  })
  assert.equal(compileSite.mock.callCount(), 1)
  const site = compileSite.mock.calls[0]!.result!
  const script = site.files.find(f => f.path === '_culm/agent.js')!
  const hash = createHash('sha256').update(script.content).digest('base64')
  assert.ok(policy?.includes(`'sha256-${hash}'`), policy)
})
