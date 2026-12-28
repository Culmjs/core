# Hosting the MCP server

Culm's MCP server is supported over a product's own transport and sign-in, by this recipe only. `culm mcp` itself listens on standard input and output and on `127.0.0.1`, and nothing else in Culm serves beyond the machine. The test that holds this page up is `packages/tools/__tests__/mcp/hosted.spec.ts`; it imports from `@culmjs/tools` by name and uses no `listenLocal`.

## A product that keeps its site as a folder

`folderMcpOptions` builds from a site folder what `culm mcp` serves: the store, the registry, the guards and the package redaction. It is remote unless you say otherwise. This sample is the test's server, with the product's sign-in a bearer token:

```ts
// `dir` is the site folder, `port` the product's own port, and `signedIn` the product's own check.
import { randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage } from 'node:http'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js'
import { createMcpServer, folderMcpOptions, openProject } from '@culmjs/tools'

const options = Object.assign(
  await folderMcpOptions(dir, await openProject(dir)),
  {
    jsonOps: false, // the full interface, with `read`, `apply` and `restore`, as the test serves it (`true` is the compact profile `culm mcp` has, which has no `read`)
  },
)

// a body is read through this, so its size is capped before anything parses it: `{ large: true }` once it passes MAX_BODY bytes, `{ body: undefined }` if it is not JSON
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

// one server and transport for each agent session, kept for that session's requests.
// Nothing here expires an idle session: prune this map (and close the transport) by your own policy, or it grows with every agent that connects
const sessions = new Map<string, StreamableHTTPServerTransport>()

createServer(async (req, res) => {
  if (!signedIn(req)) return void res.writeHead(401).end('Sign in') // the product's own check
  const sid = req.headers['mcp-session-id']
  if (typeof sid === 'string') {
    const known = sessions.get(sid)
    if (!known) return void res.writeHead(404).end('Unknown session')
    return await known.handleRequest(req, res)
  }
  // no session yet: only an initialize request starts one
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
}).listen(port)
```

The options object reads the folder's data live (`data` is a getter), so extend it with `Object.assign`, not a spread: a spread copies `data` once. With the options' `snapshot`, `measure`, `render` and `build` still read the folder live through a spread; what it freezes is `options.data` itself, which your own code then sees as it was when you spread, and which the server reads to compare the boxes a visitor must tick before and after a write ([mcp.md](mcp.md)): with old rows that warning can be wrong or missing. It also reads it without a snapshot, and for a `render` of a node whose head cannot be read.

A package the site uses that is changed, or approved, after `folderMcpOptions` was built refuses `measure`, `render`, `describe` and `build` in every session of those options, with `POLICY_VIOLATION`, until the options are built again: the registry they carry was made from the packages as they were. A package the site does not use is not looked at. A hand edit to `analytics`, `head` or `features.gpu` in `culm.json` after startup likewise refuses reads, writes, `measure`, `render` and `build` until the options are built again.

The sign-in comes first: a request that is not signed in never reaches a server, and nothing is applied (the test checks a 401 and an unchanged revision). The options are built once; the sample builds a server only for an initialize request with no session id (any other request without one is refused with 400, and an unknown session id with 404), and reuses it for that session's requests, the way `listenLocal` does. It reads that first body itself, so it caps it: a body over 4 MiB is refused with 413 and nothing is built; past 16 MiB it stops reading, so the client may see the connection closed instead (the SDK's own reader, which has the same cap, is not used once the body is passed in).

**Keep one server for each agent session, not one for each request.** A server remembers what its session has read of the folder. A write over an outside edit (a hand edit of the folder) is accepted only from a session that read that edit, so a server built for each request has read nothing when the write arrives, and every write is refused once the folder has been edited by hand. A session that never read the head is refused the same way, which is the protection. `listenLocal` drops idle sessions. The session map in the recipe has no idle expiry of its own, so a product must close and delete a session by its own policy, or the map grows with every agent that connects.

### What the flag means

Do not pass `{ local: true }`. Without it every caller is an agent, and the `mayTurnToolsOn` setting in `culm.json` is never read, so it is off for every remote caller (owner ruling 21). `culm mcp` is the one caller that passes it. Turning tools on is a person's change: they make it locally with `culm agents on`, or through the product's own interface (see below).

A remote caller is refused each person-only change, each with its rule: `backends`, `grants`, `secret`, `consent`, `protected`, `textRange`, `agents` and `package` ([the rules](mcp.md)). The test applies one op for each, including turning tools on and `restore` to a revision that has them on, and checks that nothing was applied.

### What a remote caller does not read

A package's own pieces are shown to a remote caller as a reference: the piece's name and settings, not its nodes. `find` does not look inside a piece at all, so it finds none of its words. `read` with `what: 'page'` and `tree: { component: <id> }` returns the reference, and that is where the redaction shows. A remote `find` therefore shows a use of a piece as an instance and nothing of its text, and `read` shows the reference with none of the piece's own text. The test asserts both.

## A product with its own store and no packages

Build the server over your store and pass the two guards:

```ts
import { createMcpServer, protect, toolsOnGuard } from '@culmjs/tools'

const server = createMcpServer({
  store,
  registry,
  site: 'main',
  data: { rows: {} }, // the rows of the site's data sources, by name
  jsonOps: true,
  allow: (op, doc, head) =>
    protect(op, doc, head) ?? toolsOnGuard(op, doc, head),
})
```

This never reads `mayTurnToolsOn`, so it is the remote setting. **Leaving `allow` out removes the protection**: a caller could then change backends, grants, secrets and the rest, turn tools on, and widen the text range. Nothing else in `createMcpServer` supplies it.

## A product with its own store and packages

Outside this recipe. The guard that keeps a package's pieces as approved and the redaction that hides their text are not exported, and they need the folder's file map, which `folderMcpOptions` reads from a folder. Keep the site as a folder.

## A person's change in a hosted product

A person's change is made by the product's own interface calling core directly, not through this server. The product owns the proof that a person made it. Culm records that a revision came from Culm or from a hand edit, not from whom.

## Not in Culm

- Identity, accounts, and audit of who called.
- A transport: the product brings its own, and its own sign-in.
- `add_package` for a remote caller. It is local only: without `{ local: true }` the tool is not offered, and a call is refused with rule `package`. A person adds a package with `culm add`.
- A remote caller can still reach network `fetch` of fonts, icons and images, `build`, `measure` and `render`. Remote font, icon and image fetch is still open; it will be decided in a later release. Whether the rest should be off in remote mode is open ([stage-10b-exit.md](stage-10b-exit.md)).
