// Client mode: createSurface compiled in the page (`/client.js`), drawn by the unchanged mount, and equal to Node.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createRegistry } from '@culmjs/core'
import type { SurfaceOp } from '@culmjs/core'
import { NOTES_PLUGIN, home, P, text } from '../__tests__/kit.ts'
import { LOOK } from '../../core/__tests__/kit.ts'
import { SURFACE_PLUGIN } from '../../core/__tests__/surfaceKit.ts'
import { createSurface } from '../src/index.ts'
import { openProduct, ORIGIN, type Product } from './fixtures/page.ts'
import { richDoc, ROWS } from './fixtures/rich.ts'

let p: Product
before(async () => {
  p = await openProduct()
})
after(async () => {
  await p?.close()
})

const CLIENT_PROFILE = { ...P, blocks: ['locked', 'plainform', 'note'] }
const POLICY =
  "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self'"
// JSON.parse keeps an own `__proto__` key that an object literal would turn into a prototype
const lit = (v: unknown) => `JSON.parse(${JSON.stringify(JSON.stringify(v))})`
const links = { page: (s: string) => s, file: (id: string) => '/f/' + id }

/** `body` in the page, with the client module `C`, a registry `reg` with both plug-ins and `links`; it returns what the page returns. */
const inPage = <T>(body: string) =>
  p.page.evaluate<T>(`(async () => {
    const C = await import('${ORIGIN}/client.js')
    const reg = C.createRegistry()
    for (const p of ${lit([SURFACE_PLUGIN, NOTES_PLUGIN])}) reg.use(p)
    const links = { page: s => s, file: id => '/f/' + id }
    ${body}
  })()`)

const q = (id: string, inner = '') =>
  `window.root.querySelector('[data-id=${JSON.stringify(id)}]${inner}')`
const click = (id: string) => p.page.evaluate(`${q(id)}.click()`)
const type = (id: string, v: string) =>
  p.page.evaluate(`{
    const i = ${q(id, ' [data-key]')}
    i.focus()
    i.value = ${JSON.stringify(v)}
    i.setSelectionRange(3, 3)
  }`)
const typed = (id: string) =>
  p.page.evaluate<[string, boolean, number]>(`(() => {
    const i = ${q(id, ' [data-key]')}
    return [i.value, window.root.activeElement === i, i.selectionStart]
  })()`)
const rootText = () => p.page.evaluate<string>('window.root.textContent')

const act = (name: string) => ({ name, description: name })
const blockOps = [
  {
    op: 'insertBlock',
    tree: home,
    parent: 'homeroot',
    index: 0,
    block: 'note',
    look: 'default',
    id: 'b',
  },
  {
    op: 'setBlockSetting',
    tree: home,
    id: 'b',
    key: 'heading',
    value: 'Hello',
  },
] as SurfaceOp[]
const batch1 = (): SurfaceOp[] => [
  ...blockOps,
  {
    op: 'add',
    tree: home,
    parent: 'homeroot',
    index: 0,
    node: {
      id: 'fm',
      kind: 'form',
      action: act('save'),
      children: [
        {
          id: 'note',
          kind: 'field',
          props: { name: 'name', label: 'Note', key: 'note' },
        },
        { id: 'send', kind: 'button', props: { label: 'Send' } },
      ],
    },
  },
  {
    op: 'add',
    tree: home,
    parent: 'homeroot',
    index: 0,
    node: {
      id: 'go',
      kind: 'button',
      props: { label: 'Go' },
      action: act('go'),
    },
  },
]
const invalid = (): SurfaceOp[] => [
  text('z', 'Z'),
  { op: 'setText', tree: home, id: 'nope', text: 'x' } as SurfaceOp,
]

test('client mode: CUJ 9 compiled in the page, drawn by the mount', async t => {
  await p.load({ hosts: ['host', 'h2'], policy: POLICY })
  await p.mount()
  assert.ok(!p.requests.some(u => u.endsWith('/client.js')))
  const mk = (extra = '', profile = 'profile') =>
    `C.createSurface({ registry: reg, profile: ${profile}, look: ${lit(LOOK)}, links${extra} })`

  const first = await inPage<{ made: boolean; drawn: boolean }>(`
    const profile = ${lit(CLIENT_PROFILE)}
    const m = ${mk()}
    if (!m.ok) return { made: false, drawn: false }
    window.s = m.surface
    window.views.host.patch(s.snapshot())
    const r = s.apply(${lit(batch1())})
    return { made: true, drawn: r.ok && window.views.host.patch(r.patch) === true }`)
  assert.deepEqual(first, { made: true, drawn: true })
  assert.equal(p.requests.filter(u => u.endsWith('/client.js')).length, 1)
  assert.match(await rootText(), /Hello/)
  assert.doesNotMatch(await rootText(), /Write something here\./)

  await type('note', 'typed')
  const drawn = await p.dom()
  const bad = await inPage<{ ok: boolean; op: number; code: string }>(`
    const r = s.apply(${lit(invalid())})
    return { ok: r.ok, op: r.problems[0].op, code: r.problems[0].code }`)
  assert.deepEqual(bad, { ok: false, op: 1, code: 'INVALID_OPERATION' })
  assert.deepEqual(await p.dom(), drawn)
  assert.deepEqual(await typed('note'), ['typed', true, 3])

  assert.equal(
    await inPage(`const r = s.apply(${lit([text('u', 'Unrelated')])})
      return window.views.host.patch(r.patch)`),
    true,
  )
  assert.match(await rootText(), /Unrelated/)
  assert.deepEqual(await typed('note'), ['typed', true, 3])

  await click('send')
  await click('go')
  assert.deepEqual(await p.events(), [
    {
      host: 'host',
      kind: 'submit',
      node: 'fm',
      action: 'save',
      input: { note: 'typed' },
    },
    { host: 'host', kind: 'press', node: 'go', action: 'go' },
  ])

  // a second surface: its own id, and the profile's block list holds
  const other = await inPage<{
    same: boolean
    ids: string[]
    refusal: unknown[]
  }>(`
    const profile = ${lit({ ...CLIENT_PROFILE, blocks: [] })}
    const m = ${mk()}
    const r = m.surface.apply(${lit(blockOps)})
    const v = r.problems[0]
    return { same: m.surface.snapshot().surface === s.snapshot().surface,
      ids: [m.surface.snapshot().surface, s.snapshot().surface],
      refusal: [r.ok, v.code, v.rule, v.nodeId] }`)
  assert.equal(other.same, false)
  assert.ok(other.ids.every(i => typeof i === 'string' && i.length > 0))
  assert.deepEqual(other.refusal, [
    false,
    'POLICY_VIOLATION',
    'surface.block',
    'b',
  ])

  // batch time in the page, reported and never asserted
  const times = await inPage<number[]>(`
    const profile = ${lit(CLIENT_PROFILE)}
    const x = ${mk()}.surface
    const out = []
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now()
      const r = x.apply([{ op: 'add', tree: { page: 'home' }, parent: 'homeroot', index: 0, node: { id: 't' + i, kind: 'text', props: { runs: [{ text: 'x' }] } } }])
      if (!r.ok) throw new Error('apply refused batch ' + i)
      out.push(performance.now() - t0)
    }
    return out`)
  assert.equal(times.length, 20)
  const sorted = [...times].sort((a, b) => a - b)
  t.diagnostic(
    `client apply: median ${sorted[10]!.toFixed(2)} ms, p95 ${sorted[18]!.toFixed(2)} ms (20 batches, in page)`,
  )

  // a second host, sent the snapshot, draws what the first draws; so does a surface restored from state
  await p.mount('h2')
  await inPage(`window.views.h2.patch(s.snapshot())`)
  assert.deepEqual(await p.dom('h2'), await p.dom('host'))
  await p.mount('h2')
  await inPage(`
    const profile = ${lit(CLIENT_PROFILE)}
    const st = s.state()
    const m = C.createSurface({ registry: reg, profile, links, document: st.document, revision: st.revision })
    window.views.h2.patch(m.surface.snapshot())`)
  assert.deepEqual(await p.dom('h2'), await p.dom('host'))
})

test('client mode: patches and state are byte-equal to Node', async () => {
  await p.load({ policy: POLICY })
  // one source, run in Node and in the page
  const seq = `
    const rows = ${lit(ROWS)}.rows.tasks
    const m = C.createSurface({ registry: reg, profile: ${lit(CLIENT_PROFILE)}, links, id: 's1', document: ${lit(richDoc())}, data: ${lit(ROWS)} })
    if (!m.ok) return [JSON.stringify({ ok: false, problems: m.problems })]
    const s = m.surface
    return [
      JSON.stringify({ ok: m.ok }),
      JSON.stringify(s.snapshot()),
      JSON.stringify(s.apply([...${lit(blockOps)}, ${lit(text('u', 'Unrelated'))}])),
      JSON.stringify(s.apply(${lit(invalid())})),
      JSON.stringify(s.setData({ rows: { tasks: [rows[1]] } })),
      JSON.stringify(s.setData({ rows: { tasks: [...rows].reverse() } })),
      JSON.stringify(s.setLayout('phone')),
      JSON.stringify(s.setLayout('watch')),
      JSON.stringify(s.state()),
    ]`
  const reg = createRegistry()
  for (const pl of [SURFACE_PLUGIN, NOTES_PLUGIN]) reg.use(pl)
  const node: string[] = new Function('C', 'reg', 'links', seq)(
    { createSurface },
    reg,
    links,
  )
  const page = await inPage<string[]>(seq)

  // both sides must have done the work, not refused alike
  assert.equal(node.length, 9)
  const flags = [0, 2, 3, 4, 5, 6, 7].map(
    i => JSON.parse(node[i]!).ok as boolean,
  )
  assert.deepEqual(flags, [true, true, false, true, true, true, false])
  assert.ok(JSON.parse(node[6]!).patch.css, 'the phone layout redraws the CSS')
  assert.ok(
    Object.keys(JSON.parse(node[5]!).patch.nodes).length > 0,
    'the reordering sends something',
  )
  for (let i = 0; i < 9; i++) assert.equal(page[i], node[i], `step ${i + 1}`)
})
