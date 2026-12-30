import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KINDS } from '../../src/document/index.ts'
import {
  API_VERSION,
  createRegistry,
  TOOL_SCRIPT_MAX,
} from '../../src/registry/index.ts'
import { BUDGETS } from '../../src/compile/budgets.ts'
import { integrityOf } from '../../src/registry/island.ts'
import { LOOK } from '../kit.ts'
import type {
  BlockDef,
  DataSource,
  Plugin,
  Rule,
  SettingFn,
} from '../../src/registry/index.ts'

const plug = (more: Partial<Plugin> = {}): Plugin => ({
  name: 'p',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  ...more,
})
const src: DataSource = {
  name: 'projects',
  fields: { title: 'text' },
  sample: [],
}
const blk = (id: string): BlockDef => ({
  id,
  version: 1,
  name: id,
  category: 'utility',
  looks: [],
  settings: [],
})
const fn: SettingFn = { read: () => undefined, apply: root => root }

test('two registries share nothing', () => {
  const a = createRegistry()
  const b = createRegistry()
  a.use(plug({ sources: [src] }))
  assert.equal(a.source('projects'), src)
  assert.equal(b.source('projects'), undefined)
  assert.deepEqual(a.sources(), [src])
})

test('the same name twice is an error, across plug-ins and across kinds of extension', () => {
  const r = createRegistry()
  r.use(plug({ sources: [src] }))
  assert.throws(() => r.use(plug({ name: 'q', sources: [src] })), /projects/)
  assert.throws(() => r.use(plug({ name: 'p' })), /p/)
})

test('duplicates within one plug-in are refused, for every kind of extension', () => {
  const rule: Rule = { name: 'r', check: () => [] }
  const dup: Partial<Plugin>[] = [
    { sources: [src, src] },
    { blocks: [blk('b'), blk('b')] },
    { rules: [rule, rule] },
  ]
  for (const d of dup) assert.throws(() => createRegistry().use(plug(d)))
  const r = createRegistry()
  r.use(plug({ blocks: [blk('b')], rules: [rule], settingFns: { f: fn } }))
  assert.throws(() => r.use(plug({ name: 'q', blocks: [blk('b')] })), /b/)
  assert.throws(() => r.use(plug({ name: 'q', rules: [rule] })), /r/)
  assert.throws(() => r.use(plug({ name: 'q', settingFns: { f: fn } })), /f/)
})

test('a refused plug-in registers nothing', () => {
  const r = createRegistry()
  assert.throws(() =>
    r.use(plug({ sources: [src], blocks: [blk('b'), blk('b')] })),
  )
  assert.equal(r.source('projects'), undefined)
  assert.equal(r.blocks().length, 0)
})

test('a plug-in kind may not take a core kind name or repeat a plug-in kind', () => {
  assert.throws(
    () => createRegistry().use(plug({ kinds: { box: KINDS.box } })),
    /box/,
  )
  const r = createRegistry()
  r.use(plug({ kinds: { gadget: KINDS.box } }))
  assert.equal(r.kinds().get('gadget'), KINDS.box)
  assert.throws(
    () => r.use(plug({ name: 'q', kinds: { gadget: KINDS.box } })),
    /gadget/,
  )
})

test('a plug-in built for another API version is refused', () => {
  assert.throws(
    () => createRegistry().use(plug({ api: [API_VERSION + 1] })),
    /was not built for API version 2; it declares \[3\]/,
  )
})

test('lookups', () => {
  const r = createRegistry()
  r.use(plug({ blocks: [blk('b')], settingFns: { f: fn } }))
  assert.equal(r.block('b')?.id, 'b')
  assert.equal(r.block('nope'), undefined)
  assert.equal(r.block('constructor'), undefined)
  assert.equal(r.settingFn('f'), fn)
  assert.equal(r.settingFn('toString'), undefined)
})

test('rules come back in registration order', () => {
  const r = createRegistry()
  const one: Rule = { name: 'one', check: () => [] }
  const two: Rule = { name: 'two', check: () => [] }
  r.use(plug({ rules: [one, two] }))
  assert.deepEqual(
    r.rules().map(x => x.name),
    ['one', 'two'],
  )
})

test('kinds() returns a copy: changing it, or a later use(), does not change what was read', () => {
  const r = createRegistry()
  const before = r.kinds()
  assert.ok(before instanceof Map)
  ;(before as Map<string, unknown>).set('ghost', {})
  assert.equal(r.kinds().has('ghost'), false)
  const read = r.kinds()
  r.use(
    plug({
      kinds: {
        odd: {
          role: 'container',
          parents: 'any',
          tag: () => 'div',
          display: () => 'block',
          props: {},
          styles: [],
          states: [],
          bindable: [],
          repeatable: true,
          label: 'Odd',
          icon: 'x',
        },
      },
    }),
  )
  assert.equal(read.has('odd'), false)
  assert.equal(r.kinds().has('odd'), true)
})

test('plugins() lists name and version in name order', () => {
  const r = createRegistry()
  r.use(plug({ name: 'zeta', version: 2 }))
  r.use(plug({ name: 'alpha', version: 3 }))
  assert.deepEqual(r.plugins(), [
    { name: 'alpha', version: 3 },
    { name: 'zeta', version: 2 },
  ])
})

test('a block with no version is refused when its plug-in registers, not when it is inserted', () => {
  const bare = { ...blk('b'), version: undefined }
  assert.throws(
    () => createRegistry().use(plug({ blocks: [bare as never] })),
    /its block "b" has no version: give it a number/,
  )
})

test('a guide of 501 characters on a block, and on a source, makes use() throw and registers nothing', () => {
  const long = 'x'.repeat(501)
  for (const bad of [
    { blocks: [blk('ok'), { ...blk('b'), guide: long }] },
    { sources: [{ ...src, guide: long }], blocks: [blk('ok')] },
  ]) {
    const r = createRegistry()
    assert.throws(() => r.use(plug(bad)), /guide/)
    assert.deepEqual(r.plugins(), [])
    assert.equal(r.block('ok'), undefined)
    assert.equal(r.source('projects'), undefined)
    r.use(plug({ blocks: [{ ...blk('b'), guide: 'x'.repeat(500) }] }))
    assert.equal(r.plugins().length, 1)
  }
})

test('a guide that is not a string (a number, a list of 600 items, an object with a length) is refused like a long one', () => {
  for (const guide of [5, new Array(600).fill('x'), { length: 3 }]) {
    const r = createRegistry()
    assert.throws(
      () =>
        r.use(
          plug({ blocks: [{ ...blk('b'), guide } as unknown as BlockDef] }),
        ),
      /guide/,
    )
    assert.deepEqual(r.plugins(), [])
  }
  const r = createRegistry()
  r.use(plug({ blocks: [{ ...blk('b'), guide: '' }] }))
  assert.equal(r.plugins().length, 1)
})

const scripted = (code: unknown, more: Partial<Plugin> = {}): Plugin =>
  plug({
    runs: ['build', 'browser'],
    trust: 'in-page',
    toolScript: { code, table: 2 } as { code: string; table: 2 },
    ...more,
  })

test('tool script: held with its path, integrity and byte count, up to exactly 3,456 bytes', () => {
  assert.equal(TOOL_SCRIPT_MAX, 3_456)
  assert.equal(BUDGETS.toolScript, TOOL_SCRIPT_MAX)
  const r = createRegistry()
  assert.equal(r.toolScript(), undefined)
  const code = '€'.repeat(1151) + 'abc' // 1,154 characters, 3,456 bytes
  r.use(scripted(code))
  const held = r.toolScript()!
  assert.deepEqual(held, {
    plugin: 'p',
    path: '_culm/agent.js',
    integrity: integrityOf(new TextEncoder().encode(code)),
    bytes: 3456,
    code,
  })
  assert.ok(Object.isFrozen(held))
})

test('tool script: every refusal names the plug-in', () => {
  const refused: [string, Plugin][] = [
    ['code missing', scripted(undefined)],
    ['code empty', scripted('')],
    ['code not a string', scripted(1)],
    ['code a String object', scripted(new String('x'))],
    ['toolScript null', plug({ ...scripted('x'), toolScript: null as never })],
    [
      'toolScript a string',
      plug({ ...scripted('x'), toolScript: 'x' as never }),
    ],
    ['3,457 bytes', scripted('x'.repeat(3457))],
    ['3,459 bytes of 3-byte characters', scripted('€'.repeat(1153))],
    ['runs without browser', scripted('x', { runs: ['build'] })],
    ['runs a string', scripted('x', { runs: 'browser' as never })],
    ['trust declarative', scripted('x', { trust: 'declarative' })],
    ['trust framed', scripted('x', { trust: 'framed' })],
    ['a held package name', scripted('x', { name: 'held' })],
  ]
  for (const [why, p] of refused) {
    const r = createRegistry({ packages: [{ name: 'held' }] })
    assert.throws(
      () => r.use(p),
      new RegExp(`^Error: Plug-in "${p.name}":`),
      why,
    )
    assert.deepEqual([r.plugins(), r.toolScript()], [[], undefined], why)
  }
})

test('tool script: one that reads another shape of tool table is refused, and told what to update', () => {
  const say = (table: unknown) => {
    try {
      createRegistry().use(
        plug({
          ...scripted('x'),
          toolScript: { code: 'x', table } as never,
        }),
      )
    } catch (e) {
      return (e as Error).message
    }
  }
  const old =
    'Plug-in "p": its tool script reads an older tool table; update it to the version of @culmjs/core.'
  assert.equal(say(undefined), old)
  assert.equal(say(1), old)
  assert.equal(say('2'), old)
  assert.match(say(3)!, /reads a newer tool table; update @culmjs\/core/)
  assert.equal(say(2), undefined)
})

test('tool script: its second script is held beside it, to the same ceiling', () => {
  const use = (more: unknown) => {
    const r = createRegistry()
    r.use(
      plug({
        ...scripted('x'),
        toolScript: { code: 'x', more, table: 2 } as never,
      }),
    )
    return r.toolScript()!.more
  }
  assert.equal(use(undefined), undefined)
  assert.deepEqual(use('€'), {
    path: '_culm/agent-tools.js',
    integrity: integrityOf(new TextEncoder().encode('€')),
    bytes: 3,
    code: '€',
  })
  for (const more of ['', 1, null])
    assert.throws(
      () => use(more),
      /^Error: Plug-in "p": its second tool script/,
    )
  assert.throws(
    () => use('x'.repeat(3457)),
    /its second tool script is 3457 bytes; the most is 3456/,
  )
})

test('tool script: a second one is refused, naming both plug-ins', () => {
  const r = createRegistry()
  r.use(scripted('a', { name: 'first' }))
  const held = r.toolScript()
  assert.throws(
    () => r.use(scripted('b', { name: 'second', blocks: [blk('b')] })),
    /^Error: Plug-in "second":.*"first"/,
  )
  assert.equal(r.toolScript(), held)
  assert.deepEqual(r.plugins(), [{ name: 'first', version: 1 }])
  assert.deepEqual(r.blocks(), [])
})

test('refused_registers_nothing', () => {
  const r = createRegistry()
  r.use(plug({ name: 'q', blocks: [blk('b')] }))
  const state = () => [r.blocks(), r.plugins(), r.toolScript()]
  const before = state()
  assert.throws(
    () => r.use(scripted('', { blocks: [blk('c')] })),
    /^Error: Plug-in "p":/,
  )
  assert.deepEqual(state(), before)
  assert.throws(() => r.use(scripted('x', { blocks: [blk('b')] })), /"b"/)
  assert.deepEqual(state(), before)
})

test('tool script: the field and its code are read once, so what was checked is what is held', () => {
  const reads = { toolScript: 0, code: 0, table: 0 }
  const r = createRegistry()
  const p = plug({ runs: ['browser'], trust: 'in-page' })
  Object.defineProperty(p, 'toolScript', {
    get: () => {
      reads.toolScript++
      return {
        get code() {
          return reads.code++ ? 'x'.repeat(9000) : 'ok'
        },
        get table() {
          return reads.table++ ? 1 : 2
        },
      }
    },
  })
  r.use(p)
  assert.deepEqual(reads, { toolScript: 1, code: 1, table: 1 })
  assert.equal(r.toolScript()!.code, 'ok')
  assert.equal(r.toolScript()!.bytes, 2)
})

test('use reads the declaration once, so a changing getter cannot pass one check and be held as another', () => {
  const reads: Record<string, number> = {}
  const p = scripted('x', { islands: [] })
  const first = {
    name: 'ok',
    version: 1,
    api: [API_VERSION],
    runs: ['browser'],
    trust: 'in-page',
  }
  const later = { ...first, name: new String('held'), trust: 'framed' }
  for (const k of Object.keys(first) as (keyof typeof first)[])
    Object.defineProperty(p, k, {
      get: () => ((reads[k] = (reads[k] ?? 0) + 1) > 1 ? later : first)[k],
    })
  const r = createRegistry({ packages: [{ name: 'held' }] })
  r.use(p)
  assert.deepEqual(reads, { name: 1, version: 1, api: 1, runs: 1, trust: 1 })
  assert.equal(r.toolScript()!.plugin, 'ok')
  assert.deepEqual(r.plugins(), [{ name: 'ok', version: 1 }])
})

const kitColors = [
  { id: 'kit-border', name: 'Border', value: '#e5e5e5', darkValue: '#262626' },
] as const

test('a plug-in may declare namespaced colours and shadows', () => {
  const r = createRegistry()
  r.use(
    plug({
      name: 'k',
      styles: {
        namespace: 'kit',
        colors: [...kitColors],
        shadows: [
          {
            id: 'kit-sm',
            name: 'Small',
            value: [
              { x: 0, y: 1, blur: 2, spread: 0, color: '#00000010' },
              {
                x: 0,
                y: 0,
                blur: 0,
                spread: 1,
                color: { style: 'kit-border' },
              },
            ],
          },
        ],
      },
    }),
  )
  assert.deepEqual(
    r.styles().colors.map(c => c.id),
    ['kit-border'],
  )
  assert.deepEqual(
    r.styles().shadows.map(s => s.id),
    ['kit-sm'],
  )
  assert.deepEqual(createRegistry().styles(), { colors: [], shadows: [] })
})

test('an id outside the namespace is refused and nothing registers', () => {
  const r = createRegistry()
  assert.throws(
    () =>
      r.use(
        plug({
          name: 'k',
          blocks: [blk('k-b')],
          styles: {
            namespace: 'kit',
            colors: [{ id: 'border', name: 'B', value: '#000000' }],
          },
        }),
      ),
    /must start with "kit-"/,
  )
  assert.deepEqual(r.plugins(), [])
  assert.deepEqual(r.blocks(), [])
  assert.deepEqual(r.styles(), { colors: [], shadows: [] })
})

test('a bad namespace, a bad value or a shadow naming a colour of another plug-in is refused', () => {
  const use = (styles: unknown) =>
    createRegistry().use(plug({ name: 'k', styles: styles as never }))
  assert.throws(() => use({ namespace: 'Kit' }), /namespace must be/)
  assert.throws(() => use({ namespace: 'a'.repeat(17) }), /namespace must be/)
  assert.throws(() => use({ namespace: 'kit', extra: 1 }), /may hold only/)
  assert.throws(
    () =>
      use({
        namespace: 'kit',
        colors: [{ id: 'kit-a', name: 'A', value: 'red' }],
      }),
    /must be #rrggbb/,
  )
  assert.throws(
    () =>
      use({
        namespace: 'kit',
        shadows: [
          {
            id: 'kit-s',
            name: 'S',
            value: {
              x: 0,
              y: 1,
              blur: 2,
              spread: 0,
              color: { style: 'site-c' },
            },
          },
        ],
      }),
    /not allowed/,
  )
})

test('a second plug-in with the same namespace is refused', () => {
  const r = createRegistry()
  r.use(
    plug({ name: 'k', styles: { namespace: 'kit', colors: [...kitColors] } }),
  )
  assert.throws(
    () =>
      r.use(
        plug({
          name: 'j',
          styles: {
            namespace: 'kit',
            colors: [{ id: 'kit-x', name: 'X', value: '#000000' }],
          },
        }),
      ),
    /namespace "kit" is already used by k/,
  )
  assert.deepEqual(r.plugins(), [{ name: 'k', version: 1 }])
  assert.deepEqual(
    r.styles().colors.map(c => c.id),
    ['kit-border'],
  )
})

const slate = (more: Record<string, unknown> = {}) => ({
  ...LOOK,
  id: 'kit-slate',
  name: 'Slate',
  styles: {
    colors: [{ id: 'kit-border', value: '#e4e4e7', darkValue: '#27272a' }],
  },
  ...more,
})
const withLooks = (looks: unknown[], namespace: string | null = 'kit') =>
  plug({
    name: 'k',
    looks: looks as never,
    ...(namespace ? { styles: { namespace, colors: [...kitColors] } } : {}),
  })

test('a plug-in may ship looks; registry.looks() lists them in order, as copies', () => {
  const r = createRegistry()
  assert.deepEqual(r.looks(), [])
  r.use(withLooks([slate(), slate({ id: 'kit-stone', name: 'Stone' })]))
  assert.deepEqual(
    r.looks().map(l => [l.id, l.name]),
    [
      ['kit-slate', 'Slate'],
      ['kit-stone', 'Stone'],
    ],
  )
  r.looks()[0]!.name = 'Changed'
  assert.equal(r.looks()[0]!.name, 'Slate')
})

test('a look outside the plug-in namespace, a bad look, a repeated id or looks without a namespace are refused and nothing registers', () => {
  const refused = (looks: unknown[], re: RegExp, namespace?: string | null) => {
    const r = createRegistry()
    assert.throws(() => r.use(withLooks(looks, namespace)), re)
    assert.deepEqual(r.plugins(), [])
    assert.deepEqual(r.looks(), [])
    assert.deepEqual(r.styles(), { colors: [], shadows: [] })
  }
  refused([slate({ id: 'slate' })], /look id "slate" must start with "kit-"/)
  refused(
    [slate({ styles: { colors: [{ id: 'other-x', value: '#000000' }] } })],
    /look "kit-slate" sets "other-x", which is outside the namespace "kit-"/,
  )
  refused([slate({ brand: 'red' })], /look "kit-slate".*brand colour/)
  refused([slate({ family: 'Nope' })], /look "kit-slate".*family/)
  refused([slate(), slate()], /Duplicate look "kit-slate"/)
  refused([null], /look must be an object/)
  refused([slate()], /looks need styles with a namespace/, null)
})

test('B12: a look that is not plain data (a function, a symbol, a proxy or a throwing getter) is refused in a plug-in sentence, not a DOMException, and nothing registers', () => {
  const thrower = slate()
  Object.defineProperty(thrower, 'name', {
    enumerable: true,
    get() {
      throw new Error('boom')
    },
  })
  for (const looks of [
    [slate({ fn() {} })],
    [slate({ tag: Symbol('x') })],
    new Proxy([slate()], {}),
    [thrower],
  ]) {
    const r = createRegistry()
    assert.throws(
      () => r.use(withLooks(looks as never)),
      (e: unknown) =>
        e instanceof Error &&
        e.constructor === Error &&
        /^Plug-in "k": its looks must be plain data: no functions, symbols, proxies or getters that throw\.$/.test(
          e.message,
        ),
    )
    assert.deepEqual(r.plugins(), [])
    assert.deepEqual(r.looks(), [])
  }
})

const allowing = (allow: unknown, blocks = ['kit.btn', 'kit.card']) =>
  plug({ name: 'k', blocks: blocks.map(blk), allow: allow as never })

test('a plug-in may allow named rules on its own blocks; the registry says which plug-in owns a block and what it allows', () => {
  const r = createRegistry()
  r.use(
    allowing([
      { rule: 'tap-target' },
      { rule: 'contrast', block: 'kit.card', part: 'desc' },
      { rule: 'overflow', block: 'kit.btn' },
    ]),
  )
  r.use(plug({ name: 'j', blocks: [blk('jet.btn')] }))
  assert.equal(r.pluginOf('kit.btn'), 'k')
  assert.equal(r.pluginOf('jet.btn'), 'j')
  assert.equal(r.pluginOf('nope'), undefined)
  assert.deepEqual(r.allowed('kit.btn'), [
    { rule: 'tap-target' },
    { rule: 'overflow', block: 'kit.btn' },
  ])
  assert.deepEqual(r.allowed('kit.card'), [
    { rule: 'tap-target' },
    { rule: 'contrast', block: 'kit.card', part: 'desc' },
  ])
  assert.deepEqual(r.allowed('jet.btn'), [])
  r.allowed('kit.btn').pop()
  assert.equal(r.allowed('kit.btn').length, 2)
})

test('a class-1 rule cannot be allowed', () => {
  const r = createRegistry()
  assert.throws(
    () => r.use(allowing([{ rule: 'invalid' }])),
    /Plug-in "k": allow "invalid" is a class 1 rule, which cannot be allowed\./,
  )
  assert.deepEqual(r.plugins(), [])
  assert.equal(r.pluginOf('kit.btn'), undefined)
  assert.deepEqual(r.blocks(), [])
})

test('an unknown rule, a block the plug-in does not have, a contrast allow without block and part, or a malformed entry is refused and nothing registers', () => {
  const refused = (allow: unknown, re: RegExp) => {
    const r = createRegistry()
    assert.throws(() => r.use(allowing(allow)), re)
    assert.deepEqual(r.plugins(), [])
    assert.deepEqual(r.blocks(), [])
    assert.deepEqual(r.allowed('kit.btn'), [])
  }
  refused(
    [{ rule: 'nope' }],
    /Plug-in "k": allow names the unknown rule "nope"\./,
  )
  refused(
    [{ rule: 'tap-target', block: 'other.btn' }],
    /Plug-in "k": allow names the block "other.btn", which it does not declare\./,
  )
  refused(
    [{ rule: 'contrast' }],
    /Plug-in "k": allow "contrast" must name a block and a part\./,
  )
  refused(
    [{ rule: 'contrast', block: 'kit.card' }],
    /allow "contrast" must name a block and a part/,
  )
  refused(
    [{ rule: 'contrast', part: 'desc' }],
    /allow "contrast" must name a block and a part/,
  )
  refused(
    [{ rule: 'tap-target', part: 'x' }],
    /allow "tap-target" names a part, which needs a block/,
  )
  refused('tap-target', /Plug-in "k": its allow must be a list\./)
  refused([null], /Plug-in "k": an allow entry must be an object\./)
  refused(
    [{ rule: 'tap-target', why: 'x' }],
    /an allow entry may hold only rule, block, part and floor/,
  )
  refused([{ rule: 'tap-target', block: 3 }], /block and part must be text/)
  refused(
    [{ rule: 'contrast', block: 'kit.btn', part: '' }],
    /allow "contrast" must name a block and a part/,
  )
  refused(
    [{ rule: 'contrast', block: 'kit.btn', part: '   ' }],
    /allow "contrast" must name a block and a part/,
  )
  refused(
    [{ rule: 'tap-target', block: 'kit.btn', part: '' }],
    /part must not be empty/,
  )
  const sparse = new Array(2)
  sparse[1] = { rule: 'tap-target' }
  refused(sparse, /Plug-in "k": an allow entry must be an object\./)
  refused(new Array(1), /Plug-in "k": an allow entry must be an object\./)
})

test('a tap-target allow takes a floor of 16 to 24 px, kept as written; any other floor is refused and nothing registers', () => {
  for (const floor of [16, 20, 24, 16.5, 23.9]) {
    const r = createRegistry()
    r.use(
      allowing([{ rule: 'tap-target', block: 'kit.btn', part: 'a', floor }]),
    )
    assert.deepEqual(r.allowed('kit.btn'), [
      { rule: 'tap-target', block: 'kit.btn', part: 'a', floor },
    ])
  }
  const r = createRegistry()
  r.use(allowing([{ rule: 'tap-target', floor: 20 }, { rule: 'tap-target' }]))
  assert.deepEqual(r.allowed('kit.card'), [
    { rule: 'tap-target', floor: 20 },
    { rule: 'tap-target' },
  ])
  const refused = (allow: unknown, re: RegExp) => {
    const q = createRegistry()
    assert.throws(() => q.use(allowing(allow)), re)
    assert.deepEqual(q.plugins(), [])
    assert.deepEqual(q.allowed('kit.btn'), [])
  }
  for (const floor of [15.9, 24.1, 0, -20, 44, '20', null, NaN, Infinity, [20]])
    refused(
      [{ rule: 'tap-target', floor }],
      /Plug-in "k": allow "tap-target" floor must be a number from 16 to 24 \(px\)\./,
    )
  refused(
    [{ rule: 'overflow', floor: 20 }],
    /Plug-in "k": allow "overflow" takes no floor; only "tap-target" does\./,
  )
  refused(
    [{ rule: 'contrast', block: 'kit.btn', part: 'x', floor: 20 }],
    /Plug-in "k": allow "contrast" takes no floor; only "tap-target" does\./,
  )
})

test('allow accepts $root as the part for contrast on a block root', () => {
  const r = createRegistry()
  r.use(allowing([{ rule: 'contrast', block: 'kit.btn', part: '$root' }]))
  assert.deepEqual(r.allowed('kit.btn'), [
    { rule: 'contrast', block: 'kit.btn', part: '$root' },
  ])
})

test('stageLooks enforces the full Look schema, declared plug-in style ids, and shadow colour refs', () => {
  const refused = (looks: unknown[], re: RegExp) => {
    const r = createRegistry()
    assert.throws(
      () =>
        r.use(
          plug({
            name: 'k',
            styles: {
              namespace: 'kit',
              colors: [...kitColors],
              shadows: [{ id: 'kit-sm', name: 'Sm', value: 'soft' }],
            },
            looks: looks as never,
          }),
        ),
      re,
    )
    assert.deepEqual(r.plugins(), [])
    assert.deepEqual(r.looks(), [])
    assert.deepEqual(r.styles(), { colors: [], shadows: [] })
  }
  refused([slate({ id: 'kit-' })], /look id "kit-"/)
  refused([slate({ id: 'kit-Bad' })], /look id "kit-Bad"/)
  refused([slate({ id: `kit-${'a'.repeat(30)}` })], /look id/)
  refused([slate({ name: '' })], /name/)
  refused([slate({ name: '   ' })], /name/)
  refused([slate({ name: 'a'.repeat(61) })], /name/)
  refused([slate({ name: 'Bad\nName' })], /name/)
  refused([slate({ headingFont: 'bad:font' })], /font/)
  refused([slate({ bodyFont: 'cat:nonexistent' })], /font/)
  refused([slate({ labelFont: 'cat:nonexistent' })], /labelFont/)
  refused([slate({ corners: -1 })], /corners/)
  refused([slate({ corners: 201 })], /corners/)
  refused([slate({ corners: NaN })], /corners/)
  refused([slate({ dark: 'dim' })], /dark scheme/)
  refused([slate({ custom: false })], /custom flag/)
  refused([slate({ extraField: 1 })], /field this version does not know/)
  refused(
    [
      slate({
        styles: { colors: [{ id: 'kit-undeclared', value: '#111111' }] },
      }),
    ],
    /kit-undeclared.*does not declare/,
  )
  refused(
    [slate({ styles: { shadows: [{ id: 'kit-undeclared', value: 'soft' }] } })],
    /kit-undeclared.*does not declare/,
  )
  refused(
    [
      slate({
        styles: {
          shadows: [
            {
              id: 'kit-sm',
              value: {
                x: 0,
                y: 1,
                blur: 2,
                spread: 0,
                color: { style: 'kit-missing' },
              },
            },
          ],
        },
      }),
    ],
    /colour style "kit-missing"/,
  )
})

test('registry.styles() returns a deep copy so mutating entries does not corrupt registry state', () => {
  const r = createRegistry()
  r.use(
    plug({
      name: 'k',
      styles: {
        namespace: 'kit',
        colors: [...kitColors],
        shadows: [
          {
            id: 'kit-sm',
            name: 'Small',
            value: { x: 0, y: 1, blur: 2, spread: 0, color: '#000000' },
          },
        ],
      },
    }),
  )
  const got = r.styles()
  got.colors[0]!.value = '#ffffff'
  ;(got.shadows[0]!.value as { blur: number }).blur = 99
  assert.equal(r.styles().colors[0]!.value, '#e5e5e5')
  assert.equal((r.styles().shadows[0]!.value as { blur: number }).blur, 2)
})

test('use reads p.blocks and p.sources once so changing getters cannot bypass validation or desync allow', () => {
  const reads = { blocks: 0, sources: 0 }
  const p = plug({
    name: 'k',
    allow: [{ rule: 'tap-target', block: 'b1' }],
  })
  Object.defineProperty(p, 'blocks', {
    get: () =>
      ++reads.blocks === 1
        ? [blk('b1')]
        : [{ ...blk('b2'), guide: 'x'.repeat(600) }],
  })
  Object.defineProperty(p, 'sources', {
    get: () =>
      ++reads.sources === 1 ? [src] : [{ ...src, name: 'bad', key: 'missing' }],
  })
  const r = createRegistry()
  r.use(p)
  assert.deepEqual(reads, { blocks: 1, sources: 1 })
  assert.deepEqual(
    r.blocks().map(x => x.id),
    ['b1'],
  )
  assert.deepEqual(
    r.sources().map(x => x.name),
    ['projects'],
  )
})
