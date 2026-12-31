import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import type { ServerResponse } from 'node:http'
import { constants, createReadStream, existsSync, watch } from 'node:fs'
import type { FSWatcher, Stats } from 'node:fs'
import {
  lstat,
  open,
  readdir,
  readFile,
  readlink,
  stat,
} from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { compileSite, policyHeader, policyMeta } from '@culmjs/core'
import { shown } from '@culmjs/core/internal/projection'
import {
  cacheProblems,
  everyProblem,
  fontProblems,
  redirectFileProblems,
  slugProblems,
} from '../build/bundle.ts'
import { pagesInMemory } from '../build/pageCache.ts'
import { inside, media, refusal, resolveFile } from '../folder/files.ts'
import { linkedHistory, NO_LINK } from '../folder/links.ts'
import { openProject, type Project } from '../folder/project.ts'
import type { Located } from '../folder/plugins.ts'
import { withFolderLock, writeAtomic } from '../folder/store.ts'
import { trackerOptions, widenedNotice } from '../folder/trackers.ts'
import { packagesOf } from '../packages/view.ts'
import { authoringSchema } from '../schema/authoring.ts'
import {
  decodePathSegments,
  MIME,
  mediaAddresses,
  mediaPictures,
  NO_SCRIPTS,
} from '../shared.ts'
import { CLIENT_SCRIPT } from './client.ts'

const PAUSE_MS = 50
/** The key of the page for an unknown address: no request path is empty. */
const NOT_FOUND = ''
const clientHash = `'sha256-${createHash('sha256').update(CLIENT_SCRIPT).digest('base64')}'`

// A replacement can keep the size and mtime. An in-place copy can keep the inode too.
const details = (s: Stats) => `${s.size} ${s.mtimeMs} ${s.ino} ${s.ctimeMs}`

/** One asset or font, including the target of a symbolic link. */
export async function mediaStamp(path: string) {
  const ls = await lstat(path).catch(() => undefined)
  if (!ls) return
  if (!ls.isSymbolicLink()) return details(ls)
  const target = await readlink(path).catch(() => '')
  const st = await stat(path).catch(() => undefined)
  return `link:${target} ${st ? details(st) : 'broken'}`
}

/** The site's policy with what the dev client needs: its own script, and `fetch` to this server for its event stream. */
const forDev = (policy: string) =>
  policy
    .replace(
      /script-src ([^;]*)/,
      (_, v: string) =>
        `script-src ${v === "'none'" ? clientHash : `${clientHash} ${v}`}`,
    )
    .replace(
      /connect-src ([^;]*)/,
      (_, v: string) =>
        `connect-src ${v === "'none'" ? "'self'" : v.includes("'self'") ? v : `'self' ${v}`}`,
    )

/**
 * Serves the project on 127.0.0.1 (no other address, no option). Pages come from the last good compile held in memory; a save that
 * does not compile leaves them as they are and sends `problems`, a good one swaps them in whole and sends `reload`.
 */
export async function startDev(
  dir: string,
  options: { port?: number; plugins?: readonly string[] } = {},
): Promise<{
  url: string
  port: number
  address: string
  close(): Promise<void>
  /** Set when the site loads a vendor script: the notice `culm dev` prints at its start (it follows the project as it is edited). */
  readonly notice?: string
}> {
  const root = resolve(dir)
  let pages = new Map<string, string>() // `/` or `/slug` -> html
  let assets = new Map<string, string>()
  let moved = new Map<string, string>() // old address, decoded -> new one
  let policy = `script-src ${clientHash}; worker-src 'none'`
  let assetPolicy = NO_SCRIPTS
  let problems: Located[] = []
  let outDir = resolve(root, 'dist')
  const clients = new Set<ServerResponse>()
  const send = (res: ServerResponse, event: string, data: unknown) => {
    if (res.destroyed || res.writableEnded) {
      clients.delete(res)
      return
    }
    try {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    } catch {
      clients.delete(res)
    }
  }
  const broadcast = (event: string, data: unknown) => {
    for (const c of [...clients]) send(c, event, data)
  }

  /** The text of every source file, package state, problems, and the metadata and link targets of assets and fonts. */
  const stamp = async (project: Project) => {
    const media: string[] = []
    for (const d of ['assets', 'fonts'])
      for (const n of await readdir(join(root, d), { recursive: true }).catch(
        () => [],
      )) {
        const entry = await mediaStamp(join(root, d, n))
        if (entry !== undefined) media.push(`${d}/${n} ${entry}`)
      }
    const pkgs = [...packagesOf(project.registry).values()]
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      .map(p => [p.name, p.status, p.current, p.approved ?? ''])
    return JSON.stringify([
      project.loaded.files.map(f => [f.path, f.text]),
      pkgs,
      project.plugins.loaded.map(p => p.hash),
      project.loaded.problems,
      media.sort(),
    ])
  }
  const reuse = pagesInMemory()
  let last = ''
  let notice: string | undefined

  async function reload(): Promise<void> {
    try {
      const project = await openProject(root, { plugins: options.plugins })
      const now = await stamp(project)
      // the file system may report one save in two bursts more than the pause apart; the second finds nothing new
      const same = now === last
      last = now
      if (same) return
      outDir = resolve(root, project.config.out)
      // the schema follows the registry (blocks/, culm.json); the watcher ignores this file
      const schema = `${JSON.stringify(authoringSchema(project.registry), null, 2)}\n`
      const schemaFile = join(root, 'culm.schema.json')
      const linked = await linkedHistory(root)
      let unwritten: string | undefined
      if (
        !linked &&
        (await readFile(schemaFile, 'utf8').catch(() => '')) !== schema
      )
        // only an editor reads the schema: the site is served without it, also from a folder that takes no lock
        await withFolderLock(root, () =>
          writeAtomic(root, 'culm.schema.json', schema),
        ).catch(e => {
          unwritten = `culm.schema.json is out of date: ${e instanceof Error ? e.message : String(e)}`
        })
      const { loaded } = project
      notice =
        [
          widenedNotice(
            project.config.analytics,
            loaded.doc?.origins?.img !== undefined,
          ),
          unwritten,
        ]
          .filter(Boolean)
          .join('\n') || undefined
      let next: Map<string, string> | undefined
      let found: Located[] = [
        ...(linked ? [linked] : []),
        ...(await everyProblem(project)).filter(
          p => p.message !== linked?.message,
        ),
      ]
      if (loaded.doc && !found.length) {
        const files = await media(root)
        const site = compileSite(
          loaded.doc,
          {
            registry: project.registry,
            data: loaded.data,
            links: project.links,
            availableMedia: mediaAddresses(files.hashes),
            pictures: mediaPictures(files.hashes),
            fonts: project.held.fonts,
            icons: project.held.icons,
            ...(project.config.limits ? { limits: project.config.limits } : {}),
            ...(project.config.favicon
              ? { favicon: project.config.favicon }
              : {}),
            ...trackerOptions(project.config),
          },
          { ...project.config.features, reuse: reuse(project) },
        )
        found = [
          ...slugProblems(loaded.doc, loaded),
          ...cacheProblems(loaded.doc, loaded, project.config.host),
          ...redirectFileProblems(loaded.doc, loaded, project.config),
          ...site.problems.map(p => loaded.map.locateProblem(p)),
          ...[...files.refused].map(([rel, why]) => refusal(rel, why)),
          ...fontProblems(site.files, files.hashes, loaded, project.held.fonts),
        ]
        if (!found.length) {
          const content = new Map(site.files.map(f => [f.path, f.content]))
          // a dev page or asset never sends violation reports to the site's backend
          const basePolicy = policyHeader({ policy: site.policy })
          const devMeta = forDev(site.policy)
          const devPolicy = forDev(basePolicy)
          content.delete('_headers')
          next = new Map(
            site.manifest.pages.map(({ path }) => {
              const html = content
                .get(path)!
                .replace(policyMeta(site.policy), policyMeta(devMeta))
              content.delete(path)
              return [
                path === 'index.html'
                  ? '/'
                  : path === '404.html'
                    ? NOT_FOUND
                    : `/${path.slice(0, -'/index.html'.length)}`,
                html,
              ]
            }),
          )
          policy = devPolicy
          assetPolicy = basePolicy
          assets = content
          moved = new Map(
            site.redirects?.map(r => [decodeURIComponent(r.from), r.to]),
          )
        }
      }
      if (!found.length && !loaded.doc)
        found = [
          {
            code: 'INVALID_DOCUMENT',
            message: 'The project could not be loaded.',
          },
        ]
      problems = found
      if (next) pages = next
    } catch (e) {
      problems = [
        {
          code: 'INVALID_DOCUMENT',
          message: `The project could not be read: ${e instanceof Error ? e.message : String(e)}`,
        },
      ]
    }
    // the overlay shows these: no character of the project may change what the person reads
    problems = JSON.parse(JSON.stringify(problems), (_, v) =>
      typeof v === 'string' ? shown(v) : v,
    ) as Located[]
    if (problems.length) broadcast('problems', problems)
    else broadcast('reload', {})
  }

  let timer: NodeJS.Timeout | undefined
  let chain: Promise<void> = Promise.resolve()
  const schedule = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      chain = chain.then(reload, reload)
    }, PAUSE_MS)
  }
  const ignored = (name: string) => {
    const p = resolve(root, name)
    const top = name.split(/[\\/]/)[0]
    return (
      top === '.culm' ||
      top === 'node_modules' ||
      name === 'culm.schema.json' ||
      p === outDir ||
      inside(outDir, p)
    )
  }
  /** When the watcher last saw a change. */
  let seen = 0
  let watcher: FSWatcher | undefined = watch(
    root,
    { recursive: true },
    (_e, name) => {
      seen = performance.now()
      if (name && !ignored(name.toString())) schedule()
    },
  )
  watcher.on('error', () => {})
  // a plug-in being written may stand anywhere; inside the project the watcher above sees it too, and one save is one reload
  const pluginWatchers = (options.plugins ?? [])
    .map(folder => resolve(root, folder))
    .filter(folder => existsSync(folder))
    .map(folder =>
      watch(folder, { recursive: true }, (_e, name) => {
        if (!name || !/(^|[\\/])node_modules([\\/]|$)/.test(name.toString()))
          schedule()
      }).on('error', () => {}),
    )
  // macOS: `watch` returns before the file events begin, and a save in between is never reported. So the first load waits (2 s at most) until
  // the watcher has seen a change, the mode of culm.json set to what it is, and the events of that are over.
  if (process.platform === 'darwin') {
    // one handle, no link followed: the mode read and the mode set are those of one file of the project
    const file = await open(
      join(root, 'culm.json'),
      NO_LINK | constants.O_NONBLOCK,
    ).catch(() => undefined)
    try {
      const at = await file?.stat()
      const from = performance.now()
      for (let now = from; at?.isFile() && now < from + 2000;) {
        if (!seen) await file!.chmod(at.mode & 0o7777).catch(() => {})
        else if (now > seen + 100) break
        await new Promise(r => setTimeout(r, 20))
        now = performance.now()
      }
    } finally {
      await file?.close()
    }
    clearTimeout(timer)
  }
  // the first load, once every later save is seen; its event goes to nobody
  chain = chain.then(reload)
  await chain

  const page = (html: string) => {
    const at = html.lastIndexOf('</body>')
    const tag = `<script>${CLIENT_SCRIPT}</script>`
    return at < 0 ? html + tag : html.slice(0, at) + tag + html.slice(at)
  }
  const end = (res: ServerResponse, status: number, body = '') =>
    res
      .writeHead(status, {
        'content-type': 'text/plain; charset=utf-8',
        'x-content-type-options': 'nosniff',
      })
      .end(body || (status === 404 ? 'Not found' : 'Refused'))

  async function file(res: ServerResponse, base: string, rest: string) {
    // the same rule as build and check, on every request: a link can change while dev runs
    const real = await resolveFile(root, base, rest)
    if (!real) return end(res, 404)
    try {
      const ext = extname(real).toLowerCase()
      const { size } = await stat(real)
      res.writeHead(200, {
        'content-type': MIME[ext] ?? 'application/octet-stream',
        'content-length': size,
        'content-security-policy': assetPolicy,
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-cache',
        ...(ext === '.svg'
          ? {
              'content-security-policy':
                "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'",
            }
          : {}),
      })
      // no more than the length just sent, if the file grows meanwhile
      if (size) await pipeline(createReadStream(real, { end: size - 1 }), res)
      else res.end()
    } catch {
      // once the head is sent (the file went away, or the visitor did) the answer can only be cut short
      if (res.headersSent) res.destroy()
      else end(res, 404)
    }
  }

  const server = createServer((req, res) => {
    const host = req.headers.host
    const addr = server.address()
    if (!addr || typeof addr === 'string') return end(res, 503)
    const port = addr.port
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`)
      return end(res, 403)
    if (req.method !== 'GET' && req.method !== 'HEAD') return end(res, 405)
    const raw = (req.url ?? '/').split(/[?#]/)[0]!
    if (raw === '/__culm/events') {
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
      })
      if (req.method === 'HEAD') return void res.end()
      res.on('error', () => clients.delete(res))
      res.write(': culm\n\n')
      clients.add(res)
      res.on('close', () => clients.delete(res))
      if (problems.length) send(res, 'problems', problems)
      return
    }
    const path = decodePathSegments(raw)
    if (path === undefined) return end(res, 404)
    if (path === '/_headers') return end(res, 404)
    if (path.startsWith('/_culm/')) {
      const js = assets.get(path.slice(1))
      if (js === undefined) return end(res, 404)
      return void res
        .writeHead(200, {
          'content-type': MIME[extname(path)] ?? MIME['.js']!,
          'content-security-policy': assetPolicy,
          'cache-control': 'no-cache',
          'x-content-type-options': 'nosniff',
        })
        .end(js)
    }
    if (
      path === '/llms.txt' ||
      path === '/llms-full.txt' ||
      path === '/sitemap.xml' ||
      path === '/feed.xml' ||
      path.endsWith('.md')
    ) {
      const text = assets.get(path.slice(1))
      if (text !== undefined)
        return void res
          .writeHead(200, {
            'content-type': path.endsWith('.md')
              ? 'text/markdown; charset=utf-8'
              : path.endsWith('.xml')
                ? 'application/xml; charset=utf-8'
                : MIME['.txt']!,
            'content-security-policy': assetPolicy,
            'cache-control': 'no-cache',
            'x-content-type-options': 'nosniff',
          })
          .end(text)
    }
    for (const [prefix, base] of [
      ['/assets/', 'assets'],
      ['/_fonts/', 'fonts'],
    ] as const)
      if (path.startsWith(prefix))
        return void file(res, base, path.slice(prefix.length))
    const slug = path.length > 1 ? path.replace(/\/+$/, '') : path
    const to = moved.get(slug)
    // not a permanent one: a browser would remember it after the site has changed
    if (to !== undefined)
      return void res
        .writeHead(302, { location: to, 'cache-control': 'no-store' })
        .end()
    const html = pages.get(slug)
    if (html !== undefined)
      return void res
        .writeHead(200, {
          'content-type': MIME['.html']!,
          'content-security-policy': policy,
          'x-content-type-options': 'nosniff',
          'cache-control': 'no-cache',
        })
        .end(page(html))
    if (pages.size === 0)
      return void res
        .writeHead(problems.length ? 503 : 200, {
          'content-type': MIME['.html']!,
          'content-security-policy': policy,
          'x-content-type-options': 'nosniff',
          'cache-control': 'no-cache',
        })
        .end(
          page(
            problems.length
              ? `<!doctype html>${policyMeta(policy)}<title>Culm</title><body>The project has problems.</body>`
              : `<!doctype html>${policyMeta(policy)}<title>Culm</title><body>No pages yet.</body>`,
          ),
        )
    const lost = pages.get(NOT_FOUND)
    if (lost === undefined) return end(res, 404)
    res
      .writeHead(404, {
        'content-type': MIME['.html']!,
        'content-security-policy': policy,
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-cache',
      })
      .end(page(lost))
  })

  await new Promise<void>((ok, bad) => {
    server.once('error', bad)
    server.listen(options.port ?? 4321, '127.0.0.1', ok)
  }).catch(e => {
    clearTimeout(timer)
    watcher?.close()
    pluginWatchers.forEach(w => w.close())
    throw e
  })
  const { port, address } = server.address() as {
    port: number
    address: string
  }
  return {
    url: `http://127.0.0.1:${port}`,
    port,
    address,
    get notice() {
      return notice
    },
    async close() {
      clearTimeout(timer)
      watcher?.close()
      watcher = undefined
      pluginWatchers.forEach(w => w.close())
      await chain
      clients.forEach(c => c.end())
      clients.clear()
      server.closeAllConnections()
      await new Promise<void>(ok => server.close(() => ok()))
    },
  }
}
