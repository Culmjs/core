import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  cp,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  symlink,
  truncate,
  writeFile,
} from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compileSite } from '@culmjs/core'
import {
  coreHash,
  pagesInMemory,
  pagesOnDisk,
} from '../../src/build/pageCache.ts'
import { buildPreflight, buildSite } from '../../src/build/bundle.ts'
import { BLANK_SITE } from '../../src/cli/blank.ts'
import { main } from '../../src/cli/main.ts'
import { openProject } from '../../src/folder/project.ts'
import { guarded } from '../../../core/__tests__/reuseGuard.ts'
import { sampleApp } from '../../__browser__/fixtures/sample-app.ts'
import { edit } from '../cuj/kit.ts'
import { attachedGpuFolder } from '../fixtures/shader.ts'
import {
  copyFixture,
  goodPlugin,
  siteWithPlugins,
  toolSite,
} from '../fixtures.ts'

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
    filter: f => !['node_modules', 'dist', '.culm'].includes(basename(f)),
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
  [
    'where a form posts',
    0,
    dir =>
      edit(dir, 'culm.json', ['forms'], { order: 'https://forms.example/f' }),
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

test('build: a page planted among the kept ones is compiled again', async () => {
  const dir = await folder()
  await build(dir)
  const before = await output(dir)
  const names = (await readdir(join(dir, KEPT))).map(n => join(dir, KEPT, n))
  const texts = await Promise.all(names.map(n => readFile(n, 'utf8')))
  // another text, with the plain hash anyone can write
  const body = texts[0]!
    .slice(texts[0]!.indexOf('\n') + 1)
    .replace('Basic', 'Planted')
  const sum = createHash('sha256').update(body).digest('hex')
  await writeFile(names[0]!, `${sum}\n${body}`)
  // and a page Culm kept itself, under the name of another
  await writeFile(names[1]!, texts[2]!)
  assert.deepEqual((await build(dir)).reused, { pages: 1, of: 3 })
  assert.deepEqual(await output(dir), before)
})

test('build: pages another account or computer kept are compiled again, and none is kept where the home folder is in the project', async t => {
  const dir = await folder()
  const home = process.env.HOME
  t.after(() => void (process.env.HOME = home))
  await build(dir)
  process.env.HOME = await folder()
  assert.equal((await build(dir)).reused, undefined)
  assert.deepEqual((await build(dir)).reused, { pages: 3, of: 3 })
  process.env.HOME = join(dir, 'node_modules')
  assert.equal(await pagesOnDisk(await openProject(dir)), undefined)
})

test('build: a kept page that is a link is compiled again, and none is kept in a cache folder that became a link', async t => {
  const dir = await folder()
  const out = await folder()
  t.after(() => rm(out, { recursive: true, force: true }))
  await build(dir)
  const kept = join(dir, KEPT)
  const name = (await readdir(kept))[0]!
  await rename(join(kept, name), join(out, name))
  await symlink(join(out, name), join(kept, name))
  assert.deepEqual((await build(dir)).reused, { pages: 2, of: 3 })
  const pages = (await pagesOnDisk(await openProject(dir)))!
  await rm(kept, { recursive: true })
  await symlink(out, kept)
  const before = await readdir(out)
  pages.set('a'.repeat(64), {} as never)
  await pages.keep()
  assert.deepEqual(await readdir(out), before)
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

test('the kept pages are of these forms, these plug-ins and this code of Culm', async t => {
  const dir = await folder()
  const project = await openProject(dir)
  const salt = async (p: typeof project) => (await pagesOnDisk(p))!.salt
  const was = await salt(project)
  assert.equal(await salt(await openProject(dir)), was)
  assert.ok(was.includes(await coreHash()))
  const forms = {
    ...project,
    config: {
      ...project.config,
      forms: new Map([['order', { to: 'https://forms.example/f' }]]),
    },
  } as typeof project
  assert.notEqual(await salt(forms), was)
  const memory = (p: typeof project) => pagesInMemory()(p).salt
  assert.notEqual(memory(forms), memory(project))
  const coded = (hash: string, npmVersion = '1.0.0') =>
    memory({
      ...project,
      plugins: { loaded: [{ name: 'x', npmVersion, hash }] },
    } as never)
  assert.equal(coded('a'), coded('a'))
  assert.notEqual(coded('a'), coded('b'))
  assert.notEqual(coded('a'), coded('a', '1.0.1'))
  // the hash of core: the text and the name of each file of code, and nothing else
  const root = await folder()
  t.after(() => rm(root, { recursive: true, force: true }))
  const put = (name: string, text: string) => writeFile(join(root, name), text)
  await put('a.js', '1')
  const one = await coreHash(root)
  await put('a.d.ts', 'x')
  assert.equal(await coreHash(root), one)
  await put('a.js', '2')
  const two = await coreHash(root)
  assert.notEqual(two, one)
  await put('b.js', '2')
  const both = await coreHash(root)
  assert.notEqual(both, two)
  await rm(join(root, 'b.js'))
  await put('c.js', '2')
  assert.notEqual(await coreHash(root), both)
})

/** Folder sites that between them use what a folder can hold. */
const FOLDERS: [string, (t: TestContext) => Promise<string>][] = [
  ['site-basic', () => copyFixture('site-basic')],
  [
    'the site culm init writes',
    async () => {
      const dir = await copyFixture('site-basic')
      for (const name of await readdir(dir))
        await rm(join(dir, name), { recursive: true })
      for (const [name, text] of Object.entries(BLANK_SITE)) {
        await mkdir(dirname(join(dir, name)), { recursive: true })
        await writeFile(join(dir, name), text)
      }
      return dir
    },
  ],
  [
    'a guide in Markdown',
    async () => {
      const dir = await copyFixture('site-basic')
      const from = fileURLToPath(
        new URL('../fixtures/markdown', import.meta.url),
      )
      await cp(from, join(dir, 'pages'), { recursive: true })
      const site = JSON.parse(
        (await readFile(join(dir, 'site.json'), 'utf8')).replace(
          /^\s*\/\/.*$/gm,
          '',
        ),
      ) as { pages: string[] }
      const names = (await readdir(from, { recursive: true }))
        .filter(n => n.endsWith('.md'))
        .sort()
      // these keys are of the layout the guide has, which this site has not
      for (const n of names) {
        const file = join(dir, 'pages', n)
        const text = await readFile(file, 'utf8')
        await writeFile(file, text.replace(/^(?:nav|summary):.*\n/gm, ''))
      }
      site.pages.push(...names)
      await writeFile(join(dir, 'site.json'), JSON.stringify(site))
      return dir
    },
  ],
  [
    'a shader',
    async () => {
      const dir = await copyFixture('site-basic')
      await attachedGpuFolder(dir)
      return dir
    },
  ],
  ['a tool script', () => toolSite()],
  [
    'the sample application, with its tools',
    t => sampleApp(t, { tools: true }),
  ],
]
for (const [what, make] of FOLDERS)
  test(`no page of a folder site reads what its key leaves out: ${what}`, async t => {
    const project = await openProject(await make(t))
    assert.deepEqual(project.loaded.problems, [])
    const reuse = guarded()
    const { problems, site } = await buildPreflight(project, { reuse })
    assert.deepEqual(reuse.reads, [])
    assert.deepEqual(problems, [])
    const { reused, ...rest } = site
    assert.equal(reused, 0)
    assert.equal(reuse.pages, site.manifest.pages.length)
    assert.deepEqual(rest, (await buildPreflight(project)).site)
  })
