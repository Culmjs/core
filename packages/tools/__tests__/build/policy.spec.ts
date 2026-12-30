import '../../../core/__tests__/asWritten.ts'
import test from 'node:test'
import { withPattern } from '../../../core/__tests__/withPattern.ts'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { compileSite, policyHeader, sitePolicy } from '@culmjs/core'
import { copyFixture, toolButton, toolSite } from '../fixtures.ts'
import { chromeFolder, edit } from '../cuj/kit.ts'
import { openProject } from '../../src/folder/project.ts'
import {
  buildPreflight,
  buildSite,
  slugProblems,
} from '../../src/build/bundle.ts'
import { NO_SCRIPTS, deploymentPolicy } from '../../src/shared.ts'
import { main } from '../../src/cli/main.ts'

const META = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/
/** SHA-256 of the home page HTML of `chromeFolder()` with the policy `<meta>` taken out, measured with the code at f9090f2 (before the policy work changed any compile code) in a temporary worktree; measured again when the base CSS gained its dynamic-height lines, again when a flow child stopped writing `flex:0 1 auto` (beta.4 B1), and again when a page began to write only the base groups its markup uses (beta.4 B2), and again when an equal-sided box began to be written in its short form (beta.4 B4), and again when the dark scheme began to declare `color-scheme` (beta.5 E2), and again when the automatic scheme on a dark system did too (beta.5 M2), and again when a page with a header began to write `scroll-padding-top` (beta.6 E4), and again when rules of one body in one layer began to share a selector list (beta.10 Task 1.33; was 5502e333f294f9d9d7c3bcc3169fb40254ee4cb61c565fb129b1f7dad886c3ee). */
const HOME_DIGEST =
  '210d126d01e075f1fb2f60c61292eb0dff75797c4896c5182f57b78e8779ca5e'

test('the fixture site with chrome blocks has the same HTML as at f9090f2 except the policy <meta>, and carries no stage 5 key', async () => {
  const p = await openProject(await chromeFolder())
  assert.equal(p.loaded.doc?.backends, undefined)
  assert.equal(p.loaded.doc?.origins, undefined)
  const r = await buildSite(p)
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const home = await readFile(join(r.out, 'index.html'), 'utf8')
  assert.equal(
    createHash('sha256')
      .update(withPattern(home).replace(META, ''))
      .digest('hex'),
    HOME_DIGEST,
  )
  // no script, and no file under _culm/
  assert.deepEqual(
    r.manifest.scripts.map(s => s.name),
    [],
  )
  assert.ok(!r.files.some(f => f.startsWith('_culm/')))
})

test('every page of the fixture site carries site.policy first, _headers carries its header form, and the site is open to nothing it did not ask for', async () => {
  const dir = await chromeFolder()
  const p = await openProject(dir)
  const r = await buildSite(p)
  assert.ok(r.ok)
  const headers = await readFile(join(r.out, '_headers'), 'utf8')
  const [, header] = /^\/\*\n {2}Content-Security-Policy: (.+)\n$/.exec(
    headers,
  )!
  assert.ok(header.endsWith("; frame-ancestors 'self'"))
  const policy = header.replace("; frame-ancestors 'self'", '')
  assert.equal(r.policyDelivery, 'header')
  const pages = r.files.filter(f => f.endsWith('index.html'))
  assert.equal(pages.length, 3)
  for (const f of pages) {
    const html: string = await readFile(join(r.out, f), 'utf8')
    assert.equal(META.exec(html)![1].replaceAll('&#39;', "'"), policy, f)
    assert.ok(
      html.startsWith(
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"',
      ),
      f,
    )
  }
  assert.match(policy, /^default-src 'none'; script-src 'none'; /)
  assert.match(
    policy,
    /connect-src 'none'; form-action 'self'; worker-src 'none'/,
  )
})

test('the policy is written to _headers for every host, and vercel and firebase also get their own file', async () => {
  const cases = [
    ['netlify', [], 'header'],
    ['cloudflare', [], 'header'],
    ['other', [], 'header'],
    ['vercel', ['vercel.json'], 'header'],
    ['firebase', ['firebase.json'], 'header'],
    ['github-pages', [], 'meta-only'],
  ] as const
  for (const [host, extra, delivery] of cases) {
    const dir = await copyFixture('site-basic')
    await writeFile(
      join(dir, 'culm.json'),
      `{ "plugins": [], "out": "dist", "host": "${host}" }`,
    )
    const r = await buildSite(await openProject(dir))
    assert.ok(r.ok, host)
    assert.equal(r.policyDelivery, delivery, host)
    assert.ok(r.files.includes('_headers'), host)
    for (const name of ['vercel.json', 'firebase.json'])
      assert.equal(
        r.files.includes(name),
        extra.some(e => e === name),
        `${host} ${name}`,
      )
    // GitHub Pages' branch deploy runs Jekyll, which drops `_culm/` and `_fonts/` unless this file is there
    assert.equal(r.files.includes('.nojekyll'), host === 'github-pages', host)
    assert.equal(
      await readFile(join(r.out, '.nojekyll'), 'utf8').catch(() => null),
      host === 'github-pages' ? '' : null,
      host,
    )
    const header = /Content-Security-Policy: (.+)\n/.exec(
      await readFile(join(r.out, '_headers'), 'utf8'),
    )![1]
    if (host === 'vercel') {
      const j = JSON.parse(await readFile(join(r.out, 'vercel.json'), 'utf8'))
      assert.deepEqual(j.headers, [
        {
          source: '/(.*)',
          headers: [{ key: 'Content-Security-Policy', value: header }],
        },
      ])
    }
    if (host === 'firebase') {
      const j = JSON.parse(await readFile(join(r.out, 'firebase.json'), 'utf8'))
      assert.deepEqual(j.hosting.headers, [
        {
          source: '**',
          headers: [{ key: 'Content-Security-Policy', value: header }],
        },
      ])
    }
  }
})

test('with tools on, the tool script’s hash is in the header file of every host', async () => {
  const dir = await toolSite()
  await edit(
    dir,
    'pages/about.json',
    ['root', 'children', -1],
    toolButton('jump', 'abouttitle'),
  )
  await edit(dir, 'site.json', ['agents'], { tools: true })
  for (const [host, file] of [
    ['netlify', '_headers'],
    ['vercel', 'vercel.json'],
    ['firebase', 'firebase.json'],
  ] as const) {
    await edit(dir, 'culm.json', ['host'], host)
    const r = await buildSite(await openProject(dir))
    assert.ok(r.ok, host)
    const hash = `'sha256-${createHash('sha256')
      .update(await readFile(join(r.out, '_culm/agent.js')))
      .digest('base64')}'`
    for (const f of ['_headers', file])
      assert.ok((await readFile(join(r.out, f), 'utf8')).includes(hash), f)
  }
})

test('culm.json with an unknown host is a problem that names the choices', async () => {
  const dir = await copyFixture('site-basic')
  await writeFile(
    join(dir, 'culm.json'),
    '{ "plugins": [], "out": "dist", "host": "heroku" }',
  )
  const p = await openProject(dir)
  assert.equal(p.loaded.problems.length, 1)
  assert.match(
    p.loaded.problems[0].message,
    /"host" must be one of netlify, cloudflare/,
  )
})

test('a page may not take vercel.json or firebase.json, and a declared backend reaches every page, _headers and its report address', async () => {
  const dir = await copyFixture('site-basic')
  const p = await openProject(dir)
  const doc = structuredClone(p.loaded.doc!)
  for (const slug of ['/vercel.json', '/firebase.json', '/.nojekyll'])
    assert.equal(
      slugProblems({ ...doc, pages: [{ ...doc.pages[0], slug }] }, p.loaded)
        .length,
      1,
      slug,
    )
  // the document the build gets carries them (a folder reads them from site.json: see folder/app.spec.ts)
  const withBackend = {
    ...p,
    loaded: {
      ...p.loaded,
      doc: {
        ...doc,
        backends: [
          {
            name: 'api',
            url: 'https://api.example.com/v1',
            reports: true as const,
          },
        ],
      },
    },
  }
  const r = await buildSite(withBackend, join(dir, 'out2'))
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const headers = await readFile(join(r.out, '_headers'), 'utf8')
  assert.ok(headers.includes('connect-src https://api.example.com;'))
  assert.ok(
    headers.includes('report-uri https://api.example.com/v1/csp-report'),
  )
  const html = await readFile(join(r.out, 'index.html'), 'utf8')
  assert.ok(
    META.exec(html)![1].includes('connect-src https://api.example.com;'),
  )
  assert.ok(!META.exec(html)![1].includes('report-uri'))
  assert.equal(
    policyHeader({ policy: sitePolicy({ scriptHashes: [] }) }).includes(
      'frame-ancestors',
    ),
    true,
  )
})

test('culm build says which way the host gets the policy', async () => {
  const run = async (host?: string) => {
    const dir = await copyFixture('site-basic')
    await writeFile(
      join(dir, 'culm.json'),
      `{ "plugins": [], "out": "dist"${host ? `, "host": "${host}"` : ''} }`,
    )
    let out = ''
    const code = await main(['build'], {
      cwd: dir,
      out: s => void (out += s),
      err: () => {},
    })
    assert.equal(code, 0)
    return out
  }
  assert.match(
    await run('netlify'),
    /written to _headers, so the host sends it as a header/,
  )
  assert.match(
    await run('cloudflare'),
    /written to _headers, so the host sends it as a header/,
  )
  // a host the build does not know, or none: only a host that reads _headers sends it
  for (const host of [undefined, 'other']) {
    const said = await run(host)
    assert.match(
      said,
      /_headers is written; a host that reads it \(Netlify, Cloudflare Pages\) sends the policy as a header; otherwise only the <meta> applies, without frame-ancestors/,
      String(host),
    )
    assert.ok(!said.includes('so the host sends it'), String(host))
  }
  assert.match(await run('vercel'), /_headers and vercel\.json/)
  assert.match(await run('firebase'), /_headers and firebase\.json/)
  assert.match(
    await run('github-pages'),
    /cannot send headers.*only in the <meta>/,
  )
})

const setHost = (dir: string, host?: string) =>
  writeFile(
    join(dir, 'culm.json'),
    JSON.stringify({ plugins: [], out: 'dist', ...(host && { host }) }),
  )
/** `site-basic` with the page settings of each host's test. */
async function cached(host?: string) {
  const dir = await copyFixture('site-basic')
  await setHost(dir, host)
  await edit(dir, 'site.json', ['cache'], 600)
  await edit(dir, 'pages/menu.json', ['cache'], false)
  await edit(dir, 'pages/menu.json', ['slug'], '/de/our-menu')
  return dir
}

test('cache is one rule a page in the file each host reads, after the policy rule', async () => {
  for (const host of [undefined, 'netlify', 'cloudflare', 'other']) {
    const r = await buildSite(await openProject(await cached(host)))
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    const [first, policy, ...rest] = (
      await readFile(join(r.out, '_headers'), 'utf8')
    ).split('\n')
    assert.equal(first, '/*')
    assert.match(policy!, /^ {2}Content-Security-Policy: /)
    assert.equal(
      rest.join('\n'),
      '/\n  Cache-Control: public, max-age=600\n/de/our-menu/\n  Cache-Control: no-store\n/about/\n  Cache-Control: public, max-age=600\n',
    )
  }
  const rule = (source: string, value: string) => ({
    source,
    headers: [{ key: 'Cache-Control', value }],
  })
  for (const [host, all, end] of [
    // Vercel serves a page with and without the slash, and a source matches one exact path
    ['vercel', '/(.*)', '{/}?'],
    ['firebase', '**', '/'],
  ] as const) {
    const r = await buildSite(await openProject(await cached(host)))
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    const text = await readFile(join(r.out, `${host}.json`), 'utf8')
    const policy = /Content-Security-Policy: (.+)\n/.exec(
      await readFile(join(r.out, '_headers'), 'utf8'),
    )![1]
    const headers = [
      {
        source: all,
        headers: [{ key: 'Content-Security-Policy', value: policy }],
      },
      rule('/', 'public, max-age=600'),
      rule(`/de/our-menu${end}`, 'no-store'),
      rule(`/about${end}`, 'public, max-age=600'),
    ]
    assert.equal(
      text,
      JSON.stringify(
        host === 'vercel'
          ? { headers }
          : {
              hosting: {
                public: '.',
                ignore: ['firebase.json', '**/.*', '**/node_modules/**'],
                headers,
              },
            },
        null,
        2,
      ) + '\n',
    )
  }
})

test('deploymentPolicy reads the policy of a site whose pages have cache rules', async () => {
  const p = await openProject(await cached())
  const site = compileSite(p.loaded.doc!, {
    registry: p.registry,
    links: p.links,
  })
  assert.notEqual(deploymentPolicy(site), NO_SCRIPTS)
  assert.equal(deploymentPolicy(site), policyHeader(site))
})

test('GitHub Pages refuses cache where it is written, on the site and on a page', async () => {
  const { problems } = await buildPreflight(
    await openProject(await cached('github-pages')),
  )
  assert.deepEqual(
    problems.map(p => [p.file, p.path]),
    [
      ['site.json', 'cache'],
      ['pages/menu.json', 'pages.1.cache'],
    ],
  )
  assert.ok(problems.every(p => p.line! > 1))
  assert.match(problems[0]!.message, /GitHub Pages.*Remove it, or/)
})

test('more than 99 pages with a cache rule are refused for Cloudflare, and a notice only where the host is not named', async () => {
  const many = async (host: string | undefined, n: number) => {
    const p = await openProject(await cached(host))
    const doc = p.loaded.doc!
    const about = doc.pages[1]!
    while (doc.pages.length < n)
      doc.pages.push({
        ...structuredClone(about),
        id: `x${doc.pages.length}`,
        slug: `/x${doc.pages.length}`,
        root: {
          id: `r${doc.pages.length}`,
          kind: 'column',
          name: 'Page',
          slot: {},
        },
      })
    return p
  }
  const over = await buildSite(await many('cloudflare', 100))
  assert.ok(!over.ok)
  assert.equal(over.problems.length, 1)
  assert.equal(over.problems[0]!.path, 'cache')
  assert.match(over.problems[0]!.message, /100 pages.*Cloudflare.*at most 99/)
  for (const [host, n, said] of [
    ['cloudflare', 99, 0],
    [undefined, 99, 0],
    [undefined, 100, 1],
    ['other', 100, 1],
    ['netlify', 100, 0],
    ['vercel', 100, 0],
    ['firebase', 100, 0],
  ] as const) {
    const r = await buildSite(await many(host, n))
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    assert.equal(r.notices.length, said, `${host} ${n}`)
  }
})

test('the build identity changes with cache and with dnsPrefetch', async () => {
  const dir = await copyFixture('site-basic')
  await setHost(dir)
  const id = async () => {
    const r = await buildSite(await openProject(dir))
    assert.ok(r.ok)
    return r.manifest.build
  }
  const ids = [await id()]
  await edit(dir, 'site.json', ['cache'], false)
  ids.push(await id())
  await edit(dir, 'pages/menu.json', ['cache'], true)
  ids.push(await id())
  await edit(dir, 'site.json', ['dnsPrefetch'], false)
  ids.push(await id())
  await edit(dir, 'pages/menu.json', ['dnsPrefetch'], true)
  ids.push(await id())
  assert.equal(new Set(ids).size, 5)
})
