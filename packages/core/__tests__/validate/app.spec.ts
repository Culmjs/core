import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compilePage,
  linkTextNotices,
  plan,
  sharedHostNotices,
  unshownValueNotices,
  validateSite,
} from '../../src/index.ts'
import type { Node, SiteDocument } from '../../src/index.ts'
import { slowPattern } from '../../src/validate/slowPattern.ts'
import { sampleRegistry, siteWith, text } from '../kit.ts'

const reg = sampleRegistry()
const withBackend = (url: string) =>
  siteWith([text('t', 'Hi')], { backends: [{ name: 'api', url }] })
const image = (src: string): Node => ({
  id: 'pic',
  kind: 'image',
  name: 'Pic',
  slot: {},
  props: { src, alt: 'A picture' },
})

test('a backend with an https address and a base path is valid', () => {
  assert.deepEqual(
    validateSite(withBackend('https://api.example.com/v1'), reg),
    [],
  )
  assert.deepEqual(
    validateSite(withBackend('https://api.example.com:8443'), reg),
    [],
  )
})

test('http://localhost, with or without a port, is valid', () => {
  assert.deepEqual(validateSite(withBackend('http://localhost:8787'), reg), [])
  assert.deepEqual(validateSite(withBackend('http://localhost'), reg), [])
})

test('a path of the site is a backend address', () => {
  for (const url of ['/api', '/api/v1.2', '/.api'])
    assert.deepEqual(validateSite(withBackend(url), reg), [], url)
})

for (const url of [
  '/',
  '/api/',
  '/api//v1',
  '/a/../b',
  '/./a',
  '/..',
  '/api?x=1',
  '/api#f',
  '/a b',
  '/a;b',
  '\\\\x.com',
  '/' + 'a'.repeat(200),
  'https://u:p@x.com',
  'https://x.com/?a=1',
  'https://x.com/#f',
  'https://x.com;script-src *',
  'https://x.com/a;b',
  'http://x.com',
  '//x.com',
  'https://*.x.com',
  'https://x.com/',
  'https://x.com:443',
  'https://X.com',
  "https://x.com/'",
])
  test(`the backend address ${url} is one POLICY_VIOLATION at backends.0.url`, () => {
    const found = validateSite(withBackend(url), reg)
    assert.equal(found.length, 1, JSON.stringify(found))
    assert.equal(found[0].code, 'POLICY_VIOLATION')
    assert.equal(found[0].path, 'backends.0.url')
  })

test('a duplicate backend name is INVALID_DOCUMENT', () => {
  const d = siteWith([], {
    backends: [
      { name: 'api', url: 'https://a.example.com' },
      { name: 'api', url: 'https://b.example.com' },
    ],
  })
  const found = validateSite(d, reg)
  assert.deepEqual(
    found.map(p => [p.code, p.path]),
    [['INVALID_DOCUMENT', 'backends.1.name']],
  )
})

test('more than 8 backends is RESOURCE_LIMIT_EXCEEDED', () => {
  const backends = Array.from({ length: 9 }, (_, i) => ({
    name: `b${i}`,
    url: `https://b${i}.example.com`,
  }))
  const ok = validateSite(siteWith([], { backends: backends.slice(0, 8) }), reg)
  assert.deepEqual(ok, [])
  const found = validateSite(siteWith([], { backends }), reg)
  assert.deepEqual(
    found.map(p => p.code),
    ['RESOURCE_LIMIT_EXCEEDED'],
  )
})

test('a backend with a name that is not a name, an unknown field or reports:false is refused', () => {
  for (const b of [
    { name: 'Api!', url: 'https://x.com' },
    { name: 'api', url: 'https://x.com', extra: 1 },
    { name: 'api', url: 'https://x.com', reports: false },
  ])
    assert.equal(
      validateSite(siteWith([], { backends: [b] as never }), reg).length,
      1,
      JSON.stringify(b),
    )
})

test('with origins.img declared, an image outside it is a POLICY_VIOLATION on that node; with no origins key it is valid', () => {
  const src = 'https://other.example/a.png'
  assert.deepEqual(validateSite(siteWith([image(src)]), reg), [])
  const d = siteWith([image(src)], {
    origins: { img: ['https://cdn.example.com'] },
  })
  const found = validateSite(d, reg)
  assert.equal(found.length, 1, JSON.stringify(found))
  assert.equal(found[0].code, 'POLICY_VIOLATION')
  assert.equal(found[0].nodeId, 'pic')
  const same = siteWith([image('https://cdn.example.com/a.png')], {
    origins: { img: ['https://cdn.example.com'] },
  })
  assert.deepEqual(validateSite(same, reg), [])
  const local = siteWith([image('/assets/a.png')], { origins: { img: [] } })
  assert.deepEqual(validateSite(local, reg), [])
})

test('an image in the footer or a component is checked too', () => {
  const d = siteWith([], { origins: { img: [] } })
  d.footer = { ...d.footer, children: [image('https://other.example/a.png')] }
  assert.equal(validateSite(d, reg).length, 1)
})

test('an origin that is not a plain origin is a POLICY_VIOLATION at origins.img.<i>', () => {
  for (const o of [
    'https://cdn.example.com/path',
    'https://*.example.com',
    'http://cdn.example.com',
    'https://cdn.example.com;img-src *',
    'https:',
  ]) {
    const found = validateSite(siteWith([], { origins: { img: [o] } }), reg)
    assert.deepEqual(
      found.map(p => [p.code, p.path]),
      [['POLICY_VIOLATION', 'origins.img.0']],
      o,
    )
  }
  const bad = validateSite(
    siteWith([], { origins: { script: [] } as never }),
    reg,
  )
  assert.deepEqual(
    bad.map(p => p.code),
    ['INVALID_DOCUMENT'],
  )
})

test('a backend on a shared host is valid, and sharedHostNotices names it once', () => {
  for (const host of ['x.vercel.app', 'x.workers.dev', 'x.supabase.co']) {
    const d = withBackend(`https://${host}`)
    assert.deepEqual(validateSite(d, reg), [])
    const notes = sharedHostNotices(d)
    assert.equal(notes.length, 1)
    assert.ok(notes[0].includes(host) && notes[0].includes('"api"'), notes[0])
  }
  assert.deepEqual(
    sharedHostNotices(withBackend('https://api.example.com')),
    [],
  )
  assert.deepEqual(sharedHostNotices(siteWith([])), [])
})

test('setBackends and setOrigins plan a change, a bad one is refused, and null removes origins', () => {
  const d: SiteDocument = siteWith([text('t', 'Hi')])
  const req = (ops: unknown[]) => ({
    site: 's',
    baseRevision: 0,
    key: 'k',
    ops: ops as never,
  })
  const a = plan(
    d,
    reg,
    req([
      {
        op: 'setBackends',
        backends: [{ name: 'api', url: 'https://api.example.com' }],
      },
    ]),
  )
  assert.ok(a.ok, JSON.stringify(a))
  assert.equal(a.ok && a.doc.backends?.length, 1)
  const b = plan(
    a.ok ? a.doc : d,
    reg,
    req([{ op: 'setOrigins', origins: { img: ['https://cdn.example.com'] } }]),
  )
  assert.ok(b.ok)
  const c = plan(
    b.ok ? b.doc : d,
    reg,
    req([
      { op: 'setOrigins', origins: null },
      { op: 'setBackends', backends: [] },
    ]),
  )
  assert.ok(c.ok)
  assert.equal(c.ok && 'origins' in c.doc, false)
  assert.equal(c.ok && 'backends' in c.doc, false)
  const bad = plan(
    d,
    reg,
    req([
      { op: 'setBackends', backends: [{ name: 'api', url: 'http://x.com' }] },
    ]),
  )
  assert.ok(!bad.ok)
  assert.equal(!bad.ok && bad.problems[0].code, 'POLICY_VIOLATION')
  const notList = plan(d, reg, req([{ op: 'setBackends', backends: 'x' }]))
  assert.ok(!notList.ok)
})

test('backend names refuse prototype keys (constructor, prototype)', () => {
  for (const name of ['constructor', 'prototype']) {
    const found = validateSite(
      siteWith([], { backends: [{ name, url: 'https://api.example.com' }] }),
      reg,
    )
    assert.deepEqual(
      found.map(p => [p.code, p.path]),
      [['INVALID_DOCUMENT', 'backends.0.name']],
      name,
    )
  }
})

test('origins.img refuses disallowed image src set via instance overrides or component variant patches', () => {
  const card = {
    id: 'card',
    name: 'Card',
    root: image('/assets/local.png'),
    props: [
      {
        key: 'look',
        label: 'Look',
        type: 'choice' as const,
        options: ['a', 'b'],
      },
    ],
    variants: [],
  }
  const viaOverride = siteWith(
    [
      {
        id: 'u1',
        kind: 'instance',
        name: 'U1',
        slot: {},
        component: 'card',
        overrides: {
          pic: { props: { src: 'https://evil.example/x.png' } },
        },
      } as Node,
    ],
    {
      components: [card],
      origins: { img: ['https://cdn.example.com'] },
    },
  )
  const overFound = validateSite(viaOverride, reg)
  assert.deepEqual(
    overFound.map(p => [p.code, p.nodeId, p.path]),
    [['POLICY_VIOLATION', 'u1', 'overrides.pic.props.src']],
  )

  const viaVariant = siteWith([], {
    components: [
      {
        ...card,
        variants: [
          {
            when: { look: 'b' },
            patch: { pic: { props: { src: 'https://evil.example/v.png' } } },
          },
        ],
      },
    ],
    origins: { img: ['https://cdn.example.com'] },
  })
  const varFound = validateSite(viaVariant, reg)
  assert.deepEqual(
    varFound.map(p => [p.code, p.nodeId, p.path]),
    [['POLICY_VIOLATION', 'pic', 'variants.0.patch.pic.props.src']],
  )

  // Allowed origin via override passes
  const okOverride = siteWith(
    [
      {
        id: 'u1',
        kind: 'instance',
        name: 'U1',
        slot: {},
        component: 'card',
        overrides: {
          pic: { props: { src: 'https://cdn.example.com/ok.png' } },
        },
      } as Node,
    ],
    {
      components: [card],
      origins: { img: ['https://cdn.example.com'] },
    },
  )
  assert.deepEqual(validateSite(okOverride, reg), [])
})

const parcel = {
  name: 'parcel',
  type: 'text',
  initial: '',
  keep: 'tab',
  query: 'n',
  pattern: 'PW-[0-9]{4}',
} as const
const shown = text('t', '', {
  props: {
    level: 'p',
    runs: [{ text: '', bind: { from: 'value', field: 'parcel' } }],
  },
})

test('a value from the address is listed for the page script, and only then is that script there', () => {
  const html = (values: SiteDocument['values']) => {
    const r = compilePage(siteWith([shown], { values }), 'home', {
      registry: reg,
    })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return r.html
  }
  const page = html([parcel])
  assert.ok(
    page.includes(
      'data-share="[[&quot;parcel&quot;,&quot;n&quot;,&quot;t&quot;,&quot;session&quot;,&quot;PW-[0-9]{4}&quot;]]"',
    ),
    /data-share="[^"]*"/.exec(page)?.[0],
  )
  assert.ok(page.includes('URLSearchParams(location.search)'))
  assert.ok(
    !html([{ ...parcel, query: undefined, pattern: undefined }]).includes(
      'URLSearchParams(location.search)',
    ),
  )
})

test('what an address may not give says why', () => {
  const said = (more: object) =>
    validateSite(
      siteWith([shown], {
        backends: [{ name: 'api', url: '/api' }],
        values: [{ ...parcel, ...more }],
      } as Partial<SiteDocument>),
      reg,
    ).map(p => p.message)
  assert.deepEqual(said({}), [])
  const one = (more: object, message: string) =>
    assert.ok(said(more).includes(message), JSON.stringify(said(more)))
  one(
    { keep: 'view' },
    'A value from the address is kept: set keep to "tab" or "visits".',
  )
  one({ secret: { backend: 'api' } }, 'A secret cannot come from the address.')
  for (const pattern of ['(', 'a)|(b', '[a-', ''])
    one({ pattern }, 'The pattern of parcel is not a regular expression.')
  one(
    { query: undefined },
    'A pattern checks a value from the address: add query.',
  )
  one(
    { type: 'number', initial: 0 },
    'A pattern checks a text: a number or a boolean from the address is checked already.',
  )
  one(
    { query: 'a b' },
    'query is 1 to 32 letters, digits, dashes and underscores: the name before the = in the address.',
  )
})

/** Node 22 cannot read `(?i:…)`: there `culm` calls such a pattern no regular expression, and never asks how slow it is. */
const readable = (patterns: string[]) => {
  try {
    new RegExp('(?i:a)', 'u')
    return patterns
  } catch {
    return patterns.filter(p => !/\(\?[is]+:/.test(p))
  }
}

test('a pattern that a text can hold up is refused, and ordinary ones are not', () => {
  for (const p of [
    'PW-[0-9]{4}-[0-9]{4}',
    '[a-z0-9]+(?:-[a-z0-9]+)*',
    '[^@\\s]+@[^@\\s]+\\.[^@\\s]+',
    '[\\w.+-]+@([\\w-]+\\.)+[\\w-]{2,}',
    '(?!.*--)[a-z-]+',
    '(\\d{1,3}\\.){3}\\d{1,3}',
    '([0-9a-f]{40},?)+',
    '(\\w{1,64}\\.){1,10}[a-z]{2,63}',
    '.*foo.*bar.*',
    '(red|green)(,(red|green))*',
    "\\p{Lu}[\\p{L}' ]*",
    'https?://[^\\s/]+(/[^\\s]*)?',
    '(?<y>\\d{4})-\\k<y>',
    '.{1,200}',
  ])
    assert.equal(slowPattern(p), false, p)
  for (const p of readable([
    '(a+)+',
    '(a*)*b',
    '(a|a)*',
    '(a|b|ab)*c',
    '(\\w+\\s?)+',
    '[a-z.]+@(\\w+\\.?)+',
    '[a-z]+(a+)+',
    '(a?){30}a{30}',
    '(a{0,30}){0,30}',
    '(?=(a+)+b).*',
    'a*a*a*a*a*b',
    // the worst text is one character again and again, or a word
    'a+a+a+\\w+b',
    '((\\w){1,200}(b){0,9}(a[^b])+ab){0,9}',
    '((?=a*a*a*b)a)*',
    '(?i:a|A)+',
  ]))
    assert.equal(slowPattern(p), true, p)
  assert.match(
    validateSite(
      siteWith([shown], { values: [{ ...parcel, pattern: '(a+)+' }] }),
      reg,
    )[0]!.message,
    /^The pattern of parcel can hold the page up for minutes/,
  )
})

test('a pattern is refused where the check cannot follow it', () => {
  const R = String.raw
  for (const p of readable([
    // a line break in the pattern
    '(a\n+)+(b+)+',
    '(\n+)+',
    // characters that only an escape or a property names
    R`(\u0416+)+`,
    R`(\u0416|Ж)+`,
    R`(\u{1F600}+)+x`,
    R`(\ud83d\ude00|\u{1F600})+`,
    R`(\x41|A)+`,
    R`(\cJ|\n)+`,
    R`([\u0500-\u0510]|[\u0508-\u0520])+`,
    R`([^\u0416]|[\u0417-\u0419])+`,
    R`(\p{Lu}|\p{Script=Cyrillic})+`,
    R`(\p{Ll}|\p{Script=Adlam})+`,
    R`([\p{Script=Thaana}a]|[\p{Script=Thaana}b])+`,
    R`(\p{Script=Thaana}+)+`,
    // white space beside a range that holds some
    R`([\x00-\x1f]|\s)+`,
    R`([\u1670-\u1690]|\s)+`,
    // a word read again more than once
    R`(a*)\1*b`,
    R`((a*)\2)+b`,
    R`(a*)(\1|b)*`,
    R`(a*)\1\1b`,
    R`(?<x>a*)\k<x>+b`,
    // letters that two classes share only where the case does not count
    R`(?i:(?:[\p{Lt}1]|[\p{Lu}2])+z)`,
    R`((?i:[\p{Lt}1])|[\p{Lu}2])+z`,
    R`(?i:([\u017a-\u0184]|[\u0240-\u0245])+)z`,
    R`(?s:(?i:([\p{Lt}1]|[\p{Lu}2])+)z)`,
    R`((?i:[a-z])|\W)+z`,
    R`((?i:µ)|[\p{Lu}2])+z`,
    '((?i:µ)|[ΰ-π])+z',
    // a line break in both classes
    '(?i:([\n\u017a-\u0184]|[\r\u0240-\u0245])+)z',
    R`(\u0061|\u0061\u0061)+z`,
  ]))
    assert.equal(slowPattern(p), true, p)
  for (const p of readable([
    R`[\u0410-\u044f\u0451]+(-[\u0410-\u044f\u0451]+)*`,
    '[А-Яа-яЁё]+( [А-Яа-яЁё]+)*',
    R`\p{Script=Cyrillic}+([ ,.-]+\p{Script=Cyrillic}+)*`,
    R`[\u0600-\u06ff]+(?:[ \u200c][\u0600-\u06ff]+)*`,
    R`\p{Script=Arabic}+([ \u200c]\p{Script=Arabic}+)*`,
    R`[\u05d0-\u05ea]+(["'\u05f3\u05f4-][\u05d0-\u05ea]+)*`,
    R`\p{Script=Hebrew}+(-\p{Script=Hebrew}+)*`,
    R`[\u{1F600}-\u{1F64F}]{1,20}`,
    R`(\u{1F600}|\u{1F601}|\ud83d\ude02)+`,
    R`\p{Extended_Pictographic}+`,
    R`(['"]).*\1`,
    '(mon|tue|wed|thu|fri|sat|sun)(,(mon|tue|wed|thu|fri|sat|sun))*',
    '([A-Z0-9]{1,4} ?){2,9}',
    '(?i:pw)-[0-9]{4}',
    R`(?i:\p{Lu}+( \p{Lu}+)*)`,
    '(?i:[а-яё]+(-[а-яё]+)*)',
    R`(?i:[a-z]+(\W[a-z]+)*)`,
    '(?i:(москва|рига|осло|берлин|варшава)(,(москва|рига|осло|берлин|варшава))*)',
    '(?i:(?-i:a)|(?-i:A))+',
    R`([\p{Lt}1]|[\p{Lu}2])+z`,
    // two letters by their numbers are two characters
    R`(\u0410\u0411|\u0412\u0413)+`,
    // no text can cost much, so none is searched for
    R`(https?://)?([\da-z.-]+)\.([a-z.]{2,6})([/\w .-]*)/?`,
    R`https?://(www\.)?[-a-zA-Z0-9@:%._+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_+.~#?&/=]*)`,
    // an optional group is no repeat: a host name, and the e-mail pattern of the HTML standard
    R`([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,6}`,
    "[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*",
    '(AT|BE|BG|HR|CY|CZ|DK|EE|FI|FR|DE|GR|HU|IE|IT)(,(AT|BE|BG|HR|CY|CZ|DK|EE|FI|FR|DE|GR|HU|IE|IT))*',
  ]))
    assert.equal(slowPattern(p), false, p)
})

test('the check of a pattern ends soon by itself, also for one written to hold it up', () => {
  const nested = (one: string, times: string, deep: number) =>
    '('.repeat(deep) + one + `)${times}`.repeat(deep)
  for (const p of [
    '(?:){1000000000}',
    nested('(?:)', '{1000000000}', 12),
    nested('|', '{9}', 30),
    nested('a?', '{200}', 20),
    nested('a?b?c?d?e?', '{9}', 40),
    '([a-z]?[a-y]?[a-x]?[a-w]?[a-v]?[a-u]?[a-t]?[a-s]?[a-r]?){99}',
  ]) {
    const start = process.cpuUsage().user
    assert.equal(slowPattern(p), true, p)
    // some tens of milliseconds; without its limits hours
    assert.ok(process.cpuUsage().user - start < 1e6, p)
  }
})

test('a text of the address that is shown with no pattern gets a notice', () => {
  const notes = (more: object, children = [shown]) =>
    linkTextNotices(siteWith(children, { values: [{ ...parcel, ...more }] }))
  assert.deepEqual(notes({}), [])
  assert.deepEqual(notes({ pattern: undefined }), [
    'Anyone can write this text in a link: give parcel a pattern.',
  ])
  assert.deepEqual(notes({ pattern: undefined }, [text('x', 'Hi')]), [])
})

test('a field that sets a kept value a request sends, and does not show it, gets a notice', () => {
  const notes = (
    value: object,
    field: Partial<Node> = {},
    send: object = { note: { value: 'note' } },
  ) =>
    unshownValueNotices(
      siteWith(
        [
          {
            ...text('f', ''),
            kind: 'field',
            props: { key: 'why', label: 'Why' },
            on: [{ on: 'change', do: { value: 'note', from: 'why' } }],
            ...field,
          } as Node,
          {
            ...text('b', ''),
            kind: 'box',
            props: {},
            live: { source: 'book', load: 'trigger', send },
          } as Node,
        ],
        {
          values: [
            { name: 'note', type: 'text', initial: '', keep: 'tab', ...value },
          ],
        } as Partial<SiteDocument>,
      ),
    )
  const said = (prop: string) => [
    `The field "f" sets "note", which the browser keeps, and does not show it: after a new load the field is empty and the old answer is still sent. Give ${prop === 'value' ? 'the field "bind": { "value": { "from": "value", "field": "note" } }, or ' : ''}the value "keep": "view".`,
  ]
  const bound = (prop: string) =>
    ({ bind: { [prop]: { from: 'value', field: 'note' } } }) as Partial<Node>
  assert.deepEqual(notes({}), said('value'))
  assert.deepEqual(notes({ keep: 'visits' }), said('value'))
  assert.deepEqual(notes({ type: 'boolean', initial: false }), said('checked'))
  // shown, gone with the page, or sent by nothing
  assert.deepEqual(notes({}, bound('value')), [])
  assert.deepEqual(
    notes({ type: 'boolean', initial: false }, bound('checked')),
    [],
  )
  assert.deepEqual(notes({ keep: 'view' }), [])
  assert.deepEqual(notes({}, {}, {}), [])
  // a fixed word is no answer that was typed
  assert.deepEqual(
    notes({}, { on: [{ on: 'change', do: { value: 'note', to: 'x' } }] }),
    [],
  )
})

test('a link cannot start a write with the cookies of the visitor', () => {
  const told = (load: string, on?: string) => {
    const box = (id: string, more: object): Node =>
      ({ id, kind: 'box', name: id, slot: {}, children: [], ...more }) as Node
    return validateSite(
      siteWith(
        [
          box('b', {
            live: {
              source: 'order',
              load,
              send: { n: { value: 'parcel' } },
            },
          }),
          ...(on ? [box('c', { on: [{ on, do: { load: 'b' } }] })] : []),
        ],
        {
          values: [parcel],
          backends: [{ name: 'api', url: '/api' }],
          liveSources: [
            {
              name: 'order',
              backend: 'api',
              path: '/order',
              method: 'POST',
              cookies: true,
            },
          ],
        },
      ),
      reg,
    )
      .map(p => p.message)
      .filter(m => m.startsWith('A link could'))
  }
  const no = [
    'A link could make this request as the visitor: load it on submit.',
  ]
  assert.deepEqual(told('view'), no)
  assert.deepEqual(told('trigger', 'enter-view'), no)
  assert.deepEqual(told('trigger'), [])
})
