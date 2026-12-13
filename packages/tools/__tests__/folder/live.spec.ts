import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { apply } from '@culmjs/core/ops'
import { copyFixture } from '../fixtures.ts'
import { edit } from '../cuj/kit.ts'
import { openProject } from '../../src/folder/project.ts'
import { fileStore } from '../../src/folder/store.ts'
import { authoringSchema } from '../../src/schema/authoring.ts'
import { main } from '../../src/cli/main.ts'

const API = { name: 'api', url: 'https://api.example.com/v1' }
const TOKEN = {
  name: 'token',
  type: 'text',
  initial: '',
  keep: 'view',
  secret: { backend: 'api' },
}
const LOGIN = { name: 'login', backend: 'api', path: '/login', method: 'POST' }
const SIGN_IN = {
  source: 'login',
  load: 'submit',
  send: { email: { field: 'email' } },
  then: [{ store: 'token', field: 'token' }, { goTo: 'home' }],
}

/** The folder with the site keys of a sign-in site written in site.json. */
async function signIn() {
  const dir = await copyFixture('site-basic')
  await edit(dir, 'site.json', ['backends'], [API])
  await edit(dir, 'site.json', ['values'], [TOKEN])
  await edit(dir, 'site.json', ['liveSources'], [LOGIN])
  await edit(dir, 'site.json', ['navigation'], 'swap')
  return dir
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
/** Puts a form with a live setting into the about page, before its first child. */
async function addForm(dir: string, live: unknown) {
  const about = join(dir, 'pages/about.json')
  const form = {
    id: 'signin',
    kind: 'form',
    name: 'Sign in',
    live,
    children: [
      { id: 'em', kind: 'field', name: 'Email', props: { key: 'email' } },
    ],
  }
  const t = await readFile(about, 'utf8')
  await writeFile(
    about,
    t.replace('"children": [', `"children": [\n${JSON.stringify(form)},`),
  )
}

test('values, liveSources and navigation in site.json load into the document and pass the checks', async () => {
  const dir = await signIn()
  await addForm(dir, SIGN_IN)
  const p = await openProject(dir)
  assert.deepEqual(p.loaded.problems, [])
  const doc = p.loaded.doc!
  assert.deepEqual(doc.values, [TOKEN])
  assert.deepEqual(doc.liveSources, [LOGIN])
  assert.equal(doc.navigation, 'swap')
  const form = doc.pages.find(x => x.id === 'about')!.root.children![0]!
  assert.deepEqual(form.live, SIGN_IN)
  assert.equal((await run(['check'], dir)).code, 0)
})

test('an invalid value, source or navigation in site.json is a located problem in site.json, never dropped', async () => {
  for (const [key, value, path, code] of [
    ['values', [{ ...TOKEN, keep: 'visits' }], 'values.0', 'POLICY_VIOLATION'],
    [
      'liveSources',
      [{ ...LOGIN, path: '//evil.com' }],
      'liveSources.0.path',
      'POLICY_VIOLATION',
    ],
    [
      'liveSources',
      [{ ...LOGIN, backend: 'nope' }],
      'liveSources.0.backend',
      'UNKNOWN_SOURCE',
    ],
    ['navigation', 'fade', 'navigation', 'INVALID_DOCUMENT'],
  ] as const) {
    const dir = await signIn()
    await edit(dir, 'site.json', [key], value)
    const p = await openProject(dir)
    assert.equal(p.loaded.problems.length, 1, key)
    const [problem] = p.loaded.problems
    assert.equal(problem!.code, code)
    assert.equal(problem!.path, path)
    assert.equal(problem!.file, 'site.json')
    assert.ok(problem!.line! > 1, `${path} line ${problem!.line}`)
    assert.equal((await run(['build'], dir)).code, 1, key)
  }
})

test('a bad live setting on a node in page JSON is a located problem in the page file', async () => {
  const dir = await signIn()
  await addForm(dir, {
    ...SIGN_IN,
    then: [{ store: 'token', field: 'token' }, { goTo: 'https://x.com' }],
  })
  const p = await openProject(dir)
  assert.equal(p.loaded.problems.length, 1)
  const [problem] = p.loaded.problems
  assert.equal(problem!.code, 'INVALID_NODE')
  assert.equal(problem!.nodeId, 'signin')
  assert.equal(problem!.path, 'live.then.1.goTo')
  assert.equal(problem!.file, 'pages/about.json')
  assert.ok(problem!.line! > 1)
  const r = await run(['check'], dir)
  assert.equal(r.code, 1)
  assert.match(r.err, /^pages\/about\.json:\d+:\d+ INVALID_NODE /m)
})

test('the keys survive load and write: the live operations through the file store persist, and other edits keep them', async () => {
  const dir = await copyFixture('site-basic')
  await edit(dir, 'site.json', ['backends'], [API])
  await addForm(dir, undefined)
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
    { op: 'setValues', values: [TOKEN] },
    { op: 'setLiveSources', sources: [LOGIN] },
    { op: 'setSite', navigation: 'swap' },
    {
      op: 'setLive',
      tree: { page: 'about' },
      id: 'signin',
      live: SIGN_IN,
    },
  ])
  assert.ok(a.ok, JSON.stringify(a))
  let q = await openProject(dir)
  assert.deepEqual(q.loaded.problems, [])
  assert.deepEqual(q.loaded.doc!.values, [TOKEN])
  assert.deepEqual(q.loaded.doc!.liveSources, [LOGIN])
  assert.equal(q.loaded.doc!.navigation, 'swap')
  const node = q.loaded.doc!.pages.find(x => x.id === 'about')!.root
    .children![0]!
  assert.deepEqual(node.live, SIGN_IN)
  // an unrelated edit keeps all of it, and the comments of the file stay
  const b = await go('b', [{ op: 'setSite', name: 'Renamed' }])
  assert.ok(b.ok, JSON.stringify(b))
  q = await openProject(dir)
  assert.equal(q.loaded.doc!.name, 'Renamed')
  assert.deepEqual(q.loaded.doc!.values, [TOKEN])
  assert.deepEqual(q.loaded.doc!.liveSources, [LOGIN])
  assert.ok((await readFile(join(dir, 'site.json'), 'utf8')).includes('// '))
  // removal takes the keys out of the files
  const c = await go('c', [
    { op: 'setLive', tree: { page: 'about' }, id: 'signin', live: null },
    { op: 'setValues', values: [] },
    { op: 'setLiveSources', sources: [] },
    { op: 'setSite', navigation: null },
  ])
  assert.ok(c.ok, JSON.stringify(c))
  const text = await readFile(join(dir, 'site.json'), 'utf8')
  for (const k of ['values', 'liveSources', 'navigation'])
    assert.ok(!text.includes(`"${k}"`), k)
  assert.ok(
    !(await readFile(join(dir, 'pages/about.json'), 'utf8')).includes('"live"'),
  )
  q = await openProject(dir)
  for (const k of ['values', 'liveSources', 'navigation'])
    assert.equal(k in q.loaded.doc!, false, k)
})

test('the authoring schema names the new site keys and the live setting of a node', async () => {
  const dir = await copyFixture('site-basic')
  const p = await openProject(dir)
  const defs = (
    authoringSchema(p.registry) as {
      $defs: {
        site: { properties: Record<string, unknown> }
        plainNode: { properties: { live: { type: string } } }
        'kind.field': unknown
      }
    }
  ).$defs
  for (const k of ['values', 'liveSources', 'navigation'])
    assert.ok(defs.site.properties[k], k)
  assert.equal(defs.plainNode.properties.live.type, 'object')
  assert.ok(defs['kind.field'])
  assert.match(JSON.stringify(defs['kind.field']), /password/)
  // a field's `post` name comes from the kind's own props: nothing to edit by hand
  assert.match(JSON.stringify(defs['kind.field']), /"post"/)
})
