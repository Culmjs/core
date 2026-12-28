import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { SCHEMA_VERSION } from '@culmjs/core'
import { test } from 'node:test'
import { brotliCompressSync } from 'node:zlib'
import { LOOK } from '../../packages/core/__tests__/kit.ts'
import { renderClient } from '../build-client.ts'

test('client.js is self-contained and deterministic', t => {
  const text = renderClient()
  assert.equal(text, renderClient())
  const brotli = brotliCompressSync(text).length
  t.diagnostic(
    `client.js: ${Buffer.byteLength(text)} B raw, ${brotli} B Brotli`,
  )
  assert.doesNotMatch(text, /\bimport\s*[\s{("'*]/) // same regex as the mount.js test
  assert.doesNotMatch(text, /\beval\(|new Function\b/)
  // site-only pieces stay out of a surface's client: the page-view beacon (its file, its settings and its validation), the vendor table
  // and loader (their hosts, settings and validation) and any tracker text a later task adds (beta.9 Tasks 9.16 to 9.18); the one trace
  // of each is its script's own row in PageStats.scriptBytes
  assert.doesNotMatch(
    text,
    /data-plausible|data-umami|api\/event|culm:nav|__culmBeaconLocal|analytics\.plausible|analytics\.umami|googletagmanager|google-analytics|facebook\.net|usefathom|cloudflareinsights|data-ga4|data-gtm|data-meta-pixel|data-fathom|data-cloudflare|analytics\.vendors|widenPolicy|fbevents|gtag|s-consent|culm-consent|Cookie choice|analytics cookies/,
  )
  // the checks only a site runs (`validate/siteChecks.ts`), one sentence of each large file, and what only a site draws (`compile/siteParts.ts`):
  // the languages of code colours, the menus of a set of pages and the search
  assert.doesNotMatch(
    text,
    /A dialog needs a name|nothing a tool can run|The not-found page is one page|a live list copies every row|A state trigger needs|namespace satisfies|instanceof synchronized|\[rel=next\]|flex-direction:column;flex-wrap:nowrap|_culm\/-|_culm\/search/,
  )
  // the final statement only: the bundle's strings contain `export { name as default }`
  const tail = text.match(/export\s*\{([^}]*)\};?\s*$/)
  assert.ok(tail, 'ends in one export statement')
  assert.deepEqual(
    tail[1]!
      .split(',')
      .map(s => s.split(' as ').pop()!.trim())
      .sort(),
    [
      'API_VERSION',
      'SCHEMA_VERSION',
      'createRegistry',
      'createSurface',
      'emptySite',
    ],
  )
})

test('client.js exports emptySite and the core SCHEMA_VERSION, and a surface seeds from emptySite', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'culm-client-'))
  try {
    const file = join(dir, 'client.js')
    writeFileSync(file, renderClient())
    const m = await import(pathToFileURL(file).href)
    assert.equal(typeof m.emptySite, 'function')
    assert.equal(m.SCHEMA_VERSION, SCHEMA_VERSION)
    const made = m.createSurface({
      document: m.emptySite('surface', LOOK),
      registry: m.createRegistry(),
      profile: {
        kinds: ['column', 'text'],
        blocks: [],
        layout: 'desktop',
        elements: 40,
        depth: 6,
      },
    })
    assert.equal(made.ok, true, JSON.stringify(made))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('client.js carries the Lucide shapes, so it and the THIRD_PARTY_NOTICES of core and surface carry the Lucide and Feather notices', () => {
  const text = renderClient()
  assert.ok(text.includes('m22 7-8.991 5.727'), 'the mail icon is bundled')
  assert.match(
    text.slice(0, 300),
    /^\/\*! [^\n]*Lucide[^\n]*ISC[^\n]*Feather[^\n]*MIT[^\n]*THIRD_PARTY_NOTICES/,
  )
  for (const pkg of ['core', 'surface']) {
    const licence = readFileSync(
      new URL(`../../packages/${pkg}/THIRD_PARTY_NOTICES`, import.meta.url),
      'utf8',
    ).replace(/\s+/g, ' ')
    for (const part of [
      'Lucide Contributors 2022',
      'Cole Bemis 2013-2022',
      // the ISC permission notice and the MIT one, each needed in all copies
      'provided that the above copyright notice and this permission notice appear in all copies',
      'The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software',
      'CC0 1.0',
    ])
      assert.ok(
        licence.includes(part),
        `${pkg}/THIRD_PARTY_NOTICES lacks: ${part}`,
      )
  }
})

test('the checks only a site needs stay out of the client', () => {
  // one sentence of the site's checks: they come together, about 60 KB of them
  const client = renderClient()
  assert.ok(!client.includes('is no block of the header'))
  // and what a language changes in the header, which a surface does not have
  assert.doesNotMatch(client, /structuredClone\(\w+\.overrides\?\./)
})
