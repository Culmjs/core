import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
const twinPath = (p: string) => `${p}.md`
import { sampleApp } from '../../__browser__/fixtures/sample-app.ts'
import { buildSite } from '../../src/build/bundle.ts'
import { openProject } from '../../src/folder/project.ts'
import { edit } from '../cuj/kit.ts'
import { copyFixture } from '../fixtures.ts'

const ON = '{ "plugins": [], "out": "dist", "features": { "llms": true } }'

async function build(dir: string) {
  const r = await buildSite(await openProject(dir))
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const read = (out: string, f: string) => readFile(join(out, f), 'utf8')

test('llms on: a twin beside every page, llms.txt links to them', async () => {
  const dir = await copyFixture('site-basic')
  await writeFile(join(dir, 'culm.json'), ON)
  const r = await build(dir)
  const manifest = JSON.parse(await read(r.out, 'culm-manifest.json'))
  assert.ok(manifest.pages.length >= 3)
  const llms = await read(r.out, 'llms.txt')
  for (const p of manifest.pages as { path: string }[]) {
    assert.ok(r.files.includes(twinPath(p.path)), p.path)
    assert.ok(llms.includes(`](/${twinPath(p.path)})`), p.path)
  }
  assert.match(await read(r.out, 'about/index.html.md'), /A small bakery/)
})

test('llms off: no twin is written', async () => {
  const r = await build(await copyFixture('site-basic'))
  assert.equal(r.files.filter(f => f.endsWith('.md')).length, 0)
})

test('a node hidden on every layout is not in the twin; one hidden on phone only is', async () => {
  const dir = await copyFixture('site-basic')
  await writeFile(join(dir, 'culm.json'), ON)
  await edit(dir, 'pages/about.json', ['root', 'children', 1, 'hide'], {
    desktop: true,
    tablet: true,
    phone: true,
  })
  const r = await build(dir)
  assert.ok(
    !(await read(r.out, 'about/index.html.md')).includes('A small bakery'),
  )
  await edit(dir, 'pages/about.json', ['root', 'children', 1, 'hide'], {
    phone: true,
  })
  const again = await build(dir)
  assert.ok(
    (await read(again.out, 'about/index.html.md')).includes('A small bakery'),
  )
})

test('the sample application: the live list is named by its source, no row text is in the twin', async t => {
  const dir = await sampleApp(t)
  await edit(dir, 'culm.json', ['features'], { llms: true })
  // a canary row in the temp copy's data: the build must not carry it into the twin (a live page's rows come from the backend; the html does not hold it either)
  await edit(
    dir,
    'data/feed.json',
    ['rows'],
    [{ title: 'ROWCANARY', url: '/x' }],
  )
  const r = await build(dir)
  const twin = await read(r.out, 'items/index.html.md')
  assert.match(twin, /Live content: items/)
  assert.ok(!twin.includes('ROWCANARY'), twin)
})

test('text cannot become markup end to end', async () => {
  const dir = await copyFixture('site-basic')
  await writeFile(join(dir, 'culm.json'), ON)
  const home = join(dir, 'pages/home.json')
  const evil = '[x](javascript:alert(1))\\n# y'
  // the hostile run goes in a heading (the intro text becomes an h2), so the heading writer is the one under test
  const src = await readFile(home, 'utf8')
  const hit =
    '"level": "p",\n          "runs": [{ "text": "We bake before the sun comes up." }]'
  assert.ok(src.includes(hit))
  await writeFile(
    home,
    src.replace(
      hit,
      `"level": "h2",\n          "runs": [{ "text": "${evil}" }]`,
    ),
  )
  const r = await build(dir)
  const twin = await read(r.out, 'index.html.md')
  const lines = twin.split('\n')
  const escaped = '\\[x\\]\\(javascript&#58;alert\\(1\\)\\) \\# y'
  assert.deepEqual(
    lines.filter(l => l.includes('javascript')),
    [`## ${escaped}`],
    twin,
  )
  assert.ok(!lines.some(l => /^#+ y/.test(l)), twin)
  assert.deepEqual(
    lines.filter(l => /^#+ /.test(l)),
    [
      '# Home',
      '# Fresh sourdough baked every morning here',
      `## ${escaped}`,
      '### Visit us',
    ],
  )
})
