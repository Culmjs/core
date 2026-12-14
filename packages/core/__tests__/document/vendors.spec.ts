import assert from 'node:assert/strict'
import { test } from 'node:test'
import { VENDORS } from '../../src/document/index.ts'

const GA = {
  script: ['https://www.googletagmanager.com'],
  connect: [
    'https://www.googletagmanager.com',
    'https://*.google-analytics.com',
    'https://analytics.google.com',
    'https://*.analytics.google.com',
  ],
  img: [
    'https://www.googletagmanager.com',
    'https://*.google-analytics.com',
    'https://analytics.google.com',
    'https://*.analytics.google.com',
  ],
  frame: [],
}

test('VENDORS is frozen, public, and holds the five vendors and nothing else', () => {
  assert.deepEqual(Object.keys(VENDORS).sort(), [
    'cloudflare',
    'fathom',
    'ga4',
    'gtm',
    'metaPixel',
  ])
  assert.ok(Object.isFrozen(VENDORS))
  for (const row of Object.values(VENDORS)) {
    assert.ok(Object.isFrozen(row))
    for (const k of ['script', 'connect', 'img', 'frame'] as const) {
      assert.ok(Object.isFrozen(row[k]), k)
      // an origin the policy may carry as written: https, a host, an optional leading wildcard label, nothing after it
      for (const o of row[k])
        assert.match(o, /^https:\/\/(\*\.)?[a-z0-9.-]+$/, o)
    }
  }
})

test('the rows hold the origins each vendor documents, and no more', () => {
  const { ga4, gtm, metaPixel, fathom, cloudflare } = VENDORS
  // Google's GA4 without Ads/Signals lists: analytics.google.com and *.analytics.google.com replace the broader *.google.com, and the Ads/Signals hosts are not listed
  for (const k of ['script', 'connect', 'img', 'frame'] as const)
    assert.deepEqual(ga4[k], GA[k], `ga4.${k}`)
  // GTM gets the Google Analytics origins only (Ruling 31)
  for (const k of ['script', 'connect', 'img', 'frame'] as const)
    assert.deepEqual(gtm[k], ga4[k], `gtm.${k}`)
  // Meta publishes no list: these are third-party guidance
  assert.deepEqual(metaPixel.script, ['https://connect.facebook.net'])
  assert.deepEqual(metaPixel.connect, ['https://www.facebook.com'])
  assert.deepEqual(metaPixel.img, ['https://www.facebook.com'])
  assert.deepEqual(metaPixel.frame, [])
  assert.deepEqual(fathom.script, ['https://cdn.usefathom.com'])
  assert.deepEqual(fathom.connect, ['https://cdn.usefathom.com'])
  assert.deepEqual(fathom.img, ['https://cdn.usefathom.com'])
  assert.deepEqual(fathom.frame, [])
  assert.deepEqual(cloudflare.script, ['https://static.cloudflareinsights.com'])
  assert.deepEqual(cloudflare.connect, ['https://cloudflareinsights.com'])
  assert.deepEqual([...cloudflare.img, ...cloudflare.frame], [])
  // nothing in any row widens past a host: no scheme source, no bare wildcard, no broad *.google.com or ads host
  for (const row of Object.values(VENDORS))
    for (const o of [...row.script, ...row.connect, ...row.img, ...row.frame])
      assert.doesNotMatch(
        o,
        /doubleclick|googlesyndication|\*\.google\.com|^https:$|\*$/,
        o,
      )
})

test('each row has the ID pattern of its vendor', () => {
  const ok: Record<string, string[]> = {
    ga4: ['G-ABCD123456', 'G-ABCD'],
    gtm: ['GTM-ABCD123', 'GTM-ABCD'],
    metaPixel: ['123456789012345', '123456'],
    fathom: ['ABCDEFGH', 'ABCD'],
    cloudflare: ['0123456789abcdef0123456789abcdef'],
  }
  const no: Record<string, string[]> = {
    ga4: ['g-ABCD1234', 'G-ABC', 'G-ABCD1234&x=1', 'UA-1234-1', 'G-ABCD 1234'],
    gtm: ['GTM-abcd', 'GTM-ABC', 'GTM-ABCD123"', 'G-ABCD123'],
    metaPixel: ['12345', '12345a', '1234567\n', '123456789012345678901'],
    fathom: ['abcd', 'ABC', 'ABCD1', 'ABCDEFGHIJKLM'],
    cloudflare: ['0123456789ABCDEF0123456789ABCDEF', 'abc', '0'.repeat(33)],
  }
  for (const [name, row] of Object.entries(VENDORS)) {
    const re = new RegExp(row.re)
    for (const id of ok[name]!) assert.match(id, re, `${name} ${id}`)
    for (const id of no[name]!) assert.doesNotMatch(id, re, `${name} ${id}`)
  }
})
