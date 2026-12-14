import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import {
  BUDGETS,
  VENDORS,
  checkBudgets,
  compilePage,
  compileSite,
  sitePolicy,
  type Analytics,
  type PageStats,
} from '../../src/index.ts'
import { VENDORS_SCRIPT } from '../../src/scripts/scriptsMin.ts'
import { byteLength } from '../../src/compile/budgets.ts'
import { text, twoPages, sampleRegistry } from '../kit.ts'

const registry = sampleRegistry()
const links = {
  page: (s: string) => (s === '/' ? '/' : `${s}/`),
  file: (i: string) => `/f/${i}`,
}
const sha = (s: string) =>
  `sha256-${createHash('sha256').update(s).digest('base64')}`
const IDS = {
  ga4: 'G-ABCD123456',
  gtm: 'GTM-ABCD123',
  metaPixel: '123456789012345',
  fathom: 'ABCDEFGH',
  cloudflare: '0123456789abcdef0123456789abcdef',
}
const ATTR = {
  ga4: 'data-ga4',
  gtm: 'data-gtm',
  metaPixel: 'data-meta-pixel',
  fathom: 'data-fathom',
  cloudflare: 'data-cloudflare',
}
const vendors = (...names: (keyof typeof IDS)[]): Analytics => ({
  vendors: Object.fromEntries(names.map(n => [n, IDS[n]])),
  widenPolicy: true,
})
const site = (navigation?: 'swap', origins?: { img: string[] }) =>
  twoPages([text('a', 'Home')], [text('b', 'About')], {
    ...(navigation && { navigation }),
    ...(origins && { origins }),
  })
const compile = (
  analytics?: Analytics,
  navigation?: 'swap',
  origins?: { img: string[] },
) =>
  compileSite(site(navigation, origins), {
    registry,
    links,
    ...(analytics && { analytics }),
  })
const directive = (policy: string, name: string) =>
  policy
    .split('; ')
    .find(d => d.startsWith(name + ' '))!
    .slice(name.length + 1)
const words = (policy: string, name: string) =>
  directive(policy, name).split(' ')
const vendorsTag = (html: string) =>
  /<script [^>]*src="\/_culm\/vendors\.js"[^>]*>/.exec(html)?.[0]

test('the policy takes vendor origins from a core table: wildcards survive, script-src gains the hosts beside the hashes, nothing else moves', () => {
  const base = sitePolicy({ scriptHashes: ['sha256-AAAA'] })
  const p = sitePolicy({
    scriptHashes: ['sha256-AAAA'],
    vendorOrigins: {
      script: ['https://www.googletagmanager.com'],
      connect: [
        'https://www.googletagmanager.com',
        'https://*.google-analytics.com',
      ],
      img: ['https://*.google-analytics.com'],
      frame: [],
    },
  })
  assert.deepEqual(words(p, 'script-src'), [
    "'sha256-AAAA'",
    'https://www.googletagmanager.com',
  ])
  assert.deepEqual(words(p, 'connect-src'), [
    'https://www.googletagmanager.com',
    'https://*.google-analytics.com',
  ])
  // img-src is https: and stays so unless the site declared its image origins
  assert.equal(directive(p, 'img-src'), directive(base, 'img-src'))
  const declared = sitePolicy({
    scriptHashes: [],
    origins: { img: ['https://img.example.com'] },
    vendorOrigins: {
      script: [],
      connect: [],
      img: ['https://*.google-analytics.com'],
      frame: [],
    },
  })
  assert.deepEqual(words(declared, 'img-src'), [
    "'self'",
    'data:',
    'https://img.example.com',
    'https://*.google-analytics.com',
  ])
  for (const d of ['form-action', 'font-src', 'media-src', 'worker-src'])
    assert.equal(directive(p, d), directive(base, d), d)
  // a frame row would open frame-src, and only it
  assert.equal(directive(p, 'frame-src'), "'none'")
  assert.equal(
    directive(
      sitePolicy({
        scriptHashes: [],
        vendorOrigins: {
          script: [],
          connect: [],
          img: [],
          frame: ['https://f.example.com'],
        },
      }),
      'frame-src',
    ),
    'https://f.example.com',
  )
  // no vendors: the text it was, and an empty set is no vendors
  assert.equal(
    sitePolicy({
      scriptHashes: ['sha256-AAAA'],
      vendorOrigins: { script: [], connect: [], img: [], frame: [] },
    }),
    base,
  )
})

test('each vendor adds exactly its row, to script-src and connect-src; img-src stays https: and frame-src stays none', () => {
  const base = compile()
  for (const [name, row] of Object.entries(VENDORS)) {
    const r = compile(vendors(name as keyof typeof IDS))
    assert.deepEqual(r.problems, [], name)
    const plain = (d: string) =>
      words(base.policy, d).filter(w => w !== "'none'")
    assert.deepEqual(
      words(r.policy, 'script-src').filter(w => !w.startsWith("'sha256-")),
      row.script,
      `${name} script-src`,
    )
    assert.deepEqual(
      words(r.policy, 'connect-src').filter(
        w => !plain('connect-src').includes(w),
      ),
      row.connect,
      `${name} connect-src`,
    )
    assert.equal(
      directive(r.policy, 'img-src'),
      directive(base.policy, 'img-src'),
    )
    assert.equal(directive(r.policy, 'frame-src'), "'none'")
    assert.doesNotMatch(
      r.policy,
      /script-src[^;]*(unsafe|strict-dynamic)/,
      name,
    )
    assert.ok(!/'unsafe-eval'|'strict-dynamic'/.test(r.policy), name)
  }
})

test('GA4 and GTM together list the Google origins once; with img declared the vendor image origins join the list', () => {
  const r = compile(vendors('ga4', 'gtm'))
  assert.deepEqual(
    words(r.policy, 'script-src').filter(w => w.startsWith('https:')),
    ['https://www.googletagmanager.com'],
  )
  assert.deepEqual(words(r.policy, 'connect-src'), VENDORS.ga4.connect)
  const declared = compile(vendors('ga4', 'metaPixel'), undefined, {
    img: ['https://img.example.com'],
  })
  assert.deepEqual(words(declared.policy, 'img-src'), [
    "'self'",
    'data:',
    'https://img.example.com',
    'https://www.googletagmanager.com',
    'https://*.google-analytics.com',
    'https://www.facebook.com',
  ])
  // Culm's own origins: nothing else of the policy moved
  const without = compile(undefined, undefined, {
    img: ['https://img.example.com'],
  })
  assert.deepEqual(words(without.policy, 'img-src'), [
    "'self'",
    'data:',
    'https://img.example.com',
  ])
})

test('the Fathom image origin is in img-src under a declared origins.img, and not added while img-src is https:', () => {
  const declared = compile(vendors('fathom'), undefined, {
    img: ['https://img.example.com'],
  })
  assert.deepEqual(words(declared.policy, 'img-src'), [
    "'self'",
    'data:',
    'https://img.example.com',
    'https://cdn.usefathom.com',
  ])
  assert.deepEqual(
    words(compile(vendors('fathom')).policy, 'img-src'),
    words(compile().policy, 'img-src'),
  )
})

test('every page loads _culm/vendors.js with its hash and each vendor ID on its own tag, once, and the manifest names the widening', () => {
  const r = compile(vendors('ga4', 'metaPixel', 'fathom'))
  assert.deepEqual(r.problems, [])
  const files = new Map(r.files.map(f => [f.path, f.content]))
  assert.equal(files.get('_culm/vendors.js'), VENDORS_SCRIPT)
  assert.equal(r.files.filter(f => f.path === '_culm/vendors.js').length, 1)
  for (const path of ['index.html', 'about/index.html']) {
    const tag = vendorsTag(files.get(path)!)!
    assert.ok(tag, path)
    assert.ok(tag.includes(` integrity="${sha(VENDORS_SCRIPT)}"`), tag)
    assert.ok(tag.includes(' defer'), tag)
    assert.ok(tag.includes(` ${ATTR.ga4}="${IDS.ga4}"`), tag)
    assert.ok(tag.includes(` ${ATTR.metaPixel}="${IDS.metaPixel}"`), tag)
    assert.ok(tag.includes(` ${ATTR.fathom}="${IDS.fathom}"`), tag)
    assert.ok(
      !tag.includes('data-gtm') && !tag.includes('data-cloudflare'),
      tag,
    )
    // no inline script text for a vendor, so no host script, and the file is a hash like every Culm script
    const page = files
      .get(path)!
      .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '')
    assert.ok(!/googletagmanager|fbq\(|usefathom|gtag\(/.test(page), path)
  }
  assert.ok(words(r.policy, 'script-src').includes(`'${sha(VENDORS_SCRIPT)}'`))
  assert.deepEqual(r.manifest.policy, {
    widened: ['ga4', 'metaPixel', 'fathom'],
  })
  assert.deepEqual(
    r.manifest.scripts.find(s => s.name === 'vendors'),
    {
      name: 'vendors',
      bytes: byteLength(VENDORS_SCRIPT),
      pages: ['home', 'about'],
    },
  )
})

test('each vendor sets its own attribute and no other', () => {
  for (const name of Object.keys(IDS) as (keyof typeof IDS)[]) {
    const r = compile(vendors(name))
    const tag = vendorsTag(r.files.find(f => f.path === 'index.html')!.content)!
    const set = [...tag.matchAll(/ (data-[a-z0-9-]+)=/g)].map(m => m[1])
    assert.deepEqual(set, [ATTR[name]], name)
    assert.deepEqual(r.manifest.policy, { widened: [name] })
  }
})

test('on a site that swaps the pages keep swapping: data-n stays 1 and every page loads the one vendors file', () => {
  const r = compile(vendors('ga4'), 'swap')
  assert.deepEqual(r.problems, [])
  for (const f of r.files.filter(f => f.path.endsWith('.html'))) {
    assert.match(f.content, /<html[^>]* data-n="1"/, f.path)
    assert.ok(vendorsTag(f.content), f.path)
    assert.ok(f.content.includes('src="/_culm/nav.js"'), f.path)
  }
  assert.ok(words(r.policy, 'connect-src').includes("'self'"))
})

test('a site with no vendors is what it was: no tag, file, manifest policy, hash or origin', () => {
  for (const nav of [undefined, 'swap' as const]) {
    const r = compile(undefined, nav)
    assert.deepEqual(compile({}, nav), r)
    // Plausible alone is not a vendor
    const counted = compile(
      { plausible: { domain: 'example.com', api: 'https://plausible.io' } },
      nav,
    )
    for (const x of [r, counted]) {
      for (const f of x.files) assert.ok(!f.content.includes('vendors'), f.path)
      assert.ok(!x.files.some(f => f.path === '_culm/vendors.js'))
      assert.ok(!x.manifest.scripts.some(s => s.name === 'vendors'))
      assert.equal(x.manifest.policy, undefined)
      assert.ok(!x.policy.includes(sha(VENDORS_SCRIPT)))
      assert.doesNotMatch(
        x.policy,
        /googletagmanager|facebook|usefathom|cloudflare/,
      )
    }
    assert.equal(
      Object.hasOwn(JSON.parse(JSON.stringify(r.manifest)), 'policy'),
      false,
    )
  }
})

test('the editing canvas and the measured page carry no vendor tag', () => {
  for (const mode of ['edit', 'measure'] as const) {
    const r = compilePage(site(), 'home', {
      registry,
      mode,
      analytics: vendors('ga4'),
    })
    assert.ok(r.ok, JSON.stringify(r.problems))
    assert.ok(!r.html.includes('vendors.js'), mode)
    assert.ok(!r.assets?.some(a => a.path === '_culm/vendors.js'), mode)
  }
})

test('vendors are a reported row of their own, at their measured size, outside appScripts and sharedScripts', () => {
  assert.equal(BUDGETS.vendorsScript, byteLength(VENDORS_SCRIPT))
  const live = compilePage(site(), 'home', {
    registry,
    mode: 'live',
    analytics: vendors('ga4'),
  })
  assert.ok(live.ok, JSON.stringify(live.problems))
  assert.equal(live.stats.scriptBytes.vendors, byteLength(VENDORS_SCRIPT))
  const stats: PageStats = {
    bytes: 1,
    styleBytes: 1,
    scriptBytes: { base: 1, states: 0 },
    elements: 1,
    depth: 1,
  }
  const at = (vendors: number, more: object = {}) =>
    checkBudgets({
      ...stats,
      scriptBytes: { ...stats.scriptBytes, vendors, ...more },
    }).map(p => p.path)
  assert.deepEqual(at(BUDGETS.vendorsScript), [])
  assert.deepEqual(at(BUDGETS.vendorsScript + 1), ['vendorsScript'])
  assert.deepEqual(
    at(BUDGETS.vendorsScript, { modules: BUDGETS.appScripts }),
    [],
  )
})

test('core refuses what it cannot write: vendors without widenPolicy, an ID off the pattern, an unknown vendor, and a value that is not text', () => {
  const bad: [unknown, string][] = [
    [{ vendors: { ga4: IDS.ga4 } }, 'analytics.vendors'],
    [{ vendors: { ga4: IDS.ga4 }, widenPolicy: false }, 'analytics.vendors'],
    [{ vendors: { ga4: IDS.ga4 }, widenPolicy: 'true' }, 'analytics.vendors'],
    [
      { vendors: { ga4: 'G-abcd' }, widenPolicy: true },
      'analytics.vendors.ga4',
    ],
    [
      { vendors: { ga4: 'G-ABCD"></script><script>x' }, widenPolicy: true },
      'analytics.vendors.ga4',
    ],
    [{ vendors: { gtm: 'GTM-' }, widenPolicy: true }, 'analytics.vendors.gtm'],
    [{ vendors: { ga4: 12345 }, widenPolicy: true }, 'analytics.vendors.ga4'],
    [
      { vendors: { hubspot: 'x' }, widenPolicy: true },
      'analytics.vendors.hubspot',
    ],
    [{ vendors: ['ga4'], widenPolicy: true }, 'analytics.vendors'],
    [{ vendors: 'ga4', widenPolicy: true }, 'analytics.vendors'],
  ]
  for (const [analytics, path] of bad) {
    const r = compileSite(site(), {
      registry,
      links,
      analytics: analytics as Analytics,
    })
    assert.deepEqual(r.files, [], path)
    assert.ok(
      r.problems.some(p => p.path === path && p.code === 'INVALID_DOCUMENT'),
      `${path}: ${JSON.stringify(r.problems)}`,
    )
  }
  // the opt-in alone, with no vendor, widens nothing
  const none = compile({ widenPolicy: true })
  assert.deepEqual(none, compile())
  const empty = compile({ vendors: {}, widenPolicy: true })
  assert.deepEqual(empty, compile())
})
