import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { policyHeader, sitePolicy } from '@culmjs/core'
import { copyFixture } from '../fixtures.ts'
import { openProject } from '../../src/folder/project.ts'
import { buildSite, slugProblems } from '../../src/build/bundle.ts'
import { main } from '../../src/cli/main.ts'

const TEMPLATE = new URL('../../../starter/template/', import.meta.url).pathname
const made: string[] = []
after(async () => {
  for (const d of made) await rm(d, { recursive: true, force: true })
})

/** A copy of the starter template that finds the plug-in the way an installed site does. */
async function starter() {
  const dir = await mkdtemp(join(tmpdir(), 'culm-policy-'))
  made.push(dir)
  await cp(TEMPLATE, dir, { recursive: true })
  const pkg = join(dir, 'node_modules/@culmjs/starter')
  await mkdir(pkg, { recursive: true })
  await writeFile(
    join(pkg, 'package.json'),
    '{"name":"@culmjs/starter","type":"module","exports":"./index.js"}',
  )
  await writeFile(
    join(pkg, 'index.js'),
    `export { default } from ${JSON.stringify(import.meta.resolve('@culmjs/starter'))}\n`,
  )
  return dir
}

const META = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/
/** SHA-256 of the starter's home page HTML with the policy `<meta>` taken out, measured at f9090f2 before this task changed any compile code. */
const STARTER_HOME_DIGEST =
  'c6d76dd9d69b36d918c5873bba30124ab47babd2b4e9d7b9d0ba1e1f6001eadd'

test('the starter site has the same HTML as at f9090f2 except the policy <meta>, and carries no stage 5 key', async () => {
  const p = await openProject(await starter())
  assert.equal(p.loaded.doc?.backends, undefined)
  assert.equal(p.loaded.doc?.origins, undefined)
  const r = await buildSite(p)
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const home = await readFile(join(r.out, 'index.html'), 'utf8')
  assert.equal(
    createHash('sha256').update(home.replace(META, '')).digest('hex'),
    STARTER_HOME_DIGEST,
  )
  // the same scripts as before, and no file under _culm/
  assert.deepEqual(
    r.manifest.scripts.map(s => s.name),
    ['base'],
  )
  assert.ok(!r.files.some(f => f.startsWith('_culm/')))
})

test('every page of the starter carries site.policy first, _headers carries its header form, and the site is open to nothing it did not ask for', async () => {
  const dir = await starter()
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
  assert.equal(pages.length, 4)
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
  assert.match(policy, /^default-src 'none'; script-src 'sha256-/)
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
  for (const slug of ['/vercel.json', '/firebase.json'])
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
