// Stage 10c: a piece of an approved package, supplied by the product, drawn by the mount in Chrome.
// NOT RUN where it was written (Chrome did not start there): see docs/stage-10c-exit.md.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Component, Node, SurfaceOp } from '@culmjs/core'
import { approvePackage, loadFolder, openProject } from '@culmjs/tools'
import { addTarball } from '../../tools/src/packages/add.ts'
import { LOOK } from '../../core/__tests__/kit.ts'
import { home, P, registry } from '../__tests__/kit.ts'
import { createSurface } from '../src/index.ts'
import { openProduct, type Product } from './fixtures/page.ts'

let p: Product
before(async () => {
  p = await openProduct()
})
after(async () => {
  await p?.close()
})

const PKG = new URL('../__tests__/pieces/pkg', import.meta.url).pathname
const SITE = new URL(
  '../../tools/__tests__/fixtures/site-basic',
  import.meta.url,
).pathname
const scratch = () => mkdtempSync(join(tmpdir(), 'culm-pieces-'))

/** `site-basic` with the fixture package added and approved, and the pieces its loader derives, picked by their package name. */
async function pieces() {
  // `culm add` refuses a piece with an `action` (rule surface.action), so the packed copy has none; it is put back below
  const pkg = scratch()
  cpSync(PKG, pkg, { recursive: true })
  const f = join(pkg, 'card.json')
  const c = JSON.parse(readFileSync(f, 'utf8'))
  delete c.root.children[1].action
  writeFileSync(f, JSON.stringify(c))
  const packed = scratch()
  const tgz = execFileSync(
    'npm',
    ['pack', pkg, '--ignore-scripts', '--pack-destination', packed],
    {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, npm_config_cache: scratch() },
    },
  ).trim()
  const dir = scratch()
  cpSync(SITE, dir, { recursive: true })
  const added = await addTarball(dir, join(packed, tgz), { from: 'pkg@1.0.0' })
  assert.ok(added.ok, JSON.stringify(added))
  writeFileSync(
    join(dir, 'culm.json'),
    JSON.stringify({
      plugins: [],
      out: 'dist',
      host: 'netlify',
      packages: { pkg: {} },
    }),
  )
  const approved = await approvePackage(dir, 'pkg', async () => true)
  assert.ok(approved.ok, JSON.stringify(approved))
  const project = await openProject(dir)
  const loaded = await loadFolder(dir, project.registry)
  assert.ok(loaded.doc, JSON.stringify(loaded.problems))
  // every piece of an approved package is in `components`, used or not: offer only the ones a product means to
  const byName = (name: string): Component => {
    const found = loaded.doc!.components.find(
      x => loaded.map.packageRef(loaded.map.pieceFile(x.id) ?? '') === name,
    )
    assert.ok(found, name)
    return found
  }
  const card = byName('pkg/card')
  // the action the fixture card carries, which `culm add` would not take
  const withAction = (n: Node): Node =>
    n.id === 'go'
      ? { ...n, action: { name: 'go', description: 'Go on from the card' } }
      : { ...n, ...(n.children && { children: n.children.map(withAction) }) }
  return {
    card: { ...card, root: withAction(card.root) },
    stock: byName('pkg/stock'),
  }
}

const addCard = (component: string): SurfaceOp => ({
  op: 'add',
  tree: home,
  parent: 'homeroot',
  index: 0,
  node: { id: 'c1', kind: 'instance', component },
})
const rootText = () => p.page.evaluate<string>('window.root.textContent')
const ids = () =>
  p.page.evaluate<string[]>(
    `[...window.root.querySelectorAll('[data-id]')].map(e => e.getAttribute('data-id'))`,
  )

test('a supplied piece is drawn in the shadow root with its heading, a press reaches onAction, and nothing of stock is drawn', async () => {
  const { card } = await pieces()
  const r = createSurface({
    registry: registry(),
    profile: { ...P, pieces: [card.id] },
    look: structuredClone(LOOK),
    id: 's1',
    pieces: [card],
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const s = r.surface
  await p.load()
  await p.mount()
  assert.equal(await p.send(s.snapshot()), true)
  const added = s.apply([addCard(card.id)])
  assert.ok(added.ok, JSON.stringify(!added.ok && added.problems))
  assert.equal(await p.send(added.patch), true)

  assert.match(await rootText(), /Card/)
  // the parts of an instance are drawn under `<instance>.<part>`: the mount takes such ids (question (d) of the spike)
  const shown = await ids()
  assert.ok(shown.includes('c1.title'), shown.join())
  assert.ok(shown.includes('c1.go'), shown.join())

  await p.page.evaluate(
    `window.root.querySelector('[data-id="c1.go"]').click()`,
  )
  assert.deepEqual(await p.events(), [
    { host: 'host', kind: 'press', node: 'c1.go', action: 'go' },
  ])
  // no node of `stock` (a badge with an island) reaches the page
  assert.ok(
    !shown.some(x => x === 'badge' || x.startsWith('stock')),
    shown.join(),
  )
  assert.doesNotMatch(await rootText(), /stock/i)
  assert.equal(
    await p.page.evaluate('window.root.querySelector("script")'),
    null,
  )
})
