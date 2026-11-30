import assert from 'node:assert/strict'
import { test } from 'node:test'
import { toElements } from '../../src/compile/elements.ts'
import type { ElementCtx } from '../../src/compile/elementsBase.ts'
import { jsonText, writeHtml, type HtmlNode } from '../../src/compile/html.ts'
import { prepare } from '../../src/compile/page.ts'
import { lowerTools, toolMarks } from '../../src/compile/tools.ts'
import { toolPlans, type ToolPlan } from '../../src/validate/index.ts'
import type { Node } from '../../src/index.ts'
import { counter, island, registryWith } from '../islandKit.ts'
import { node, siteWith } from '../kit.ts'

const plan = (name: string, x: Partial<ToolPlan> = {}): ToolPlan => ({
  name,
  description: `Does ${name}.`,
  input: { type: 'object', properties: {} },
  class: 'page',
  node: name,
  kind: 'click',
  live: false,
  params: [],
  ...x,
})
const marked = (t?: string, tf?: string): HtmlNode => ({
  tag: 'div',
  attrs: { 'data-t': t, 'data-tf': tf },
})
const tree = (...children: HtmlNode[]): HtmlNode => ({ tag: 'div', children })
const read = (out: ReturnType<typeof lowerTools>) =>
  JSON.parse(out!.node.raw!.content) as Record<string, unknown>[]

const ctx = (extra: Partial<ElementCtx> = {}): ElementCtx => ({
  doc: { pages: [] } as ElementCtx['doc'],
  links: { page: s => s, file: s => s, form: () => '/_forms' },
  mode: 'live',
  classOf: new Map(),
  ...extra,
})
const kinded = (
  id: string,
  kind: Node['kind'],
  x: Partial<Node> = {},
): Node => ({ id, kind, name: id, slot: {}, ...x })
const drawn = (w: Node, plans: ToolPlan[], extra: Partial<ElementCtx> = {}) =>
  toElements(w, ctx({ ...toolMarks(plans), ...extra }))!

test('toolMarks maps a node to its tool names and its firing node to the names it fires', () => {
  const { tools, fires } = toolMarks([
    plan('a', { node: 'isl', kind: 'act' }),
    plan('b', { node: 'isl', kind: 'act' }),
    plan('c', { node: 'out', kind: 'trigger', fire: 'go' }),
  ])
  assert.deepEqual(
    [...tools],
    [
      ['isl', 'a b'],
      ['out', 'c'],
    ],
  )
  assert.deepEqual([...fires], [['go', 'c']])
})

test('the table holds every key of its kind, in order', () => {
  const input = {
    type: 'object' as const,
    properties: { q: { type: 'string' as const, description: 'Words' } },
  }
  const q = [{ name: 'q', by: 'key' as const, value: 'k1' }]
  const plans = [
    plan('click', { state: 'tab' }),
    plan('scroll'),
    plan('live', {
      kind: 'form',
      class: 'send',
      live: true,
      confirm: 'visitor',
      input,
      params: q,
    }),
    plan('posted', {
      kind: 'form',
      class: 'send',
      params: [{ name: 'email', by: 'name', value: 'email' }],
    }),
    plan('lazy', { kind: 'trigger', class: 'read', live: true, fire: 'go' }),
    plan('act', { kind: 'act', class: 'read' }),
  ]
  const out = lowerTools(
    tree(
      marked('click scroll live posted lazy act'),
      marked(undefined, 'lazy'),
    ),
    plans,
  )
  const empty = { type: 'object', properties: {} }
  const rest = (n: string, c: string, k: string) => ({
    n,
    d: `Does ${n}.`,
    i: empty,
    c,
    k,
  })
  const expected = [
    { ...rest('click', 'p', 'c'), s: 'tab' },
    rest('scroll', 'p', 'c'),
    { ...rest('live', 's', 'f'), i: input, w: 1, l: 1, p: { q: 'k1' } },
    { ...rest('posted', 's', 'f'), p: { email: 'email' } },
    { ...rest('lazy', 'r', 't'), l: 1 },
    rest('act', 'r', 'a'),
  ]
  assert.equal(out!.node.raw!.content, JSON.stringify(expected))
  assert.deepEqual(
    { ...out!.node, raw: out!.node.raw!.kind },
    {
      tag: 'script',
      attrs: { type: 'application/json', id: 'culm-tools' },
      raw: 'json',
    },
  )
})

test('how a parameter’s field is found: its key on a live form, its posted name on a static one', () => {
  const field = (id: string, props: Record<string, unknown>) =>
    kinded(id, 'field', { props: props as never })
  const doc = siteWith(
    [
      kinded('live', 'form', {
        tool: { name: 'save', description: 'Save.' },
        live: { source: 'read', load: 'submit', send: { q: { field: 'k1' } } },
        children: [field('a', { key: 'k1', name: 'email', label: 'Words' })],
      }),
      kinded('posted', 'form', {
        tool: { name: 'contact', description: 'Write to us.' },
        children: [field('b', { key: 'k2', label: 'Your name' })],
      }),
    ],
    {
      backends: [{ name: 'api', url: 'https://api.example.com' }],
      liveSources: [{ name: 'read', backend: 'api', path: '/r' }],
    },
  )
  const plans = toolPlans(doc, registryWith(counter()), 'home')
  const out = lowerTools(tree(marked('save contact')), plans)
  assert.deepEqual(
    read(out).map(e => [e.n, e.p]),
    [
      ['save', { q: 'k1' }],
      ['contact', { name: 'name' }],
    ],
  )
})

test('data-t lands on the outer element of a button, a form, a box, a list and an in-page island', () => {
  const kids = [node('row', 'column', [])]
  const cases: Node[] = [
    kinded('n', 'button', { props: { label: 'Go' } }),
    kinded('n', 'form', { children: [] }),
    kinded('n', 'box'),
    kinded('n', 'list', { children: kids }),
  ]
  for (const w of cases) {
    const e = drawn(w, [plan('t', { node: 'n' })])
    assert.equal(e.attrs!['data-t'], 't', w.kind)
    assert.equal(writeHtml(e).match(/data-t=/g)?.length, 1, w.kind)
  }
  const registry = registryWith(counter())
  const two = ['a', 'b'].map(n => plan(n, { node: 'chart', kind: 'act' }))
  const e = drawn(island('chart'), two, {
    islands: new Map(registry.islands().map(i => [i.name, i])),
  })
  assert.equal(e.attrs!['data-i'], 'counter')
  assert.equal(e.attrs!['data-t'], 'a b')
  assert.equal(writeHtml(e).match(/data-t=/g)?.length, 1)
})

test('data-tf is on the firing node', () => {
  const root = node('r', 'column', [
    node('out', 'column', []),
    kinded('go', 'button', { props: { label: 'Go' } }),
  ])
  const html = writeHtml(
    drawn(root, [plan('t', { node: 'out', fire: 'go', kind: 'trigger' })]),
  )
  assert.match(html, /<div data-t="t">/)
  assert.match(html, /<a data-tf="t">Go<\/a>/)
})

test('a plan whose element was not written is left out; none written gives undefined', () => {
  const plans = [
    plan('here'),
    plan('gone'),
    // a trigger-loaded tool needs both its element and the one that fires it
    plan('unfired', { kind: 'trigger', live: true, fire: 'go' }),
    plan('unloaded', { kind: 'trigger', live: true, fire: 'go' }),
  ]
  const root = tree(tree(marked('here unfired')), marked(undefined, 'unloaded'))
  assert.deepEqual(
    read(lowerTools(root, plans)).map(e => e.n),
    ['here'],
  )
  assert.equal(lowerTools(tree(marked('other')), plans), undefined)
  assert.equal(lowerTools(tree(), []), undefined)
})

test('table_cannot_break_out', () => {
  const label = '</script><script>x()</script> <!--   é'
  const input = {
    type: 'object' as const,
    properties: { q: { type: 'string' as const, description: label } },
  }
  const out = lowerTools(tree(marked('a')), [
    plan('a', { description: label, input }),
  ])!
  const html = writeHtml(tree(marked('a'), out.node))
  assert.equal(html.match(/<script/gi)?.length, 1)
  assert.equal(html.match(/<\/script/gi)?.length, 1)
  assert.ok(!html.includes('<!--'))
  const text = /<script [^>]*>(.*)<\/script>/s.exec(html)![1]!
  const [entry] = JSON.parse(text)
  assert.equal(entry.d, label)
  assert.equal(entry.i.properties.q.description, label)
})

test('bytes is the UTF-8 length of the JSON text as written', () => {
  const out = lowerTools(tree(marked('a')), [
    plan('a', { description: 'Café <b> — 東京' }),
  ])!
  const text = jsonText(out.node.raw!.content)
  assert.ok(writeHtml(out.node).includes(`>${text}</script>`))
  assert.equal(out.bytes, Buffer.byteLength(text, 'utf8'))
  assert.notEqual(out.bytes, Buffer.byteLength(out.node.raw!.content, 'utf8'))
})

test('component_part_id', () => {
  const registry = registryWith(counter())
  const part = kinded('part', 'button', {
    props: { label: 'Go' },
    tool: { name: 'go', description: 'Go.' },
    on: [{ on: 'click', do: { scrollTo: 'part' } }],
  })
  const doc = siteWith(
    [kinded('u1', 'instance' as Node['kind'], { component: 'card' })],
    {
      components: [
        {
          id: 'card',
          name: 'Card',
          root: node('root', 'column', [part]),
          props: [],
          variants: [],
        },
      ],
    },
  )
  const plans = toolPlans(doc, registry, 'home')
  assert.deepEqual(
    plans.map(p => p.node),
    ['u1.part'],
  )
  const p = prepare(doc, [doc.pages[0]!.root], {
    registry,
    links: { page: s => s, file: s => s },
  })
  const root = toElements(p.trees[0]!, ctx({ ...toolMarks(plans), ids: true }))!
  assert.match(
    writeHtml(root),
    /<button[^>]* data-id="u1\.part"[^>]* data-t="go"/,
  )
  assert.deepEqual(
    read(lowerTools(root, plans)).map(e => e.n),
    ['go'],
  )
})

test('with no marks given, an element is drawn as before', () => {
  const islands = new Map(
    registryWith(counter())
      .islands()
      .map(i => [i.name, i]),
  )
  const cell = kinded('c', 'table-cell')
  const root = node('r', 'column', [
    kinded('go', 'button', { props: { label: 'Go' } }),
    kinded('f', 'form', { children: [] }),
    island('chart'),
    kinded('l', 'list', { children: [node('row', 'column', [])] }),
    kinded('tb', 'table', {
      children: [kinded('tr', 'table-row', { children: [cell] })],
    }),
  ])
  const html = (extra: Partial<ElementCtx>) =>
    writeHtml(toElements(root, ctx({ islands, ...extra }))!)
  const before = html({})
  for (const tag of ['<a>', '<form', 'data-i="counter"', '<ul', '<table'])
    assert.ok(before.includes(tag), `${tag} in ${before}`)
  assert.ok(!/data-tf?=/.test(before))
  assert.equal(html(toolMarks([])), before)
})
