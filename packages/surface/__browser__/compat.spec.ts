// A page that stayed open over the server's update runs the mount it was loaded with: the published mount.js of 0.0.1-beta.10, byte for byte, on the patches of today's server.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { compileSurface, type Node } from '@culmjs/core'
import type { Patch, Surface } from '../src/index.ts'
import { n, PROFILE, surfaceDoc } from '../../core/__tests__/surfaceKit.ts'
import { forMounts } from '../src/patch.ts'
import { everything, fullState, make, rows } from '../__tests__/kit.ts'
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
const click = (selector: string) =>
  p.page.evaluate(
    `window.root.querySelector(${JSON.stringify(selector)}).click()`,
  )
const words = (...runs: object[]) => ({ props: { runs } })

/** What a product had on the page before the update, in kinds beta.10 has: a number field, a choice, a table with a header, keyed rows. */
const before10 = () =>
  surfaceDoc(
    n('fm', 'form', {
      action: act('order'),
      children: [
        n('qty', 'field', {
          props: {
            name: 'subject',
            label: 'How many',
            key: 'qty',
            input: 'number',
          },
        }),
        n('send', 'button', { props: { label: 'Send' } }),
      ],
    }),
    n('pick', 'row', {
      state: [{ name: 'size', values: ['s', 'l'], initial: 's' }],
      children: ['s', 'l'].map(v =>
        n(`pick${v}`, 'button', {
          props: { label: v },
          on: [{ on: 'click', do: { set: 'size', to: v } }],
        }),
      ),
    }),
    n('tb', 'table', {
      props: { header: true },
      children: ['h', 'r'].map(r =>
        n(`tr${r}`, 'table-row', {
          children: [
            n(`td${r}`, 'table-cell', {
              children: [n(`tx${r}`, 'text', words({ text: r }))],
            }),
          ],
        }),
      ),
    }),
    n('l', 'list', {
      repeat: { source: 'tasks' },
      children: [
        n('row', 'box', {
          children: [
            n(
              'tt',
              'text',
              words({ text: '', bind: { from: 'item', field: 'title' } }),
            ),
            n('go', 'button', { props: { label: 'Go' }, action: act('go') }),
          ],
        }),
      ],
    }),
  )

test('the file is the published one', () => {
  assert.equal(
    createHash('sha256')
      .update(
        readFileSync(new URL('./fixtures/mount-beta10.js', import.meta.url)),
      )
      .digest('hex'),
    '5279132f3ce7d51f9a87653b7c6f288fc4e7048a76eea5f74b04eadbbfef0eea',
  )
})

/** As the README has a product do: a patch the mount refuses is followed by the whole state. */
const follow = async (s: Surface, patch: Patch) => {
  const why = await p.throws(patch)
  if (why === undefined) return 'patch'
  assert.equal(why, 'The patch is malformed.')
  assert.ok(Array.isArray(patch.css))
  assert.equal(await p.send(s.snapshot()), true)
  return 'snapshot'
}

test('a page with the mount of beta.10 keeps drawing and reporting on patches of this server', async () => {
  const s = make({
    look: undefined,
    document: before10(),
    data: rows(['a', 'One'], ['b', 'Two']),
  })
  await p.load({ mount: 'beta.10' })
  await p.mount()
  // the full entries of these are what it refuses
  const { newer, ...first } = s.snapshot()
  assert.ok(newer)
  assert.match(
    (await p.throws({ ...first, nodes: { ...first.nodes, ...newer } })) ?? '',
    /^The patch holds /,
  )
  assert.equal(await p.send(s.snapshot()), true)
  const went = []
  for (const change of [
    () => s.setData(rows(['b', 'Two'], ['c', 'Three'])),
    () => s.setScheme('dark'),
    () => s.setLayout('phone'),
    () => s.apply([{ op: 'setText', id: 'txr', text: 'changed' }]),
  ])
    went.push(await follow(s, ok(change()).patch))
  // only a change of style is sent as edits, which that mount refuses
  assert.deepEqual(went, ['patch', 'patch', 'snapshot', 'patch'])
  assert.equal(
    await p.page.evaluate(
      `window.root.querySelector('[data-id=txr]').textContent`,
    ),
    'changed',
  )
  await click('[data-id=pickl]')
  assert.equal(
    await p.page.evaluate(
      `window.root.querySelector('[data-id=pick]').getAttribute('data-s-size')`,
    ),
    'l',
  )
  await click('[data-id="go~k63"]')
  await p.page.evaluate(
    `window.root.querySelector('[data-key=qty]').value = '3'`,
  )
  await click('[data-id=send]')
  // as beta.10 reports them: with no `v` and no `revision`
  assert.deepEqual(await p.events(true), [
    { host: 'host', kind: 'press', node: 'go', row: 'c', action: 'go' },
    {
      host: 'host',
      kind: 'submit',
      node: 'fm',
      action: 'order',
      input: { qty: 3 },
    },
  ] as never)
})

test('everything a surface draws but the new controls is drawn by the mount of beta.10', async () => {
  const { doc, options } = everything()
  const drop = new Set('f7 f8 f9 f10 f11'.split(' '))
  // the generated ones are numbered, and a new setting anywhere moves the numbers
  const isNew = (w: Node) =>
    drop.has(w.id) ||
    (/^g\d+$/.test(w.id) &&
      w.kind === 'field' &&
      /^(checkbox|switch|range)$/.test(String(w.props?.input)))
  const strip = (w: Node) => {
    // a handle is a control that mount could not work
    if (w.action?.moves) delete w.action.moves
    w.children = w.children?.filter(c => !isNew(c))
    w.children?.forEach(strip)
  }
  strip(doc.pages[0]!.root)
  const full = fullState(ok(compileSurface(doc, options)))
  await p.load({ mount: 'beta.10' })
  await p.mount()
  const all: Patch = { ...full, ...forMounts(full.nodes) }
  assert.equal(
    await p.throws(full).then(m => /^The patch /.test(m ?? '')),
    true,
  )
  assert.equal(await p.send(all), true)
  assert.equal(
    await p.page.evaluate(`window.root.querySelectorAll('[data-id]').length`),
    Object.keys(full.nodes).length - 1,
  )
  // this release's mount draws the full entries from the same patch
  await p.load()
  await p.mount()
  assert.equal(await p.send(full), true)
  const whole = await p.dom()
  await p.load()
  await p.mount()
  assert.equal(await p.send(all), true)
  assert.deepEqual(await p.dom(), whole)
})

test('a control beta.10 would report a wrong value of is refused, and the page that reloads itself draws it', async () => {
  const s = make({
    profile: { ...PROFILE },
    look: undefined,
    document: surfaceDoc(
      n('fm', 'form', {
        action: act('order'),
        children: [
          n('ok', 'field', {
            props: { input: 'checkbox', label: 'Yes', key: 'ok' },
          }),
          n('send', 'button', { props: { label: 'Send' } }),
        ],
      }),
    ),
  })
  const before = p.requests.length
  // the page is served with the old mount once; its own code is the README's, without the question
  await p.load({
    mount: 'beta.10 once',
    script: `const view = mountSurface(document.querySelector('#host'), { onAction() {} })
try { view.patch(${JSON.stringify(s.snapshot())}); window.drew = true } catch (e) { window.why = e.message; location.reload() }`,
  })
  for (let i = 0; i < 100; i++) {
    if (await p.page.evaluate('window.drew === true').catch(() => false)) break
    await new Promise(r => setTimeout(r, 50))
  }
  assert.equal(
    await p.page.evaluate(
      `document.querySelector('#host').shadowRoot.querySelector('[data-key=ok]').type`,
    ),
    'checkbox',
  )
  assert.equal(
    p.requests.slice(before).filter(u => u.endsWith('/mount.js')).length,
    2,
  )
})

test('the mount of beta.10 refuses style edits and keeps what it shows, and a snapshot goes on from there with what the person did', async () => {
  const document = before10()
  document.pages[0]!.root.children!.push(
    n('de', 'details', {
      props: { summary: 'More' },
      children: [n('dt', 'text', words({ text: 'in' }))],
    }),
  )
  const s = make({ look: undefined, document })
  await p.load({ mount: 'beta.10' })
  await p.mount()
  await p.send(s.snapshot())
  await p.page.evaluate(`(() => {
    const at = q => window.root.querySelector(q)
    at('[data-id=de]').open = true
    at('[data-id=pickl]').click()
    at('[data-key=qty]').value = '3'
    at('[data-key=qty]').focus()
  })()`)
  const dom = await p.dom()
  const { patch } = ok(
    s.apply([
      { op: 'setStyle', id: 'txr', layer: 'base', decl: { color: '#ff0000' } },
    ]),
  )
  assert.ok(Array.isArray(patch.css))
  assert.equal(await p.throws(patch), 'The patch is malformed.')
  assert.deepEqual(await p.dom(), dom)
  // what a product answers an event with that has no `v`
  assert.equal(await p.send(s.snapshot()), true)
  assert.deepEqual(
    await p.page.evaluate(
      `(() => {
        const at = q => window.root.querySelector(q)
        return [
          getComputedStyle(at('[data-id=txr]')).color,
          at('[data-key=qty]').value,
          window.root.activeElement.getAttribute('data-key'),
          at('[data-id=de]').open,
          at('[data-id=pick]').getAttribute('data-s-size'),
        ]
      })()`,
    ),
    ['rgb(255, 0, 0)', '3', 'qty', true, 'l'],
  )
  // what it cannot do: a later release's order to put a form back
  assert.equal(
    await p.send(ok(s.apply([{ op: 'reset', id: 'fm' }])).patch),
    true,
  )
  assert.equal(
    await p.page.evaluate(`window.root.querySelector('[data-key=qty]').value`),
    '3',
  )
})

test('the mount of beta.10 keeps the last form it could draw, whole and working, when a patch brings a control it lacks', async () => {
  const s = make({ look: undefined, document: before10() })
  await p.load({ mount: 'beta.10' })
  await p.mount()
  await p.send(s.snapshot())
  await p.page.evaluate(
    `window.root.querySelector('[data-key=qty]').value = '3'`,
  )
  const was = await p.dom()
  // one batch changes a word the mount knows, and adds a box it would report wrong
  const made = ok(
    s.apply([
      { op: 'setText', id: 'txr', text: 'new' },
      {
        op: 'add',
        parent: 'fm',
        index: 0,
        node: {
          id: 'yes',
          kind: 'field',
          props: { input: 'checkbox', label: 'Yes', key: 'yes' },
        } as never,
      },
    ]),
  )
  assert.match(
    (await p.throws(made.patch)) ?? '',
    /^The patch (holds |is malformed)/,
  )
  assert.deepEqual(await p.dom(), was)
  // the next patch is a missed one, and the full state it asks for is refused whole too
  const next = ok(s.apply([{ op: 'setText', id: 'txr', text: 'newer' }]))
  assert.equal(await p.send(next.patch), false)
  assert.match((await p.throws(s.snapshot())) ?? '', /^The patch holds /)
  assert.deepEqual(await p.dom(), was)
  // what the person typed is still there, and is reported as the form they see has it: nothing about the box
  await click('[data-id=send]')
  assert.deepEqual(await p.events(true), [
    {
      host: 'host',
      kind: 'submit',
      node: 'fm',
      action: 'order',
      input: { qty: 3 },
    },
  ] as never)
})

test('every control the mount of beta.10 cannot report is refused by it, and drawn by this one from the same patch', async () => {
  const field = (props: object, more: object = {}) =>
    n('x', 'field', { props: { label: 'X', key: 'x', ...props }, ...more })
  const options = [
    { value: 'a', label: 'A' },
    { value: 'b', label: 'B' },
  ]
  const inForm = (w: Node) =>
    n('fm', 'form', {
      action: act('order'),
      children: [w, n('send', 'button', { props: { label: 'Send' } })],
    })
  const state = { name: 'size', values: ['s', 'l'], initial: 's' }
  const cases: [string, Node][] = [
    ['checkbox', inForm(field({ input: 'checkbox' }))],
    ['switch', inForm(field({ input: 'switch' }))],
    ['radio', inForm(field({ input: 'radio', options }))],
    ['select', inForm(field({ input: 'select', options }))],
    ['range', inForm(field({ input: 'range' }))],
    ['field action', field({ input: 'number' }, { action: act('qty') })],
    [
      'button value',
      n('x', 'button', {
        props: { label: 'X' },
        action: { ...act('go'), value: 'a' },
      }),
    ],
    [
      'state action',
      n('x', 'row', {
        state: [state],
        action: act('chose'),
        children: ['s', 'l'].map(v =>
          n(`x${v}`, 'button', {
            props: { label: v },
            on: [{ on: 'click', do: { set: 'size', to: v } }],
          }),
        ),
      }),
    ],
  ]
  for (const [name, w] of cases) {
    const patch = make({ look: undefined, document: surfaceDoc(w) }).snapshot()
    await p.load({ mount: 'beta.10' })
    await p.mount()
    assert.match((await p.throws(patch)) ?? 'drawn', /^The patch holds /, name)
    assert.deepEqual(await p.dom(), [], name)
    await p.load()
    await p.mount()
    assert.equal(await p.send(patch), true, name)
  }
})
