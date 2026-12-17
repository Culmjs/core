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

test('client.js is self-contained, deterministic and at most 134,255 bytes Brotli', t => {
  const text = renderClient()
  assert.equal(text, renderClient())
  const brotli = brotliCompressSync(text).length
  t.diagnostic(
    `client.js: ${Buffer.byteLength(text)} B raw, ${brotli} B Brotli`,
  )
  assert.ok(
    brotli <= 134_255,
    `${brotli} B Brotli is over 134,255 B (ruling 11, raised forty times, last re-pinned for the measure hook review fixes (a cap of MEASURE_HITS_MAX hits per plug-in, hits read inside the plug-in's try, which core's measure checks carry into the client), exact measure 134,255 against a pin of 134,140; before that for the plug-in measure hook (Plugin.measure, registry measures() and checkIds(), plug-in checks in runChecks, Report.plugins, which core's registry and measure code carry into the client), exact measure 134,140 against a pin of 133,759; before that in 0.0.1-beta.9 for the audit fixes (core validation, style/registry hardening, host scripts, islandsHost compaction), exact measure 133,759 against a pin of 132,707; before that in 0.0.1-beta.9 for the runtime audit hardening (S4, S11, S21, B16, B17, B25, B26, B27 in core shipped host scripts), exact measure 132,707 against a pin of 132,623; before that in 0.0.1-beta.9 at the release check, lowered to the measure 132,583 + 40 from a pin of 132,813 that stood 230 B above it (the pin had been set at 132,773 + 40; a later change to a ceiling's digits moved the measure); before that in 0.0.1-beta.9 for the four cookie-prompt words a language's labels may now carry (consent, consentText, accept, decline: their keys, consentText's own 200-character bound and the sentence that lists the known words, which core's validation carries into the client; the prompt's English words, its rule, its markup and the exempt sum in build are site-only and stay out of the client), measure 132,773 + 40 against a pin of 132,623; before that in 0.0.1-beta.9 for the skip rule left out of the page's css comparison (PageStats.styleExempt), which core's compile and budget code carries into the client, measure 132,583 + 40 against a pin of 132,518 and a measure of 132,478 before; before that in 0.0.1-beta.9 for the surface's refusal of a menu toggle (surface.toggle), which a surface can draw on a menu that folds on phone and so must refuse as a site does, measure 132,478 + 40 against a pin of 132,587 and a measure of 132,561 before, the measure falling because the one sentence is now shared by the site and surface checks; before that in 0.0.1-beta.9 for the host default of appScripts, 12,073 where it was 12,000, which core's registry limits carry into the client, measure 132,547 + 40 against 132,494 before; before that in 0.0.1-beta.9 for a language's labels, which translate the words the menus, breadcrumb and skip link write and which core's validation and compile code carry into the client, measure 132,494 + 40 against 132,302 before; before that in 0.0.1-beta.9 for the dialog name now resolved against the page (a labelledBy that names nothing falls back to the heading), which core's compile code carries into the client, measure 132,302 + 40 against 132,218 before; before that in 0.0.1-beta.9 for the skip link rule and its text, the dialog name and the heading it finds, measure 132,218 + 40 against 132,007 before; before that in 0.0.1-beta.9 for the surface's refusal of a field's post name under its own rule, which a surface never posts, measure 132,007 + 40 against 131,897 before; before that in 0.0.1-beta.9 for the one show-condition truth table and the refusal of a tag word the filter would drop, measure 131,897 + 40 against 131,505 before; before that on 2026-12-13 for the check exceptions a plug-in declares, measure 131,505 + 40 against 131,075 before; before that for the looks a plug-in ships, measure 131,075 + 40 against 130,323 before; before that for the plug-in colours and shadows, measure 130,323 + 40 against 130,077 before; before that for a shadow list of up to four layers, measure 130,090 against 129,632 before; raised again the same day to the measure 130,077 + 40 after the button with no link became a button; before that on 2026-12-12 for a required node in a closed details, measure 129,686 + 40; before that for the CSS paper cuts: code containment, framed legend, donut legend fit; lowered after the site-check split on 2026-12-12): shrink core or ask the owner`,
  )
  assert.doesNotMatch(text, /\bimport\s*[\s{("'*]/) // same regex as the mount.js test
  assert.doesNotMatch(text, /\beval\(|new Function\b/)
  // site-only pieces stay out of a surface's client: the page-view beacon (its file, its settings and its validation), the vendor table
  // and loader (their hosts, settings and validation) and any tracker text a later task adds (beta.9 Tasks 9.16 to 9.18); the one trace
  // of each is its `beaconScript` or `vendorsScript` row of BUDGETS
  assert.doesNotMatch(
    text,
    /data-plausible|data-umami|api\/event|culm:nav|__culmBeaconLocal|analytics\.plausible|analytics\.umami|googletagmanager|google-analytics|facebook\.net|usefathom|cloudflareinsights|data-ga4|data-gtm|data-meta-pixel|data-fathom|data-cloudflare|analytics\.vendors|widenPolicy|fbevents|gtag|s-consent|culm-consent|Cookie choice|analytics cookies/,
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
