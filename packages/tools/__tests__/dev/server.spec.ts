import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { createHash } from 'node:crypto'
import { networkInterfaces, tmpdir } from 'node:os'
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  stat,
  symlink,
  truncate,
  utimes,
  writeFile,
} from 'node:fs/promises'
import { join } from 'node:path'
import { copyFixture, toolButton, toolSite } from '../fixtures.ts'
import {
  attachedGpuFolder,
  gpuFolder,
  invalid,
  mist,
} from '../fixtures/shader.ts'
import { openProject } from '../../src/folder/project.ts'
import { buildSite } from '../../src/build/bundle.ts'
import { CLIENT_MARKER, CLIENT_SCRIPT } from '../../src/dev/client.ts'
import { mediaStamp, startDev } from '../../src/dev/server.ts'
import { addTarball } from '../../src/packages/add.ts'
import { approvePackage } from '../../src/packages/approve.ts'
import { fixtureFiles, tgz } from '../packages/kit.ts'
import { edit } from '../cuj/kit.ts'

type Dev = Awaited<ReturnType<typeof startDev>>
type Ev = { event: string; data: unknown }

/** Starts a dev server on a free port and runs `fn`; the server and the event streams are closed after, pass or fail. */
async function withDev(
  fn: (d: {
    dir: string
    dev: Dev
    events: ReturnType<typeof listen>
  }) => Promise<void>,
  prep?: (dir: string) => Promise<void>,
) {
  const dir = await copyFixture('site-basic')
  await prep?.(dir)
  const dev = await startDev(dir, { port: 0 })
  const events = listen(dev.port)
  try {
    await events.ready
    await fn({ dir, dev, events })
  } finally {
    events.stop()
    await dev.close()
  }
}

/** A hand-read server-sent event stream. */
function listen(port: number) {
  const log: Ev[] = []
  let req!: http.ClientRequest
  const ready = new Promise<void>((ok, bad) => {
    req = http.get({ host: '127.0.0.1', port, path: '/__culm/events' }, res => {
      let buf = ''
      res.setEncoding('utf8')
      res.on('data', (c: string) => {
        buf += c
        let i
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i)
          buf = buf.slice(i + 2)
          const ev = /^event: (.*)$/m.exec(block)?.[1]
          const data = /^data: (.*)$/m.exec(block)?.[1]
          if (ev)
            log.push({ event: ev, data: data ? JSON.parse(data) : undefined })
        }
      })
      res.on('error', () => {})
      ok()
    })
    req.on('error', bad)
  })
  const wait = async (event: string, from = 0) => {
    // up to 15 s: a busy computer takes longer than an idle one
    for (let t = 0; t < 300; t++) {
      const i = log.findIndex((e, k) => k >= from && e.event === event)
      if (i >= 0) return i
      await new Promise(r => setTimeout(r, 50))
    }
    throw new Error(`no "${event}" event; got ${JSON.stringify(log)}`)
  }
  return { log, ready, wait, stop: () => req.destroy() }
}

/** A request with its path and headers sent as given (fetch normalises `..` away). */
function raw(port: number, path: string, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; body: string }>((ok, bad) => {
    const r = http.get({ host: '127.0.0.1', port, path, headers }, res => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', c => (body += c))
      res.on('end', () => ok({ status: res.statusCode!, body }))
    })
    r.on('error', bad)
  })
}

const get = async (dev: Dev, path: string) => {
  const r = await fetch(dev.url + path)
  return { status: r.status, body: await r.text() }
}
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

test('dev answers no-cache whatever cache a page sets', async () => {
  await withDev(
    async ({ dev }) => {
      const r = await fetch(dev.url + '/')
      assert.equal(r.status, 200)
      assert.equal(r.headers.get('cache-control'), 'no-cache')
    },
    dir => edit(dir, 'site.json', ['cache'], 600),
  )
})

test('dev serves exact built host bytes as JavaScript, keeps _headers private and authorizes only its extra client', async () => {
  await withDev(async ({ dev, dir }) => {
    const built = await buildSite(await openProject(dir))
    assert.ok(built.ok)
    const js = await fetch(dev.url + '/_culm/gpu.js')
    assert.equal(js.status, 200)
    assert.match(js.headers.get('content-type')!, /javascript/)
    assert.equal(
      await js.text(),
      await readFile(join(built.out, '_culm/gpu.js'), 'utf8'),
    )
    assert.equal((await get(dev, '/_headers')).status, 404)
    const html = await fetch(dev.url + '/')
    const devPolicy = html.headers.get('content-security-policy')!
    const production = (await readFile(join(built.out, '_headers'), 'utf8'))
      .split('Content-Security-Policy: ')[1]
      .trim()
    const hash = `'sha256-${createHash('sha256').update(CLIENT_SCRIPT).digest('base64')}'`
    assert.ok(!production.includes(hash))
    // dev adds its own script and `connect-src 'self'` for its event stream, and nothing else
    assert.equal(
      devPolicy
        .replace(hash + ' ', '')
        .replace("connect-src 'self'", "connect-src 'none'"),
      production,
    )
    // the <meta> is the header without `frame-ancestors`, which a <meta> cannot carry
    const meta = devPolicy.replace("; frame-ancestors 'self'", '')
    assert.ok((await html.text()).includes(meta.replaceAll("'", '&#39;')))
  }, attachedGpuFolder)
})

test('dev serves the index of a search, as the build writes it, and the page may fetch it', async () => {
  await withDev(
    async ({ dev, dir }) => {
      const built = await buildSite(await openProject(dir))
      assert.ok(built.ok, JSON.stringify(built))
      const { path, bytes } = built.search![0]!
      const r = await fetch(`${dev.url}/${path}`)
      assert.match(r.headers.get('content-type')!, /^application\/json/)
      const text = await r.text()
      assert.equal(text, await readFile(join(built.out, path), 'utf8'))
      assert.equal(Buffer.byteLength(text), bytes)
      assert.match(
        await readFile(join(built.out, '_headers'), 'utf8'),
        /connect-src 'self'/,
      )
    },
    dir =>
      edit(
        dir,
        'pages/about.json',
        ['root', 'children'],
        [
          {
            id: 'sq',
            kind: 'field',
            props: { input: 'search', label: 'Find' },
          },
          {
            kind: 'list',
            props: { search: { field: 'sq' } },
            children: [
              {
                kind: 'column',
                children: [
                  {
                    kind: 'text',
                    props: {
                      level: 'p',
                      runs: [
                        {
                          text: '',
                          bind: { from: 'item', field: 'title' },
                          bindHref: { from: 'item', field: 'url' },
                        },
                      ],
                    },
                  },
                ],
              },
            ],
          },
        ],
      ),
  )
})

test('serves each page at its slug with the client script before </body>', async () => {
  await withDev(async ({ dev }) => {
    for (const [path, title] of [
      ['/', 'Home'],
      ['/menu', 'Menu'],
      ['/about', 'About'],
    ] as const) {
      const r = await get(dev, path)
      assert.equal(r.status, 200, path)
      assert.ok(r.body.includes(CLIENT_MARKER), path)
      assert.ok(r.body.includes(CLIENT_SCRIPT), path)
      assert.ok(
        r.body.indexOf(CLIENT_MARKER) < r.body.lastIndexOf('</body>'),
        path,
      )
      assert.ok(r.body.includes(`<title>${title}`), path)
    }
    assert.ok(CLIENT_SCRIPT.length > 100)
    assert.ok(CLIENT_SCRIPT.includes('/__culm/events'))
  })
})

test('a save produces a reload event and the next fetch shows the change', async () => {
  await withDev(async ({ dir, dev, events }) => {
    const p = join(dir, 'pages/about.json')
    const t = await readFile(p, 'utf8')
    assert.ok(t.includes('"title": "About"'))
    await writeFile(p, t.replace('"title": "About"', '"title": "Zebra"'))
    await events.wait('reload')
    assert.ok((await get(dev, '/about')).body.includes('Zebra'))
    assert.deepEqual(events.log.find(e => e.event === 'reload')!.data, {})
  })
})

test('an invalid save produces a problems event with file, line, column and allowed kinds, and the served page is unchanged', async () => {
  await withDev(async ({ dir, dev, events }) => {
    const before = (await get(dev, '/about')).body
    const p = join(dir, 'pages/about.json')
    const t = await readFile(p, 'utf8')
    await writeFile(p, t.replace('"kind": "column"', '"kind": "colum"'))
    const i = await events.wait('problems')
    const ps = events.log[i]!.data as {
      file?: string
      line?: number
      column?: number
      message: string
      allowed?: string[]
    }[]
    assert.ok(Array.isArray(ps) && ps.length > 0)
    const hit = ps.find(x => x.file === 'pages/about.json')
    assert.ok(hit, JSON.stringify(ps))
    assert.equal(typeof hit.line, 'number')
    assert.equal(typeof hit.column, 'number')
    assert.ok(
      Array.isArray(hit.allowed) && hit.allowed.includes('column'),
      JSON.stringify(hit),
    )
    assert.equal((await get(dev, '/about')).body, before)
    assert.equal(
      events.log.some(e => e.event === 'reload'),
      false,
    )
  })
})

test('a save that fixes it produces reload', async () => {
  await withDev(async ({ dir, dev, events }) => {
    const p = join(dir, 'pages/about.json')
    const t = await readFile(p, 'utf8')
    await writeFile(p, t.replace('"kind": "column"', '"kind": "colum"'))
    const i = await events.wait('problems')
    await writeFile(p, t.replace('"title": "About"', '"title": "Fixed"'))
    await events.wait('reload', i)
    assert.ok((await get(dev, '/about')).body.includes('Fixed'))
  })
})

test('a source-only edit to an unused shader reports its line, serves last good HTML, then reloads', async () => {
  await withDev(
    async ({ dir, dev, events }) => {
      const before = await get(dev, '/')
      assert.equal(before.status, 200)
      const file = join(dir, 'effects/mist.frag')
      await writeFile(file, invalid)
      const at = await events.wait('problems')
      assert.deepEqual(
        (events.log[at]!.data as { file: string; line: number }[]).map(p => [
          p.file,
          p.line,
        ]),
        [['effects/mist.frag', 3]],
      )
      assert.deepEqual(await get(dev, '/'), before)
      await writeFile(file, mist.source)
      await events.wait('reload', at)
    },
    dir => gpuFolder(dir, true),
  )
})

test('a change to blocks/ or culm.json rewrites culm.schema.json', async () => {
  await withDev(async ({ dir, events }) => {
    const schema = join(dir, 'culm.schema.json')
    await writeFile(schema, 'stale')
    const p = join(dir, 'culm.json')
    await writeFile(p, (await readFile(p, 'utf8')).replace('"dist"', '"dist2"'))
    await events.wait('reload')
    assert.notEqual(await readFile(schema, 'utf8'), 'stale')
    await writeFile(schema, 'stale')
    const b = join(dir, 'blocks/top.json')
    await writeFile(b, (await readFile(b, 'utf8')) + '\n')
    await events.wait('reload', events.log.length)
    assert.notEqual(await readFile(schema, 'utf8'), 'stale')
  })
})

test('a culm.schema.json that cannot be written does not stop the site, and the notice names it', async () => {
  await withDev(
    async ({ dir, dev }) => {
      assert.equal((await get(dev, '/')).status, 200)
      assert.equal(
        dev.notice,
        'culm.schema.json is out of date: Cannot overwrite culm.schema.json because it is read-only.',
      )
      assert.equal(
        await readFile(join(dir, 'culm.schema.json'), 'utf8'),
        'stale',
      )
    },
    dir => writeFile(join(dir, 'culm.schema.json'), 'stale', { mode: 0o444 }),
  )
})

test('a site in a folder that cannot be written is served', async t => {
  if (process.platform === 'win32')
    return t.skip('a folder has no read-only mode on Windows')
  let at = ''
  try {
    await withDev(
      async ({ dev }) => {
        assert.equal((await get(dev, '/')).status, 200)
        assert.match(dev.notice!, /^culm\.schema\.json is out of date: EACCES/)
      },
      async dir => {
        at = dir
        await writeFile(join(dir, 'culm.schema.json'), 'stale')
        await chmod(dir, 0o555)
      },
    )
  } finally {
    await chmod(at, 0o755)
  }
})

test('a Host header other than 127.0.0.1:<port> or localhost:<port> is refused with 403', async () => {
  await withDev(async ({ dev }) => {
    for (const h of [
      'evil.example',
      'evil.example:' + dev.port,
      '127.0.0.1',
      '127.0.0.1:1',
      'localhost',
    ]) {
      assert.equal((await raw(dev.port, '/', { Host: h })).status, 403, h)
      assert.equal(
        (await raw(dev.port, '/__culm/events', { Host: h })).status,
        403,
        h,
      )
    }
    assert.equal(
      (await raw(dev.port, '/', { Host: `127.0.0.1:${dev.port}` })).status,
      200,
    )
    assert.equal(
      (await raw(dev.port, '/', { Host: `localhost:${dev.port}` })).status,
      200,
    )
  })
})

test('a dev server serves the bytes of an encoded asset url', async () => {
  await withDev(
    async ({ dev }) => {
      assert.equal((await get(dev, '/assets/hero%231.svg')).body, 'HASH')
      assert.equal((await get(dev, '/assets/hero')).body, 'PLAIN')
    },
    async dir => {
      await mkdir(join(dir, 'assets'))
      await writeFile(join(dir, 'assets/hero#1.svg'), 'HASH')
      await writeFile(join(dir, 'assets/hero'), 'PLAIN')
    },
  )
})

test('a path that resolves outside assets/ and fonts/ is 404', async () => {
  await withDev(
    async ({ dev }) => {
      for (const p of [
        '/assets/../site.json',
        '/assets/%2e%2e/site.json',
        '/assets/..%2fsite.json',
        '/assets/%2e%2e%2fsite.json',
        '/_fonts/../site.json',
        '/_fonts/..%2f..%2fsite.json',
        '/assets/%2fetc/passwd',
        '/assets/a%00b',
        '/assets/%zz',
        '/assets/',
        '/assets',
        '/fonts/x.woff2',
        '/assets/.env',
        '/assets/%2eenv',
        '/assets/gen/kiln.json',
      ]) {
        const r = await raw(dev.port, p)
        assert.equal(r.status, 404, p)
        assert.ok(!r.body.includes('"Basic"'), p)
      }
      assert.equal((await get(dev, '/assets/a.txt')).body, 'A')
      assert.equal((await get(dev, '/_fonts/x.woff2')).body, 'F')
    },
    async dir => {
      await mkdir(join(dir, 'assets'))
      await mkdir(join(dir, 'fonts'))
      await mkdir(join(dir, 'assets/gen'))
      await writeFile(join(dir, 'assets/.env'), 'E')
      await writeFile(join(dir, 'assets/gen/kiln.json'), '{}')
      await writeFile(join(dir, 'assets/a.txt'), 'A')
      await writeFile(join(dir, 'fonts/x.woff2'), 'F')
    },
  )
})

test('an asset over 2 GiB is served as a stream with its length, and a visitor who leaves early does not stop the server', async () => {
  const size = 2 ** 31 + 1
  await withDev(
    async ({ dev }) => {
      assert.equal((await get(dev, '/')).status, 200)
      const head = await new Promise<{ status: number; length: string }>(
        (ok, bad) => {
          const r = http.get(
            { host: '127.0.0.1', port: dev.port, path: '/assets/film.mp4' },
            res => {
              ok({
                status: res.statusCode!,
                length: String(res.headers['content-length']),
              })
              res.destroy()
            },
          )
          r.on('error', bad)
        },
      )
      assert.deepEqual(head, { status: 200, length: String(size) })
      assert.equal((await get(dev, '/assets/a.txt')).body, 'A')
      assert.deepEqual(await get(dev, '/assets/empty.txt'), {
        status: 200,
        body: '',
      })
    },
    async dir => {
      await mkdir(join(dir, 'assets'))
      await writeFile(join(dir, 'assets/a.txt'), 'A')
      await writeFile(join(dir, 'assets/empty.txt'), '')
      await writeFile(join(dir, 'assets/film.mp4'), '')
      await truncate(join(dir, 'assets/film.mp4'), size)
    },
  )
})

test('the server listens on 127.0.0.1 only', async () => {
  await withDev(async ({ dev }) => {
    assert.equal(dev.address, '127.0.0.1')
    assert.equal(dev.url, `http://127.0.0.1:${dev.port}`)
    const hosts = ['::1']
    const other = Object.values(networkInterfaces())
      .flat()
      .find(i => i && i.family === 'IPv4' && !i.internal)
    if (other) hosts.push(other.address)
    for (const host of hosts)
      await assert.rejects(
        new Promise((ok, bad) => {
          const r = http.get({ host, port: dev.port, path: '/' }, ok)
          r.on('error', bad)
        }),
        host,
      )
  })
})

test('CLIENT_MARKER is absent from every file buildSite writes', async () => {
  const dir = await copyFixture('site-basic')
  const r = await buildSite(await openProject(dir))
  assert.ok(r.ok)
  for (const f of await readdir(r.out, { recursive: true })) {
    if (!(await stat(join(r.out, f))).isFile()) continue
    assert.ok(
      !(await readFile(join(r.out, f), 'utf8')).includes(CLIENT_MARKER),
      f,
    )
  }
  assert.equal(CLIENT_MARKER, 'culm-dev-client')
})

test('a save made while dev starts, after it read the pages, is shown', async () => {
  const dir = await copyFixture('site-basic')
  const p = join(dir, 'pages/about.json')
  const t = await readFile(p, 'utf8')
  const starting = startDev(dir, { port: 0 })
  // the first load writes the schema once it has read the pages
  while (!existsSync(join(dir, 'culm.schema.json')))
    await new Promise(r => setImmediate(r))
  writeFileSync(p, t.replace(/"title": "[^"]*"/, '"title": "Saved early"'))
  const dev = await starting
  try {
    let body = ''
    for (let i = 0; i < 300 && !body.includes('Saved early'); i++) {
      body = (await get(dev, '/about')).body
      await sleep(50)
    }
    assert.match(body, /Saved early/)
  } finally {
    await dev.close()
  }
})

test('a file truncated mid-write then completed gives problems then reload, and no crash', async () => {
  await withDev(async ({ dir, dev, events }) => {
    const p = join(dir, 'pages/about.json')
    const t = await readFile(p, 'utf8')
    const before = (await get(dev, '/about')).body
    await writeFile(p, t.slice(0, Math.floor(t.length / 2)))
    const i = await events.wait('problems')
    assert.equal((await get(dev, '/about')).body, before)
    await writeFile(p, t)
    const j = await events.wait('reload', i)
    assert.ok(j > i)
    assert.equal((await get(dev, '/about')).status, 200)
  })
})

test('two saves within 50 ms give one reload', async () => {
  await withDev(async ({ dir, events }) => {
    const p = join(dir, 'pages/about.json')
    const t = await readFile(p, 'utf8')
    await writeFile(p, t.replace('"title": "About"', '"title": "One"'))
    await sleep(10)
    await writeFile(p, t.replace('"title": "About"', '"title": "Two"'))
    await events.wait('reload')
    await sleep(500)
    assert.equal(events.log.filter(e => e.event === 'reload').length, 1)
  })
})

const assetTime = new Date('2020-01-01')
async function prepareAsset(dir: string) {
  await mkdir(join(dir, 'assets'))
  const asset = join(dir, 'assets/pic.txt')
  await writeFile(asset, 'old')
  await utimes(asset, assetTime, assetTime)
}

test('replacing an asset with the same size and mtime gives one reload', async () => {
  await withDev(
    async ({ dir, dev, events }) => {
      const asset = join(dir, 'assets/pic.txt')
      const before = await stat(asset)
      await rename(join(dir, 'next.txt'), asset)
      const after = await stat(asset)
      assert.equal(after.size, before.size)
      assert.equal(after.mtimeMs, before.mtimeMs)
      await events.wait('reload')
      assert.equal((await get(dev, '/assets/pic.txt')).body, 'new')

      // Trigger another scan without changing any source text or media.
      const page = join(dir, 'pages/about.json')
      await writeFile(page, await readFile(page))
      await sleep(500)
      assert.deepEqual(events.log, [{ event: 'reload', data: {} }])
    },
    async dir => {
      await prepareAsset(dir)
      const next = join(dir, 'next.txt')
      await writeFile(next, 'new')
      await utimes(next, assetTime, assetTime)
    },
  )
})

test('overwriting an asset in place with the same mtime changes its link stamp and reloads once', async () => {
  await withDev(
    async ({ dir, dev, events }) => {
      const asset = join(dir, 'assets/pic.txt')
      const link = join(dir, 'assets/link.txt')
      const before = await stat(asset)
      // Either path alone could trigger the reload, so check both stamps.
      const direct = await mediaStamp(asset)
      const linked = await mediaStamp(link)
      await writeFile(asset, 'new')
      await utimes(asset, assetTime, assetTime)
      const after = await stat(asset)
      assert.equal(after.size, before.size)
      assert.equal(after.mtimeMs, before.mtimeMs)
      assert.equal(after.ino, before.ino)
      assert.notEqual(after.ctimeMs, before.ctimeMs)
      assert.notEqual(await mediaStamp(asset), direct)
      assert.notEqual(await mediaStamp(link), linked)
      await events.wait('reload')
      assert.equal((await get(dev, '/assets/link.txt')).body, 'new')
      await sleep(500)
      assert.deepEqual(events.log, [{ event: 'reload', data: {} }])
    },
    async dir => {
      await prepareAsset(dir)
      await symlink('pic.txt', join(dir, 'assets/link.txt'))
    },
  )
})

test('"/menu", "/menu/", "/menu?x=1" serve the menu page; a nested slug "/a/b" is served; "/nope" is 404', async () => {
  await withDev(async ({ dir, dev, events }) => {
    const menu = (await get(dev, '/menu')).body
    assert.equal(menu.includes(CLIENT_MARKER), true)
    assert.equal((await get(dev, '/menu/')).body, menu)
    assert.equal((await get(dev, '/menu?x=1')).body, menu)
    assert.equal((await get(dev, '/nope')).status, 404)
    assert.equal((await get(dev, '/a/b')).status, 404)
    const p = join(dir, 'pages/about.json')
    const t = await readFile(p, 'utf8')
    assert.ok(t.includes('"slug": "/about"'))
    await writeFile(p, t.replace('"slug": "/about"', '"slug": "/a/b"'))
    await events.wait('reload')
    const nested = await get(dev, '/a/b')
    assert.equal(nested.status, 200)
    assert.ok(nested.body.includes(CLIENT_MARKER))
    assert.equal((await get(dev, '/a/b/')).status, 200)
    assert.equal((await get(dev, '/about')).status, 404)
  })
})

test('an unknown address gets the not-found page with 404, and sitemap.xml is served', async () => {
  await withDev(
    async ({ dir, dev }) => {
      const lost = await fetch(`${dev.url}/nope`)
      assert.equal(lost.status, 404)
      assert.match(lost.headers.get('content-type')!, /^text\/html/)
      const html = await lost.text()
      assert.match(html, /name="robots" content="noindex"/)
      assert.ok(html.includes(CLIENT_MARKER))
      // its own slug is an address like any other that is not there
      assert.equal((await fetch(`${dev.url}/menu`)).status, 404)
      const map = await fetch(`${dev.url}/sitemap.xml`)
      assert.equal(map.status, 200)
      assert.match(map.headers.get('content-type')!, /^application\/xml/)
      assert.match(await map.text(), /<loc>https:\/\/example\.org\/<\/loc>/)
      const built = await buildSite(await openProject(dir))
      assert.ok(built.ok)
      assert.ok(built.files.includes('404.html'))
      assert.ok(!built.files.includes('menu/index.html'))
    },
    async dir => {
      await edit(dir, 'pages/menu.json', ['notFound'], true)
      await edit(dir, 'site.json', ['url'], 'https://example.org')
    },
  )
})

test('feed.xml is built and served, every page names it, and a wrong one is refused in culm.json', async () => {
  const feed = {
    source: 'menu',
    title: '{name}',
    link: '/about',
    description: '{text}',
  }
  await withDev(
    async ({ dir, dev }) => {
      const got = await fetch(`${dev.url}/feed.xml`)
      assert.equal(got.status, 200)
      assert.match(got.headers.get('content-type')!, /^application\/xml/)
      assert.match(await got.text(), /<item><title>Sourdough<\/title>/)
      const link =
        '<link rel="alternate" type="application/rss+xml" href="/feed.xml">'
      assert.ok((await get(dev, '/')).body.includes(link))
      const built = await buildSite(await openProject(dir))
      assert.ok(built.ok)
      assert.ok(built.files.includes('feed.xml'))
      assert.ok(
        (await readFile(join(built.out, 'about/index.html'), 'utf8')).includes(
          link,
        ),
      )
      const said = async (value: unknown) => {
        await edit(dir, 'culm.json', ['features', 'feed'], value)
        const r = await buildSite(await openProject(dir))
        return r.ok ? [] : r.problems.map(p => [p.file, p.message.slice(0, 40)])
      }
      assert.deepEqual(await said({ ...feed, title: '{nam}' }), [
        ['culm.json', 'The feed names the field "nam", and "men'],
      ])
      for (const wrong of [true, { source: 'menu' }, { ...feed, max: '3' }])
        assert.deepEqual(await said(wrong), [
          ['culm.json', 'features.feed must be { "source", "title'],
        ])
    },
    async dir => {
      await edit(dir, 'culm.json', ['features'], { feed })
      await edit(dir, 'site.json', ['url'], 'https://example.org')
    },
  )
})

test('a symbolic link in assets/ that leaves the project is 404', async () => {
  const outside = await mkdtemp(join(tmpdir(), 'culm-outside-'))
  await writeFile(join(outside, 'secret.txt'), 'SECRET')
  await withDev(
    async ({ dev }) => {
      assert.equal((await get(dev, '/assets/inside.txt')).body, 'in')
      for (const p of ['/assets/link.txt', '/assets/dirlink/secret.txt']) {
        const r = await get(dev, p)
        assert.equal(r.status, 404, p)
        assert.ok(!r.body.includes('SECRET'), p)
      }
    },
    async dir => {
      await mkdir(join(dir, 'assets'))
      await writeFile(join(dir, 'assets/inside.txt'), 'in')
      await symlink(join(outside, 'secret.txt'), join(dir, 'assets/link.txt'))
      await symlink(outside, join(dir, 'assets/dirlink'))
    },
  )
})

test('a link inside assets/ to a file inside the project is served as that file, as build copies it; ".." still is not', async () => {
  await withDev(
    async ({ dev }) => {
      const r = await get(dev, '/assets/same.txt')
      assert.equal(r.status, 200)
      assert.equal(r.body, 'in')
      assert.equal((await get(dev, '/assets/..%2Fsite.json')).status, 404)
      assert.equal((await get(dev, '/assets/../site.json')).status, 404)
    },
    async dir => {
      await mkdir(join(dir, 'assets'))
      await writeFile(join(dir, 'assets/inside.txt'), 'in')
      await symlink(
        join(dir, 'assets/inside.txt'),
        join(dir, 'assets/same.txt'),
      )
    },
  )
})

test('dotfiles and picture prompts are 404 however the address is written, and through a link with another name', async () => {
  await withDev(
    async ({ dev }) => {
      for (const p of [
        '/assets/gen/kiln.json',
        '/assets/gen//kiln.json',
        '/assets//gen/kiln.json',
        '/assets/gen/kiln.json/',
        '/assets/./gen/kiln.json',
        '/assets/%2e/gen/kiln.json',
        '/assets/x/%2e%2e/gen/kiln.json',
        '/assets/%67en/kiln%2ejson',
        '/assets/GEN/kiln.json',
        '/assets/gen/KILN.JSON',
        '/assets//.env',
        '/assets/%2Eenv',
        '/assets/.ENV',
        '/assets/env.txt',
        '/assets/kiln.txt',
        '/assets/twice.txt',
        '/assets/aws.svg',
        '/_fonts/lock.woff2',
      ]) {
        const r = await raw(dev.port, p)
        assert.equal(r.status, 404, p)
        assert.ok(!r.body.includes('SECRET'), p)
      }
      assert.equal((await get(dev, '/assets/gen/same.txt')).body, 'in')
      // a picture of a dot folder, by the name a link gives it
      assert.equal((await get(dev, '/assets/logo.svg')).body, 'in')
      assert.equal((await get(dev, '/assets/.src/logo.SVG')).status, 404)
    },
    async dir => {
      await mkdir(join(dir, 'assets/gen'), { recursive: true })
      await mkdir(join(dir, 'fonts'))
      for (const f of ['assets/.env', 'assets/gen/kiln.json', 'fonts/.lock-x'])
        await writeFile(join(dir, f), 'SECRET')
      await writeFile(join(dir, 'assets/inside.txt'), 'in')
      await symlink('.env', join(dir, 'assets/env.txt'))
      await symlink('gen/kiln.json', join(dir, 'assets/kiln.txt'))
      await symlink('env.txt', join(dir, 'assets/twice.txt'))
      await symlink('.lock-x', join(dir, 'fonts/lock.woff2'))
      await symlink('../inside.txt', join(dir, 'assets/gen/same.txt'))
      await mkdir(join(dir, 'assets/.src'))
      await writeFile(join(dir, 'assets/.src/logo.SVG'), 'in')
      await symlink('.src/logo.SVG', join(dir, 'assets/logo.svg'))
      await writeFile(join(dir, 'assets/.src/credentials'), 'SECRET')
      await symlink('.src/credentials', join(dir, 'assets/aws.svg'))
    },
  )
})

test('a link in assets/ or fonts/ to a project source file is 404', async () => {
  await withDev(
    async ({ dev }) => {
      for (const p of ['/assets/x.json', '/assets/h.txt', '/_fonts/c.woff2'])
        assert.equal((await get(dev, p)).status, 404, p)
    },
    async dir => {
      await mkdir(join(dir, 'assets'))
      await mkdir(join(dir, 'fonts'))
      await mkdir(join(dir, '.culm'))
      await writeFile(join(dir, '.culm/head'), '1')
      await symlink(join(dir, 'site.json'), join(dir, 'assets/x.json'))
      await symlink(join(dir, '.culm/head'), join(dir, 'assets/h.txt'))
      await symlink(join(dir, 'culm.json'), join(dir, 'fonts/c.woff2'))
    },
  )
})

test('the client draws the overlay with text nodes, never HTML', () => {
  assert.ok(CLIENT_SCRIPT.includes('textContent'))
  assert.ok(!CLIENT_SCRIPT.includes('innerHTML'))
  assert.ok(
    CLIENT_SCRIPT.includes("'problems'") && CLIENT_SCRIPT.includes("'reload'"),
  )
})

test('assets/ or fonts/ itself a link that leaves the project serves nothing', async () => {
  const outside = await mkdtemp(join(tmpdir(), 'culm-outside-'))
  await writeFile(join(outside, 'secret.txt'), 'SECRET')
  await withDev(
    async ({ dev }) => {
      for (const p of ['/assets/secret.txt', '/_fonts/secret.txt']) {
        const r = await get(dev, p)
        assert.equal(r.status, 404, p)
        assert.ok(!r.body.includes('SECRET'), p)
      }
    },
    async dir => {
      await symlink(outside, join(dir, 'assets'))
      await symlink(outside, join(dir, 'fonts'))
    },
  )
})

test('before the first good compile every page path serves the client page with 503', async () => {
  await withDev(
    async ({ dev, events }) => {
      for (const p of ['/', '/menu', '/a/b']) {
        const r = await get(dev, p)
        assert.equal(r.status, 503, p)
        assert.ok(r.body.includes(CLIENT_MARKER), p)
      }
      await events.wait('problems')
    },
    async dir => {
      const p = join(dir, 'pages/about.json')
      await writeFile(
        p,
        (await readFile(p, 'utf8')).replace(
          '"kind": "column"',
          '"kind": "colum"',
        ),
      )
    },
  )
})

test('dev reports what build refuses: a catalogue font missing from fonts/ and a reserved slug', async () => {
  await withDev(
    async ({ events }) => {
      const i = await events.wait('problems')
      const ps = events.log[i]!.data as { message: string }[]
      assert.ok(
        ps.some(x => x.message.includes('inter.woff2')),
        JSON.stringify(ps),
      )
    },
    async dir => {
      const sj = join(dir, 'site.json')
      await writeFile(
        sj,
        (await readFile(sj, 'utf8')).replace(
          '"headingFont": "sys:serif"',
          '"headingFont": "cat:inter"',
        ),
      )
    },
  )
  await withDev(
    async ({ events }) => {
      const i = await events.wait('problems')
      const ps = events.log[i]!.data as { message: string }[]
      assert.ok(
        ps.some(x => x.message.includes('"/assets"')),
        JSON.stringify(ps),
      )
    },
    async dir => {
      const p = join(dir, 'pages/about.json')
      await writeFile(
        p,
        (await readFile(p, 'utf8')).replace('"/about"', '"/assets"'),
      )
    },
  )
})

test('dev answers the tool script at _culm/agent.js with the bytes build writes', async () => {
  const dir = await toolSite()
  await edit(
    dir,
    'pages/about.json',
    ['root', 'children', -1],
    toolButton('jump', 'abouttitle'),
  )
  await edit(dir, 'site.json', ['agents'], { tools: true })
  const built = await buildSite(await openProject(dir))
  assert.ok(built.ok, JSON.stringify(built))
  const want = await readFile(join(built.out, '_culm/agent.js'), 'utf8')
  assert.match(want, /data-culm-tool-names/)
  const dev = await startDev(dir, { port: 0 })
  try {
    const r = await fetch(dev.url + '/_culm/agent.js')
    assert.equal(r.status, 200)
    assert.match(r.headers.get('content-type')!, /javascript/)
    assert.equal(await r.text(), want)
  } finally {
    await dev.close()
  }
})

test('dev reloads when a package is approved in culm.lock.json and reports problems when package files are tampered with', async () => {
  await withDev(
    async ({ dir, dev, events }) => {
      const i = await events.wait('problems')
      const ps = events.log[i]!.data as { message: string }[]
      assert.ok(
        ps.some(x => x.message.includes('not approved')),
        JSON.stringify(ps),
      )
      assert.ok((await approvePackage(dir, 'shop', async () => true)).ok)
      await events.wait('reload')
      const res = await get(dev, '/about')
      assert.equal(res.status, 200)
      assert.match(res.body, /Pro/)
      // tampering with packages/shop must trigger a problems event
      await writeFile(
        join(dir, 'packages/shop/islands/stock.js'),
        'export default () => 99\n',
      )
      const pIdx = await events.wait('problems', events.log.length)
      const tampered = events.log[pIdx]!.data as { code?: string }[]
      assert.ok(tampered.some(x => x.code === 'POLICY_VIOLATION'))
    },
    async dir => {
      const added = await addTarball(dir, await tgz(await fixtureFiles()), {
        from: 'shop@1.0.0',
      })
      assert.ok(added.ok)
      await edit(
        dir,
        'site.json',
        ['backends'],
        [{ name: 'api', url: 'https://api.example' }],
      )
      await edit(
        dir,
        'site.json',
        ['liveSources'],
        [{ name: 'products', backend: 'api', path: '/p' }],
      )
      await edit(dir, 'culm.json', ['packages'], {
        shop: { sources: { products: 'products' } },
      })
      const about = join(dir, 'pages/about.json')
      await writeFile(
        about,
        (await readFile(about, 'utf8')).replace(
          '"children": [',
          '"children": [\n        { "use": "shop/price-table", "id": "pt1", "plan": "Pro" },',
        ),
      )
    },
  )
})

test('HEAD /__culm/events ends cleanly instead of hanging', async () => {
  await withDev(async ({ dev }) => {
    const r = await fetch(dev.url + '/__culm/events', { method: 'HEAD' })
    assert.equal(r.status, 200)
    assert.match(r.headers.get('content-type')!, /text\/event-stream/)
  })
})

test('dev strips report-uri from assetPolicy, keeps frame-ancestors on .svg, sets nosniff on HTML/errors, rejects %2F/%5C segments, and honours features.llms', async () => {
  await withDev(
    async ({ dev }) => {
      // HTML and 404 responses carry X-Content-Type-Options: nosniff
      const htmlRes = await fetch(dev.url + '/')
      assert.equal(htmlRes.status, 200)
      assert.equal(htmlRes.headers.get('x-content-type-options'), 'nosniff')
      assert.doesNotMatch(
        htmlRes.headers.get('content-security-policy') ?? '',
        /report-uri/,
      )
      const notFound = await fetch(dev.url + '/does-not-exist')
      assert.equal(notFound.status, 404)
      assert.equal(notFound.headers.get('x-content-type-options'), 'nosniff')

      // Assets, fonts, and _culm scripts strip production report-uri
      const txtRes = await fetch(dev.url + '/assets/sub/pic.txt')
      assert.equal(txtRes.status, 200)
      assert.equal(await txtRes.text(), 'PIC')
      assert.doesNotMatch(
        txtRes.headers.get('content-security-policy') ?? '',
        /report-uri/,
      )
      const fontRes = await fetch(dev.url + '/_fonts/x.woff2')
      assert.equal(fontRes.status, 200)
      assert.doesNotMatch(
        fontRes.headers.get('content-security-policy') ?? '',
        /report-uri/,
      )
      const jsRes = await fetch(dev.url + '/_culm/beacon.js')
      assert.equal(jsRes.status, 200)
      assert.doesNotMatch(
        jsRes.headers.get('content-security-policy') ?? '',
        /report-uri/,
      )

      // SVG responses keep frame-ancestors 'self'
      const svgRes = await fetch(dev.url + '/assets/mark.svg')
      assert.equal(svgRes.status, 200)
      assert.equal(
        svgRes.headers.get('content-security-policy'),
        "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'",
      )

      // Encoded path separators %2F / %5C are rejected per-segment instead of routing to assets/sub/pic.txt
      for (const p of ['/assets/sub%2Fpic.txt', '/assets/sub%5Cpic.txt']) {
        const r = await raw(dev.port, p)
        assert.equal(r.status, 404, p)
      }

      // features.llms compiles and serves llms.txt and markdown twins
      const llms = await fetch(dev.url + '/llms.txt')
      assert.equal(llms.status, 200)
      assert.equal(llms.headers.get('x-content-type-options'), 'nosniff')
      assert.match(await llms.text(), /index\.html\.md/)
      const full = await fetch(dev.url + '/llms-full.txt')
      assert.equal(full.status, 200)
      assert.match(await full.text(), /<!-- \/index\.html\.md -->/)
      const md = await fetch(dev.url + '/index.html.md')
      assert.equal(md.status, 200)
      assert.equal(md.headers.get('x-content-type-options'), 'nosniff')
    },
    async dir => {
      await mkdir(join(dir, 'assets/sub'), { recursive: true })
      await mkdir(join(dir, 'fonts'), { recursive: true })
      await writeFile(join(dir, 'assets/sub/pic.txt'), 'PIC')
      await writeFile(join(dir, 'fonts/x.woff2'), 'wOF2')
      await writeFile(
        join(dir, 'assets/mark.svg'),
        '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
      )
      await edit(
        dir,
        'site.json',
        ['backends'],
        [{ name: 'api', url: 'https://api.example', reports: true }],
      )
      await edit(dir, 'culm.json', ['analytics'], {
        plausible: { domain: 'example.com' },
      })
      await edit(dir, 'culm.json', ['features'], { llms: true })
    },
  )
})

test('the problems dev sends hold no character that is not shown, and Persian as written', async () => {
  const persian = '\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645'
  await withDev(
    async ({ events }) => {
      const sent = JSON.stringify(events.log[await events.wait('problems')])
      assert.ok(sent.includes('\\\\u{202e}\\\\u{2066}\\\\u{9b}'), sent)
      assert.ok(sent.includes(persian), sent)
      assert.doesNotMatch(
        sent.replaceAll(persian, ''),
        /[\p{Cc}\p{Cf}]|\\u001b/u,
      )
    },
    dir =>
      edit(
        dir,
        'pages/about.json',
        ['root', 'style', 'base', `x\u001b\u202e\u2066\u009b${persian}`],
        1,
      ),
  )
})
