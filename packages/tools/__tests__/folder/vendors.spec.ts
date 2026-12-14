import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { join } from 'node:path'
import { VENDORS } from '@culmjs/core'
import { main } from '../../src/cli/main.ts'
import { startDev } from '../../src/dev/server.ts'
import {
  VENDOR_IDS,
  widenedNotice,
  widenedVendors,
} from '../../src/folder/trackers.ts'
import { folderMcpOptions } from '../../src/mcp/folderOptions.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { openProject } from '../../src/folder/project.ts'
import { copyFixture } from '../fixtures.ts'
import { connectClient } from '../mcp/serve.ts'

const GA4 = 'G-ABCD123456'
const VENDORS_ON = {
  plugins: [],
  out: 'dist',
  analytics: {
    vendors: { ga4: GA4, metaPixel: '123456789012345' },
    widenPolicy: true,
  },
}

async function folder(culm: unknown) {
  const dir = await copyFixture('site-basic')
  await writeFile(join(dir, 'culm.json'), JSON.stringify(culm))
  return dir
}
async function run(args: string[], cwd: string) {
  let out = '',
    err = ''
  const code = await main(args, {
    cwd,
    out: s => void (out += s),
    err: s => void (err += s),
    measure: (async () => ({
      findings: [],
      measured: [],
      incomplete: [],
    })) as never,
  })
  return { code, out, err }
}
const NOTICE = /^The site policy is widened for .*$/gm

test('the vendor ID patterns are the table rows, one source', () => {
  for (const [name, row] of Object.entries(VENDORS))
    assert.equal(
      VENDOR_IDS[name as keyof typeof VENDOR_IDS].pattern.source,
      new RegExp(row.re).source,
      name,
    )
})

test('the notice names each vendor, its origins and the claim that no longer holds; img-src only when the site lists image origins', () => {
  const a = { vendors: { ga4: GA4 }, widenPolicy: true as const }
  const n = widenedNotice(a, false)!
  assert.equal(
    n,
    "The site policy is widened for ga4: script-src lists https://www.googletagmanager.com; connect-src lists https://www.googletagmanager.com, https://*.google-analytics.com, https://analytics.google.com, https://*.analytics.google.com. Culm's claim that every script is listed by hash no longer holds for this site: those hosts can serve it any script they choose.",
  )
  assert.equal(n.split('\n').length, 1, 'one notice, one line')
  assert.match(
    widenedNotice(a, true)!,
    /; img-src lists https:\/\/www\.googletagmanager\.com, https:\/\/\*\.google-analytics\.com, https:\/\/analytics\.google\.com, https:\/\/\*\.analytics\.google\.com\. /,
  )
  // nothing widened: no notice
  assert.equal(widenedNotice(undefined, false), undefined)
  assert.equal(widenedNotice({}, false), undefined)
  assert.equal(widenedNotice({ widenPolicy: true }, false), undefined)
  assert.equal(
    widenedNotice({ vendors: {}, widenPolicy: true }, false),
    undefined,
  )
  assert.equal(
    widenedNotice(
      { plausible: { domain: 'example.com', api: 'https://plausible.io' } },
      false,
    ),
    undefined,
  )
  // invalid vendor IDs never trigger widenedVendors or widenedNotice
  assert.deepEqual(
    widenedVendors({
      vendors: { ga4: 'not-a-ga4-id', gtm: 123 as never },
      widenPolicy: true,
    }),
    [],
  )
  assert.equal(
    widenedNotice(
      { vendors: { ga4: 'bad', fathom: '' }, widenPolicy: true },
      false,
    ),
    undefined,
  )
  assert.deepEqual(
    widenedVendors({
      vendors: { ga4: GA4, gtm: 'bad' },
      widenPolicy: true,
    }).map(v => v.vendor),
    ['ga4'],
  )
})

test('consent "none" adds one sentence: visitors in the EU may need to give consent first, and this site has set consent to "none"; "ask" and a default add nothing', () => {
  const a = { vendors: { ga4: GA4 }, widenPolicy: true as const }
  const base = widenedNotice(a, false)!
  const none = widenedNotice({ ...a, consent: 'none' }, false)!
  assert.equal(
    none,
    `${base} Visitors in the EU may need to give consent before these scripts load, and this site has set consent to "none", so they load at once and Culm asks nobody.`,
  )
  assert.equal(none.split('\n').length, 1, 'still one line')
  assert.equal(widenedNotice({ ...a, consent: 'ask' }, false), base)
  assert.doesNotMatch(base, /consent/)
  // no vendor, no notice, whatever consent says
  assert.equal(widenedNotice({ consent: 'none' }, false), undefined)
})

test('GTM adds the limits of Ruling 31, Meta adds that its origins are third-party guidance, and GA4 beside GTM lists the Google origins once', () => {
  const gtm = widenedNotice(
    { vendors: { gtm: 'GTM-ABCD123' }, widenPolicy: true },
    false,
  )!
  assert.match(gtm, /widened for gtm:/)
  assert.match(gtm, /built-in tag templates/)
  assert.match(
    gtm,
    /custom HTML tags, custom JavaScript variables and any other vendor's script it loads are blocked/,
  )
  assert.match(gtm, /'unsafe-inline', 'unsafe-eval' or 'strict-dynamic'/)
  const meta = widenedNotice(
    { vendors: { metaPixel: '123456' }, widenPolicy: true },
    false,
  )!
  assert.match(
    meta,
    /script-src lists https:\/\/connect\.facebook\.net; connect-src lists https:\/\/www\.facebook\.com\./,
  )
  assert.match(meta, /third-party guidance/)
  assert.doesNotMatch(
    widenedNotice({ vendors: { ga4: GA4 }, widenPolicy: true }, false)!,
    /third-party|built-in tag/,
  )
  const both = widenedNotice(
    { vendors: { ga4: GA4, gtm: 'GTM-ABCD123' }, widenPolicy: true },
    false,
  )!
  assert.equal(
    both.split('https://www.googletagmanager.com').length - 1,
    2,
    'once in script-src, once in connect-src',
  )
  // every vendor
  const all = widenedNotice(
    {
      vendors: {
        ga4: GA4,
        gtm: 'GTM-ABCD',
        metaPixel: '123456',
        fathom: 'ABCD',
        cloudflare: 'a'.repeat(32),
      },
      widenPolicy: true,
    },
    false,
  )!
  for (const o of [
    'https://cdn.usefathom.com',
    'https://static.cloudflareinsights.com',
    'https://cloudflareinsights.com',
  ])
    assert.ok(all.includes(o), o)
})

test('culm build prints the notice once, writes policy.widened to the manifest and the hash of vendors.js to the policy; a site with no vendor prints none and has no policy key', async () => {
  const dir = await folder(VENDORS_ON)
  const r = await run(['build'], dir)
  assert.equal(r.code, 0, r.err)
  assert.equal(r.err.match(NOTICE)?.length, 1, r.err)
  assert.match(
    r.err,
    /widened for ga4, metaPixel: script-src lists https:\/\/www\.googletagmanager\.com, https:\/\/connect\.facebook\.net;/,
  )
  assert.doesNotMatch(r.out, /widened/)
  const manifest = JSON.parse(
    await readFile(join(dir, 'dist', 'culm-manifest.json'), 'utf8'),
  )
  assert.deepEqual(manifest.policy, { widened: ['ga4', 'metaPixel'] })
  const headers = await readFile(join(dir, 'dist', '_headers'), 'utf8')
  assert.match(
    headers,
    /script-src [^;]*'sha256-[^;]* https:\/\/www\.googletagmanager\.com https:\/\/connect\.facebook\.net;/,
  )
  assert.doesNotMatch(headers, /script-src[^;]*(unsafe|strict-dynamic)/)

  const plain = await folder({ plugins: [], out: 'dist' })
  const p = await run(['build'], plain)
  assert.equal(p.code, 0, p.err)
  assert.doesNotMatch(p.err, /widened/)
  const m = JSON.parse(
    await readFile(join(plain, 'dist', 'culm-manifest.json'), 'utf8'),
  )
  assert.equal(Object.hasOwn(m, 'policy'), false)
})

test('culm check prints the same notice, and a site with no vendor prints none', async () => {
  const r = await run(['check'], await folder(VENDORS_ON))
  assert.equal(r.code, 0, r.err)
  assert.equal(r.err.match(NOTICE)?.length, 1, r.err)
  const p = await run(['check'], await folder({ plugins: [], out: 'dist' }))
  assert.doesNotMatch(p.err, /widened/)
})

test('culm dev prints the notice at its start, and the page it serves lists the vendor hosts in its policy', async () => {
  const dir = await folder(VENDORS_ON)
  const s = await startDev(dir, { port: 0 })
  try {
    assert.match(
      s.notice ?? '',
      /^The site policy is widened for ga4, metaPixel: /,
    )
    const html = await new Promise<string>((ok, bad) =>
      http
        .get({ host: '127.0.0.1', port: s.port, path: '/' }, res => {
          let b = ''
          res.setEncoding('utf8')
          res.on('data', c => (b += c))
          res.on('end', () => ok(b))
        })
        .on('error', bad),
    )
    assert.ok(
      html.includes(
        'https://www.googletagmanager.com https://connect.facebook.net; style-src',
      ),
    )
    assert.match(html, /src="\/_culm\/vendors\.js"/)
  } finally {
    await s.close()
  }
  const plain = await startDev(await folder({ plugins: [], out: 'dist' }), {
    port: 0,
  })
  try {
    assert.equal(plain.notice, undefined)
  } finally {
    await plain.close()
  }
})

test('describe carries the same widening in every profile, read-only, and nothing without vendors', async () => {
  for (const [profile, more] of [
    ['default', {}],
    ['full', { jsonOps: false }],
    ['sections', { sections: true, jsonOps: false }],
  ] as const) {
    const dir = await folder(VENDORS_ON)
    const o = await folderMcpOptions(
      dir,
      await openProject(dir),
      undefined,
      undefined,
      { local: true },
    )
    const call = await connectClient(createMcpServer({ ...o, ...more }))
    const d = await call('describe')
    assert.equal(d.error, false, profile)
    assert.deepEqual(d.json.policy.widened, ['ga4', 'metaPixel'], profile)
    assert.equal(
      d.json.policy.notice,
      widenedNotice(VENDORS_ON.analytics as never, false),
      profile,
    )
    // an agent cannot write it: culm.json is not writable through the tools
    assert.deepEqual(Object.keys(d.json.policy).sort(), ['notice', 'widened'])

    const plainDir = await folder({ plugins: [], out: 'dist' })
    const po = await folderMcpOptions(
      plainDir,
      await openProject(plainDir),
      undefined,
      undefined,
      { local: true },
    )
    const plain = await (
      await connectClient(createMcpServer({ ...po, ...more }))
    )('describe')
    assert.equal(plain.error, false, profile)
    assert.equal(Object.hasOwn(plain.json, 'policy'), false, profile)
  }
})
