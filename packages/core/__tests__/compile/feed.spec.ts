// `features.feed`: feed.xml, one item for each row of a data source.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compileSite, type Feed, type Links } from '../../src/compile/index.ts'
import { createRegistry } from '../../src/index.ts'
import { API_VERSION } from '../../src/registry/index.ts'
import { siteWith } from '../kit.ts'

const reg = createRegistry()
reg.use({
  name: 'articles',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  sources: [
    {
      name: 'articles',
      fields: { slug: 'text', title: 'text', dek: 'text', date: 'text' },
      sample: [],
    },
  ],
})
const feed: Feed = {
  source: 'articles',
  title: '{title}',
  link: '/articles/{slug}',
  description: '{dek}',
  date: '{date}',
}
const row = (slug: string, date = '', more: object = {}) => ({
  slug,
  date,
  title: `The ${slug}`,
  dek: '',
  ...more,
})
const write = (
  rows: object[],
  ask: Feed = feed,
  site: object = {},
  links?: Links,
) => {
  const doc = siteWith([], { url: 'https://example.org', ...site })
  doc.pages.push({
    ...structuredClone(doc.pages[0]!),
    id: 'article',
    slug: '/articles/{slug}',
    title: '{title}',
    each: 'articles',
    root: { id: 'ar', kind: 'column', name: 'A', slot: {} } as never,
  })
  const r = compileSite(
    doc,
    { registry: reg, links, data: { rows: { articles: rows as never } } },
    { feed: ask },
  )
  return {
    ...r,
    xml: r.files.find(f => f.path === 'feed.xml')?.content,
    paths: r.problems.map(p => p.path),
  }
}

test('each row is an item with its full address, the newest first and those with no date last', () => {
  const { xml, problems } = write([
    row('none'),
    row('old', '2026-01-02'),
    row('new', '2026-12-26T09:30:00+01:00', {
      title: 'Oak & <ash>\u0007',
      dek: 'On "oak"',
    }),
  ])
  assert.deepEqual(problems, [])
  assert.deepEqual(
    [...xml!.matchAll(/<guid>([^<]*)/g)].map(m => m[1]),
    ['new', 'old', 'none'].map(s => `https://example.org/articles/${s}`),
  )
  assert.match(xml!, /<title>Oak &amp; &lt;ash&gt;<\/title>/)
  assert.match(xml!, /<description>On &quot;oak&quot;<\/description>/)
  assert.match(xml!, /<pubDate>Sat, 26 Dec 2026 08:30:00 GMT<\/pubDate>/)
  assert.equal(xml!.match(/<pubDate>/g)!.length, 2)
  assert.match(xml!, /<atom:link href="https:\/\/example\.org\/feed\.xml"/)
})

test('a feed holds the newest 50', () => {
  const { xml } = write(
    Array.from({ length: 60 }, (_, i) =>
      row(`a${i}`, new Date(Date.UTC(2026, 0, 1 + i)).toISOString()),
    ),
  )
  assert.equal(xml!.match(/<item>/g)!.length, 50)
  assert.ok(xml!.includes('/a59<') && !xml!.includes('/a9<'))
})

test('a feed that cannot be written is refused where it is asked for, and none is written', () => {
  const none = write([row('a')], feed, { url: undefined })
  assert.deepEqual(none.paths, ['features.feed'])
  assert.equal(none.xml, undefined)
  assert.deepEqual(write([row('a')], { ...feed, source: 'posts' }).paths, [
    'features.feed.source',
  ])
  assert.deepEqual(write([row('a')], { ...feed, title: '{titel}' }).paths, [
    'features.feed.title',
  ])
  assert.deepEqual(write([row('a', 'yesterday')]).paths, ['features.feed.date'])
  for (const link of ['//evil.example', 'javascript:alert(1)', 'articles/a'])
    assert.deepEqual(
      write([row('a')], { ...feed, link }).paths,
      ['features.feed.link'],
      link,
    )
})

test('an item whose page is not there is told, and the feed is written', () => {
  const r = write([row('a')], { ...feed, link: '/posts/{slug}' })
  assert.deepEqual(r.problems, [])
  assert.deepEqual(
    r.notices?.map(p => p.path),
    ['features.feed.link'],
  )
  assert.ok(r.xml)
})

test('a date is a real day, or a time with its zone: nothing is read loosely', () => {
  for (const date of [
    '2026-02-31',
    '2026-13-01',
    '05/06/2026',
    '1',
    'foo 12',
    '2026-12-26 09:00',
    '2026-12-26T09:00:00',
    '2026-12-26T25:00Z',
  ])
    assert.deepEqual(
      write([row('a', date)]).paths,
      ['features.feed.date'],
      date,
    )
  for (const date of [
    '2028-02-29',
    '2026-12-26T09:00Z',
    '2026-12-26T09:00:00.123456Z',
  ])
    assert.deepEqual(write([row('a', date)]).paths, [], date)
})

test('a link that no address can be made of names its row, whatever the row holds', () => {
  for (const link of [
    'https://{title}',
    'https://',
    'https://[',
    '/a\\{slug}',
    '/a\u0001{slug}',
  ]) {
    const r = write([row('a')], { ...feed, link })
    assert.deepEqual(r.paths, ['features.feed.link'], JSON.stringify(link))
    assert.match(r.problems[0]!.message, /^Row 1 of "articles"/)
  }
})

test('a page that is not there is told with a slash, a part or a query after it too', () => {
  const told = (link: string) =>
    write([row('a')], { ...feed, link }).notices?.length ?? 0
  for (const end of ['/', '#x', '?q=1'])
    assert.deepEqual(
      [told(`/nope/{slug}${end}`), told(`/articles/{slug}${end}`)],
      [1, 0],
      end,
    )
})

test('a character XML cannot hold is left out', () => {
  const { xml } = write([row('a', '', { title: 'A\ufffe\uffff\ud83dB' })])
  assert.match(xml!, /<title>AB<\/title>/)
})

test('a page is linked at the address the site writes it at, its part with it', () => {
  const at = (link: string) =>
    write(
      [row('a')],
      { ...feed, link },
      {},
      {
        page: s => `/base${s === '/' ? '/' : `${s}.html`}`,
        file: () => undefined,
      },
    ).xml!
  assert.match(
    at('/articles/{slug}'),
    /<guid>https:\/\/example\.org\/base\/articles\/a\.html</,
  )
  assert.match(
    at('/articles/{slug}/#x'),
    /<guid>https:\/\/example\.org\/base\/articles\/a\.html#x</,
  )
  assert.match(
    at('/articles/{slug}'),
    /<link>https:\/\/example\.org\/base\/<\/link>/,
  )
})
