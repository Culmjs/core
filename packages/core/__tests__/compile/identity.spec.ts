import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { FRAMEWORK_VERSION, buildIdentity } from '../../src/compile/index.ts'
import { SCRIPTS_DIGEST } from '../../src/scripts/scriptsMin.ts'
import { API_VERSION, createRegistry } from '../../src/registry/index.ts'
import { agentRegistry, pressTool, siteWith, text } from '../kit.ts'

const plug = (version = 1, name = 'p') => ({
  name,
  version,
  api: [API_VERSION],
  runs: ['build' as const],
  trust: 'declarative' as const,
})
const reg = (version = 1) => {
  const r = createRegistry()
  r.use(plug(version))
  return r
}
const doc = () => siteWith([text('t', 'Hi')])
const data = { rows: { a: [{ n: 1 }, { n: 2 }] } }
const files = [{ path: 'fonts/a.woff2', sha256: 'aa' }]

test('equal inputs give equal identities', async () => {
  const a = await buildIdentity(doc(), data, reg(), files)
  const b = await buildIdentity(doc(), structuredClone(data), reg(), files)
  assert.match(a, /^[0-9a-f]{64}$/)
  assert.equal(a, b)
})

test('a changed row, a changed document, a changed file hash and a changed plug-in version each change it', async () => {
  const base = await buildIdentity(doc(), data, reg(), files)
  const other = [
    await buildIdentity(
      doc(),
      { rows: { a: [{ n: 1 }, { n: 3 }] } },
      reg(),
      files,
    ),
    await buildIdentity(siteWith([text('t', 'Bye')]), data, reg(), files),
    await buildIdentity(doc(), data, reg(), [
      { path: 'fonts/a.woff2', sha256: 'bb' },
    ]),
    await buildIdentity(doc(), data, reg(2), files),
    await buildIdentity(doc(), { ...data, values: { x: 1 } }, reg(), files),
    await buildIdentity(doc(), data, reg()),
  ]
  for (const o of other) assert.notEqual(o, base)
})

test('rows in another order are another build', async () => {
  const swapped = { rows: { a: [{ n: 2 }, { n: 1 }] } }
  assert.notEqual(
    await buildIdentity(doc(), data, reg()),
    await buildIdentity(doc(), swapped, reg()),
  )
})

test('the order of the files passed does not matter', async () => {
  const f2 = [{ path: 'assets/b.png', sha256: 'cc' }, ...files]
  assert.equal(
    await buildIdentity(doc(), data, reg(), f2),
    await buildIdentity(doc(), data, reg(), [...f2].reverse()),
  )
})

test('rows no JSON text can hold reject with a clear error', async () => {
  const cyc: Record<string, unknown> = {}
  cyc.self = cyc
  for (const rows of [{ a: [cyc] }, { a: [{ n: 1n }] }]) {
    await assert.rejects(
      buildIdentity(doc(), { rows }, reg()),
      (e: Error) =>
        e instanceof Error &&
        /cannot be hashed/.test(e.message) &&
        !(e instanceof TypeError),
    )
  }
})

test('FRAMEWORK_VERSION equals the version in packages/core/package.json', () => {
  const pkg = JSON.parse(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
  ) as { version: string }
  assert.equal(FRAMEWORK_VERSION, pkg.version)
})

test('a plug-in with another name, same version, is another build', async () => {
  const named = (name: string) => {
    const r = createRegistry()
    r.use(plug(1, name))
    return r
  }
  assert.notEqual(
    await buildIdentity(doc(), data, named('p'), files),
    await buildIdentity(doc(), data, named('q'), files),
  )
})

test('rows nested past the stack limit of JSON reject with the same clear error', async () => {
  let deep: Record<string, unknown> = { n: 1 }
  for (let i = 0; i < 20000; i++) deep = { z: deep }
  await assert.rejects(
    buildIdentity(doc(), { rows: { a: [deep] } }, reg()),
    (e: Error) => e instanceof Error && /cannot be hashed/.test(e.message),
  )
})

test('two files with one path give the same identity in either order', async () => {
  const dup = [
    { path: 'fonts/a.woff2', sha256: 'aa' },
    { path: 'fonts/a.woff2', sha256: 'bb' },
  ]
  assert.equal(
    await buildIdentity(doc(), data, reg(), dup),
    await buildIdentity(doc(), data, reg(), [...dup].reverse()),
  )
})

test('what is hashed is the JSON form of the rows and values: a function value, a Date and its ISO text, null and no values do not tell builds apart', async () => {
  const at = new Date('2026-01-02T03:04:05.000Z')
  const same = async (a: object, b: object) =>
    assert.equal(
      await buildIdentity(doc(), a as never, reg()),
      await buildIdentity(doc(), b as never, reg()),
    )
  await same(
    { rows: { a: [{ n: 1, f: () => 1 }] } },
    { rows: { a: [{ n: 1 }] } },
  )
  await same(
    { rows: { a: [{ at }] } },
    { rows: { a: [{ at: at.toISOString() }] } },
  )
  await same(
    { rows: { a: [{ m: new Map([[1, 2]]) }] } },
    { rows: { a: [{ m: {} }] } },
  )
  await same({ ...data, values: null }, data)
})

test('a changed shipped script changes the identity', async () => {
  const real = await buildIdentity(doc(), data, reg(), files)
  const same = await buildIdentity(doc(), data, reg(), files, SCRIPTS_DIGEST)
  const other = await buildIdentity(doc(), data, reg(), files, 'different')
  assert.equal(real, same)
  assert.notEqual(real, other)
})

test('the tool script’s text is part of the identity of a site with tools, and of no other', async () => {
  const on = {
    ...siteWith([pressTool('go')]),
    agents: { tools: true as const },
  }
  const off = { ...on, agents: undefined }
  const id = (d: typeof on | typeof off, code?: string) =>
    buildIdentity(d, data, agentRegistry(code), files)
  const a = await id(on, 'void 0')
  assert.notEqual(a, await id(on, 'void 1'))
  assert.equal(a, await id(on, 'void 0'))
  // with no tool script, the plug-in's name and version alone, as before
  assert.notEqual(a, await id(on))
  // a plug-in of the same name and version that declares nothing more
  const bare = createRegistry()
  bare.use(plug(1, 'agent'))
  assert.equal(await id(on), await buildIdentity(on, data, bare, files))
  assert.equal(await id(off, 'void 0'), await id(off))
  assert.equal(await id(off, 'void 1'), await id(off))
})

test('compile options from outside the document, such as analytics and head, change it; none or empty keep it', async () => {
  const base = await buildIdentity(doc(), data, reg(), files)
  for (const empty of [
    {},
    { analytics: undefined },
    { analytics: undefined, head: undefined },
    { fn: () => 1 },
  ])
    assert.equal(
      await buildIdentity(doc(), data, reg(), files, undefined, empty),
      base,
    )
  const plausible = {
    analytics: {
      plausible: { domain: 'a.example', api: 'https://plausible.io' },
    },
  }
  const tagged = await buildIdentity(
    doc(),
    data,
    reg(),
    files,
    undefined,
    plausible,
  )
  assert.notEqual(tagged, base)
  const head = {
    head: [{ meta: { name: 'google-site-verification', content: 'x' } }],
  }
  assert.notEqual(
    await buildIdentity(doc(), data, reg(), files, undefined, head),
    base,
  )
  assert.notEqual(
    await buildIdentity(doc(), data, reg(), files, undefined, {
      favicon: 'favicon.ico',
    }),
    base,
  )
})
