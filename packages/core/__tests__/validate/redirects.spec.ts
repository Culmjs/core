import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compileSite } from '../../src/compile/index.ts'
import type { SiteDocument } from '../../src/document/index.ts'
import { validateSite } from '../../src/index.ts'
import { itemsRegistry, node, sampleRegistry, siteWith, text } from '../kit.ts'

const site = (redirects: unknown): SiteDocument => {
  const doc = siteWith([text('t', 'x')])
  const page = (id: string, slug: string, on = true) => ({
    ...structuredClone(doc.pages[0]!),
    id,
    slug,
    on,
    root: node(`${id}root`, 'column', [text(`${id}t`, 'y')]),
  })
  doc.pages.push(page('install', '/guide/install'), page('off', '/off', false))
  return { ...doc, redirects } as SiteDocument
}
const said = (redirects: unknown) =>
  validateSite(site(redirects), sampleRegistry()).map(p => [p.path, p.message])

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
    ['/a', '/guide/instal', '"/guide/instal" is no page of the site.'],
    ['/a', '/off', '"/off" is no page of the site.'],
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
    ['"/items/elm" is no page of the site.'],
  )
  assert.deepEqual(
    build({ '/items/oak': '/' }).problems.map(p => p.message),
    ['"/items/oak" is a page: a redirect cannot start there.'],
  )
})

test('a compiled redirect takes the address the site links with, and no letter outside a header', () => {
  const r = compileSite(
    site({ '/a': '/guide/install#بخش', '/b': 'https://x.org/é' }),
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
  ])
  assert.equal(
    compileSite(siteWith([]), { registry: sampleRegistry() }).redirects,
    undefined,
  )
})
