import assert from 'node:assert/strict'
import { test } from 'node:test'
import { prepare } from '../../src/compile/page.ts'
import { SITE_PARTS } from '../../src/compile/siteParts.ts'
import { rowsOf } from '../../src/data/index.ts'
import { sortKey } from '../../src/data/sortKey.ts'
import type { Row } from '../../src/registry/index.ts'
import { sampleRegistry, siteWith } from '../kit.ts'

const rows: Row[] = [
  { title: 'A', years: '2021', kind: 'research' },
  { title: 'B', years: '2024', kind: 'portfolio' },
  { title: 'C', years: '2023', kind: 'research' },
]
const titles = (r: unknown) => (r as Row[]).map(x => x.title)

test('filter, sort, skip and max apply in that order', () => {
  assert.deepEqual(
    titles(
      rowsOf(rows, {
        source: 'projects',
        filter: { field: 'kind', is: 'research' },
        sort: { field: 'years', dir: 'desc' },
        skip: 1,
        max: 5,
      }),
    ),
    ['A'],
  )
  assert.deepEqual(
    titles(
      rowsOf(rows, {
        source: 'projects',
        sort: { field: 'years', dir: 'asc' },
        max: 2,
      }),
    ),
    ['A', 'C'],
  )
})

test('exclude runs after filter; a list field passes when it holds the value', () => {
  const tagged: Row[] = [
    { title: 'A', tags: ['x', 'y'] },
    { title: 'B', tags: ['y'] },
    { title: 'C', tags: ['x'] },
  ]
  const r = { source: 'projects' }
  assert.deepEqual(
    titles(rowsOf(tagged, { ...r, filter: { field: 'tags', is: 'x' } })),
    ['A', 'C'],
  )
  assert.deepEqual(
    titles(
      rowsOf(tagged, {
        ...r,
        filter: { field: 'tags', is: 'x' },
        exclude: { field: 'tags', is: 'y' },
      }),
    ),
    ['C'],
  )
})

test('a row with no value for the sort field comes last, either way round', () => {
  const some: Row[] = [
    { title: 'none' },
    { title: 'B', years: '2024' },
    { title: 'A', years: '2021' },
  ]
  for (const dir of ['asc', 'desc'] as const)
    assert.equal(
      titles(rowsOf(some, { source: 's', sort: { field: 'years', dir } })).at(
        -1,
      ),
      'none',
    )
})

test('the 200 cap applies after the filter', () => {
  const many: Row[] = Array.from({ length: 300 }, (_, i) => ({
    title: String(i),
    on: i >= 290,
  }))
  assert.equal(
    rowsOf(many, { source: 's', filter: { field: 'on', is: true }, max: 200 })
      .length,
    10,
  )
  assert.equal(rowsOf(many, { source: 's', max: 999 }).length, 200)
})

test('skip and max that are negative, fractional or not numbers cannot reach rows they should not', () => {
  const some = (repeat: object) =>
    titles(rowsOf(rows, { source: 's', ...repeat } as never))
  assert.deepEqual(some({ max: -1 }), [])
  assert.deepEqual(some({ skip: -5, max: 1 }), ['A'])
  assert.deepEqual(some({ skip: 'x', max: 'y' }), ['A', 'B', 'C'])
  assert.deepEqual(some({ skip: 1.9, max: 1.9 }), ['B'])
})

test('a filter that reads the enclosing row takes its value from there, or falls back to `is`', () => {
  const repeat = {
    source: 's',
    filter: {
      field: 'kind',
      is: 'portfolio',
      of: { from: 'item', field: 'want' },
    },
  } as const
  const scope = (want: unknown) => ({ items: [{ want }], values: {} })
  assert.deepEqual(titles(rowsOf(rows, repeat, scope('research'))), ['A', 'C'])
  assert.deepEqual(titles(rowsOf(rows, repeat, scope(undefined))), ['B'])
  const site = {
    source: 's',
    filter: {
      field: 'kind',
      is: 'portfolio',
      of: { from: 'site', field: 'a.b' },
    },
  } as const
  assert.deepEqual(
    titles(rowsOf(rows, site, { items: [], values: { 'a.b': 'research' } })),
    ['A', 'C'],
  )
})

test('group makes one row per value, with its label, count and items', () => {
  const g = rowsOf(rows, {
    source: 's',
    group: { field: 'kind', dir: 'asc' },
  })
  assert.deepEqual(
    g.map(x => [x.key, x.label, x.count, titles(x.items)]),
    [
      ['portfolio', 'portfolio', 1, ['B']],
      ['research', 'research', 2, ['A', 'C']],
    ],
  )
})

test('a plain value becomes { value }; null, booleans, lists and NaN are skipped; a source that is not a list has no rows', () => {
  assert.deepEqual(
    rowsOf(['x', 3, null, true, [1], NaN, { a: 1 }] as never, { source: 's' }),
    [{ value: 'x' }, { value: 3 }, { a: 1 }],
  )
  assert.deepEqual(rowsOf(undefined as never, { source: 's' }), [])
  assert.deepEqual(rowsOf('abc' as never, { source: 's' }), [])
})

test('sort order does not depend on the locale', async () => {
  const { execFileSync } = await import('node:child_process')
  const want = ['a', 'z', 'ä']
  const data = ['z', 'ä', 'a'].map(title => ({ title }))
  const here = (r: unknown) => (r as Row[]).map(x => x.title)
  assert.deepEqual(
    here(rowsOf(data, { source: 'p', sort: { field: 'title', dir: 'asc' } })),
    want,
  )
  // ponytail: the locale may not be installed; the order must be the same either way.
  const src = new URL('../../src/data/index.ts', import.meta.url).href
  const code = `import(${JSON.stringify(src)}).then(m=>console.log(JSON.stringify(m.rowsOf(${JSON.stringify(data)},{source:'p',sort:{field:'title',dir:'asc'}}).map(r=>r.title))))`
  for (const LC_ALL of ['sv_SE.UTF-8', 'en_US.UTF-8'])
    assert.deepEqual(
      JSON.parse(
        execFileSync(
          process.execPath,
          ['--conditions=@culmjs/source', '--import', 'tsx', '-e', code],
          { env: { ...process.env, LC_ALL, LANG: LC_ALL }, encoding: 'utf8' },
        ),
      ),
      want,
      LC_ALL,
    )
})

test('filter, exclude, sort and group never read prototype properties and sort places NaN last', () => {
  const data = [{ title: 'A' }, { title: 'B' }]
  for (const field of ['toString', 'constructor', '__proto__', 'valueOf']) {
    assert.deepEqual(
      rowsOf(data, {
        source: 's',
        filter: { field, is: Object.prototype.toString as never },
      }),
      [],
      `filter ${field}`,
    )
    assert.equal(
      rowsOf(data, {
        source: 's',
        exclude: { field, is: Object.prototype.toString as never },
      }).length,
      2,
      `exclude ${field}`,
    )
    const grouped = rowsOf(data, { source: 's', group: { field } })
    assert.equal(grouped.length, 1)
    assert.equal(grouped[0]!.key, undefined)
    assert.equal(grouped[0]!.label, '')
  }
  const withNaN = [
    { name: 'bad', score: Number.NaN },
    { name: 'ten', score: 10 },
    { name: 'two', score: 2 },
    { name: 'missing' },
  ]
  assert.deepEqual(
    rowsOf(withNaN, {
      source: 's',
      sort: { field: 'score', dir: 'asc' },
    }).map(r => r.name),
    ['two', 'ten', 'bad', 'missing'],
  )
  assert.deepEqual(
    rowsOf(withNaN, {
      source: 's',
      sort: { field: 'score', dir: 'desc' },
    }).map(r => r.name),
    ['ten', 'two', 'bad', 'missing'],
  )
})

test('texts sort with no regard to capitals, a number by its size, and the Persian letters in their place', () => {
  const sorted = (all: string[], dir: 'asc' | 'desc' = 'asc') =>
    rowsOf(
      all.map(v => ({ v })),
      { source: 's', sort: { field: 'v', dir } },
      { items: [], values: {}, order: sortKey('en') },
    ).map(x => x.v)
  for (const want of [
    ['apple', 'Banana', 'cherry', 'Zebra'],
    ['N1', 'n2', 'N9', 'N10', 'N10b', 'N100'],
    ['Bus ۲', 'Bus ۱۰', 'Bus 11'],
    ['بابک', 'پری', 'جواد', 'چمن', 'زهرا', 'ژاله', 'کامران', 'گیتی', 'لیلا'],
    // days, and digits after a point
    ['2026-01-31', '2026-02-01', '2026-10-01', '2026-10-01T09:00'],
    ['0.25', '0.5', '2.5', '10.1'],
    ['12345678901234567890', '12345678901234567891'],
    // equal but for capitals, and for zeros in front
    ['07', '7'],
    ['A', 'a'],
  ]) {
    assert.deepEqual(sorted([...want].reverse()), want)
    assert.deepEqual(sorted(want, 'desc'), [...want].reverse())
  }
})

test('lists on the same page can sort the same texts in either direction', () => {
  const words = ['Z2', 'Ä', 'Z10', 'Ä']
  const sorted = (order: (s: string) => string, dir: 'asc' | 'desc') =>
    rowsOf(
      words.map((v, id) => ({ v, id })),
      { source: 's', sort: { field: 'v', dir } },
      { items: [], values: {}, order },
    ).map(x => x.id)
  const de = sortKey('de')
  const sv = sortKey('sv')
  assert.deepEqual(sorted(de, 'asc'), [1, 3, 0, 2])
  assert.deepEqual(sorted(sv, 'asc'), [0, 2, 1, 3])
  assert.deepEqual(sorted(de, 'desc'), [2, 0, 1, 3])
})

test('a text is read once for all the lists of a page', t => {
  const read = t.mock.method(String.prototype, 'toLowerCase')
  const order = sortKey('de')
  const sort = () =>
    rowsOf(
      ['Z2', 'Ä', 'Z10', 'Ä', 'b'].map(v => ({ v })),
      { source: 's', sort: { field: 'v', dir: 'asc' } },
      { items: [], values: {}, order },
    )
  sort()
  assert.equal(read.mock.callCount(), 4)
  sort()
  assert.equal(read.mock.callCount(), 4)
})

test('the header, the page and the footer share one set of keys', () => {
  let made = 0
  const doc = siteWith([])
  prepare(
    doc,
    [doc.header, doc.pages[0]!.root, doc.footer],
    { registry: sampleRegistry() },
    undefined,
    undefined,
    undefined,
    { ...SITE_PARTS, sortKey: lang => (made++, sortKey(lang)) },
  )
  assert.equal(made, 1)
})

test('the built order is that of the language of the page, as the page sorts it, but for the places named here', () => {
  const both = (lang: string, words: string) => {
    const all = words.split(' ')
    const built = rowsOf(
      all.map(v => ({ v })),
      { source: 's', sort: { field: 'v', dir: 'asc' } },
      { items: [], values: {}, order: sortKey(lang) },
    ).map(x => x.v)
    const page = [...all].sort(
      new Intl.Collator(lang, { numeric: true }).compare,
    )
    return [built.join(' '), page.join(' ')]
  }
  for (const [lang, words] of [
    [
      'de',
      'Ägypten Albanien Oman Österreich über Ulm Zypern Straße Strasse Strauß Bär Bar N2 N10',
    ],
    ['de-AT', 'Zypern Ägypten Albanien'],
    ['fr', 'été école eau élan Œuvre objet ça car zèbre à abri N2 N10'],
    ['es', 'árbol año ano nube oso zapato Ángel útil uva N2 N10'],
    ['tr', 'Zonguldak Çorum Samsun Ceyhan Cizre Isparta İzmir Ordu Ğ G H'],
    ['pl', 'Łódź Zabrze aby Ął Śląsk Rzeszów Żary N2 N10'],
    ['ar', 'أحمد إبراهيم آدم باب تفاح كتاب مدرسة يوم هدى وردة سَلام سلام'],
    ['fa', 'پری بابک چمن جواد ژاله زهرا گیتی کامران وحید هما یاس آرش ارس'],
    ['sv', 'Zorn Ängelholm åhus Åre Örebro Uppsala öl ärt idé ide N2 N10'],
    ['da', 'Zebra Ærø Østerbro Århus Odense ål æble øl'],
    ['is', 'þór ætt ör zeta edda él'],
    ['fo', 'Zorn Ængel Åre Ærta Øst Bo'],
    ['fo', 'zoo veður vegur vatn maður mamma býur eiður'],
    ['is', 'zeta eðli egg edda veður vegur'],
    // й, ї and ў are letters of their own, ё is е with a mark
    ['ru', 'игра икра йога йод иск ёлка ель ежик яма уж'],
    ['uk', 'їжак іскра йод игра ґанок гора дім єнот екран жук яма ще'],
    ['be', 'ўсё усё ўзор увага йод ісці ён фарба'],
    ['bg', 'йод игра икона кон ябълка'],
    ['sr', 'ђак дан љубав лет њива нос ћуп тон џеп чеп јабука игла шума'],
    ['mk', 'ѓон дом ќош тон ѕид зуб јас угар'],
    // the hamza on any letter is read as an alef; what is typed with the Arabic yeh and kaf, or with a joiner, is Persian all the same
    ['ar', 'مسؤول مسألة مسار مسبح رئيس رأس ربيع آخر أول إذن اسم ىوم يوم'],
    ['fa', 'يزد وان هرات یاس كرج کرمان گرگان رئیس ربیع راه آب'],
    ['fa', 'می\u200cخواهم میخ میز می\u200cروم مینا خانۀ خانه خاک'],
    ['el', 'άλφα αβγό ωμέγα ώρα όνομα ομάδα'],
    ['en', '1.10.0 1.2.0 1.9.0 v1.10.1 v1.2.3 31.01.2026 2.12.2026'],
    ['et', 'õun ära öö üks sada tee'],
  ] as const) {
    const [built, page] = both(lang, words)
    assert.equal(built, page, lang)
  }
  // docs/lists.md: a letter with a mark that has a place of its own inside the alphabet stands with the letter it is made from
  for (const [lang, words, built, page] of [
    ['es', 'nube ñu', 'ñu nube', 'nube ñu'],
    ['tr', 'Ordu Ödemiş', 'Ödemiş Ordu', 'Ordu Ödemiş'],
    ['pl', 'Lublin Łódź', 'Łódź Lublin', 'Lublin Łódź'],
    ['is', 'ari ár', 'ár ari', 'ari ár'],
    ['et', 'zoo žest', 'žest zoo', 'zoo žest'],
  ] as const)
    assert.deepEqual(both(lang, words), [built, page], lang)
})
