// What a surface reports, in a real browser: which state an event was made on.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import type { Patch } from '../src/index.ts'
import { make } from '../__tests__/kit.ts'
import { openProduct, type Product } from './fixtures/page.ts'

let p: Product
before(async () => {
  p = await openProduct()
})
after(async () => {
  await p?.close()
})

const ok = <T extends { ok: boolean }>(c: T) => {
  assert.ok(c.ok, JSON.stringify(c))
  return c as Extract<T, { ok: true }>
}
const act = (name: string) => ({ name, description: name })
const add = (node: object, index = 0) => ({
  op: 'add' as const,
  parent: 'homeroot',
  index,
  node: node as never,
})
const click = (selector: string) =>
  p.page.evaluate(
    `window.root.querySelector(${JSON.stringify(selector)}).click()`,
  )
const button = (id: string) => ({
  id,
  kind: 'button',
  props: { label: id },
  action: act(id),
})
const link = {
  id: 'far',
  kind: 'button',
  props: { label: 'far', link: { url: 'https://example.com/' } },
}

test('an event says the drawn state and the revision it was made on', async () => {
  const s = make()
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  await p.send(ok(s.apply([add(button('go')), add(link)])).patch)
  await click('[data-id=go]')
  // nothing on the screen changes, and the revision does
  const named = ok(
    s.apply([{ op: 'setProps', id: 'go', props: {}, name: 'renamed' }]),
  )
  assert.equal(named.patch.from, named.patch.v)
  await p.send(named.patch)
  await click('[data-id=go]')
  // only the drawing changes
  await p.send(ok(s.setScheme('dark')).patch)
  await click('a[href]')
  const got = await p.events(true)
  assert.deepEqual(got, [
    {
      host: 'host',
      kind: 'press',
      node: 'go',
      action: 'go',
      v: 2,
      revision: 1,
    },
    {
      host: 'host',
      kind: 'press',
      node: 'go',
      action: 'go',
      v: 2,
      revision: 2,
    },
    {
      host: 'host',
      kind: 'goTo',
      href: 'https://example.com/',
      v: 3,
      revision: 2,
    },
  ])
  // the check that exists takes it as it is
  const stale = s.apply([add(button('b'))], { baseRevision: got[0]!.revision })
  assert.equal(!stale.ok && stale.problems[0]!.code, 'REVISION_CONFLICT')
  ok(s.apply([add(button('b'))], { baseRevision: got[2]!.revision }))
})

test('an event made on the patches of an older server has a v and no revision', async () => {
  const s = make()
  ok(s.apply([add(button('go'))]))
  const older: Partial<Patch> = s.snapshot()
  delete older.revision
  await p.load()
  await p.mount()
  await p.send(older as Patch)
  await click('[data-id=go]')
  assert.deepEqual(await p.events(true), [
    { host: 'host', kind: 'press', node: 'go', action: 'go', v: 2 },
  ])
})
