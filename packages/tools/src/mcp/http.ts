import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage } from 'node:http'
import type { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js'

// A request of 1,000,000 characters written as \uXXXX escapes is about 6 MB; core's own limit refuses what is too long.
const MAX_BODY = 8 * 1024 * 1024
const SESSION_TTL_MS = 30 * 60 * 1000
const MAX_SESSIONS = 64

class BodyTooLarge extends Error {
  constructor() {
    super('too large')
  }
}

// A client that is still sending when the 413 arrives may see a broken pipe in place of the status,
// so a body over the limit is read to its end and dropped; past READ_CAP the server stops reading.
const READ_CAP = 4 * MAX_BODY

const body = async (req: IncomingMessage): Promise<unknown> => {
  const declared = Number(req.headers['content-length'])
  if (Number.isFinite(declared) && declared > READ_CAP) throw new BodyTooLarge()
  const parts: Buffer[] = []
  let size = 0
  for await (const c of req) {
    size += (c as Buffer).length
    if (size > READ_CAP) throw new BodyTooLarge()
    if (size > MAX_BODY) parts.length = 0
    else parts.push(c as Buffer)
  }
  if (size > MAX_BODY) throw new BodyTooLarge()
  return JSON.parse(Buffer.concat(parts).toString('utf8'))
}

/**
 * Serves MCP on 127.0.0.1 behind Host, Origin and bearer-token checks.
 * Session mode: a Server connects to one transport and a stateless transport
 * is single-use, so each `initialize` without a session id gets its own
 * transport and its own `make()` Server; later requests route by session id.
 */
export async function listenLocal(
  make: () => Server,
  port: number,
  log: (line: string) => void = line => process.stderr.write(`${line}\n`),
): Promise<{ port: number; token: string; close(): Promise<void> }> {
  const token = randomBytes(32).toString('hex')
  const want = Buffer.from(`Bearer ${token}`)
  const sessions = new Map<
    string,
    {
      transport: StreamableHTTPServerTransport
      server: Server
      lastUsed: number
    }
  >()
  const servers = new Set<Server>()
  const dropSession = async (id: string) => {
    const entry = sessions.get(id)
    if (!entry) return
    sessions.delete(id)
    servers.delete(entry.server)
    await entry.transport.close().catch(() => {})
    await entry.server.close().catch(() => {})
  }
  const pruneSessions = async (limit = MAX_SESSIONS) => {
    const cutoff = Date.now() - SESSION_TTL_MS
    for (const [id, entry] of sessions)
      if (entry.lastUsed < cutoff) await dropSession(id)
    while (sessions.size >= limit) {
      const oldest = sessions.keys().next().value
      if (!oldest) break
      await dropSession(oldest)
    }
  }
  const sweeper = setInterval(
    () => void pruneSessions(MAX_SESSIONS + 1),
    60_000,
  )
  sweeper.unref()
  let bound = 0

  const http = createServer(async (req, res) => {
    const refuse = (status: number) =>
      res
        .writeHead(status, {
          'content-type': 'text/plain',
          ...(status === 413 ? { connection: 'close' } : {}),
        })
        .end('Refused')
    const hosts = req.rawHeaders.filter(
      (h, i) => i % 2 === 0 && h.toLowerCase() === 'host',
    )
    if (hosts.length > 1) return refuse(400)
    const host = req.headers.host
    const got = Buffer.from(req.headers.authorization ?? '')
    const ok =
      (host === `127.0.0.1:${bound}` || host === `localhost:${bound}`) &&
      req.headers.origin === undefined &&
      got.length === want.length &&
      timingSafeEqual(got, want)
    if (!ok) return refuse(403)

    try {
      const sid = req.headers['mcp-session-id']
      if (typeof sid === 'string') {
        const entry = sessions.get(sid)
        if (!entry) return refuse(404)
        entry.lastUsed = Date.now()
        // Keep Map order in LRU order so active sessions are not evicted first.
        sessions.delete(sid)
        sessions.set(sid, entry)
        return await entry.transport.handleRequest(req, res)
      }
      if (req.method !== 'POST') return refuse(400)
      const parsed = await body(req)
      if (!isInitializeRequest(parsed)) return refuse(400)
      await pruneSessions()
      const server = make()
      const t: StreamableHTTPServerTransport =
        new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: id => {
            sessions.set(id, {
              transport: t,
              server,
              lastUsed: Date.now(),
            })
            if (sessions.size > MAX_SESSIONS)
              void pruneSessions(MAX_SESSIONS + 1)
          },
          maxRequestBodySize: MAX_BODY,
        })
      servers.add(server)
      t.onclose = () => {
        if (t.sessionId) sessions.delete(t.sessionId)
        servers.delete(server)
      }
      try {
        await server.connect(t)
        await t.handleRequest(req, res, parsed)
      } finally {
        // a failed initialize, or a throw, opened no session: nothing else will close this transport
        if (!t.sessionId) await t.close().catch(() => {})
      }
    } catch (e) {
      if (!res.headersSent) refuse(e instanceof BodyTooLarge ? 413 : 400)
      else res.end()
    }
  })
  await new Promise<void>((resolve, reject) => {
    http.once('error', reject)
    http.listen(port, '127.0.0.1', () => {
      bound = (http.address() as { port: number }).port
      resolve()
    })
  })
  log(`MCP token: ${token}`)

  return {
    port: bound,
    token,
    async close() {
      clearInterval(sweeper)
      http.closeAllConnections()
      await Promise.all([
        new Promise<void>(r => http.close(() => r())),
        ...[...servers].map(s => s.close().catch(() => {})),
      ])
    },
  }
}
