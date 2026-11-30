import { after } from 'node:test'
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { API_VERSION } from '@culmjs/core'

const made: string[] = []
// Registered when a test file imports this module: every copy goes when that file's tests are done.
after(async () => {
  for (const d of made.splice(0)) await rm(d, { recursive: true, force: true })
})

/** A fresh temporary folder holding a copy of the fixture site; removed after the tests of the file. */
export async function copyFixture(
  name: 'site-basic' | 'shop-pkg',
): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), `culm-${name}-`))
  made.push(dir)
  await cp(
    join(dirname(fileURLToPath(import.meta.url)), 'fixtures', name),
    dir,
    {
      recursive: true,
    },
  )
  return dir
}

/**
 * A copy of the fixture site that lists the code plug-ins `listed`. The `installed` ones (name to module code) live beside the project
 * and are linked into its node_modules, version 1.2.3.
 */
export async function siteWithPlugins(
  installed: Record<string, string>,
  listed = Object.keys(installed),
): Promise<string> {
  const dir = await copyFixture('site-basic')
  const store = await mkdtemp(join(tmpdir(), 'culm-linked-'))
  made.push(store)
  await mkdir(join(dir, 'node_modules'), { recursive: true })
  for (const [name, code] of Object.entries(installed)) {
    const root = join(store, name)
    await mkdir(root)
    await writeFile(
      join(root, 'package.json'),
      JSON.stringify({ name, version: '1.2.3', type: 'module' }),
    )
    await writeFile(join(root, 'index.js'), code)
    await symlink(root, join(dir, 'node_modules', name), 'dir')
  }
  await writeFile(
    join(dir, 'culm.json'),
    JSON.stringify({ plugins: listed, out: 'dist' }),
  )
  return dir
}

/** The module of a code plug-in that loads. */
export const goodPlugin = (name: string) =>
  `export default { name: '${name}', version: 1, api: [${API_VERSION}], runs: ['load'], trust: 'declarative' }`

/** A button with a tool that scrolls to `target`, for any tree of the fixture. */
export const toolButton = (id: string, target: string) => ({
  id,
  kind: 'button',
  name: 'Jump',
  props: { label: 'Up' },
  on: [{ on: 'click', do: { scrollTo: target } }],
  tool: { name: id, description: 'Jump.' },
})

/** site-basic with the tool-script fixture installed under its npm name, `culm-tool-fixture`, and listed unless `listed` is empty. */
export async function toolSite(
  listed = ['culm-tool-fixture'],
): Promise<string> {
  const dir = await copyFixture('site-basic')
  await mkdir(join(dir, 'node_modules'), { recursive: true })
  await symlink(
    fileURLToPath(new URL('./fixtures/tool-script-pkg', import.meta.url)),
    join(dir, 'node_modules/culm-tool-fixture'),
    'dir',
  )
  await writeFile(
    join(dir, 'culm.json'),
    JSON.stringify({ plugins: listed, out: 'dist' }),
  )
  return dir
}
