import assert from 'node:assert/strict'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { toolsOf } from '@culmjs/core'
import { parse } from 'jsonc-parser'
import { MANIFEST_FILE } from '../src/build/bundle.ts'
import { openProject } from '../src/folder/project.ts'
import { edit } from '../__tests__/cuj/kit.ts'
import { builtHashes, sampleApp } from './fixtures/sample-app.ts'

type Json = Record<string, unknown>

/** Takes every key of declared tools out of the project's own files, counting what was there to take. */
async function strip(dir: string) {
  const removed = { agents: 0, tool: 0, acts: 0, description: 0 }
  const take = (o: Json, key: keyof typeof removed) => {
    if (o[key] === undefined) return
    delete o[key]
    removed[key]++
  }
  const visit = (v: unknown) => {
    if (typeof v !== 'object' || v === null) return
    const o = v as Json
    take(o, 'tool')
    take(o, 'acts')
    // a `description` elsewhere (a tool's, an act's) goes with its owner; only a field's prop is a key of its own
    if (o.kind === 'field' && o.props) take(o.props as Json, 'description')
    Object.values(o).forEach(visit)
  }
  const files = ['culm.json', 'site.json']
  for (const folder of ['pages', 'blocks', 'islands'])
    for (const name of await readdir(join(dir, folder)))
      if (name.endsWith('.json')) files.push(`${folder}/${name}`)
  for (const file of files) {
    const value = parse(await readFile(join(dir, file), 'utf8')) as Json
    take(value, 'agents')
    visit(value)
    await writeFile(join(dir, file), JSON.stringify(value, null, 2))
  }
  return removed
}

const tools = async (dir: string) => {
  const { loaded, registry } = await openProject(dir)
  const doc = loaded.doc!
  // off: the switch of the site is absent from both builds
  assert.equal(doc.agents, undefined)
  return doc.pages.flatMap(p => toolsOf(doc, registry, p.id))
}

test('with tools off, declared tools, acts and field descriptions change no built byte', async t => {
  // the project's setting is the one `agents` a site with tools off can hold
  const copy = async () => {
    const dir = await sampleApp(t)
    await edit(dir, 'culm.json', ['agents'], { mayTurnToolsOn: true })
    return dir
  }
  const written = await copy()
  const stripped = await copy()

  const removed = await strip(stripped)
  // each kind of key was really there, or the comparison below would prove nothing about it
  assert.deepEqual(removed, { agents: 1, tool: 6, acts: 2, description: 1 })
  assert.ok((await tools(written)).length > 0)
  assert.deepEqual(await tools(stripped), [])

  const a = await builtHashes(written)
  const b = await builtHashes(stripped)
  for (const f of ['_headers', 'vercel.json', 'firebase.json', 'index.html'])
    assert.ok(a[f], `${f} was built`)
  assert.ok(Object.keys(a).some(f => f.startsWith('_culm/islands/')))
  assert.deepEqual(a, b)
  // the manifest's `build` identity is of the document, so it alone may differ
  const manifest = async (dir: string) => {
    const text = await readFile(join(dir, 'dist', MANIFEST_FILE), 'utf8')
    const { build, ...rest } = JSON.parse(text) as Json
    assert.ok(build)
    return rest
  }
  assert.deepEqual(await manifest(written), await manifest(stripped))
})
