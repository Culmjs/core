import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

export type BackendCall = { path: string; auth?: string; body?: unknown }

/**
 * A stand-in web service for the live script's browser tests, on a port of its own so the page and the service are cross-origin.
 * It answers CORS preflights (not counted in `calls`) and records every other request with its path and query, its
 * Authorization header and its parsed JSON body. `url` is `http://localhost:<port>`, the one plain-http origin a site may declare.
 *
 * - `POST /login`: `{token:'t-1'}` for the password `ok`, else 401.
 * - `GET /items?q&page`: 401 without `Bearer t-1`, else `{rows:[...]}`.
 * - `POST /save`: the JSON body back. `GET /html`: `text/html`. `GET /big`: 50,000 rows. `GET /bad-link`: rows whose `url` is `javascript:alert(1)` and two disguised spellings of it, then a good `https:` and a good `mailto:` row.
 * `GET /bad-image`: rows whose `url` is a `data:` image and a `javascript:` address, then a good `https:` image.
 * `GET /orders`: one row, with no sign-in (a source a framed island has not been granted). Any other path is a 404, and `calls` has it.
 * `delay` holds milliseconds by path, or by path and query (`/items?q=a&page=0`, which wins over the path alone).
 */
export async function startBackend(o: { delay?: Record<string, number> } = {}) {
  const calls: BackendCall[] = []
  const server = createServer((req, res) => {
    res.setHeader('access-control-allow-origin', '*')
    res.setHeader('access-control-allow-headers', 'authorization, content-type')
    res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS')
    if (req.method === 'OPTIONS') return void res.writeHead(204).end()
    const chunks: Buffer[] = []
    req.on('data', c => chunks.push(c as Buffer))
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://backend.test')
      const raw = Buffer.concat(chunks).toString()
      let body: unknown
      try {
        body = raw ? JSON.parse(raw) : undefined
      } catch {
        body = raw
      }
      const auth = req.headers.authorization
      calls.push({
        path: req.url ?? '/',
        ...(auth ? { auth } : {}),
        ...(body === undefined ? {} : { body }),
      })
      const json = (status: number, v: unknown) =>
        res
          .writeHead(status, { 'content-type': 'application/json' })
          .end(JSON.stringify(v))
      const answer = () => {
        const q = url.searchParams.get('q') ?? ''
        const page = url.searchParams.get('page') ?? '0'
        if (url.pathname === '/login' && req.method === 'POST')
          return (body as { password?: string } | undefined)?.password === 'ok'
            ? json(200, { token: 't-1' })
            : json(401, { error: 'no' })
        if (url.pathname === '/items')
          return auth === 'Bearer t-1'
            ? json(200, {
                rows: [0, 1, 2].map(i => ({
                  title: `item ${q}/${page}/${i}`,
                  url: `https://example.com/${i}`,
                })),
              })
            : json(401, { error: 'sign in' })
        if (url.pathname === '/save') return json(200, body)
        if (url.pathname === '/orders')
          return json(200, { rows: [{ title: 'order 1' }] })
        if (url.pathname === '/queue') {
          // the same two rows twice, then a new one on top
          const n = calls.filter(c => c.path === '/queue').length
          return json(200, {
            rows: [...(n > 2 ? ['c'] : []), 'a', 'b'].map(title => ({ title })),
          })
        }
        if (url.pathname === '/updates') {
          const first = calls.filter(c => c.path === '/updates').length === 1
          return json(200, {
            rows: [
              { title: first ? 'before' : 'after', url: 'https://example.com/a' },
              { title: 'other', url: first ? 'https://example.com/b' : '' },
              ...(first ? [{ title: 'gone' }] : []),
            ],
          })
        }
        if (url.pathname === '/html')
          return void res
            .writeHead(200, { 'content-type': 'text/html' })
            .end('<p id="from-reply">hi</p><img src="x" onerror="alert(1)">')
        if (url.pathname === '/big')
          return json(200, {
            rows: Array.from({ length: 50_000 }, (_, i) => ({ title: `r${i}` })),
          })
        if (url.pathname === '/bad-link')
          return json(200, {
            rows: [
              { title: 'bad', url: 'javascript:alert(1)' },
              { title: 'cased', url: ' JaVaScRiPt:alert(1)' },
              { title: 'tabbed', url: 'java\tscript:alert(1)' },
              { title: 'web', url: 'https://example.com/a?b=1' },
              { title: 'mail', url: 'mailto:a@b.test' },
            ],
          })
        if (url.pathname === '/bad-image')
          return json(200, {
            rows: [
              { title: 'data', url: 'data:image/svg+xml,<svg/>' },
              { title: 'script', url: 'javascript:alert(1)' },
              { title: 'good', url: 'https://example.com/p.png' },
            ],
          })
        json(404, {})
      }
      const wait = o.delay?.[req.url ?? ''] ?? o.delay?.[url.pathname]
      if (wait) setTimeout(answer, wait)
      else answer()
    })
  })
  // a connection that never sends a request (a `preconnect`), and an upgrade (a WebSocket) are not requests: they are counted here
  let connections = 0
  server.on('connection', () => void connections++)
  server.on('upgrade', (req, socket) => {
    calls.push({ path: `UPGRADE ${req.url ?? '/'}` })
    socket.destroy()
  })
  // no host: both loopback addresses, so `localhost` reaches it however the browser resolves it
  await new Promise<void>(r => server.listen(0, r))
  const port = (server.address() as AddressInfo).port
  return {
    url: `http://localhost:${port}`,
    port,
    calls,
    /** TCP connections the service has accepted, requests or not. */
    connections: () => connections,
    close: () =>
      new Promise<void>(r => {
        server.closeAllConnections()
        server.close(() => r())
      }),
  }
}
