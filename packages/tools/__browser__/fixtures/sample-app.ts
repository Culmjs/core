import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildSite, MANIFEST_FILE } from '../../src/build/bundle.ts'
import { openProject } from '../../src/folder/project.ts'
import { addTarball } from '../../src/packages/add.ts'
import { approvePackage } from '../../src/packages/approve.ts'
import { edit } from '../../__tests__/cuj/kit.ts'
import { fixtureFiles, tgz } from '../../__tests__/packages/kit.ts'

const APP = fileURLToPath(new URL('./app', import.meta.url))

/**
 * A copy of the sample application as it is written (its backend stays `http://localhost:4000`; nothing calls it), with the shop
 * package, unchanged from `__tests__/fixtures/shop-pkg`, added, bound and approved. `tools` turns the site's tools on; each of
 * `plugins` is installed as a stub package in the project's `node_modules/<name>` that re-exports `entry`, and listed.
 */
export async function sampleApp(
  t: TestContext,
  options: { tools?: boolean; plugins?: { name: string; entry: string }[] } = {},
) {
  const dir = await mkdtemp(join(tmpdir(), 'culm-tools-off-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await cp(APP, dir, { recursive: true })
  const added = await addTarball(dir, await tgz(await fixtureFiles()), {
    from: 'shop@1.0.0',
  })
  assert.ok(added.ok, JSON.stringify(added))
  await edit(dir, 'culm.json', ['packages'], {
    shop: { sources: { products: 'products' } },
  })
  const approved = await approvePackage(dir, 'shop', async () => true)
  assert.ok(approved.ok, JSON.stringify(approved))
  // a stub, not a link: the loader takes code only from inside the project's node_modules
  for (const { name, entry } of options.plugins ?? []) {
    const root = join(dir, 'node_modules', name)
    await mkdir(root, { recursive: true })
    await writeFile(
      join(root, 'package.json'),
      JSON.stringify({ type: 'module', exports: './index.js' }),
    )
    await writeFile(
      join(root, 'index.js'),
      `export { default } from ${JSON.stringify(pathToFileURL(entry).href)}\n`,
    )
  }
  if (options.plugins?.length)
    await edit(
      dir,
      'culm.json',
      ['plugins'],
      options.plugins.map(p => p.name),
    )
  if (options.tools) await edit(dir, 'site.json', ['agents'], { tools: true })
  return dir
}

/**
 * The SHA-256 of every file the build writes (pages, scripts, island modules, header files), by path, over each host that has a
 * header file of its own. The manifest is left out: its `build` identity is of the document, which a declared tool is part of.
 */
export async function builtHashes(dir: string) {
  const out: Record<string, string> = {}
  for (const host of ['netlify', 'vercel', 'firebase']) {
    await edit(dir, 'culm.json', ['host'], host)
    const built = await buildSite(await openProject(dir))
    assert.ok(built.ok, JSON.stringify(!built.ok && built.problems))
    for (const f of built.files) {
      if (f === MANIFEST_FILE) continue
      const hash: string = createHash('sha256')
        .update(await readFile(join(built.out, f)))
        .digest('hex')
      assert.equal(out[f] ?? hash, hash, `${f} differs between hosts`)
      out[f] = hash
    }
  }
  return Object.fromEntries(Object.entries(out).sort())
}
