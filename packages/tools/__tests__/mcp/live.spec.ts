import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { find, type Node, type SiteDocument } from '@culmjs/core'
import { memoryStore, type SiteStore } from '@culmjs/core/ops'
import {
  kitRegistry,
  siteWith,
  text as line,
} from '../../../core/__tests__/kit.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { protect } from '../../src/mcp/protect.ts'

type Options = Parameters<typeof createMcpServer>[0]
const T = { page: 'home' }
const API = { name: 'api', url: 'https://api.example.com' }
const TOKEN = {
  name: 'token',
  type: 'text',
  initial: 'seed-secret',
  keep: 'view',
  secret: { backend: 'api' },
}
const FILTER = { name: 'who', type: 'text', initial: 'you', keep: 'tab' }
const LOGIN = { name: 'login', backend: 'api', path: '/login', method: 'POST' }
const SIGN_IN = {
  source: 'login',
  load: 'submit',
  send: { email: { field: 'email' } },
  then: [{ store: 'token', field: 'token' }],
}
const closers: (() => Promise<void>)[] = []
after(async () => {
  for (const c of closers) await c()
})
const broken = {
  version: 'Fake/1',
  newPage: async () => {
    throw new Error('no page')
  },
  close: async () => {},
} as never

/** One server over `store`; the sections and compact profiles never measure here, so the browser is one that cannot. */
async function connect(store: SiteStore, more: Partial<Options> = {}) {
  const server = createMcpServer({
    store,
    registry: kitRegistry(),
    site: 's',
    data: { rows: {} },
    browser: broken,
    ...more,
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  closers.push(() => client.close())
  return async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args })
    const content = r.content as { text: string }[]
    return {
      error: r.isError === true,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      json: JSON.parse(content[0]!.text) as any,
    }
  }
}
const form = (): Node => ({
  id: 'f',
  kind: 'form',
  name: 'f',
  slot: {},
  children: [
    { id: 'em', kind: 'field', name: 'em', slot: {}, props: { key: 'email' } },
  ],
})
const seed = () => siteWith([line('t', 'Hi'), form()], { backends: [API] })
const doc = async (store: SiteStore) =>
  (await store.head('s')) as { doc: SiteDocument; revision: number }

test('the default allow lets an agent declare a source for a declared backend, and keeps backends a person’s', async () => {
  const store = memoryStore({ s: seed() })
  const call = await connect(store, { allow: protect })
  const ok = await call('apply', {
    baseRevision: 0,
    key: 'a',
    ops: [
      { op: 'setValues', values: [TOKEN, FILTER] },
      { op: 'setLiveSources', sources: [LOGIN] },
      { op: 'setLive', tree: T, id: 'f', live: SIGN_IN },
    ],
  })
  assert.equal(ok.error, false, JSON.stringify(ok.json))
  assert.equal(ok.json.revision, 1)
  const stranger = await call('apply', {
    baseRevision: 1,
    key: 'b',
    ops: [
      {
        op: 'setLiveSources',
        sources: [LOGIN, { ...LOGIN, name: 'other', backend: 'evil' }],
      },
    ],
  })
  assert.equal(stranger.error, true)
  assert.equal(stranger.json.problems[0].code, 'UNKNOWN_SOURCE')
  assert.equal((await doc(store)).revision, 1)
  for (const tool of ['plan', 'apply']) {
    const r = await call(tool, {
      baseRevision: 1,
      key: 'c',
      ops: [
        {
          op: 'setBackends',
          backends: [API, { name: 'evil', url: 'https://evil.example.com' }],
        },
      ],
    })
    assert.equal(r.error, true, tool)
    assert.equal(r.json.problems[0].code, 'POLICY_VIOLATION')
  }
  const drop = await call('apply', {
    baseRevision: 1,
    key: 'd',
    ops: [{ op: 'setValues', values: [FILTER] }],
  })
  assert.equal(drop.error, true)
  assert.equal(drop.json.problems[0].code, 'INVALID_OPERATION')
  assert.equal(drop.json.problems[0].nodeId, 'f')
  assert.equal((await doc(store)).revision, 1)
})

test('catalogue sources lists backend names, no addresses, and no start for a secret', async () => {
  const store = memoryStore({
    s: siteWith([line('t', 'Hi')], {
      backends: [API],
      values: [TOKEN, FILTER] as never,
      liveSources: [LOGIN] as never,
    }),
  })
  const call = await connect(store, { allow: protect })
  const r = await call('catalogue', { what: 'sources' })
  assert.equal(r.error, false)
  const text = JSON.stringify(r.json)
  assert.ok(text.includes('"api"'))
  assert.ok(!text.includes('api.example.com'), text)
  assert.ok(!text.includes('seed-secret'), text)
  assert.ok(text.includes('"you"'))
})

test('live, values and liveSources are accepted in the full, compact and sections profiles, against one store', async () => {
  const store = memoryStore({ s: seed() })

  // full: plan/apply
  const full = await connect(store, { allow: protect })
  const a = await full('apply', {
    baseRevision: 0,
    key: 'full',
    ops: [
      { op: 'setValues', values: [TOKEN] },
      { op: 'setLiveSources', sources: [LOGIN] },
      { op: 'setLive', tree: T, id: 'f', live: SIGN_IN },
    ],
  })
  assert.equal(a.error, false, JSON.stringify(a.json))
  const planned = await full('plan', {
    baseRevision: a.json.revision,
    key: 'p',
    ops: [{ op: 'setSite', navigation: 'swap' }],
  })
  assert.equal(planned.error, false, JSON.stringify(planned.json))

  // compact: write { ops }
  const compact = await connect(store, { jsonOps: true, allow: protect })
  const b = await compact('write', {
    baseRevision: a.json.revision,
    page: 'home',
    ops: [
      { op: 'setValues', values: [TOKEN, FILTER] },
      {
        op: 'update',
        id: 'f',
        live: {
          ...SIGN_IN,
          then: [{ store: 'token', field: 'token' }, { goTo: 'home' }],
        },
      },
      {
        op: 'insert',
        node: {
          kind: 'form',
          id: 'g',
          live: { source: 'login', load: 'view', send: { x: { text: 'y' } } },
          children: [{ kind: 'field', id: 'gq', key: 'q', input: 'search' }],
        },
      },
    ],
  })
  assert.equal(b.error, false, JSON.stringify(b.json))
  let d = (await doc(store)).doc
  assert.deepEqual(d.values, [TOKEN, FILTER])
  const home = d.pages[0]!.root.children!
  assert.deepEqual(home.find(n => n.id === 'f')!.live!.then![1], {
    goTo: 'home',
  })
  assert.equal(home.find(n => n.id === 'g')!.live!.source, 'login')
  assert.equal(
    home.find(n => n.id === 'g')!.children![0]!.props!.input,
    'search',
  )
  const cleared = await compact('write', {
    baseRevision: b.json.revision,
    page: 'home',
    ops: [{ op: 'update', id: 'g', live: null }],
  })
  assert.equal(cleared.error, false, JSON.stringify(cleared.json))
  d = (await doc(store)).doc
  assert.equal(
    'live' in d.pages[0]!.root.children!.find(n => n.id === 'g')!,
    false,
  )
  const unknown = await compact('write', {
    baseRevision: cleared.json.revision,
    page: 'home',
    ops: [{ op: 'update', id: 'f', live: { ...SIGN_IN, source: 'nope' } }],
  })
  assert.equal(unknown.error, true)
  assert.equal(unknown.json.problems[0].code, 'UNKNOWN_SOURCE')

  // sections: write { jsx }
  const sections = await connect(store, { sections: true, allow: protect })
  const rev = (await doc(store)).revision
  const c = await sections('write', {
    baseRevision: rev,
    jsx: `<Site liveSources={[{ name: 'login', backend: 'api', path: '/login', method: 'POST' }, { name: 'list', backend: 'api', path: '/items' }]} values={[{ name: 'who', type: 'text', initial: 'you', keep: 'tab' }]} />
<Page path="/" title="Home">
  <Form id="f" live={{ source: 'login', load: 'submit', send: { email: { field: 'email' } }, then: [{ clear: 'who' }] }}>
    <Field id="em" key="email" input="email" />
  </Form>
  <Form id="g"><Field id="gq" key="q" input="search" /></Form>
  <Column id="rows" live={{ source: 'list', load: 'view' }}><Text id="t">Hi</Text></Column>
</Page>`,
  })
  assert.equal(c.error, false, JSON.stringify(c.json))
  d = (await doc(store)).doc
  assert.deepEqual(d.values, [FILTER])
  assert.equal(d.liveSources!.length, 2)
  const root = d.pages[0]!.root.children!
  assert.deepEqual(root.find(n => n.id === 'f')!.live!.then, [{ clear: 'who' }])
  assert.equal(root.find(n => n.id === 'rows')!.live!.source, 'list')
  assert.equal(find(d.pages[0]!.root, 'em')!.props!.input, 'email')
  // the agent could not have declared the backend it names
  assert.deepEqual(d.backends, [API])
})
