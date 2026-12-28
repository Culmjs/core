import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from 'node:test'
import { validateSite, type Node, type SiteDocument } from '@culmjs/core'
import { renderClient } from '../../../scripts/build-client.ts'
import { LOOK } from '../../core/__tests__/kit.ts'
import {
  n,
  PROFILE,
  SURFACE_PLUGIN,
  surfaceRegistry,
} from '../../core/__tests__/surfaceKit.ts'
import type { Client } from './parityProbes.ts'

const ASKS = {
  atWidth: [{ min: 448, decl: { direction: 'row', align: 'center' } }],
}
const NEVER =
  'Its atWidth has no block above it with queryWidth, so it never applies: set queryWidth on the block it should follow.'
const withPage = (client: Client, ...children: Node[]) => {
  const document = client.emptySite('surface', structuredClone(LOOK))
  document.pages[0]!.root.children = children
  return document
}

test('the surface client takes queryWidth, atWidth and has, and refuses their shapes and the two checks of a placed tree as a site does, in the same words', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'culm-query-'))
  try {
    const source = await renderClient()
    const file = join(dir, 'client.js')
    writeFileSync(file, source)
    const client = (await import(pathToFileURL(file).href)) as Client & {
      createRegistry: (o?: object) => { use: (p: object) => void }
    }
    const made = (...children: Node[]) => {
      const registry = client.createRegistry()
      registry.use(SURFACE_PLUGIN)
      return client.createSurface({
        document: withPage(client, ...children),
        registry,
        profile: PROFILE,
      }) as { ok: boolean; problems?: { message: string; path?: string }[] }
    }
    const holder = (style: unknown, ...kids: Node[]) =>
      n('q', 'column', { style: style as never, children: kids })
    const asks = (extra: object = {}) =>
      n('w', 'column', { style: { ...ASKS, ...extra } as never })
    // a container with a block asking it
    assert.equal(made(holder({ base: { queryWidth: true } }, asks())).ok, true)
    assert.equal(
      made(n('b', 'box', { style: { has: [{ child: 'text', decl: {} }] } })).ok,
      true,
    )
    // shapes and kinds are refused as on a site
    const bad = made(asks({ atWidth: [{ min: 5, decl: {} }] }))
    assert.equal(bad.ok, false)
    assert.match(JSON.stringify(bad.problems), /style\.atWidth\[0\]/)
    const unknown = made(
      n('b', 'box', { style: { has: [{ child: 'nope', decl: {} }] } }),
    )
    assert.equal(unknown.ok, false)
    assert.match(
      JSON.stringify(unknown.problems),
      /names a kind this site does not have/,
    )
    // an atWidth with no container above it, and a queryWidth with no room in a row, are refused by the client as by a site
    const orphan = made(asks())
    assert.equal(orphan.ok, false)
    assert.match(
      JSON.stringify(orphan.problems),
      /has no block above it with queryWidth/,
    )
    const doc = (await import('@culmjs/core')).emptySite(
      'surface',
      structuredClone(LOOK),
    ) as SiteDocument
    doc.pages[0]!.root.children = [asks()]
    assert.deepEqual(
      validateSite(doc, surfaceRegistry(), PROFILE).map(p => [
        p.nodeId,
        p.path,
        p.message,
      ]),
      [['w', 'style.atWidth', NEVER]],
    )
    const cramped = made(
      n('rw', 'row', {
        children: [n('q', 'column', { style: { base: { queryWidth: true } } })],
      }),
    )
    assert.equal(cramped.ok, false)
    assert.match(
      JSON.stringify(cramped.problems),
      /needs a width that does not come from its content/,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
