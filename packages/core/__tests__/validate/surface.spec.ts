import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Component, Node, SiteDocument } from '../../src/document/index.ts'
import { readFileSync } from 'node:fs'
import { compileSurface } from '../../src/compile/index.ts'
import { plan } from '../../src/ops/index.ts'
import { createRegistry } from '../../src/registry/index.ts'
import type { Registry } from '../../src/registry/index.ts'
import { validateSite } from '../../src/validate/index.ts'
import { checkedCore } from '../../src/validate/validate.ts'
import { stylesOf } from '../../src/style/siteStyles.ts'
import { surfaceProblems } from '../../src/validate/surface.ts'
import { counter, registryWith } from '../islandKit.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'

const go = { name: 'save', description: 'Save the note.' }
const form = () =>
  n('fm', 'form', {
    action: go,
    children: [
      n('f1', 'field', { props: { name: 'name', label: 'Note', key: 'note' } }),
      n('send', 'button', { props: { label: 'Save' } }),
    ],
  })

test('an empty surface and a form with an action are accepted', () => {
  assert.deepEqual(found(surfaceDoc()), [])
  assert.deepEqual(found(surfaceDoc(form())), [])
})

test('a site refuses action wherever it is, and is otherwise unchanged', () => {
  const reg = surfaceRegistry()
  const p = validateSite(surfaceDoc(form()), reg)
  assert.deepEqual(
    p.map(x => [x.code, x.nodeId, x.path]),
    [['POLICY_VIOLATION', 'fm', 'action']],
  )
  const inHeader = surfaceDoc()
  inHeader.header.children = [
    n('hb', 'button', { action: go, props: { label: 'x' } }),
  ]
  assert.ok(
    validateSite(inHeader, reg).some(
      x => x.nodeId === 'hb' && x.path === 'action',
    ),
  )
  assert.deepEqual(validateSite(surfaceDoc(), reg), [])
})

test('a malformed tree is reported as it was, without a failure to check', () => {
  const reg = surfaceRegistry()
  for (const children of ['x', [null], [n('a', 'column', { children: 3 })]]) {
    const doc = surfaceDoc()
    Object.assign(doc.pages[0].root, { children })
    const codes = validateSite(doc, reg).map(x => x.code)
    assert.deepEqual(codes, ['INVALID_NODE'])
  }
})

type Row = [string, SiteDocument, string, string | undefined, Registry?]

/** A surface whose document has `more` set on it. */
const withDoc = (more: object, ...children: Node[]): SiteDocument =>
  Object.assign(surfaceDoc(...children), more)
const edited = (edit: (d: SiteDocument) => void): SiteDocument => {
  const d = surfaceDoc()
  edit(d)
  return d
}
const one = (kind: string, more: object = {}) => surfaceDoc(n('x', kind, more))
const button = (props: object) =>
  one('button', { props: { label: 'x', ...props } })
const clicked = (act: object, on = 'click') =>
  one('button', { props: { label: 'x' }, on: [{ on, do: act }] })
const styled = (style: object) => one('box', { style })

const backend = { name: 'api', url: 'https://api.example.org' }
const source = { name: 'feed', backend: 'api', path: '/feed' }
const effect = {
  name: 'mist',
  source: 'vec4 shade(vec2 uv){return vec4(1.0);}',
  settings: {},
}
const withIsland = registryWith(counter())

const rows: Row[] = [
  [
    'second page',
    edited(d => {
      const p = structuredClone(d.pages[0])
      d.pages.push({ ...p, id: 'two', slug: '/two', root: n('r2', 'column') })
    }),
    'surface.document',
    undefined,
  ],
  [
    'renamed page',
    edited(d => void (d.pages[0].id = 'start')),
    'surface.document',
    undefined,
  ],
  [
    'renamed root',
    edited(d => void (d.pages[0].root.id = 'other')),
    'surface.document',
    'other',
  ],
  [
    'component',
    withDoc({
      components: [
        {
          id: 'card',
          name: 'Card',
          root: n('croot', 'column'),
          props: [],
          variants: [],
        },
      ],
    }),
    'surface.document',
    undefined,
  ],
  [
    'header child',
    edited(d => void (d.header.children = [n('hc', 'divider')])),
    'surface.document',
    'header',
  ],
  [
    'footer style',
    edited(d => void (d.footer.style = { base: { gap: 4 } })),
    'surface.document',
    'footer',
  ],
  [
    'node tool',
    one('button', {
      props: { label: 'x' },
      tool: { name: 'go', description: 'Go.' },
    }),
    'surface.tool',
    'x',
  ],
  ['node acts', one('box', { acts: ['go'] }), 'surface.tool', 'x'],
  ['agents', withDoc({ agents: { tools: true } }), 'surface.tool', undefined],
  ['live', one('box', { live: { source: 'feed' } }), 'surface.backend', 'x'],
  ['backends', withDoc({ backends: [backend] }), 'surface.backend', undefined],
  [
    'origins',
    withDoc({ origins: { img: ['https://x.org'] } }),
    'surface.backend',
    undefined,
  ],
  [
    'live sources',
    withDoc({ backends: [backend], liveSources: [source] }),
    'surface.backend',
    undefined,
  ],
  [
    'grants',
    withDoc({
      backends: [backend],
      liveSources: [source],
      grants: [{ island: 'counter', source: 'feed' }],
    }),
    'surface.backend',
    undefined,
    withIsland,
  ],
  [
    'values',
    withDoc({
      values: [{ name: 'a', type: 'text', initial: '', keep: 'view' }],
    }),
    'surface.value',
    undefined,
  ],
  ['island', one('island'), 'surface.island', 'x'],
  ['embed', one('embed'), 'surface.embed', 'x'],
  [
    'node motion',
    one('box', { motion: { trigger: 'enter-view' } }),
    'surface.motion',
    'x',
  ],
  [
    'custom effects',
    withDoc({ customEffects: [effect] }),
    'surface.motion',
    undefined,
    createRegistry({ gpu: { enabled: true } }),
  ],
  [
    'password',
    one('field', { props: { name: 'name', label: 'P', input: 'password' } }),
    'surface.password',
    'x',
  ],
  [
    'post',
    one('field', { props: { name: 'name', label: 'P', post: 'phone' } }),
    'surface.post',
    'x',
  ],
  [
    'dir',
    one('text', { props: { runs: [{ text: 'a' }], dir: 'rtl' } }),
    'surface.dir',
    'x',
  ],
  [
    'lang on a text',
    one('text', { props: { runs: [{ text: 'a' }], lang: 'fa' } }),
    'surface.lang',
    'x',
  ],
  [
    'lang on a run',
    one('text', { props: { runs: [{ text: 'a', lang: 'fa' }] } }),
    'surface.lang',
    'x',
  ],
  [
    'math',
    one('text', { props: { runs: [{ text: 'a' }, { math: '<math/>' }] } }),
    'surface.math',
    'x',
  ],
  ['hover', clicked({ toggle: 'm' }, 'hover'), 'surface.trigger', 'x'],
  ['value', clicked({ value: 'x', from: 'y' }), 'surface.trigger', 'x'],
  ['clear', clicked({ clear: 'x' }), 'surface.trigger', 'x'],
  ['load', clicked({ load: 'x' }), 'surface.trigger', 'x'],
  [
    'src',
    one('image', { props: { src: 'https://x.org/a.png' } }),
    'surface.src',
    'x',
  ],
  [
    'bound src',
    one('image', { bind: { src: { from: 'site', field: 'a' } } }),
    'surface.src',
    'x',
  ],
  ['layer', one('box', { props: { layer: 'dialog' } }), 'surface.overlay', 'x'],
  ['opens', button({ opens: 'y' }), 'surface.overlay', 'x'],
  ['command', button({ command: 'close' }), 'surface.overlay', 'x'],
  ['open action', clicked({ open: 'y' }), 'surface.overlay', 'x'],
  ['close action', clicked({ close: 'y' }), 'surface.overlay', 'x'],
  [
    'hover fixed',
    styled({ hover: { position: 'fixed' } }),
    'surface.overlay',
    'x',
  ],
  ['phone pin', styled({ phone: { pin: 'top' } }), 'surface.overlay', 'x'],
  // laid over a button, it would show other words and let the click through to it
  [
    'click through',
    styled({ base: { pointerEvents: 'none' } }),
    'surface.overlay',
    'x',
  ],
  [
    'hover click through',
    styled({ hover: { pointerEvents: 'none' } }),
    'surface.overlay',
    'x',
  ],
  ['dark pin', styled({ dark: { pin: 'top' } }), 'surface.overlay', 'x'],
  [
    'when layer',
    styled({ when: [{ state: 'm', is: 'on', decl: { pin: 'bottom' } }] }),
    'surface.overlay',
    'x',
  ],
  [
    'pattern cursor',
    one('box', {
      props: {
        pattern: { tile: 'dots', color: 'ink', strength: 10, cursor: 'glow' },
      },
    }),
    'surface.cursor',
    'x',
  ],
  ['kind', one('menu'), 'surface.kind', 'x'],
  [
    'navigation',
    withDoc({ navigation: 'swap' }),
    'surface.document',
    undefined,
  ],
  ['print', withDoc({ print: true }), 'surface.document', undefined],
  [
    'dnsPrefetch',
    withDoc({ dnsPrefetch: false }),
    'surface.document',
    undefined,
  ],
  [
    'redirects',
    withDoc({ redirects: { '/a': '/' } }),
    'surface.document',
    undefined,
  ],
  [
    'page dnsPrefetch',
    edited(d => void (d.pages[0]!.dnsPrefetch = true)),
    'surface.document',
    undefined,
  ],
  ['cache', withDoc({ cache: false }), 'surface.document', undefined],
  [
    'page cache',
    edited(d => void (d.pages[0]!.cache = 60)),
    'surface.document',
    undefined,
  ],
  [
    'asset path',
    one('image', { props: { assetId: '../../api/logout' } }),
    'surface.src',
    'x',
  ],
  [
    'video asset',
    one('video', { props: { assetId: '/api/logout' } }),
    'surface.src',
    'x',
  ],
  [
    'poster',
    one('video', { props: { poster: 'https://x.org/a.png' } }),
    'surface.src',
    'x',
  ],
  ['link file', button({ link: { file: '../a' } }), 'surface.src', 'x'],
  [
    'run link file',
    one('text', { props: { runs: [{ text: 'a', link: { file: '../a' } }] } }),
    'surface.src',
    'x',
  ],
  [
    'view all file',
    one('menu', { props: { viewAll: { file: '../a' } } }),
    'surface.src',
    'x',
  ],
  ['goTo file', clicked({ goTo: { file: '../a' } }), 'surface.src', 'x'],
  [
    'appear after',
    styled({ base: { appearAfter: 50 } }),
    'surface.trigger',
    'x',
  ],
  [
    'appear after in a state layer',
    styled({ when: [{ state: 'm', is: 'on', decl: { appearAfter: 50 } }] }),
    'surface.trigger',
    'x',
  ],
  ['track', one('box', { props: { track: true } }), 'surface.cursor', 'x'],
  [
    'track page',
    one('box', { props: { track: 'page' } }),
    'surface.cursor',
    'x',
  ],
  [
    'follow',
    one('box', {
      props: { track: true },
      style: { base: { follow: { x: 12, y: 12 } } },
    }),
    'surface.cursor',
    'x',
  ],
  [
    'follow in a state layer',
    styled({
      when: [{ state: 'm', is: 'on', decl: { follow: { x: 4 } } }],
    }),
    'surface.cursor',
    'x',
  ],
  [
    'spotlight',
    styled({
      base: { spotlight: { size: 300, color: 'brand', strength: 0.5 } },
    }),
    'surface.cursor',
    'x',
  ],
  ['tag', one('box', { props: { tag: 'ai' } }), 'surface.trigger', 'x'],
  ['accept', one('box', { accept: { overlap: 'why' } }), 'surface.accept', 'x'],
  ['chunk', one('list', { props: { chunk: 3 } }), 'surface.trigger', 'x'],
  [
    'showFirst',
    one('list', { props: { showFirst: true } }),
    'surface.trigger',
    'x',
  ],
  ['done', button({ done: 'saved' }), 'surface.trigger', 'x'],
  ['busy', button({ busy: 'saving' }), 'surface.trigger', 'x'],
  [
    'bind tag',
    one('box', { bind: { tag: { from: 'site', field: 'a' } } }),
    'surface.trigger',
    'x',
  ],
]

test('a surface refuses what a generated panel must not hold', () => {
  for (const [label, doc, rule, nodeId, registry] of rows) {
    const got = validateSite(doc, registry ?? surfaceRegistry(), PROFILE)
    const hits = got.filter(p => p.rule === rule && p.nodeId === nodeId)
    // one for each place that breaks the rule
    assert.ok(
      hits.length > 0 &&
        hits.every(p => p.code === 'POLICY_VIOLATION') &&
        new Set(hits.map(p => p.path)).size === hits.length,
      `${label}: ${JSON.stringify(got)}`,
    )
  }
})

test('two causes under one rule are both told, each at its own path', () => {
  assert.deepEqual(
    validateSite(
      clicked({ clear: 'x' }, 'hover'),
      surfaceRegistry(),
      PROFILE,
    ).flatMap(p => (p.rule === 'surface.trigger' ? [p.path] : [])),
    ['on.0.on', 'on.0.do.clear'],
  )
})

test('a text with a direction on a surface gives one problem that says to remove it', () => {
  const doc = one('text', { props: { runs: [{ text: 'a' }], dir: 'rtl' } })
  assert.deepEqual(
    validateSite(doc, surfaceRegistry(), PROFILE).map(p => [
      p.code,
      p.rule,
      p.nodeId,
      p.message,
    ]),
    [
      [
        'POLICY_VIOLATION',
        'surface.dir',
        'x',
        "A surface does not write a text's direction, so dir does nothing here. Remove dir.",
      ],
    ],
  )
})

test('a date field with no bound is allowed on a surface', () => {
  const doc = surfaceDoc(
    n('fm', 'form', {
      children: [
        n('x', 'field', {
          props: { name: 'name', label: 'Day', input: 'date' },
        }),
      ],
    }),
  )
  assert.deepEqual(
    validateSite(doc, surfaceRegistry(), PROFILE).map(p => p.message),
    [],
  )
})

test('pulse and a pattern drift are CSS, and stay allowed', () => {
  assert.deepEqual(
    found(
      surfaceDoc(
        n('p', 'box', {
          style: { base: { pulse: { kind: 'ping', ms: 1600 } } },
        }),
        n('q', 'box', {
          props: {
            pattern: { tile: 'dots', color: 'brand', strength: 20, drift: 'x' },
          },
        }),
      ),
    ),
    [],
  )
})

test('plain asset ids stay allowed', () => {
  assert.deepEqual(
    found(
      surfaceDoc(
        n('i', 'image', { props: { assetId: 'hero_1', alt: 'a' } }),
        n('v', 'video', {
          props: { assetId: 'gen/clip.webp', poster: 'still-2' },
        }),
        n('b', 'button', { props: { label: 'x', link: { file: 'menu' } } }),
      ),
    ),
    [],
  )
})

// The site's own check refuses `pin` and `position` in a text style first, so validateSite never reaches this rule: it is asked directly.
test('a pinned or fixed site text style is refused', () => {
  for (const decl of [{ pin: 'top' }, { position: 'fixed' }]) {
    const doc = surfaceDoc()
    doc.styles = structuredClone(stylesOf({ look: doc.look }))
    Object.assign(doc.styles.text[0], { decl })
    assert.deepEqual(
      surfaceProblems(doc, surfaceRegistry(), PROFILE).map(p => [
        p.code,
        p.rule,
        p.nodeId,
      ]),
      [['POLICY_VIOLATION', 'surface.overlay', undefined]],
    )
    assert.ok(found(doc).some(x => x[0] === 'INVALID_DOCUMENT'))
  }
})

test('island and embed keep their own rule when the profile lists them', () => {
  const profile = { ...PROFILE, kinds: [...PROFILE.kinds, 'island', 'embed'] }
  for (const kind of ['island', 'embed'])
    for (const p of [PROFILE, profile]) {
      const rules = found(one(kind), p).map(x => x[1])
      assert.ok(rules.includes(`surface.${kind}`))
      assert.ok(!rules.includes('surface.kind'))
    }
})

test('allowed content stays allowed', () => {
  assert.deepEqual(
    found(
      surfaceDoc(
        n('b', 'button', {
          props: { label: 'x' },
          on: [{ on: 'click', do: { toggle: 'm' } }],
          state: [{ name: 'm', values: 'on-off', initial: 'off' }],
        }),
        n('g', 'box', {
          style: { base: { position: 'absolute' } },
          children: [],
        }),
      ),
    ),
    [],
  )
  assert.deepEqual(
    found(withDoc({ backends: [], values: [], origins: {}, grants: [] })),
    [],
  )
})

test('malformed shapes give problems, not a throw', () => {
  for (const bad of [
    { action: 'x' },
    { children: {} },
    { on: 5 },
    { children: [null] },
    { repeat: [] },
  ]) {
    const doc = surfaceDoc(
      n('a', 'column', bad),
      n('i', 'image', { props: { src: 'https://x.org/a.png' } }),
    )
    const got = found(doc)
    assert.ok(
      got.some(x => x[1] === 'surface.src'),
      JSON.stringify([bad, got]),
    )
    assert.ok(got.length > 1, JSON.stringify([bad, got]))
  }
})

test('a surface refusal and an ordinary site error are both reported', () => {
  const doc = surfaceDoc(
    n('i', 'image', { props: { src: 'https://x.org/a.png' } }),
    n('z', 'column', { nonsense: 1 }),
  )
  const got = found(doc)
  assert.ok(got.some(x => x[1] === 'surface.src'))
  assert.ok(got.some(x => x[0] === 'INVALID_NODE' && x[2] === 'z'))
})

test('a text style that appears on scroll is refused', () => {
  const doc = surfaceDoc()
  doc.styles = structuredClone(stylesOf({ look: doc.look }))
  Object.assign(doc.styles.text[0], { decl: { appearAfter: 50 } })
  assert.deepEqual(
    surfaceProblems(doc, surfaceRegistry(), PROFILE).map(p => p.rule),
    ['surface.trigger'],
  )
})

const IL = 'surface.rowKey'
const list = (source: unknown, inner: Node[], more: object = {}) =>
  n('l', 'list', {
    repeat: { source, ...more },
    children: [n('row', 'column', { children: inner })],
  })
const press = () => n('p', 'button', { action: go, props: { label: 'Pick' } })
const title = () =>
  n('t', 'text', {
    props: { runs: [{ text: '', bind: { from: 'item', field: 'title' } }] },
  })
const rowKey = (doc: unknown) => found(doc).filter(x => x[1] === IL)

test('interactive rows need a top-level, ungrouped, keyed source', () => {
  assert.deepEqual(found(surfaceDoc(list('tasks', [title(), press()]))), [])
  assert.deepEqual(found(surfaceDoc(list('loose', [title()]))), []) // display only
  assert.deepEqual(rowKey(surfaceDoc(list('loose', [press()]))), [
    ['POLICY_VIOLATION', IL, 'l'],
  ])
  assert.equal(
    rowKey(surfaceDoc(list('tasks', [press()], { group: { field: 'title' } })))
      .length,
    1,
  )
  const nested = n('o', 'list', {
    repeat: { source: 'tasks' },
    children: [n('w', 'column', { children: [list('tasks', [press()])] })],
  })
  assert.deepEqual(rowKey(surfaceDoc(nested)), [['POLICY_VIOLATION', IL, 'l']])
})

test('interactivity buried in a repeated template counts', () => {
  const state = [{ name: 'm', values: 'on-off', initial: 'off' }]
  for (const inner of [
    n('d', 'details', { props: { summary: 's' }, children: [] }),
    n('v', 'video', { props: { assetId: 'clip' } }),
    n('f', 'field', { props: { name: 'name', label: 'x' } }),
    n('s', 'box', { state, children: [] }),
    n('c', 'box', {
      on: [{ on: 'click', do: { toggle: 'm' } }],
      children: [],
    }),
  ])
    assert.equal(
      rowKey(
        surfaceDoc(
          list('loose', [
            n('a', 'column', {
              children: [n('b', 'column', { children: [inner] })],
            }),
          ]),
        ),
      ).length,
      1,
      inner.id,
    )
  // the template itself
  const own = n('l', 'list', {
    repeat: { source: 'loose' },
    children: [n('row', 'box', { state, children: [] })],
  })
  assert.equal(rowKey(surfaceDoc(own)).length, 1)
})

test("a table's repeated last row is its template, not its header", () => {
  const cell = (id: string, child: Node) =>
    n(`${id}r`, 'table-row', {
      children: [n(`${id}c`, 'table-cell', { children: [child] })],
    })
  const table = (head: Node, body: Node) =>
    surfaceDoc(
      n('tb', 'table', {
        repeat: { source: 'loose' },
        children: [cell('h', head), cell('b', body)],
      }),
    )
  assert.deepEqual(rowKey(table(title(), press())), [
    ['POLICY_VIOLATION', IL, 'tb'],
  ])
  const field = n('f', 'field', { props: { name: 'name', label: 'x' } })
  assert.deepEqual(rowKey(table(field, title())), [])
})

const actionForm = (...children: Node[]) =>
  surfaceDoc(n('fm', 'form', { action: go, children }))
const plain = (id = 'send', more: object = {}, props: object = {}) =>
  n(id, 'button', { props: { label: 'Save', ...props }, ...more })
const keyed = (key?: string) =>
  n('f1', 'field', {
    props: { name: 'name', label: 'Note', ...(key && { key }) },
  })
const toggle = {
  state: [{ name: 'm', values: 'on-off', initial: 'off' }],
  on: [{ on: 'click', do: { toggle: 'm' } }],
}

test('a malformed action is an invalid document', () => {
  for (const action of [
    { name: 'a b', description: 'x' },
    { name: 'a', description: '<b>' },
    { name: 'a' },
    { name: 'a', description: 'x', extra: 1 },
    'x',
  ])
    assert.deepEqual(found(one('button', { props: { label: 'x' }, action })), [
      ['INVALID_DOCUMENT', 'surface.action', 'x'],
    ])
})

test('action belongs to a form or a button', () => {
  assert.deepEqual(found(one('box', { action: go })), [
    ['POLICY_VIOLATION', 'surface.action', 'x'],
  ])
})

test('every field of an action form has a key', () => {
  assert.deepEqual(
    found(actionForm(n('r', 'row', { children: [keyed()] }), plain())),
    [['POLICY_VIOLATION', 'surface.fieldKey', 'f1']],
  )
})

test('an action form needs a plain button', () => {
  const refused = [['POLICY_VIOLATION', 'surface.submit', 'fm']]
  assert.deepEqual(found(actionForm(keyed('note'))), refused)
  for (const b of [
    plain('b', toggle),
    plain('b', {}, { link: { url: 'https://x.org' } }),
    plain('b', { bind: { link: { from: 'site', field: 'name' } } }),
  ])
    // the bound link also names a field the site does not have
    assert.deepEqual(
      found(actionForm(keyed('note'), b)).filter(x => x[1] !== undefined),
      refused,
    )
  assert.deepEqual(
    found(actionForm(keyed('note'), plain('b', toggle), plain())),
    [],
  )
})

// a form holds a list only through a container
const wrapped = (inner: Node) =>
  n('w', 'column', { children: [list('tasks', [inner])] })

test('a repeat inside an action form holds no field', () => {
  const doc = actionForm(wrapped(keyed('note')), plain())
  assert.deepEqual(found(doc), [
    ['POLICY_VIOLATION', 'surface.formRepeat', 'l'],
  ])
  assert.deepEqual(found(actionForm(wrapped(title()), plain())), [])
})

test('a button action is refused in an action form or beside a link', () => {
  const refused = (id: string) => [
    ['POLICY_VIOLATION', 'surface.buttonAction', id],
  ]
  assert.deepEqual(
    found(actionForm(plain('b', { action: go }), plain())),
    refused('b'),
  )
  for (const doc of [
    one('button', {
      action: go,
      props: { label: 'x', link: { url: 'https://x.org' } },
    }),
    one('button', {
      action: go,
      props: { label: 'x' },
      bind: { link: { from: 'site', field: 'name' } },
    }),
  ])
    assert.deepEqual(
      found(doc).filter(x => x[1] !== undefined),
      refused('x'),
    )
})

const column = (id: string, ...children: Node[]) =>
  n(id, 'column', { children })
const inner = (more: object, ...children: Node[]) =>
  column('w', n('in', 'form', { ...more, children }))

test('a form inside a form is refused, and its button does not count', () => {
  const nested = ['POLICY_VIOLATION', 'surface.nestedForm', 'in']
  for (const more of [{}, { action: go }])
    assert.deepEqual(
      found(
        actionForm(
          keyed('note'),
          plain(),
          column('d', inner(more, plain('b'))),
        ),
      ),
      [nested],
    )
  assert.deepEqual(found(actionForm(keyed('note'), inner({}, plain('b')))), [
    ['POLICY_VIOLATION', 'surface.submit', 'fm'],
    nested,
  ])
  // with no action anywhere
  assert.deepEqual(
    found(surfaceDoc(n('fm', 'form', { children: [inner({}, plain())] }))),
    [nested],
  )
})

test('a submit button in a repeat is refused and does not count', () => {
  const repeated = ['POLICY_VIOLATION', 'surface.formRepeat', 'l']
  assert.deepEqual(
    found(actionForm(keyed('note'), wrapped(plain('b')), plain())),
    [repeated],
  )
  assert.deepEqual(found(actionForm(keyed('note'), wrapped(plain('b')))), [
    ['POLICY_VIOLATION', 'surface.submit', 'fm'],
    repeated,
  ])
})

test('a submit button under a show condition does not count', () => {
  const open = { from: 'site', field: 'open' }
  const refused = [['POLICY_VIOLATION', 'surface.submit', 'fm']]
  for (const more of [{ showIf: open }, { showIfAny: [open] }]) {
    assert.deepEqual(
      found(actionForm(keyed('note'), plain('send', more))),
      refused,
    )
    assert.deepEqual(
      found(
        actionForm(
          keyed('note'),
          n('g', 'column', { ...more, children: [plain()] }),
        ),
      ),
      refused,
    )
    assert.deepEqual(
      found(actionForm(keyed('note'), plain('b', more), plain())),
      [],
    )
    // the form's own condition hides the whole form, so its button still counts
    assert.deepEqual(
      found(
        surfaceDoc(
          n('fm', 'form', {
            action: go,
            ...more,
            children: [keyed('note'), plain()],
          }),
        ),
      ),
      [],
    )
  }
  const p = validateSite(
    actionForm(keyed('note'), plain('send', { showIf: open })),
    surfaceRegistry(),
    PROFILE,
  )
  assert.equal(
    p[0].message,
    'A form with an action needs a button with no action, trigger or link, and not of type "button", outside repeated rows and show conditions.',
  )
})

test('a menu in a row needs a row key', () => {
  const profile = { ...PROFILE, kinds: [...PROFILE.kinds, 'menu'] }
  const menu = n('m', 'menu', { props: { as: 'dropdown' } })
  assert.deepEqual(found(surfaceDoc(list('loose', [menu])), profile), [
    ['POLICY_VIOLATION', IL, 'l'],
  ])
  assert.deepEqual(found(surfaceDoc(list('tasks', [menu])), profile), [])
})

test('a surface menu with toggle that does not fold on phone is refused; one that folds passes', () => {
  const profile = { ...PROFILE, kinds: [...PROFILE.kinds, 'menu'] }
  const menu = (props: object) =>
    surfaceDoc(n('m', 'menu', { props: { which: 'menu', ...props } }))
  // a surface's own path runs no site checks (the client carries none), so the surface rule is what refuses it there
  const client = (doc: unknown) =>
    checkedCore(doc, surfaceRegistry(), profile, undefined).problems
  for (const props of [{ as: 'dropdown', toggle: 'box' }, { toggle: 'icon' }])
    assert.deepEqual(
      client(menu(props)).map(p => [p.code, p.rule, p.nodeId, p.message]),
      [
        [
          'POLICY_VIOLATION',
          'surface.toggle',
          'm',
          'The button style toggle only applies to a menu that folds: set foldOn to "phone", "sm", "md" or "tablet", or remove toggle.',
        ],
      ],
      JSON.stringify(props),
    )
  for (const props of [
    { as: 'dropdown', foldOn: 'phone', toggle: 'box' },
    { as: 'dropdown' },
  ])
    assert.deepEqual(client(menu(props)), [], JSON.stringify(props))
})

test('a surface refuses the menus of a set of pages where its host allows a menu', () => {
  const profile = { ...PROFILE, kinds: [...PROFILE.kinds, 'menu'] }
  for (const which of ['groups', 'next', 'page'])
    assert.deepEqual(
      checkedCore(
        surfaceDoc(n('m', 'menu', { props: { which } })),
        surfaceRegistry(),
        profile,
        undefined,
      ).problems.map(p => [p.rule, p.nodeId, p.path, p.message]),
      [
        [
          'surface.menu',
          'm',
          'props.which',
          `A surface is one page, so a menu with "which": "${which}" has nothing to list: remove it.`,
        ],
      ],
    )
})

test('a marked node may not sit where it may not be drawn', () => {
  const open = { from: 'site', field: 'open' }
  const form = (required?: boolean, more: object = {}) =>
    n('fm', 'form', { required, children: [], ...more })
  const under = (more: object, child: Node) =>
    surfaceDoc(
      n('c', 'column', {
        ...more,
        children: [n('w', 'column', { children: [child] })],
      }),
    )
  const refusedOne = [['POLICY_VIOLATION', 'surface.required', 'fm']]
  for (const more of [{ showIf: open }, { showIfAny: [open] }]) {
    assert.deepEqual(found(under(more, form(true))), refusedOne)
    assert.deepEqual(found(surfaceDoc(form(true, more))), refusedOne)
    assert.deepEqual(found(under(more, form())), [])
    assert.deepEqual(found(under(more, form(false))), [])
  }
  assert.deepEqual(found(surfaceDoc(list('tasks', [form(true)]))), refusedOne)
  assert.deepEqual(found(surfaceDoc(list('tasks', [form()]))), [])
  assert.deepEqual(found(under({}, form(true))), [])
})

// Package pieces: the profile names them, and an instance's unrolled tree is checked like any node.
// `settings` is the folder loader's own field; a document has `props`
const piece = (file: string, id: string): Component => {
  const c = JSON.parse(
    readFileSync(
      new URL(
        `../../../surface/__tests__/pieces/pkg/${file}.json`,
        import.meta.url,
      ),
      'utf8',
    ),
  )
  // the loader adds each node's `slot` and keeps `settings` to itself
  delete c.settings
  const slotted = (w: Node): Node => ({
    ...w,
    slot: {},
    ...(w.children && { children: w.children.map(slotted) }),
  })
  return { ...c, id, root: slotted(c.root), props: [], variants: [] }
}
const withAction = () => piece('card', 'card')
/** The card as a surface may hold it: the fixture's button without its action. */
const plainCard = () => {
  const c = withAction()
  delete c.root.children![1]!.action
  return c
}
const stock = () => piece('stock', 'stock')
const use = (id = 'i1', more: object = {}) =>
  n(id, 'instance', { component: 'card', ...more })
const withPieces = (comps: Component[], ...kids: Node[]) => {
  const d = surfaceDoc(...kids)
  d.components = comps
  return d
}
const PIECES = { ...PROFILE, pieces: ['card'] }

test('a document holding a named piece has no surface problems', () => {
  const d = withPieces([plainCard()], use())
  assert.deepEqual(found(d, PIECES), [])
})

test('an instance of a piece the profile does not name gets surface.piece', () => {
  const d = withPieces([plainCard()], use())
  assert.deepEqual(
    found(d, { ...PROFILE, pieces: [] }).filter(x => x[1] === 'surface.piece'),
    [['POLICY_VIOLATION', 'surface.piece', 'i1']],
  )
  assert.deepEqual(
    found(d).filter(x => x[1] === 'surface.piece'),
    [['POLICY_VIOLATION', 'surface.piece', 'i1']],
  )
})

test('a component the profile does not name gets surface.document', () => {
  const d = withPieces([plainCard(), stock()])
  assert.deepEqual(
    found(d, PIECES).filter(x => x[1] === 'surface.document'),
    [['POLICY_VIOLATION', 'surface.document', undefined]],
  )
  assert.deepEqual(
    found(withPieces([plainCard()])).map(x => x[1]),
    ['surface.document'],
  )
})

test('a piece with an island is refused, though it is named', () => {
  const d = withPieces([stock()])
  assert.ok(
    found(d, { ...PROFILE, pieces: ['stock'] }).some(
      x => x[1] === 'surface.island' && x[2] === 'stock',
    ),
  )
})

test("a piece's own action: a surface may hold it, a site refuses it", () => {
  const d = withPieces([withAction()], use())
  assert.deepEqual(found(d, PIECES), [])
  assert.deepEqual(
    validateSite(d, surfaceRegistry()).map(x => [x.rule, x.nodeId]),
    [['surface.action', 'go']],
  )
})

test('an instance override or setting cannot carry what a node cannot', () => {
  const extra = (): Component => ({
    id: 'extra',
    name: 'Extra',
    props: [
      { key: 'pic', label: 'Pic', type: 'image', part: 'pic', field: 'asset' },
    ],
    variants: [],
    root: n('xr', 'column', {
      children: [
        n('pic', 'image', { props: { alt: 'a' } }),
        n('fm', 'form', {
          children: [n('pw', 'field', { props: { name: 'name', label: 'P' } })],
        }),
      ],
    }),
  })
  const bad = 'https://evil.test/x'
  const cases: [string, string, object, string][] = [
    [
      'text link file',
      'card',
      {
        title: {
          props: { runs: [{ text: 'x', link: { file: bad } }] },
        },
      },
      'surface.src',
    ],
    [
      'button link file',
      'card',
      { go: { props: { link: { file: bad } } } },
      'surface.src',
    ],
    ['opens', 'card', { go: { props: { opens: 'l' } } }, 'surface.overlay'],
    [
      'fixed',
      'card',
      { title: { style: { base: { position: 'fixed' } } } },
      'surface.overlay',
    ],
    ['image src', 'extra', { pic: { props: { src: bad } } }, 'surface.src'],
    [
      'image assetId',
      'extra',
      { pic: { props: { assetId: bad } } },
      'surface.src',
    ],
    [
      'password',
      'extra',
      { pw: { props: { input: 'password' } } },
      'surface.password',
    ],
  ]
  for (const [name, component, overrides, rule] of cases) {
    const d = withPieces(
      [plainCard(), extra()],
      n('i1', 'instance', { component, overrides }),
    )
    const profile = { ...PROFILE, pieces: ['card', 'extra'] }
    assert.deepEqual(
      found(d, profile).filter(x => x[1] === rule).length > 0,
      true,
      name,
    )
  }
  // a setting that writes an image address
  const viaSet = withPieces(
    [extra()],
    n('i1', 'instance', { component: 'extra', set: { pic: bad } }),
  )
  assert.ok(
    found(viaSet, { ...PROFILE, pieces: ['extra'] }).some(
      x => x[1] === 'surface.src',
    ),
  )
  assert.deepEqual(found(withPieces([plainCard()], use()), PIECES), [])
})

test('plan with a surface profile refuses an op aimed at a piece tree', () => {
  const d = withPieces([plainCard()], use())
  const op = {
    op: 'setText',
    tree: { component: 'card' },
    id: 'title',
    text: 'x',
  }
  const r = plan(
    d,
    surfaceRegistry(),
    { site: 's', baseRevision: 0, key: 'k', ops: [op] } as never,
    undefined,
    PIECES,
  )
  assert.equal(r.ok, false)
  if (r.ok) return
  assert.deepEqual(
    r.problems.map(x => [x.code, x.rule, x.path]),
    [['POLICY_VIOLATION', 'surface.piece', 'tree']],
  )
  // without a surface profile it is not this rule's business
  const site = plan(d, surfaceRegistry(), {
    site: 's',
    baseRevision: 0,
    key: 'k',
    ops: [op],
  } as never)
  assert.ok(site.ok || site.problems.every(x => x.rule !== 'surface.piece'))
})

test('a profile whose pieces is not a list of texts names nothing', () => {
  const d = withPieces([plainCard()], use())
  const bad = { ...PROFILE, pieces: 'card-and-more' } as never
  assert.ok(found(d, bad).some(x => x[1] === 'surface.piece'))
  assert.equal(
    compileSurface(d, { registry: surfaceRegistry(), profile: bad }).ok,
    false,
  )
})

test('on a surface, the surface.* problems come before the generic ones', () => {
  const piece = found(
    withPieces([], use(), n('z', 'column', { nonsense: 1 })),
    { ...PROFILE, pieces: [] },
  )
  assert.equal(piece[0][1], 'surface.piece')
  assert.ok(piece.some(x => x[0] === 'INVALID_NODE'))
  const tool = found(
    surfaceDoc(
      n('d', 'details', {
        props: { summary: 's' },
        tool: { name: 'go', description: 'Go.' },
      }),
    ),
  )
  assert.equal(tool[0][1], 'surface.tool')
  const kind = found(surfaceDoc(n('k', 'nosuchkind')))
  assert.equal(kind[0][1], 'surface.kind')
  assert.ok(kind.some(x => x[0] === 'UNKNOWN_KIND'))
})

test('a site keeps its action problems after the tree problems', () => {
  const p = validateSite(
    surfaceDoc(
      n('b', 'button', { action: go, props: { label: 'x' } }),
      n('z', 'column', { nonsense: 1 }),
    ),
    surfaceRegistry(),
  )
  assert.deepEqual(
    p.map(x => [x.code, x.nodeId]),
    [
      ['INVALID_NODE', 'z'],
      ['POLICY_VIOLATION', 'b'],
    ],
  )
})

test('a table row with a transition is accepted on a surface', () => {
  const row = n('tr', 'table-row', {
    style: {
      base: { transition: { what: 'colour', ms: 150, ease: 'smooth' } },
      hover: { bg: 'brand' },
    },
    children: [n('td', 'table-cell')],
  })
  assert.deepEqual(found(surfaceDoc(n('tb', 'table', { children: [row] }))), [])
})

test('a button outline is accepted on a surface and compiles the rule a site writes; none is held to the same guard', () => {
  const ring = { x: 0, y: 0, blur: 0, spread: 3, color: '#3b82f680' }
  const doc = (style: object) =>
    surfaceDoc(n('b', 'button', { props: { label: 'Go' }, style }))
  const out = { color: 'brand', width: 2, offset: 2 }
  const surface = (d: SiteDocument) => {
    const c = compileSurface(d, {
      registry: surfaceRegistry(),
      profile: PROFILE,
    })
    assert.ok(c.ok, JSON.stringify(!c.ok && c.problems))
    return c.css
  }
  assert.deepEqual(found(doc({ focus: { outline: out } })), [])
  assert.ok(
    surface(doc({ focus: { outline: out } })).includes(
      ':where(:focus-visible){outline:2px solid var(--s-brand);outline-offset:2px}',
    ),
  )
  const hushed = doc({ focus: { outline: 'none', shadow: ring } })
  assert.deepEqual(found(hushed), [])
  assert.ok(/:where\(:focus-visible\)\{[^}]*outline:none/.test(surface(hushed)))
  // none with no replacement, and a later layer that takes the ring: the site's problem, at the same path and in the same words
  const same = (style: object, path: string, say: RegExp) => {
    const mine = validateSite(doc(style), surfaceRegistry(), PROFILE)
    const site = validateSite(doc(style), surfaceRegistry())
    const pick = (ps: typeof mine) =>
      ps.map(p => [p.code, p.nodeId, p.path, p.message])
    assert.deepEqual(pick(mine), pick(site))
    assert.deepEqual(
      mine.map(p => [p.nodeId, p.path]),
      [['b', path]],
    )
    assert.match(mine[0]!.message, say)
  }
  same(
    { focus: { outline: 'none' } },
    'style.focus.outline',
    /removes the focus outline and leaves keyboard focus with no mark; give style\.focus a shadow that draws or a whole border, border: \{ width, color \}, or keep the outline\.$/,
  )
  same(
    { focus: { outline: 'none', shadow: ring }, dark: { shadow: 'soft' } },
    'style.dark.shadow',
    /replaces the focus ring in the dark scheme, and the focus outline is removed/,
  )
  same(
    { base: { outline: 'none' } },
    'style.base.outline',
    /does not belong in this layer/,
  )
})

test('a surface takes every control a site does but a password, and a bound', () => {
  const options = [{ value: 'a', label: 'A', group: 'G' }]
  for (const more of [
    { input: 'select', options },
    { input: 'checkbox', checked: true },
    { input: 'switch' },
    { input: 'radio', options: [{ value: 'a', label: 'A' }] },
    { input: 'range', min: 8, max: 16, step: 4 },
    { input: 'number', min: 1, step: 0.25 },
    { input: 'date', max: '2026-01-01' },
  ])
    assert.deepEqual(
      validateSite(
        surfaceDoc(
          n('f', 'form', {
            children: [
              n('x', 'field', { props: { name: 'name', label: 'C', ...more } }),
            ],
          }),
        ),
        surfaceRegistry(),
        PROFILE,
      ),
      [],
      JSON.stringify(more),
    )
})
