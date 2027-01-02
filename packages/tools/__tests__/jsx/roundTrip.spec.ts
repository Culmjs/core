import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import {
  createRegistry,
  emptySite,
  KINDS,
  LAYER_NAMES,
  type Node,
} from '@culmjs/core'
import { checkStyle, PROPS } from '../../../core/src/style/decl.ts'
import { LOOK, STYLES } from '../../src/cli/blank.ts'
import { buildRequest } from '../../src/jsx/batch.ts'
import { diagnose } from '../../src/jsx/write.ts'
import { emit, STYLE_LISTS } from '../../src/jsx/tree.ts'

type Obj = Record<string, unknown>
const registry = createRegistry()
const site = (children: Node[]) => {
  const doc = { ...emptySite('S', LOOK), styles: STYLES }
  doc.pages[0]!.root.children = children
  return doc
}
const node = (
  id: string,
  kind: string,
  props: Obj = {},
  style?: Obj,
  children?: Node[],
) =>
  ({
    id,
    kind,
    slot: {},
    ...(Object.keys(props).length ? { props } : {}),
    ...(style ? { style } : {}),
    ...(children ? { children } : {}),
  }) as unknown as Node
const url = { url: 'https://a.example/' }

/** The settings a kind cannot be read without. */
const BARE: Record<string, Obj> = {
  icon: { name: 'star' },
  field: { name: 'email', label: 'E' },
}
/** Each kind, and each form of it that a prop switches on: what a plain block refuses, one of these may take. */
const FORMS: [string, string, Obj, Obj?][] = [
  ...Object.keys(KINDS)
    .filter(k => k !== 'instance')
    .map(k => [k, k, BARE[k] ?? {}] as [string, string, Obj]),
  ...['row', 'column', 'box'].flatMap(
    k =>
      [
        [`linked ${k}`, k, { link: url }],
        [`disabled ${k}`, k, { disabled: true }],
        [`dialog ${k}`, k, { layer: 'dialog' }],
        [`popover ${k}`, k, { layer: 'popover-auto' }],
      ] as [string, string, Obj][],
  ),
  ...['row', 'grid', 'list', 'free', 'form'].map(
    k =>
      [
        `scrolling ${k}`,
        k,
        BARE[k] ?? {},
        { base: { overflow: 'scroll-y' } },
      ] as [string, string, Obj, Obj],
  ),
  ['disabled text', 'text', { disabled: true }],
  ['disabled button', 'button', { label: 'B', disabled: true }],
  ['pressed button', 'button', { label: 'B', pressed: true }],
  ['linked icon', 'icon', { name: 'star', link: url, label: 'L' }],
  ['details', 'details', { summary: 'S', marker: 'plus' }],
  ...['checkbox', 'switch', 'radio', 'range', 'select'].flatMap(
    input =>
      [
        [`${input} field`, 'field', { key: 'k', label: 'L', input }],
        [
          `drawn ${input}`,
          'field',
          { key: 'k', label: 'L', input },
          { base: { appearance: 'none' } },
        ],
      ] as [string, string, Obj, Obj?][],
  ),
  [
    'file field',
    'field',
    { label: 'L', input: 'file', fileTypes: '.pdf,image/*', multiple: true },
  ],
  [
    'drawn file',
    'field',
    { label: 'L', input: 'file', icon: 'plus' },
    { base: { appearance: 'none' } },
  ],
]
/** Settings beta.10 added or widened, and the forms each takes. */
const SETTINGS: [string, Obj][] = [
  ['row', { keys: 'arrows' }],
  ['row', { tabs: 'list', disabled: true }],
  ['list', { keys: 'arrows' }],
  ['text', { runs: [{ text: 'a' }], disabled: true, dir: 'rtl' }],
  ['button', { label: 'B', current: true, link: { page: '/' } }],
  ['button', { label: 'B', pressed: true }],
  ['button', { label: 'B', type: 'submit' }],
  ['button', { label: 'X', opens: 'd', command: 'close' }],
  ['column', { layer: 'dialog', labelledBy: 't', closedBy: 'none' }],
  ['field', { key: 'k', label: 'L', input: 'switch', checked: true }],
  ['field', { key: 'k', label: 'L', input: 'range', value: 5, min: 0, max: 9 }],
  [
    'field',
    { key: 'k', label: 'L', input: 'text', value: 'a "b" <i>{x}</i>\n' },
  ],
  ['field', { name: 'message', label: 'L', rows: 2, value: '\na\n {`x`}' }],
  ['field', { key: 'k', label: 'L', disabled: true }],
  [
    'field',
    {
      key: 'k',
      label: 'L',
      input: 'select',
      icon: 'chevron-down',
      value: 'a',
      options: [{ value: 'a', label: 'A', group: 'G' }],
    },
  ],
  [
    'details',
    {
      summary: 'S',
      marker: 'none',
      summaryIcon: { name: 'star', size: 20, color: 'brand', turn: true },
    },
  ],
  ['shape', { geometry: { type: 'rect' }, fill: 'currentColor' }],
]
/** Forms a value can take beside its example, where a CSS reader may take one for another. */
const MORE: Record<string, unknown[]> = {
  outline: ['none', { color: 'brand', width: 2, offset: 2 }],
  maxWidth: ['none', { fillLess: 32 }],
  shadow: [[{ x: 0, y: 0, blur: 0, spread: 3, color: 'brand' }]],
  summary: [{ shadow: { x: 0, y: 0, blur: 0, spread: 3, color: 'brand' } }],
}

/** Every style of one key that validation accepts on the form. */
function styles(kind: string, props: Obj, from: Obj = {}) {
  const out: [string, Obj][] = []
  for (const layer of [...LAYER_NAMES, ...STYLE_LISTS])
    for (const [key, spec] of Object.entries(PROPS))
      for (const v of [spec.example, ...(MORE[key] ?? [])]) {
        const decl = { [key]: v }
        const style = {
          ...from,
          [layer]:
            layer === 'when'
              ? [{ state: 'tab', is: 'b', decl }]
              : layer === 'atWidth'
                ? [{ min: 300, decl }]
                : layer === 'has'
                  ? [{ before: 'text', decl }]
                  : { ...(from[layer] as Obj), ...decl },
        }
        const r = checkStyle(
          kind as never,
          style,
          STYLES,
          undefined,
          'link' in props,
        )
        if (!r.problems.length)
          out.push([`${layer}.${key} ${JSON.stringify(v)}`, r.style as Obj])
      }
  return out
}

const chunks = <T>(list: T[], n: number) =>
  Array.from({ length: Math.ceil(list.length / n) }, (_, i) =>
    list.slice(i * n, i * n + n),
  )
/** The page's blocks after a write of `input` to a page that holds `before`. */
function written(before: Node[], input: Obj, convert: boolean) {
  const b = buildRequest(
    site(before),
    registry,
    { page: 'home', ...input },
    { convert },
  )
  assert.ok(b.ok, JSON.stringify(!b.ok && b.problems.slice(0, 3)))
  const tree = structuredClone(before) as unknown as Obj[]
  for (const op of b.ops as Obj[]) {
    const n = tree.find(x => x.id === op.id)
    if (op.op === 'add') tree.push(op.node as Obj)
    else if (op.op === 'setProps')
      n!.props = { ...(n!.props as Obj), ...(op.props as Obj) }
    else if (op.op === 'setStyle')
      n!.style = { ...(n!.style as Obj), [op.layer as string]: op.decl }
  }
  return tree
}
/** A block as `update` takes it: its settings and layers beside its id. */
const change = (n: Node) => {
  const { base, ...rest } = (n.style ?? {}) as Obj
  return {
    id: n.id,
    ...(n.props ? { props: n.props } : {}),
    ...(base ? { style: base } : {}),
    ...rest,
  }
}
/** A write as each tool sends it: the source a page is written from, or changes to the bare blocks `bare`. */
const PATHS: [string, (nodes: Node[], bare: Node[]) => [Node[], Obj]][] = [
  ['jsx', ns => [[], { jsx: ns.map(n => emit(n, '', registry)).join('\n') }]],
  ['json', ns => [[], { json: ns }]],
  ['insert', ns => [[], { ops: ns.map(node => ({ op: 'insert', node })) }]],
  [
    'update',
    (ns, bare) => [
      bare,
      { ops: ns.map(n => ({ op: 'update', ...change(n) })) },
    ],
  ],
  ['patch', (ns, bare) => [bare, { patch: ns.map(change) }]],
]

for (const [path, input] of PATHS)
  for (const convert of [false, true])
    test(`${path}${convert ? ', compact' : ''}: every style and setting that validation accepts on a kind, or on a form a prop switches on, is written whole`, () => {
      const lost: string[] = []
      let n = 0
      // an operation on a block that exists takes none of the lists
      const lists = path !== 'update' && path !== 'patch'
      const go = (cases: [string, string, Obj, Obj?][]) => {
        for (const list of chunks(cases, 30)) {
          const nodes = list.map(([, kind, props, style], i) =>
            node(`n${i}`, kind, props, style),
          )
          const tree = written(
            ...input(
              nodes,
              list.map(([, kind], i) => node(`n${i}`, kind)),
            ),
            convert,
          )
          for (const [i, [name]] of list.entries()) {
            n++
            const got = tree.find(x => x.id === `n${i}`)
            const said = ({ props, style }: Obj) => ({ props, style })
            if (
              !isDeepStrictEqual(
                said(got ?? {}),
                said(nodes[i] as unknown as Obj),
              )
            )
              lost.push(`${name} -> ${JSON.stringify(said(got ?? {}))}`)
          }
        }
      }
      for (const [form, kind, props, from] of FORMS)
        go(
          styles(kind, props, from)
            .filter(([, s]) => lists || !STYLE_LISTS.some(l => l in s))
            .map(([name, s]) => [`${form} ${name}`, kind, props, s]),
        )
      go(
        SETTINGS.map(([kind, props]) => [
          `${kind} ${JSON.stringify(props)}`,
          kind,
          props,
        ]),
      )
      assert.ok(n > 5000, `${n} cases`)
      assert.deepEqual(lost, [])
    })

test('an outline in the focus layer of a block with no link is refused by validation, not dropped', () => {
  for (const kind of ['row', 'column', 'box']) {
    const source = {
      kind,
      id: 'x',
      style: { focus: { outline: { color: 'brand', width: 2 } } },
    }
    const b = buildRequest(site([]), registry, { page: 'home', json: source })
    assert.ok(b.ok, JSON.stringify(!b.ok && b.problems))
    const found = diagnose(b, site([]), registry)
    assert.ok(
      found.some(p => p.path === 'style.focus'),
      JSON.stringify(found),
    )
  }
})

test('a null outline in an update clears the outline of a linked block', () => {
  const outline = { color: 'brand', width: 2 }
  const tree = written(
    [node('x', 'row', { link: url }, { focus: { outline } })],
    { ops: [{ op: 'update', id: 'x', focus: { outline: null } }] },
    true,
  )
  assert.deepEqual(tree[0]!.style, { focus: { outline: null } })
})

test('words in another language are written from JSX and from HTML, and read back as the same marks', () => {
  const runs = [
    { text: 'He said ' },
    { text: 'سلام', lang: 'fa' },
    { text: ', ' },
    { text: 'bold', style: { weight: 700 }, lang: 'de' },
    { text: ' and ' },
    { text: 'a link', lang: 'en-GB', link: url },
  ]
  const jsx =
    'He said <span lang="fa">سلام</span>, <b lang="de">bold</b> and <a href="https://a.example/" lang="en-GB">a link</a>'
  for (const source of [
    { jsx: `<Text id="t" lang="en">${jsx}</Text>` },
    { html: `<p id="t" lang="en">${jsx}</p>` },
  ]) {
    const [t] = written([], { parent: 'root', ...source }, false)
    const n = t as unknown as Node
    assert.deepEqual((n.props as Obj).runs, runs, JSON.stringify(source))
    assert.equal((n.props as Obj).lang, 'en')
    assert.ok(emit(n).includes(jsx), emit(n))
  }
})

test('code among words is written from JSX and from HTML, and read back as the same marks', () => {
  const runs = [
    { text: 'Call ' },
    { text: 'doc.merge()', code: true },
    { text: ' or ' },
    { text: 'npm i', code: true, link: url },
    { text: ' now' },
  ]
  const words =
    'Call <code>doc.merge()</code> or <a href="https://a.example/"><code>npm i</code></a> now'
  for (const source of [
    { jsx: `<Text id="t">${words}</Text>` },
    { html: `<p id="t">${words}</p>` },
  ]) {
    const [t] = written([], { parent: 'root', ...source }, false)
    const n = t as unknown as Node
    assert.deepEqual((n.props as Obj).runs, runs, JSON.stringify(source))
    assert.ok(emit(n).includes(words), emit(n))
  }
})
