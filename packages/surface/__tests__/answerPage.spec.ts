import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  answerPage,
  type Patch,
  type Surface,
  type SurfaceEvent,
} from '../src/index.ts'
import { make, text } from './kit.ts'

const press = (v: number, more: object = {}) => ({
  kind: 'press',
  node: 'b',
  action: 'next',
  v,
  revision: 0,
  ...more,
})
const words = (surface: Surface, id: string, t: string) => {
  const r = surface.apply([text(id, t)])
  assert.ok(r.ok, JSON.stringify(r))
}
const page = (o: { keep?: number; id?: string } = {}) => {
  const made: Surface[] = []
  const seen: SurfaceEvent[] = []
  const answer = answerPage({
    keep: o.keep,
    open: ({ layout }) => {
      const s = make({ id: o.id })
      s.setLayout(layout)
      made.push(s)
      return s
    },
    onEvent: async (s, e) => {
      seen.push(e)
      await new Promise(r => setTimeout(r, 5))
      const n = seen.length
      words(s, `a${n}`, 'one')
      words(s, `b${n}`, 'two')
    },
  })
  return { answer, made, seen }
}
const first = { settings: {}, layout: 'desktop' }

test('a page gets a full state, then the patches of each event in order, and nothing for a request with no change', async () => {
  const { answer, made } = page()
  const [state, ...none] = await answer(first)
  assert.deepEqual(none, [])
  assert.deepEqual(state, made[0]!.snapshot())
  const at = { ...first, surface: state!.surface, v: state!.v }
  assert.deepEqual(await answer(at), [])
  const patches = await answer({ ...at, event: press(state!.v) })
  assert.deepEqual(
    patches.map(p => [p.from, p.v]),
    [
      [state!.v, state!.v + 1],
      [state!.v + 1, state!.v + 2],
    ],
  )
  // a change made between two requests, or an answer that was lost: one full state
  words(made[0]!, 'elsewhere', 'x')
  assert.deepEqual(await answer({ ...at, v: patches[1]!.v }), [
    made[0]!.snapshot(),
  ])
  const [full, ...more] = await answer({ ...at, v: 0, event: press(1) })
  assert.deepEqual(more, [])
  assert.deepEqual(full, made[0]!.snapshot())
})

test('events of one surface wait for each other, and a new width is a new layout', async () => {
  const { answer, seen } = page()
  const [s] = await answer(first)
  const at = { ...first, surface: s!.surface }
  const [a, b] = await Promise.all([
    answer({ ...at, v: s!.v, event: press(s!.v) }),
    answer({ ...at, v: s!.v + 2, event: press(s!.v) }),
  ])
  assert.deepEqual(
    [...a, ...b].map(p => p.from),
    [0, 1, 2, 3].map(n => s!.v + n),
  )
  assert.equal(seen.length, 2)
  const phone = await answer({ ...at, layout: 'phone', v: s!.v + 4 })
  assert.equal(phone.length, 1)
  assert.equal(phone[0]!.from, s!.v + 4)
})

test('a surface that is gone is opened again and the event about it is dropped; the last used stay', async () => {
  const { answer, made, seen } = page({ keep: 2 })
  const [a] = await answer(first)
  await answer(first)
  // `a` is used, so the second goes
  await answer({ ...first, surface: a!.surface, v: a!.v })
  await answer(first)
  assert.deepEqual(await answer({ ...first, surface: a!.surface, v: a!.v }), [])
  const [again] = await answer({
    ...first,
    surface: made[1]!.id,
    v: 1,
    event: press(1),
  })
  assert.equal(made.length, 4)
  assert.equal(again!.surface, made[3]!.id)
  assert.deepEqual(seen, [])
})

test('two visitors never share a surface: a fixed id is refused at the second', async () => {
  const { answer } = page({ id: 'practice' })
  await answer(first)
  await assert.rejects(answer(first), /Two surfaces have one id/)
})

test("an onEvent that throws is the product's to see, and the next request is answered", async () => {
  const surface = make()
  const answer = answerPage({
    open: () => surface,
    onEvent: (s, e) => {
      words(s, `w${e.v}`, 'half')
      if (e.v === 1) throw new Error('no')
    },
  })
  const [s] = await answer(first)
  const at = { ...first, surface: s!.surface, v: s!.v }
  await assert.rejects(answer({ ...at, event: press(1) }), /^Error: no$/)
  assert.deepEqual(await answer({ ...at, v: 0 }), [surface.snapshot()])
})

test('an event with no v, of a mount before 0.0.1-beta.11, is answered with the whole state', async () => {
  const { answer, made } = page()
  const [s] = await answer(first)
  const at = { ...first, surface: s!.surface }
  const old = { ...press(1), v: undefined }
  assert.deepEqual(await answer({ ...at, v: s!.v, event: old }), [
    made[0]!.snapshot(),
  ])
  // the same press of today's mount is answered with what it changed
  const [next] = await answer({
    ...at,
    v: made[0]!.v,
    event: press(made[0]!.v),
  })
  assert.notEqual(next!.from, 0)
})

test('a body of another shape is refused before the product sees it', async () => {
  const { answer, made, seen } = page()
  const [s] = await answer(first)
  const at = { ...first, surface: s!.surface, v: s!.v }
  for (const body of [
    undefined,
    null,
    'x',
    [],
    {},
    { settings: [], layout: 'phone' },
    { settings: {}, layout: 'wide' },
    { settings: {}, layout: '__proto__' },
    { ...at, surface: 5 },
    { ...at, v: '1' },
    { ...at, event: 'press' },
    { ...at, event: {} },
    { ...at, event: { ...press(1), kind: '__proto__' } },
    {
      ...at,
      event: { ...press(1), kind: 'goTo', href: 'javascript:alert(1)' },
    },
    { ...at, event: { ...press(1), node: { id: 'b' } } },
    { ...at, event: { ...press(1), v: '1' } },
    { ...at, event: { ...press(1), row: 5 } },
    { ...at, event: { ...press(1), id: 5 } },
    { ...at, event: { ...press(1), id: 'x'.repeat(65) } },
    { ...at, event: { ...press(1), value: {} } },
    { ...at, event: { ...press(1), kind: 'change', value: [] } },
    { ...at, event: { ...press(1), kind: 'submit', input: { a: {} } } },
    { ...at, event: { ...press(1), kind: 'move' } },
  ])
    await assert.rejects(
      answer(body),
      {
        name: 'TypeError',
        message: 'The request is not one of a surface page.',
      },
      JSON.stringify(body),
    )
  assert.equal(made.length, 1)
  assert.deepEqual(seen, [])
  // what the visitor typed is only text, whatever it says
  const input = JSON.parse(
    '{"__proto__":"<b>","a":"javascript:alert(1)"}',
  ) as object
  await answer({ ...at, event: { ...press(1), kind: 'submit', input } })
  assert.equal(seen.length, 1)
  assert.throws(
    () => answerPage({ keep: 0 } as never),
    /keep is a whole number/,
  )
})

test('an event that is sent again is done once, and answered with the state as it is', async () => {
  const { answer, made, seen } = page()
  const [s] = await answer(first)
  const at = { ...first, surface: s!.surface }
  const event = press(s!.v, { id: 'e-1' })
  await answer({ ...at, v: s!.v, event })
  // the answer was lost, so the page asks for the whole state
  assert.deepEqual(await answer({ ...at, v: 0, event }), [made[0]!.snapshot()])
  // both at once: the second waits, and finds it done
  const twice = { ...at, v: 0, event: press(1, { id: 'e-2' }) }
  await Promise.all([answer(twice), answer(twice)])
  assert.equal(seen.length, 2)
  // the same id on another surface is another event, and one with no id is always new
  const [other] = await answer(first)
  await answer({ ...first, surface: other!.surface, v: 0, event })
  await answer({ ...at, v: 0, event: press(1) })
  await answer({ ...at, v: 0, event: press(1) })
  assert.equal(seen.length, 5)
})

test('an event whose onEvent threw is not done: sent again, it runs again', async () => {
  let n = 0
  const surface = make()
  const answer = answerPage({
    open: () => surface,
    onEvent() {
      if (!n++) throw new Error('no')
    },
  })
  const [s] = await answer(first)
  const body = {
    ...first,
    surface: s!.surface,
    v: s!.v,
    event: press(1, { id: 'e' }),
  }
  await assert.rejects(answer(body), /^Error: no$/)
  await answer(body)
  await answer(body)
  assert.equal(n, 2)
})

test('a surface answers only the person it was made for: another gets a new one, with nothing of the first', async () => {
  const people: unknown[] = []
  const seen: unknown[] = []
  const answer = answerPage({
    open({ person }) {
      people.push(person)
      return make({ id: undefined })
    },
    onEvent: (s, e) => void seen.push([s.id, e.kind]),
  })
  const [a] = await answer(first, 'alice')
  const at = { ...first, surface: a!.surface, v: a!.v }
  assert.deepEqual(await answer({ ...at, event: press(a!.v) }, 'alice'), [])
  assert.equal(seen.length, 1)
  for (const other of ['bob', undefined, '']) {
    const [b, ...none] = await answer({ ...at, event: press(a!.v) }, other)
    assert.deepEqual(none, [])
    assert.notEqual(b!.surface, a!.surface)
    // what the first typed goes from the fields of the page
    assert.deepEqual(Object.keys(b!.reset!), Object.keys(b!.nodes))
  }
  assert.equal(seen.length, 1)
  assert.deepEqual(people, ['alice', 'bob', undefined, ''])
  assert.deepEqual(await answer(at, 'alice'), [])
})

test('an onEvent that never ends does not hold the surface for good', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const surface = make()
  const seen: unknown[] = []
  const answer = answerPage({
    open: () => surface,
    onEvent(_, e) {
      seen.push(e.id)
      return e.id === 'stuck' ? new Promise<void>(() => {}) : undefined
    },
  })
  const [s] = await answer(first)
  const at = { ...first, surface: s!.surface, v: 0 }
  void answer({ ...at, event: press(1, { id: 'stuck' }) })
  let got: unknown
  // the same again, as the page sends it when the visitor presses again, and another
  void answer({ ...at, event: press(1, { id: 'stuck' }) })
  void answer({ ...at, event: press(1, { id: 'next' }) }).then(r => (got = r))
  const turn = () => new Promise(r => setImmediate(r))
  await turn()
  t.mock.timers.tick(59_000)
  await turn()
  assert.deepEqual(seen, ['stuck'])
  t.mock.timers.tick(1000)
  await turn()
  assert.deepEqual(seen, ['stuck', 'next'])
  assert.deepEqual(got, [surface.snapshot()])
})

test('an event belongs to the surface it was made on: about another one it is not done, and what was typed there is put back', async () => {
  const { answer, made, seen } = page()
  const [a] = await answer(first)
  const [b] = await answer(first)
  const at = { ...first, surface: b!.surface, v: b!.v }
  const event = press(a!.v, { id: 'e' })
  const cleared = (p: Patch | undefined) =>
    assert.deepEqual(p, {
      ...made.at(-1)!.snapshot(),
      reset: Object.fromEntries(Object.keys(p!.nodes).map(n => [n, p!.v])),
    })
  const [full, ...none] = await answer({
    ...at,
    event: { ...event, surface: a!.surface },
  })
  assert.deepEqual(none, [])
  cleared(full)
  assert.deepEqual(seen, [])
  // on its own it is done, and so is one of a mount that names none
  await answer({ ...at, event: { ...event, surface: b!.surface } })
  await answer({ ...at, v: 0, event: press(1) })
  assert.equal(seen.length, 2)
  // after a restart nobody knows whose the surface of the page was
  const again = await answer({
    ...first,
    surface: 'gone',
    v: 3,
    event: { ...event, surface: 'gone' },
  })
  cleared(again[0])
  assert.equal(made.length, 3)
  assert.equal(seen.length, 2)
  await assert.rejects(answer({ ...at, event: { ...event, surface: 5 } }), {
    name: 'TypeError',
  })
})

test('a stuck onEvent that ends late takes no patch from the request after it', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const ends: Record<string, () => void> = {}
  const surface = make()
  const answer = answerPage({
    open: () => surface,
    onEvent: (_, e) => new Promise<void>(r => (ends[e.id!] = r)),
  })
  const [s] = await answer(first)
  const at = { ...first, surface: s!.surface, v: s!.v }
  const turn = () => new Promise(r => setImmediate(r))
  const stuck = answer({ ...at, event: press(1, { id: 'stuck' }) })
  const next = answer({ ...at, event: press(1, { id: 'next' }) })
  await turn()
  t.mock.timers.tick(60_000)
  await turn()
  words(surface, 'n1', 'one')
  ends.stuck!()
  await stuck
  words(surface, 'n2', 'two')
  ends.next!()
  assert.deepEqual(
    (await next).map(p => p.v),
    [s!.v + 1, s!.v + 2],
  )
})

test('one person who opens many surfaces, or visitors nobody knows, push out no one else', async () => {
  const answer = answerPage({
    keep: 20,
    open: () => make({ id: undefined }),
    onEvent() {},
  })
  const at = async (person?: string) => {
    const [s] = await answer(first, person)
    return { ...first, surface: s!.surface, v: s!.v }
  }
  const alice = await at('alice')
  const guest = await at()
  for (let i = 0; i < 60; i++) await at('mallory')
  assert.deepEqual(await answer(alice, 'alice'), [])
  assert.deepEqual(await answer(guest), [])
  const last = await at('mallory')
  for (let i = 0; i < 60; i++) await at()
  assert.deepEqual(await answer(alice, 'alice'), [])
  assert.deepEqual(await answer(last, 'mallory'), [])
  // the last used of their own stay
  const mine = await at()
  assert.deepEqual(await answer(mine), [])
  assert.notDeepEqual(await answer(guest), [])
})

test('with nobody over a share the one that was not used for longest goes', async () => {
  const answer = answerPage({
    keep: 3,
    open: () => make({ id: undefined }),
    onEvent() {},
  })
  const at = new Map<string, object>()
  for (const who of ['a', 'b', 'c', 'd']) {
    const [s] = await answer(first, who)
    at.set(who, { ...first, surface: s!.surface, v: s!.v })
  }
  for (const who of ['b', 'c', 'd'])
    assert.deepEqual(await answer(at.get(who), who), [])
  assert.notDeepEqual(await answer(at.get('a'), 'a'), [])
})

test('only so many requests about one surface wait, and it answers again once they are done', async () => {
  let go = () => {}
  const held = new Promise<void>(r => (go = r))
  const answer = answerPage({ open: () => make(), onEvent: () => held })
  const [s] = await answer(first)
  const at = { ...first, surface: s!.surface, v: s!.v, event: press(s!.v) }
  const all = Promise.allSettled(Array.from({ length: 30 }, () => answer(at)))
  setImmediate(go)
  await assert.rejects(answer(at), /^Error: Too many requests/)
  const done = await all
  assert.equal(done.filter(x => x.status === 'fulfilled').length, 20)
  assert.deepEqual(await answer(at), [])
})

test('an onEvent that never ends counts among those that wait, so they do not pile up without end', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const ends: (() => void)[] = []
  const answer = answerPage({
    open: () => make(),
    onEvent: () => new Promise<void>(r => ends.push(r)),
  })
  const [s] = await answer(first)
  const at = { ...first, surface: s!.surface, v: s!.v, event: press(s!.v) }
  const turn = () => new Promise(r => setImmediate(r))
  const all: Promise<unknown>[] = []
  for (let i = 0; i < 20; i++) {
    all.push(answer(at))
    await turn()
    t.mock.timers.tick(60_000)
    await turn()
  }
  assert.equal(ends.length, 20)
  let said = ''
  answer(at).catch((e: Error) => (said = e.message))
  await turn()
  assert.match(said, /^Too many requests/)
  // one that ends after all makes room
  ends[0]!()
  await all[0]
  void answer(at)
  await turn()
  assert.equal(ends.length, 21)
})

test('a request whose patches went to the one after it is answered with the whole state', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const ends: Record<string, () => void> = {}
  const surface = make()
  const answer = answerPage({
    open: () => surface,
    onEvent: async (s, e) => {
      await new Promise<void>(r => (ends[e.id!] = r))
      words(s, e.id!, e.id!)
    },
  })
  const [s] = await answer(first)
  const at = { ...first, surface: s!.surface, v: s!.v }
  const turn = () => new Promise(r => setImmediate(r))
  const late = answer({ ...at, event: press(1, { id: 'late' }) })
  const next = answer({ ...at, event: press(1, { id: 'next' }) })
  await turn()
  t.mock.timers.tick(60_000)
  await turn()
  ends.late!()
  assert.deepEqual(await late, [surface.snapshot()])
  ends.next!()
  // each patch goes on from the one before, so the page of this one draws both
  assert.deepEqual(
    (await next).map(p => [p.from, p.v]),
    [
      [s!.v, s!.v + 1],
      [s!.v + 1, s!.v + 2],
    ],
  )
})

test('a layout that is refused is tried again', async () => {
  const surface = make()
  const tried: unknown[] = []
  const setLayout = surface.setLayout
  surface.setLayout = l => {
    tried.push(l)
    return tried.length === 1 ? { ok: false, problems: [] } : setLayout(l)
  }
  const answer = answerPage({ open: () => surface, onEvent() {} })
  const [s] = await answer(first)
  const at = { ...first, layout: 'phone', surface: s!.surface }
  await answer({ ...at, v: s!.v })
  await answer({ ...at, v: surface.v })
  await answer({ ...at, v: surface.v })
  assert.deepEqual(tried, ['phone', 'phone'])
})
