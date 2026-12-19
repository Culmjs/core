import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { transformSync } from 'esbuild'
import { hostBeacon } from '../../src/scripts/beaconHost.ts'
import {
  BEACON_INTEGRITY,
  BEACON_PATH,
  BEACON_SCRIPT,
  INLINE_HASHES,
} from '../../src/scripts/scriptsMin.ts'

type Sent = { url: string; init: Record<string, unknown> }
type Fn = () => void

/** A page of one host, with the settings on the beacon's own script tag, and what a page views counts: every request the script makes. */
function rig(
  settings: Record<string, string>,
  o: {
    host?: string
    seam?: boolean
    reject?: boolean
    referrer?: string
  } = {},
) {
  const sent: Sent[] = []
  const ls = new Map<string, Fn[]>()
  const place = { path: '/', search: '', hash: '' }
  const d = {
    title: 'Home',
    referrer: o.referrer ?? 'https://ref.example/',
    currentScript: {
      getAttribute: (k: string) => settings[k] ?? null,
    },
    addEventListener: (t: string, f: Fn) =>
      ls.set(t, [...(ls.get(t) ?? []), f]),
  }
  const w = {
    location: {
      hostname: o.host ?? 'example.com',
      get origin() {
        return `https://${o.host ?? 'example.com'}`
      },
      get pathname() {
        return place.path
      },
      get search() {
        return place.search
      },
      get hash() {
        return place.hash
      },
      get href() {
        return `https://${o.host ?? 'example.com'}${place.path}${place.search}${place.hash}`
      },
    },
    navigator: { language: 'sv-SE' },
    screen: { width: 1280, height: 800 },
    fetch: (url: string, init: Record<string, unknown>) => {
      sent.push({ url, init })
      return o.reject
        ? Promise.reject(new TypeError('offline'))
        : Promise.resolve({})
    },
    ...(o.seam ? { __culmBeaconLocal: 1 } : {}),
  }
  hostBeacon(d as never, w as never)
  return {
    sent,
    /** A swap: the page's place and title are the new page's, then the event. */
    nav: (path: string, title: string, search = '', hash = '') => {
      place.path = path
      place.search = search
      place.hash = hash
      d.title = title
      ls.get('culm:nav')?.forEach(f => f())
    },
    listens: [...ls.keys()],
  }
}
const body = (s: Sent) => JSON.parse(s.init.body as string)
const PLAUSIBLE = {
  'data-plausible': 'example.com',
  'data-plausible-api': 'https://plausible.io/api/event',
}
const UMAMI = {
  'data-umami': '123e4567-e89b-42d3-a456-426614174000',
  'data-umami-api': 'https://gateway.umami.is/api/send',
}

test('Plausible: one page view on load, as text/plain JSON to its endpoint, kept alive past the page', () => {
  const r = rig(PLAUSIBLE)
  assert.equal(r.sent.length, 1)
  const [s] = r.sent
  assert.equal(s!.url, 'https://plausible.io/api/event')
  assert.equal(s!.init.method, 'POST')
  assert.equal(s!.init.keepalive, true)
  assert.equal(s!.init.credentials, 'omit')
  assert.deepEqual(s!.init.headers, { 'content-type': 'text/plain' })
  assert.deepEqual(body(s!), {
    name: 'pageview',
    url: 'https://example.com/',
    domain: 'example.com',
    referrer: 'https://ref.example/',
  })
})

test('S17: the first view sends the referrer without a #fragment, whatever the browser hands over', () => {
  const r = rig(
    { ...PLAUSIBLE, ...UMAMI },
    { referrer: 'https://ref.example/p?x=1#secret-fragment' },
  )
  assert.equal(body(r.sent[0]!).referrer, 'https://ref.example/p?x=1')
  assert.equal(body(r.sent[1]!).payload.referrer, 'https://ref.example/p?x=1')
})

test('Umami: one page view on load, as JSON, with the fields its API reads', () => {
  const r = rig(UMAMI)
  assert.equal(r.sent.length, 1)
  const [s] = r.sent
  assert.equal(s!.url, 'https://gateway.umami.is/api/send')
  assert.equal(s!.init.credentials, 'omit')
  assert.deepEqual(s!.init.headers, { 'content-type': 'application/json' })
  assert.deepEqual(body(s!), {
    type: 'event',
    payload: {
      hostname: 'example.com',
      language: 'sv-SE',
      referrer: 'https://ref.example/',
      screen: '1280x800',
      title: 'Home',
      url: '/',
      website: '123e4567-e89b-42d3-a456-426614174000',
    },
  })
})

test('one more page view for each culm:nav, with the new address and title, and the page left is the referrer', () => {
  const r = rig({ ...PLAUSIBLE, ...UMAMI })
  assert.equal(r.sent.length, 2)
  r.nav('/about/', 'About · Ada', '?a=1', '#secret-fragment')
  assert.equal(r.sent.length, 4)
  const [p, u] = r.sent.slice(2)
  assert.equal(p!.url, 'https://plausible.io/api/event')
  assert.deepEqual(body(p!), {
    name: 'pageview',
    url: 'https://example.com/about/?a=1',
    domain: 'example.com',
    referrer: 'https://example.com/',
  })
  assert.equal(u!.url, 'https://gateway.umami.is/api/send')
  assert.equal(body(u!).payload.title, 'About · Ada')
  assert.equal(body(u!).payload.url, '/about/?a=1')
  assert.equal(body(u!).payload.referrer, 'https://example.com/')
  r.nav('/', 'Home · Ada')
  assert.equal(r.sent.length, 6)
  // SPA referrer strips #hash on both Plausible and Umami
  assert.equal(body(r.sent[4]!).referrer, 'https://example.com/about/?a=1')
  assert.equal(
    body(r.sent[5]!).payload.referrer,
    'https://example.com/about/?a=1',
  )
})

test('it does nothing on file://, localhost, 0.0.0.0, 127.x, ::1 and *.localhost, not even a listener, unless a test sets the seam', () => {
  for (const host of [
    '',
    'localhost',
    '0.0.0.0',
    '127.0.0.1',
    '127.0.0.2',
    '127.0.0.10',
    '127.255.255.254',
    '::1',
    '[::1]',
    'site.localhost',
    'a.b.localhost',
  ]) {
    const r = rig({ ...PLAUSIBLE, ...UMAMI }, { host })
    assert.deepEqual(r.sent, [], host || '(empty)')
    assert.deepEqual(r.listens, [], host || '(empty)')
    r.nav('/x/', 'X')
    assert.deepEqual(r.sent, [], host || '(empty)')
    const seamed = rig(PLAUSIBLE, { host, seam: true })
    assert.equal(seamed.sent.length, 1, `${host || '(empty)'} with the seam`)
  }
  // a host that only looks like one is counted
  for (const host of [
    'notlocalhost',
    'localhost.evil.com',
    '127.0.0.1.example.com',
    '128.0.0.1',
    'example.com',
  ])
    assert.equal(rig(PLAUSIBLE, { host }).sent.length, 1, host)
})

test('a refused or failed request is not an error on the page, and a page with no settings sends nothing', async () => {
  const r = rig(PLAUSIBLE, { reject: true })
  r.nav('/b/', 'B')
  await new Promise(res => setImmediate(res))
  assert.equal(r.sent.length, 2)
  assert.deepEqual(rig({}).sent, [])
})

test('the shipped file: ES2017, no markup writes, its hash is no inline hash, and it sits where the page asks for it', () => {
  assert.equal(BEACON_PATH, '_culm/beacon.js')
  const out = (target: string) =>
    transformSync(BEACON_SCRIPT, { target, minify: false }).code
  assert.equal(out('es2017'), out('esnext'))
  assert.doesNotMatch(
    BEACON_SCRIPT,
    /innerHTML|eval\(|new Function|document\.write|import\(|\?\.|\?\?/,
  )
  assert.equal(
    BEACON_INTEGRITY,
    `sha256-${createHash('sha256').update(BEACON_SCRIPT).digest('base64')}`,
  )
  assert.ok(!INLINE_HASHES.includes(BEACON_INTEGRITY))
  // the visitor's cookies and storage are never read or written
  assert.doesNotMatch(BEACON_SCRIPT, /cookie|localStorage|sessionStorage/)
})
