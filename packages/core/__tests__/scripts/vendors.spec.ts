import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { hostVendors } from '../../src/scripts/vendorsHost.ts'
import {
  VENDORS_INTEGRITY,
  VENDORS_PATH,
  VENDORS_SCRIPT,
} from '../../src/scripts/scriptsMin.ts'

type Tag = { src?: string; async?: boolean; attrs: Record<string, string> }

/** A page of one host, with the settings on the script's own tag; what it makes is every script tag it appends to the head. */
function world(
  run: (d: never, w: never) => void,
  settings: Record<string, string>,
  o: { host?: string; seam?: boolean },
) {
  const tags: Tag[] = []
  const d = {
    currentScript: { getAttribute: (k: string) => settings[k] ?? null },
    head: {
      appendChild: (t: Tag) => void tags.push(t),
    },
    createElement: (name: string) => {
      assert.equal(name, 'script')
      const t: Tag = {
        attrs: {},
      }
      return Object.assign(t, {
        setAttribute: (k: string, v: string) => void (t.attrs[k] = v),
      })
    },
  }
  const w: Record<string, unknown> = {
    location: { hostname: o.host ?? 'example.com' },
    ...(o.seam ? { __culmBeaconLocal: 1 } : {}),
  }
  run(d as never, w as never)
  return { tags, w }
}

/** The source and the shipped text, side by side: they must make the same tags and the same globals. */
function rig(
  settings: Record<string, string>,
  o: { host?: string; seam?: boolean } = {},
) {
  const src = world(hostVendors, settings, o)
  const shipped = world(
    (d, w) => new Function('document', 'window', VENDORS_SCRIPT)(d, w),
    settings,
    o,
  )
  assert.equal(JSON.stringify(shipped.tags), JSON.stringify(src.tags))
  assert.deepEqual(Object.keys(shipped.w), Object.keys(src.w))
  return src
}

test('GA4: gtag is a function that pushes its arguments object, the config is queued, and the Google tag loads from the documented host', () => {
  const { tags, w } = rig({ 'data-ga4': 'G-ABCD123456' })
  assert.equal(tags.length, 1)
  assert.equal(
    tags[0]!.src,
    'https://www.googletagmanager.com/gtag/js?id=G-ABCD123456',
  )
  assert.equal(tags[0]!.async, true)
  const layer = w.dataLayer as ArrayLike<unknown>[]
  assert.equal(layer.length, 2)
  // an `arguments` object, not an array: gtag.js ignores a pushed array
  for (const e of layer) assert.ok(!Array.isArray(e))
  assert.deepEqual(Array.from(layer[0]!).slice(0, 1), ['js'])
  assert.ok(Array.from(layer[0]!)[1] instanceof Date)
  assert.deepEqual(Array.from(layer[1]!), ['config', 'G-ABCD123456'])
  assert.equal(typeof w.gtag, 'function')
})

test('GTM: gtm.start is pushed first and gtm.js loads from the documented host', () => {
  const { tags, w } = rig({ 'data-gtm': 'GTM-ABCD123' })
  assert.equal(tags.length, 1)
  assert.equal(
    tags[0]!.src,
    'https://www.googletagmanager.com/gtm.js?id=GTM-ABCD123',
  )
  assert.equal(tags[0]!.async, true)
  const layer = w.dataLayer as { 'gtm.start': number; event: string }[]
  assert.equal(layer.length, 1)
  assert.equal(layer[0]!.event, 'gtm.js')
  assert.equal(typeof layer[0]!['gtm.start'], 'number')
})

test('GA4 and GTM together share one dataLayer', () => {
  const { tags, w } = rig({ 'data-ga4': 'G-ABCD1234', 'data-gtm': 'GTM-ABCD' })
  assert.equal(tags.length, 2)
  assert.equal((w.dataLayer as unknown[]).length, 3)
})

test('Meta Pixel: fbq is the documented stub (queue, push, loaded, version), init and PageView are queued, and fbevents.js loads', () => {
  const { tags, w } = rig({ 'data-meta-pixel': '123456789012345' })
  assert.equal(tags.length, 1)
  assert.equal(tags[0]!.src, 'https://connect.facebook.net/en_US/fbevents.js')
  assert.equal(tags[0]!.async, true)
  const fbq = w.fbq as unknown as {
    queue: ArrayLike<unknown>[]
    push: unknown
    loaded: boolean
    version: string
  }
  assert.equal(typeof fbq, 'function')
  assert.equal(fbq.push, fbq)
  assert.equal(w._fbq, fbq)
  assert.equal(fbq.loaded, true)
  assert.equal(fbq.version, '2.0')
  assert.deepEqual(
    fbq.queue.map(a => Array.from(a)),
    [
      ['init', '123456789012345'],
      ['track', 'PageView'],
    ],
  )
  // the real script replaces the stub: callMethod takes the queue's place
  const called: unknown[][] = []
  ;(fbq as unknown as { callMethod: (...a: unknown[]) => void }).callMethod = (
    ...a
  ) => void called.push(a)
  ;(w.fbq as (...a: unknown[]) => void)('track', 'Lead')
  assert.deepEqual(called, [['track', 'Lead']])
})

test('Fathom: its script loads with the site ID, and history page views are its own (data-spa auto)', () => {
  const { tags } = rig({ 'data-fathom': 'ABCDEFGH' })
  assert.equal(tags.length, 1)
  assert.equal(tags[0]!.src, 'https://cdn.usefathom.com/script.js')
  assert.deepEqual(tags[0]!.attrs, {
    'data-site': 'ABCDEFGH',
    'data-spa': 'auto',
  })
})

test('Cloudflare: its beacon loads with the token as it documents, in data-cf-beacon', () => {
  const { tags } = rig({
    'data-cloudflare': '0123456789abcdef0123456789abcdef',
  })
  assert.equal(tags.length, 1)
  assert.equal(
    tags[0]!.src,
    'https://static.cloudflareinsights.com/beacon.min.js',
  )
  assert.deepEqual(JSON.parse(tags[0]!.attrs['data-cf-beacon']!), {
    token: '0123456789abcdef0123456789abcdef',
  })
})

test('a vendor with no setting is not started, and nothing is made of nothing', () => {
  const { tags, w } = rig({})
  assert.deepEqual(tags, [])
  assert.deepEqual(Object.keys(w), ['location'])
  const one = rig({ 'data-fathom': 'ABCDEFGH' })
  assert.equal(one.w.dataLayer, undefined)
  assert.equal(one.w.fbq, undefined)
})

test('on a local address nothing starts, until a test sets the seam', () => {
  for (const host of ['localhost', '127.0.0.1', '[::1]', 'site.localhost']) {
    assert.deepEqual(
      rig({ 'data-fathom': 'ABCDEFGH' }, { host }).tags,
      [],
      host,
    )
    assert.equal(
      rig({ 'data-fathom': 'ABCDEFGH' }, { host, seam: true }).tags.length,
      1,
      host,
    )
  }
})

test('the shipped file is the one with the integrity hash, at its path', () => {
  assert.equal(VENDORS_PATH, '_culm/vendors.js')
  assert.equal(
    VENDORS_INTEGRITY,
    `sha256-${createHash('sha256').update(VENDORS_SCRIPT).digest('base64')}`,
  )
  assert.match(VENDORS_SCRIPT, /^\(function/)
  assert.doesNotMatch(
    VENDORS_SCRIPT,
    /eval|Function\(|innerHTML|document\.write/,
  )
})
