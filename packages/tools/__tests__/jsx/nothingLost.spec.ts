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
