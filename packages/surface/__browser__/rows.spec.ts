// CUJ 9a: the row being typed in keeps its text, caret and focus through every arrangement that keeps it.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import type { Node } from '@culmjs/core'
import { n, surfaceDoc } from '../../core/__tests__/surfaceKit.ts'
import { heldForm, make, rows } from '../__tests__/kit.ts'
import { openProduct, type Product } from './fixtures/page.ts'

let p: Product
before(async () => {
  p = await openProduct()
})
after(async () => {
  await p?.close()
})

const doc = () =>
  surfaceDoc(
    n('l', 'list', {
      repeat: { source: 'tasks' },
      children: [
        n('row', 'column', {
          children: [
            n('t', 'text', {
              props: {
                runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
              },
            }),
            n('rf', 'form', {
              children: [
                n('f', 'field', {
                  props: { name: 'name', label: 'Note', key: 'note' },
                }),
                n('b', 'button', {
                  props: { label: 'Done' },
                  action: { name: 'done', description: 'Mark done' },
                }),
              ],
            }),
          ],
        }),
      ],
    }),
  )

type Row = [id: string, title: string]
const A: Row = ['a', 'A']
const B: Row = ['b', 'B']
const C: Row = ['c', 'C']
const X: Row = ['x', 'X']
/** Every non-empty ordered selection of the pool. */
const arrange = (pool: Row[]): Row[][] =>
  pool.flatMap((r, i) => [
    [r],
    ...arrange(pool.filter((_, j) => j !== i)).map(t => [r, ...t]),
  ])

test('CUJ 9a: text, caret and focus stay on B for every arrangement that keeps it', async () => {
  const all = arrange([A, B, C, X]).filter(r => r.some(x => x[0] === 'b'))
  assert.equal(all.length, 49)
  const input = `window.root.querySelector('[data-id="f~k62"] input')`
  const failures: string[] = []
  await p.load()
  for (const arrangement of all) {
    const name = arrangement.map(r => r[1]).join('')
    const s = make({ look: undefined, document: doc(), data: rows(A, B, C) })
    await p.mount()
    await p.send(s.snapshot())
    await p.page.evaluate(`{
      const i = ${input}
      window.blurs = 0
      i.addEventListener('blur', () => window.blurs++)
      i.focus()
      i.value = 'typed for B'
      i.setSelectionRange(3, 3)
    }`)
    const r = s.setData(rows(...arrangement))
    assert.ok(r.ok, name)
    await p.send(r.patch)
    const seen = await p.page.evaluate<unknown[]>(`(() => {
      const i = ${input}
      return [[...window.root.querySelectorAll('[data-id^="t~"]')].map(e => e.textContent).join(''),
        i?.value, i !== null && window.root.activeElement === i, i?.selectionStart, window.blurs]
    })()`)
    const want = [name, 'typed for B', true, 3, 0]
    if (JSON.stringify(seen) !== JSON.stringify(want)) failures.push(name)
    await p.page.evaluate(
      `window.root.querySelector('[data-id="b~k62"]').click()`,
    )
    const last = JSON.stringify((await p.events()).at(-1))
    const press = {
      host: 'host',
      kind: 'press',
      node: 'b',
      row: 'b',
      action: 'done',
    }
    if (last !== JSON.stringify(press)) failures.push(`${name}: press`)
  }
  assert.deepEqual(failures, [])
})

test('a row that a change of data dresses anew keeps its element, so the focus stays on its button', async () => {
  const full = (on: boolean) => ({
    rows: { tasks: [{ id: 'a', title: on ? 'A' : 'B' }] },
  })
  const s = make({
    look: undefined,
    document: surfaceDoc(
      n('l', 'list', {
        repeat: { source: 'tasks' },
        children: [
          n('row', 'column', {
            style: {
              when: [
                { state: 'item.title', is: 'A', decl: { opacity: 0.5 } },
                { state: 'item.title', is: 'B', decl: { opacity: 0.25 } },
              ],
            },
            children: [
              n('b', 'button', {
                props: { label: 'Done' },
                action: { name: 'done', description: 'Mark done' },
              }),
            ],
          }),
        ],
      }),
    ),
    data: full(true),
  })
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  const seen = () =>
    p.page.evaluate<unknown[]>(`(() => {
      const b = window.root.querySelector('[data-id="b~k61"]'), r = window.root.querySelector('[data-id="row~k61"]')
      return [getComputedStyle(r).opacity, r === window.row, window.root.activeElement === b]
    })()`)
  await p.page.evaluate(`{
    window.row = window.root.querySelector('[data-id="row~k61"]')
    window.root.querySelector('[data-id="b~k61"]').focus()
  }`)
  assert.deepEqual(await seen(), ['0.5', true, true])
  const r = s.setData(full(false))
  assert.ok(r.ok)
  assert.equal(r.patch.css, undefined)
  await p.send(r.patch)
  assert.deepEqual(await seen(), ['0.25', true, true])
})

const VISIBLE = { decl: { hidden: true }, dark: { hidden: false } }
const WIDE = [{ min: 300, decl: { hidden: false } }]
/** A form in each row; `asked` says for rows A and B whether the question shows. */
const HIDDEN: [
  name: string,
  style: object,
  scheme: 'light' | 'dark',
  asked: [boolean, boolean],
  state?: true,
][] = [
  ['the row', { when: [{ decl: { hidden: true } }] }, 'light', [false, true]],
  [
    'all but one row',
    { base: { hidden: true }, when: [{ decl: { hidden: false } }] },
    'light',
    [true, false],
  ],
  ['the row, in light', { when: [VISIBLE] }, 'light', [false, true]],
  ['the row, not in dark', { when: [VISIBLE] }, 'dark', [true, true]],
  [
    'the row, not this wide',
    { when: [{ decl: { hidden: true } }], atWidth: WIDE },
    'light',
    [true, true],
  ],
  [
    'the row, not as wide as it would have to be',
    {
      when: [{ decl: { hidden: true } }],
      atWidth: [{ min: 1500, decl: { hidden: false } }],
    },
    'light',
    [false, true],
  ],
  [
    'the row, neither in dark nor this wide',
    { when: [VISIBLE], atWidth: WIDE },
    'dark',
    [true, true],
  ],
  [
    'a state',
    { when: [{ state: 'more', is: 'on', decl: { hidden: true } }] },
    'light',
    [true, true],
    true,
  ],
]
const asking = (props: object, style: object, block: boolean) => {
  const when = (style as { when: object[] }).when.map(x => ({
    state: 'item.title',
    is: 'A',
    ...x,
  }))
  const field = (more: object) =>
    n('q', 'field', {
      props: { label: 'Q', key: 'q', required: true, ...props },
      ...more,
    })
  const by = { style: { ...style, when } }
  return surfaceDoc(
    n('l', 'list', {
      repeat: { source: 'tasks' },
      children: [
        n('row', 'column', {
          style: { base: { queryWidth: true } },
          children: [
            n('fm', 'form', {
              state: [{ name: 'more', values: 'on-off', initial: 'off' }],
              action: { name: 'save', description: 'Save the row' },
              children: [
                block
                  ? n('box', 'column', { ...by, children: [field({})] })
                  : field(by),
                n('hide', 'button', {
                  props: { label: 'Hide' },
                  on: [{ on: 'click', do: { toggle: 'more' } }],
                }),
                n('b', 'button', { props: { label: 'Send' } }),
              ],
            }),
          ],
        }),
      ],
    }),
  )
}
const el = (id: string, row: string) =>
  `window.root.querySelector('[data-id="${id}~k6${row}"]')`
const press = async (id: string, row: string) => {
  const before = (await p.events()).length
  await p.page.evaluate(`${el(id, row)}.click()`)
  return (await p.events())
    .slice(before)
    .filter(e => (e as { kind: string }).kind === 'submit')
    .map(e => (e as { input: object }).input)
}

for (const consent of [false, true])
  test(`a required ${consent ? 'box of consent holds the form back, hidden or not, and is told of' : 'question holds the form back when it shows, and only then'}`, async () => {
    const props = consent
      ? { name: 'message', input: 'checkbox' }
      : { name: 'subject' }
    const input = (row: string) =>
      `${el('fm', row)}.querySelector('label input')`
    try {
      for (const [name, style, scheme, asked, state] of HIDDEN)
        for (const block of [false, true]) {
          const at = `${name}${block ? ', on a block around it' : ''}`
          const s = make({
            look: undefined,
            document: asking(props, style, block),
            data: rows(A, B),
          })
          await p.page.setScheme(scheme)
          await p.load()
          await p.mount()
          await p.send(s.snapshot())
          const shown = () =>
            p.page.evaluate(
              `[${input('1')}, ${input('2')}].map(i => i.checkVisibility())`,
            )
          assert.deepEqual(await shown(), asked, at)
          const answers = async (say: boolean[]) => {
            for (const [i, row] of ['1', '2'].entries())
              assert.deepEqual(
                await press('b', row),
                consent || say[i] ? [] : [{}],
                `${at}, row ${row}`,
              )
          }
          await answers(asked)
          if (state) {
            await press('hide', '1')
            assert.deepEqual(await shown(), [false, true])
            await answers([false, true])
          }
        }
      const s = make({
        look: undefined,
        document: asking(props, HIDDEN[0]![1], false),
        data: rows(A, B),
      })
      await p.page.setScheme('light')
      await p.load()
      await p.mount()
      await p.send(s.snapshot())
      // an answer given in time goes, and one that a change of data hides does not
      const fill = `(i => { i.type == 'checkbox' ? i.click() : (i.value = 'x') })(${input('2')})`
      await p.page.evaluate(fill)
      assert.deepEqual(await press('b', '2'), [{ q: consent || 'x' }])
      const r = s.setData(rows(['a', 'B'], ['b', 'A']))
      assert.ok(r.ok)
      await p.send(r.patch)
      assert.deepEqual(await press('b', '1'), [])
      // a box ticked while it showed and hidden now is not given, so the form waits for it
      assert.deepEqual(await press('b', '2'), consent ? [] : [{}])
    } finally {
      await p.page.setScheme('light')
    }
  })

test('a question folded away in a closed details still holds the form back, its answer is sent, and a wrong answer is marked', async () => {
  const s = make({
    look: undefined,
    document: surfaceDoc(
      n('fm', 'form', {
        action: { name: 'save', description: 'Save it' },
        children: [
          n('mail', 'field', {
            props: {
              name: 'email',
              input: 'email',
              label: 'Mail',
              key: 'mail',
            },
          }),
          n('wrap', 'box', {
            children: [
              n('d', 'details', {
                props: { summary: 'More' },
                children: [
                  n('in', 'box', {
                    children: [
                      n('q', 'field', {
                        props: {
                          name: 'subject',
                          label: 'Q',
                          key: 'q',
                          required: true,
                        },
                      }),
                      n('o', 'field', {
                        props: { name: 'name', label: 'O', key: 'o' },
                      }),
                      n('c', 'field', {
                        props: {
                          name: 'message',
                          label: 'C',
                          key: 'c',
                          input: 'checkbox',
                          required: true,
                        },
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
          n('b', 'button', { props: { label: 'Send' } }),
        ],
      }),
    ),
  })
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  const at = (id: string) => `window.root.querySelector('[data-id="${id}"]')`
  const send = async () => {
    await p.page.evaluate(`${at('b')}.click()`)
    return (await p.events()).filter(
      e => (e as { kind: string }).kind === 'submit',
    ).length
  }
  assert.equal(await send(), 0)
  await p.page.evaluate(`${at('q')}.querySelector('input').value = 'x'`)
  await p.page.evaluate(`${at('mail')}.querySelector('input').value = 'no'`)
  assert.equal(await send(), 0)
  assert.deepEqual(
    await p.page.evaluate(
      `(i => [i.matches(':user-invalid'), window.root.activeElement === i])(${at('mail')}.querySelector('input'))`,
    ),
    [true, true],
  )
  await p.page.evaluate(`${at('mail')}.querySelector('input').value = 'a@b.co'`)
  // the box is not ticked yet
  assert.equal(await send(), 0)
  await p.page.evaluate(`${at('c')}.querySelector('input').click()`)
  await p.page.evaluate(`${at('o')}.querySelector('input').value = 'y'`)
  await p.page.evaluate(`${at('d')}.open = false`)
  assert.equal(await send(), 1)
  assert.deepEqual(
    (await p.events()).map(e => (e as { input?: object }).input).at(-1),
    { mail: 'a@b.co', q: 'x', o: 'y', c: true },
  )
  assert.equal(await p.page.evaluate(`${at('d')}.open`), false)
})

test('a box that starts ticked in a closed details is sent only where the person sees it or ticked it', async () => {
  const q = (id: string, props: object) =>
    n(id, 'field', { props: { label: id, key: id, ...props } })
  const options = ['a', 'b'].map(value => ({ value, label: value }))
  const s = make({
    look: undefined,
    document: surfaceDoc(
      n('fm', 'form', {
        action: { name: 'save', description: 'Save it' },
        children: [
          n('wrap', 'box', {
            children: [
              n('d', 'details', {
                props: { summary: 'More' },
                children: [
                  n('in', 'box', {
                    children: [
                      q('news', {
                        name: 'message',
                        input: 'checkbox',
                        checked: true,
                      }),
                      q('sw', { name: 'name', input: 'switch', checked: true }),
                      q('off', { name: 'subject', input: 'checkbox' }),
                      q('rad', { input: 'radio', options, value: 'b' }),
                      q('sel', { input: 'select', options, value: 'b' }),
                    ],
                  }),
                ],
              }),
            ],
          }),
          n('b', 'button', { props: { label: 'Send' } }),
        ],
      }),
    ),
  })
  const at = (id: string) => `window.root.querySelector('[data-id="${id}"]')`
  const click = (id: string) =>
    p.page.evaluate(`${at(id)}.querySelector('input').click()`)
  const open = (on: boolean) => p.page.evaluate(`${at('d')}.open = ${on}`)
  const sent = async () => {
    await p.page.evaluate(`${at('b')}.click()`)
    return (await p.events())
      .map(e => (e as { input?: object }).input)
      .filter(Boolean)
      .at(-1)
  }
  const rest = { off: false, rad: 'b', sel: 'b' }
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  assert.deepEqual(await sent(), rest, 'never opened')
  await open(true)
  assert.deepEqual(await sent(), { ...rest, news: true, sw: true }, 'open')
  await open(false)
  assert.deepEqual(await sent(), rest, 'opened and left')
  await open(true)
  for (const id of ['news', 'sw']) await click(id)
  await open(false)
  assert.deepEqual(
    await sent(),
    { ...rest, news: false, sw: false },
    'unticked',
  )
  await open(true)
  for (const id of ['news', 'sw', 'off']) await click(id)
  await open(false)
  assert.deepEqual(
    await sent(),
    { news: true, sw: true, off: true, rad: 'b', sel: 'b' },
    'ticked by hand',
  )
  // a reset puts the first tick back, which is not the person's
  const r = s.apply([{ op: 'reset', id: 'fm' }])
  assert.ok(r.ok, JSON.stringify(r))
  await p.send(r.patch)
  assert.deepEqual(await sent(), rest, 'after a reset')
})

test('a box ticked while it showed holds the form back once a state, a width or the scheme hides it', async () => {
  const wide = (px: number) =>
    p.page.evaluate(`document.querySelector('#host').style.width = '${px}px'`)
  const ways: [name: string, style: object, hide: () => Promise<unknown>][] = [
    [
      'a state',
      { when: [{ state: 'more', is: 'on', decl: { hidden: true } }] },
      () => press('hide', '1'),
    ],
    [
      'a width',
      { when: [], atWidth: [{ min: 900, decl: { hidden: true } }] },
      () => wide(1200),
    ],
    [
      'the dark scheme',
      { when: [], dark: { hidden: true } },
      () => p.page.setScheme('dark'),
    ],
  ]
  try {
    for (const [name, style, hide] of ways) {
      const s = make({
        look: undefined,
        document: asking({ name: 'message', input: 'checkbox' }, style, false),
        data: rows(A, B),
      })
      await p.page.setScheme('light')
      await p.load()
      await p.mount()
      await p.send(s.snapshot())
      await wide(600)
      const box = `${el('fm', '1')}.querySelector('label input')`
      await p.page.evaluate(`${box}.click()`)
      assert.deepEqual(await press('b', '1'), [{ q: true }], name)
      await hide()
      assert.deepEqual(
        await p.page.evaluate(`[${box}.checked, ${box}.checkVisibility()]`),
        [true, false],
        name,
      )
      assert.deepEqual(await press('b', '1'), [], name)
    }
  } finally {
    await p.page.setScheme('light')
  }
})

const alert = () =>
  p.page.evaluate<unknown>(`(() => {
    const all = [...window.root.querySelectorAll('[role=alert]')]
    return all.map(e => [e.textContent, e.checkVisibility(), getComputedStyle(e).direction, e.parentElement.dataset.id])
  })()`)
const by = (id: string) =>
  p.page.evaluate(`window.root.querySelector('[data-id="${id}"]').click()`)

test('a form that a hidden box holds back says so, in the words of the surface, until it may be sent', async () => {
  const s = make({
    look: undefined,
    document: heldForm({ missing: 'أجب عن هذا:' }),
  })
  // an open page of beta.10 is not sent the attribute
  assert.equal(s.snapshot().nodes.fm!.attrs['data-missing'], undefined)
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  assert.deepEqual(await alert(), [])
  const said = [['أجب عن هذا: I agree', true, 'rtl', 'fm']]
  for (let i = 0; i < 2; i++) {
    await by('b')
    assert.deepEqual(await alert(), said, 'said once')
  }
  // a patch of something else leaves it
  const other = s.apply([
    { op: 'setProps', id: 'show', props: { label: 'More' } },
  ])
  assert.ok(other.ok)
  await p.send(other.patch)
  assert.deepEqual(await alert(), said)
  assert.deepEqual(
    (await p.events()).filter(e => (e as { kind: string }).kind === 'submit'),
    [],
  )
  // the box shows
  await by('show')
  assert.deepEqual(await alert(), [])
  // at a box that shows the browser speaks
  await by('b')
  assert.deepEqual(await alert(), [])
  // hidden again, and a patch says that it need not be ticked
  await by('show')
  await by('b')
  assert.deepEqual(await alert(), said)
  const free = s.apply([
    { op: 'setProps', id: 'agree', props: { required: false } },
  ])
  assert.ok(free.ok, JSON.stringify(free))
  await p.send(free.patch)
  assert.deepEqual(await alert(), [])
  await by('b')
  assert.equal(
    (await p.events()).filter(e => (e as { kind: string }).kind === 'submit')
      .length,
    1,
  )
})

test("with no words of its own the message is the browser's with the name of the box, and it goes with the box", async () => {
  const s = make({ look: undefined, document: heldForm() })
  const before = p.page.errors.length
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  await by('b')
  const [[words, , dir]] = (await alert()) as [[string, boolean, string]]
  assert.match(words, /^\S.+ I agree$/)
  assert.equal(dir, 'ltr')
  const gone = s.apply([{ op: 'remove', id: 'agree' }])
  assert.ok(gone.ok, JSON.stringify(gone))
  await p.send(gone.patch)
  assert.deepEqual(await alert(), [])
  assert.deepEqual(p.page.errors.slice(before), [])
})

test('the message goes when another surface is drawn in its place', async () => {
  const labels = { missing: 'Answer this:' }
  const one = make({
    look: undefined,
    id: 'one',
    document: heldForm(labels),
  })
  const two = make({
    look: undefined,
    id: 'two',
    document: heldForm(labels, { label: 'I am Bob and agree' }),
  })
  await p.load()
  await p.mount()
  await p.send(one.snapshot())
  await by('b')
  assert.equal(((await alert()) as unknown[]).length, 1)
  await p.send(two.snapshot())
  assert.deepEqual(await alert(), [])
  await by('b')
  assert.deepEqual(await alert(), [
    ['Answer this: I am Bob and agree', true, 'rtl', 'fm'],
  ])
})

test('the message goes with what was typed when the form is reset, and stays when another field is', async () => {
  const s = make({
    look: undefined,
    document: heldForm({ missing: 'Answer:' }),
  })
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  const typed = `window.root.querySelector('[data-key=q]').value`
  for (const [id, left] of [
    ['q', 1],
    ['fm', 0],
  ] as const) {
    await p.page.evaluate(`${typed} = 'Ann'`)
    await by('b')
    assert.equal(((await alert()) as unknown[]).length, 1)
    const reset = s.apply([{ op: 'reset', id }])
    assert.ok(reset.ok, JSON.stringify(reset))
    await p.send(reset.patch)
    assert.equal(await p.page.evaluate(typed), '')
    assert.equal(((await alert()) as unknown[]).length, left, id)
  }
})

test("a box that was ticked and then hidden, or is disabled, has the browser's message too", async () => {
  for (const how of ['checked', 'disabled']) {
    const s = make({ look: undefined, document: heldForm() })
    await p.load()
    await p.mount()
    await p.send(s.snapshot())
    await by('show')
    await p.page.evaluate(
      `window.root.querySelector('[type=checkbox]').${how} = true`,
    )
    await by('show')
    await by('b')
    const [[words]] = (await alert()) as [[string]]
    assert.match(words, /^\S.+ I agree$/, how)
    // the box itself is as the person left it
    assert.equal(
      await p.page.evaluate(
        `window.root.querySelector('[type=checkbox]').${how}`,
      ),
      true,
    )
  }
})

test('the message names the box by its label alone, or by its placeholder', async () => {
  const under = { hint: 'You can change it later', error: 'Please agree' }
  for (const box of [
    under,
    { label: '', placeholder: 'I agree' },
    { label: '', placeholder: 'I agree', ...under },
  ]) {
    const s = make({
      look: undefined,
      document: heldForm({ missing: 'Answer this:' }, box),
    })
    await p.load()
    await p.mount()
    await p.send(s.snapshot())
    await by('b')
    const [[words]] = (await alert()) as [[string]]
    assert.equal(words, 'Answer this: I agree', JSON.stringify(box))
  }
})

test('a question that the row hides inside a closed details does not hold the form back', async () => {
  const doc = asking({ name: 'subject' }, HIDDEN[0]![1], false)
  const fold = (w: Node): Node =>
    w.id === 'q'
      ? n('wrap', 'box', {
          children: [
            n('d', 'details', {
              props: { summary: 'More' },
              children: [n('in', 'box', { children: [w] })],
            }),
          ],
        })
      : { ...w, ...(w.children && { children: w.children.map(fold) }) }
  doc.pages[0]!.root = fold(doc.pages[0]!.root)
  const s = make({ look: undefined, document: doc, data: rows(A, B) })
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  assert.deepEqual(await press('b', '1'), [{}])
  assert.deepEqual(await press('b', '2'), [])
})
