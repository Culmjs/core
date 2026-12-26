import test from 'node:test'
import assert from 'node:assert/strict'
import { createRegistry, emptySite, type SiteDocument } from '@culmjs/core'
import { projectOps } from '@culmjs/core/internal/projection'
import { LOOK, STYLES } from '../../src/cli/blank.ts'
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
    jsx: '<Column bogus="x" style={{ userSelect: "pointer", radius: "round", width: 50 }}><Text level="p" style={{ opacity: "half" }}>a</Text></Column>',
  })
  assert.ok(b.ok)
  const said = b.errors.map(p => p.message).join('\n')
  for (const k of ['bogus', 'userSelect', 'radius', 'opacity'])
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
        style: { userSelect: 'pointer', zzz: 1 },
      },
    },
    {
      op: 'update',
      id: 'b',
      style: { userSelect: 'pointer', zzz: 1 },
    },
  ]) {
    const r = batch([op], home)
    assert.ok(!r.ok, op.op)
    const text = JSON.stringify(r.problems)
    assert.ok(/userSelect/.test(text) && /zzz/.test(text), text)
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

test('a block written as another kind keeps the id it is given, or the reply names the new one', () => {
  const first = pageOf(
    '<Column id="abc"><Text level="h1">One</Text><Text level="p">Old</Text></Column>',
  )
  const second = pageOf(
    '<Grid id="abc" cols={2}><Text level="h1">One</Text><Text level="p">Two</Text></Grid>',
    first.doc,
  )
  assert.equal(second.root.children[0].id, 'abc')
  assert.equal(second.root.children[0].kind, 'grid')
  assert.equal(second.root.children[0].children.length, 2)
  // a block inside keeps its own id, so the old one goes last and its id is not free: the reply says so
  const kept = pageOf(
    '<Column id="abc"><Text id="in" level="h1">One</Text></Column>',
  )
  const moved = pageOf(
    '<Row id="abc"><Text id="in" level="h1">One</Text></Row>',
    kept.doc,
  )
  const row = moved.root.children[0]
  assert.notEqual(row.id, 'abc')
  assert.match(
    moved.warnings.map(w => w.message).join(),
    new RegExp(`"abc" is stored as "${row.id}"`),
  )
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
    .filter(o => o.op === 'add')
    .map(o => [(o.node as Obj).kind, (o.node as Obj).id])
  assert.deepEqual(
    ids.find(i => i[0] === 'column'),
    ['column', 'phello'],
  )
  assert.doesNotMatch(JSON.stringify(b.warnings), /another block has that id/)
})
