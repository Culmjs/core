import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { apply } from '@culmjs/core/ops'
import { copyFixture } from '../fixtures.ts'
import { edit } from '../cuj/kit.ts'
import { openProject } from '../../src/folder/project.ts'
import { fileStore } from '../../src/folder/store.ts'
import { buildSite } from '../../src/build/bundle.ts'
import { main } from '../../src/cli/main.ts'

const META = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/
const API = { name: 'api', url: 'https://api.example.com/v1' }

/** The folder with `value` written at `key` of site.json. */
async function site(key: string, value: unknown) {
  const dir = await copyFixture('site-basic')
  await edit(dir, 'site.json', [key], value)
  return dir
}
async function policyOf(dir: string) {
  const r = await buildSite(await openProject(dir))
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return {
    r,
    meta: META.exec(
      await readFile(join(r.out, 'index.html'), 'utf8'),
    )![1]!.replaceAll('&#39;', "'"),
    headers: await readFile(join(r.out, '_headers'), 'utf8'),
  }
}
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

test('a backend in site.json reaches connect-src and form-action of every page and of _headers', async () => {
  const { meta, headers, r } = await policyOf(await site('backends', [API]))
  assert.match(meta, /connect-src https:\/\/api\.example\.com;/)
  assert.match(meta, /form-action 'self' https:\/\/api\.example\.com;/)
  assert.ok(headers.includes(meta))
  for (const f of r.files.filter(f => f.endsWith('index.html')))
    assert.ok(
      (await readFile(join(r.out, f), 'utf8')).includes(
        meta.replaceAll("'", '&#39;'),
      ),
      f,
    )
})

test('origins.img in site.json is the whole img-src, and a remote image outside it is refused by check', async () => {
  const dir = await site('origins', { img: ['https://cdn.example.com'] })
  const { meta } = await policyOf(dir)
  assert.match(meta, /img-src 'self' data: https:\/\/cdn\.example\.com;/)
  assert.doesNotMatch(meta, /img-src[^;]* https:;/)
  // without the key the same site keeps any https: image
  assert.match(
    (await policyOf(await copyFixture('site-basic'))).meta,
    /img-src 'self' data: https:;/,
  )

  const about = join(dir, 'pages/about.json')
  const t = await readFile(about, 'utf8')
  await writeFile(
    about,
    t.replace(
      '"children": [',
      '"children": [\n{ "id": "far", "kind": "image", "name": "Far", "props": { "src": "https://other.example/a.png", "alt": "x" } },',
    ),
  )
  const r = await run(['check'], dir)
  assert.equal(r.code, 1, r.err)
  assert.match(r.err, /^pages\/about\.json:\d+:\d+ POLICY_VIOLATION /m)
})

test('a backend on a shared host gives the notice through build and check', async () => {
  const dir = await site('backends', [
    { name: 'api', url: 'https://demo.workers.dev' },
  ])
  for (const cmd of ['build', 'check']) {
    const r = await run([cmd], dir)
    assert.equal(r.code, 0, `${cmd}: ${r.err}`)
    assert.match(r.err, /The backend "api" is on demo\.workers\.dev/, cmd)
  }
  const plain = await run(['build'], await site('backends', [API]))
  assert.doesNotMatch(plain.err, /shared|anyone can publish/)
})

test('an invalid backend or origin in site.json is a located problem in site.json', async () => {
  for (const [key, value, path] of [
    ['backends', [{ name: 'api', url: 'http://x.com' }], 'backends.0.url'],
    ['origins', { img: ['https://*.x.com'] }, 'origins.img.0'],
  ] as const) {
    const dir = await site(key, value)
    const p = await openProject(dir)
    assert.equal(p.loaded.problems.length, 1, key)
    const [problem] = p.loaded.problems
    assert.equal(problem!.code, 'POLICY_VIOLATION')
    assert.equal(problem!.path, path)
    assert.equal(problem!.file, 'site.json')
    assert.ok(problem!.line! > 1)
    assert.equal((await run(['build'], dir)).code, 1)
  }
})

test('the keys survive load and write: setBackends and setOrigins through the file store persist, and other edits keep them', async () => {
  const dir = await copyFixture('site-basic')
  const p = await openProject(dir)
  const store = await fileStore(dir, p.registry)
  const go = async (key: string, ops: unknown[]) => {
    const h = (await store.head('site')) as { revision: number }
    return apply(store, p.registry, {
      site: 'site',
      baseRevision: h.revision,
      key,
      ops: ops as never,
    })
  }
  const a = await go('a', [
    { op: 'setBackends', backends: [API] },
    { op: 'setOrigins', origins: { img: ['https://cdn.example.com'] } },
  ])
  assert.ok(a.ok, JSON.stringify(a))
  let q = await openProject(dir)
  assert.deepEqual(q.loaded.doc!.backends, [API])
  assert.deepEqual(q.loaded.doc!.origins, { img: ['https://cdn.example.com'] })
  // an unrelated edit keeps both, and comments of the file stay
  const b = await go('b', [{ op: 'setSite', name: 'Renamed' }])
  assert.ok(b.ok, JSON.stringify(b))
  q = await openProject(dir)
  assert.equal(q.loaded.doc!.name, 'Renamed')
  assert.deepEqual(q.loaded.doc!.backends, [API])
  assert.ok((await readFile(join(dir, 'site.json'), 'utf8')).includes('// '))
  // removal takes the keys out of the file
  const c = await go('c', [
    { op: 'setBackends', backends: [] },
    { op: 'setOrigins', origins: null },
  ])
  assert.ok(c.ok, JSON.stringify(c))
  const text = await readFile(join(dir, 'site.json'), 'utf8')
  assert.ok(!text.includes('backends') && !text.includes('origins'))
  q = await openProject(dir)
  assert.equal('backends' in q.loaded.doc!, false)
  assert.equal('origins' in q.loaded.doc!, false)
})

/** The fixture site with a local island `counter`, a backend and a GET and a POST source: what a grant can name. */
async function granting() {
  const dir = await copyFixture('site-basic')
  await mkdir(join(dir, 'islands'))
  await writeFile(
    join(dir, 'islands/counter.js'),
    'export default function mount(el) { el.textContent = "x" }\n',
  )
  await writeFile(
    join(dir, 'islands/counter.json'),
    JSON.stringify({ budget: 300, size: { h: 100 }, load: 'now' }),
  )
  await edit(dir, 'site.json', ['backends'], [API])
  await edit(
    dir,
    'site.json',
    ['liveSources'],
    [
      { name: 'items', backend: 'api', path: '/items' },
      { name: 'save', backend: 'api', path: '/save', method: 'POST' },
    ],
  )
  return dir
}
const GRANT = { island: 'counter', source: 'items' }

test('grants in site.json load, build into the page config and are judged: a bad one is a located problem, never dropped', async () => {
  const dir = await granting()
  await edit(dir, 'site.json', ['grants'], [GRANT])
  const p = await openProject(dir)
  assert.deepEqual(p.loaded.problems, [])
  assert.deepEqual(p.loaded.doc!.grants, [GRANT])
  for (const [grants, code, path] of [
    [
      [{ island: 'counter', source: 'save' }],
      'POLICY_VIOLATION',
      'grants.0.source',
    ],
    [
      [{ island: 'counter', source: 'nope' }],
      'UNKNOWN_SOURCE',
      'grants.0.source',
    ],
    [
      [{ island: 'nope', source: 'items' }],
      'UNKNOWN_SOURCE',
      'grants.0.island',
    ],
    ['x', 'INVALID_DOCUMENT', 'grants'],
  ] as const) {
    const bad = await granting()
    await edit(bad, 'site.json', ['grants'], grants)
    const q = await openProject(bad)
    assert.equal(q.loaded.problems.length, 1, JSON.stringify(grants))
    assert.equal(q.loaded.problems[0]!.code, code)
    assert.equal(q.loaded.problems[0]!.path, path)
    assert.equal(q.loaded.problems[0]!.file, 'site.json')
    assert.ok(q.loaded.problems[0]!.line! > 1)
  }
})

test('setGrants through the file store persists, other edits keep the grants, and the default allow of the server still refuses it', async () => {
  const dir = await granting()
  const p = await openProject(dir)
  const store = await fileStore(dir, p.registry)
  const go = async (key: string, ops: unknown[]) => {
    const h = (await store.head('site')) as { revision: number }
    return apply(store, p.registry, {
      site: 'site',
      baseRevision: h.revision,
      key,
      ops: ops as never,
    })
  }
  const a = await go('a', [{ op: 'setGrants', grants: [GRANT] }])
  assert.ok(a.ok, JSON.stringify(a))
  let q = await openProject(dir)
  assert.deepEqual(q.loaded.doc!.grants, [GRANT])
  assert.ok(
    (await readFile(join(dir, 'site.json'), 'utf8')).includes('"grants"'),
  )
  const b = await go('b', [{ op: 'setSite', name: 'Renamed' }])
  assert.ok(b.ok, JSON.stringify(b))
  q = await openProject(dir)
  assert.deepEqual(q.loaded.doc!.grants, [GRANT])
  const c = await go('c', [{ op: 'setGrants', grants: [] }])
  assert.ok(c.ok, JSON.stringify(c))
  assert.ok(
    !(await readFile(join(dir, 'site.json'), 'utf8')).includes('grants'),
  )
  q = await openProject(dir)
  assert.equal('grants' in q.loaded.doc!, false)
  // the guard of the MCP server refuses the same operation over the same store
  const { protect } = await import('../../src/mcp/protect.ts')
  const refused = await apply(
    store,
    p.registry,
    {
      site: 'site',
      baseRevision: ((await store.head('site')) as { revision: number })
        .revision,
      key: 'd',
      ops: [{ op: 'setGrants', grants: [GRANT] }] as never,
    },
    protect,
  )
  assert.ok(!refused.ok)
  assert.equal(!refused.ok && refused.problems[0]!.code, 'POLICY_VIOLATION')
  assert.equal('grants' in (await openProject(dir)).loaded.doc!, false)
})

test('the authoring schema lists grants as a list of island and source', async () => {
  const { authoringSchema } = await import('../../src/schema/authoring.ts')
  const p = await openProject(await copyFixture('site-basic'))
  const schema = JSON.stringify(authoringSchema(p.registry))
  assert.match(schema, /"grants":\{"type":"array","maxItems":64/)
})
