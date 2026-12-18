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
import { DomUtils, parseDocument } from 'htmlparser2'
import { node, siteWith, text, twoPages, sampleRegistry } from '../kit.ts'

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
    'https://analytics.google.com',
    'https://*.analytics.google.com',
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

test('each vendor sets its own attribute and no other (and the loader is told to ask)', () => {
  for (const name of Object.keys(IDS) as (keyof typeof IDS)[]) {
    const r = compile(vendors(name))
    const tag = vendorsTag(r.files.find(f => f.path === 'index.html')!.content)!
    const set = [...tag.matchAll(/ (data-[a-z0-9-]+)=/g)].map(m => m[1])
    assert.deepEqual(set, [ATTR[name], 'data-consent'], name)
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

test('vendors are a reported row of their own, at their measured size, outside appScripts and the shared total', () => {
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
  assert.deepEqual(
    at(byteLength(VENDORS_SCRIPT), { modules: BUDGETS.appScripts }),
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

// ---- consent (Ruling 29) ----

const prompt = (html: string) =>
  /<section class="s-consent"[^>]*>.*?<\/section>/s.exec(html)?.[0]

test('consent "ask" (and no word at all) writes the prompt on every page: a hidden, named region first in the site, the words, the vendors by name, and two native buttons', () => {
  for (const consent of [undefined, 'ask' as const]) {
    const r = compile({
      ...vendors('ga4', 'metaPixel'),
      ...(consent && { consent }),
    })
    assert.deepEqual(r.problems, [])
    for (const f of r.files.filter(f => f.path.endsWith('.html'))) {
      const box = prompt(f.content)!
      assert.ok(box, f.path)
      assert.equal(f.content.split('s-consent"').length, 2, 'one prompt')
      assert.match(
        box,
        /^<section class="s-consent" aria-label="Cookie choice" hidden>/,
      )
      assert.ok(box.includes('analytics cookies'), box)
      assert.ok(box.includes('Google Analytics 4, Meta Pixel'), box)
      assert.ok(
        box.includes(
          '<button type="button" data-culm-consent="granted">Accept</button>',
        ),
        box,
      )
      assert.ok(
        box.includes(
          '<button type="button" data-culm-consent="denied">Decline</button>',
        ),
        box,
      )
      // the first thing in the site when there is no skip link to come first
      assert.match(
        f.content,
        /<div class="s-site[^"]*">\s*<section class="s-consent"/,
      )
      assert.ok(vendorsTag(f.content)!.includes(' data-consent="ask"'), f.path)
    }
  }
})

test('on a site with a header menu the skip link stays the first thing in the site and the prompt follows it', () => {
  const doc = siteWith([text('t', 'Hi')])
  doc.header = { ...doc.header, children: [node('mn', 'menu')] }
  const r = compileSite(doc, { registry, links, analytics: vendors('ga4') })
  assert.deepEqual(r.problems, [])
  const html = r.files.find(f => f.path.endsWith('.html'))!.content
  assert.match(
    html,
    /<div class="s-site[^"]*">\s*<a class="s-skip" href="#main">[^<]*<\/a>\s*<section class="s-consent"/,
  )
  assert.ok(html.includes('<main id="main">'))
})

test('the cookie prompt and the skip link do not count toward the 2,000-element ceiling: a page of 2,000 of its own passes, one more is refused', () => {
  const doc = siteWith([text('t', 'Hi')])
  doc.header = { ...doc.header, children: [node('mn', 'menu')] }
  const kids = doc.pages[0].root.children!
  const compileHome = (analytics: Analytics) => {
    const r = compilePage(doc, 'home', { registry, links, analytics })
    assert.ok(r.ok)
    return r
  }
  const bodyElements = (html: string) =>
    DomUtils.getElementsByTagName(
      '*',
      DomUtils.getElementsByTagName('body', parseDocument(html))[0].children,
    ).length
  const asking = vendors('ga4')
  const first = compileHome(asking)
  assert.ok(
    first.ok &&
      first.html.includes('s-consent') &&
      first.html.includes('s-skip'),
  )
  // the skip link, the section, its paragraph and its two buttons
  const added = bodyElements(first.html) - first.stats.elements
  assert.equal(added, 5)
  while (compileHome(asking).stats.elements < 2000)
    kids.push(node(`f${kids.length}`, 'box'))
  const full = compileHome(asking)
  assert.ok(full.ok)
  assert.equal(full.stats.elements, 2000)
  assert.ok(bodyElements(full.html) > 2000)
  assert.deepEqual(full.problems, [])
  kids.push(node('onemore', 'box'))
  const over = compileHome(asking)
  assert.ok(over.ok)
  assert.equal(over.stats.elements, 2001)
  assert.deepEqual(
    over.problems.map(p => p.path),
    ['elements'],
  )
  // with no prompt written the count is the same
  assert.equal(compileHome({ ...asking, consent: 'none' }).stats.elements, 2001)
})

test('consent "none" writes no prompt, no rule and no mark: the loader starts the vendors at once', () => {
  const r = compile({ ...vendors('ga4'), consent: 'none' })
  assert.deepEqual(r.problems, [])
  for (const f of r.files.filter(f => f.path.endsWith('.html'))) {
    assert.ok(!f.content.includes('s-consent'), f.path)
    assert.ok(!vendorsTag(f.content)!.includes('data-consent'), f.path)
  }
  // the loader is the same file either way
  assert.equal(
    r.files.find(f => f.path === '_culm/vendors.js')!.content,
    VENDORS_SCRIPT,
  )
})

test('a page without vendors is byte-identical whatever consent says, and the editing canvas and the measured page carry no prompt', () => {
  const base = compile()
  for (const analytics of [
    { consent: 'ask' as const },
    { consent: 'none' as const },
    { vendors: {}, widenPolicy: true as const, consent: 'ask' as const },
  ])
    assert.deepEqual(compile(analytics), base)
  for (const mode of ['edit', 'measure'] as const) {
    const r = compilePage(site(), 'home', {
      registry,
      mode,
      analytics: vendors('ga4'),
    })
    assert.ok(r.ok, JSON.stringify(r.problems))
    assert.ok(!r.html.includes('s-consent'), mode)
  }
})

test("the prompt's rule is written only on a page that has the prompt, and is not counted against the css limit", () => {
  const withPrompt = compilePage(site(), 'home', {
    registry,
    mode: 'live',
    analytics: vendors('ga4'),
  })
  const without = compilePage(site(), 'home', {
    registry,
    mode: 'live',
    analytics: { ...vendors('ga4'), consent: 'none' },
  })
  assert.ok(withPrompt.ok && without.ok)
  const css = (html: string) => /<style>(.*?)<\/style>/s.exec(html)![1]!
  assert.ok(css(withPrompt.html).includes(':where(.s-consent)'))
  assert.ok(!css(without.html).includes('s-consent'))
  // the rule lets `hidden` win and gives the buttons the page's own colours
  assert.match(css(withPrompt.html), /\.s-consent\[hidden\]\{display:none\}/)
  const exempt = withPrompt.stats.styleExempt ?? 0
  assert.ok(exempt > 0)
  assert.equal(
    withPrompt.stats.styleBytes - exempt,
    without.stats.styleBytes - (without.stats.styleExempt ?? 0),
    'the page pays the same for its own css',
  )
})

test("the prompt's words are the page's language's labels, else English", () => {
  const AR = {
    consent: 'اختيار ملفات تعريف الارتباط',
    consentText: 'يود هذا الموقع استخدام ملفات تعريف الارتباط من:',
    accept: 'أقبل',
    decline: 'أرفض',
  }
  const doc = twoPages([text('a', 'Home')], [text('b', 'About')], {
    languages: [{ code: 'en' }, { code: 'ar', dir: 'rtl', labels: AR }],
  })
  const ar = compilePage(doc, 'home', {
    registry,
    mode: 'live',
    lang: 'ar',
    analytics: vendors('fathom'),
  })
  assert.ok(ar.ok, JSON.stringify(!ar.ok && ar.problems))
  const box = prompt(ar.html)!
  assert.ok(box.includes(`aria-label="${AR.consent}"`), box)
  assert.ok(box.includes(AR.consentText), box)
  assert.ok(box.includes(`>${AR.accept}</button>`), box)
  assert.ok(box.includes(`>${AR.decline}</button>`), box)
  assert.ok(!/Accept|Decline|Cookie choice|analytics cookies/.test(box), box)
  // the vendor's own name is not translated
  assert.ok(box.includes('Fathom'), box)
  // a language with part of the words keeps English for the rest
  const half = {
    ...doc,
    languages: [{ code: 'fr', labels: { accept: 'Accepter' } }],
  }
  const fr = compilePage(half, 'home', {
    registry,
    mode: 'live',
    lang: 'fr',
    analytics: vendors('fathom'),
  })
  assert.ok(fr.ok)
  assert.ok(prompt(fr.html)!.includes('>Accepter</button>'))
  assert.ok(prompt(fr.html)!.includes('>Decline</button>'))
})

test('a consent that is neither "ask" nor "none" is refused', () => {
  for (const consent of ['yes', true, 1, null])
    for (const analytics of [{ consent }, { ...vendors('ga4'), consent }]) {
      const r = compileSite(site(), {
        registry,
        links,
        analytics: analytics as unknown as Analytics,
      })
      assert.deepEqual(r.files, [], String(consent))
      assert.ok(
        r.problems.some(
          p => p.path === 'analytics.consent' && p.code === 'INVALID_DOCUMENT',
        ),
        JSON.stringify(r.problems),
      )
    }
})

test('a link to #culm-consent reaches the page as written: the one way a site puts a "change my choice" control on a page', () => {
  const doc = site()
  doc.header.children = [
    {
      id: 'again',
      kind: 'button',
      name: 'again',
      slot: {},
      props: { label: 'Cookie choice', link: { url: '#culm-consent' } },
    },
  ]
  const r = compilePage(doc, 'home', {
    registry,
    mode: 'live',
    analytics: vendors('ga4'),
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.match(r.html, /<a [^>]*href="#culm-consent"[^>]*>Cookie choice<\/a>/)
})

test("the prompt is not in a page's Markdown twin: it is hidden markup, not content", () => {
  const r = compileSite(
    site(),
    { registry, links, analytics: vendors('ga4') },
    { llms: true },
  )
  assert.deepEqual(r.problems, [])
  const twins = r.files.filter(f => f.path.endsWith('.md'))
  assert.equal(twins.length, 2)
  for (const f of twins)
    assert.doesNotMatch(f.content, /cookie|Accept|Decline/i, f.path)
})
