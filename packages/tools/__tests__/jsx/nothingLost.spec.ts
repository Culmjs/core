import test from 'node:test'
import assert from 'node:assert/strict'
import { createRegistry, emptySite, type SiteDocument } from '@culmjs/core'
import { projectOps } from '@culmjs/core/internal/projection'
import { LOOK, STYLES } from '../../src/cli/blank.ts'
import {
  collectImageRequests,
  rewriteImageOps,
} from '../../src/image/generate.ts'
import { buildRequest } from '../../src/jsx/batch.ts'
import { buildWrite } from '../../src/jsx/write.ts'

type Obj = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
const registry = createRegistry()
const doc = { ...emptySite('Ada', LOOK), styles: STYLES } as SiteDocument
const write = (source: Obj, on = doc) =>
  buildWrite(on, registry, { page: 'home', ...source }, { convert: true })
const batch = (ops: Obj[], on = doc) =>
  buildRequest(on, registry, { page: 'home', ops }, { convert: true })
const added = (b: { ops: Obj[] }) =>
  b.ops.find(o => o.op === 'add')!.node as Obj

test('a style layer written beside style goes into its layer', () => {
  const layers = {
    focus: { radius: 4 },
    pressed: { opacity: 0.5 },
    darkHover: { bg: '#222222' },
    md: { radius: 2 },
    when: [{ state: 'tab', is: 'a', decl: { opacity: 0.5 } }],
  }
  const attrs = Object.entries(layers)
    .map(([k, v]) => `${k}={${JSON.stringify(v)}}`)
    .join(' ')
  const b = write({
    jsx: `<Column><Button label="Go" link="/" style={{ radius: 8 }} ${attrs} /></Column>`,
  })
  assert.ok(b.ok, JSON.stringify(!b.ok && b.problems))
  assert.deepEqual(b.errors, [])
  const button = (added(b).children as Obj[])[0]!
  for (const [k, v] of Object.entries(layers))
    assert.deepEqual(button.style[k], v, k)
  // a name that is a setting too: an object is the layer, anything else the setting
  const both = write({
    jsx: '<Form><Button label="Go" disabled={{ opacity: 0.5 }} /></Form>',
  })
  assert.ok(both.ok && !both.errors.length)
  const one = (added(both).children as Obj[])[0]!
  assert.deepEqual(one.style.disabled, { opacity: 0.5 })
  assert.equal(one.props.disabled, undefined)
})

test('a write that would lose something is refused, and names every key it would lose', () => {
  const b = write({
    jsx: '<Column bogus="x" style={{ willChange: "pointer", radius: "round", width: 50 }}><Text level="p" style={{ opacity: "half" }}>a</Text></Column>',
  })
  assert.ok(b.ok)
  const said = b.errors.map(p => p.message).join('\n')
  for (const k of ['bogus', 'willChange', 'radius', 'opacity'])
    assert.match(said, new RegExp(k), k)
  assert.equal(b.errors.length, 4, said)
  assert.doesNotMatch(said, /dropped/)
  assert.ok(b.errors.every(p => (p as Obj).jsx.path))
  // the same through an ordered write: an insert and an update
  const home = {
    ...doc,
    pages: [
      {
        ...doc.pages[0]!,
        root: {
          ...doc.pages[0]!.root,
          children: [
            {
              id: 'b',
              kind: 'button',
              name: 'B',
              slot: {},
              props: {
                label: 'B',
                link: { kind: 'url', href: 'https://a.example' },
              },
            },
          ],
        },
      },
    ],
  } as unknown as SiteDocument
  for (const op of [
    {
      op: 'insert',
      node: {
        kind: 'column',
        style: { willChange: 'pointer', zzz: 1 },
      },
    },
    {
      op: 'update',
      id: 'b',
      style: { willChange: 'pointer', zzz: 1 },
    },
  ]) {
    const r = batch([op], home)
    assert.ok(!r.ok, op.op)
    const text = JSON.stringify(r.problems)
    assert.ok(/willChange/.test(text) && /zzz/.test(text), text)
  }
})

test('CSS defaults that change nothing, and a pasted page, are still taken', () => {
  const b = write({
    jsx: '<Column style={{ shadow: "none", border: "none", width: "auto", maxWidth: "none" }}><Text level="p" style={{ lineHeight: "normal" }}>a</Text></Column>',
  })
  assert.ok(b.ok)
  assert.deepEqual(b.errors, [])
  const html = write({
    html: '<section style="transform:translateX(2001px)"><p>a</p></section>',
  })
  assert.ok(html.ok)
  assert.deepEqual(html.errors, [])
  assert.match(html.warnings.map(w => w.message).join(), /transform/)
})

test('new marks keep the view the scene is drawn in', () => {
  const site = {
    ...doc,
    pages: [
      {
        ...doc.pages[0]!,
        root: {
          ...doc.pages[0]!.root,
          children: [
            {
              id: 's',
              kind: 'shape',
              name: 'S',
              slot: {},
              props: {
                geometry: { type: 'scene', view: [300, 100] },
                marks: [{ rect: [0, 0, 10, 10] }],
              },
            },
          ],
        },
      },
    ],
  } as unknown as SiteDocument
  const r = batch(
    [{ op: 'update', id: 's', props: { marks: [{ rect: [5, 5, 10, 10] }] } }],
    site,
  )
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const done = projectOps(site, registry, {
    baseRevision: 0,
    key: 'k',
    ops: r.ops,
  } as never)
  assert.ok(done.ok, JSON.stringify(!done.ok && done.problems))
  const s = done.doc.pages[0]!.root.children![0] as Obj
  assert.deepEqual(s.props.geometry, { type: 'scene', view: [300, 100] })
  assert.deepEqual(s.props.marks[0].rect, [5, 5, 10, 10])
})

const pageOf = (jsx: string, on = doc) => {
  const b = write({ jsx }, on)
  assert.ok(b.ok && !b.errors.length, JSON.stringify(b))
  const r = projectOps(on, registry, {
    baseRevision: 0,
    key: 'k',
    ops: b.ops,
  } as never)
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return { doc: r.doc, root: r.doc.pages[0]!.root as Obj, warnings: b.warnings }
}

test('a block written as another kind keeps its id, and so do the blocks in it', () => {
  const kept = pageOf(
    '<Column id="abc"><Text id="in" level="h1">One</Text><Text id="out" level="p">Old</Text></Column><Button label="Go" href="#abc" />',
  )
  const moved = pageOf(
    '<Button label="Go" href="#abc" /><Grid id="abc" cols={2} style={{ gap: 8 }}><Text id="new" level="p">Two</Text><Text id="in" level="h1" slot={{ cols: 2 }}>One</Text></Grid>',
    kept.doc,
  )
  const grid = moved.root.children[1]
  assert.deepEqual(
    [grid.id, grid.kind, grid.style.base.gap],
    ['abc', 'grid', 8],
  )
  assert.deepEqual(
    grid.children.map((c: Obj) => [c.id, c.slot]),
    [
      ['new', { cols: 1, rows: 1 }],
      ['in', { cols: 2 }],
    ],
  )
  // a leaf holds nothing: what the write keeps moves out first, whatever it was in
  const boxed = pageOf(
    '<Column id="abc"><Row id="gone"><Text id="in" level="h1" slot={{ grow: 1 }}>One</Text></Row><Text id="old" level="p">Old</Text></Column><Button label="Go" href="#abc" />',
  )
  const leaf = pageOf(
    '<Row id="new"><Text id="in" level="h1" slot={{ grow: 1 }}>One</Text></Row><Image id="abc" src="/a.png" alt="" /><Button label="Go" href="#abc" />',
    boxed.doc,
  )
  assert.deepEqual(
    leaf.root.children.map((c: Obj) => [c.id, c.kind]).slice(0, 2),
    [
      ['new', 'row'],
      ['abc', 'image'],
    ],
  )
  const [inside, ...more] = leaf.root.children[0].children
  assert.deepEqual([inside.id, inside.slot.grow, more], ['in', 1, []])
  assert.doesNotMatch(leaf.warnings.map(w => w.message).join(), /is stored as/)
})

test('a block moved to another parent keeps the slot the write gives it', () => {
  const text =
    '<Text id="in" level="p" slot={{ grow: 1, align: "center" }}>One</Text>'
  const was = pageOf(`<Row id="a">${text}</Row><Row id="b" />`)
  const now = pageOf(`<Row id="a" /><Row id="b">${text}</Row>`, was.doc)
  assert.deepEqual(now.root.children[1].children[0].slot, {
    grow: 1,
    align: 'center',
  })
})

test('a kind changes once the block is released, and never loses a width rule in silence', () => {
  const on = pageOf('<Form id="fm" keep><Field id="fd" name="email" /></Form>')
  const form = (keep: string) =>
    write({ jsx: `<Column id="fm"${keep} />` }, on.doc)
  const run = (b: ReturnType<typeof write>) => {
    assert.ok(b.ok)
    return projectOps(on.doc, registry, {
      baseRevision: 0,
      key: 'k',
      ops: b.ops,
    } as never)
  }
  const no = run(form(''))
  assert.ok(!no.ok)
  assert.match(no.problems[0]!.message, /must stay in the site/)
  const wide = pageOf(
    '<Column style={{ queryWidth: true }}><Column id="w" states={{ atWidth: [{ min: 448, decl: { gap: 4 } }] }} /></Column>',
  )
  const row = write(
    { jsx: '<Column style={{ queryWidth: true }}><Row id="w" /></Column>' },
    wide.doc,
  )
  assert.ok(row.ok)
  assert.match(
    row.errors.map(e => e.message).join(),
    /^"w" has atWidth and this write leaves it out/,
  )
})

test('the ordered op replace puts another kind of block in the place of one', () => {
  const on = pageOf(
    '<Column id="c" gap={40}><Text id="t1" level="p">One</Text><Text id="t2" level="p">Two</Text></Column>',
  ).doc
  const run = (op: Obj) => {
    const b = batch([{ op: 'replace', ...op }], on)
    return {
      said: b.ok ? '' : b.problems.map(p => `${p.path}: ${p.message}`).join(),
      node: b.ok
        ? (() => {
            const r = projectOps(on, registry, {
              baseRevision: 0,
              key: 'k',
              ops: b.ops,
            } as never)
            assert.ok(r.ok, JSON.stringify(r))
            return r.doc.pages[0]!.root.children![0] as Obj
          })()
        : ({} as Obj),
    }
  }
  const row = run({ id: 'c', node: { kind: 'row', style: { gap: 8 } } }).node
  assert.deepEqual(
    [row.id, row.kind, row.style.base, row.children.map((c: Obj) => c.id)],
    ['c', 'row', { gap: 8 }, ['t1', 't2']],
  )
  const fresh = run({
    id: 'c',
    node: {
      kind: 'column',
      children: [
        { kind: 'text', id: 't1', text: 'New' },
        { kind: 'text', text: 'More words' },
      ],
    },
  }).node
  assert.deepEqual(
    fresh.children.map((c: Obj) => [c.id, c.props.runs[0].text]),
    [
      ['t1', 'New'],
      ['textmorewords', 'More words'],
    ],
  )
  const empty = run({
    id: 't1',
    node: { kind: 'button', label: 'Go', link: '/', children: [] },
  }).node
  assert.deepEqual(
    [empty.children[0].kind, empty.children[0].props.link],
    ['button', { page: '/' }],
  )
  const use = run({
    id: 'c',
    // a use has no style, but an empty list is how a write takes the old block's away
    node: { use: 'card', set: { words: 'Hi' }, children: [], atWidth: [] },
  }).node
  assert.deepEqual(
    [use.kind, use.component, use.set, use.children, use.name],
    ['instance', 'card', { words: 'Hi' }, [], 'Component'],
  )
  assert.match(
    run({ id: 'c', node: { kind: 'text', text: 'x' } }).said,
    /^ops\[0\]\.node\.children: A text cannot hold the 2 blocks in "c"\. Give "children": \[\] to drop them\.$/,
  )
  assert.match(run({ id: 'zz', node: { kind: 'row' } }).said, /No node "zz"/)
  assert.match(run({ id: 'c' }).said, /Replace takes the one block/)
  assert.match(
    run({ id: 'c', node: { kind: 'row', id: 'd' } }).said,
    /keeps its id "c"/,
  )
  // a picture asked for in a replacement is made as one in an insert is
  const b = batch(
    [
      {
        op: 'replace',
        id: 'c',
        node: { kind: 'image', generate: 'a boat', alt: 'x', children: [] },
      },
    ],
    on,
  )
  assert.ok(b.ok)
  assert.equal(collectImageRequests(b.ops).wants.size, 1)
})

test('a form that must stay says how to release it, and that way works', () => {
  const on = pageOf('<Form id="fm"><Field id="fd" name="email" /></Form>').doc
  const drop = { op: 'remove', tree: { page: 'home' }, id: 'fm' }
  const run = (ops: Obj[], d = on) =>
    projectOps(d, registry, { baseRevision: 0, key: 'k', ops } as never)
  const no = run([drop])
  assert.ok(!no.ok)
  assert.match(no.problems[0]!.message, /setRequired.*keep=\{false\}/)
  const free = pageOf(
    '<Form id="fm" keep={false}><Field id="fd" name="email" /></Form>',
    on,
  ).doc
  assert.ok(run([drop], free).ok)
})

/** The first node a write adds, with what it was refused and told. */
const one = (jsx: string, on = doc) => {
  const b = write({ jsx }, on)
  assert.ok(b.ok, JSON.stringify(!b.ok && b.problems))
  return {
    node: added(b),
    errors: b.errors.map(p => p.message).join(),
    warnings: b.warnings.map(p => p.message).join(),
  }
}

test('the parts of one layer add up, in either order, and a key given twice is refused', () => {
  for (const jsx of [
    '<Column gap={24} style={{ padding: 8 }} />',
    '<Column style={{ padding: 8 }} gap={24} />',
  ])
    assert.deepEqual(one(jsx).node.style.base, { gap: 24, padding: 8 }, jsx)
  assert.deepEqual(
    one(
      '<Button label="a" states={{ focus: { radius: 1 } }} focus={{ opacity: 0.5 }} />',
    ).node.style.focus,
    { radius: 1, opacity: 0.5 },
  )
  const twice = write({ jsx: '<Column gap={24} style={{ gap: 8 }} />' })
  assert.match(
    JSON.stringify(twice.ok ? twice.errors : twice.problems),
    /has style\.gap twice; give one/,
  )
})

test('a part of a CSS value Culm cannot read refuses the write', () => {
  for (const [style, said] of [
    ["border: '1px solid var(--brand)'", /var\(--brand\)/],
    ["border: '2px solid primary'", /primary/],
    ["border: '2px groove red'", /groove/],
    ["flex: '1 1 300px'", /width or minWidth/],
    ["flex: '0 0 200px'", /width or minWidth/],
    ["flexDirection: 'row-reverse'", /row-reverse/],
    ["shadow: '0 1px 2px red, 0 bogus'", /bogus/],
  ] as const)
    assert.match(one(`<Column style={{ ${style} }} />`).errors, said, style)
  assert.match(
    one("<Divider style={{ color: 'primary' }} />").errors,
    /not a colour/,
  )
  assert.match(
    one("<Text style={{ textDecoration: 'overline' }}>a</Text>").errors,
    /overline/,
  )
  assert.match(
    one(
      '<Shape geometry={{ type: "rect" }} fill="brand" style={{ bg: "red" }} />',
    ).errors,
    /give one/,
  )
  assert.match(
    one('<Column style={{ flex: 2 }} slot={{ grow: 1 }} />').errors,
    /give one/,
  )
})

test('CSS words Culm has under another name are carried over', () => {
  const text = one(
    "<Text style={{ textDecoration: 'line-through', fontStyle: 'oblique' }}>a</Text>",
  )
  assert.equal(text.errors, '')
  assert.deepEqual(text.node.style.base, { strike: true, italic: true })
  assert.equal(
    one("<Column style={{ border: 'thick solid red' }} />").node.style.base
      .border.width,
    5,
  )
  for (const [flex, grow] of [
    ["'none'", undefined],
    ['0', undefined],
    ["'auto'", 1],
    ["'2 1 0%'", 2],
  ] as const) {
    const r = one(`<Column style={{ flex: ${flex} }} />`)
    assert.equal(r.errors, '', flex)
    assert.equal(r.node.slot?.grow, grow, flex)
  }
  // `none` takes away what another layer, or the block before this write, has
  const none = one(
    "<Column style={{ border: { width: 2, color: 'ink' } }} phone={{ border: 'none', shadow: 'none' }} />",
  )
  assert.equal(none.errors, '')
  assert.equal(none.node.style.phone.border.width, 0)
  assert.equal(none.node.style.phone.shadow.color, '#00000000')
  // a field keeps the name it has and takes the type as its input
  for (const a of [
    'name="contact" type="email"',
    'type="email" name="contact"',
  ])
    assert.deepEqual(
      one(`<Form><Field ${a} label="C" /></Form>`).node.children[0].props,
      { name: 'contact', input: 'email', label: 'C' },
      a,
    )
})

test('a block with no id does not take one that a block further on gives', () => {
  const text = (id: string) => ({
    kind: 'text',
    id,
    name: id,
    props: { level: 'p', runs: [{ text: 'Hello' }] },
  })
  const home = {
    ...doc,
    pages: doc.pages.map((p, i) =>
      i ? p : { ...p, root: { ...p.root, children: [text('phello')] } },
    ),
  } as SiteDocument
  const b = write(
    {
      jsx: '<Text level="p">Hello</Text><Column id="phello" />',
    },
    home,
  )
  assert.ok(b.ok, JSON.stringify(!b.ok && b.problems))
  const ids = b.ops
    .filter(o => o.op === 'add' || o.op === 'replace')
    .map(o => [(o.node as Obj).kind, (o.node as Obj).id ?? o.id])
  assert.deepEqual(
    ids.find(i => i[0] === 'column'),
    ['column', 'phello'],
  )
  assert.doesNotMatch(JSON.stringify(b.warnings), /another block has that id/)
})

test('a block written as another kind is kept or released as the write says, and takes the slot it gives', () => {
  const held = pageOf('<Column id="a" keep slot={{ grow: 1 }} />').doc
  const at = (jsx: string, on = held) => pageOf(jsx, on).root.children[0]
  assert.ok(!at('<Row id="a" keep={false} />').required)
  const free = pageOf('<Column id="a" slot={{ grow: 1 }} />').doc
  assert.equal(at('<Row id="a" keep />', free).required, true)
  // no slot in the write is no slot, as for a block of the same kind
  assert.equal(at('<Row id="a" />', free).slot.grow, undefined)
  assert.equal(at('<Column id="a" />', free).slot.grow, undefined)
})

test('replace keeps what must stay in the block, and gives what stays the slot of its new parent', () => {
  const on = pageOf(
    '<Column id="c"><Text id="t" level="p" keep slot={{ grow: 1 }}>One</Text></Column>',
  ).doc
  const run = (node: Obj) => {
    const r = projectOps(on, registry, {
      baseRevision: 0,
      key: 'k',
      ops: [{ op: 'replace', tree: { page: 'home' }, id: 'c', node }],
    } as never)
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return (r.doc.pages[0]!.root as Obj).children[0].children[0]
  }
  const text = { id: 't', kind: 'text', props: { runs: [{ text: 'Two' }] } }
  assert.equal(run({ kind: 'row', children: [text] }).required, true)
  assert.equal(run({ kind: 'row' }).slot.grow, 1)
  assert.deepEqual(run({ kind: 'grid' }).slot, { cols: 1, rows: 1 })
})

test('a picture made for the block of a replace is put in it', () => {
  const [op] = rewriteImageOps(
    [
      {
        op: 'replace',
        id: 'c',
        node: { kind: 'image', props: { generate: 'a boat' } },
      },
    ],
    new Map(),
  ) as Obj[]
  assert.equal(op!.node.props.generate, undefined)
})
