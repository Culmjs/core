import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compilePage,
  compileSite,
  policyHeader,
  sitePolicy,
} from '../../src/index.ts'
import {
  agentRegistry,
  node,
  pressTool,
  sampleRegistry,
  siteWith,
  text,
  twoPages,
} from '../kit.ts'
import type { Node } from '../../src/index.ts'

const registry = sampleRegistry()
const metaOf = (html: string) =>
  /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/
    .exec(html)![1]
    .replaceAll('&#39;', "'")
const embed = (provider: string, id: string): Node => ({
  id: 'vid',
  kind: 'embed',
  name: 'Video',
  slot: {},
  props: { provider, id },
})

test('sitePolicy with a backend, an embed, navigation and a closed image list is exactly the plan text', () => {
  assert.equal(
    sitePolicy({
      scriptHashes: ['sha256-AAA='],
      backends: [{ name: 'api', url: 'https://api.example.com/v1' }],
      embeds: ['youtube'],
      navigation: true,
      origins: { img: [] },
    }),
    "default-src 'none'; script-src 'sha256-AAA='; style-src 'unsafe-inline'; img-src 'self' data: https://i.ytimg.com; font-src 'self'; media-src 'self'; frame-src https://www.youtube-nocookie.com; connect-src 'self' https://api.example.com; form-action https://api.example.com; worker-src 'none'; base-uri 'none'; object-src 'none'",
  )
})

test('sitePolicy with no input starts from nothing but remote https images and own forms', () => {
  assert.equal(
    sitePolicy({ scriptHashes: [] }),
    "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src 'self' data: https:; font-src 'self'; media-src 'self'; frame-src 'none'; connect-src 'none'; form-action 'self'; worker-src 'none'; base-uri 'none'; object-src 'none'",
  )
})

test('declared image origins replace https:, and an asset origin opens images, fonts and media', () => {
  const p = sitePolicy({
    scriptHashes: [],
    origins: { img: ['https://cdn.example.com'] },
    assetOrigins: ['https://cdn.host.example'],
  })
  assert.match(
    p,
    /img-src 'self' data: https:\/\/cdn\.example\.com https:\/\/cdn\.host\.example;/,
  )
  assert.match(p, /font-src 'self' https:\/\/cdn\.host\.example;/)
  assert.match(p, /media-src 'self' https:\/\/cdn\.host\.example;/)
  assert.doesNotMatch(p, /img-src[^;]* https:;/)
})

test('workers, wasm and a form address land in their own directives', () => {
  const p = sitePolicy({
    scriptHashes: ['sha256-A=', 'sha256-A=', 'sha256-B='],
    worker: true,
    wasm: true,
    formAction: 'https://forms.example.com',
  })
  assert.match(
    p,
    /script-src 'sha256-A=' 'sha256-B=' 'wasm-unsafe-eval'; style-src/,
  )
  assert.match(p, /worker-src blob:;/)
  assert.match(p, /form-action https:\/\/forms\.example\.com;/)
})

test('no author text reaches the policy unparsed: a bad backend, origin or form address is left out', () => {
  const p = sitePolicy({
    scriptHashes: [],
    backends: [
      { name: 'a', url: 'https://x.com;script-src *' },
      { name: 'b', url: 'http://x.com' },
      { name: 'c', url: 'https://ok.example.com/base' },
    ],
    origins: { img: ['https://*.x.com', 'https://good.example.com', "'self'"] },
    assetOrigins: ['https://x.com/path', 'https://asset.example.com'],
    embeds: ['nonesuch', 'vimeo'],
    formAction: 'https://f.example.com;x',
  })
  assert.doesNotMatch(p, /\*|;script|x\.com|path|nonesuch/)
  assert.match(p, /connect-src https:\/\/ok\.example\.com;/)
  assert.match(p, /frame-src https:\/\/player\.vimeo\.com;/)
  assert.match(p, /form-action https:\/\/ok\.example\.com;/)
  assert.match(
    p,
    /img-src 'self' data: https:\/\/good\.example\.com https:\/\/asset\.example\.com;/,
  )
})

test('a script hash that is not a hash is left out', () => {
  const p = sitePolicy({
    scriptHashes: ["sha256-AAA='; script-src *", 'sha256-BBB=', 'nonce-x'],
  })
  assert.match(p, /script-src 'sha256-BBB=';/)
  assert.doesNotMatch(p, /\*|nonce/)
})

test('policyHeader adds frame-ancestors, and a report-uri only when it has one', () => {
  const policy = sitePolicy({ scriptHashes: [] })
  assert.equal(policyHeader({ policy }), `${policy}; frame-ancestors 'self'`)
  assert.equal(
    policyHeader({ policy, reportUri: 'https://r.example.com/csp-report' }),
    `${policy}; frame-ancestors 'self'; report-uri https://r.example.com/csp-report`,
  )
  assert.doesNotMatch(policy, /frame-ancestors|report-uri/)
  assert.doesNotMatch(
    policyHeader({ policy, reportUri: 'https://r.example.com; script-src *' }),
    /report-uri/,
  )
})

test("a backend on a path of the site opens 'self', and may take the reports", () => {
  const site = compileSite(
    twoPages([text('a', 'Home')], [text('b', 'About')], {
      backends: [{ name: 'api', url: '/api', reports: true }],
    }),
    { registry },
  )
  assert.deepEqual(site.problems, [])
  assert.match(site.policy, /connect-src 'self'; form-action 'self';/)
  assert.ok(
    site.files
      .find(f => f.path === '_headers')!
      .content.includes('; report-uri /api/csp-report\n'),
  )
  for (const reportUri of ['//x.com/r', '/r; script-src *'])
    assert.doesNotMatch(policyHeader({ policy: '', reportUri }), /report-uri/)
})

test('every page of a compiled site carries site.policy first in its <meta>, and _headers carries the header form', () => {
  const doc = twoPages(
    [text('a', 'Home'), embed('youtube', 'dQw4w9WgXcQ')],
    [text('b', 'About')],
    {
      backends: [
        { name: 'api', url: 'https://api.example.com', reports: true },
      ],
      origins: { img: ['https://cdn.example.com'] },
    },
  )
  const site = compileSite(doc, { registry })
  assert.deepEqual(site.problems, [])
  const pages = site.files.filter(f => f.path.endsWith('index.html'))
  assert.equal(pages.length, 2)
  for (const f of pages) {
    assert.equal(metaOf(f.content), site.policy, f.path)
    // the first <meta> after the charset is the policy
    assert.match(
      f.content,
      /^<!doctype html><html[^>]*><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"/,
    )
  }
  // the embed on one page opens frames and the poster for the whole site
  assert.match(site.policy, /frame-src https:\/\/www\.youtube-nocookie\.com;/)
  assert.match(
    site.policy,
    /img-src 'self' data: https:\/\/cdn\.example\.com https:\/\/i\.ytimg\.com;/,
  )
  assert.match(site.policy, /connect-src https:\/\/api\.example\.com;/)
  assert.equal(site.reportUri, 'https://api.example.com/csp-report')
  const headers = site.files.find(f => f.path === '_headers')!.content
  assert.equal(
    headers,
    `/*\n  Content-Security-Policy: ${policyHeader(site)}\n`,
  )
  assert.ok(
    headers.includes(
      "frame-ancestors 'self'; report-uri https://api.example.com/csp-report",
    ),
  )
})

test('a page compiled alone gets the same policy as the site of one page', () => {
  const doc = siteWith([text('a', 'Home'), embed('vimeo', '123456789')], {
    backends: [{ name: 'api', url: 'https://api.example.com' }],
  })
  const one = compilePage(doc, 'home', { registry })
  assert.ok(one.ok)
  const site = compileSite(doc, { registry })
  assert.equal(metaOf(one.html), site.policy)
})

test('a site with no stage 5 key has the plain defaults, and a form address from links.form is allowed', () => {
  const doc = siteWith([text('a', 'Home')])
  assert.equal(
    compileSite(doc, { registry }).policy,
    sitePolicy({ scriptHashes: compileSiteHashes(doc) }),
  )
  const own = compileSite(doc, {
    registry,
    links: { page: s => s, file: () => undefined, form: () => '/send' },
  })
  assert.match(own.policy, /form-action 'self';/)
  const far = compileSite(doc, {
    registry,
    links: {
      page: s => s,
      file: () => undefined,
      form: () => 'https://forms.example.com/f/abc',
    },
  })
  assert.match(far.policy, /form-action https:\/\/forms\.example\.com;/)
})

function compileSiteHashes(doc: ReturnType<typeof siteWith>) {
  return metaOf(compileSite(doc, { registry }).files[0].content).match(
    /sha256-[A-Za-z0-9+/]+=*/g,
  )!
}

test('assetOrigins that are not origins are refused', () => {
  const r = compilePage(siteWith([]), 'home', {
    registry,
    assetOrigins: ['https://cdn.example.com/x'],
  })
  assert.ok(!r.ok)
  assert.equal(r.problems[0].path, 'assetOrigins')
})

test('with a backend declared, a form with no links.form may still post to its own page', () => {
  const doc = siteWith([text('a', 'Home')], {
    backends: [{ name: 'api', url: 'https://api.example.com' }],
  })
  const site = compileSite(doc, { registry })
  assert.match(site.policy, /form-action 'self' https:\/\/api\.example\.com;/)
  const one = compilePage(doc, 'home', { registry })
  assert.ok(one.ok)
  assert.equal(metaOf(one.html), site.policy)
})

test('the tool script’s hash is in the policy of every page, and in the header', () => {
  const registry = agentRegistry('void 0')
  const doc = twoPages([pressTool('go')], [text('t', 'Hi')], {
    agents: { tools: true },
  })
  const s = compileSite(doc, {
    registry,
    links: { page: p => p, file: f => f },
  })
  assert.deepEqual(s.problems, [])
  const hash = `'${registry.toolScript()!.integrity}'`
  for (const f of s.files.filter(f => f.path.endsWith('.html')))
    assert.ok(metaOf(f.content).includes(hash), f.path)
  assert.ok(s.files.find(f => f.path === '_headers')!.content.includes(hash))
})

const directive = (policy: string, name: string) =>
  policy.split('; ').find(d => d.startsWith(`${name} `))

test('a form embed opens only frame-src to its provider; scripts, requests and images stay as they were', () => {
  const plain = compileSite(siteWith([text('a', 'Home')]), { registry }).policy
  const doc = siteWith([text('a', 'Home'), embed('tally', 'wMqXoQ')])
  const site = compileSite(doc, { registry })
  assert.deepEqual(site.problems, [])
  assert.equal(
    directive(site.policy, 'frame-src'),
    'frame-src https://tally.so',
  )
  for (const name of ['script-src', 'connect-src', 'img-src'])
    assert.equal(directive(site.policy, name), directive(plain, name), name)
})

test('the link of a form embed reads Open and has no poster', () => {
  const one = compilePage(
    siteWith([text('a', 'Home'), embed('tally', 'wMqXoQ')]),
    'home',
    { registry },
  )
  assert.ok(one.ok)
  const link = /<a class="s-embed-go s-embed-form"[^>]*>.*?<\/a>/.exec(
    one.html,
  )![0]
  assert.match(link, /data-embed="tally"/)
  assert.match(link, /<span>Open Tally<\/span>/)
  assert.doesNotMatch(link, /<img/)
})

test('a vendor origin that is not https:// and a host is left out of the policy', () => {
  const p = sitePolicy({
    scriptHashes: [],
    vendorOrigins: {
      script: [
        "https://ok.example.com; script-src 'unsafe-inline'",
        'https://www.googletagmanager.com',
      ],
      connect: [
        'https://*.google-analytics.com',
        'https://x.example.com\r\nX-Evil: 1',
        "'unsafe-eval'",
        '*',
      ],
      img: ['http://plain.example.com'],
      frame: ['https://a.example.com/path'],
    },
  })
  assert.doesNotMatch(
    p,
    /unsafe-inline'[^;]*script|unsafe-eval|X-Evil|plain\.example|a\.example\.com\/path|\s\*(\s|;)/,
  )
  assert.match(p, /script-src [^;]*https:\/\/www\.googletagmanager\.com/)
  assert.match(p, /connect-src [^;]*https:\/\/\*\.google-analytics\.com/)
  assert.doesNotMatch(p, /ok\.example\.com/)
})

test('each static form posts to its own address, and the policy allows every one of them', () => {
  const form = (id: string, formId?: string, more = {}): Node =>
    ({
      ...node(id, 'form', [text(`${id}t`, 'x')]),
      props: formId === undefined ? {} : { formId },
      ...more,
    }) as Node
  const doc = siteWith([
    form('a', 'Sales'),
    form('b'),
    form('c', 'News'),
    form('d', 'Other'),
  ])
  const asked: (string | undefined)[] = []
  const to: Record<string, string> = {
    Sales: 'https://sales.example/in',
    Contact: '/send',
    News: 'https://news.example/in',
  }
  const options = {
    registry,
    links: {
      page: (s: string) => s,
      file: () => undefined,
      form: (id?: string) => (asked.push(id), id ? to[id] : undefined),
    },
  }
  const site = compileSite(doc, options)
  assert.deepEqual(site.problems, [])
  assert.match(
    site.policy,
    /form-action 'self' https:\/\/sales\.example https:\/\/news\.example;/,
  )
  const html = site.files[0]!.content
  assert.deepEqual(
    [...html.matchAll(/<form[^>]*>/g)].map(
      m => /action="([^"]*)"/.exec(m[0])?.[1],
    ),
    ['https://sales.example/in', '/send', 'https://news.example/in', undefined],
  )
  assert.ok(asked.includes('Other'))
  const one = compilePage(doc, 'home', options)
  assert.ok(one.ok)
  assert.equal(metaOf(one.html), site.policy)
})
