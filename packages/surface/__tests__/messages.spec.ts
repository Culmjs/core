// Task 8.4 on surfaces: a refusal names the key, where it is and what to write, and never sends the writer to a second refusal.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KINDS, LOOK_FAMILIES, validateSite } from '@culmjs/core'
import type { Problem, SurfaceProfile } from '@culmjs/core'
import { LOOK } from '../../core/__tests__/kit.ts'
import { createSurface as clientSurface } from '../src/client.ts'
import { describeSurface } from '../src/index.ts'
import { make, P, registry } from './kit.ts'

type Node = Record<string, unknown>
const T = (id: string, more: object = {}): Node => ({
  id,
  kind: 'text',
  props: { runs: [{ text: id }] },
  ...more,
})
/** What a surface says of a node added to an empty page. */
const add = (node: Node, profile: Partial<SurfaceProfile> = {}): Problem[] => {
  const r = make({ profile: { ...P, ...profile } }).apply([
    { op: 'add', parent: 'homeroot', index: 0, node } as never,
  ])
  return r.ok ? [] : r.problems
}
const lines = (source: string, more: Parameters<typeof make>[0] = {}) => {
  const surface = make(more)
  const s = surface.stream({ spelling: 'outline' })
  const all = [...s.write(source).lines, ...s.close().lines]
  return {
    document: JSON.stringify(surface.state().document),
    problems: all.flatMap(l => (l.ok ? [] : l.problems)),
    ok: all.every(l => l.ok),
  }
}
const said = (p: Problem[]) => p.map(x => x.message).join('\n')
const fresh = (profile: Partial<SurfaceProfile>, look = LOOK) =>
  clientSurface({ registry: registry(), profile: { ...P, ...profile }, look })

test('an unknown kind and a kind outside the profile list the kinds of the profile, and never one a surface always refuses', () => {
  const kinds = ['column', 'text', 'embed', 'island']
  for (const kind of ['chart', 'menu']) {
    const p = add({ id: 'x', kind }, { kinds }).filter(x => x.path === 'kind')
    assert.ok(p.length)
    for (const x of p) assert.deepEqual(x.allowed, ['column', 'text'], kind)
  }
  // a kind that does not exist is refused as one, before its text
  const line = lines('chart.flow type=bar Jul\n').problems
  assert.ok(line.some(x => x.code === 'UNKNOWN_KIND' && x.allowed?.length))
  assert.doesNotMatch(said(line), /takes no text/)
})

test('a text on a kind that takes none says where the words go, and that line passes', () => {
  assert.match(
    said(lines('column.a Hello\n').problems),
    /a column takes no text: write the words on a line of their own below it, one space deeper/,
  )
  assert.ok(lines('column.a\n Hello\n').ok)
  assert.match(said(lines('divider Hello\n').problems), /remove the words/)
})

test('indents say one space a level, and a tab is named', () => {
  assert.match(
    said(lines('column.a\n  text Hi\n').problems),
    /indented by 2 spaces, and the most here is 1: write one space for each level/,
  )
  assert.match(said(lines(' text Hi\n').problems), /starts with no space/)
  const tab = lines('column.a\n\ttext Hi\n\ttext Ho\nBye\n')
  assert.equal(tab.problems.length, 1)
  assert.match(said(tab.problems), /not tabs/)
  assert.doesNotMatch(tab.document, /"a"/)
})

test('text without quotes is told of the quotes', () => {
  const p = lines('text invoice overdue\n').problems
  assert.match(p[0]!.message, /goes in "quotes"/)
  assert.equal(
    p.filter(x => /goes in "quotes"/.test(x.message)).length,
    1,
    'said once',
  )
})

test('text may start with any currency sign', () => {
  for (const words of ['£1,240.50 overdue', '€12', '¥900', '$5']) {
    const r = lines(`column.a\n text ${words}\n ${words}\n${words}\n`)
    assert.ok(r.ok, said(r.problems))
    assert.equal(r.document.split(words).length, 4, words)
  }
  // a $key= is still a node field
  assert.match(lines('text $name=Sum Hi\n').document, /"name":"Sum"/)
})

test('a bare style after | says to write =true, and any other word is told of the quotes', () => {
  const p = said(lines('row.a | wrap\n').problems)
  assert.match(p, /write wrap=true/)
  assert.doesNotMatch(p, /quotes/)
  assert.ok(lines('row.a | wrap=true\n').ok)
  assert.match(said(lines('row.a | gap=4 total\n').problems), /quotes/)
})

test('a CSS name says the style it stands for, only when the kind takes it', () => {
  const style = (kind: string, decl: object) =>
    said(add({ id: 'x', kind, style: { base: decl } }))
  assert.match(style('column', { background: 'brand' }), /write bg/)
  assert.match(style('row', { justifyContent: 'center' }), /write justify/)
  assert.match(style('text', { fontSize: 14 }), /write size/)
  assert.doesNotMatch(style('text', { justifyContent: 'center' }), /write/)
  assert.match(style('text', { grow: 1 }), /"slot":\{"grow":1\}/)
  assert.match(
    said(add({ id: 'x', kind: 'column', props: { padding: 8 } })),
    /"padding" is a style: write it in style\.base\./,
  )
})

test('a wrong field names the field and the fields there are', () => {
  const list = (run: object, more: object = {}) =>
    add({
      id: 'l',
      kind: 'list',
      repeat: { source: 'tasks' },
      children: [
        {
          id: 'b',
          kind: 'box',
          children: [
            { id: 't', kind: 'text', props: { runs: [run] }, ...more },
          ],
        },
      ],
    })
  const field = (f: string) => ({ from: 'item', field: f })
  assert.match(
    said(list({ text: '', bind: field('titel') })),
    /"titel".*id, title/,
  )
  assert.match(
    said(list({ text: '' }, { showIf: field('done') })),
    /"done".*id, title/,
  )
  assert.match(
    said(list({ text: 'x' }, { bind: { runs: field('title') } })),
    /"bind": \{ "from": "item", "field": "<field>" \}/,
  )
  // the fix it names passes
  assert.deepEqual(list({ text: '', bind: field('title') }), [])
  assert.match(
    said(
      add({
        id: 'x',
        kind: 'text',
        props: { runs: [{ text: '', bind: field('title') }] },
      }),
    ),
    /no row here/,
  )
})

test('a wrong shape says the keys and the bounds of its type', () => {
  const shape = (geometry: object, marks?: unknown[]) =>
    said(add({ id: 's', kind: 'shape', props: { geometry, marks } }))
  assert.match(
    shape({ type: 'chart', chart: 'pie', series: [{ values: [1] }] }),
    /"donut"/,
  )
  assert.match(
    shape({ type: 'scene' }, [{ wave: { amp: 5, freq: 1, phase: 200 } }]),
    /phase\? -100 to 100/,
  )
})

test('an index says how many children there are, and an id what an id is', () => {
  const s = make()
  const at = (index: number, id = 'x') => {
    const r = s.apply([
      { op: 'add', parent: 'homeroot', index, node: T(id) } as never,
    ])
    return r.ok ? '' : said(r.problems)
  }
  assert.equal(at(0, 'a'), '')
  assert.match(at(7), /from 0 to 1/)
  assert.match(
    at(0, 'it-eggs'),
    /"it-eggs".*1 to 20 lower-case letters or digits/,
  )
  assert.ok(at(0, 'a-'.repeat(5000)).length < 200)
})

test('a list that cannot hold a text says what it holds, of the kinds the profile has', () => {
  const p = add(
    { id: 'l', kind: 'list', children: [T('t')] },
    { kinds: ['column', 'list', 'text', 'box'] },
  )
  assert.deepEqual(
    p.map(x => x.allowed),
    [['box', 'column']],
  )
  assert.match(said(p), /It holds "box", "column": put the text in a box\.$/)
  // a list needs none of the kinds left out, and no box where the profile has none
  const row = add(
    { id: 'l', kind: 'list', children: [T('t')] },
    { kinds: ['column', 'list', 'text'] },
  )
  assert.match(said(row), /It holds "column"\.$/)
})

test('the choices of a field and of a binding leave out what a surface refuses', () => {
  const field = (props: object) =>
    add({
      id: 'f',
      kind: 'form',
      children: [{ id: 'x', kind: 'field', props: { label: 'A', ...props } }],
    })
  const input = said(field({ input: 'nope' }))
  assert.match(input, /"text", "email", "search"/)
  assert.doesNotMatch(input, /password/)
  // each control a surface draws is taken with its bounds
  assert.deepEqual(field({ input: 'range', min: 1, max: 3, step: 1 }), [])
  const image = said(
    add({
      id: 'i',
      kind: 'image',
      props: { alt: '' },
      bind: { nope: { from: 'item', field: 'x' } },
    }),
  )
  assert.match(image, /This image binds "alt"/)
  assert.doesNotMatch(image, /"src"/)
})

test('beside a surface refusal, core gives no advice the surface refuses', () => {
  const button = (more: object) =>
    add({ id: 'x', kind: 'button', props: { label: 'A' }, ...more })
  const click = (act: object) => ({ on: [{ on: 'click', do: act }] })
  for (const p of [
    button(click({ open: 'y' })),
    button(click({ value: 'v', to: 1 })),
    button(click({ load: 's' })),
    button({ props: { label: 'A', openOn: 'hover' } }),
    button({ props: { label: 'A', opens: 'y' } }),
    add({
      id: 'x',
      kind: 'box',
      children: [],
      style: { base: { follow: { x: 1, y: 1 } } },
    }),
  ]) {
    assert.equal(p.length, 1, said(p))
    assert.match(p[0]!.rule!, /^surface\./)
  }
  // a fault the repair would not clear is still told
  assert.match(
    said(button({ on: [{ on: 'hover', do: { toggle: 'm' } }] })),
    /on or off state/,
  )
})

test('a name is told with its control and direction characters written out', () => {
  const odd = 'a\u0007\u202eb'
  for (const p of [
    add({ id: 'x', kind: 'column', props: { [odd]: 1 } }),
    add({ id: 'x', kind: 'column', style: { base: { [odd]: 1 } } }),
    add({ id: odd, kind: 'column' }),
    add({
      id: 'l',
      kind: 'list',
      repeat: { source: 'tasks' },
      children: [
        {
          id: 'x',
          kind: 'box',
          children: [
            T('t', {
              props: {
                runs: [{ text: '', bind: { from: 'item', field: odd } }],
              },
            }),
          ],
        },
      ],
    }),
  ]) {
    assert.match(said(p), /a\\u\{7\}\\u\{202e\}b/)
    assert.doesNotMatch(said(p), /[\u0007\u202e]/)
  }
  const look = fresh({}, { ...LOOK, family: odd })
  assert.ok(!look.ok && !/[\u0007\u202e]/.test(said(look.problems)))
})

test('fonts that cannot be copied are refused by name, and an entry that cannot be read is not', () => {
  const open = (fonts: unknown) =>
    clientSurface({
      registry: registry(),
      profile: P,
      look: LOOK,
      fonts: fonts as never,
    })
  const bad = open({ own: { family: () => 'x' } })
  assert.ok(!bad.ok)
  assert.equal(bad.problems[0]!.path, 'fonts')
  assert.match(bad.problems[0]!.message, /plain data/)
  assert.ok(open({ own: { family: 'a"}b{' } }).ok)
})

test('a node past the depth of the profile is named', () => {
  const deep = (left: number): Node =>
    left
      ? { id: `c${left}`, kind: 'column', children: [deep(left - 1)] }
      : T('leaf')
  const [p] = add(deep(8))
  assert.equal(p?.code, 'RESOURCE_LIMIT_EXCEEDED')
  assert.ok(p.nodeId)
  assert.match(p.message, new RegExp(`"${p.nodeId}"`))
})

test('every boundary refusal has a path and says what to do', () => {
  const click = (on: object) => ({
    id: 'x',
    kind: 'button',
    props: { label: 'A' },
    on: [on],
  })
  const cases: [Node, string, string][] = [
    [
      T('x', { motion: { effect: 'fade', trigger: 'enter' } }),
      'surface.motion',
      'motion',
    ],
    [{ id: 'x', kind: 'embed' }, 'surface.embed', 'kind'],
    [{ id: 'x', kind: 'island' }, 'surface.island', 'kind'],
    [{ id: 'x', kind: 'menu' }, 'surface.kind', 'kind'],
    [
      T('x', { style: { base: { height: { n: 50, unit: 'vh' } } } }),
      'surface.height',
      'style.base.height',
    ],
    [
      T('x', { style: { phone: { pin: 'top' } } }),
      'surface.overlay',
      'style.phone.pin',
    ],
    [
      { id: 'x', kind: 'box', props: { layer: 'dialog' } },
      'surface.overlay',
      'props.layer',
    ],
    [
      {
        id: 'x',
        kind: 'button',
        props: { label: 'A', command: 'show-modal', opens: 'y' },
      },
      'surface.overlay',
      'props.opens',
    ],
    [
      click({ on: 'hover', do: { set: 's', to: 'a' } }),
      'surface.trigger',
      'on.0.on',
    ],
    [
      click({ on: 'click', do: { open: 'y' } }),
      'surface.overlay',
      'on.0.do.open',
    ],
    [
      click({ on: 'click', do: { scheme: 'dark' } }),
      'surface.trigger',
      'on.0.do.scheme',
    ],
    [
      {
        id: 'x',
        kind: 'video',
        props: { assetId: 'v', muted: true, autoplay: true },
      },
      'surface.trigger',
      'props.autoplay',
    ],
    [
      { id: 'x', kind: 'row', props: { keys: 'arrows' } },
      'surface.trigger',
      'props.keys',
    ],
    [
      { id: 'x', kind: 'image', props: { src: '/a.png', alt: '' } },
      'surface.src',
      'props.src',
    ],
  ]
  for (const [node, rule, path] of cases) {
    const p = add(node).find(x => x.rule === rule)
    assert.ok(p, rule)
    assert.equal(p.path, path, rule)
    assert.equal(p.nodeId, 'x', rule)
    assert.match(p.message, /\. \S.*\.$/, `${rule}: ${p.message}`)
  }
  // two settings of one refusal are both named: removing one is not refused for the other
  assert.match(
    said(
      add({
        id: 'x',
        kind: 'button',
        props: { label: 'A', command: 'show-modal', opens: 'y' },
      }),
    ),
    /Remove opens and command\./,
  )
})

test('a setting of a layer is told to go, not to open a layer', () => {
  const cases: [Node, string][] = [
    [
      {
        id: 'x',
        kind: 'button',
        props: { label: 'A' },
        style: { expanded: { color: 'brand' } },
      },
      'style.expanded',
    ],
    [
      { id: 'x', kind: 'box', style: { base: { anchor: { side: 'top' } } } },
      'style.base.anchor',
    ],
    [
      { id: 'x', kind: 'box', style: { base: { backdrop: 'none' } } },
      'style.base.backdrop',
    ],
    [{ id: 'x', kind: 'box', props: { closedBy: 'any' } }, 'props.closedBy'],
  ]
  for (const [node, path] of cases) {
    const p = add(node)
    assert.deepEqual(
      p.map(x => [x.rule, x.path]),
      [['surface.overlay', path]],
    )
    assert.match(p[0]!.message, /^A surface opens no layer.* Remove \w+\.$/)
    assert.doesNotMatch(p[0]!.message, /dialog|popover/)
  }
})

test('what a layer leaves behind is named with it, so one repair is enough', () => {
  const bare = { id: 'd', kind: 'box', children: [] }
  const p = add({
    ...bare,
    props: { layer: 'dialog', closedBy: 'any' },
    style: { base: { backdrop: 'none' } },
  })
  assert.equal(p.length, 1)
  assert.match(
    p[0]!.message,
    /Remove layer and closedBy and style\.base\.backdrop\./,
  )
  assert.deepEqual(add(bare), [])
})

test('the units and the way out of a site that a surface refuses are not offered', () => {
  for (const decl of [{ minWidth: 92 }, { inset: 1 }, { move: 1 }]) {
    const m = said(add({ id: 'x', kind: 'column', style: { base: decl } }))
    assert.match(m, /"px"/)
    assert.doesNotMatch(m, /vh/)
  }
  assert.doesNotMatch(
    said(add(T('x', { showIf: { from: 'value', field: 'y' } }))),
    /site\./,
  )
  const heading = said(lines('# Hi | color=brand\n').problems)
  assert.match(heading, /write h1 in place of the #/)
  assert.ok(lines('h1 | color=brand Hi\n').ok)
})

test('what a refusal says to write is itself accepted', () => {
  const kids = (id: string, kind: string, more: object = {}, own = {}) => ({
    id,
    kind,
    ...more,
    children: [T('t', own)],
  })
  const url = 'https://example.com/a'
  const button = { id: 'b', kind: 'button', props: { label: 'A' } }
  const state = [{ name: 'm', values: 'on-off', initial: 'off' }]
  const form = (input: string) => ({
    id: 'f',
    kind: 'form',
    children: [{ id: 'x', kind: 'field', props: { label: 'A', input } }],
  })
  const fixes: Record<string, Node> = {
    'let a click toggle a state': {
      ...button,
      state,
      on: [{ on: 'click', do: { toggle: 'm' } }],
    },
    'a when layer on a state with hidden': kids(
      'x',
      'box',
      { state },
      { style: { when: [{ state: 'm', is: 'on', decl: { hidden: true } }] } },
    ),
    'a field of the row': {
      id: 'l',
      kind: 'list',
      repeat: { source: 'tasks' },
      children: [
        kids('x', 'box', {}, { showIf: { from: 'item', field: 'title' } }),
      ],
    },
    'link to its address': { ...button, props: { label: 'A', link: { url } } },
    'buttons with an action': {
      ...button,
      action: { name: 'pick', description: 'Pick it' },
    },
    'a text field': form('text'),
    'a number field': form('number'),
    'slot grow': kids('x', 'row', {}, { slot: { grow: 1 } }),
    'write size': T('x', { style: { base: { size: 12 } } }),
    'wrap=true': kids('x', 'row', { style: { base: { wrap: true } } }),
    vw: kids('x', 'column', {
      style: { base: { minWidth: { n: 50, unit: 'vw' } } },
    }),
  }
  const all = Object.entries(fixes).map(([k, node]) => [k, add(node)])
  assert.deepEqual(
    all.filter(([, p]) => p!.length),
    [],
  )
})

test('what a refusal says to write in the outline is accepted there', () => {
  const cases: [string, RegExp, string][] = [
    [
      'column.c padding=8\n text Hi\n',
      /write \| padding=<value>\./,
      'column.c | padding=8\n text Hi\n',
    ],
    ['text.t size=12 Hi\n', /write \| size=<value>\./, 'text.t | size=12 Hi\n'],
    [
      'row.a wrap\n text Hi\n',
      /write \| wrap=true\./,
      'row.a | wrap=true\n text Hi\n',
    ],
    [
      'row.a\n text.t | grow=1 Hi\n',
      /\$slot=\{"grow":1\}\./,
      'row.a\n text.t $slot={"grow":1} Hi\n',
    ],
    [
      'row.a\n text.t | basis=1 Hi\n',
      /\$slot=\{"basis":\{"n":100,"unit":"px"\}\}\./,
      'row.a\n text.t $slot={"basis":{"n":100,"unit":"px"}} Hi\n',
    ],
    [
      'column.a\nText\n~a padding=8\n',
      /write \*a padding=<value>\./,
      'column.a\n*a padding=8\n',
    ],
    [
      'list $repeat={"source":"tasks"}\n box\n  text $bind={"runs":{"from":"item","field":"title"}}\n',
      /runs=\[\{ "text": "", "bind": \{ "from": "item", "field": "<field>" \} \}\]/,
      'list $repeat={"source":"tasks"}\n box\n  text runs=[{ "text": "", "bind": { "from": "item", "field": "title" } }]\n',
    ],
  ]
  for (const [wrong, advice, right] of cases) {
    const told = said(lines(wrong).problems)
    assert.match(told, advice, wrong)
    assert.doesNotMatch(
      told,
      /write it in style\.base|"slot":|"props":|goes in "quotes"/,
      wrong,
    )
    const again = lines(right)
    assert.ok(again.ok, `${right}: ${said(again.problems)}`)
  }
  // the same advice for core JSON
  const basis = add({
    id: 'r',
    kind: 'row',
    children: [T('t', { style: { base: { basis: 1 } } })],
  })
  const slot = JSON.parse(`{${/"slot":.*\}/.exec(said(basis))![0]}}`) as object
  assert.deepEqual(add({ id: 'r', kind: 'row', children: [T('t', slot)] }), [])
})

test('a refusal stays small, however many places are wrong', () => {
  const on = (count: number) => ({
    id: 'b',
    kind: 'button',
    props: { label: 'A' },
    on: Array.from({ length: count }, () => ({
      on: 'hover',
      do: { open: 'x', clear: 'y' },
    })),
  })
  const p = add(on(5000))
  assert.ok(JSON.stringify(p).length < 40_000)
  for (const fault of [/other than a click/, /on values/, /opens or closes/])
    assert.equal(p.filter(x => fault.test(x.message)).length, 5, `${fault}`)
  // many places of one fault do not hide another fault of the same rule
  const style = { base: { appearAfter: 100, pin: 'top' } }
  const both = add({ ...on(6), style })
  for (const path of ['style.base.appearAfter', 'style.base.pin'])
    assert.ok(
      both.some(x => x.path === path),
      path,
    )
  assert.match(
    p.filter(x => x.rule === 'surface.overlay').at(-1)!.message,
    /The same is wrong in 4995 more places of this block\./,
  )
  assert.match(said(add(on(6))), /in 1 more place of this block\./)
  assert.doesNotMatch(said(add(on(2))), /more place/)
  // the answer as a whole, from core's own checks
  const props = Object.fromEntries(
    Array.from({ length: 5000 }, (_, i) => [`nope${i}`, 1]),
  )
  const all = add({ id: 'x', kind: 'column', props })
  assert.equal(all.length, 50)
  assert.match(all.at(-1)!.message, /\(4950 more problems are not listed\.\)$/)
  assert.ok(JSON.stringify(all).length < 40_000)
})

test('one problem stays small too, whichever field holds the long text', () => {
  const small = (r: object, name: string) =>
    assert.ok(JSON.stringify(r).length < 32_000, name)
  for (const long of ['x'.repeat(400_000), '\u0007'.repeat(100_000)]) {
    const s = make()
    const at = { parent: 'homeroot', index: 0 }
    const ops = [
      { op: 'setText', id: long, text: 'a' },
      { op: 'setProps', id: long, props: {} },
      { op: 'setStyle', id: 'homeroot', layer: long, decl: {} },
      { op: 'remove', id: long },
      { op: 'move', id: long, ...at },
      { op: 'add', parent: long, index: 0, node: T('t') },
      { op: 'add', ...at, node: { id: long, kind: 'text' } },
      { op: 'add', ...at, node: { id: 'x', kind: long } },
      { op: 'insertBlock', ...at, id: 'b', block: long, look: 'default' },
      { op: 'insertBlock', ...at, id: 'b', block: 'note', look: long },
      { op: 'setBlockSetting', id: long, key: 'a', value: 1 },
      { op: long },
    ]
    for (const op of ops) {
      const r = s.apply([op as never])
      assert.equal(r.ok, false, op.op.slice(0, 20))
      small(r, op.op.slice(0, 20))
      small(lines(`${JSON.stringify(op)}\n`).problems, 'a line of JSON')
    }
  }
})

test('a bare word is told =true only for a style that takes it, and of quotes where it may be text', () => {
  const told = (line: string) => said(lines(line).problems)
  for (const [line, style] of [
    ['column.c padding\n text Hi\n', 'padding'],
    ['text.t size matters\n', 'size'],
    ['row.a gap\n text Hi\n', 'gap'],
  ] as const) {
    assert.match(told(line), new RegExp(`write \\| ${style}=<value>\\.`))
    assert.doesNotMatch(told(line), /=true/)
    assert.match(told(line), /goes in "quotes"/)
  }
  assert.match(told('row.a wrap\n text Hi\n'), /write \| wrap=true\./)
  // a word core cuts is still known as the bare one
  assert.match(told(`text.t ${'w'.repeat(50)}\n`), /goes in "quotes"/)
})

test('the outline form is told on the last problem too, and only for core words', () => {
  const rows = Array.from({ length: 60 }, () => ' text | grow=1 Hi\n').join('')
  const p = lines(`row.a\n${rows}`).problems
  assert.match(p.at(-1)!.message, /more problems are not listed/)
  for (const x of p) assert.match(x.message, /\$slot=\{"grow":1\}\./)
  // a name that reads like core's advice is told as it was written
  const name = 'set style.base.evil.'
  assert.match(
    said(lines(`text.t $props={"${name}":1}\n`).problems) +
      said(lines(`text.t $style={"${name}":{}} Hi\n`).problems),
    /set style\.base\.evil/,
  )
})

test('a long name is cut wherever it is told', () => {
  const long = 'x'.repeat(20_000)
  for (const node of [
    { id: 'x', kind: 'column', props: { [long]: 1 } },
    { id: 'x', kind: 'column', style: { base: { [long]: 1 } } },
    { id: 'x', kind: 'column', style: { [long]: {} } },
  ]) {
    const p = add(node)
    assert.ok(p.length)
    // core's own answer, before the surface cuts it
    const doc = make().state().document
    doc.pages[0]!.root.children = [node as never]
    const core = validateSite(doc, registry(), P)
    for (const x of [...p, ...core])
      assert.ok(x.message.length + (x.path?.length ?? 0) < 300, x.path)
  }
})

test('the lists a refusal hands out are copies', () => {
  const empty = (p: Problem | undefined) => {
    const list = p!.allowed as string[]
    assert.ok(list.length)
    list.length = 0
  }
  const families = [...LOOK_FAMILIES]
  const r = fresh({}, { ...LOOK, family: 'x' })
  if (!r.ok) empty(r.problems[0])
  const doc = make().state().document
  const other = { ...doc, look: { ...doc.look, family: 'x' } }
  empty(validateSite(other, registry()).find(p => p.allowed))
  assert.deepEqual([...LOOK_FAMILIES], families)
  // core's own list of what a kind holds is frozen, so writing to it would throw
  doc.pages[0]!.root.children = [
    { id: 'l', kind: 'list', children: [T('t')] } as never,
  ]
  empty(validateSite(doc, registry()).find(p => p.path === 'kind'))
})

test('a form in a form is told to move out, with its other problems', () => {
  const form = (id: string, children: Node[], props = {}): Node => ({
    id,
    kind: 'form',
    props,
    children,
  })
  const direct = add(form('f', [form('g', [], { nope: 1 })]))
  assert.match(
    said(direct),
    /A form cannot hold a form\. .* Move it outside the form\./,
  )
  assert.match(said(direct), /"nope"/)
  assert.doesNotMatch(said(direct), /Put it inside/)
  const deep = add(
    form('f', [{ id: 'c', kind: 'column', children: [form('g', [])] }]),
  )
  assert.match(
    said(deep),
    /A form cannot be inside another form\. Move it outside the form\./,
  )
  // a kind none of them takes is not sent into them
  const row = add({
    id: 'l',
    kind: 'list',
    children: [{ id: 'r', kind: 'table-row', children: [] }],
  })
  assert.match(said(row), /It goes inside "table"\./)
  assert.doesNotMatch(said(row), /Put it inside/)
})

test('a wrong outer is told of outer, not to go into a list it is in', () => {
  const run = (outer: number) =>
    said(
      add({
        id: 'l',
        kind: 'list',
        repeat: { source: 'tasks' },
        children: [
          {
            id: 'x',
            kind: 'box',
            children: [
              T('t', {
                props: {
                  runs: [
                    { text: '', bind: { from: 'item', field: 'title', outer } },
                  ],
                },
              }),
            ],
          },
        ],
      }),
    )
  assert.match(run(3), /no row 3 levels out from here\. Remove "outer"\./)
  assert.equal(run(0), '')
})

test('a block outside the profile is refused with its place and the blocks there are', () => {
  const insert = (blocks: string[], block = 'note') => {
    const r = make({ profile: { ...P, blocks } }).apply([
      {
        op: 'insertBlock',
        parent: 'homeroot',
        index: 0,
        block,
        look: 'default',
        id: 'b',
      } as never,
    ])
    return (r.ok ? [] : r.problems)[0]
  }
  const p = insert(['other'])
  assert.equal(p?.path, 'origin.block')
  assert.match(p.message, /Use one of the allowed blocks\.$/)
  assert.deepEqual(p.allowed, ['other'])
  assert.match(insert([])!.message, /remove this node\.$/)
  // a block that does not exist is not answered with one the profile refuses
  assert.deepEqual(insert(['note'], 'nope')?.allowed, ['note'])
})

test('a node whose kind is refused is not told to complete that kind', () => {
  assert.deepEqual(
    add({ id: 'e', kind: 'embed', props: {} }).map(p => p.rule),
    ['surface.embed'],
  )
})

test('a label on a form is not called a style: that style is how a label looks', () => {
  assert.doesNotMatch(
    said(add({ id: 'f', kind: 'form', props: { label: 'A' }, children: [] })),
    /is a style/,
  )
})

test('apply fills in the one tree a surface has, as a stream does', () => {
  const s = make()
  const ops = [
    { op: 'add' as const, parent: 'homeroot', index: 0, node: T('t') as never },
    { op: 'setText' as const, id: 't', text: 'a' },
  ]
  const before = structuredClone(ops)
  const r = s.apply(ops)
  assert.ok(r.ok, JSON.stringify(r))
  assert.deepEqual(ops, before, "the caller's ops are not written to")
  const wrong = s.apply([
    { op: 'setText', tree: { page: 'about' }, id: 't', text: 'b' },
  ])
  assert.equal(wrong.ok, false)
})

test('a profile that names an unknown kind, or a table without its rows, is refused where it is', () => {
  const at = (kinds: string[]) => {
    const r = fresh({ kinds })
    const d = describeSurface(registry(), { ...P, kinds })
    const p = r.ok ? [] : r.problems
    assert.deepEqual(d.ok ? [] : d.problems, p)
    return p
  }
  const [bad] = at(['column', 'text', 'tabel'])
  assert.equal(bad?.path, 'profile.kinds.2')
  assert.match(bad.message, /"tabel"/)
  assert.ok(bad.allowed?.includes('table') && !bad.allowed.includes('embed'))
  assert.match(said(at(['column', 'table'])), /table-row and table-cell/)
  assert.match(said(at(['column', 'table', 'table-row'])), /table-cell/)
  assert.deepEqual(at(['column', 'table', 'table-row', 'table-cell']), [])
  // a list of every kind there is stays right
  assert.deepEqual(fresh({ kinds: Object.keys(KINDS) }).ok, true)
})

test('a look that is refused says the family and the contrast it needs', () => {
  const look = (more: object) => {
    const r = fresh({}, { ...LOOK, ...more } as typeof LOOK)
    return r.ok ? [] : r.problems
  }
  const near = look({ family: 'notebook' })
  assert.match(said(near), /Write "Notebook"\./)
  assert.ok(near[0]!.allowed?.includes('Minimal'))
  assert.ok(said(look({ family: 'x'.repeat(5000) })).length < 300)
  assert.match(
    said(look({ brand: '#e4412b', bg: '#fffaf0' })),
    /#e4412b on #fffaf0 is 3\.\d+ to 1, and it needs 4\.5/,
  )
  assert.match(said(look({ headingWeight: 950 })), /100 to 900/)
})
