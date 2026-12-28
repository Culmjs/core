import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createRegistry,
  emptySite,
  find,
  plan,
  type Node,
  type SiteDocument,
} from '@culmjs/core'
import { LOOK } from '../../src/cli/blank.ts'
import { buildWrite } from '../../src/jsx/write.ts'
import { emit } from '../../src/jsx/tree.ts'

test('states={{ md, sm }} is the style.md and style.sm of the node, and emit writes it back the same way', () => {
  const doc = emptySite('S', LOOK)
  const registry = createRegistry()
  const b = buildWrite(doc, registry, {
    page: 'home',
    jsx: '<Row id="r" states={{ md: { gap: 12 }, sm: { gap: 6 } }}><Text id="t">Hi</Text></Row>',
  })
  assert.ok(b.ok, JSON.stringify(!b.ok && b.problems))
  assert.deepEqual(b.warnings, [])
  const node = b.ops.find(o => o.op === 'add')!.node as Node
  const style = node.style as Record<string, unknown>
  assert.deepEqual(style.md, { gap: 12 })
  assert.deepEqual(style.sm, { gap: 6 })
  const out = emit(node, '', registry)
  assert.match(out, /states=\{\{ md: \{ gap: 12 \}, sm: \{ gap: 6 \} \}\}/)
})

test('states={{ focusWithin }} is the style.focusWithin of a container, and emit writes it back the same way', () => {
  const doc = emptySite('S', LOOK)
  const registry = createRegistry()
  const b = buildWrite(doc, registry, {
    page: 'home',
    jsx: '<Column id="c" states={{ focusWithin: { borderColor: "brand" } }}><Text id="t">Hi</Text></Column>',
  })
  assert.ok(b.ok, JSON.stringify(!b.ok && b.problems))
  assert.deepEqual(b.warnings, [])
  const node = b.ops.find(o => o.op === 'add')!.node as Node
  assert.deepEqual((node.style as Record<string, unknown>).focusWithin, {
    borderColor: 'brand',
  })
  assert.match(
    emit(node, '', registry),
    /states=\{\{ focusWithin: \{ borderColor: "brand" \} \}\}/,
  )
})

test('print={{ }} and states={{ print }} are both the style.print of the node', () => {
  const registry = createRegistry()
  for (const jsx of [
    '<Text id="t" print={{ hidden: true }}>Hi</Text>',
    '<Text id="t" states={{ print: { hidden: true } }}>Hi</Text>',
  ]) {
    const b = buildWrite(emptySite('S', LOOK), registry, { page: 'home', jsx })
    assert.ok(b.ok, JSON.stringify(!b.ok && b.problems))
    const node = b.ops.find(o => o.op === 'add')!.node as Node
    assert.deepEqual(node.style!.print, { hidden: true })
    assert.match(emit(node, '', registry), /print: \{ hidden: true \}/)
  }
})

test('a when entry keeps its hover, dark and darkHover: written, emitted, and changed or cleared on a block that is on the page', () => {
  const registry = createRegistry()
  const doc = emptySite('S', LOOK)
  const jsx = (when: string) =>
    `<Box id="c" state={[{ name: "s", values: "on-off", initial: "off" }]} states={{ when: [${when}] }}><Text id="t">Hi</Text></Box>`
  const first = buildWrite(doc, registry, {
    page: 'home',
    jsx: jsx(
      '{ state: "s", is: "on", decl: { bg: "line" }, hover: { background: "muted" }, dark: { bg: "ink" }, darkHover: { bg: "brand" } }',
    ),
  })
  assert.ok(first.ok, JSON.stringify(!first.ok && first.problems))
  const node = first.ops.find(o => o.op === 'add')!.node as Node
  const entry = {
    state: 's',
    is: 'on',
    decl: { bg: 'line' },
    hover: { bg: 'muted' },
    dark: { bg: 'ink' },
    darkHover: { bg: 'brand' },
  }
  assert.deepEqual(node.style!.when, [entry])
  assert.match(
    emit(node, '', registry),
    /hover: \{ bg: "muted" \}, dark: \{ bg: "ink" \}, darkHover: \{ bg: "brand" \}/,
  )
  doc.pages[0]!.root.children = [node]
  const second = buildWrite(doc, registry, {
    page: 'home',
    target: 'c',
    jsx: jsx(
      '{ state: "s", is: "on", decl: { bg: "line" }, hover: { bg: "ink" } }',
    ),
  } as never)
  assert.ok(second.ok, JSON.stringify(!second.ok && second.problems))
  const at = (layer: string) => ({ when: { state: 's', is: 'on', layer } })
  assert.deepEqual(
    second.ops
      .filter(o => o.op === 'setStyle')
      .map(o => [o.layer, o.decl] as unknown),
    [
      [at('hover'), { bg: 'ink' }],
      [at('dark'), { bg: null }],
      [at('darkHover'), { bg: null }],
    ],
  )
})

test('a when entry keeps its props: written, emitted, changed and removed', () => {
  const registry = createRegistry()
  const doc = emptySite('S', LOOK)
  const write = (on: SiteDocument, entry: string) => {
    const b = buildWrite(on, registry, {
      page: 'home',
      jsx: `<Column id="c" state={[{ name: "s", values: "on-off", initial: "off" }]}><Text id="t" states={{ when: [${entry}] }}>£12</Text></Column>`,
    })
    assert.ok(b.ok, JSON.stringify(!b.ok && b.problems))
    const r = plan(on, registry, {
      site: 's',
      baseRevision: 0,
      key: 'k',
      ops: b.ops as never[],
    })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return r.doc
  }
  const text = (d: SiteDocument) => find(d.pages[0]!.root, 't')!
  const first = write(
    doc,
    '{ state: "s", is: "on", props: { runs: [{ text: "£120" }] } }',
  )
  assert.deepEqual(text(first).style!.when![0]!.props, {
    runs: [{ text: '£120' }],
  })
  assert.match(
    emit(text(first), '', registry),
    /props: \{ runs: \[\{ text: "£120" \}\] \}/,
  )
  const second = write(
    first,
    '{ state: "s", is: "on", decl: { color: "brand" }, props: { runs: [{ text: "£99" }] } }',
  )
  assert.deepEqual(text(second).style!.when![0], {
    state: 's',
    is: 'on',
    decl: { color: 'brand' },
    props: { runs: [{ text: '£99' }] },
  })
  const third = write(
    second,
    '{ state: "s", is: "on", decl: { color: "ink" } }',
  )
  assert.deepEqual(text(third).style!.when, [
    { state: 's', is: 'on', decl: { color: 'ink' } },
  ])
})

test('states={{ expanded }} is the style.expanded of a button that opens a layer, and emit writes it back the same way', () => {
  const registry = createRegistry()
  const b = buildWrite(emptySite('S', LOOK), registry, {
    page: 'home',
    jsx: '<Column id="c"><Button id="b" opens="p" command="toggle-popover" states={{ expanded: { bg: "muted" } }}>Open</Button><Column id="p" layer="popover-auto"><Text id="t">Hi</Text></Column></Column>',
  })
  assert.ok(b.ok, JSON.stringify(!b.ok && b.problems))
  const node = b.ops.find(o => o.op === 'add')!.node as Node
  assert.deepEqual(
    (node.children![0]!.style as Record<string, unknown>).expanded,
    {
      bg: 'muted',
    },
  )
  assert.match(
    emit(node, '', registry),
    /states=\{\{ expanded: \{ bg: "muted" \} \}\}/,
  )
})

/** Ways to write one block: from JSX or JSON, onto the block or as the page that holds it. */
const WAYS = (['jsx', 'json'] as const).flatMap(source =>
  [true, false].map(target => ({ source, target })),
)
const STATES = [
  { name: 's', values: ['a', 'b', 'c'], initial: 'a' },
  { name: 'r', values: ['a', 'b', 'c'], initial: 'a' },
]
type Entry = Record<string, unknown>
/** Writes the box `c` with `when` as its entries: the document after it, or what the write was refused with. */
function writeWhen(
  doc: SiteDocument,
  when: Entry[],
  way: { source: 'jsx' | 'json'; target: boolean },
): { doc: SiteDocument } | { said: string } {
  const registry = createRegistry()
  const text = { kind: 'text', id: 't', props: { level: 'p' }, text: 'Hi' }
  const b = buildWrite(doc, registry, {
    page: 'home',
    ...(way.target ? { target: 'c' } : {}),
    ...(way.source === 'jsx'
      ? {
          jsx: `<Box id="c" state={${JSON.stringify(STATES)}} states={{ when: ${JSON.stringify(when)} }}><Text id="t">Hi</Text></Box>`,
        }
      : {
          json: [
            {
              kind: 'box',
              id: 'c',
              state: STATES,
              style: { when },
              children: [text],
            },
          ],
        }),
  } as never)
  if (!b.ok) return { said: b.problems.map(p => p.message).join(' ') }
  // what the server refuses a write with, beside the operations it made
  if (b.errors.length) return { said: b.errors.map(e => e.message).join(' ') }
  if (!b.ops.length) return { doc }
  const r = plan(doc, registry, {
    site: 's',
    baseRevision: 0,
    key: 'k',
    ops: b.ops as never[],
  })
  return r.ok ? { doc: r.doc } : { said: JSON.stringify(r.problems) }
}
/** The page that holds the box, as a first write adds it. */
function pageWith(when: Entry[]): SiteDocument {
  const r = writeWhen(emptySite('S', LOOK), when, {
    source: 'json',
    target: false,
  })
  assert.ok('doc' in r, JSON.stringify(r))
  return r.doc
}
const whenOf = (r: ReturnType<typeof writeWhen>) =>
  'doc' in r ? (find(r.doc.pages[0]!.root, 'c')!.style?.when ?? []) : r.said
/** A small seeded source, so a failure can be run again. */
const source = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

test('a write onto a block that is on the page stores its when entries as they are written: new values, another order, entries added before others and taken away', () => {
  const rnd = source(1)
  const PARTS = ['decl', 'hover', 'dark', 'darkHover']
  const BG = ['ink', 'line', 'muted', 'brand']
  const any = <T>(list: T[]) => list[Math.floor(rnd() * list.length)]!
  const keys = ['s', 'r'].flatMap(state =>
    ['a', 'b', 'c'].map(is => ({ state, is })),
  )
  /** Up to four entries in any order, each for a state and value of its own, with one part or more that sets something. */
  const entries = () =>
    keys
      .map(k => ({ k, at: rnd() }))
      .sort((a, b) => a.at - b.at)
      .slice(0, 1 + Math.floor(rnd() * 4))
      .map(({ k }) => {
        const e: Entry = { ...k, decl: {} }
        const sure = any(PARTS)
        for (const part of PARTS)
          if (part === sure || rnd() < 0.3) e[part] = { bg: any(BG) }
        return e
      })
  for (let i = 0; i < 200; i++) {
    const from = entries()
    // half are the same entries in another order, or with one more among them
    const to =
      rnd() < 0.5
        ? entries()
        : [...from, ...(rnd() < 0.5 ? entries().slice(0, 1) : [])]
            .filter(
              (x, n, all) =>
                all.findIndex(y => y.state === x.state && y.is === x.is) === n,
            )
            .map(x => ({ x, at: rnd() }))
            .sort((a, b) => a.at - b.at)
            .map(({ x }) => x)
    const first = pageWith(from)
    for (const way of WAYS)
      assert.deepEqual(
        whenOf(writeWhen(first, to, way)),
        to,
        JSON.stringify({ i, way, from }),
      )
  }
})

test('two when entries of one state and value: an unchanged write leaves them, one that changes the list is refused, and one that names each once is stored', () => {
  const e = (is: string, decl: object, more: object = {}): Entry => ({
    state: 's',
    is,
    decl,
    ...more,
  })
  const twice = [
    e('a', { bg: 'ink' }),
    e('b', { bg: 'line' }),
    e('a', { color: 'bg' }, { dark: { bg: 'muted' } }),
  ]
  const doc = pageWith(twice)
  for (const way of WAYS) {
    const say = JSON.stringify(way)
    assert.deepEqual(whenOf(writeWhen(doc, twice, way)), twice, say)
    assert.equal(
      whenOf(writeWhen(doc, [...twice.slice(0, 2), e('a', { bg: 'bg' })], way)),
      'when names the state "s" being "a" twice: write one entry for each state and value.',
      say,
    )
    for (const once of [
      [e('a', { bg: 'bg' }), e('b', { bg: 'line' })],
      [e('b', { bg: 'line' }), e('a', { color: 'bg' })],
      [e('b', { bg: 'line' })],
      [e('c', { bg: 'ink' })],
    ])
      assert.deepEqual(whenOf(writeWhen(doc, once, way)), once, say)
    // a list that had no pair gets none by a write either
    assert.match(
      whenOf(
        writeWhen(pageWith([e('b', { bg: 'ink' })]), twice, way),
      ) as string,
      /twice/,
      say,
    )
  }
})

test('an unchanged write leaves atWidth and has as they are, two entries of one width or kind included, and a changed order is written', () => {
  const registry = createRegistry()
  const lists = {
    atWidth: [
      { min: 400, decl: { bg: 'ink' } },
      { min: 400, decl: { color: 'bg' } },
    ],
    has: [
      { child: 'text', decl: { bg: 'ink' } },
      { child: 'text', decl: { color: 'bg' } },
    ],
  }
  const box = (l: typeof lists) => [
    {
      kind: 'box',
      id: 'q',
      style: { base: { queryWidth: true } },
      children: [
        {
          kind: 'box',
          id: 'c',
          style: l,
          children: [{ kind: 'text', id: 't', text: 'Hi' }],
        },
      ],
    },
  ]
  const doc = emptySite('S', LOOK)
  const first = buildWrite(doc, registry, {
    page: 'home',
    json: box(lists),
  } as never)
  assert.ok(first.ok, JSON.stringify(!first.ok && first.problems))
  const r = plan(doc, registry, {
    site: 's',
    baseRevision: 0,
    key: 'k',
    ops: first.ops as never[],
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const again = buildWrite(r.doc, registry, {
    page: 'home',
    json: box(lists),
  } as never)
  assert.ok(again.ok)
  assert.deepEqual(again.errors, [])
  assert.deepEqual(
    again.ops.filter(o => o.op === 'setStyle'),
    [],
  )
  for (const k of ['atWidth', 'has'] as const) {
    const b = buildWrite(r.doc, registry, {
      page: 'home',
      json: box({ ...lists, [k]: lists[k].toReversed() }),
    } as never)
    assert.ok(b.ok)
    assert.deepEqual(b.errors, [])
    assert.deepEqual(
      b.ops.filter(o => o.op === 'setStyle').map(o => [o.id, o.layer, o.list]),
      [['c', k, lists[k].toReversed()]],
    )
  }
})
