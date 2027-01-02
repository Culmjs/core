// What the compact write says to an agent that sent JSON: words of JSON, the reason of a refusal, and where a block went.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { copyFixture } from '../fixtures.ts'
import { folderMcpOptions } from '../../src/cli/main.ts'
import { openProject } from '../../src/folder/project.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { connectClient } from './serve.ts'

type Obj = Record<string, unknown>
const open = async (profile: Obj = { jsonOps: true }) => {
  const dir = await copyFixture('site-basic')
  const options = await folderMcpOptions(
    dir,
    await openProject(dir),
    undefined,
    undefined,
    { local: true },
  )
  const call = await connectClient(createMcpServer({ ...options, ...profile }))
  let baseRevision = (await call('describe')).json.revision as number
  const write = async (more: Obj) => {
    const r = await call('write', { baseRevision, ...more })
    if (!r.error) baseRevision = r.json.revision
    return r
  }
  return {
    call,
    write,
    ops: (...ops: Obj[]) => write({ ops }),
    said: async (...ops: Obj[]) => {
      const r = await write({ ops })
      return r.error
        ? (r.json.problems as { message: string }[])
            .map(p => p.message)
            .join('\n')
        : String(r.json.warning ?? '')
    },
  }
}
const insert = (node: Obj) => ({ op: 'insert', node })
const JSX = /<\/?[A-Z]|=\{|\{\{/

test('a refusal or a warning of JSON names kinds and settings as JSON writes them', async () => {
  const { said } = await open()
  const button = (more: Obj) =>
    insert({ kind: 'button', label: 'Go', link: '/menu', ...more })
  for (const [node, words] of [
    [
      insert({ kind: 'marquee', text: 'x' }),
      /^Unknown kind "marquee"\. Kinds: free, box, .*table-row/,
    ],
    [
      button({ bogus: 1 }),
      /^json: "bogus" is not a setting of "button" \(its settings: link, /,
    ],
    [
      button({ onClick: 'x' }),
      /has none\. Use on:\[\.\.\.\] for actions, or link on a "button"\.$/,
    ],
    [
      insert({ kind: 'row', text: 'hi' }),
      /^"row" holds no text; put it in a "text"\.$/,
    ],
    [
      insert({ kind: 'h1', text: 'Hi' }),
      /^json: "h1" is not a Culm element; used as "text"$/,
    ],
    [
      insert({
        kind: 'row',
        children: ['a', 'b', 'c'].map(text => ({
          kind: 'text',
          text,
          style: { width: 'fill' },
        })),
      }),
      /use \{kind:"grid",cols:3\}, or slot:\{grow:1\} on each child\.$/,
    ],
    [
      insert({ kind: 'column', style: { flex: '1 1 200px' } }),
      /write slot:\{ grow \} and a width/,
    ],
    [
      { op: 'update', id: 'intro', style: { flex: '1 1 200px' } },
      /write slot:\{ grow \} and a width/,
    ],
  ] as [Obj, RegExp][]) {
    const m = await said(node)
    assert.match(m, words)
    assert.doesNotMatch(m, JSX)
  }
})

test('JSX keeps the words of JSX', async () => {
  const { write } = await open({ sections: true, jsonOps: false })
  const r = await write({
    page: 'about',
    append: true,
    jsx: '<Button label="Go" link="/menu" bogus={1} />',
  })
  assert.match(r.json.problems[0].message, /not a setting of <Button>/)
})

test("accept is refused as a person's to write, wherever an agent puts it", async () => {
  const { said, call } = await open()
  const accept = { contrast: 'Fine.' }
  const before = (await call('describe')).json.revision
  for (const op of [
    insert({ kind: 'column', children: [{ kind: 'text', text: 'x', accept }] }),
    { op: 'update', id: 'intro', accept },
    { op: 'update', id: 'intro', props: { accept } },
    { op: 'replace', id: 'intro', node: { kind: 'text', text: 'x', accept } },
  ]) {
    const m = await said(op)
    assert.match(m, /accept .*only a person.*ask them/i, JSON.stringify(op))
    assert.doesNotMatch(m, /not a setting|does not have|Unknown field/)
  }
  assert.equal((await call('describe')).json.revision, before)
})

test('accept as HTML has it on an input is answered with the name a field has for it', async () => {
  const { said } = await open()
  const field = { kind: 'field', id: 'photo', name: 'photo', label: 'Photo' }
  const form = (more: Obj) =>
    insert({ kind: 'form', id: 'f', children: [{ ...field, ...more }] })
  for (const op of [
    form({ accept: 'image/*' }),
    form({ props: { accept: 'image/*' } }),
  ]) {
    const m = await said(op)
    assert.match(m, /"accept" is not a setting of "field" \(its settings: /)
    assert.match(m, /On a file field write fileTypes/)
    assert.doesNotMatch(m, /only a person/)
  }
  for (const op of [
    { op: 'update', id: 'intro', accept: 'image/*' },
    { op: 'update', id: 'intro', props: { accept: 'image/*' } },
  ]) {
    const m = await said(op)
    assert.match(m, /accept/)
    assert.doesNotMatch(m, /only a person/)
  }
})

test('a colour of the site made in the same write is there for a later op, and its bare name says how to write it', async () => {
  const { said, ops } = await open()
  const theme = { op: 'theme', value: { colors: { sand: '#ddccaa' } } }
  for (const style of [{ bg: 'sand' }, { background: 'sand' }])
    assert.match(
      await said(theme, insert({ kind: 'text', text: 'x', style })),
      /"sand" is not a colour.*for the site colour of that name write \{ style: "sand" \}/,
    )
  const r = await ops(
    theme,
    insert({ kind: 'text', text: 'x', style: { bg: { style: 'sand' } } }),
  )
  assert.equal(r.error, false, JSON.stringify(r.json))
})

test('an insert after addPage in a write that names no page says that it went to the home page', async () => {
  const { ops, write, said } = await open()
  const page = (id: string) => ({
    op: 'addPage',
    page: id,
    title: id,
    slug: `/${id}`,
  })
  const text = (id: string) => insert({ kind: 'text', id, text: 'x' })
  const r = await ops(page('news'), text('one'), text('two'))
  assert.ok(r.json.sections.includes('two'))
  assert.match(
    r.json.warning,
    /"one", "two" went to the page "home".*addPage does not choose.*page:"news"/,
  )
  const named = await write({
    page: 'shop',
    ops: [page('shop'), text('three')],
  })
  assert.deepEqual(named.json.sections, ['three'])
  assert.equal(named.json.warning, undefined)
  // the home page meant, and said
  const home = await write({ page: 'home', ops: [page('jobs'), text('four')] })
  assert.equal(home.json.warning, undefined)
  const placed = await ops(page('team'), {
    ...text('five'),
    parent: 'homeroot',
    index: 0,
  })
  assert.equal(placed.error, false, JSON.stringify(placed.json))
  assert.doesNotMatch(placed.json.warning ?? '', /went to the page/)
  // each block by the page made before it
  const two = await said(page('n8'), text('b8'), page('n9'), text('b9'))
  assert.match(two, /^This write names no page, so "b8", "b9" went to the page/)
  assert.match(two, /\("b8": page:"n8"; "b9": page:"n9"\)/)
  // two pages made before the first block: which one was meant is not known
  const either = await said(page('n1'), page('n2'), text('c1'))
  assert.match(either, /"c1" went to the page "home"/)
  assert.doesNotMatch(either, /n1|n2/)
  const kept = await said(
    page('n3'),
    page('n4'),
    { op: 'removePage', page: 'n4' },
    text('c3'),
  )
  assert.match(kept, /\("c3": page:"n3"\)/)
  // a place of its own on the page that is written still says nothing of which page
  assert.match(
    await said(page('n5'), { ...text('c5'), index: 0 }),
    /\("c5": page:"n5"\)/,
  )
  // no block of the new page is left on the home page, or its place was chosen
  for (const list of [
    [page('q1'), text('a1'), { op: 'remove', id: 'a1' }],
    [page('q2'), { op: 'removePage', page: 'q2' }, text('a2')],
    [page('q3'), text('a3'), { op: 'removePage', page: 'q3' }],
    [
      page('q4'),
      text('a4'),
      { op: 'move', id: 'a4', parent: 'homeroot', index: 0 },
    ],
    [page('q5'), text('a5'), { op: 'move', id: 'a5', index: 0 }],
  ])
    assert.doesNotMatch(
      await said(...list),
      /went to the page/,
      JSON.stringify(list[0]),
    )
  // before it, nobody can take the new page for the one that is written
  assert.equal(await said(text('six'), page('press')), '')
})

test('the sections in the reply to setPage are those of its page', async () => {
  const { ops, call } = await open()
  const about = (await call('find', { tree: 'about' })).json
  const r = await ops({ op: 'setPage', page: 'about', title: 'About us' })
  assert.equal(r.error, false)
  assert.ok(r.json.sections.length)
  for (const id of r.json.sections)
    assert.ok(JSON.stringify(about).includes(`"${id}"`), id)
})

test('describe takes one question, and languages counts as one', async () => {
  const { call } = await open()
  const r = await call('describe', { kind: 'button', languages: true })
  assert.equal(r.error, true)
  assert.match(r.json.problems[0].message, /^Give one of .*languages/)
})

test('in --sections an edited draft holds the one op a write there takes', async () => {
  const { write, call } = await open({ sections: true, jsonOps: false })
  const refused = await write({ ops: [{ op: 'site', name: '' }] })
  assert.equal(refused.error, true)
  const { draft } = refused.json
  assert.ok(draft)
  const r = await write({
    draft,
    edits: [
      {
        op: 'replace',
        path: '/ops/0',
        value: insert({ kind: 'text', id: 'slipped', text: 'x' }),
      },
    ],
  })
  assert.equal(r.error, true, JSON.stringify(r.json))
  assert.match(r.json.problems[0].message, /^In --sections, ops takes one of/)
  assert.doesNotMatch(
    JSON.stringify((await call('find', { id: 'slipped' })).json.matches ?? []),
    /slipped/,
  )
  // one it takes is written, as when it is sent whole
  const limits = await write({
    draft,
    edits: [
      { op: 'replace', path: '/ops/0', value: { op: 'limits', css: 50000 } },
    ],
  })
  assert.equal(limits.error, false, JSON.stringify(limits.json))
  assert.deepEqual(limits.json.limits, { css: 50000 })
  const again = await write({ ops: [{ op: 'site', name: '' }] })
  const named = await write({
    draft: again.json.draft,
    edits: [{ op: 'replace', path: '/ops/0/name', value: 'Bakery' }],
  })
  assert.equal(named.error, false, JSON.stringify(named.json))
})
