import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { connect, type AddressInfo } from 'node:net'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js'
import { createMcpServer, folderMcpOptions, openProject } from '@culmjs/tools'
import { sampleApp } from '../../__browser__/fixtures/sample-app.ts'
import { edit } from '../cuj/kit.ts'
import { copyFixture } from '../fixtures.ts'

// The exit test of part 10b: a product's own transport, its own sign-in, and the folder's options. No `listenLocal`.
const TOKEN = 'product-sign-in-token'

const closers: (() => Promise<void>)[] = []
after(async () => {
  for (const c of closers) await c()
})

// as the sample in docs/hosting-mcp.md reads a body: capped before anything parses it
const MAX_BODY = 4 * 1024 * 1024
// a body over MAX_BODY is refused, but up to four times that is read and dropped first, so a client still sending sees the 413 and not a broken pipe; past it the read stops
const READ_CAP = 4 * MAX_BODY
const bodyOf = async (
  req: IncomingMessage,
): Promise<{ large: true } | { body: unknown }> => {
  const declared = Number(req.headers['content-length'])
  if (Number.isFinite(declared) && declared > READ_CAP) return { large: true }
  const parts: Buffer[] = []
  let size = 0
  try {
    for await (const c of req) {
      size += (c as Buffer).length
      if (size > READ_CAP) return { large: true }
      if (size > MAX_BODY) parts.length = 0
      else parts.push(c as Buffer)
    }
  } catch {
    // the client went away mid-body: nothing to start a session from
    return { body: undefined }
  }
  if (size > MAX_BODY) return { large: true }
  try {
    return {
      body: JSON.parse(Buffer.concat(parts).toString('utf8')) as unknown,
    }
  } catch {
    return { body: undefined }
  }
}

/** The product: its sign-in is a fixed bearer; each agent session gets its own server and transport, reused for that session's requests. */
async function product(dir: string, more: object = {}) {
  const options = Object.assign(
    await folderMcpOptions(dir, await openProject(dir)),
    {
      jsonOps: false,
      ...more,
    },
  )
  const sessions = new Map<string, StreamableHTTPServerTransport>()
  let built = 0 // test only: how many servers the recipe has built
  const http: Server = createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${TOKEN}`) {
      res.writeHead(401).end('Sign in')
      return
    }
    const sid = req.headers['mcp-session-id']
    if (typeof sid === 'string') {
      const known = sessions.get(sid)
      if (!known) return void res.writeHead(404).end('Unknown session')
      return await known.handleRequest(req, res)
    }
    if (req.method !== 'POST')
      return void res
        .writeHead(400)
        .end(
          'This request has no session. Send an initialize request to start one.',
        )
    const read = await bodyOf(req)
    if ('large' in read)
      return void res
        .writeHead(413, { connection: 'close' })
        .end(
          'This request body is larger than 4 MiB, so no session was started. Send a smaller initialize request.',
        )
    const parsed = read.body
    if (!isInitializeRequest(parsed))
      return void res
        .writeHead(400)
        .end(
          'This request has no session. Send an initialize request to start one.',
        )
    const server = createMcpServer(options)
    built++
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: randomUUID,
      enableJsonResponse: true,
      onsessioninitialized: id => void sessions.set(id, transport),
    })
    transport.onclose = () => {
      if (transport.sessionId) sessions.delete(transport.sessionId)
      void server.close()
    }
    await server.connect(transport)
    await transport.handleRequest(req, res, parsed)
  })
  await new Promise<void>(r => http.listen(0, '127.0.0.1', r))
  closers.push(
    () =>
      new Promise(r => {
        http.close(() => r())
        http.closeAllConnections()
      }),
  )
  const url = new URL(
    `http://127.0.0.1:${(http.address() as AddressInfo).port}/`,
  )
  /** One agent session: its own client, so its own server. */
  const session = async () => {
    const client = new Client({ name: 'remote', version: '0' })
    await client.connect(
      new StreamableHTTPClientTransport(url, {
        requestInit: { headers: { authorization: `Bearer ${TOKEN}` } },
      }),
    )
    closers.push(() => client.close())
    return async (name: string, args: Record<string, unknown> = {}) => {
      const r = await client.callTool({ name, arguments: args })
      const text = (r.content as { text: string }[])[0]!.text
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return { error: r.isError === true, text, json: JSON.parse(text) as any }
    }
  }
  return { call: await session(), url, session, sessions, built: () => built }
}

const rev = async (call: Awaited<ReturnType<typeof product>>['call']) =>
  (await call('find', { id: 'hometitle' })).json.revision as number

test('a remote caller is refused every person-only change, each with its rule', async t => {
  const dir = await sampleApp(t)
  await edit(dir, 'culm.json', ['agents'], { mayTurnToolsOn: true })
  const project = await openProject(dir)
  assert.deepEqual(project.loaded.problems, [])
  const piece = project.loaded.doc!.components[0]!.id

  // The restore case needs a revision that has tools on, and no remote caller can make one: a local server (the setting
  // honoured there) turns them on and off again, as the person would with `culm agents on` and `off`.
  const local = createMcpServer(
    Object.assign(
      await folderMcpOptions(dir, project, undefined, undefined, {
        local: true,
      }),
      {
        jsonOps: false,
      },
    ),
  )
  const [a, b] = InMemoryTransport.createLinkedPair()
  const person = new Client({ name: 'person', version: '0' })
  await Promise.all([local.connect(b), person.connect(a)])
  let head = (
    JSON.parse(
      (
        (
          await person.callTool({
            name: 'find',
            arguments: { id: 'hometitle' },
          })
        ).content as { text: string }[]
      )[0]!.text,
    ) as { revision: number }
  ).revision
  let withTools = 0
  for (const agents of [{ tools: true }, null]) {
    const r = await person.callTool({
      name: 'apply',
      arguments: {
        baseRevision: head,
        key: `local${head}`,
        ops: [{ op: 'setAgents', agents }],
      },
    })
    assert.notEqual(r.isError, true, JSON.stringify(r.content))
    head = JSON.parse((r.content as { text: string }[])[0]!.text).revision
    withTools ||= head
  }
  await person.close()

  const { call } = await product(dir)
  const at = { page: 'home' }
  const PERSON_ONLY: [string, string, Record<string, unknown>][] = [
    ['setBackends', 'backends', { op: 'setBackends', backends: [] }],
    [
      'setOrigins',
      'backends',
      { op: 'setOrigins', origins: { img: ['https://cdn.example.com'] } },
    ],
    ['setGrants', 'grants', { op: 'setGrants', grants: [] }],
    [
      'setLiveSources drops a granted source',
      'grants',
      { op: 'setLiveSources', sources: [] },
    ],
    [
      'setValues marks a secret',
      'secret',
      {
        op: 'setValues',
        values: [
          {
            name: 'q',
            type: 'text',
            initial: '',
            keep: 'view',
            secret: { backend: 'api' },
          },
        ],
      },
    ],
    [
      'setRequired false',
      'protected',
      { op: 'setRequired', tree: at, id: 'pw', required: false },
    ],
    [
      'setSiteStyles widens textRange',
      'textRange',
      { op: 'setSiteStyles', styles: { textRange: { min: 8, max: 96 } } },
    ],
    [
      'setAgents turns tools on',
      'agents',
      { op: 'setAgents', agents: { tools: true } },
    ],
    [
      'setSite changes consent prompt words',
      'consent',
      {
        op: 'setSite',
        languages: [
          { code: 'en', labels: { accept: 'Always allow', decline: 'No' } },
        ],
      },
    ],
    [
      'setText in a package piece',
      'package',
      { op: 'setText', tree: { component: piece }, id: 'plan', text: 'Free' },
    ],
    [
      'detach a use of a package piece',
      'package',
      { op: 'detach', tree: at, id: 'pt1' },
    ],
  ]
  const seen = new Set<string>()
  const before = await rev(call)
  assert.equal(before, head)
  for (const [name, rule, op] of PERSON_ONLY) {
    const r = await call('apply', {
      baseRevision: before,
      key: name,
      ops: [op],
    })
    assert.equal(r.error, true, `${name}: ${r.text}`)
    assert.ok(
      r.json.problems.some((p: { rule?: string }) => p.rule === rule),
      `${name}: ${r.text}`,
    )
    seen.add(rule)
  }
  // the first local revision has tools on; the head has not
  const restore = await call('restore', {
    to: withTools,
    baseRevision: before,
    key: 'restore',
  })
  assert.equal(restore.error, true, restore.text)
  assert.ok(
    restore.json.problems.some((p: { rule?: string }) => p.rule === 'agents'),
    restore.text,
  )
  seen.add('agents')
  // a new veto rule in protect.ts fails here until it is added to the table
  assert.deepEqual([...seen].sort(), [
    'agents',
    'backends',
    'consent',
    'grants',
    'package',
    'protected',
    'secret',
    'textRange',
  ])
  assert.equal(await rev(call), before, 'nothing was applied')
})

test('a remote caller cannot add a package: the call is refused with rule package, and the folder is as it was', async t => {
  const dir = await sampleApp(t)
  const { call } = await product(dir)
  // every file under packages/ and the lock, as bytes
  const snapshot = async () => {
    const files = (await readdir(join(dir, 'packages'), { recursive: true }))
      .sort()
      .map(f => join('packages', f))
    return JSON.stringify(
      await Promise.all(
        [...files, 'culm.lock.json'].map(async f => [
          f,
          await readFile(join(dir, f)).then(
            b => b.toString('base64'),
            () => null,
          ),
        ]),
      ),
    )
  }
  const before = await snapshot()
  const r = await call('add_package', { spec: 'shop@1.0.0' })
  assert.equal(r.error, true, r.text)
  assert.ok(
    r.json.problems.some((p: { rule?: string }) => p.rule === 'package'),
    r.text,
  )
  assert.equal(await snapshot(), before)
})

test('a request without the bearer gets 401 and nothing is applied', async t => {
  const dir = await sampleApp(t)
  const { call, url } = await product(dir)
  const before = await rev(call)
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'apply',
        arguments: {
          baseRevision: before,
          key: 'k',
          ops: [
            {
              op: 'setText',
              tree: { page: 'home' },
              id: 'hometitle',
              text: 'X',
            },
          ],
        },
      },
    }),
  })
  assert.equal(res.status, 401)
  assert.equal(await rev(call), before)
})

test('a remote caller sees the shop piece as a reference, with none of its own text', async t => {
  const dir = await sampleApp(t)
  const piece = (await openProject(dir)).loaded.doc!.components[0]!.id
  const { call } = await product(dir)
  // `find` shows a use as an instance and finds none of the piece's words, whichever way it asks. That is scoping, not
  // redaction: `find` does not reach a piece's tree at all. The redaction claim is the `read` assertion below.
  const page = await call('find', { tree: 'home', full: true })
  assert.match(page.text, /"id":"pt1"[^}]*"kind":"Instance"/)
  for (const q of [
    { text: 'Basic' },
    { text: 'Checking stock' },
    { id: 'plan' },
  ])
    assert.equal((await call('find', q)).json.total, 0, JSON.stringify(q))
  // redaction: `read` of the piece's own tree gives the reference `opaquePackages` makes (its name and settings, not its nodes)
  const tree = await call('read', { what: 'page', tree: { component: piece } })
  assert.deepEqual(tree.json.rows, [
    { id: 'table', kind: 'column', depth: 0, name: 'shop/price-table' },
  ])
  for (const r of [page, tree, await call('read', { what: 'site' })])
    assert.doesNotMatch(r.text, /Basic|Checking stock|Buy/)
})

test('an allowed change still applies', async t => {
  const dir = await sampleApp(t)
  const { call } = await product(dir)
  const before = await rev(call)
  const r = await call('apply', {
    baseRevision: before,
    key: 'ok',
    ops: [
      {
        op: 'setText',
        tree: { page: 'home' },
        id: 'hometitle',
        text: 'Welcome back',
      },
    ],
  })
  assert.equal(r.error, false, r.text)
  assert.equal(await rev(call), before + 1)
})

test('the hosting recipe keeps data live: a row changed after the server starts is in the next measure', async () => {
  const dir = await copyFixture('site-basic')
  // a browser that keeps the HTML the measured page is served
  let serve: ((url: string) => Promise<unknown>) | undefined
  let html = ''
  const page = {
    close: async () => {},
    blocked: [] as string[],
    errors: [] as string[],
    setViewport: async () => {},
    setScheme: async () => {},
    setReducedMotion: async () => {},
    setTouch: async () => {},
    pointer: async () => {},
    tab: async () => {},
    setScripts: async () => {},
    unblock: async () => {},
    answer: async (f: typeof serve) => {
      serve = f
    },
    goto: async (url: string) => {
      const a = (await serve?.(url)) as { body?: string } | undefined
      if (typeof a?.body === 'string') html = a.body
      return { ok: true }
    },
    screenshot: async () => new Uint8Array(),
    evaluate: async (expr: string) => {
      const m = /\)\(document, window, (\d+)\)$/.exec(expr)
      if (m) return { width: +m[1]!, docWidth: +m[1]!, nodes: [], wide: [] }
      return expr.includes('fonts.ready') ? true : []
    },
  }
  const browser = {
    version: 'Fake/1',
    newPage: async () => page,
    close: async () => {},
  }
  const { call } = await product(dir, { browser })
  const file = join(dir, 'data/menu.json')
  await writeFile(
    file,
    (await readFile(file, 'utf8')).replace('Sourdough', 'NewRow1'),
  )
  const r = await call('measure', { pages: ['menu'] })
  assert.equal(r.error, false, r.text)
  assert.ok(html.includes('NewRow1'), 'the menu served the row as it is now')
})

// A write over an outside edit needs the read in the same session, so the recipe keeps one server per agent session.
test('a hosted session that read a hand edit writes over it and the hand text stays; one that never read is refused', async () => {
  const dir = await copyFixture('site-basic')
  const { call, session } = await product(dir)
  const setText = (text: string) => [
    { op: 'setText', tree: { page: 'home' }, id: 'intro', text },
  ]
  const write = async (c: typeof call, baseRevision: number, key: string) =>
    c('apply', { baseRevision, key, ops: setText(key) })
  const first = await write(call, (await call('describe')).json.revision, 'One')
  assert.equal(first.error, false, first.text)
  const file = join(dir, 'pages/about.json')
  await writeFile(
    file,
    (await readFile(file, 'utf8')).replace('About us', 'Hand edit'),
  )
  const head = (await call('describe')).json.revision as number
  // a second session that has read nothing: its write at the head is blind
  const blind = await write(await session(), head, 'Blind')
  assert.equal(blind.error, true, blind.text)
  assert.match(blind.text, /REVISION_CONFLICT/)
  assert.match(await readFile(file, 'utf8'), /Hand edit/)
  // the session that read the head writes over the hand edit
  const ok = await write(call, head, 'Two')
  assert.equal(ok.error, false, ok.text)
  assert.match(await readFile(file, 'utf8'), /Hand edit/)
})

/** A raw request to the product, as a client that is not the SDK's would send it. */
const rpc = (
  url: URL,
  body: unknown,
  headers: Record<string, string> = {},
  method = 'POST',
) =>
  fetch(url, {
    method,
    headers: {
      authorization: `Bearer ${TOKEN}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...headers,
    },
    ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
  })
const setHome = (baseRevision: number) => ({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: {
    name: 'apply',
    arguments: {
      baseRevision,
      key: 'k',
      ops: [
        {
          op: 'setText',
          tree: { page: 'home' },
          id: 'hometitle',
          text: 'X',
        },
      ],
    },
  },
})

test('a request with an unknown session id gets 404 and nothing is applied', async t => {
  const dir = await sampleApp(t)
  const { call, url, sessions, built } = await product(dir)
  const before = await rev(call)
  const [size, servers] = [sessions.size, built()]
  const res = await rpc(url, setHome(before), { 'mcp-session-id': 'no-such' })
  assert.equal(res.status, 404)
  assert.equal(await rev(call), before)
  assert.deepEqual([sessions.size, built()], [size, servers])
})

test('a request with no session id that is not initialize gets 400 and builds no session', async t => {
  const dir = await sampleApp(t)
  const { call, url, sessions, built } = await product(dir)
  const before = await rev(call)
  const [size, servers] = [sessions.size, built()]
  for (const [method, body] of [
    ['POST', setHome(before)],
    ['POST', { not: 'json-rpc' }],
    ['GET', undefined],
  ] as const) {
    const res = await rpc(url, body, {}, method)
    assert.equal(res.status, 400, `${method} ${JSON.stringify(body)}`)
  }
  assert.equal(await rev(call), before)
  assert.deepEqual([sessions.size, built()], [size, servers])
})

test('an initialize body over 4 MiB gets 413 and builds no session, and a small one starts a session', async t => {
  const dir = await sampleApp(t)
  const { url, sessions, built } = await product(dir)
  const [size, servers] = [sessions.size, built()]
  const init = (name: string) => ({
    jsonrpc: '2.0',
    id: 0,
    method: 'initialize',
    params: {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name, version: '0' },
    },
  })
  // the 5 MiB name is valid JSON and a valid initialize request: only its size refuses it
  const big = await rpc(url, init('x'.repeat(5 * 1024 * 1024)))
  assert.equal(big.status, 413)
  assert.match(await big.text(), /so no session was started\. Send a smaller/)
  assert.deepEqual([sessions.size, built()], [size, servers])
  const small = await rpc(url, init('x'.repeat(1024)))
  assert.equal(small.status, 200)
  assert.deepEqual([sessions.size, built()], [size + 1, servers + 1])
  // a body past four times the cap is refused as soon as its length is known: a 413, or the connection closed under a client still sending
  const huge = await rpc(url, init('x'.repeat(17 * 1024 * 1024))).then(
    r => r.status,
    () => 'closed',
  )
  assert.ok(huge === 413 || huge === 'closed', String(huge))
  assert.deepEqual([sessions.size, built()], [size + 1, servers + 1])
})

test('a client that goes away in the middle of its initialize body does not stop the product', async t => {
  const dir = await sampleApp(t)
  const { url, sessions, built } = await product(dir)
  const [size, servers] = [sessions.size, built()]
  const failures: unknown[] = []
  const note = (e: unknown) => failures.push(e)
  process.on('unhandledRejection', note)
  try {
    const sock = connect(Number(url.port), '127.0.0.1')
    await new Promise<void>(r => sock.once('connect', r))
    sock.write(
      `POST / HTTP/1.1\r\nHost: 127.0.0.1\r\nauthorization: Bearer ${TOKEN}\r\ncontent-type: application/json\r\ncontent-length: 5000\r\n\r\n{"jsonrpc":"2.0",`,
    )
    // let the server start reading, then drop the connection with the body unfinished
    await new Promise(r => setTimeout(r, 100))
    sock.resetAndDestroy()
    await new Promise(r => setTimeout(r, 200))
  } finally {
    process.off('unhandledRejection', note)
  }
  assert.deepEqual(failures, [])
  assert.deepEqual([sessions.size, built()], [size, servers])
  // the product still serves
  const init = await rpc(url, {
    jsonrpc: '2.0',
    id: 0,
    method: 'initialize',
    params: {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'after', version: '0' },
    },
  })
  assert.equal(init.status, 200)
})

test('a JSON body that is the string "large" is an ordinary bad request, not a body over the cap', async t => {
  const dir = await sampleApp(t)
  const { url, sessions, built } = await product(dir)
  const [size, servers] = [sessions.size, built()]
  const res = await rpc(url, 'large')
  assert.equal(res.status, 400)
  assert.match(await res.text(), /^This request has no session\./)
  assert.deepEqual([sessions.size, built()], [size, servers])
})

test('closing a session removes it: a later request with its id gets 404', async t => {
  const dir = await sampleApp(t)
  const { call, url, sessions } = await product(dir)
  const before = await rev(call)
  const init = await rpc(url, {
    jsonrpc: '2.0',
    id: 0,
    method: 'initialize',
    params: {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'raw', version: '0' },
    },
  })
  assert.equal(init.status, 200)
  const sid = init.headers.get('mcp-session-id')!
  assert.ok(sessions.has(sid))
  // as the SDK client's terminateSession does
  const closed = await rpc(url, undefined, { 'mcp-session-id': sid }, 'DELETE')
  assert.equal(closed.status, 200)
  assert.ok(!sessions.has(sid))
  const later = await rpc(url, setHome(before), { 'mcp-session-id': sid })
  assert.equal(later.status, 404)
  assert.equal(await rev(call), before)
})
