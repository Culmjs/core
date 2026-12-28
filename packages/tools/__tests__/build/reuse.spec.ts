import test from 'node:test'
import assert from 'node:assert/strict'
import {
  cp,
  mkdir,
  readdir,
  readFile,
  rm,
  truncate,
  writeFile,
} from 'node:fs/promises'
import { join } from 'node:path'
import { compileSite } from '@culmjs/core'
import { pagesInMemory } from '../../src/build/pageCache.ts'
import { buildSite } from '../../src/build/bundle.ts'
import { main } from '../../src/cli/main.ts'
import { openProject } from '../../src/folder/project.ts'
import { edit } from '../cuj/kit.ts'
import { attachedGpuFolder } from '../fixtures/shader.ts'
import { copyFixture, goodPlugin, siteWithPlugins } from '../fixtures.ts'

const KEPT = 'node_modules/.cache/culm/pages'

/** A copy of the fixture site with a node_modules, where a build keeps its pages. */
async function folder(): Promise<string> {
  const dir = await copyFixture('site-basic')
  await mkdir(join(dir, 'node_modules'))
  return dir
}
async function build(dir: string, fresh?: boolean) {
  const r = await buildSite(await openProject(dir), undefined, { fresh })
  assert.ok(r.ok, JSON.stringify(r))
  return r
}
/** Every file of the output, as text by its path. */
async function output(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (const e of await readdir(join(dir, 'dist'), {
    recursive: true,
    withFileTypes: true,
  }))
    if (e.isFile()) {
      const file = join(e.parentPath, e.name)
      out[file.slice(dir.length)] = await readFile(file, 'latin1')
    }
  return out
}
/** What a build of the same sources with no page kept writes. */
async function fresh(dir: string) {
  const copy = await folder()
  await rm(copy, { recursive: true })
  await cp(dir, copy, {
    recursive: true,
    filter: f => !/\/(node_modules|dist|\.culm)$/.test(f),
  })
  assert.equal((await build(copy)).reused, undefined)
  return output(copy)
}

const HERO = ['root', 'children', 0]
const EDITS: [string, number, (dir: string) => Promise<unknown>][] = [
  ['nothing', 3, async () => {}],
  [
    'a word',
    2,
    dir => edit(dir, 'pages/about.json', [...HERO, 'props', 'level'], 'h2'),
  ],
  ['a slug', 0, dir => edit(dir, 'pages/about.json', ['slug'], '/us')],
  [
    'a piece',
    0,
    dir =>
      edit(
        dir,
        'pieces/visit-card.json',
        ['root', 'children', 0, 'props', 'runs', 0, 'text'],
        'Come by',
      ),
  ],
  // the source is called "menu", as the kind of a block of the header is, so no page is sure not to read it
  [
    'a data row',
    0,
    dir => edit(dir, 'data/menu.json', ['rows', 0, 'price'], '7'),
  ],
  ['the look', 0, dir => edit(dir, 'site.json', ['look', 'corners'], 9)],
  [
    'a language',
    0,
    dir => edit(dir, 'site.json', ['languages'], [{ code: 'fr' }]),
  ],
  ['a limit', 0, dir => edit(dir, 'culm.json', ['limits'], { css: 40_000 })],
  [
    'an asset',
    0,
    async dir => {
      await mkdir(join(dir, 'assets'))
      await writeFile(join(dir, 'assets/note.txt'), 'x')
    },
  ],
]
for (const [what, reused, change] of EDITS)
  test(`build: after a change of ${what}, the output with kept pages is the one of a fresh build`, async () => {
    const dir = await folder()
    assert.equal((await build(dir)).reused, undefined)
    await change(dir)
    const r = await build(dir)
    assert.deepEqual(r.reused, reused ? { pages: reused, of: 3 } : undefined)
    assert.deepEqual(await output(dir), await fresh(dir))
    // what this build did not use is gone
    assert.equal((await readdir(join(dir, KEPT))).length, 3)
  })

test('build: a page with a shader is kept with its files, and a change of the shader compiles it again', async () => {
  const dir = await folder()
  await attachedGpuFolder(dir)
  await build(dir)
  assert.deepEqual((await build(dir)).reused, { pages: 3, of: 3 })
  const before = await output(dir)
  assert.deepEqual(before, await fresh(dir))
  const file = join(dir, 'effects/mist.frag')
  await writeFile(file, `${await readFile(file, 'utf8')}\n// changed\n`)
  await build(dir)
  assert.notDeepEqual(await output(dir), before)
  assert.deepEqual(await output(dir), await fresh(dir))
})

test('build: a kept page that is cut, changed or gone is compiled again', async () => {
  const dir = await folder()
  await build(dir)
  const before = await output(dir)
  const [a, b, c] = (await readdir(join(dir, KEPT))).map(n =>
    join(dir, KEPT, n),
  )
  await truncate(a!, 900)
  await writeFile(b!, (await readFile(b!, 'utf8')).replace('Basic', 'Wrong'))
  await rm(c!)
  assert.equal((await build(dir)).reused, undefined)
  assert.deepEqual(await output(dir), before)
  assert.deepEqual((await build(dir)).reused, { pages: 3, of: 3 })
})

test('build: nothing is kept without a node_modules, or with a code plug-in', async () => {
  const bare = await copyFixture('site-basic')
  await build(bare)
  assert.equal((await build(bare)).reused, undefined)
  const coded = await siteWithPlugins({ 'my-plugin': goodPlugin('my-plugin') })
  await build(coded)
  assert.equal((await build(coded)).reused, undefined)
  await assert.rejects(readdir(join(coded, KEPT)))
})

test('build: a link to a part that is gone is reported on a kept page', async () => {
  const dir = await folder()
  await edit(dir, 'pages/about.json', [...HERO, 'props', 'anchor'], 'us')
  await edit(dir, 'pages/menu.json', ['root', 'children', 3], {
    id: 'tous',
    kind: 'button',
    name: 'Us',
    props: { label: 'Us', link: { url: '/about#us' } },
  })
  const told = (r: Awaited<ReturnType<typeof build>>) =>
    r.notices.filter(n => n.nodeId === 'tous').map(n => n.message)
  assert.deepEqual(told(await build(dir)), [])
  await edit(dir, 'pages/about.json', [...HERO, 'props', 'anchor'], undefined)
  const r = await build(dir)
  assert.equal(told(r).length, 1)
  assert.deepEqual(await output(dir), await fresh(dir))
  // the pages that link and are linked to are compiled; the first page is kept
  assert.deepEqual(r.reused, { pages: 1, of: 3 })
})

test('culm build says how many pages it took from the last build, and --fresh takes none', async () => {
  const dir = await folder()
  const run = async (...args: string[]) => {
    let text = ''
    const code = await main(args, {
      cwd: dir,
      out: t => void (text += t),
      err: t => void (text += t),
    })
    return { code, text }
  }
  assert.doesNotMatch((await run('build')).text, /Reused/)
  assert.match((await run('build')).text, /^Reused 3 of 3 pages\.$/m)
  assert.doesNotMatch((await run('build', '--fresh')).text, /Reused/)
  assert.match((await run('build')).text, /^Reused 3 of 3 pages\.$/m)
  const wrong = await run('check', '--fresh')
  assert.equal(wrong.code, 2)
  assert.match(wrong.text, /--fresh is for culm build\./)
})

test('dev: the pages of the build before are taken from memory, and a build that stopped early keeps them', async () => {
  const dir = await folder()
  const pages = pagesInMemory()
  const make = async () => {
    const project = await openProject(dir)
    const { registry, links, loaded } = project
    return compileSite(
      loaded.doc!,
      { registry, links, data: loaded.data },
      { reuse: pages(project) },
    )
  }
  assert.equal((await make()).reused, 0)
  assert.equal((await make()).reused, 3)
  pages(await openProject(dir))
  assert.equal((await make()).reused, 3)
  await edit(dir, 'pages/about.json', [...HERO, 'props', 'level'], 'h2')
  assert.equal((await make()).reused, 2)
})
