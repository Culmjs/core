import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compileSite } from '../../src/compile/index.ts'
import type { SiteDocument } from '../../src/document/index.ts'
import { validateSite } from '../../src/index.ts'
import { itemsRegistry, node, sampleRegistry, siteWith, text } from '../kit.ts'

const site = (redirects: unknown, url?: string): SiteDocument => {
  const doc = siteWith([text('t', 'x')])
  const page = (id: string, slug: string, on = true) => ({
    ...structuredClone(doc.pages[0]!),
    id,
    slug,
    on,
    root: node(`${id}root`, 'column', [text(`${id}t`, 'y')]),
  })
  doc.pages.push(page('install', '/guide/install'), page('off', '/off', false))
  return { ...doc, redirects, ...(url && { url }) } as SiteDocument
}
const said = (redirects: unknown, url?: string) =>
  validateSite(site(redirects, url), sampleRegistry()).map(p => [
    p.path,
    p.message,
  ])

test('a redirect leads to a page, a section of one or an https: address', () => {
  assert.deepEqual(
    said({
      '/guide/setup': '/guide/install',
      '/old.html': '/#limits',
      '/%D8%A7': '/guide/install#بخش',
      '/chat': 'https://chat.example.org/a?b=c#d',
      '/off': '/',
    }),
    [],
  )
})

test('each refusal of a redirect names its key and says why', () => {
  const start = (from: string) =>
    `"${from}" is not an address a redirect can start from: write a path such as "/guide/setup", of letters, digits, ".", "_", "~", "-" and percent escapes, with no slash at its end.`
  for (const [from, to, message] of [
    [
      '/guide/install',
      '/',
      '"/guide/install" is a page: a redirect cannot start there.',
    ],
    [
      '/guide/install/index.html',
      '/',
      '"/guide/install/index.html" is a page: a redirect cannot start there.',
    ],
    [
      '/index.html',
      '/',
      '"/index.html" is a page: a redirect cannot start there.',
    ],
    [
      '/a',
      '/guide/instal',
      '"/guide/instal" is no page of the site. To name a file or another app, write its full address (https:).',
    ],
    [
      '/a',
      '/off',
      '"/off" is no page of the site. To name a file or another app, write its full address (https:).',
    ],
    [
      '/a',
      '/a',
      '"/a" leads to "/a", which is a redirect too: point it at a page.',
    ],
    [
      '/a',
      '/guide/install#',
      '"/guide/install#" names no section after its "#".',
    ],
    [
      '/a',
      'http://x.org',
      '"http://x.org" is neither a page of the site nor an https: address.',
    ],
    [
      '/a',
      '//x.org',
      '"//x.org" is neither a page of the site nor an https: address.',
    ],
    [
      '/a',
      'javascript:alert(1)',
      '"javascript:alert(1)" is neither a page of the site nor an https: address.',
    ],
    [
      '/a',
      'https://x.org/\n/b /c',
      '"https://x.org/\n/b /c" is neither a page of the site nor an https: address.',
    ],
    [
      '/a',
      3,
      'The new address of "/a" must be text: a page, with or without a section, or an https: address.',
    ],
    ...[
      '/',
      'a',
      '/a/',
      '/a//b',
      '/a/../b',
      '/:a',
      '/a*',
      '/a b',
      '/a?b',
      '/a#b',
      '/a%2Fb',
      '/a%0A',
      '/a%',
      '/a%ff',
      // read once, these are no plain path
      '/%2e%2e/%2e%2e/evil.html',
      '/a/%2E%2e/b',
      '/.%2e/b',
      '/%2e',
      '/%252e%252e/b',
      '/a%5C..%5Cb',
      '/a%5cb',
      '/a%00',
      '/a%C2%85',
      '/a%E2%80%A8b',
    ].map(f => [f, '/', start(f)] as const),
  ] as [string, unknown, string][])
    assert.deepEqual(said({ [from]: to }), [[`redirects.${from}`, message]])
  assert.deepEqual(said({ '/a': '/b', '/b': '/guide/install' }), [
    [
      'redirects./a',
      '"/a" leads to "/b", which is a redirect too: point it at "/guide/install".',
    ],
  ])
  assert.deepEqual(said([]), [
    [
      'redirects',
      'redirects must be an object: each old address with its new one.',
    ],
  ])
  assert.deepEqual(
    said(
      Object.fromEntries(
        Array.from({ length: 1001 }, (_, i) => [`/x${i}`, '/']),
      ),
    ),
    [['redirects', 'A site has at most 1000 redirects, and this has 1001.']],
  )
})

test('an old address is judged by the path it is, whichever way it is written', () => {
  const to = '/guide/install'
  assert.deepEqual(said({ '/guide%2dinstall': to, '/%6clms.txt': to }), [
    [
      'redirects./guide%2dinstall',
      '"/guide%2dinstall" has a percent escape that is not needed: write it as "/guide-install".',
    ],
    [
      'redirects./%6clms.txt',
      '"/%6clms.txt" has a percent escape that is not needed: write it as "/llms.txt".',
    ],
  ])
  assert.deepEqual(said({ '/%67uide/install': '/' }), [
    [
      'redirects./%67uide/install',
      '"/%67uide/install" is the page "/guide/install": a redirect cannot start there.',
    ],
  ])
  assert.deepEqual(said({ '/caf%C3%A9': to, '/caf%c3%a9': to }), [
    [
      'redirects./caf%c3%a9',
      '"/caf%c3%a9" and "/caf%C3%A9" are one address: keep one.',
    ],
  ])
  // a joiner is a letter's own, and an escape it needs is as it was
  assert.deepEqual(
    said({ '/%D9%85%DB%8C%E2%80%8C%D8%B4': to, '/a%20b': to }),
    [],
  )
})

test('a new address on the site itself in full is refused only in a loop', () => {
  const at = 'https://site.example'
  const loop = (from: string, to: string) => [
    `redirects.${from}`,
    `"${from}" leads to "${to}", and from there the redirects go round and never end: point it at a page.`,
  ]
  for (const to of [
    `${at}/old`,
    `${at}/old/`,
    `${at}//old`,
    `${at}/old?a=b`,
    `${at}/old/#x`,
    `${at}/old/index.html`,
    `${at}/%6fld?a=b#c`,
    `${at}:443/old`,
    `${at}./old`,
    'https://SITE.example/x/../old',
  ])
    assert.deepEqual(said({ '/old': to }, at), [loop('/old', to)])
  assert.deepEqual(said({ '/old': `${at}/old` }, `${at}.`), [
    loop('/old', `${at}/old`),
  ])
  assert.deepEqual(said({ '/old/index.html': `${at}/old` }, at), [
    loop('/old/index.html', `${at}/old`),
  ])
  assert.deepEqual(said({ '/a%28b': `${at}/a(b` }, at), [
    loop('/a%28b', `${at}/a(b`),
  ])
  // over several steps, and from outside the loop
  assert.deepEqual(
    said(
      { '/a': `${at}/b`, '/b': '/c', '/c': `${at}/a#x`, '/in': `${at}/c` },
      at,
    ),
    [
      loop('/a', `${at}/b`),
      [
        'redirects./b',
        '"/b" leads to "/c", which is a redirect too: point it at a page.',
      ],
      loop('/c', `${at}/a#x`),
      loop('/in', `${at}/c`),
    ],
  )
  // a page, a file, a query, another app, and a redirect that arrives
  assert.deepEqual(
    said(
      {
        '/a': `${at}/guide/install/?b=c#x`,
        '/b': at,
        '/c': 'https://b.example/c',
        '/d': `${at}/feed.xml`,
        '/e': `${at}/assets/a%20b.pdf`,
        '/f': `${at}/app/?q=1`,
        '/g': `${at}/a`,
        '/h': `${at}/%ff`,
      },
      at,
    ),
    [],
  )
  // with no address of its own, the site does not know the host as itself
  assert.deepEqual(said({ '/old': `${at}/old` }), [])
  for (const to of ['\u0001https://x.org/', 'https:x.org'])
    assert.equal(said({ '/a': to }).length, 1)
})

test('an address of a page made from rows is judged when the rows are there', () => {
  const doc = siteWith([text('t', 'x')])
  doc.pages.push({
    ...structuredClone(doc.pages[0]!),
    id: 'item',
    slug: '/items/{title}',
    title: '{title}',
    each: 'items',
    root: node('itemroot', 'column', [text('it', 'y')]),
  } as never)
  const build = (redirects: Record<string, string>) =>
    compileSite(
      { ...doc, redirects },
      {
        registry: itemsRegistry(),
        data: { rows: { items: [{ title: 'oak', themes: [] }] } as never },
      },
    )
  assert.deepEqual(
    validateSite(
      { ...doc, redirects: { '/a': '/items/elm' } },
      itemsRegistry(),
    ),
    [],
  )
  assert.deepEqual(build({ '/a': '/items/oak' }).problems, [])
  assert.deepEqual(build({ '/a': '/items/oak' }).redirects, [
    { from: '/a', to: '/items/oak' },
  ])
  assert.deepEqual(
    build({ '/a': '/items/elm' }).problems.map(p => p.message),
    [
      '"/items/elm" is no page of the site. To name a file or another app, write its full address (https:).',
    ],
  )
  assert.deepEqual(
    build({ '/items/oak': '/' }).problems.map(p => p.message),
    ['"/items/oak" is a page: a redirect cannot start there.'],
  )
})

test('a compiled redirect takes the address the site links with, and no letter outside a header', () => {
  const r = compileSite(
    site({
      '/a': '/guide/install#بخش',
      '/b': 'https://x.org/é',
      '/c': 'https://münchen.example/é?q=ü',
    }),
    {
      registry: sampleRegistry(),
      links: {
        page: (s: string) => `/docs${s}`,
        file: (p: string) => p,
      } as never,
    },
  )
  assert.deepEqual(r.redirects, [
    { from: '/a', to: '/docs/guide/install#%D8%A8%D8%AE%D8%B4' },
    { from: '/b', to: 'https://x.org/%C3%A9' },
    { from: '/c', to: 'https://xn--mnchen-3ya.example/%C3%A9?q=%C3%BC' },
  ])
  assert.equal(
    compileSite(siteWith([]), { registry: sampleRegistry() }).redirects,
    undefined,
  )
})
