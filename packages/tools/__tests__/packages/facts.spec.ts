import assert from 'node:assert/strict'
import test from 'node:test'
import {
  agentFacts,
  computeFacts,
  fingerprint,
  NOTE,
  short,
} from '../../src/packages/facts.ts'

const enc = new TextEncoder()
const map = (o: Record<string, string>) =>
  new Map(Object.entries(o).map(([k, v]) => [k, enc.encode(v)]))
const json = (v: unknown) => JSON.stringify(v)
const piece = (...nodes: unknown[]) =>
  json({ root: { id: 'r', kind: 'column', children: nodes } })

test('hasJs: a script file, or script in a JSON string, anywhere', () => {
  assert.equal(computeFacts(map({ 'a.json': '{}' })).hasJs, false)
  for (const f of ['a.js', 'a.mjs', 'a.wasm', 'a.html', 'deep/er/a.JS'])
    assert.equal(computeFacts(map({ [f]: 'x' })).hasJs, true, f)
  for (const s of [
    '<script>1</script>',
    '<SCRIPT src=x>',
    '< script>',
    'javascript:alert(1)',
    '<a onclick=go()>',
    'x onerror = y',
  ])
    assert.equal(
      computeFacts(map({ 'p.json': json({ root: { text: s } }) })).hasJs,
      true,
      s,
    )
  // an escaped form is the same string once parsed
  assert.equal(
    computeFacts(map({ 'p.json': '{"t":"\\u003cscript>"}' })).hasJs,
    true,
  )
  for (const s of ['only = this', 'a condition = b', 'Online'])
    assert.equal(
      computeFacts(map({ 'p.json': json({ t: s }) })).hasJs,
      false,
      s,
    )
})

test('scriptBytes counts the files that are or may hold JavaScript', () => {
  const f = computeFacts(
    map({ 'a.js': '12345', 'b.json': '{}', 'c.html': 'abc' }),
  )
  assert.equal(f.scriptBytes, 8)
})

test('addresses: found in any file, deduplicated and sorted', () => {
  const f = computeFacts(
    map({
      'a.json': json({ t: 'go to https://a.example/x now.', u: '//b.example' }),
      'z.js': 'fetch("wss://c.example"); // https://a.example/x',
      'readme.md': 'see (https://a.example/x)',
      'e.json': '{"u":"https:\\/\\/d.example\\/y"}',
    }),
  )
  assert.deepEqual(f.addresses, [
    '//b.example',
    'https://a.example/x',
    'https://d.example/y',
    'wss://c.example',
  ])
})

test('addresses ignore a comment, a path with two slashes and a plain sentence', () => {
  const f = computeFacts(
    map({ 'a.js': '// note\nlet a = "x//y"\nconst b = 1 / 2 // half' }),
  )
  assert.deepEqual(f.addresses, [])
})

test('forms, frames, outsideLinks and fixedOverlays are counted from the pieces', () => {
  const f = computeFacts(
    map({
      'p.json': piece(
        { id: 'a', kind: 'form' },
        { id: 'b', kind: 'form', children: [{ id: 'c', kind: 'embed' }] },
        {
          id: 'd',
          kind: 'button',
          props: { link: { url: 'https://x.example' } },
        },
        { id: 'e', kind: 'text', props: { link: { url: '/local' } } },
        { id: 'f', kind: 'box', style: { position: 'fixed' } },
        { id: 'g', kind: 'box', phone: { position: 'fixed' } },
        { id: 'h', kind: 'box', style: { position: 'sticky' } },
        { id: 'i', kind: 'box', placement: { mode: 'fixed' } },
        {
          id: 'j',
          kind: 'box',
          placement: { mode: 'front', phone: { mode: 'fixed' } },
        },
      ),
    }),
  )
  assert.equal(f.forms, 2)
  assert.equal(f.frames, 1)
  assert.equal(f.outsideLinks, 1)
  assert.equal(f.fixedOverlays, 4)
})

test('a piece the manifest does not list is counted all the same', () => {
  const f = computeFacts(
    map({
      'culm-package.json': json({ components: [] }),
      'hidden/extra.json': piece({ id: 'a', kind: 'form' }),
    }),
  )
  assert.equal(f.forms, 1)
})

test('sources: the manifest, every live.source of the pieces and the sources an island declares', () => {
  const f = computeFacts(
    map({
      'culm-package.json': json({ sources: [{ name: 'products' }] }),
      'p.json': piece({ id: 'a', kind: 'list', live: { source: 'orders' } }),
      'islands/s.json': json({ sources: ['stock'] }),
    }),
  )
  assert.deepEqual(f.sources, ['orders', 'products', 'stock'])
  // a source a piece uses that the manifest leaves out is still listed
  assert.deepEqual(
    computeFacts(
      map({
        'culm-package.json': json({ sources: [] }),
        'p.json': piece({ id: 'a', kind: 'list', live: { source: 'late' } }),
      }),
    ).sources,
    ['late'],
  )
})

test('dependencies come from package.json', () => {
  assert.deepEqual(computeFacts(map({ 'package.json': '{}' })).dependencies, [])
  assert.deepEqual(
    computeFacts(
      map({
        'package.json': json({
          dependencies: { left: '^1' },
          optionalDependencies: { right: '1' },
          devDependencies: { build: '1' },
        }),
      }),
    ).dependencies,
    ['left', 'right'],
  )
})

test('the fingerprint changes with one byte or one rename and not with the order of the map', () => {
  const a = { 'a.json': '{"x":1}', 'b/c.js': 'let c', '1': 'one' }
  const base = fingerprint(map(a))
  assert.match(base, /^sha256-[0-9a-f]{64}$/)
  assert.equal(
    fingerprint(new Map([...map(a)].reverse())),
    base,
    'order of the map',
  )
  assert.notEqual(fingerprint(map({ ...a, 'a.json': '{"x":2}' })), base)
  const { 'a.json': moved, ...rest } = a
  assert.notEqual(fingerprint(map({ ...rest, 'a2.json': moved })), base)
  // a different split of the same bytes is another package
  assert.notEqual(
    fingerprint(map({ 'a\0b': 'c' })),
    fingerprint(map({ a: 'b\0c' })),
  )
})

test('a link of the form http:host/path is an address and an outside link: core accepts any link that begins https?:', () => {
  const f = computeFacts(
    map({
      'p.json': piece(
        {
          id: 'a',
          kind: 'button',
          props: { link: { url: 'http:evil.example/buy' } },
        },
        {
          id: 'b',
          kind: 'button',
          props: { link: { url: 'https:evil2.example' } },
        },
        {
          id: 'c',
          kind: 'button',
          props: { link: { url: 'https:/evil3.example/x' } },
        },
        { id: 'd', kind: 'button', props: { link: { url: '/local' } } },
      ),
      'a.md': 'see http:evil4.example/page for more',
    }),
  )
  assert.deepEqual(f.addresses, [
    'http:evil.example/buy',
    'http:evil4.example/page',
    'https:/evil3.example/x',
    'https:evil2.example',
  ])
  assert.equal(f.outsideLinks, 3)
})

test('sources: the descriptor of an island is found where the manifest says, not only under islands/', () => {
  const f = computeFacts(
    map({
      'culm-package.json': json({
        sources: [],
        islands: [{ name: 'stock', file: 'lib/stock.js' }],
      }),
      'lib/stock.js': 'export default function mount() {}',
      'lib/stock.json': json({ sources: ['products', 'orders'] }),
    }),
  )
  assert.deepEqual(f.sources, ['orders', 'products'])
})

test('short: one line, cut, and without bidirectional or zero-width characters', () => {
  assert.equal(short('a\u202eb\u200bc\ufeffd\u2066e\u2069f\u200f'), 'abcdef')
  assert.equal(short('a\u061cb\u2060c\u2061d\u2062e\u2063f\u2064g'), 'abcdefg')
  assert.equal(short('x\ny\u0000z'), 'x y z')
  assert.equal(short('abcdef', 3), 'abc')
  // blanks that are not marks of direction or width: Hangul fillers, variation selectors, a grapheme joiner, tags past U+E007F
  assert.equal(
    short('a\u3164b\u115fc\u1160d\uffa0e\ufe00f\u034fg\u180bh\u{e0100}i'),
    'abcdefghi',
  )
  assert.equal(short('가격 naïve 😀 日本語'), '가격 naïve 😀 日本語')
})

test('acts: listed per island from its descriptor, left out when there are none, and cut and labelled for an agent', () => {
  assert.equal('acts' in computeFacts(map({ 'islands/a.json': '{}' })), false)
  const act = { name: 'go', class: 'send', description: 'd'.repeat(500) }
  const f = computeFacts(
    map({
      'culm-package.json': json({
        islands: [{ name: 'chart', file: 'x/c.js' }],
      }),
      'x/c.json': json({
        acts: Array.from({ length: 40 }, () => act).concat(null as never),
      }),
      'p.json': json({ acts: [act] }),
    }),
  )
  assert.equal(f.acts?.length, 40)
  assert.deepEqual(f.acts![0], { island: 'chart', ...act })
  const seen = agentFacts(f).acts!
  assert.equal(seen.length, 33)
  assert.equal(seen[0]!.description, `${NOTE}${'d'.repeat(200)}`)
  assert.match(seen[32]!.name, /8 more/)
})

test('hasJs and scriptBytes count .cjs, .htm and .xhtml files, and short drops Unicode tag characters', () => {
  for (const f of ['evil.cjs', 'page.htm', 'page.xhtml', 'deep/RUN.CJS']) {
    const facts = computeFacts(map({ [f]: '1234' }))
    assert.equal(facts.hasJs, true, f)
    assert.equal(facts.scriptBytes, 4, f)
  }
  assert.equal(short('ok\u{e0049}\u{e0067}\u{e006e}done'), 'okdone')
})
