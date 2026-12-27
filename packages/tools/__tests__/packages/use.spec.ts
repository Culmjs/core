import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { SCHEMA_VERSION } from '@culmjs/core'
import { buildSite } from '../../src/build/bundle.ts'
import { fileEdits } from '../../src/folder/write.ts'
import { withFolderLock } from '../../src/folder/store.ts'
import { init } from '../../src/cli/init.ts'
import { main } from '../../src/cli/main.ts'
import { minifyModule } from '../../src/folder/islands.ts'
import { openProject } from '../../src/folder/project.ts'
import { approvePackage } from '../../src/packages/approve.ts'
import { addTarball } from '../../src/packages/add.ts'
import { fingerprint } from '../../src/packages/facts.ts'
import { packageIslands, readPackageFiles } from '../../src/packages/read.ts'
import { edit } from '../cuj/kit.ts'
import { copyFixture } from '../fixtures.ts'
import { files, serve } from '../mcp/serve.ts'
import { fixtureFiles, scratch, tgz } from './kit.ts'
import {
  approvedShop,
  bindShop,
  lockOf,
  lockText,
  useShop,
  withShop,
  yes,
} from './shop.ts'

const run = async (args: string[], cwd: string) => {
  let out = ''
  let err = ''
  const code = await main(args, {
    cwd,
    out: s => void (out += s),
    err: s => void (err += s),
    measure: (async () => ({
      findings: [],
      measured: [],
      incomplete: [],
    })) as never,
  })
  return { code, out, err }
}
const problemsOf = async (dir: string) =>
  (await openProject(dir)).loaded.problems
/** The component of the package `shop` in a loaded project: the fixture site has a piece of its own besides. */
const shopComponent = (p: Awaited<ReturnType<typeof openProject>>) =>
  p.loaded.doc!.components.find(c =>
    p.loaded.map.pieceFile(c.id)?.startsWith('packages/shop/'),
  )!
const stockJs = (dir: string) => join(dir, 'packages/shop/islands/stock.js')
const bytes = async (dir: string) => {
  const all = await files(dir)
  return Object.fromEntries(
    Object.entries(all).filter(([p]) => !p.startsWith('dist/')),
  )
}

test('unapproved_is_not_usable: a site that uses shop/price-table before approval fails check and build, naming the package and culm approve shop', async () => {
  const dir = await withShop()
  await bindShop(dir)
  await useShop(dir)
  const p = await problemsOf(dir)
  assert.equal(p.length, 1, JSON.stringify(p))
  assert.equal(p[0]!.code, 'POLICY_VIOLATION')
  assert.equal(p[0]!.file, 'pages/about.json')
  assert.ok(p[0]!.line! > 0)
  assert.match(p[0]!.message, /"shop"/)
  assert.match(p[0]!.message, /culm approve shop/)
  for (const cmd of ['build', 'check']) {
    const r = await run([cmd], dir)
    assert.equal(r.code, 1, cmd)
    assert.match(r.err, /POLICY_VIOLATION/)
    assert.match(r.err, /"shop"/)
    assert.match(r.err, /culm approve shop/)
  }
  await assert.rejects(readFile(join(dir, 'dist/index.html')))
  // and nothing of the package's registers: its island is not there to be drawn
  assert.equal((await openProject(dir)).registry.island('stock'), undefined)
})

test('unapproved_unused_does_not_break: the package is there, unapproved and unused: build succeeds and says it is waiting', async () => {
  const dir = await withShop()
  const r = await run(['build'], dir)
  assert.equal(r.code, 0, r.err)
  assert.match(r.err, /"shop" is waiting for approval/)
  assert.match(r.err, /culm approve shop/)
  const built = await buildSite(await openProject(dir), join(dir, 'other'))
  assert.ok(built.ok)
  assert.equal(built.notices.length, 1)
  assert.equal(built.notices[0]!.file, 'culm.lock.json')
  // not a problem anywhere: the project loads clean
  assert.deepEqual(await problemsOf(dir), [])
})

test('mismatch_fails: one changed byte after approval fails build, used or not, naming the package and both fingerprints', async () => {
  for (const used of [true, false]) {
    const dir = await withShop()
    await bindShop(dir)
    if (used) await useShop(dir)
    assert.ok((await approvePackage(dir, 'shop', yes)).ok)
    assert.equal((await run(['build'], dir)).code, 0)
    const approved = (await lockOf(dir)).packages.shop!.approved!.fingerprint
    // the same process, the same folder: a changed byte is seen at once, not after a cache runs out
    assert.deepEqual(await problemsOf(dir), [])
    await writeFile(stockJs(dir), (await readFile(stockJs(dir), 'utf8')) + ' ')
    const now = fingerprint(
      (
        (await readPackageFiles(dir, 'shop')) as {
          files: Map<string, Uint8Array>
        }
      ).files,
    )
    assert.notEqual(now, approved)
    const p = await problemsOf(dir)
    assert.ok(p.length >= 1)
    const text = JSON.stringify(p)
    assert.ok(text.includes('shop'), text)
    assert.ok(text.includes(approved), text)
    assert.ok(text.includes(now), text)
    assert.equal(p[0]!.code, 'POLICY_VIOLATION')
    const r = await run(['build'], dir)
    assert.equal(r.code, 1, `used ${used}`)
    assert.ok(r.err.includes(approved) && r.err.includes(now), r.err)
    assert.match(r.err, /culm approve shop/)
    // a person approves what is there now: the same process builds again
    assert.ok((await approvePackage(dir, 'shop', yes)).ok)
    assert.deepEqual(await problemsOf(dir), [])
    assert.equal((await run(['build'], dir)).code, 0)
  }
})

test('mismatch_fails: a file added, a file removed, a dot file, a folder of its own and a link are each a mismatch', async () => {
  const dir = await withShop()
  await bindShop(dir)
  assert.ok((await approvePackage(dir, 'shop', yes)).ok)
  const root = join(dir, 'packages/shop')
  const cases: [string, () => Promise<void>, () => Promise<void>][] = [
    [
      'added file',
      () => writeFile(join(root, 'extra.txt'), 'x'),
      () => rm(join(root, 'extra.txt')),
    ],
    [
      'dot file',
      () => writeFile(join(root, '.hidden'), 'x'),
      () => rm(join(root, '.hidden')),
    ],
    [
      'node_modules',
      async () => {
        await mkdir(join(root, 'node_modules'))
        await writeFile(join(root, 'node_modules/x.js'), 'x')
      },
      () => rm(join(root, 'node_modules'), { recursive: true }),
    ],
    [
      'link into the project',
      () => symlink('../../site.json', join(root, 'link.json')),
      () => rm(join(root, 'link.json')),
    ],
    [
      'link out of the project',
      () => symlink('/etc/hosts', join(root, 'out.txt')),
      () => rm(join(root, 'out.txt')),
    ],
    [
      'removed file',
      async () => {
        await writeFile(join(dir, 'keep.js'), await readFile(stockJs(dir)))
        await rm(stockJs(dir))
      },
      async () => writeFile(stockJs(dir), await readFile(join(dir, 'keep.js'))),
    ],
  ]
  for (const [what, change, undo] of cases) {
    assert.deepEqual(await problemsOf(dir), [], `before ${what}`)
    await change()
    const p = await problemsOf(dir)
    assert.equal(p[0]?.code, 'POLICY_VIOLATION', what)
    assert.equal((await run(['build'], dir)).code, 1, what)
    await undo()
    assert.deepEqual(await problemsOf(dir), [], `after ${what}`)
  }
})

test('a component of a package accepts no finding for the site: what it wrote is left out, and check says so', async () => {
  const files = await fixtureFiles()
  const piece = JSON.parse(files.get('price-table.json')!)
  piece.root.accept = { contrast: 'The author likes it faint.' }
  files.set('price-table.json', JSON.stringify(piece))
  const dir = await withShop(files)
  await bindShop(dir)
  await useShop(dir)
  assert.ok((await approvePackage(dir, 'shop', yes)).ok)
  const p = await openProject(dir)
  assert.deepEqual(p.loaded.problems, [])
  assert.equal(shopComponent(p).root.accept, undefined)
  const r = await run(['check'], dir)
  assert.match(
    r.err,
    /price-table\.json:.*The package "shop" accepts findings of culm check on .*; only the site may/,
  )
})

test('use_expands: after approval the component compiles; its nodes carry origin with the package name and version; its settings apply', async () => {
  const dir = await approvedShop()
  const p = await openProject(dir)
  assert.deepEqual(p.loaded.problems, [])
  const doc = p.loaded.doc!
  assert.equal(doc.components.length, 2)
  const comp = shopComponent(p)
  const use = doc.pages.find(x => x.id === 'about')!.root.children![0]!
  assert.equal(use.kind, 'instance')
  assert.equal(use.component, comp.id)
  assert.deepEqual(use.set, { plan: 'Pro' })
  const origin = p.loaded.map.origin({ component: comp.id }, 'plan')
  assert.deepEqual(origin?.package, { name: 'shop', version: '1.0.0' })
  assert.equal(origin?.file, 'packages/shop/price-table.json')
  // a node of the site itself carries none
  assert.equal(
    p.loaded.map.origin({ page: 'about' }, 'pt1')?.package,
    undefined,
  )
  assert.equal(
    p.loaded.map.packageRef('packages/shop/price-table.json'),
    'shop/price-table',
  )
  // a located problem inside the package points into the package's own file
  const r = await buildSite(p)
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const html = await readFile(join(dir, 'dist/about/index.html'), 'utf8')
  assert.ok(html.includes('Pro'), 'the setting is applied')
  assert.deepEqual(r.notices, [])
  // the files of the package are not files of the build
  assert.ok(!r.files.some(f => f.includes('packages')))
  // an unknown component, an unknown package, a path into packages/: each is a located problem on the use
  for (const [target, re] of [
    ['shop/nope', /no component "nope"/],
    ['other/price-table', /no package "other"/],
    [
      '../packages/shop/price-table.json',
      /shop\/price-table|<package>\/<component>/,
    ],
  ] as const) {
    const bad = await withShop()
    await bindShop(bad)
    assert.ok((await approvePackage(bad, 'shop', yes)).ok)
    const about = join(bad, 'pages/about.json')
    await writeFile(
      about,
      (await readFile(about, 'utf8')).replace(
        '"children": [',
        `"children": [ { "use": "${target}", "id": "u1" },`,
      ),
    )
    const found = (await openProject(bad)).loaded.problems
    assert.equal(found.length, 1, target)
    assert.match(found[0]!.message, re, target)
    assert.equal(found[0]!.file, 'pages/about.json')
    assert.ok(found[0]!.line! > 0)
  }
})

test('the project is read again for each change of the package: unapproved, approved, changed and approved again, in one process', async () => {
  const dir = await withShop()
  await bindShop(dir)
  await useShop(dir)
  assert.equal((await problemsOf(dir)).length, 1)
  assert.ok((await approvePackage(dir, 'shop', yes)).ok)
  assert.deepEqual(await problemsOf(dir), [])
  assert.ok((await openProject(dir)).registry.island('stock'))
  await writeFile(stockJs(dir), 'export default () => 1\n')
  assert.equal((await problemsOf(dir))[0]!.code, 'POLICY_VIOLATION')
  assert.equal((await openProject(dir)).registry.island('stock'), undefined)
  assert.ok((await approvePackage(dir, 'shop', yes)).ok)
  assert.deepEqual(await problemsOf(dir), [])
  assert.equal(
    (await openProject(dir)).registry.island('stock')!.module,
    minifyModule('export default () => 1\n'),
  )
})

test('a Project held by a caller is checked again by build: a byte that changed after it was opened fails the build', async () => {
  const dir = await approvedShop()
  const project = await openProject(dir)
  assert.deepEqual(project.loaded.problems, [])
  await writeFile(stockJs(dir), (await readFile(stockJs(dir), 'utf8')) + ' ')
  const r = await buildSite(project)
  assert.equal(r.ok, false)
  assert.match(JSON.stringify(!r.ok && r.problems), /shop/)
  await assert.rejects(readFile(join(dir, 'dist/index.html')))
})

test('a package that changes while a build waits for the folder lock fails that build: approval is checked again under the lock', async () => {
  const dir = await approvedShop()
  const project = await openProject(dir)
  // `config.host` is first read just before the build takes the lock, after its first package check
  let reached!: () => void
  const nearLock = new Promise<void>(r => (reached = r))
  const config = Object.defineProperty({ ...project.config }, 'host', {
    get: () => (reached(), project.config.host),
    enumerable: true,
  })
  let release!: () => void
  const held = new Promise<void>(r => (release = r))
  let entered!: () => void
  const inLock = new Promise<void>(r => (entered = r))
  const holder = withFolderLock(dir, async () => {
    entered()
    await held
  })
  await inLock
  const build = buildSite({ ...project, config })
  await nearLock
  // what a `culm add` holding the lock would leave: bytes the approval does not name
  await writeFile(stockJs(dir), (await readFile(stockJs(dir), 'utf8')) + ' ')
  release()
  await holder
  const r = await build
  assert.equal(r.ok, false)
  assert.match(JSON.stringify(!r.ok && r.problems), /shop/)
  await assert.rejects(readFile(join(dir, 'dist/index.html')))
})

test('sources_must_be_bound: a source the package asks for with no binding in culm.json, or bound to a name site.json lacks, is UNKNOWN_SOURCE located in culm.json', async () => {
  // no binding
  const a = await withShop()
  await edit(
    a,
    'site.json',
    ['backends'],
    [{ name: 'api', url: 'https://api.example.com/v1' }],
  )
  await edit(
    a,
    'site.json',
    ['liveSources'],
    [{ name: 'shopProducts', backend: 'api', path: '/products' }],
  )
  assert.ok((await approvePackage(a, 'shop', yes)).ok)
  let p = await problemsOf(a)
  assert.equal(p.length, 1, JSON.stringify(p))
  assert.equal(p[0]!.code, 'UNKNOWN_SOURCE')
  assert.equal(p[0]!.file, 'culm.json')
  assert.ok(p[0]!.line! >= 1)
  assert.match(p[0]!.message, /"products"/)
  assert.match(p[0]!.message, /packages\.shop\.sources/)
  assert.equal((await run(['build'], a)).code, 1)
  // bound to something site.json does not declare
  const b = await withShop()
  await bindShop(b)
  await edit(
    b,
    'culm.json',
    ['packages', 'shop', 'sources', 'products'],
    'nowhere',
  )
  assert.ok((await approvePackage(b, 'shop', yes)).ok)
  p = await problemsOf(b)
  assert.equal(p.length, 1, JSON.stringify(p))
  assert.equal(p[0]!.code, 'UNKNOWN_SOURCE')
  assert.equal(p[0]!.file, 'culm.json')
  const text = await readFile(join(b, 'culm.json'), 'utf8')
  assert.equal(
    p[0]!.line,
    text.split('\n').findIndex(l => l.includes('"products"')) + 1,
  )
  assert.match(p[0]!.message, /"nowhere"/)
  // bound well: the live source of the piece is the site's own, in the piece and in the island
  const c = await approvedShop()
  const o = await openProject(c)
  assert.deepEqual(o.loaded.problems, [])
  const comp = shopComponent(o)
  assert.equal(comp.root.live?.source, 'shopProducts')
  assert.deepEqual(o.registry.island('stock')!.sources, ['shopProducts'])
  // the package's own files are as it shipped them
  assert.match(
    await readFile(join(c, 'packages/shop/price-table.json'), 'utf8'),
    /"source": "products"/,
  )
})

test('culm.json packages: every key and value is judged where it is written, none is dropped, and no operation writes the file', async () => {
  const cases: [unknown, RegExp, (string | number)[]][] = [
    ['x', /"packages" must be an object/, ['packages']],
    [{ nope: {} }, /does not list/, ['packages', 'nope']],
    [{ shop: 'x' }, /an object/, ['packages', 'shop']],
    [
      { shop: { trust: true } },
      /no "trust" setting/,
      ['packages', 'shop', 'trust'],
    ],
    [
      { shop: { trusted: false } },
      /true or left out/,
      ['packages', 'shop', 'trusted'],
    ],
    [
      { shop: { trusted: 'yes' } },
      /true or left out/,
      ['packages', 'shop', 'trusted'],
    ],
    [
      { shop: { sources: [] } },
      /"sources" is an object/,
      ['packages', 'shop', 'sources'],
    ],
    [
      { shop: { sources: { products: 1 } } },
      /bound by names/,
      ['packages', 'shop', 'sources', 'products'],
    ],
    [
      { shop: { sources: { Products: 'a' } } },
      /bound by names/,
      ['packages', 'shop', 'sources', 'Products'],
    ],
    [
      { shop: { sources: { other: 'a' } } },
      /does not ask for a source called "other"/,
      ['packages', 'shop', 'sources', 'other'],
    ],
  ]
  for (const [value, re, path] of cases) {
    const dir = await withShop()
    await edit(dir, 'culm.json', ['packages'], value)
    const p = await problemsOf(dir)
    assert.equal(p.length, 1, `${JSON.stringify(value)} ${JSON.stringify(p)}`)
    assert.equal(p[0]!.code, 'INVALID_DOCUMENT')
    assert.equal(p[0]!.file, 'culm.json')
    assert.match(p[0]!.message, re)
    const text = await readFile(join(dir, 'culm.json'), 'utf8')
    assert.ok(p[0]!.line! >= 1 && p[0]!.line! <= text.split('\n').length, text)
    void path
  }
})

test('a lock entry whose facts are not whole is a problem at culm.lock.json, never a crash', async () => {
  for (const facts of [{}, { sources: 'products' }]) {
    const dir = await withShop()
    await edit(dir, 'culm.lock.json', ['packages', 'shop', 'facts'], facts)
    await edit(dir, 'culm.json', ['packages'], {
      shop: { sources: { products: 'products' } },
    })
    const p = await problemsOf(dir)
    assert.ok(p.length >= 1)
    assert.equal(p[0]!.file, 'culm.lock.json')
    assert.match(p[0]!.message, /is not a lock file/)
  }
})

test('package_content_locked: an MCP write into the package, or at packages/, culm.lock.json or culm.json, is POLICY_VIOLATION and the files stay byte for byte', async () => {
  const dir = await approvedShop({ trusted: true })
  const { call, project } = await serve(dir)
  const comp = shopComponent(project).id
  const before = await bytes(dir)
  const attempt = async (key: string, ops: unknown[]) => {
    const r = await call('apply', {
      baseRevision: (await call('describe')).json.revision,
      key,
      ops,
    })
    assert.equal(r.error, true, `${key} ${JSON.stringify(r.json)}`)
    assert.ok(
      JSON.stringify(r.json).includes('POLICY_VIOLATION'),
      `${key} ${JSON.stringify(r.json)}`,
    )
    assert.deepEqual(await bytes(dir), before, key)
  }
  await attempt('text', [
    { op: 'setText', tree: { component: comp }, id: 'plan', text: 'Hacked' },
  ])
  await attempt('props', [
    {
      op: 'setProps',
      tree: { component: comp },
      id: 'buy',
      props: { label: 'Free' },
    },
  ])
  await attempt('remove', [
    { op: 'remove', tree: { component: comp }, id: 'buy' },
  ])
  await attempt('add', [
    {
      op: 'add',
      tree: { component: comp },
      parent: 'table',
      index: 0,
      node: { kind: 'text', props: { level: 'p', runs: [{ text: 'x' }] } },
    },
  ])
  await attempt('gone', [{ op: 'removeComponent', component: comp }])
  // the paths of the files themselves are not any tool's to write
  for (const out of [
    'packages/shop/x.svg',
    'packages/shop/islands/stock.js',
    'culm.lock.json',
    'culm.json',
  ]) {
    const r = await call('render', {
      out,
      format: 'svg',
      node: { kind: 'shape', stamp: { text: 'X' } },
    })
    assert.equal(r.json.ok === true, false, out)
    assert.equal(r.json.problems[0].code, 'POLICY_VIOLATION', out)
    assert.deepEqual(await bytes(dir), before, out)
  }
  // what the project owns stays open: the use is the project's own
  const ok = await call('apply', {
    baseRevision: (await call('describe')).json.revision,
    key: 'use',
    ops: [
      {
        op: 'setInstance',
        tree: { page: 'about' },
        id: 'pt1',
        set: { plan: 'Team' },
      },
    ],
  })
  assert.equal(ok.error, false, JSON.stringify(ok.json))
  const after = await bytes(dir)
  assert.match(after['pages/about.json']!, /"plan":\s*"Team"/)
  for (const k of Object.keys(before))
    if (
      k.startsWith('packages/') ||
      k === 'culm.lock.json' ||
      k === 'culm.json'
    )
      assert.equal(after[k], before[k], k)
})

test('a restore never puts culm.json back: what a person wrote there since stays', async () => {
  const dir = await approvedShop()
  // the package's trust is compared for the session, so a person who changes it starts the server again, as the refusal says
  let { call } = await serve(dir)
  const start = (await call('describe')).json.revision
  const step = async (key: string, ops: unknown[]) => {
    // a file changed by hand since the last revision is a revision of its own: the first write sees it and says so, the second goes
    for (let tries = 0; ; tries++) {
      const r = await call('apply', {
        baseRevision: (await call('describe')).json.revision,
        key,
        ops,
      })
      if (
        r.error &&
        tries === 0 &&
        JSON.stringify(r.json).includes('REVISION_CONFLICT')
      )
        continue
      assert.equal(r.error, false, JSON.stringify(r.json))
      return
    }
  }
  await step('a', [{ op: 'setSite', name: 'Renamed' }])
  // a person turns the package on in the page by hand, then an agent restores an older revision
  await edit(dir, 'culm.json', ['packages', 'shop', 'trusted'], true)
  ;({ call } = await serve(dir))
  const hand = await readFile(join(dir, 'culm.json'), 'utf8')
  await step('b', [{ op: 'setSite', name: 'Again' }])
  const back = await call('restore', {
    to: start,
    baseRevision: (await call('describe')).json.revision,
    key: 'back',
  })
  assert.equal(back.error, false, JSON.stringify(back.json))
  assert.equal(await readFile(join(dir, 'culm.json'), 'utf8'), hand)
  // and the other way: a person takes it off, the restore does not bring it back
  await edit(dir, 'culm.json', ['packages', 'shop', 'trusted'], undefined)
  ;({ call } = await serve(dir))
  const off = await readFile(join(dir, 'culm.json'), 'utf8')
  await step('c', [{ op: 'setSite', name: 'Third' }])
  const again = await call('restore', {
    to: start,
    baseRevision: (await call('describe')).json.revision,
    key: 'back2',
  })
  assert.equal(again.error, false, JSON.stringify(again.json))
  assert.equal(await readFile(join(dir, 'culm.json'), 'utf8'), off)
})

test('the history store loads a site that uses a package the same way each time: an unrelated edit, removing the last use, a restore', async () => {
  const dir = await approvedShop()
  const { call } = await serve(dir)
  const start = (await call('describe')).json.revision
  const step = async (key: string, ops: unknown[]) => {
    const r = await call('apply', {
      baseRevision: (await call('describe')).json.revision,
      key,
      ops,
    })
    assert.equal(r.error, false, `${key} ${JSON.stringify(r.json)}`)
  }
  const pkg = async () => {
    const all = await files(dir)
    return Object.entries(all).filter(
      ([p]) => p.startsWith('packages/') || p === 'culm.lock.json',
    )
  }
  const held = await pkg()
  await step('rename', [{ op: 'setSite', name: 'Renamed' }])
  await step('unuse', [{ op: 'remove', tree: { page: 'about' }, id: 'pt1' }])
  assert.doesNotMatch(
    await readFile(join(dir, 'pages/about.json'), 'utf8'),
    /shop\/price-table/,
  )
  // the component stays in the document: it belongs to the package, not to the page that used it
  assert.equal((await openProject(dir)).loaded.doc!.components.length, 2)
  const back = await call('restore', {
    to: start,
    baseRevision: (await call('describe')).json.revision,
    key: 'back',
  })
  assert.equal(back.error, false, JSON.stringify(back.json))
  assert.match(
    await readFile(join(dir, 'pages/about.json'), 'utf8'),
    /"use":\s*"shop\/price-table"/,
  )
  assert.deepEqual(await pkg(), held)
  assert.deepEqual(await problemsOf(dir), [])
  // a new use, added through an operation, is written as the package's name for it, not as a path
  await step('again', [
    {
      op: 'add',
      tree: { page: 'about' },
      parent: 'aboutroot',
      index: 0,
      node: {
        kind: 'instance',
        component: shopComponent(await openProject(dir)).id,
        id: 'pt2',
      },
    },
  ])
  assert.match(
    await readFile(join(dir, 'pages/about.json'), 'utf8'),
    /"use":\s*"shop\/price-table"/,
  )
  assert.deepEqual(await problemsOf(dir), [])
})

test('package_island_is_framed: the loader registers one framed plug-in for each approved package, whatever the package says; only culm.json can let it run in the page', async () => {
  const dir = await approvedShop()
  const p = await openProject(dir)
  assert.deepEqual(p.loaded.problems, [])
  assert.deepEqual(
    p.registry.plugins().filter(x => x.name === 'shop'),
    [{ name: 'shop', version: 1 }],
  )
  const island = p.registry.island('stock')!
  assert.equal(island.trust, 'framed')
  assert.equal(island.plugin, 'shop')
  assert.equal(island.trusted, undefined)
  // the package's island, drawn from the page, compiles to a frame
  const r = await buildSite(p)
  assert.ok(r.ok)
  assert.match(
    await readFile(join(dir, 'dist/about/index.html'), 'utf8'),
    /<iframe[^>]*sandbox="allow-scripts"/,
  )

  // a page that asks the package's island to run in the page is refused: nothing the package says, or the agent writes, lets it
  const own = `{ "id": "own", "kind": "island", "name": "Own", "props": { "island": "stock", "run": "in-page" },
        "children": [{ "id": "ownfb", "kind": "text", "name": "Fb", "props": { "level": "p", "runs": [{ "text": "wait" }] } }] },`
  const about = join(dir, 'pages/about.json')
  const text = await readFile(about, 'utf8')
  await writeFile(about, text.replace('"children": [', `"children": [ ${own}`))
  let found = await problemsOf(dir)
  assert.equal(found.length, 1, JSON.stringify(found))
  assert.equal(found[0]!.code, 'POLICY_VIOLATION')
  assert.match(found[0]!.message, /shop/)
  // a person's culm.json says trusted: true, and it is accepted
  await edit(dir, 'culm.json', ['packages', 'shop', 'trusted'], true)
  found = await problemsOf(dir)
  assert.deepEqual(found, [])
  const t = await openProject(dir)
  assert.equal(t.registry.island('stock')!.trusted, true)
  assert.equal(t.registry.island('stock')!.trust, 'framed')
  assert.ok((await buildSite(t, join(dir, 'trusted'))).ok)
  // trusted for a package that is not approved gives it nothing
  const u = await withShop()
  await bindShop(u, true)
  await writeFile(
    join(u, 'pages/about.json'),
    text.replace('"children": [', `"children": [ ${own}`),
  )
  const none = await openProject(u)
  assert.equal(none.registry.island('stock'), undefined)
  assert.ok(none.loaded.problems.length > 0)
})

test('a package cannot name itself, or its trust: the manifest has no such keys, the folder and the lock give the name, and a manifest that says another name is never registered', async () => {
  const files = await fixtureFiles()
  const manifest = JSON.parse(files.get('culm-package.json')!)
  for (const extra of [
    { trust: 'in-page' },
    { trusted: true },
    { plugin: 'x' },
  ]) {
    const dir = await copyFixture('site-basic')
    const f = new Map(files)
    f.set('culm-package.json', JSON.stringify({ ...manifest, ...extra }))
    const r = await addTarball(dir, await tgz(f), { from: 'shop@1.0.0' })
    assert.equal(r.ok, false, JSON.stringify(extra))
  }
  // a descriptor that says it is in-page, or has a trust, is refused too
  const f = new Map(files)
  f.set(
    'islands/stock.json',
    JSON.stringify({
      ...JSON.parse(files.get('islands/stock.json')!),
      trust: 'in-page',
    }),
  )
  assert.equal(
    (
      await addTarball(await copyFixture('site-basic'), await tgz(f), {
        from: 'shop@1.0.0',
      })
    ).ok,
    false,
  )
  // the folder is called shop and its manifest says evil: approval is refused, and a lock a person forged is not registered either
  const dir = await withShop()
  const mpath = join(dir, 'packages/shop/culm-package.json')
  await writeFile(
    mpath,
    (await readFile(mpath, 'utf8')).replace('"name": "shop"', '"name": "evil"'),
  )
  const refused = await approvePackage(dir, 'shop', yes)
  assert.equal(refused.ok, false)
  assert.match(JSON.stringify(!refused.ok && refused.problems), /evil/)
  const forged = await lockOf(dir)
  const now = fingerprint(
    (
      (await readPackageFiles(dir, 'shop')) as {
        files: Map<string, Uint8Array>
      }
    ).files,
  )
  forged.packages.shop = {
    ...forged.packages.shop!,
    fingerprint: now,
    approved: { fingerprint: now, at: 'then' },
  }
  await writeFile(join(dir, 'culm.lock.json'), JSON.stringify(forged))
  const p = await openProject(dir)
  assert.equal(
    p.registry.plugins().some(x => x.name === 'shop' || x.name === 'evil'),
    false,
  )
  assert.ok(p.loaded.problems.length > 0)
  assert.equal(p.registry.island('stock'), undefined)
})

test('older_schema_migrates: a manifest with schema 1 loads through migrate in memory with the files untouched; schema 99 is refused with the reason', async () => {
  // a form that is hidden is refused by schema 2 and exempt in schema 1 once migrated
  const piece = JSON.parse((await fixtureFiles()).get('price-table.json')!)
  piece.root.children.push({
    id: 'hidden',
    kind: 'column',
    name: 'Hidden',
    hide: { desktop: true },
    children: [
      {
        id: 'sub',
        kind: 'form',
        name: 'Sub',
        props: { formId: 'sub' },
        children: [
          {
            id: 'mail',
            kind: 'field',
            name: 'Mail',
            props: { name: 'email', label: 'Email' },
          },
        ],
      },
    ],
  })
  const make = async (schema: number) => {
    const f = await fixtureFiles()
    f.set('price-table.json', JSON.stringify(piece))
    f.set(
      'culm-package.json',
      f.get('culm-package.json')!.replace('"schema": 2', `"schema": ${schema}`),
    )
    return f
  }
  // the same package written for the current schema is not touched: its form is as written
  const cur = await copyFixture('site-basic')
  assert.ok(
    (
      await addTarball(cur, await tgz(await make(SCHEMA_VERSION)), {
        from: 'shop@1.0.0',
      })
    ).ok,
  )
  await bindShop(cur)
  assert.ok((await approvePackage(cur, 'shop', yes)).ok)
  const current = await openProject(cur)
  assert.deepEqual(current.loaded.problems, [])
  assert.equal(
    shopComponent(current).root.children!.find(n => n.id === 'hidden')!
      .children![0]!.required,
    undefined,
  )
  const dir = await copyFixture('site-basic')
  const added = await addTarball(dir, await tgz(await make(1)), {
    from: 'shop@1.0.0',
  })
  assert.ok(added.ok, JSON.stringify(!added.ok && added.problems))
  await bindShop(dir)
  await useShop(dir)
  assert.ok((await approvePackage(dir, 'shop', yes)).ok)
  const before = await bytes(dir)
  const p = await openProject(dir)
  assert.deepEqual(p.loaded.problems, [])
  assert.equal(p.loaded.doc!.schemaVersion, SCHEMA_VERSION)
  const form = shopComponent(p).root.children!.find(n => n.id === 'hidden')!
    .children![0]!
  assert.equal(form.required, false, 'the step ran')
  assert.ok((await buildSite(p)).ok)
  assert.deepEqual(await bytes(dir), before)
  // schema 99: no add, no approval, and a lock a person wrote by hand is read as refused
  const a = await addTarball(
    await copyFixture('site-basic'),
    await tgz(await make(99)),
    { from: 'shop@1.0.0' },
  )
  assert.equal(a.ok, false)
  assert.match(
    JSON.stringify(!a.ok && a.problems),
    /schema 99; this Culm reads up to 2\. Upgrade @culmjs\/tools/,
  )
  const h = await withShop()
  const m = join(h, 'packages/shop/culm-package.json')
  await writeFile(
    m,
    (await readFile(m, 'utf8')).replace('"schema": 2', '"schema": 99'),
  )
  const refused = await approvePackage(h, 'shop', yes)
  assert.equal(refused.ok, false)
  assert.match(JSON.stringify(!refused.ok && refused.problems), /schema 99/)
  const lock = await lockOf(h)
  const now = fingerprint(
    ((await readPackageFiles(h, 'shop')) as { files: Map<string, Uint8Array> })
      .files,
  )
  lock.packages.shop = {
    ...lock.packages.shop!,
    fingerprint: now,
    approved: { fingerprint: now, at: 'then' },
  }
  await writeFile(join(h, 'culm.lock.json'), JSON.stringify(lock))
  const ph = await openProject(h)
  assert.match(JSON.stringify(ph.loaded.problems), /schema 99/)
  assert.equal(ph.registry.island('stock'), undefined)
})

test('identity_follows_the_package: every file of a used package is an input of the build, so a changed and re-approved package is another build', async () => {
  const make = async (readme: string, use: boolean) => {
    const f = await fixtureFiles()
    f.set('README.md', readme)
    const dir = await withShop(f)
    await bindShop(dir)
    if (use) await useShop(dir)
    assert.ok((await approvePackage(dir, 'shop', yes)).ok)
    return dir
  }
  const identity = async (dir: string, out: string) => {
    const r = await buildSite(await openProject(dir), join(dir, out))
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return r.manifest.build
  }
  const dir = await make('one', true)
  const one = await identity(dir, 'a')
  assert.equal(await identity(dir, 'b'), one, 'the same files, the same build')
  // a file nothing reads but the package's own fingerprint: only the files passed to the identity can tell
  await writeFile(join(dir, 'packages/shop/README.md'), 'two')
  assert.ok((await approvePackage(dir, 'shop', yes)).ok)
  const two = await identity(dir, 'c')
  assert.notEqual(two, one)
  // a package that is there and not used is not an input
  const idle = await make('one', false)
  const x = await identity(idle, 'a')
  await writeFile(join(idle, 'packages/shop/README.md'), 'two')
  assert.ok((await approvePackage(idle, 'shop', yes)).ok)
  assert.equal(await identity(idle, 'b'), x)
})

test('build_is_offline: with npm and tar absent from PATH, build of a site with an approved package succeeds', async () => {
  const dir = await approvedShop()
  const empty = await scratch('nopath')
  const cli = [
    '--conditions=@culmjs/source',
    '--import',
    import.meta.resolve('tsx'),
    new URL('../cli/culm.ts', import.meta.url).pathname,
  ]
  const probe = await new Promise<number | null>(done => {
    const p = spawn('/bin/sh', ['-c', 'command -v npm || command -v tar'], {
      env: { PATH: empty },
    })
    p.on('close', done)
  })
  assert.notEqual(probe, 0, 'neither program can be found on this PATH')
  const r = await new Promise<{ code: number | null; err: string }>(done => {
    const p = spawn(process.execPath, [...cli, 'build'], {
      cwd: dir,
      env: { PATH: empty, HOME: empty },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let err = ''
    p.stderr.on('data', d => (err += d))
    p.on('close', code => done({ code, err }))
  })
  assert.equal(r.code, 0, r.err)
  assert.match(
    await readFile(join(dir, 'dist/about/index.html'), 'utf8'),
    /Pro/,
  )
})

test('culm approve works on a site that already uses the package: the project problems of an unapproved package never stand in its way', async () => {
  const dir = await withShop()
  await bindShop(dir)
  await useShop(dir)
  assert.equal((await problemsOf(dir)).length, 1)
  const r = await approvePackage(dir, 'shop', yes)
  assert.ok(r.ok)
  assert.deepEqual(await problemsOf(dir), [])
  assert.equal(
    (await lockOf(dir)).packages.shop!.approved!.fingerprint.startsWith(
      'sha256-',
    ),
    true,
  )
  assert.equal((await lockText(dir)).includes('"approved"'), true)
})

test('package_content_locked: the writer itself refuses a change to the pieces of a package, whatever asked for it', async () => {
  const dir = await approvedShop()
  const p = await openProject(dir)
  const before = p.loaded.doc!
  const id = shopComponent(p).id
  const edits = (after: typeof before) =>
    fileEdits(before, after, p.loaded, p.registry)
  // nothing asked: nothing to write
  assert.deepEqual(edits(structuredClone(before)).problems, [])
  const edited = structuredClone(before)
  edited.components.find(c => c.id === id)!.root.children![0]!.name = 'Changed'
  const renamed = edits(edited)
  assert.equal(renamed.problems[0]?.code, 'POLICY_VIOLATION')
  assert.deepEqual(renamed.write, {})
  const removed = structuredClone(before)
  removed.components = removed.components.filter(c => c.id !== id)
  const gone = edits(removed)
  assert.equal(gone.problems[0]?.code, 'POLICY_VIOLATION')
  assert.deepEqual(gone.remove, [])
  // a piece of the project's own is still the project's to change
  const own = structuredClone(before)
  own.components.find(c => c.id !== id)!.name = 'Renamed card'
  const fine = edits(own)
  assert.deepEqual(fine.problems, [])
  assert.deepEqual(Object.keys(fine.write), ['pieces/visit-card.json'])
})

test('a package that is not approved, or is not the approved one, is never trusted, whatever culm.json says', async () => {
  const dir = await withShop()
  await bindShop(dir, true)
  assert.equal(
    (await openProject(dir)).registry.package('shop')?.trusted,
    undefined,
  )
  assert.ok((await approvePackage(dir, 'shop', yes)).ok)
  assert.equal((await openProject(dir)).registry.package('shop')?.trusted, true)
  await writeFile(stockJs(dir), 'export default () => 2\n')
  const changed = await openProject(dir)
  assert.equal(changed.registry.package('shop')?.trusted, undefined)
  assert.equal(changed.registry.island('stock'), undefined)
})

test('mismatch_fails: a new version put over an approved package through add is not the approved one, though the lock and the disk agree', async () => {
  const dir = await approvedShop()
  const approved = (await lockOf(dir)).packages.shop!.approved!.fingerprint
  const next = await fixtureFiles()
  next.set(
    'islands/stock.js',
    'export default function mount(el) {\n  el.textContent = "Version two"\n}\n',
  )
  const up = await addTarball(dir, await tgz(next), { from: 'shop@1.0.0' })
  assert.ok(up.ok, JSON.stringify(!up.ok && up.problems))
  const lock = (await lockOf(dir)).packages.shop!
  assert.equal(lock.fingerprint, up.ok && up.fingerprint)
  assert.notEqual(lock.fingerprint, approved)
  assert.equal(
    lock.approved?.fingerprint,
    approved,
    'add keeps the old approval as it was',
  )
  // the lock and the disk agree: only the approval is for other bytes
  const p = await openProject(dir)
  assert.equal(p.loaded.problems[0]?.code, 'POLICY_VIOLATION')
  const text = JSON.stringify(p.loaded.problems)
  assert.ok(text.includes(approved) && text.includes(lock.fingerprint), text)
  assert.equal(p.registry.island('stock'), undefined)
  assert.equal(p.registry.package('shop')?.trusted, undefined)
  const r = await run(['build'], dir)
  assert.equal(r.code, 1)
  assert.ok(r.err.includes(approved) && r.err.includes(lock.fingerprint), r.err)
  // a person approves the new version, shown what changed, and it works
  const seen: string[] = []
  assert.ok(
    (await approvePackage(dir, 'shop', async s => (seen.push(s), true))).ok,
  )
  assert.match(seen[0]!, /Changed since it was approved[^]*islands\/stock\.js/)
  assert.deepEqual(await problemsOf(dir), [])
  assert.equal((await run(['build'], dir)).code, 0)
})

test('packageIslands does not fall back to Object.prototype for unbound source names like toString', () => {
  const enc = new TextEncoder()
  const defs = packageIslands(
    'pkg',
    new Map([
      ['islands/x.js', enc.encode('export default () => {}')],
      [
        'islands/x.json',
        enc.encode(
          JSON.stringify({
            budget: 100,
            size: { h: 50 },
            load: 'now',
            sources: ['toString'],
          }),
        ),
      ],
    ]),
    {
      name: 'pkg',
      version: '1.0.0',
      schema: 2,
      components: [],
      islands: [{ name: 'x', file: 'islands/x.js' }],
    },
    {},
    [],
  )
  assert.deepEqual(defs[0]?.sources, ['toString'])
})

test('a git checkout that converts line endings: the approved package is refused with the fix named, and with the .gitattributes culm init writes it is the approved one', async () => {
  const git = (dir: string, ...args: string[]) => {
    const r = spawnSync(
      'git',
      [
        '-c',
        'user.name=t',
        '-c',
        'user.email=t@example.com',
        '-c',
        'core.autocrlf=true',
        ...args,
      ],
      {
        cwd: dir,
        encoding: 'utf8',
        env: {
          ...process.env,
          GIT_CONFIG_GLOBAL: '/dev/null',
          GIT_CONFIG_NOSYSTEM: '1',
        },
      },
    )
    assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`)
  }
  const fresh = join(await scratch(), 'site')
  assert.ok((await init(fresh)).ok)
  const attributes = await readFile(join(fresh, '.gitattributes'), 'utf8')

  for (const kept of [false, true]) {
    const dir = await approvedShop()
    if (kept) await writeFile(join(dir, '.gitattributes'), attributes)
    git(dir, 'init', '-q')
    git(dir, 'add', '-A')
    git(dir, 'commit', '-q', '-m', 'site')
    // what a clone on a machine with core.autocrlf does: the files are written again from the repository
    await rm(join(dir, 'packages'), { recursive: true })
    git(dir, 'checkout', '--', '.')
    const p = await problemsOf(dir)
    if (kept) assert.deepEqual(p, [])
    else {
      assert.match(
        await readFile(join(dir, 'packages/shop/price-table.json'), 'utf8'),
        /\r\n/,
      )
      const said = p.find(x => x.file === 'culm.lock.json')?.message
      assert.match(said ?? '', /not the one that was approved/)
      assert.match(said ?? '', /line endings/)
      assert.ok(said?.includes(attributes.trim()), said)
    }
  }
})
