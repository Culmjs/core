import assert from 'node:assert/strict'
import {
  access,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  writeFile,
  rm,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildSite, writeOutput } from '../../src/build/bundle.ts'
import { startDev } from '../../src/dev/server.ts'
import { openProject } from '../../src/folder/project.ts'
import { copyFixture } from '../fixtures.ts'

const OLD = {
  '/guide/setup': '/about',
  '/old.html': '/menu#lunch',
  '/chat': 'https://chat.example.org/a?b=1&c=:d',
}
async function site(host: string | undefined, redirects: object = OLD) {
  const dir = await copyFixture('site-basic')
  await writeFile(join(dir, 'culm.json'), JSON.stringify({ host }))
  const f = join(dir, 'site.json')
  await writeFile(
    f,
    (await readFile(f, 'utf8')).replace(
      '"name"',
      `"url": "https://e.org",\n  "redirects": ${JSON.stringify(redirects, null, 2)},\n  "name"`,
    ),
  )
  return dir
}
async function built(host: string | undefined) {
  const r = await buildSite(await openProject(await site(host)))
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return {
    read: (f: string) => readFile(join(r.out, f), 'utf8'),
    has: (f: string) =>
      access(join(r.out, f)).then(
        () => true,
        () => false,
      ),
  }
}

test('a host that reads redirects gets them in its own file, permanent', async () => {
  const vercel = await built('vercel')
  assert.deepEqual(JSON.parse(await vercel.read('vercel.json')).redirects, [
    { source: '/guide/setup{/}?', destination: '/about', permanent: true },
    { source: '/old.html{/}?', destination: '/menu#lunch', permanent: true },
    {
      source: '/chat{/}?',
      destination: 'https://chat.example.org/a?b=1&c=%3Ad',
      permanent: true,
    },
  ])
  const firebase = await built('firebase')
  assert.deepEqual(
    JSON.parse(await firebase.read('firebase.json')).hosting.redirects[1],
    { source: '/old.html{,/}', destination: '/menu#lunch', type: 301 },
  )
  assert.equal(
    await (await built('netlify')).read('_redirects'),
    '/guide/setup /about 301\n/old.html /menu#lunch 301\n/chat https://chat.example.org/a?b=1&c=:d 301\n',
  )
  assert.match(
    await (await built('cloudflare')).read('_redirects'),
    /^\/guide\/setup \/about 301\n\/guide\/setup\/ \/about 301\n/,
  )
  assert.equal(await vercel.has('guide/setup/index.html'), false)
})

test('any other host gets a page at each old address, out of the sitemap', async () => {
  for (const host of ['github-pages', 'other', undefined]) {
    const b = await built(host)
    const page = await b.read('guide/setup/index.html')
    assert.match(page, /<meta http-equiv="refresh" content="0;url=\/about">/)
    assert.match(page, /<link rel="canonical" href="https:\/\/e\.org\/about">/)
    assert.match(page, /<meta name="robots" content="noindex">/)
    assert.match(page, /<a href="\/about">\/about<\/a>/)
    assert.doesNotMatch(page, /<script/)
    assert.match(
      await b.read('chat/index.html'),
      /<a href="https:\/\/chat\.example\.org\/a\?b=1&#38;c=:d">/,
    )
    assert.match(await b.read('old.html'), /url=\/menu#lunch"/)
    assert.equal(await b.has('_redirects'), false)
    assert.doesNotMatch(await b.read('sitemap.xml'), /guide|chat|old/)
  }
})

test('a site with no redirects builds no file for them', async () => {
  const dir = await copyFixture('site-basic')
  await writeFile(join(dir, 'culm.json'), '{ "host": "netlify" }')
  const r = await buildSite(await openProject(dir))
  assert.ok(r.ok)
  assert.ok(!r.files.includes('_redirects'))
})

test('an old address may not be a path the build writes, nor one file with another, and the problem is at its line', async () => {
  const said = async (host: string | undefined, redirects: object) => {
    const r = await buildSite(await openProject(await site(host, redirects)))
    return r.ok ? [] : r.problems.map(p => [p.file, p.line, p.message])
  }
  const line = 6
  assert.deepEqual(await said('netlify', { '/assets/old.png': '/about' }), [
    [
      'site.json',
      line,
      'The redirect "/assets/old.png" starts at a path the build writes ("assets").',
    ],
  ])
  const one = (a: string, b: string) =>
    `"${a}" and "${b}" would be one file, and this site has no host that reads redirects from a list. Remove one, or name the host under "host" in culm.json (vercel, firebase, netlify or cloudflare).`
  assert.deepEqual(await said(undefined, { '/About': '/about' }), [
    ['site.json', line, one('/About', '/about')],
  ])
  assert.deepEqual(await said('netlify', { '/About': '/about' }), [])
  assert.deepEqual(
    await said('other', { '/a.html': '/about', '/a.html/b': '/about' }),
    [['site.json', line + 1, one('/a.html/b', '/a.html')]],
  )
})

test('a full address on the site itself that is no page or file Culm knows is one note, and no failure', async () => {
  const at = 'https://e.org'
  const notes = async (redirects: object) => {
    const dir = await site('netlify', redirects)
    await mkdir(join(dir, 'assets'), { recursive: true })
    await writeFile(join(dir, 'assets/price list.txt'), 'x')
    const r = await buildSite(await openProject(dir))
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return r.notices
      .filter(n => n.message.includes('redirect'))
      .map(n => [n.file, n.line, n.message])
  }
  const known = {
    '/a': `${at}/about/?b=c#d`,
    '/b': `${at}/sitemap.xml`,
    '/c': `${at}/assets/price%20list.txt`,
    '/d': at,
    '/e': `${at}/a`,
    '/f': 'https://other.example/x',
  }
  assert.deepEqual(await notes(known), [])
  assert.deepEqual(
    await notes({
      ...known,
      '/g': `${at}/abuot`,
      '/h': `${at}/app?x=1`,
      '/i': `${at}/%ff`,
      '/j': `${at}/assets/none.txt`,
    }),
    [
      [
        'site.json',
        12,
        `Culm knows no page or file at "${at}/abuot", "${at}/app?x=1", "${at}/%ff" and 1 more, where a redirect leads. Check the spelling, unless another app answers there.`,
      ],
    ],
  )
})

test('an old address leads out of the output folder in no way it can be written, on any host', async () => {
  for (const host of ['netlify', undefined])
    for (const from of [
      '/%2e%2e/%2e%2e/%2e%2e/escaped',
      '/%2e%2e/%2e%2e/%2E%2E/evil.html',
      '/%2e%2e/%2e%2e/pages/about.html',
      '/%252e%252e/evil.html',
      '/%61bout',
      '/%5Fheaders',
      '/culm-manifest%2ejson',
    ]) {
      const dir = await site(host, { [from]: '/about' })
      const before = await readdir(join(dir, 'pages'))
      const r = await buildSite(await openProject(dir))
      assert.ok(!r.ok, from)
      assert.deepEqual([r.problems.length, r.problems[0]!.line], [1, 6], from)
      assert.deepEqual(await readdir(join(dir, 'pages')), before)
      await assert.rejects(access(join(dir, 'dist')))
    }
})

test('a disk that ignores case, or a twin, makes one file of two: that is said before the build writes', async () => {
  for (const from of [
    '/_Headers',
    '/A%C5%BFsets/x.html',
    '/about/index.html.md',
  ]) {
    const r = await buildSite(
      await openProject(await site(undefined, { [from]: '/about' })),
    )
    assert.ok(!r.ok, from)
    assert.match(r.problems[0]!.message, /^(The redirect|")/)
    assert.equal(r.problems[0]!.line, 6)
  }
})

test('two old addresses that a disk takes for one name are refused where each would be a file', async () => {
  for (const [a, b] of [
    ['ß', 'ẞ'],
    ['\u0390', '\u1fd3'],
    ['é', 'E\u0301'],
  ] as const) {
    const old = {
      [`/${encodeURIComponent(a)}`]: '/about',
      [`/${encodeURIComponent(b)}`]: '/about',
    }
    const r = await buildSite(await openProject(await site(undefined, old)))
    assert.ok(!r.ok, a)
    assert.match(r.problems[0]!.message, /would be one file/)
  }
})

test('the writer of the output refuses every path that leaves its folder', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'culm-out-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const out = join(dir, 'out')
  const put = (path: string) => writeOutput(out, path, to => writeFile(to, 'x'))
  for (const path of [
    '../a',
    'a/../../a',
    '..',
    '.',
    '',
    '/a',
    join(dir, 'a'),
    '../out2/a',
  ])
    await assert.rejects(put(path), {
      message: `the file "${path}" is outside the output folder.`,
    })
  assert.deepEqual(await readdir(dir), [])
  await put('b/c.html')
  await put('b/../..d')
  assert.deepEqual((await readdir(out)).sort(), ['..d', 'b'])
})

test('culm dev answers an old address with a redirect the browser does not remember', async t => {
  const dev = await startDev(await site('vercel'), { port: 0 })
  t.after(() => dev.close())
  for (const path of ['/guide/setup', '/guide/setup/']) {
    const r = await fetch(dev.url + path, { redirect: 'manual' })
    assert.deepEqual(
      [r.status, r.headers.get('location'), r.headers.get('cache-control')],
      [302, '/about', 'no-store'],
    )
  }
  assert.equal((await fetch(`${dev.url}/guide/setup`)).url, `${dev.url}/about`)
})
