import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { surfaceText } from '../../src/cli/print.ts'
import test from 'node:test'
import { BUDGETS, buildIdentity } from '@culmjs/core'
import { buildSite } from '../../src/build/bundle.ts'
import { main } from '../../src/cli/main.ts'
import { RESERVED } from '../../src/folder/plugins.ts'
import { islandHashes, minifyModule } from '../../src/folder/islands.ts'
import { checkNotices } from '../../src/folder/load.ts'
import { openProject } from '../../src/folder/project.ts'
import { copyFixture } from '../fixtures.ts'
import { SOURCES } from '../../src/shared.ts'
import { fileEdits } from '../../src/folder/write.ts'
import { files, serve } from '../mcp/serve.ts'

const JS = 'export default function mount(el, s) { el.textContent = s.label }\n'
const DESCRIPTOR = {
  budget: 300,
  size: { h: 100 },
  load: 'visible',
  settings: [{ key: 'label', label: 'Label', type: 'text' }],
  guide: 'A label.',
}
const MIN = minifyModule(JS)
const sha = (t: string) => createHash('sha256').update(t).digest('hex')

/** A copy of the fixture site with `islands/<name>.js` and `.json`, and an island node on the about page. */
async function withIsland(
  js: string | null = JS,
  descriptor: unknown = DESCRIPTOR,
  name = 'counter',
) {
  const dir = await copyFixture('site-basic')
  await mkdir(join(dir, 'islands'))
  if (js !== null) await writeFile(join(dir, `islands/${name}.js`), js)
  if (descriptor !== null)
    await writeFile(
      join(dir, `islands/${name}.json`),
      typeof descriptor === 'string'
        ? descriptor
        : JSON.stringify(descriptor, null, 2),
    )
  return dir
}
const useOnAbout = async (dir: string) => {
  const about = join(dir, 'pages/about.json')
  const t = await readFile(about, 'utf8')
  await writeFile(
    about,
    t.replace(
      '"children": [',
      `"children": [
      { "id": "isl", "kind": "island", "name": "Counter", "props": { "island": "counter", "settings": { "label": "Hi" } },
        "children": [{ "id": "fb", "kind": "text", "name": "Fallback", "props": { "level": "p", "runs": [{ "text": "Fallback words" }] } }] },`,
    ),
  )
}

test('islands/counter.js beside islands/counter.json load and register as a local in-page island', async () => {
  const dir = await withIsland()
  const p = await openProject(dir)
  assert.deepEqual(p.loaded.problems, [])
  const isl = p.registry.island('counter')
  assert.ok(isl)
  assert.equal(isl.trust, 'in-page')
  assert.equal(isl.module, MIN)
  assert.deepEqual(isl.size, { h: 100 })
  assert.equal(isl.load, 'visible')
  assert.equal(isl.guide, 'A label.')
  assert.ok(p.registry.plugins().some(x => x.name === 'local-islands'))
  // a folder with none registers no plug-in for them: the build identity of such a site is what it was
  const plain = await openProject(await copyFixture('site-basic'))
  assert.deepEqual(plain.registry.islands(), [])
  assert.ok(!plain.registry.plugins().some(x => x.name === 'local-islands'))
})

test('an island file with "$schema" loads', async () => {
  const p = await openProject(
    await withIsland(JS, { $schema: '../culm.schema.json', ...DESCRIPTOR }),
  )
  assert.deepEqual(p.loaded.problems, [])
  const isl = p.registry.island('counter')
  assert.ok(isl)
  assert.ok(!('$schema' in isl))
})

test('keep, fetch and creates in the descriptor reach the registered island, and a wrong value is a located problem', async () => {
  const p = await openProject(
    await withIsland(JS, {
      ...DESCRIPTOR,
      keep: true,
      fetch: 'self',
      creates: ['form'],
    }),
  )
  assert.deepEqual(p.loaded.problems, [])
  assert.equal(p.registry.island('counter')?.keep, true)
  assert.equal(p.registry.island('counter')?.fetch, 'self')
  assert.deepEqual(p.registry.island('counter')?.creates, ['form'])
  const bad = await openProject(
    await withIsland(JS, { ...DESCRIPTOR, fetch: 'any' }),
  )
  assert.equal(bad.loaded.problems[0]?.file, 'islands/counter.json')
  assert.match(bad.loaded.problems[0]!.message, /"fetch" is "self"/)
  assert.equal(bad.registry.island('counter'), undefined)
})

test('acts in the descriptor reach the registered island, and a bad act is a located problem', async () => {
  const acts = [{ name: 'highlight', description: 'One bar.', class: 'page' }]
  const p = await openProject(await withIsland(JS, { ...DESCRIPTOR, acts }))
  assert.deepEqual(p.loaded.problems, [])
  assert.deepEqual(p.registry.island('counter')?.acts, acts)
  const bad = await openProject(
    await withIsland(JS, {
      ...DESCRIPTOR,
      acts: [{ ...acts[0], class: 'x' }],
    }),
  )
  assert.equal(bad.loaded.problems[0]?.file, 'islands/counter.json')
  assert.ok(bad.loaded.problems[0]!.line! > 1)
  assert.equal(bad.registry.island('counter'), undefined)
})

test('a .json without its .js is a located problem at the .json', async () => {
  const dir = await withIsland(null)
  const p = await openProject(dir)
  const hit = p.loaded.problems.filter(x => x.file === 'islands/counter.json')
  assert.equal(hit.length, 1, JSON.stringify(p.loaded.problems))
  assert.equal(hit[0]!.line, 1)
  assert.match(hit[0]!.message, /islands\/counter\.js/)
  assert.equal(p.registry.island('counter'), undefined)
})

test('a .js without its .json is a located problem at the .js', async () => {
  const dir = await withIsland(JS, null)
  const p = await openProject(dir)
  const hit = p.loaded.problems.filter(x => x.file === 'islands/counter.js')
  assert.equal(hit.length, 1, JSON.stringify(p.loaded.problems))
  assert.match(hit[0]!.message, /islands\/counter\.json/)
})

test('a syntax error in the .js is not judged at load, and the module is never run', async () => {
  const marker = join(await copyFixture('site-basic'), 'ran')
  const dir = await withIsland(
    `import('node:fs').then(f => f.writeFileSync(${JSON.stringify(marker)}, 'x'))\nexport default function ((((`,
  )
  const p = await openProject(dir)
  assert.deepEqual(p.loaded.problems, [])
  assert.ok(p.registry.island('counter'))
  await assert.rejects(readFile(marker))
})

test('an island that imports by a bare name is a located problem; a bundled one, and one that only writes such a line, are not', async () => {
  const said = async (js: string) =>
    (await openProject(await withIsland(js))).loaded.problems.map(p => [
      (p as { file?: string }).file,
      p.message,
    ])
  for (const js of [
    `import { mountSurface } from '@culmjs/surface/mount'\nexport default el => mountSurface(el, {})`,
    `export { default } from 'lit'`,
    `export default async el => { const { html } = await import('lit'); el.textContent = html }`,
    `import { readFileSync } from 'node:fs'\nexport default el => readFileSync(el.id)`,
  ]) {
    const out = await said(js)
    assert.equal(out.length, 1, JSON.stringify([js, out]))
    assert.equal(out[0]![0], 'islands/counter.js')
    assert.match(
      out[0]![1]!,
      /imports "(@culmjs\/surface\/mount|lit|node:fs)" by name/,
    )
  }
  for (const js of [
    JS,
    `// import x from 'lit'\nexport default el => { el.textContent = "import x from 'lit'" }`,
    `export default async el => { await import('/other.js'); el.textContent = '' }`,
    `export default async (el, s) => { await import(s.label) }`,
    // the island goes on without it
    `export default async el => { try { await import('lit') } catch {} el.textContent = '' }`,
    `import 'https://cdn.example/x.js'\nimport './y.js'\nexport default el => {}`,
  ])
    assert.deepEqual(await said(js), [], js)
})

test('an island with a require() it guards builds with a warning; one it runs first thing is refused', async () => {
  const load = async (js: string) => {
    const { loaded } = await openProject(await withIsland(js))
    return [loaded.problems, checkNotices(loaded)].map(x =>
      x.map(p => p.message),
    )
  }
  const use = 'export default el => { el.textContent = String(q) }'
  for (const js of [
    `const q = {};\n(function (g, f) { typeof exports === 'object' && typeof module !== 'undefined' ? f(require('jquery')) : f(g.jQuery) })(globalThis, () => {})\n${use}`,
    `const q = typeof require === 'function' ? require('jquery') : globalThis.crypto\n${use}`,
    `let q\nif (typeof require === 'function')\nq = require('jquery')\n${use}`,
    `let q\nif (globalThis.process) q = require('jquery')\n${use}`,
    `function q() {\nreturn require('jquery')\n}\n${use}`,
    `const q = globalThis.process && require('jquery')\n${use}`,
    `const { q = require('jquery') } = globalThis\n${use}`,
    `globalThis.process && setTimeout(() => {\n}, require('jquery'))\nconst q = 1\n${use}`,
    `globalThis.require ??= () => 1\nconst q = require('jquery')\n${use}`,
  ]) {
    const [problems, notices] = await load(js)
    assert.deepEqual(problems, [], js)
    assert.equal(notices!.length, 1, js)
    assert.match(notices![0]!, /may call require\("jquery"\)/)
  }
  for (const js of [
    `const q = require('jquery')\n${use}`,
    `require('jquery');const q = 1\n${use}`,
    `export default require('jquery')`,
    `export const q = require('jquery')\n${use}`,
    `const p = 1, q = require('jquery')\n${use}`,
    `let q\nq = require('jquery')\n${use}`,
    `const q = String(require('jquery'))\n${use}`,
    `const { q = 1 } = require('jquery')\n${use}`,
    // words about a guard are none
    `// a require? yes: typeof require\n/*! we require: jquery */\nconst q = require('jquery')\n${use}`,
    `const p = 'typeof require, require: it'\nconst q = require('jquery')\n${use}`,
    // a guarded one does not hide an import that fails
    `import z from 'jquery'\nconst q = typeof require === 'function' ? require('fs') : z\n${use}`,
  ]) {
    const [problems, notices] = await load(js)
    assert.match(problems!.join(), /imports "jquery" by name/, js)
    assert.deepEqual(notices, [], js)
  }
})

test('the warning of a require() names every module, once', async () => {
  const { loaded } = await openProject(
    await withIsland(
      `(function (f) { typeof exports === 'object' ? f(require('jquery'), require('jquery')) : f() })(() => {})\nconst l = require('lit')\nexport default el => { el.textContent = l }`,
    ),
  )
  assert.deepEqual(loaded.problems, [])
  assert.match(
    checkNotices(loaded)
      .map(n => n.message)
      .join(),
    /may call require\("jquery"\), require\("lit"\), which/,
  )
})

test('a descriptor that is wrong is a located problem at its field, and the island is not registered', async () => {
  const bad = async (descriptor: unknown, at: RegExp) => {
    const p = await openProject(await withIsland(JS, descriptor))
    const hit = p.loaded.problems.filter(x => x.file === 'islands/counter.json')
    assert.ok(hit.length >= 1, JSON.stringify(p.loaded.problems))
    assert.match(hit.map(x => x.message).join(' '), at)
    assert.ok(hit[0]!.line! >= 1)
    assert.equal(p.registry.island('counter'), undefined)
    return hit
  }
  await bad({ ...DESCRIPTOR, size: {} }, /size/)
  await bad({ ...DESCRIPTOR, load: 'sometime' }, /loads/)
  await bad('{ "budget": ', /JSON/)
  const over = await bad({ ...DESCRIPTOR, budget: 25_000 }, /budget/)
  assert.equal(over[0]!.code, 'RESOURCE_LIMIT_EXCEEDED')
  assert.equal(over[0]!.measured, 25_000)
  assert.equal(over[0]!.limit, 20_000)
  const big = await bad({ ...DESCRIPTOR, budget: 10 }, /module/)
  assert.equal(big[0]!.measured, Buffer.byteLength(MIN))
  await bad({ ...DESCRIPTOR, name: 'other' }, /name/)
})

test('a file name that is not an island name is a located problem', async () => {
  const dir = await withIsland(JS, DESCRIPTOR, 'Bad_Name')
  const p = await openProject(dir)
  assert.ok(
    p.loaded.problems.some(
      x =>
        x.file === 'islands/Bad_Name.js' || x.file === 'islands/Bad_Name.json',
    ),
    JSON.stringify(p.loaded.problems),
  )
})

test('islands is a source folder: an output folder may not be it or lie in it, for build and for the project file', async () => {
  assert.ok(SOURCES.includes('islands'))
  assert.ok(RESERVED.test('islands'))
  assert.ok(RESERVED.test('islands/out'))
  const dir = await withIsland()
  const r = await buildSite(await openProject(dir), join(dir, 'islands/dist'))
  assert.equal(r.ok, false)
  assert.match(JSON.stringify(!r.ok && r.problems), /source folders/)
})

test('a page uses the island: it validates against the loaded registry and builds with the module as a file', async () => {
  const dir = await withIsland()
  await useOnAbout(dir)
  const p = await openProject(dir)
  assert.deepEqual(p.loaded.problems, [])
  const r = await buildSite(p)
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const entry = r.manifest.scripts.find(s => s.name === 'islands/counter')
  assert.ok(entry)
  assert.deepEqual(entry.pages, ['about'])
  assert.equal(entry.bytes, Buffer.byteLength(MIN))
  const file = r.files.find(f =>
    /^_culm\/islands\/counter\.[0-9a-f]{8}\.js$/.test(f),
  )
  assert.ok(file, r.files.join())
  assert.equal(file, `_culm/islands/counter.${sha(MIN).slice(0, 8)}.js`)
  assert.equal(await readFile(join(r.out, file), 'utf8'), MIN)
  assert.ok(r.files.includes('_culm/islands.js'))
})

test('identity_follows_the_module through buildSite: a byte of the module is another build, and the island files are passed with their hashes', async () => {
  const dir = await withIsland()
  await useOnAbout(dir)
  const first = await buildSite(await openProject(dir), join(dir, 'o1'))
  assert.ok(first.ok)
  const again = await buildSite(await openProject(dir), join(dir, 'o2'))
  assert.ok(again.ok)
  assert.equal(again.manifest.build, first.manifest.build)
  const project = await openProject(dir)
  // the same inputs by hand: the project's islands/*.js and their hashes are in the list, as fonts and assets are
  assert.equal(
    first.manifest.build,
    await buildIdentity(
      project.loaded.doc!,
      project.loaded.data,
      project.registry,
      [{ path: 'islands/counter.js', sha256: sha(JS) }],
    ),
  )
  await writeFile(join(dir, 'islands/counter.js'), JS.replace('label', 'name'))
  const changed = await buildSite(await openProject(dir), join(dir, 'o3'))
  assert.ok(changed.ok)
  assert.notEqual(changed.manifest.build, first.manifest.build)
})

const islandFiles = async (dir: string) =>
  Object.fromEntries(
    Object.entries(await files(dir)).filter(([f]) => f.startsWith('islands/')),
  )
/** Every file of `.culm/` (revision records, journals): none may name a file of islands/. */
const culmNames = async (dir: string) => {
  const out: string[] = []
  for (const f of await readdir(join(dir, '.culm'), { recursive: true }))
    try {
      const t = await readFile(join(dir, '.culm', f), 'utf8')
      if (t.includes('islands/')) out.push(f)
    } catch {
      // a folder
    }
  return out
}

test('no operation reaches islands/: a batch of every kind of change, then a restore to the start, leave the files of islands/ byte for byte as the person has them', async () => {
  const dir = await withIsland()
  await useOnAbout(dir)
  const { call } = await serve(dir)
  const first = await islandFiles(dir)
  assert.deepEqual(Object.keys(first), [
    'islands/counter.js',
    'islands/counter.json',
  ])
  const start = (await call('describe')).json.revision
  const apply = async (key: string, ops: unknown[]) => {
    const r = await call('apply', {
      baseRevision: (await call('describe')).json.revision,
      key,
      ops,
    })
    assert.equal(r.error, false, JSON.stringify(r.json))
    return r.json
  }
  await apply('rename', [{ op: 'setSite', name: 'Renamed' }])
  // the person edits the module by hand between two revisions
  const mine = JS.replace('label', 'name') + '// by hand\n'
  await writeFile(join(dir, 'islands/counter.js'), mine)
  await apply('page', [
    {
      op: 'addPage',
      title: 'Third',
      slug: '/third',
      page: 'third',
      inMenu: false,
    },
  ])
  // the island node itself, its page and the page that holds it are changed and removed
  await apply('island', [{ op: 'remove', tree: { page: 'about' }, id: 'isl' }])
  await apply('gone', [{ op: 'removePage', page: 'third' }])
  const now = await islandFiles(dir)
  assert.deepEqual(now, { ...first, 'islands/counter.js': mine })
  assert.deepEqual(await culmNames(dir), [])
  const back = await call('restore', {
    to: start,
    baseRevision: (await call('describe')).json.revision,
    key: 'back',
  })
  assert.equal(back.error, false, JSON.stringify(back.json))
  assert.deepEqual(await islandFiles(dir), now)
  assert.deepEqual(await culmNames(dir), [])
  // a restore brought the island node back, and the build finds the module the person has
  const project = await openProject(dir)
  assert.deepEqual(project.loaded.problems, [])
  assert.equal(project.registry.island('counter')?.module, minifyModule(mine))
})

test('fileEdits of any change to the document names only pages, pieces and site.json, never a file of islands/', async () => {
  const dir = await withIsland()
  await useOnAbout(dir)
  const project = await openProject(dir)
  const doc = project.loaded.doc!
  const changed = structuredClone(doc)
  changed.name = 'Other'
  changed.pages = changed.pages.slice(1)
  changed.pages[0]!.root.children = []
  const edits = fileEdits(doc, changed, project.loaded, project.registry)
  const named = [...Object.keys(edits.write), ...edits.remove]
  assert.ok(named.length > 0)
  assert.deepEqual(
    named.filter(f => f.startsWith('islands')),
    [],
  )
  assert.ok(
    named.every(f => /^(site\.json|pages\/|pieces\/)/.test(f)),
    named.join(),
  )
})

test('a symlink inside islands/ pointing to another project file is refused consistently by openProject', async () => {
  const dir = await withIsland(null, DESCRIPTOR, 'leak')
  await symlink(join(dir, 'site.json'), join(dir, 'islands/leak.js'))
  const p = await openProject(dir)
  assert.equal(p.registry.island('leak'), undefined)
  assert.ok(
    p.loaded.problems.some(
      x => x.file === 'islands/leak.js' && x.code === 'POLICY_VIOLATION',
    ),
    JSON.stringify(p.loaded.problems),
  )
})

test('a module is held minified: fewer bytes, the budget and the page count the minified text, and a syntax error loads unchanged', async () => {
  const raw =
    '// a long comment about the counter\n'.repeat(20) +
    '\nexport default function mountTheCounter(element, settings) {\n  const theLabelText = settings.label\n  element.textContent = theLabelText\n}\n' +
    '/* more words */\n'.repeat(40)
  assert.ok(Buffer.byteLength(raw) > 1200)
  const dir = await withIsland(raw)
  await useOnAbout(dir)
  const p = await openProject(dir)
  assert.deepEqual(p.loaded.problems, [])
  const mod = p.registry.island('counter')!.module
  assert.equal(mod, minifyModule(raw))
  assert.ok(Buffer.byteLength(mod) < Buffer.byteLength(raw) / 2)
  const r = await buildSite(p)
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.equal(
    r.manifest.scripts.find(s => s.name === 'islands/counter')!.bytes,
    Buffer.byteLength(mod),
  )
  // the build identity is of the source file, as ever
  const bad = 'export default function ( {\n'
  const q = await openProject(await withIsland(bad))
  assert.deepEqual(q.loaded.problems, [])
  assert.equal(q.registry.island('counter')!.module, bad)
})

test('a framed module whose strings fold into export-shaped text still hands the frame its own default export', async () => {
  const dir = await withIsland(
    "export default function mount(el) {\n  el.textContent = 'export' + '{fake as default}'\n}\n",
  )
  await useOnAbout(dir)
  const about = join(dir, 'pages/about.json')
  await writeFile(
    about,
    (await readFile(about, 'utf8')).replace(
      '"island": "counter",',
      '"island": "counter", "run": "framed",',
    ),
  )
  const r = await buildSite(await openProject(dir))
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const html = await readFile(join(dir, 'dist/about/index.html'), 'utf8')
  assert.match(html, /export\{fake as default\}/)
  assert.match(html, /var __m = \w+;/)
})

/** `@culmjs/surface` as npm leaves it in the project. */
const install = async (dir: string) => {
  await mkdir(join(dir, 'node_modules/@culmjs'), { recursive: true })
  await symlink(
    join(import.meta.dirname, '../../../surface'),
    join(dir, 'node_modules/@culmjs/surface'),
  )
}
const SURFACE = {
  module: '@culmjs/surface/page',
  sources: ['practice'],
  size: { h: 370 },
  load: 'visible',
  settings: [{ key: 'failed', label: 'Words', type: 'text' }],
}

test('a descriptor that names the module of @culmjs/surface is an island with no .js, and its bytes are an input of the build', async () => {
  const dir = await withIsland(null, SURFACE, 'practice')
  await install(dir)
  const p = await openProject(dir)
  assert.deepEqual(p.loaded.problems, [])
  const isl = p.registry.island('practice')!
  assert.equal(isl.surface, true)
  assert.equal(isl.keep, true)
  assert.ok(isl.module.length > 20_000 && isl.module.length <= BUDGETS.surface)
  const hashes = await islandHashes(dir, p.registry)
  assert.deepEqual(hashes, [
    { path: '@culmjs/surface/page', sha256: sha(isl.module) },
  ])
})

const ACTS = [
  { name: 'practice', description: 'Now', class: 'send', changes: true },
]

test('a surface may offer one act, for what it can do now: its script is held to its ceiling and is an input of the build', async () => {
  const load = async (acts?: unknown) => {
    const dir = await withIsland(null, {
      ...SURFACE,
      ...(acts ? { acts } : {}),
    })
    await install(dir)
    return { dir, p: await openProject(dir) }
  }
  const { dir, p } = await load(ACTS)
  assert.deepEqual(p.loaded.problems, [])
  const isl = p.registry.island('counter')!
  assert.match(isl.tools!, /culm:surface/)
  assert.doesNotMatch(isl.tools!, /Generated/)
  assert.ok(Buffer.byteLength(isl.tools!) <= BUDGETS.surfaceTools)
  assert.deepEqual(await islandHashes(dir, p.registry), [
    { path: '@culmjs/surface/page', sha256: sha(isl.module) },
    { path: '@culmjs/surface/page-tools', sha256: sha(isl.tools!) },
  ])
  assert.equal((await load()).p.registry.island('counter')!.tools, undefined)

  for (const acts of [
    [],
    [...ACTS, { name: 'b', description: 'B', class: 'send' }],
    [{ ...ACTS[0], changes: undefined }],
    [{ ...ACTS[0], class: 'read' }],
    [{ ...ACTS[0], class: 'page' }],
    [null],
    {},
  ])
    assert.deepEqual(
      (await load(acts)).p.loaded.problems.map(x => x.message),
      [
        '"@culmjs/surface/page" has one act, with "changes": true and "class": "send": it stands for what the surface offers now.',
      ],
      JSON.stringify(acts),
    )
})

test('an older @culmjs/surface, which has no script for the tools, is named', async () => {
  const dir = await withIsland(null, { ...SURFACE, acts: ACTS })
  const at = join(dir, 'node_modules/@culmjs/surface')
  await mkdir(at, { recursive: true })
  await writeFile(
    join(at, 'package.json'),
    JSON.stringify({ exports: { './page': './page.js' } }),
  )
  await writeFile(join(at, 'page.js'), 'export default () => {}')
  assert.deepEqual(
    (await openProject(dir)).loaded.problems.map(x => x.message),
    ['Its acts need the @culmjs/surface of the same version as Culm.'],
  )
})

test('each wrong descriptor of a surface says what to do', async () => {
  for (const [descriptor, js, message] of [
    [
      { ...SURFACE, module: 'https://x.test/a.js' },
      null,
      'The only module an island can name is "@culmjs/surface/page". Or put the module in islands/counter.js.',
    ],
    [
      { ...SURFACE, module: ['@culmjs/surface/page'] },
      null,
      'The only module an island can name is "@culmjs/surface/page". Or put the module in islands/counter.js.',
    ],
    [
      SURFACE,
      JS,
      'islands/counter.json names a module and islands/counter.js is one. Keep one.',
    ],
    [
      { ...SURFACE, sources: undefined },
      null,
      '"@culmjs/surface/page" needs one live source in sources.',
    ],
    [
      { ...SURFACE, sources: ['a', 'b'] },
      null,
      '"@culmjs/surface/page" needs one live source in sources.',
    ],
    [
      { ...SURFACE, budget: 40_000 },
      null,
      'An island with the module "@culmjs/surface/page" has no budget.',
    ],
    [
      { ...SURFACE, surface: true },
      null,
      `An island file has no "surface"; its name is the file's, and its module is islands/counter.js.`,
    ],
  ] as const) {
    const dir = await withIsland(js, descriptor)
    await install(dir)
    const p = await openProject(dir)
    assert.deepEqual(
      p.loaded.problems.map(x => [x.file, x.message]),
      [['islands/counter.json', message]],
    )
    assert.equal(p.registry.island('counter'), undefined)
  }
  // an ordinary island cannot take the other's line of bytes
  const own = await openProject(
    await withIsland(JS, { ...DESCRIPTOR, surface: true }),
  )
  assert.match(own.loaded.problems[0]!.message, /has no "surface"/)
  const none = await openProject(await withIsland(null, SURFACE))
  assert.deepEqual(
    none.loaded.problems.map(x => x.message),
    [
      '"@culmjs/surface/page" is not installed. Run npm install @culmjs/surface@beta.',
    ],
  )
})

test('culm build and culm check name the bytes of the surface script, apart from the app scripts', async () => {
  const said = async (dir: string, command: string) => {
    let out = ''
    let err = ''
    const code = await main([command], {
      cwd: dir,
      out: s => void (out += s),
      err: s => void (err += s),
      measure: (async () => ({
        findings: [],
        measured: [],
        incomplete: [],
      })) as never,
    })
    assert.equal(code, 0, err)
    return out.split('\n').filter(l => l.startsWith('surface script'))
  }
  const dir = await withIsland(null, SURFACE)
  await install(dir)
  const site = join(dir, 'site.json')
  await writeFile(
    site,
    (await readFile(site, 'utf8')).replace(
      '"pages"',
      `"backends": [{ "name": "api", "url": "https://api.example.com" }],
      "liveSources": [{ "name": "practice", "backend": "api", "path": "/practice", "method": "POST" }], "pages"`,
    ),
  )
  // no page has a surface yet
  assert.deepEqual(await said(dir, 'build'), [])
  await useOnAbout(dir)
  await writeFile(
    join(dir, 'pages/about.json'),
    (await readFile(join(dir, 'pages/about.json'), 'utf8')).replace(
      '"settings": { "label": "Hi" }',
      '"settings": {}',
    ),
  )
  const { module } = (await openProject(dir)).registry.island('counter')!
  const line = `surface script: ${Buffer.byteLength(module)} of ${BUDGETS.surface} bytes, apart from appScripts, on 1 page`
  assert.deepEqual(await said(dir, 'build'), [line])
  assert.deepEqual(await said(dir, 'check'), [line])
  // and the script of its page tools, where a page has it
  assert.equal(
    surfaceText({
      bytes: 1,
      limit: 2,
      pages: ['a'],
      tools: { bytes: 3, limit: 4 },
    }),
    'surface script: 1 of 2 bytes, apart from appScripts, on 1 page\nscript of its page tools: 3 of 4 bytes, apart from appScripts\n',
  )
})
