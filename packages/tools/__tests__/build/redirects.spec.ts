import assert from 'node:assert/strict'
import { access, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildSite } from '../../src/build/bundle.ts'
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
