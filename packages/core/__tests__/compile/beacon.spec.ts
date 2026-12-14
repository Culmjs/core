import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import {
  BUDGETS,
  checkBudgets,
  compilePage,
  compileSite,
  sitePolicy,
  type Analytics,
  type PageStats,
} from '../../src/index.ts'
import { BEACON_SCRIPT } from '../../src/scripts/scriptsMin.ts'
import { byteLength } from '../../src/compile/budgets.ts'
import { text, twoPages, sampleRegistry } from '../kit.ts'

const registry = sampleRegistry()
const links = {
  page: (s: string) => (s === '/' ? '/' : `${s}/`),
  file: (i: string) => `/f/${i}`,
}
const sha = (s: string) =>
  `sha256-${createHash('sha256').update(s).digest('base64')}`
const PLAUSIBLE: Analytics = {
  plausible: { domain: 'example.com', api: 'https://plausible.io' },
}
const UMAMI: Analytics = {
  umami: {
    website: '123e4567-e89b-42d3-a456-426614174000',
    api: 'https://gateway.umami.is',
    path: '/api/send',
  },
}
const site = (navigation?: 'swap') =>
  twoPages([text('a', 'Home')], [text('b', 'About')], {
    ...(navigation && { navigation }),
  })
const compile = (analytics?: Analytics, navigation?: 'swap') =>
  compileSite(site(navigation), {
    registry,
    links,
    ...(analytics && { analytics }),
  })
const policyOf = (html: string) =>
  /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/
    .exec(html)![1]!
    .replaceAll('&#39;', "'")
const directive = (policy: string, name: string) =>
  policy
    .split('; ')
    .find(d => d.startsWith(name + ' '))!
    .slice(name.length + 1)
const beaconTag = (html: string) =>
  /<script [^>]*src="\/_culm\/beacon\.js"[^>]*>/.exec(html)?.[0]

test('the policy takes a connect list that opens connect-src and nothing else, and refuses what is not a plain origin', () => {
  const base = sitePolicy({ scriptHashes: [] })
  const p = sitePolicy({
    scriptHashes: ['sha256-AAAA'],
    connect: ['https://plausible.io', 'https://stats.example.com'],
  })
  assert.equal(
    directive(p, 'connect-src'),
    'https://plausible.io https://stats.example.com',
  )
  // form-action, img-src, frame-src and script-src are what they were
  for (const d of ['form-action', 'img-src', 'frame-src', 'worker-src'])
    assert.equal(directive(p, d), directive(base, d), d)
  assert.equal(directive(p, 'script-src'), "'sha256-AAAA'")
  // after 'self' when pages fetch each other
  assert.equal(
    directive(
      sitePolicy({
        scriptHashes: [],
        navigation: true,
        connect: ['https://plausible.io', 'https://plausible.io'],
      }),
      'connect-src',
    ),
    "'self' https://plausible.io",
  )
  for (const bad of [
    'https://*.example.com',
    'https://x.com/path',
    'https://x.com;',
    "'unsafe-inline'",
    'http://example.com',
  ])
    assert.equal(
      directive(
        sitePolicy({ scriptHashes: [], connect: [bad] }),
        'connect-src',
      ),
      "'none'",
      bad,
    )
  // no connect: the same text as before
  assert.equal(sitePolicy({ scriptHashes: [], connect: [] }), base)
})

test('Plausible: every page loads _culm/beacon.js with its hash, the policy adds the provider origin to connect-src only, and the file is written once', () => {
  const r = compile(PLAUSIBLE)
  assert.deepEqual(r.problems, [])
  const files = new Map(r.files.map(f => [f.path, f.content]))
  assert.equal(files.get('_culm/beacon.js'), BEACON_SCRIPT)
  assert.equal(r.files.filter(f => f.path === '_culm/beacon.js').length, 1)
  for (const path of ['index.html', 'about/index.html']) {
    const html = files.get(path)!
    const tag = beaconTag(html)!
    assert.ok(tag, path)
    assert.ok(tag.includes(` integrity="${sha(BEACON_SCRIPT)}"`), tag)
    assert.ok(tag.includes(' defer'), tag)
    assert.ok(tag.includes(' data-plausible="example.com"'), tag)
    assert.ok(
      tag.includes(' data-plausible-api="https://plausible.io/api/event"'),
      tag,
    )
    assert.ok(!tag.includes('data-umami'), tag)
    assert.equal(policyOf(html), r.policy)
  }
  assert.equal(directive(r.policy, 'connect-src'), 'https://plausible.io')
  // script-src: hashes only, and the beacon's is one of them
  const scripts = directive(r.policy, 'script-src').split(' ')
  assert.ok(
    scripts.every(s => /^'sha256-[A-Za-z0-9+/=]+'$/.test(s)),
    r.policy,
  )
  assert.ok(scripts.includes(`'${sha(BEACON_SCRIPT)}'`))
  assert.equal(directive(r.policy, 'form-action'), "'self'")
  assert.ok(
    !r.policy.includes('unsafe-inline') ||
      /style-src 'unsafe-inline'/.test(r.policy),
  )
  assert.doesNotMatch(
    directive(r.policy, 'script-src'),
    /unsafe|strict-dynamic|https:/,
  )
  // the manifest prices the file as its own script
  assert.deepEqual(
    r.manifest.scripts.find(s => s.name === 'beacon'),
    {
      name: 'beacon',
      bytes: byteLength(BEACON_SCRIPT),
      pages: ['home', 'about'],
    },
  )
})

test('Plausible with its own server, and Umami with its default and its own path', () => {
  const own = compile({
    plausible: { domain: 'example.com', api: 'https://stats.example.com' },
  })
  const html = own.files.find(f => f.path === 'index.html')!.content
  assert.ok(
    beaconTag(html)!.includes(
      ' data-plausible-api="https://stats.example.com/api/event"',
    ),
  )
  assert.equal(
    directive(own.policy, 'connect-src'),
    'https://stats.example.com',
  )

  const u = compile(UMAMI)
  const tag = beaconTag(u.files.find(f => f.path === 'index.html')!.content)!
  assert.ok(
    tag.includes(' data-umami="123e4567-e89b-42d3-a456-426614174000"'),
    tag,
  )
  assert.ok(
    tag.includes(' data-umami-api="https://gateway.umami.is/api/send"'),
    tag,
  )
  assert.ok(!tag.includes('data-plausible'), tag)
  assert.equal(directive(u.policy, 'connect-src'), 'https://gateway.umami.is')

  const moved = compile({
    umami: {
      ...UMAMI.umami!,
      api: 'http://localhost:3001',
      path: '/stats/collect',
    },
  })
  const m = beaconTag(moved.files.find(f => f.path === 'index.html')!.content)!
  assert.ok(
    m.includes(' data-umami-api="http://localhost:3001/stats/collect"'),
    m,
  )
  assert.equal(directive(moved.policy, 'connect-src'), 'http://localhost:3001')

  // both, on one server: the origin is listed once
  const both = compile({
    plausible: { domain: 'example.com', api: 'https://stats.example.com' },
    umami: { ...UMAMI.umami!, api: 'https://stats.example.com' },
  })
  assert.equal(
    directive(both.policy, 'connect-src'),
    'https://stats.example.com',
  )
  const bt = beaconTag(both.files.find(f => f.path === 'index.html')!.content)!
  assert.ok(bt.includes('data-plausible=') && bt.includes('data-umami='), bt)
})

test('on a site that swaps the pages keep swapping: data-n stays 1, connect-src keeps self, and the beacon is a file every page loads', () => {
  const r = compile(PLAUSIBLE, 'swap')
  assert.deepEqual(r.problems, [])
  for (const f of r.files.filter(f => f.path.endsWith('.html'))) {
    assert.match(f.content, /<html[^>]* data-n="1"/, f.path)
    assert.ok(beaconTag(f.content), f.path)
    assert.ok(f.content.includes('src="/_culm/nav.js"'), f.path)
  }
  assert.equal(
    directive(r.policy, 'connect-src'),
    "'self' https://plausible.io",
  )
})

test('a site with no analytics is what it was: no beacon tag, file, manifest row, hash or connect origin', () => {
  for (const nav of [undefined, 'swap' as const]) {
    const r = compile(undefined, nav)
    const none = compile({}, nav)
    assert.deepEqual(none, r, 'an empty analytics changes nothing')
    for (const f of r.files) assert.ok(!f.content.includes('beacon'), f.path)
    assert.ok(!r.files.some(f => f.path === '_culm/beacon.js'))
    assert.ok(!r.manifest.scripts.some(s => s.name === 'beacon'))
    assert.ok(!r.policy.includes(sha(BEACON_SCRIPT)))
    assert.match(r.policy, /connect-src ('self'|'none'); /)
    const page = compilePage(site(nav), 'home', { registry, mode: 'live' })
    assert.ok(page.ok)
    assert.equal(page.stats.scriptBytes.beacon, undefined)
    assert.ok(!page.assets?.some(a => a.path === '_culm/beacon.js'))
  }
})

test('the editing canvas and the measured page carry no beacon', () => {
  for (const mode of ['edit', 'measure'] as const) {
    const r = compilePage(site(), 'home', {
      registry,
      mode,
      analytics: PLAUSIBLE,
    })
    assert.ok(r.ok, JSON.stringify(r.problems))
    assert.ok(!r.html.includes('beacon'), mode)
    assert.ok(!r.assets?.some(a => a.path === '_culm/beacon.js'), mode)
  }
})

test('the beacon is a reported row of its own, at its measured size, outside appScripts and sharedScripts', () => {
  assert.equal(BUDGETS.beaconScript, byteLength(BEACON_SCRIPT))
  const live = compilePage(site(), 'home', {
    registry,
    mode: 'live',
    analytics: PLAUSIBLE,
  })
  assert.ok(live.ok, JSON.stringify(live.problems))
  assert.equal(live.stats.scriptBytes.beacon, byteLength(BEACON_SCRIPT))
  // a measured page reports what a build of it ships
  const measured = compilePage(site(), 'home', {
    registry,
    mode: 'measure',
    analytics: PLAUSIBLE,
  })
  assert.ok(measured.ok)
  assert.equal(measured.stats.scriptBytes.beacon, byteLength(BEACON_SCRIPT))
  // adding it to a page adds one row and moves neither shared total
  const without = compilePage(site(), 'home', { registry, mode: 'live' })
  assert.ok(without.ok)
  const rows = (s: PageStats) => {
    const {
      base,
      states,
      timeline = 0,
      gpuLoader = 0,
      gpuHost = 0,
    } = s.scriptBytes
    return base + states + timeline + gpuLoader + gpuHost
  }
  assert.equal(rows(live.stats), rows(without.stats))
  const stats: PageStats = {
    bytes: 1,
    styleBytes: 1,
    scriptBytes: { base: 1, states: 0 },
    elements: 1,
    depth: 1,
  }
  assert.deepEqual(
    checkBudgets({
      ...stats,
      scriptBytes: { ...stats.scriptBytes, beacon: BUDGETS.beaconScript },
    }),
    [],
  )
  const over = checkBudgets({
    ...stats,
    scriptBytes: { ...stats.scriptBytes, beacon: BUDGETS.beaconScript + 1 },
  })
  assert.deepEqual(
    over.map(p => p.path),
    ['beaconScript'],
  )
  // and it does not eat appScripts
  assert.deepEqual(
    checkBudgets({
      ...stats,
      scriptBytes: {
        ...stats.scriptBytes,
        beacon: BUDGETS.beaconScript,
        modules: BUDGETS.appScripts,
      },
    }),
    [],
  )
})

test('an analytics the compiler cannot write is refused at its place, before anything is written', () => {
  const bad: [Analytics | unknown, string][] = [
    [
      { plausible: { domain: 'Example.com', api: 'https://plausible.io' } },
      'analytics.plausible.domain',
    ],
    [
      { plausible: { domain: 'example.com', api: 'http://plausible.io' } },
      'analytics.plausible.api',
    ],
    [
      {
        plausible: { domain: 'example.com', api: 'http://localhost.evil.com' },
      },
      'analytics.plausible.api',
    ],
    [
      { plausible: { domain: 'example.com', api: 'http://localhost@x' } },
      'analytics.plausible.api',
    ],
    [
      { plausible: { domain: 'example.com', api: 'https://host:443' } },
      'analytics.plausible.api',
    ],
    [
      { plausible: { domain: 'example.com', api: 'https://x.com/p' } },
      'analytics.plausible.api',
    ],
    [{ umami: { ...UMAMI.umami, website: 'nope' } }, 'analytics.umami.website'],
    [{ umami: { ...UMAMI.umami, path: 'api/send' } }, 'analytics.umami.path'],
    [{ umami: { ...UMAMI.umami, path: '/a"b' } }, 'analytics.umami.path'],
    ['plausible', 'analytics'],
    [{ plausible: 'example.com' }, 'analytics.plausible'],
    // unknown keys on analytics, plausible and umami are refused (aligned with folder/trackers.ts)
    [{ extra: 1 }, 'analytics.extra'],
    [
      {
        plausible: {
          domain: 'example.com',
          api: 'https://plausible.io',
          extra: 1,
        },
      },
      'analytics.plausible.extra',
    ],
    [{ umami: { ...UMAMI.umami, extra: 1 } }, 'analytics.umami.extra'],
    // malformed RFC host labels are refused
    [
      { plausible: { domain: 'a..b', api: 'https://plausible.io' } },
      'analytics.plausible.domain',
    ],
    [
      { plausible: { domain: 'a.-.b', api: 'https://plausible.io' } },
      'analytics.plausible.domain',
    ],
    [
      { plausible: { domain: 'a.-b.com', api: 'https://plausible.io' } },
      'analytics.plausible.domain',
    ],
    [
      { plausible: { domain: 'a.b-.com', api: 'https://plausible.io' } },
      'analytics.plausible.domain',
    ],
    [
      {
        plausible: {
          domain: `${'a'.repeat(64)}.com`,
          api: 'https://plausible.io',
        },
      },
      'analytics.plausible.domain',
    ],
    [
      {
        plausible: {
          domain: `${`${'a'.repeat(60)}.`.repeat(5)}com`,
          api: 'https://plausible.io',
        },
      },
      'analytics.plausible.domain',
    ],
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
})
