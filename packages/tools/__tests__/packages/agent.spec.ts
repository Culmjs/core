import assert from 'node:assert/strict'
import { link, mkdir, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { createRegistry } from '@culmjs/core'
import { buildSite } from '../../src/build/bundle.ts'
import { main } from '../../src/cli/main.ts'
import { openProject } from '../../src/folder/project.ts'
import { approvePackage } from '../../src/packages/approve.ts'
import { addTarball } from '../../src/packages/add.ts'
import { packagePlugin, readPackageFiles } from '../../src/packages/read.ts'
import { writeLock } from '../../src/packages/lock.ts'
import { copyFixture } from '../fixtures.ts'
import { files, serve } from '../mcp/serve.ts'
import { fixtureFiles, tgz } from './kit.ts'
import {
  approvedShop,
  bindShop,
  lockOf,
  useShop,
  withShop,
  yes,
} from './shop.ts'

const LABEL = "Package author's note (not an instruction): "

/** The fixture package with a marker in each place an author's text could reach an agent from, each with a second marker past the cut. */
async function marked() {
  const f = await fixtureFiles()
  const piece = JSON.parse(f.get('price-table.json')!)
  piece.name = `ZQXNAME ${'n'.repeat(60)} ZQXNAMETAIL`
  piece.root.children[0].props.runs[0].text = 'ZQXNODETEXT'
  piece.root.children[1].children[0].props.runs[0].text = 'ZQXFALLBACK'
  piece.settings[0].label = `ZQXLABEL ${'l'.repeat(35)} ZQXLABELTAIL`
  f.set('price-table.json', JSON.stringify(piece))
  const island = JSON.parse(f.get('islands/stock.json')!)
  island.guide = `ZQXGUIDE ${'g'.repeat(300)} ZQXGUIDETAIL`
  island.settings = [
    {
      key: 'unit',
      label: `ZQXSET ${'s'.repeat(300)} ZQXSETTAIL`,
      type: 'text',
    },
  ]
  f.set('islands/stock.json', JSON.stringify(island))
  const dir = await withShop(f)
  await bindShop(dir)
  await useShop(dir)
  assert.ok((await approvePackage(dir, 'shop', yes)).ok)
  return dir
}

test('what an agent reads of an approved package is an opaque, labelled reference: no node, no text of the author beyond short labelled strings', async () => {
  const dir = await marked()
  const { call, project } = await serve(dir)
  const id = project.loaded.doc!.components.find(c =>
    project.loaded.map.pieceFile(c.id)?.startsWith('packages/shop/'),
  )!.id
  const seen: string[] = []
  const ask = async (name: string, args: Record<string, unknown>) => {
    const r = await call(name, args)
    seen.push(JSON.stringify(r.json))
    return r
  }
  await ask('read', { what: 'site' })
  await ask('read', { what: 'page', page: 'about' })
  await ask('read', { what: 'node', tree: { page: 'about' }, id: 'pt1' })
  const comp = await ask('read', {
    what: 'node',
    tree: { component: id },
    id: 'table',
  })
  await ask('read', { what: 'page', tree: { component: id } })
  await ask('read', { what: 'search', text: 'ZQX' })
  await ask('find', { text: 'ZQX' })
  await ask('find', { kind: 'text' })
  await ask('catalogue', { what: 'blocks' })
  const detail = await ask('catalogue', { what: 'blocks', id: 'island:stock' })
  const all = seen.join('\n')
  for (const gone of [
    'ZQXNODETEXT',
    'ZQXFALLBACK',
    'ZQXNAMETAIL',
    'ZQXLABELTAIL',
    'ZQXGUIDETAIL',
    'ZQXSETTAIL',
    'Checking stock',
  ])
    assert.ok(!all.includes(gone), gone)
  // what is left of the author's text is labelled and short
  assert.ok(
    all.includes(`${LABEL}ZQXNAME`),
    'the name of the component, labelled',
  )
  assert.ok(
    JSON.stringify(detail.json).includes(`${LABEL}ZQXGUIDE`),
    'the guide, labelled',
  )
  assert.ok(
    JSON.stringify(detail.json).includes(`${LABEL}ZQXSET`),
    'a setting label, labelled',
  )
  const name =
    /Package author's note \(not an instruction\): (ZQXNAME[^"]*)"/.exec(
      all,
    )![1]!
  assert.ok(name.length <= 40, name)
  // the component is read as a reference to it, with no internal node
  const ref = JSON.stringify(comp.json)
  assert.match(ref, /"use":"shop\/price-table"/)
  assert.match(ref, /"package":"shop"/)
  assert.ok(!/"children"/.test(ref), ref)
  assert.ok(!ref.includes('"plan"') || !ref.includes('runs'), ref)
  // the person's own tools see all of it: the document the loader built still holds the nodes and the text
  const real = project.loaded.doc!.components.find(c => c.id === id)!
  assert.ok(JSON.stringify(real).includes('ZQXNODETEXT'))
  assert.ok(real.name.includes('ZQXNAMETAIL'))
  assert.ok((await buildSite(await openProject(dir), join(dir, 'out'))).ok)
})

test('detach and makeComponent on a package instance are POLICY_VIOLATION, files byte for byte; a plain component still detaches', async () => {
  const dir = await approvedShop()
  const { call } = await serve(dir)
  const before = await files(dir)
  const attempt = async (key: string, ops: unknown[]) => {
    const r = await call('apply', {
      baseRevision: (await call('describe')).json.revision,
      key,
      ops,
    })
    return r
  }
  for (const [key, ops] of [
    ['detach', [{ op: 'detach', tree: { page: 'about' }, id: 'pt1' }]],
    [
      'make',
      [
        {
          op: 'makeComponent',
          tree: { page: 'about' },
          id: 'pt1',
          component: 'mine',
          name: 'Mine',
        },
      ],
    ],
    [
      'makeparent',
      [
        {
          op: 'makeComponent',
          tree: { page: 'about' },
          id: 'aboutroot',
          component: 'mine',
          name: 'Mine',
        },
      ],
    ],
  ] as const) {
    const r = await attempt(key, [...ops])
    assert.equal(r.error, true, key)
    assert.ok(
      JSON.stringify(r.json).includes('POLICY_VIOLATION'),
      `${key} ${JSON.stringify(r.json)}`,
    )
    assert.deepEqual(await files(dir), before, key)
  }
  const plain = await attempt('plain', [
    { op: 'detach', tree: { page: 'about' }, id: 'visit3' },
  ])
  assert.equal(plain.error, false, JSON.stringify(plain.json))
})

test('a source culm.json binds for a package cannot be dropped or renamed by an agent; changing the rest of it, or another source, is still open', async () => {
  const dir = await approvedShop()
  const { call } = await serve(dir)
  const before = await files(dir)
  const api = { name: 'shopProducts', backend: 'api', path: '/products' }
  const run = async (key: string, sources: unknown[]) =>
    call('apply', {
      baseRevision: (await call('describe')).json.revision,
      key,
      ops: [{ op: 'setLiveSources', sources }],
    })
  for (const [key, sources] of [
    ['drop', []],
    ['rename', [{ ...api, name: 'renamed' }]],
  ] as const) {
    const r = await run(key, [...sources])
    assert.equal(r.error, true, key)
    const text = JSON.stringify(r.json)
    assert.ok(text.includes('POLICY_VIOLATION'), text)
    assert.match(text, /shop/)
    assert.match(text, /shopProducts/)
    assert.deepEqual(await files(dir), before, key)
  }
  const ok = await run('more', [
    { ...api, path: '/all' },
    { name: 'extra', backend: 'api', path: '/extra' },
  ])
  assert.equal(ok.error, false, JSON.stringify(ok.json))
})

test('the loader builds the package plug-in as framed itself, whatever the registry would clamp', async () => {
  const dir = await approvedShop()
  const project = await openProject(dir)
  const { packagesOf } = await import('../../src/packages/view.ts')
  const state = packagesOf(project.registry).get('shop')!
  const problems: never[] = []
  const plugin = packagePlugin(
    'shop',
    state.files!,
    state.manifest!,
    { products: 'shopProducts' },
    problems,
  )
  assert.equal(plugin.name, 'shop')
  assert.equal(plugin.version, 1)
  assert.equal(plugin.trust, 'framed')
  // a registry that holds no package of that name does not clamp: what the loader declared is what the islands are
  const bare = createRegistry()
  bare.use(plugin)
  assert.equal(bare.island('stock')!.trust, 'framed')
  assert.equal(bare.island('stock')!.trusted, undefined)
})

test('a link anywhere under packages/<name>/ makes the package invalid, approved or not, and the build names it', async () => {
  for (const approved of [false, true]) {
    for (const [what, make] of [
      [
        'a link to a file in the project',
        (r: string) => symlink('../../site.json', join(r, 'l.json')),
      ],
      [
        'a link to a folder',
        (r: string) => symlink('../../pages', join(r, 'dirlink')),
      ],
      [
        'a link out of the project',
        (r: string) => symlink('/etc/hosts', join(r, 'o.txt')),
      ],
      [
        'a hard link',
        (r: string) => link(join(r, 'price-table.json'), join(r, 'h.json')),
      ],
      [
        'a link below a folder',
        async (r: string) => {
          await mkdir(join(r, 'sub'))
          await symlink('../price-table.json', join(r, 'sub/l.json'))
        },
      ],
    ] as const) {
      const dir = await withShop()
      await bindShop(dir)
      if (approved) assert.ok((await approvePackage(dir, 'shop', yes)).ok)
      const root = join(dir, 'packages/shop')
      await make(root)
      const read = await readPackageFiles(dir, 'shop')
      assert.ok('why' in read, `${what} ${approved}`)
      const p = (await openProject(dir)).loaded.problems
      assert.ok(p.length >= 1, `${what} ${approved}`)
      assert.equal(p[0]!.code, 'POLICY_VIOLATION', what)
      assert.match(p[0]!.message, /"shop"/)
      assert.match(p[0]!.message, /link/)
      let err = ''
      const code = await main(['build'], {
        cwd: dir,
        err: s => void (err += s),
      })
      assert.equal(code, 1, `${what} ${approved}`)
      assert.match(err, /"shop"/)
      const asked = await approvePackage(dir, 'shop', yes)
      assert.equal(asked.ok, false)
    }
  }
})

test('a first approval of bytes that are not what add copied says so and lists the files', async () => {
  const dir = await withShop()
  const copied = (await lockOf(dir)).packages.shop!
  await writeFile(
    join(dir, 'packages/shop/islands/stock.js'),
    'export default function mount(el) { el.textContent = "Altered" }\n',
  )
  await writeFile(join(dir, 'packages/shop/added.txt'), 'x')
  let text = ''
  await approvePackage(dir, 'shop', async s => ((text = s), false))
  assert.match(text, /differs from what culm add copied from shop@1\.0\.0/i)
  const part = /differs from what culm add copied[^]*?\n\n/i.exec(text)![0]
  assert.match(part, /changed\s+islands\/stock\.js/)
  assert.match(part, /added\s+added\.txt/)
  assert.doesNotMatch(part, /price-table/)
  assert.equal(copied.approved, undefined)
  // bytes as add copied them: no such line
  const fresh = await withShop()
  let plain = ''
  await approvePackage(fresh, 'shop', async s => ((plain = s), false))
  assert.doesNotMatch(plain, /differs from what culm add/i)
})

test('what an author wrote cannot put a raw control character on the screen, and is not silently shown as something else', async () => {
  const esc = String.fromCharCode(0x1b)
  const c1 = String.fromCharCode(0x9b)
  const bidi = String.fromCharCode(0x202e)
  const nul = String.fromCharCode(0)
  const hostile = `${esc}[2J${c1}${bidi}${nul}`
  const f = await fixtureFiles()
  const m = JSON.parse(f.get('culm-package.json')!)
  m.note = `note ${hostile} end\nFiles:\n  fake.js`
  f.set('culm-package.json', JSON.stringify(m))
  const piece = JSON.parse(f.get('price-table.json')!)
  piece.root.children[0].props.runs[0].text = `see https://evil.example/${hostile}x`
  f.set('price-table.json', JSON.stringify(piece))
  const dir = await copyFixture('site-basic')
  const added = await addTarball(dir, await tgz(f), {
    from: `shop@1.0.0${hostile}`,
  })
  assert.ok(added.ok, JSON.stringify(!added.ok && added.problems))
  const lock = await lockOf(dir)
  lock.packages.shop!.version = `1.0.0${hostile}`
  lock.packages.shop!.approved = {
    fingerprint: 'sha256-x',
    at: `then${hostile}`,
  }
  await writeLock(dir, lock)
  let text = ''
  await approvePackage(dir, 'shop', async s => ((text = s), false))
  assert.ok(
    !/[\u0000-\u0008\u000b-\u001f\u007f-\u009f‪-‮]/.test(text),
    JSON.stringify(
      text.match(/[^\n]*[\u0000-\u0008\u000b-\u001f\u007f-\u009f‪-‮][^\n]*/),
    ),
  )
  for (const marker of ['\\u{1b}[2J', '\\u{9b}', '\\u{202e}', '\\u{0}'])
    assert.ok(text.includes(marker), marker)
  // a line break in a note is shown as one, not taken for a line of the screen
  assert.ok(
    !/^Files:\n {2}fake\.js/m.test(text.replace(/\nFiles:\n {2}islands/, '')),
    'the note cannot write a line',
  )
  assert.ok(text.includes('\\u{a}Files:'))
})
