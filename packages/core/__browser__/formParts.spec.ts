// What a form and a state do together in Chrome: words that follow a state, questions that follow an answer, what is said and what is sent.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { node, text } from '../__tests__/kit.ts'
import { API_VERSION, type Node } from '../src/index.ts'
import { counter, island, registryWith } from '../__tests__/islandKit.ts'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../tools/src/measure/browser.ts'
import { hover, openDoc } from './openDoc.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const button = (id: string, props: object, more: object = {}): Node =>
  ({ ...node(id, 'button'), props, ...more }) as Node
const set = (state: string, to: string) => ({
  on: [{ on: 'click', do: { set: state, to } }],
})

test('a text and a button change their words with a state', async () => {
  const price = text('price', '£12 a month')
  await openDoc(
    browser,
    [
      {
        ...node('offer', 'column', [
          button(
            'yearly',
            { label: 'Yearly' },
            {
              ...set('bill', 'y'),
              style: {
                when: [
                  {
                    state: 'bill',
                    is: 'y',
                    props: { label: 'Yearly, chosen' },
                  },
                ],
              },
            },
          ),
          {
            ...price,
            style: {
              when: [
                {
                  state: 'bill',
                  is: 'y',
                  props: { runs: [{ text: '£120 a year' }] },
                },
              ],
            },
          },
        ]),
        state: [{ name: 'bill', values: ['m', 'y'], initial: 'm' }],
      },
    ],
    {},
    async p => {
      const read = `[document.querySelector('main button').innerText, document.querySelector('main p').innerText]`
      assert.deepEqual(await p.evaluate(read), ['Yearly', '£12 a month'])
      await p.evaluate(`document.querySelector('main button').click()`)
      assert.deepEqual(await p.evaluate(read), [
        'Yearly, chosen',
        '£120 a year',
      ])
    },
  )
})

const field = (id: string, props: object, style?: object): Node =>
  ({
    ...node(id, 'field'),
    props: { label: id, post: id, ...props },
    ...(style && { style }),
  }) as Node
const yesNo = ['yes', 'no'].map(value => ({ value, label: value }))
const when = (state: string, is: string) => ({
  base: { hidden: true },
  when: [{ state, is, decl: { hidden: false } }],
})
const CLOSED = {
  name: 'closed',
  values: ['none', 'yes', 'no'],
  initial: 'none',
  follows: 'closed',
}
const q = (name: string) => `document.querySelector('[name=${name}]')`
const pick = (value: string) =>
  `document.querySelector('[type=radio][value=${value}]').click()`
const type = (name: string, value: string) =>
  `(e => { e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event('input', { bubbles: true })) })(${q(name)})`
const shows = (name: string) => `${q(name)}.checkVisibility()`
/** What the browser would post: `sent` stays undefined while it holds the form back. */
const watch = `addEventListener('submit', e => { e.preventDefault(); window.sent = Object.fromEntries(new FormData(e.target)) })`
const send = `(window.sent = undefined, document.querySelector('[type=submit]').click(), window.sent)`
const next = `document.querySelector('#nx, [data-valid]').click()`
const step = `document.querySelector('form').getAttribute('data-s-step')`
/** Two steps with `valid`. The first asks a question, and its answer "yes" asks for the hours, which are then required. */
const street = (more: object = {}): Node =>
  ({
    ...node('fm', 'form', [
      {
        ...node('one', 'column', [
          field('closed', { input: 'radio', options: yesNo }),
          field('hours', { required: true }, when('closed', 'yes')),
        ]),
        style: when('step', 'one'),
      },
      {
        ...node('two', 'column', [field('phone', { input: 'tel' })]),
        style: when('step', 'two'),
      },
      button(
        'nx',
        { label: 'Next' },
        { on: [{ on: 'click', do: { set: 'step', to: 'two', valid: true } }] },
      ),
      button('go', { label: 'Send', type: 'submit' }),
    ]),
    props: { formId: 'F' },
    required: false,
    state: [{ name: 'step', values: ['one', 'two'], initial: 'one' }, CLOSED],
    ...more,
  }) as Node

test('a question that an answer hides is not sent, not checked and does not hold the form', async () => {
  await openDoc(browser, [street()], {}, async p => {
    await p.evaluate(watch)
    assert.equal(await p.evaluate(shows('hours')), false)
    // hidden and required: Next and Send both go
    await p.evaluate(next)
    assert.equal(await p.evaluate(step), 'two')
    const first = (await p.evaluate(send)) as Record<string, string>
    assert.ok(first && !('hours' in first), JSON.stringify(first))
    assert.equal(first.phone, '')
    // typed, then hidden: the answer stays behind, and comes back with the question
    await p.evaluate(pick('yes'))
    await p.evaluate(type('hours', '9 to 5'))
    // the field in the step that is not open is sent, as before
    assert.equal(
      ((await p.evaluate(send)) as Record<string, string>).hours,
      '9 to 5',
    )
    await p.evaluate(pick('no'))
    const no = (await p.evaluate(send)) as Record<string, string>
    assert.equal(no.closed, 'no')
    assert.ok(!('hours' in no), JSON.stringify(no))
    await p.evaluate(pick('yes'))
    assert.equal(await p.evaluate(`${q('hours')}.value`), '9 to 5')
  })
})

test('a question that shows holds its step and the form, also from another step', async () => {
  await openDoc(browser, [street()], {}, async p => {
    await p.evaluate(watch)
    await p.evaluate(pick('yes'))
    assert.equal(await p.evaluate(shows('hours')), true)
    await p.evaluate(next)
    assert.equal(await p.evaluate(step), 'one')
    assert.equal(await p.evaluate('document.activeElement.name'), 'hours')
    await p.evaluate(type('hours', '9'))
    await p.evaluate(next)
    assert.equal(await p.evaluate(step), 'two')
    await p.evaluate(type('hours', ''))
    assert.equal(await p.evaluate(send), undefined)
    assert.equal(await p.evaluate(step), 'one')
    assert.equal(await p.evaluate('document.activeElement.name'), 'hours')
  })
})

/** A yes or no question, asked when `state` is yes, and the state that follows its answer. */
const ask = (id: string, state?: string, props: object = {}): Node =>
  field(
    id,
    { input: 'radio', options: yesNo, ...props },
    state ? when(state, 'yes') : undefined,
  )
const after1 = (id: string) => ({
  name: `s${id}`,
  values: ['none', 'yes', 'no'],
  initial: 'none',
  follows: id,
})
const choose = (name: string, value: string) =>
  `document.querySelector('[name=${name}][value=${value}]').click()`
/** Six questions side by side, each asked after a yes to the one before it; the last is a required text. */
const CHAIN = ['a', 'b', 'c', 'd', 'e', 'f']
const chain = (order: (nodes: Node[]) => Node[]): Node =>
  ({
    ...node('fm', 'form', [
      ...order([
        ...CHAIN.map((id, i) => ask(id, i ? `s${CHAIN[i - 1]}` : undefined)),
        field('last', { required: true }, when('sf', 'yes')),
      ]),
      button('go', { label: 'Send', type: 'submit' }),
    ]),
    props: { formId: 'F' },
    required: false,
    state: CHAIN.map(after1),
  }) as Node

test('when a question hides, every question that waits for its answer hides too, in any order and number', async () => {
  for (const order of [(n: Node[]) => n, (n: Node[]) => [...n].reverse()])
    await openDoc(browser, [chain(order)], {}, async p => {
      await p.evaluate(watch)
      for (const id of CHAIN) {
        assert.equal(await p.evaluate(shows(id)), true, id)
        await p.evaluate(choose(id, 'yes'))
      }
      await p.evaluate(type('last', 'x'))
      assert.deepEqual(await p.evaluate(send), {
        form: 'F',
        website: '',
        ...Object.fromEntries(CHAIN.map(id => [id, 'yes'])),
        last: 'x',
      })
      await p.evaluate(`${q('last')}.value = ''`)
      // the first answer alone changes: all the others go at once, and the last one is not required
      await p.evaluate(choose('a', 'no'))
      for (const id of [...CHAIN.slice(1), 'last'])
        assert.equal(await p.evaluate(shows(id)), false, id)
      assert.deepEqual(await p.evaluate(send), {
        form: 'F',
        website: '',
        a: 'no',
      })
      // the answers were kept, and come back with their questions
      await p.evaluate(choose('a', 'yes'))
      assert.equal(await p.evaluate(shows('last')), true)
      assert.equal(await p.evaluate(send), undefined)
    })
})

test('a tick, a select and a text that hide give no answer either', async () => {
  const kinds: [object, object, string, string][] = [
    [
      { input: 'checkbox' },
      { values: 'on-off', initial: 'off' },
      'on',
      `${q('b')}.click()`,
    ],
    [
      { input: 'select', options: yesNo },
      { values: ['none', 'yes', 'no'], initial: 'none' },
      'yes',
      `(e => { e.value = 'yes'; e.dispatchEvent(new Event('change', { bubbles: true })) })(${q('b')})`,
    ],
    [{}, { values: 'on-off', initial: 'off' }, 'on', type('b', 'words')],
  ]
  for (const [props, state, is, answer] of kinds)
    await openDoc(
      browser,
      [
        {
          ...node('fm', 'form', [
            ask('a'),
            field('b', props, when('sa', 'yes')),
            field('c', { required: true }, when('sb', is)),
            button('go', { label: 'Send', type: 'submit' }),
          ]),
          props: { formId: 'F' },
          required: false,
          state: [after1('a'), { name: 'sb', follows: 'b', ...state }],
        } as Node,
      ],
      {},
      async p => {
        await p.evaluate(watch)
        await p.evaluate(choose('a', 'yes'))
        await p.evaluate(answer)
        assert.equal(await p.evaluate(shows('c')), true)
        await p.evaluate(choose('a', 'no'))
        assert.equal(await p.evaluate(shows('c')), false)
        assert.deepEqual(await p.evaluate(send), {
          form: 'F',
          website: '',
          a: 'no',
        })
      },
    )
})

test('of two when entries that both hold, the later one gives the words', async () => {
  const words = (state: string, to: string) => ({
    state,
    is: 'on',
    props: { runs: [{ text: to }] },
  })
  await openDoc(
    browser,
    [
      {
        ...node('h', 'column', [
          button('b1', { label: 'One' }, set('one', 'on')),
          button('b2', { label: 'Two' }, set('two', 'on')),
          {
            ...text('t', 'none'),
            style: { when: [words('one', 'first'), words('two', 'second')] },
          } as Node,
        ]),
        state: ['one', 'two'].map(name => ({
          name,
          values: 'on-off' as const,
          initial: 'off',
        })),
      } as Node,
    ],
    {},
    async p => {
      const read = `document.querySelector('main p').innerText`
      const press = (n: number) =>
        p.evaluate(`document.querySelectorAll('main button')[${n}].click()`)
      assert.equal(await p.evaluate(read), 'none')
      await press(0)
      assert.equal(await p.evaluate(read), 'first')
      await press(1)
      assert.equal(await p.evaluate(read), 'second')
    },
  )
})

test('a state follows each kind of control, and a block, by what is filled and right', async () => {
  const maybe = ['yes', 'no', 'maybe'].map(value => ({ value, label: value }))
  const onOff = (name: string, follows: string) => ({
    name,
    values: 'on-off',
    initial: 'off',
    follows,
  })
  await openDoc(
    browser,
    [
      {
        ...node('fm', 'form', [
          node('blk', 'column', [
            ask('a'),
            field('h', { input: 'email', required: true }, when('sa', 'yes')),
            field('em', { input: 'email', required: true }),
          ]),
          field('sel', { input: 'select', options: yesNo }),
          field('r', { input: 'radio', options: maybe }),
          field('dis', { disabled: true }, when('sa', 'yes')),
          {
            ...node('out', 'column', [field('in', {}, when('sr', 'yes'))]),
            style: when('sa', 'yes'),
          } as Node,
          field(
            'lock',
            {},
            {
              when: [{ state: 'sr', is: 'yes', props: { disabled: true } }],
            },
          ),
          button('go', { label: 'Send', type: 'submit' }),
        ]),
        props: { formId: 'F' },
        required: false,
        state: [
          onOff('ok', 'blk'),
          onOff('mail', 'em'),
          after1('a'),
          after1('sel'),
          after1('r'),
        ],
      } as Node,
    ],
    {},
    async p => {
      await p.evaluate(watch)
      const is = (state: string) =>
        p.evaluate(
          `document.querySelector('main form').dataset['s-${state}'.replace(/-(.)/g, (_, c) => c.toUpperCase())]`,
        )
      const off = (name: string) => p.evaluate(`${q(name)}.disabled`)
      // a text that is filled but wrong is not right
      await p.evaluate(type('em', 'ada'))
      assert.deepEqual([await is('mail'), await is('ok')], ['off', 'off'])
      // the block is right although the question in it that hides is required and empty
      await p.evaluate(type('em', 'ada@a.example'))
      assert.deepEqual([await is('mail'), await is('ok')], ['on', 'on'])
      await p.evaluate(choose('a', 'yes'))
      assert.equal(await is('ok'), 'off')
      await p.evaluate(type('h', 'x@a.example'))
      assert.equal(await is('ok'), 'on')
      // what is wrong in it counts no more once it hides
      await p.evaluate(type('h', 'x'))
      assert.equal(await is('ok'), 'off')
      await p.evaluate(choose('a', 'no'))
      assert.equal(await is('ok'), 'on')
      await p.evaluate(choose('a', 'yes'))
      // a select, and an option the state has no value for
      await p.evaluate(type('sel', 'yes'))
      assert.equal(await is('ssel'), 'yes')
      await p.evaluate(choose('r', 'maybe'))
      assert.equal(await is('sr'), 'none')
      // a field its author switched off stays off when its question shows
      assert.equal(await off('dis'), true)
      // a when entry switches a field off, and it is not sent
      assert.equal(await off('lock'), false)
      await p.evaluate(choose('r', 'yes'))
      assert.equal(await off('lock'), true)
      // of two blocks that hide a field, each is enough
      assert.equal(await off('in'), false)
      await p.evaluate(choose('a', 'no'))
      assert.equal(await off('in'), true)
      await p.evaluate(`${q('em')}.value = 'b@a.example'`)
      assert.deepEqual(await p.evaluate(send), {
        form: 'F',
        website: '',
        a: 'no',
        em: 'b@a.example',
        sel: 'yes',
        r: 'yes',
      })
      // a page kept in memory is looked at again when it comes back
      await p.evaluate(
        `(document.querySelector('[name=a][value=yes]').checked = true, dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))`,
      )
      assert.equal(await is('sa'), 'yes')
      // a form that comes later, with controls named like the methods of a form
      await p.evaluate(`document.querySelector('main').insertAdjacentHTML('beforeend', \`
        <form id="new" data-w='[["","",{"o":0}]]' data-s-n="off" data-sf="n:t:off.on"><input name="getAttribute"><input name="querySelectorAll"><input name="setAttribute">
          <label data-fo="t"><input type="checkbox" name="tick"></label>
          <label data-w='[["","",{"o":1}],["s-n","on",{"o":0}]]'><input name="late"></label></form>\`)`)
      assert.equal(await off('late'), true)
      await p.evaluate(`${q('tick')}.click()`)
      assert.equal(await off('late'), false)
    },
  )
})

test('a block that nobody was asked is not filled in; a hidden field in a block that shows is no matter', async () => {
  const onOff = (name: string, follows: string) => ({
    name,
    values: 'on-off' as const,
    initial: 'off',
    follows,
  })
  const inner = node('two', 'column', [
    field('must', { required: true }),
    field('may', { required: true }, when('sb', 'yes')),
    ask('b'),
  ])
  await openDoc(
    browser,
    [
      {
        ...node('fm', 'form', [
          ask('a'),
          { ...node('o1', 'column', [inner]), style: when('sa', 'yes') },
          field('w', { required: true }, when('done', 'on')),
          button('go', { label: 'Send', type: 'submit' }),
        ]),
        props: { formId: 'F' },
        required: false,
        state: [after1('a'), after1('b'), onOff('done', 'two')],
      } as Node,
    ],
    {},
    async p => {
      await p.evaluate(watch)
      assert.equal(await p.evaluate(shows('w')), false, 'nobody was asked')
      assert.deepEqual(await p.evaluate(send), base)
      await p.evaluate(choose('a', 'yes'))
      assert.equal(await p.evaluate(shows('w')), false, 'asked, not filled')
      await p.evaluate(type('must', 'x'))
      assert.equal(await p.evaluate(shows('w')), true, 'filled; "may" hides')
      await p.evaluate(choose('b', 'yes'))
      assert.equal(await p.evaluate(shows('w')), false, '"may" shows')
      await p.evaluate(choose('b', 'no'))
      assert.equal(await p.evaluate(shows('w')), true)
      await p.evaluate(choose('a', 'no'))
      assert.equal(await p.evaluate(shows('w')), false, 'hidden again')
      assert.deepEqual(await p.evaluate(send), { ...base, a: 'no' })
    },
  )
  // a button hides a block in which every field is hidden already: nothing but the block itself changes
  const step = {
    base: { hidden: true },
    when: [
      { state: 'sa', is: 'yes', decl: { hidden: false } },
      { state: 'step', is: 'b', decl: { hidden: true } },
    ],
  }
  await openDoc(
    browser,
    [
      {
        ...node('fm', 'form', [
          ask('a'),
          ask('b'),
          {
            ...node('two', 'column', [field('may', {}, when('sb', 'yes'))]),
            style: step,
          },
          field('w', {}, when('done', 'on')),
          button('nx', { label: 'Next' }, set('step', 'b')),
        ]),
        props: { formId: 'F' },
        required: false,
        state: [
          after1('a'),
          after1('b'),
          onOff('done', 'two'),
          { name: 'step', values: ['a', 'b'], initial: 'a' },
        ],
      } as Node,
    ],
    {},
    async p => {
      await p.evaluate(choose('a', 'yes'))
      assert.equal(await p.evaluate(shows('w')), true)
      await p.evaluate(
        `(document.querySelector('main button').click(), new Promise(r => setTimeout(r, 50)))`,
      )
      assert.equal(await p.evaluate(shows('w')), false)
    },
  )
})

test('a page whose states wait for each other still answers', async () => {
  await openDoc(browser, [street()], {}, async p => {
    // validation refuses such a document; a page may still get one from elsewhere
    await p.evaluate(`document.querySelector('main').insertAdjacentHTML('beforeend', \`
      <form id="loop" data-s-ready="off" data-sf="ready:one1:off.on"><div data-fo="one1" data-f="one1">
        <label><input name="who1"></label>
        <label data-w='[["","",{"o":1}],["s-ready","on",{"o":0}]]'><input name="more1" data-req></label>
      </div></form>\`)`)
    for (const text of ['x', 'xy'])
      await p.evaluate(type('who1', text), { timeout: 4000 })
    assert.equal(await p.evaluate(`1 + 1`, { timeout: 4000 }), 2)
    // and the form beside it still works
    await p.evaluate(pick('yes'))
    assert.equal(await p.evaluate(shows('hours')), true)
  })
})

test('with scripts off the question still shows and hides, and does not hold the form', async () => {
  const form = street({
    state: [CLOSED],
    children: street().children![0]!.children!.concat(
      button('go', { label: 'Send', type: 'submit' }),
    ),
  })
  await openDoc(browser, [form], { scripts: false }, async p => {
    await p.evaluate(watch)
    assert.equal(await p.evaluate(shows('hours')), false)
    // the browser alone sends it, empty: the server checks it
    assert.equal(((await p.evaluate(send)) as Record<string, string>).hours, '')
    await p.evaluate(pick('yes'))
    assert.equal(await p.evaluate(shows('hours')), true)
    await p.evaluate(pick('no'))
    assert.equal(await p.evaluate(shows('hours')), false)
  })
})

/** One of each control in a question asked after yes, each with a choice made in advance. */
const PRESET: Record<string, object> = {
  r: { input: 'range', value: 30 },
  rr: { input: 'radio', options: yesNo, value: 'yes' },
  cc: { input: 'checkbox', checked: true },
  sw: { input: 'switch', checked: true },
  m: { name: 'message', value: 'pre' },
  t: { value: 'words' },
  n: { input: 'number', value: '7' },
  d: { input: 'date', value: '2026-03-21' },
  s: { input: 'select', options: yesNo, value: 'no' },
}
const preset = (): Node =>
  ({
    ...node('fm', 'form', [
      ask('a'),
      ...Object.entries(PRESET).map(([id, props]) =>
        field(id, props, when('sa', 'yes')),
      ),
      button('go', { label: 'Send', type: 'submit' }),
    ]),
    props: { formId: 'F' },
    required: false,
    state: [after1('a')],
  }) as Node
const base = { form: 'F', website: '' }
const ALL = {
  r: '30',
  rr: 'yes',
  cc: 'on',
  sw: 'on',
  m: 'pre',
  t: 'words',
  n: '7',
  d: '2026-03-21',
  s: 'no',
}

test('with scripts off a question nobody was asked sends no choice made in advance', async () => {
  await openDoc(browser, [preset()], { scripts: false }, async p => {
    await p.evaluate(watch)
    const empty = { r: '30', m: '', t: '', n: '', d: '', s: '' }
    // a range cannot be empty; what is typed or picked is sent empty; no tick and no radio is sent
    assert.deepEqual(await p.evaluate(send), { ...base, ...empty })
    await p.evaluate(choose('a', 'no'))
    assert.deepEqual(await p.evaluate(send), { ...base, a: 'no', ...empty })
  })
})

test('a text that is there before its question shows is not replaced by the one made in advance', async () => {
  await openDoc(browser, [preset()], {}, async p => {
    await p.evaluate(watch)
    // no event, as when the browser gives a text back
    await p.evaluate(`void (${q('t')}.value = 'typed before')`)
    await p.evaluate(choose('a', 'yes'))
    assert.equal(await p.evaluate(`${q('t')}.value`), 'typed before')
  })
})

test('a choice made in advance is there when its question first shows, and stays as the visitor leaves it', async () => {
  await openDoc(browser, [preset()], {}, async p => {
    await p.evaluate(watch)
    assert.deepEqual(await p.evaluate(send), base)
    await p.evaluate(choose('a', 'yes'))
    assert.deepEqual(await p.evaluate(send), { ...base, a: 'yes', ...ALL })
    await p.evaluate(`${q('cc')}.click()`)
    await p.evaluate(type('t', 'mine'))
    await p.evaluate(type('m', ''))
    await p.evaluate(choose('a', 'no'))
    assert.deepEqual(await p.evaluate(send), { ...base, a: 'no' })
    await p.evaluate(choose('a', 'yes'))
    const { cc, ...rest } = ALL
    assert.equal(cc, 'on')
    assert.deepEqual(await p.evaluate(send), {
      ...base,
      a: 'yes',
      ...rest,
      t: 'mine',
      m: '',
    })
    // a reset gives them back
    await p.evaluate(`document.querySelector('main form').reset()`)
    await p.evaluate(`new Promise(r => setTimeout(r, 20))`)
    await p.evaluate(choose('a', 'yes'))
    assert.deepEqual(await p.evaluate(send), { ...base, a: 'yes', ...ALL })
  })
})

test('a live form leaves a hidden answer out', async () => {
  const live = street({
    props: {},
    state: [CLOSED],
    live: {
      source: 'save',
      load: 'submit',
      send: { closed: { field: 'closed' }, hours: { field: 'hours' } },
    },
    children: [
      {
        ...node('closed', 'field'),
        props: {
          label: 'Closed',
          input: 'radio',
          options: yesNo,
          key: 'closed',
        },
      } as Node,
      {
        ...node('hours', 'field'),
        props: { label: 'Hours', required: true, key: 'hours' },
        style: when('closed', 'yes'),
      } as Node,
      button('go', { label: 'Send', type: 'submit' }),
    ],
  })
  await openDoc(
    browser,
    [live],
    {
      site: {
        backends: [{ name: 'api', url: 'https://api.example' }],
        liveSources: [
          { name: 'save', backend: 'api', path: '/save', method: 'POST' },
        ],
      },
    },
    async p => {
      const bodies = async () => {
        await p.evaluate(`document.querySelector('[type=submit]').click()`)
        await p.evaluate(`new Promise(r => setTimeout(r, 50))`)
        return p.evaluate('window.bodies')
      }
      await p.evaluate(
        `window.bodies = []; window.fetch = async (u, o) => (bodies.push(o.body), new Response('{}', { headers: { 'content-type': 'application/json' } }))`,
      )
      const hours = `document.querySelector('[data-key=hours]')`
      await p.evaluate(pick('yes'))
      await p.evaluate(
        `${hours}.value = '9'; ${hours}.dispatchEvent(new Event('input', { bubbles: true }))`,
      )
      await p.evaluate(pick('no'))
      const sent = (await bodies()) as string[]
      assert.deepEqual(
        sent.map(x => JSON.parse(x)),
        [{ closed: 'no' }],
      )
    },
  )
})

test('a button waits for its step to be right; one row of sizes serves every colour; the current step is marked', async () => {
  const size = button(
    'm',
    { label: 'M' },
    {
      style: {
        when: [
          { state: 'colour', is: 'moss', props: { disabled: true } },
          { state: 'colour', is: 'clay', props: { current: true } },
        ],
      },
    },
  )
  await openDoc(
    browser,
    [
      {
        ...node('shop', 'column', [
          size,
          button('clay', { label: 'Clay' }, set('colour', 'clay')),
          button('moss', { label: 'Moss' }, set('colour', 'moss')),
        ]),
        state: [{ name: 'colour', values: ['moss', 'clay'], initial: 'moss' }],
      },
      {
        ...node('fm', 'form', [
          node('one', 'column', [
            field('who', { required: true }),
            field('mail', { input: 'email' }),
          ]),
          button(
            'go',
            { label: 'Send', type: 'submit', disabled: true },
            {
              style: {
                when: [
                  { state: 'ready', is: 'on', props: { disabled: false } },
                ],
              },
            },
          ),
        ]),
        props: { formId: 'F' },
        required: false,
        state: [
          { name: 'ready', values: 'on-off', initial: 'off', follows: 'one' },
        ],
      } as Node,
    ],
    {},
    async p => {
      const [m, clay, moss, go] = [0, 1, 2, 3].map(
        i => `document.querySelectorAll('main button')[${i}]`,
      )
      const look = `[${m}.disabled, ${m}.getAttribute('aria-current')]`
      assert.deepEqual(await p.evaluate(look), [true, null])
      await p.evaluate(`${clay}.click()`)
      await p.evaluate(`new Promise(r => setTimeout(r))`)
      assert.deepEqual(await p.evaluate(look), [false, 'page'])
      await p.evaluate(`${moss}.click()`)
      await p.evaluate(`new Promise(r => setTimeout(r))`)
      assert.deepEqual(await p.evaluate(look), [true, null])
      assert.equal(await p.evaluate(`${go}.disabled`), true)
      await p.evaluate(type('who', 'Ada'))
      await p.evaluate(`new Promise(r => setTimeout(r))`)
      assert.equal(await p.evaluate(`${go}.disabled`), false)
      await p.evaluate(type('mail', 'not one'))
      await p.evaluate(`new Promise(r => setTimeout(r))`)
      assert.equal(await p.evaluate(`${go}.disabled`), true)
      await p.evaluate(`document.querySelector('form').reset()`)
      await p.evaluate(`new Promise(r => setTimeout(r, 20))`)
      assert.equal(await p.evaluate(`${go}.disabled`), true)
    },
  )
})

test('an act is offered while the visitor is signed in, and other words of the mark stay', async () => {
  const act = (name: string) => ({
    name,
    description: `Does ${name}.`,
    class: 'read' as const,
  })
  const registry = registryWith(counter({ acts: [act('times'), act('book')] }))
  registry.use({
    name: 'agent',
    version: 1,
    api: [API_VERSION],
    runs: ['build', 'browser'],
    trust: 'in-page',
    toolScript: { code: '1', table: 2 },
  })
  await openDoc(
    browser,
    [
      island(
        'chart',
        {},
        {
          acts: [
            'times',
            { act: 'book', when: { state: 'site.signed', is: 'true' } },
          ],
        },
      ),
      button(
        'in',
        { label: 'Sign in' },
        {
          on: [{ on: 'click', do: { value: 'signed', to: true } }],
        },
      ),
      button(
        'out',
        { label: 'Sign out' },
        {
          on: [{ on: 'click', do: { value: 'signed', to: false } }],
        },
      ),
    ],
    {
      registry,
      site: {
        agents: { tools: true },
        values: [
          { name: 'signed', type: 'boolean', initial: false, keep: 'view' },
        ],
      },
    },
    async p => {
      const mark = `document.querySelector('[data-t]')`
      const after = async (i: number) => {
        await p.evaluate(
          `document.querySelectorAll('main button')[${i}].click()`,
        )
        await p.evaluate(`new Promise(r => setTimeout(r, 20))`)
        return p.evaluate(`${mark}.getAttribute('data-t')`)
      }
      assert.equal(await p.evaluate(`${mark}.getAttribute('data-t')`), 'times')
      await p.evaluate(`${mark}.setAttribute('data-t', 'times other')`)
      const n = (await p.evaluate(
        `[...document.querySelectorAll('main button')].findIndex(b => b.textContent === 'Sign in')`,
      )) as number
      assert.equal(await after(n), 'times other book')
      assert.equal(await after(n + 1), 'times other')
    },
  )
})

test('a bound field follows its value until the visitor changes it, and again after a reset', async () => {
  const bound = (id: string, props: object, bind: object) =>
    ({ ...field(id, props), bind }) as Node
  const value = (name: string) => ({ from: 'value', field: name })
  const options = ['s', 'm'].map(v => ({ value: v, label: v }))
  await openDoc(
    browser,
    [
      {
        ...node('fm', 'form', [
          bound('mail', { input: 'email' }, { value: value('email') }),
          bound('size', { input: 'radio', options }, { value: value('size') }),
          bound('fit', { input: 'select', options }, { value: value('size') }),
          bound('news', { input: 'checkbox' }, { checked: value('news') }),
          field('note', {}, when('big', 'm')),
        ]),
        props: { formId: 'F' },
        required: false,
        state: [
          { name: 'big', values: ['s', 'm'], initial: 's', follows: 'size' },
        ],
      } as Node,
    ],
    {
      site: {
        values: [
          { name: 'email', type: 'text', initial: '', keep: 'view' },
          { name: 'size', type: 'text', initial: 's', keep: 'view' },
          { name: 'news', type: 'boolean', initial: false, keep: 'view' },
        ],
      },
    },
    async p => {
      const read = `(f => [f.mail.value, f.size.value, f.fit.value, f.news.checked])(document.querySelector('form').elements)`
      const store = async (name: string, to: unknown) => {
        await p.evaluate(`__culm.set('${name}', ${JSON.stringify(to)})`)
        await p.evaluate(`new Promise(r => setTimeout(r, 10))`)
      }
      assert.deepEqual(await p.evaluate(read), ['', 's', 's', false])
      await store('email', 'ada@a.example')
      await store('size', 'm')
      await store('news', true)
      assert.deepEqual(await p.evaluate(read), [
        'ada@a.example',
        'm',
        'm',
        true,
      ])
      // what follows the field follows it too
      assert.equal(await p.evaluate(shows('note')), true)
      await p.evaluate(type('mail', 'mine@a.example'))
      await store('email', 'late@a.example')
      assert.equal(await p.evaluate(`${q('mail')}.value`), 'mine@a.example')
      await p.evaluate(`document.querySelector('form').reset()`)
      await p.evaluate(`new Promise(r => setTimeout(r, 10))`)
      assert.deepEqual(await p.evaluate(read), [
        'late@a.example',
        'm',
        'm',
        true,
      ])
    },
  )
})

test('a page the visitor comes back to has what they typed, in a question that was asked and over a bound value', async () => {
  const bound = (id: string, props: object = {}) =>
    ({
      ...field(id, props),
      bind: { value: { from: 'value', field: 'city' } },
    }) as Node
  const options = ['oslo', 'rome', 'bonn'].map(v => ({ value: v, label: v }))
  await openDoc(
    browser,
    [
      {
        ...node('fm', 'form', [
          ask('a'),
          field('x', {}, when('sa', 'yes')),
          field('cc', { input: 'checkbox', checked: true }, when('sa', 'yes')),
          bound('over'),
          bound('pick', { input: 'select', options }),
          bound('rad', { input: 'radio', options }),
          bound('left'),
          field('day', { input: 'date', calendar: 'persian' }),
        ]),
        props: { formId: 'F' },
        required: false,
        state: [after1('a')],
      } as Node,
    ],
    {
      site: {
        values: [{ name: 'city', type: 'text', initial: 'oslo', keep: 'tab' }],
      },
    },
    async p => {
      const set = (to: string) =>
        p.evaluate(
          `(__culm.set('city', '${to}'), new Promise(r => setTimeout(r, 20)))`,
        )
      const read = `(f => [f.a.value, f.x.value, f.cc.checked, f.over.value, f.pick.value, f.rad.value, f.left.value, f.day.value, ...[...f.day.closest('label').querySelectorAll('select')].map(s => s.value)])(document.querySelector('main form').elements)`
      await set('rome')
      await p.evaluate(choose('a', 'yes'))
      await p.evaluate(`${q('cc')}.click()`)
      await p.evaluate(type('x', 'mine'))
      await p.evaluate(type('over', 'bonn'))
      await p.evaluate(type('pick', 'bonn'))
      await p.evaluate(choose('rad', 'bonn'))
      for (const [at, to] of [
        [0, 2],
        [1, 3],
        [2, 1405],
      ])
        await p.evaluate(
          `(s => { s.value = ${to}; s.dispatchEvent(new Event('change', { bubbles: true })) })(${q('day')}.closest('label').querySelectorAll('select')[${at}])`,
        )
      const day = await p.evaluate(`${q('day')}.value`)
      assert.match(String(day), /^2026-05-/)
      const mine = [
        'yes',
        'mine',
        false,
        'bonn',
        'bonn',
        'bonn',
        'rome',
        day,
        '2',
        '3',
        '1405',
      ]
      assert.deepEqual(await p.evaluate(read), mine)
      await p.evaluate(`window.old = 1`)
      assert.ok((await p.goto('about:blank', 5000)).ok)
      await p.evaluate(`void setTimeout(() => history.back(), 10)`)
      let back = false
      for (let n = 0; n < 100 && !back; n++) {
        await new Promise(r => setTimeout(r, 50))
        back = await p
          .evaluate<boolean>(
            `!!window.__culm && document.readyState === 'complete'`,
          )
          .catch(() => false)
      }
      await new Promise(r => setTimeout(r, 200))
      assert.equal(await p.evaluate(`window.old`), undefined, 'loaded anew')
      assert.deepEqual(await p.evaluate(read), mine)
      assert.equal(await p.evaluate(shows('x')), true)
      // a value that changes now goes to the field that was left alone, and to no other
      await set('oslo')
      assert.deepEqual(await p.evaluate(read), [
        ...mine.slice(0, 6),
        'oslo',
        ...mine.slice(7),
      ])
    },
  )
})

/** Leaves the page for another and comes back, until `ready` holds on the page that loads. */
const goBack = async (p: Page, ready: string) => {
  assert.ok((await p.goto('about:blank', 5000)).ok)
  await p.evaluate(`void setTimeout(() => history.back(), 10)`)
  for (let n = 0; n < 200; n++) {
    await new Promise(r => setTimeout(r, 25))
    const ok = await p
      .evaluate<boolean>(`location.protocol === 'https:' && !!(${ready})`)
      .catch(() => false)
    if (ok) return
  }
  assert.fail('the page did not come back')
}
const loaded = `document.readyState === 'complete'`

test('a form nobody changed writes nothing to its history entry, and a box unticked before or after a # link stays unticked after Back, in a browser that fires no `beforeunload`', async () => {
  const box = (id: string) =>
    ({
      ...field(id, { input: 'checkbox' }),
      bind: { checked: { from: 'value', field: 'news' } },
    }) as Node
  await openDoc(
    browser,
    [node('fm', 'form', [box('a'), box('b')])],
    {
      site: {
        values: [
          { name: 'news', type: 'boolean', initial: true, keep: 'view' },
        ],
      },
    },
    async p => {
      const read = `['a', 'b'].map(n => document.querySelector('main form').elements[n].checked)`
      const hash = (go: string) =>
        p.evaluate(
          `new Promise(r => { addEventListener('hashchange', () => setTimeout(r, 20), { once: true }); ${go} })`,
        )
      // with nothing changed by the visitor, nothing is written: not on load, not over a # link, not as the page goes
      await p.evaluate(`__culm.set('news', false)`)
      await p.evaluate(`__culm.set('news', true)`)
      await p.evaluate(
        `(window.n = 0, window.was = history.replaceState, history.replaceState = () => { n++ })`,
      )
      await hash(`location.hash = 'w'`)
      assert.equal(
        await p.evaluate(
          `(dispatchEvent(new Event('beforeunload')), dispatchEvent(new PageTransitionEvent('pagehide')), history.replaceState = was, n)`,
        ),
        0,
      )
      await hash(`history.back()`)
      assert.equal(await p.evaluate(`history.state`), null)
      // an iPhone fires none. A listener added now would run after the page's own and stop nothing, so what that one writes is dropped
      const leave = async () => {
        await p.evaluate(`void (history.replaceState = () => {})`)
        await goBack(p, loaded)
        await new Promise(r => setTimeout(r, 100))
      }
      assert.deepEqual(await p.evaluate(read), [true, true])
      await p.evaluate(`${q('a')}.click()`)
      await hash(`location.hash = 'x'`)
      await leave()
      assert.equal(await p.evaluate(`location.hash`), '#x')
      assert.deepEqual(await p.evaluate(read), [false, true])
      // on to a new entry, a second change there, and back to the entry that knows only the first
      await hash(`location.hash = 'y'`)
      await p.evaluate(`${q('b')}.click()`)
      await hash(`history.back()`)
      await leave()
      assert.equal(await p.evaluate(`location.hash`), '#x')
      assert.deepEqual(await p.evaluate(read), [false, false])
    },
  )
})

test('after Back an unticked box stays unticked and a cleared text empty; what was left alone follows its value', async () => {
  const bound = (id: string, field_: string, props: object = {}) => {
    const k = props && 'input' in props ? 'checked' : 'value'
    return {
      ...field(id, props),
      bind: { [k]: { from: 'value', field: field_ } },
    } as Node
  }
  const asked = when('sa', 'yes')
  await openDoc(
    browser,
    [
      {
        ...node('fm', 'form', [
          ask('a'),
          field('kept', { value: 'pretext' }, asked),
          field('gone', { value: 'pretext' }, asked),
          field('mine', { value: 'pretext' }, asked),
          field('t1', { input: 'checkbox', checked: true }, asked),
          field('t2', { input: 'checkbox', checked: true }, asked),
          field('r1', { input: 'radio', options: yesNo, value: 'no' }, asked),
          field('r2', { input: 'radio', options: yesNo, value: 'no' }, asked),
          bound('offers', 'news', { input: 'checkbox' }),
          bound('same', 'news', { input: 'checkbox' }),
          bound('cleared', 'city'),
          bound('first', 'city'),
          bound('again', 'city'),
          bound('left', 'city'),
          button('go', { label: 'Send', type: 'submit' }),
        ]),
        props: { formId: 'F' },
        required: false,
        state: [after1('a')],
      } as Node,
    ],
    {
      site: {
        values: [
          { name: 'news', type: 'boolean', initial: false, keep: 'tab' },
          { name: 'city', type: 'text', initial: 'oslo', keep: 'tab' },
        ],
      },
    },
    async p => {
      const read = `(f => [...['kept', 'gone', 'mine', 'r1', 'r2', 'cleared', 'first', 'again', 'left'].map(n => f[n].value), ...['t1', 't2', 'offers', 'same'].map(n => f[n].checked)])(document.querySelector('main form').elements)`
      await p.evaluate(
        `(__culm.set('city', 'rome'), __culm.set('news', true), new Promise(r => setTimeout(r, 20)))`,
      )
      await p.evaluate(choose('a', 'yes'))
      await p.evaluate(type('gone', ''))
      await p.evaluate(type('mine', 'my own'))
      await p.evaluate(`(${q('t1')}.click(), ${q('offers')}.click())`)
      await p.evaluate(choose('r1', 'yes'))
      await p.evaluate(type('cleared', ''))
      await p.evaluate(type('first', 'oslo'))
      // the same words as the value, but typed
      await p.evaluate(type('again', 'rome'))
      const mine = [
        ...['pretext', '', 'my own', 'yes', 'no', '', 'oslo', 'rome', 'rome'],
        ...[false, true, false, true],
      ]
      assert.deepEqual(await p.evaluate(read), mine)
      // at once, not only as the page leaves: a browser may end a page without a word
      assert.match(
        JSON.stringify(await p.evaluate(`history.state`)),
        /\["t1",0\].*\["cleared",0\]/,
      )
      // and nothing as the page goes: in WebKit it can land on the entry the visitor steps to
      assert.equal(
        await p.evaluate(
          `(() => { let n = 0; const was = history.replaceState; history.replaceState = () => n++; dispatchEvent(new Event('beforeunload')); dispatchEvent(new PageTransitionEvent('pagehide')); history.replaceState = was; return n })()`,
        ),
        0,
      )
      // a state that is a text is not taken apart
      await p.evaluate(
        `(window.was = history.state, history.replaceState('abc', ''), dispatchEvent(new Event('beforeunload')))`,
      )
      assert.equal(await p.evaluate(`history.state`), 'abc')
      await p.evaluate(`history.replaceState(was, '')`)
      // twice: what came back once is known the second time too
      for (const n of [1, 2]) {
        // another script may take the entry's state for its own
        if (n === 2) await p.evaluate(`history.replaceState({ y: 7 }, '')`)
        await goBack(p, loaded)
        await new Promise(r => setTimeout(r, 100))
        assert.deepEqual(await p.evaluate(read), mine, `Back ${n}`)
      }
      // the history entry says which fields, and nothing that was typed
      const kept = JSON.stringify(await p.evaluate(`history.state`))
      assert.match(kept, /^\{"y":7,.*\["mine",0\]/)
      assert.doesNotMatch(kept, /my own|left|same|kept/)
      // a value that changed while the page was away goes to the field left alone
      await p.evaluate(
        `addEventListener('pagehide', () => sessionStorage.setItem('culm-v-city', '"bonn"'))`,
      )
      await goBack(p, loaded)
      await new Promise(r => setTimeout(r, 100))
      const left = mine.indexOf('rome', mine.indexOf('rome') + 1)
      assert.deepEqual(await p.evaluate(read), mine.with(left, 'bonn'))
      // a reset gives every field to its value and its choice again
      await p.evaluate(
        `(document.querySelector('main form').reset(), new Promise(r => setTimeout(r, 50)))`,
      )
      await p.evaluate(choose('a', 'yes'))
      const fresh = [
        ...[
          'pretext',
          'pretext',
          'pretext',
          'no',
          'no',
          'bonn',
          'bonn',
          'bonn',
          'bonn',
        ],
        ...[true, true, true, true],
      ]
      assert.deepEqual(await p.evaluate(read), fresh)
      await p.evaluate(type('first', 'rome'))
      await p.evaluate(
        `(document.querySelector('main form').reset(), new Promise(r => setTimeout(r, 50)))`,
      )
      await goBack(p, loaded)
      await p.evaluate(choose('a', 'yes'))
      assert.deepEqual(await p.evaluate(read), fresh, 'and Back after it')
    },
  )
})

test('after Back a Send before the page has loaded carries no hidden answer', async () => {
  const form = chain(l => [
    ...l,
    field('word', {}, when('sb', 'yes')),
    field('box', { input: 'checkbox', checked: true }, when('sb', 'yes')),
    field('closed', { disabled: true }, when('sa', 'no')),
  ])
  await openDoc(browser, [form], { slow: 1500 }, async p => {
    await p.evaluate(choose('a', 'yes'))
    await p.evaluate(choose('b', 'yes'))
    await p.evaluate(choose('c', 'yes'))
    await p.evaluate(type('word', 'secret'))
    await p.evaluate(choose('a', 'no'))
    // the text has come back, the image has not
    await goBack(p, `${q('a')} && document.querySelector('[name=a]:checked')`)
    assert.equal(await p.evaluate(`document.readyState`), 'interactive')
    assert.equal(await p.evaluate(shows('b')), false)
    assert.equal(await p.evaluate(shows('c')), false)
    assert.equal(await p.evaluate(`${q('closed')}.disabled`), true)
    await p.evaluate(watch)
    assert.deepEqual(await p.evaluate(send), { ...base, a: 'no' })
    // what is hidden is not lost: it is there when its question shows again
    for (let n = 0; n < 100 && !(await p.evaluate(loaded)); n++)
      await new Promise(r => setTimeout(r, 50))
    assert.deepEqual(await p.evaluate(send), { ...base, a: 'no' })
    await p.evaluate(choose('a', 'yes'))
    assert.deepEqual(await p.evaluate(send), {
      ...base,
      a: 'yes',
      b: 'yes',
      c: 'yes',
      word: 'secret',
      box: 'on',
    })
  })
})

test('after Back a live form too has what the visitor did, and sends no hidden answer before the page has loaded', async () => {
  const keyed = (id: string, props: object, more: object = {}) =>
    ({
      ...node(id, 'field'),
      props: { label: id, key: id, ...props },
      ...more,
    }) as Node
  const names = ['a', 'word', 'box', 'gone', 'city', 'left']
  const follows = { bind: { value: { from: 'value', field: 'town' } } }
  await openDoc(
    browser,
    [
      {
        ...node('fm', 'form', [
          keyed('a', { input: 'radio', options: yesNo }),
          keyed('word', { value: 'pretext' }, { style: when('sa', 'yes') }),
          keyed(
            'box',
            { input: 'checkbox', checked: true },
            { style: when('sa', 'yes') },
          ),
          keyed('gone', { value: 'pretext' }, { style: when('sa', 'no') }),
          keyed('city', {}, follows),
          keyed('left', {}, follows),
          button('go', { label: 'Send', type: 'submit' }),
        ]),
        props: {},
        required: false,
        state: [after1('a')],
        live: {
          source: 'save',
          load: 'submit',
          send: Object.fromEntries(names.map(n => [n, { field: n }])),
        },
      } as Node,
    ],
    {
      slow: 1500,
      site: {
        backends: [{ name: 'api', url: 'https://api.example' }],
        liveSources: [
          { name: 'save', backend: 'api', path: '/save', method: 'POST' },
        ],
        values: [{ name: 'town', type: 'text', initial: 'oslo', keep: 'tab' }],
      },
    },
    async p => {
      const k = (n: string) => `document.querySelector('[data-key=${n}]')`
      const put = (n: string, v: string) =>
        p.evaluate(
          `(e => { e.value = '${v}'; e.dispatchEvent(new Event('input', { bubbles: true })) })(${k(n)})`,
        )
      const sent = async () => {
        await p.evaluate(
          `(window.bodies = [], window.fetch = async (u, o) => (bodies.push(JSON.parse(o.body)), new Response('{}')), document.querySelector('[type=submit]').click(), new Promise(r => setTimeout(r, 50)))`,
        )
        return p.evaluate<object[]>(`bodies`)
      }
      await p.evaluate(`__culm.set('town', 'rome')`)
      await p.evaluate(pick('yes'))
      await put('word', 'mine')
      await p.evaluate(`${k('box')}.click()`)
      await p.evaluate(pick('no'))
      await put('gone', '')
      await put('city', '')
      assert.match(
        JSON.stringify(await p.evaluate(`history.state`)),
        /\["city",0\]/,
      )
      await goBack(p, `window.__culm && document.querySelector(':checked')`)
      assert.equal(await p.evaluate(`document.readyState`), 'interactive')
      const now = { a: 'no', gone: '', city: '', left: 'rome' }
      assert.deepEqual(await sent(), [now])
      for (let n = 0; n < 100 && !(await p.evaluate(loaded)); n++)
        await new Promise(r => setTimeout(r, 50))
      await p.evaluate(pick('yes'))
      assert.deepEqual(await sent(), [
        { a: 'yes', word: 'mine', box: false, city: '', left: 'rome' },
      ])
    },
  )
})

test('a bound select shows nothing for a value it does not have', async () => {
  await openDoc(
    browser,
    [
      {
        ...node('fm', 'form', [
          {
            ...field('fit', { input: 'select', options: yesNo }),
            bind: { value: { from: 'value', field: 'size' } },
          } as Node,
        ]),
        props: { formId: 'F' },
      } as Node,
    ],
    {
      site: {
        values: [{ name: 'size', type: 'text', initial: 'yes', keep: 'view' }],
      },
    },
    async p => {
      const at = `(s => [s.value, s.selectedIndex])(${q('fit')})`
      assert.deepEqual(await p.evaluate(at), ['yes', 1])
      await p.evaluate(
        `(__culm.set('size', 'xl'), new Promise(r => setTimeout(r, 20)))`,
      )
      // the blank choice, not none at all: a required select then says so
      assert.deepEqual(await p.evaluate(at), ['', 0])
    },
  )
})

test('words are said once, where the visitor is, and leave; none are said for what was there', async () => {
  const say = (id: string, words: string): Node => ({
    ...text(id, words),
    props: { level: 'p', runs: [{ text: words }], announce: true },
  })
  await openDoc(
    browser,
    [
      say('out', 'Total 10'),
      {
        ...node('app', 'column', [
          button('save', { label: 'Save' }, set('saved', 'on')),
        ]),
        state: [
          { name: 'saved', values: 'on-off', initial: 'off', lasts: 3000 },
        ],
      } as Node,
      {
        ...node('dlg', 'column', [
          say('inn', 'Total 20'),
          button('x', { label: 'Close', command: 'close', opens: 'dlg' }),
        ]),
        props: { layer: 'dialog', labelledBy: 'inn' },
      } as Node,
      button('open', { label: 'Pay', command: 'show-modal', opens: 'dlg' }),
    ],
    {},
    async p => {
      const wait = (ms: number) =>
        p.evaluate(`new Promise(r => setTimeout(r, ${ms}))`)
      const said = `[...document.querySelectorAll('[role=status]')].flatMap(s => [...s.children].map(c => [!!s.closest('dialog'), c.textContent]))`
      const put = (at: string, words: string) =>
        p.evaluate(
          `document.querySelector('${at} [data-say], ${at}[data-say]').textContent = '${words}'`,
        )
      await wait(200)
      assert.deepEqual(await p.evaluate(said), [], 'nothing at load')
      await put('main p', 'Total 12')
      await wait(150)
      assert.deepEqual(await p.evaluate(said), [[false, 'Total 12']])
      // the same words, written again
      await put('main p', 'Total 12')
      await wait(150)
      assert.deepEqual(await p.evaluate(said), [[false, 'Total 12']])
      const size = `(r => [r.width, r.height])([...document.querySelectorAll('[role=status]')].find(s => !s.closest('dialog')).getBoundingClientRect())`
      assert.ok(
        (await p.evaluate<number[]>(size)).every(n => n <= 1),
        'not seen on the page',
      )
      await p.evaluate(`document.querySelector('dialog').showModal()`)
      await wait(150)
      await put('dialog', 'Total 25')
      await wait(150)
      assert.ok(
        (await p.evaluate<unknown[][]>(said)).some(
          x => x[0] === true && x[1] === 'Total 25',
        ),
        'inside the dialog, which alone can be reached',
      )
      await p.evaluate(`document.querySelector('dialog').close()`)
      await wait(5200)
      assert.deepEqual(await p.evaluate(said), [], 'the words left')
      // a tab nobody looks at keeps its message until they come back
      await p.evaluate(
        `Object.defineProperty(document, 'hidden', { configurable: true, value: true }), 0`,
      )
      await p.evaluate(`document.querySelector('main button').click()`)
      const state = `document.querySelector('[data-ls]').getAttribute('data-s-saved')`
      await wait(3300)
      assert.equal(await p.evaluate(state), 'on')
      await p.evaluate(`delete document.hidden`)
      await wait(1200)
      assert.equal(await p.evaluate(state), 'off')
    },
  )
})

test('words that change are said, and a toast leaves by itself unless it is in use', async () => {
  await openDoc(
    browser,
    [
      {
        ...node('app', 'column', [
          button('save', { label: 'Save' }, set('saved', 'on')),
          {
            ...node('toast', 'row', [
              text('done', 'Saved'),
              button('undo', { label: 'Undo' }),
            ]),
            props: { announce: true },
            style: {
              base: { hidden: true },
              when: [{ state: 'saved', is: 'on', decl: { hidden: false } }],
            },
          } as Node,
        ]),
        state: [
          { name: 'saved', values: 'on-off', initial: 'off', lasts: 3000 },
        ],
      } as Node,
    ],
    {},
    async p => {
      const wait = (ms: number) =>
        p.evaluate(`new Promise(r => setTimeout(r, ${ms}))`)
      const state = `document.querySelector('[data-ls]').getAttribute('data-s-saved')`
      const status = `document.querySelector('[role=status]').innerText.trim()`
      const save = `document.querySelector('main button').click()`
      // the region is there before the words are
      assert.equal(await p.evaluate(status), '')
      await p.evaluate(save)
      await wait(150)
      assert.equal(await p.evaluate(status), 'Saved Undo')
      await p.evaluate(`document.querySelectorAll('main button')[1].focus()`)
      await wait(3300)
      assert.equal(await p.evaluate(state), 'on')
      await p.evaluate(`document.activeElement.blur()`)
      await wait(1200)
      assert.equal(await p.evaluate(state), 'off')
      // the pointer on it holds it too
      await p.evaluate(save)
      await hover(p, `document.querySelectorAll('main button')[1]`)
      await wait(3300)
      assert.equal(await p.evaluate(state), 'on')
      await p.pointer(1100, 700)
      await wait(1200)
      assert.equal(await p.evaluate(state), 'off')
      // set again before it ends, the time starts again
      await p.evaluate(save)
      await wait(1800)
      await p.evaluate(save)
      await wait(1800)
      assert.equal(await p.evaluate(state), 'on')
      await wait(1600)
      assert.equal(await p.evaluate(state), 'off')
    },
  )
})

/** The date `n` days from the visitor's today. */
const inDays = (n: number) => {
  const t = new Date()
  return new Date(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate() + n))
    .toISOString()
    .slice(0, 10)
}
/** The first Monday at least a week from now, and the days after it. */
const monday = (() => {
  let n = 7
  while (new Date(`${inDays(n)}T00:00Z`).getUTCDay() !== 1) n++
  return n
})()

test('a date starts today and takes only its days, and says which', async () => {
  await openDoc(
    browser,
    [
      {
        ...node('fm', 'form', [
          field('day', { input: 'date', min: 'today', days: ['tue', 'sun'] }),
          button('send', { label: 'Send' }),
        ]),
        props: { formId: 'F' },
      } as Node,
    ],
    {
      site: {
        languages: [
          {
            code: 'en',
            labels: { wrong: 'Not right', wrongDay: 'Pick {days}' },
          },
        ],
      },
    },
    async p => {
      const input = q('day')
      const told = `[${input}.validity.valid, ${input}.validationMessage]`
      const pick = async (n: number) => {
        await p.evaluate(type('day', inDays(n)))
        return p.evaluate(told)
      }
      assert.equal(await p.evaluate(`${input}.min`), inDays(0))
      assert.deepEqual(await pick(monday), [false, 'Pick Tuesday or Sunday'])
      // a day chosen while the form part listens after this one, as when a page swap brought it later
      await p.evaluate(
        `EventTarget.prototype.addEventListener.call(document, 'input', e => e.target.setCustomValidity(''), true)`,
      )
      assert.deepEqual(await pick(monday), [false, 'Pick Tuesday or Sunday'])
      // the form part keeps the sentence when Send is refused
      await p.evaluate(`document.querySelector('form').requestSubmit()`)
      assert.deepEqual(await p.evaluate(told), [
        false,
        'Pick Tuesday or Sunday',
      ])
      assert.deepEqual(await pick(monday + 1), [true, ''])
    },
  )
})

test('a Persian date is chosen in three lists and sent as its day', async () => {
  const cal = (id: string, props: object = {}, bind?: object) =>
    ({
      ...field(id, { input: 'date', calendar: 'persian', ...props }),
      ...(bind && { bind }),
    }) as Node
  await openDoc(
    browser,
    [
      {
        ...node('fm', 'form', [
          cal('from', {
            min: '2026-03-21',
            max: '2028-03-19',
            days: ['sat', 'sun'],
            required: true,
          }),
          cal('birth', {}, { value: { from: 'value', field: 'born' } }),
          cal('soon', { min: 'today' }),
          button('send', { label: 'Send' }),
        ]),
        props: { formId: 'F' },
      } as Node,
    ],
    {
      site: {
        languages: [{ code: 'fa', dir: 'rtl' }],
        values: [{ name: 'born', type: 'text', initial: '', keep: 'view' }],
      },
    },
    async p => {
      const parts = (id: string) =>
        `[...${q(id)}.closest('label').querySelectorAll('select')]`
      const choose = (id: string, at: number, to: number) =>
        p.evaluate(
          `(s => { s.value = ${to}; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })) })(${parts(id)}[${at}])`,
        )
      const read = (id: string) =>
        p.evaluate(`[${q(id)}.value, ...${parts(id)}.map(s => s.value)]`)
      assert.deepEqual(
        await p.evaluate(
          `${parts('from')}.map(s => [s.getAttribute('aria-label'), s.required])`,
        ),
        [
          ['روز', true],
          ['ماه', true],
          ['سال', true],
        ],
      )
      assert.equal(
        await p.evaluate(`getComputedStyle(${q('from')}).display`),
        'none',
      )
      // the years between min and max, in the digits of the page
      assert.deepEqual(
        await p.evaluate(`[...${parts('from')}[2].options].map(o => o.text)`),
        ['سال', '۱۴۰۵', '۱۴۰۶'],
      )
      await choose('from', 2, 1405)
      await choose('from', 1, 1)
      // the first of Farvardin 1405 is Saturday 21 March 2026; the third is a Monday, which cannot be chosen
      assert.deepEqual(
        await p.evaluate(
          `[1, 2, 3].map(n => ${parts('from')}[0].options[n].disabled)`,
        ),
        [false, false, true],
      )
      await choose('from', 0, 1)
      assert.deepEqual(await read('from'), ['2026-03-21', '1', '1', '1405'])
      assert.equal(
        await p.evaluate(`document.querySelector('form').checkValidity()`),
        true,
      )
      // half a date holds the form, in a field that may be left empty
      await choose('soon', 1, 2)
      assert.equal(
        await p.evaluate(`document.querySelector('form').checkValidity()`),
        false,
      )
      await choose('soon', 1, 0)
      // a site value fills the lists, and a reset brings it back
      await p.evaluate(`__culm.set('born', '1979-02-11')`)
      await p.evaluate(`new Promise(r => setTimeout(r, 10))`)
      assert.deepEqual(await read('birth'), ['1979-02-11', '22', '11', '1357'])
      await choose('birth', 0, 23)
      assert.equal(((await read('birth')) as string[])[0], '1979-02-12')
      await p.evaluate(`document.querySelector('form').reset()`)
      await p.evaluate(`new Promise(r => setTimeout(r, 20))`)
      assert.deepEqual(await read('birth'), ['1979-02-11', '22', '11', '1357'])
      assert.deepEqual(await read('from'), ['', '', '', ''])
    },
  )
})

// Safari's engine holds a form for a date that a script emptied once, and says nothing
test('a date that the page empties lets the form go, plain and Persian', async () => {
  for (const calendar of [undefined, 'persian'])
    await openDoc(
      browser,
      [
        {
          ...node('fm', 'form', [
            {
              ...field('on', { input: 'date', ...(calendar && { calendar }) }),
              bind: { value: { from: 'value', field: 'on' } },
            } as Node,
            button('go', { label: 'Send', type: 'submit' }),
          ]),
          props: { formId: 'F' },
        } as Node,
      ],
      {
        site: {
          languages: [{ code: 'en', labels: { missing: 'Fill this in' } }],
          values: [{ name: 'on', type: 'text', initial: '', keep: 'view' }],
        } as object,
      },
      async p => {
        await p.evaluate(watch)
        const sent = async () =>
          ((await p.evaluate(send)) as { on: string } | undefined)?.on
        const after = (js: string) =>
          p.evaluate(`(${js}, new Promise(r => setTimeout(r, 20)))`)
        // the second is no day: the control empties itself
        for (const none of ['', 'soon']) {
          await after(`__culm.set('on', '2026-03-28')`)
          assert.equal(await sent(), '2026-03-28')
          await after(`__culm.set('on', '${none}')`)
          assert.equal(await sent(), '', `${calendar} ${none}`)
        }
        await p.evaluate(type('on', '2026-03-28'))
        await after(`document.querySelector('form').reset()`)
        assert.equal(await sent(), '', `${calendar} reset`)
      },
    )
})

test('the three lists of a Persian date carry what the control said, and tell the page', async () => {
  const cal = (id: string, props: object = {}, style?: object) =>
    field(id, { input: 'date', calendar: 'persian', ...props }, style)
  await openDoc(
    browser,
    [
      {
        ...node('fm', 'form', [
          cal(
            'full',
            { label: 'Born', hint: 'As in your pass', error: 'Not a day' },
            { base: { input: { bg: '#ff0000' } } },
          ),
          cal('bare', { label: 'Trip' }),
          cal('off', { disabled: true }),
        ]),
        props: { formId: 'F' },
      } as Node,
    ],
    {},
    async p => {
      const group = (id: string) => `${q(id)}.nextElementSibling`
      const words = (id: string, k: string) =>
        p.evaluate(
          `(${group(id)}.getAttribute('${k}') || '').split(' ').map(i => document.getElementById(i)?.textContent).join('|')`,
        )
      assert.equal(await words('full', 'aria-labelledby'), 'Born')
      assert.equal(
        await words('full', 'aria-describedby'),
        'As in your pass|Not a day',
      )
      assert.equal(
        await p.evaluate(`${group('bare')}.getAttribute('aria-label')`),
        'Trip',
      )
      assert.equal(await p.evaluate(`${group('bare')}.role`), 'group')
      const each = (id: string, what: string) =>
        p.evaluate(`[...${group(id)}.children].map(s => ${what})`)
      assert.deepEqual(
        await each('full', 'getComputedStyle(s).backgroundColor'),
        Array(3).fill('rgb(255, 0, 0)'),
      )
      assert.deepEqual(
        await each('full', `s.getAttribute('aria-invalid')`),
        Array(3).fill('true'),
      )
      assert.deepEqual(await each('off', 's.disabled'), Array(3).fill(true))
      // the page hears one input and one change of the field, with its day
      await p.evaluate(
        `(window.heard = [], ['input', 'change'].forEach(n => document.querySelector('main form').addEventListener(n, e => e.target.name && heard.push([n, e.target.name, e.target.value]))))`,
      )
      const pick3 = (id: string, day: number, month: number, year: number) =>
        p.evaluate(
          `[[2, ${year}], [1, ${month}], [0, ${day}]].forEach(([i, v]) => { const s = ${group(id)}.children[i]; s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })) })`,
        )
      await pick3('bare', 30, 12, 1403)
      assert.deepEqual(await p.evaluate(`heard`), [
        ['input', 'bare', '2025-03-20'],
        ['change', 'bare', '2025-03-20'],
      ])
      // 1403 has a 30 Esfand, 1404 has none: the day is taken back
      const days = `${group('bare')}.children[0].options.length - 1`
      assert.equal(await p.evaluate(days), 30)
      await pick3('bare', 30, 12, 1404)
      assert.equal(await p.evaluate(days), 29)
      assert.equal(await p.evaluate(`${q('bare')}.value`), '')
      // a field that comes later gets its lists; in a browser with no such calendar the control stays as it is
      const add = (name: string) =>
        p.evaluate(
          `(document.querySelector('main form').insertAdjacentHTML('beforeend', '<label>L<input type="date" name="${name}" data-cal="persian" required></label>'), new Promise(r => setTimeout(r, 20)))`,
        )
      await add('later')
      assert.equal(await p.evaluate(`${group('later')}.children.length`), 3)
      await p.evaluate(
        `(R => { Intl.DateTimeFormat.prototype.resolvedOptions = function () { return { ...R.call(this), calendar: 'gregory' } } })(Intl.DateTimeFormat.prototype.resolvedOptions)`,
      )
      await add('plain')
      assert.deepEqual(
        await p.evaluate(
          `(i => [i.nextElementSibling, i.required, getComputedStyle(i).display !== 'none'])(${q('plain')})`,
        ),
        [null, true, true],
      )
    },
  )
})

test('a Persian date takes no day it does not offer, and an emptied one lets the form go', async () => {
  const cal = (id: string, props: object, bind?: string) =>
    ({
      ...field(id, { input: 'date', calendar: 'persian', ...props }),
      ...(bind && { bind: { value: { from: 'value', field: bind } } }),
    }) as Node
  await openDoc(
    browser,
    [
      {
        ...node('fm', 'form', [
          cal(
            'on',
            { min: '2026-03-21', max: '2028-03-19', days: ['sat', 'sun'] },
            'on',
          ),
          cal('free', {}, 'free'),
          button('go', { label: 'Send', type: 'submit' }),
        ]),
        props: { formId: 'F' },
      } as Node,
    ],
    {
      site: {
        languages: [{ code: 'en', labels: { missing: 'Fill this in' } }],
        values: ['on', 'free'].map(name => ({
          name,
          type: 'text',
          initial: '',
          keep: 'view',
        })),
      } as object,
    },
    async p => {
      await p.evaluate(watch)
      const lists = (id: string) =>
        `[...${q(id)}.closest('label').querySelectorAll('select')]`
      const read = (id: string) =>
        p.evaluate(`[${q(id)}.value, ...${lists(id)}.map(s => s.value)]`)
      const none = ['', '', '', '']
      // each list says what it is before anything is chosen
      assert.deepEqual(
        await p.evaluate(`${lists('on')}.map(s => s.selectedOptions[0].text)`),
        ['day', 'month', 'year'],
      )
      const store = (id: string, to: string) =>
        p.evaluate(
          `(__culm.set('${id}', '${to}'), new Promise(r => setTimeout(r, 20)))`,
        )
      // a Saturday, then a Monday, the day before min, the one after max, and years nobody is offered
      await store('on', '2026-03-28')
      assert.deepEqual(await read('on'), ['2026-03-28', '8', '1', '1405'])
      for (const day of ['2026-03-23', '2026-03-20', '2028-03-20']) {
        await store('on', day)
        assert.deepEqual(await read('on'), none, day)
        assert.deepEqual(await p.evaluate(send), {
          form: 'F',
          website: '',
          on: '',
          free: '',
        })
        await store('on', '2026-03-28')
      }
      await store('free', '1700-01-01')
      assert.deepEqual(await read('free'), none)
      // a script that writes the control and says so gets the same
      await p.evaluate(type('on', '2026-03-23'))
      assert.deepEqual(await read('on'), none)
      // the last day and the first
      for (const [day, ...at] of [
        ['2028-03-19', '29', '12', '1406'],
        ['2026-03-21', '1', '1', '1405'],
      ]) {
        await p.evaluate(type('on', day!))
        assert.deepEqual(await read('on'), [day, ...at])
      }
      await p.evaluate(type('on', ''))
      // one list chosen holds the form; none again lets it go
      const choose = (to: string) =>
        p.evaluate(
          `(s => { s.value = '${to}'; for (const n of ['input', 'change']) s.dispatchEvent(new Event(n, { bubbles: true })) })(${lists('free')}[0])`,
        )
      await choose('3')
      assert.equal(await p.evaluate(send), undefined)
      assert.equal(
        await p.evaluate(`${lists('free')}[1].validationMessage`),
        'Fill this in',
      )
      await choose('')
      assert.deepEqual(await p.evaluate(send), {
        form: 'F',
        website: '',
        on: '',
        free: '',
      })
    },
  )
})

test('a Persian date in a question that an answer hides is asked, held and sent only while it shows', async () => {
  await openDoc(
    browser,
    [
      {
        ...node('fm', 'form', [
          field('closed', { input: 'radio', options: yesNo }),
          field(
            'day',
            { input: 'date', calendar: 'persian', required: true },
            when('closed', 'yes'),
          ),
          button('go', { label: 'Send', type: 'submit' }),
        ]),
        props: { formId: 'F' },
        required: false,
        state: [CLOSED],
      } as Node,
    ],
    {},
    async p => {
      await p.evaluate(watch)
      const lists = `[...document.querySelectorAll('.s-cal select')]`
      const are = `${lists}.map(s => [s.disabled, s.required])`
      const sent = async () => {
        const x = (await p.evaluate(send)) as Record<string, string> | undefined
        return x && [x.closed, x.day]
      }
      await p.evaluate(pick('yes'))
      assert.deepEqual(await p.evaluate(are), Array(3).fill([false, true]))
      assert.equal(await sent(), undefined)
      await p.evaluate(
        `[1, 1, 1405].forEach((v, i) => { const s = ${lists}[i]; s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })) })`,
      )
      assert.deepEqual(await sent(), ['yes', '2026-03-21'])
      await p.evaluate(pick('no'))
      assert.deepEqual(await p.evaluate(are), Array(3).fill([true, false]))
      assert.deepEqual(await sent(), ['no', undefined])
      // a script that empties the date while nobody is asked leaves the lists so; emptied when it shows, it holds the form again
      const empty = `(e => { e.value = ''; e.dispatchEvent(new Event('change', { bubbles: true })) })(${q('day')})`
      await p.evaluate(empty)
      assert.deepEqual(await p.evaluate(are), Array(3).fill([true, false]))
      await p.evaluate(pick('yes'))
      await p.evaluate(
        `[1, 1, 1405, ''].forEach((v, i) => { const s = ${lists}[i % 3]; s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })) })`,
      )
      await p.evaluate(empty)
      assert.deepEqual(await p.evaluate(are), Array(3).fill([false, true]))
      // a day alone, taken back: the lists hold the form at every moment, not only after the next look
      assert.deepEqual(
        await p.evaluate(
          `([1, ''].forEach(v => { const s = ${lists}[0]; s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })) }), ${are})`,
        ),
        Array(3).fill([false, true]),
      )
      assert.equal(await sent(), undefined)
    },
  )
})

/** Waits for what a page does after an event: its timers and its observers. */
const settled = (p: Page, js: string) =>
  p.evaluate(`(${js}, new Promise(r => setTimeout(r, 20)))`)
/** A block of `fields` in a form with a state that follows `follows`, and what that state is. */
const followed = (fields: Node[], follows: string, props: object = {}): Node =>
  ({
    ...node('fm', 'form', [
      node('blk', 'column', fields),
      button('go', { label: 'Send', type: 'submit' }),
    ]),
    props: { formId: 'F', ...props },
    state: [{ name: 'ok', values: 'on-off', initial: 'off', follows }],
  }) as Node
const OK = `document.querySelector('main form').dataset.sOk`

test('a state follows a date by its days, at each choice and after a reset', async () => {
  // with words of its own for a wrong field the form part is on the page too
  for (const labels of [undefined, { wrong: 'Not right' }])
    await openDoc(
      browser,
      [
        followed(
          [
            // a Tuesday
            field('day', {
              input: 'date',
              days: ['tue'],
              value: '2026-03-24',
            }),
          ],
          'day',
        ),
      ],
      { site: { languages: [{ code: 'en', ...(labels && { labels }) }] } },
      async p => {
        await p.evaluate(watch)
        assert.equal(await p.evaluate(OK), 'on')
        const pick = async (day: string) => {
          await p.evaluate(type('day', day))
          return p.evaluate(OK)
        }
        assert.equal(await pick('2026-03-25'), 'off')
        assert.equal(await pick('2026-03-31'), 'on')
        assert.equal(await pick('2026-03-26'), 'off')
        await settled(p, `document.querySelector('form').reset()`)
        assert.equal(await p.evaluate(OK), 'on')
        assert.equal(
          ((await p.evaluate(send)) as { day: string } | undefined)?.day,
          '2026-03-24',
        )
      },
    )
})

test('a reset takes the words for an empty field off one that has its value again', async () => {
  await openDoc(
    browser,
    [
      {
        ...node('fm', 'form', [
          field('who', { value: 'Ada', required: true }),
          button('go', { label: 'Send', type: 'submit' }),
        ]),
        props: { formId: 'F' },
      } as Node,
    ],
    {
      site: {
        languages: [{ code: 'en', labels: { missing: 'Fill this in' } }],
      },
    },
    async p => {
      await p.evaluate(watch)
      await p.evaluate(type('who', ''))
      assert.equal(await p.evaluate(send), undefined)
      await settled(p, `document.querySelector('form').reset()`)
      assert.equal(
        ((await p.evaluate(send)) as { who: string } | undefined)?.who,
        'Ada',
      )
    },
  )
})

test('half a Persian date switches off what waits for its block', async () => {
  await openDoc(
    browser,
    [followed([field('day', { input: 'date', calendar: 'persian' })], 'blk')],
    {},
    async p => {
      const list = (v: string) =>
        settled(
          p,
          `(s => { s.value = '${v}'; for (const n of ['input', 'change']) s.dispatchEvent(new Event(n, { bubbles: true })) })(document.querySelector('.s-cal select'))`,
        )
      assert.equal(await p.evaluate(OK), 'on')
      await list('3')
      assert.equal(await p.evaluate(OK), 'off')
      await list('')
      assert.equal(await p.evaluate(OK), 'on')
    },
  )
})

test('a reset gives a value back what it held before its field changed it', async () => {
  await openDoc(
    browser,
    [
      {
        ...node('fm', 'form', [
          {
            ...field('city', { key: 'city' }),
            bind: { value: { from: 'value', field: 'city' } },
            on: [{ on: 'change', do: { value: 'city', from: 'city' } }],
          } as Node,
        ]),
        props: { formId: 'F' },
        required: false,
      } as Node,
    ],
    {
      site: {
        values: [{ name: 'city', type: 'text', initial: '', keep: 'view' }],
      },
    },
    async p => {
      const both = `[${q('city')}.value, __culm.get('city')]`
      const reset = `document.querySelector('form').reset()`
      await settled(p, `__culm.set('city', 'Oslo')`)
      await p.evaluate(type('city', 'Ro'))
      await p.evaluate(type('city', 'Rome'))
      assert.deepEqual(await p.evaluate(both), ['Rome', 'Rome'])
      await settled(p, reset)
      assert.deepEqual(await p.evaluate(both), ['Oslo', 'Oslo'])
      // a field nobody changed gives nothing back
      await settled(p, `__culm.set('city', 'Bonn')`)
      await settled(p, reset)
      assert.deepEqual(await p.evaluate(both), ['Bonn', 'Bonn'])
      // what something else has set since stays
      await p.evaluate(type('city', 'Rome'))
      await settled(p, `__culm.set('city', 'Kyiv')`)
      await settled(p, reset)
      assert.deepEqual(await p.evaluate(both), ['Kyiv', 'Kyiv'])
    },
  )
})

test('a Persian date offers the days of its step, and any years its ends name', async () => {
  const cal = (id: string, props: object = {}) =>
    field(id, { input: 'date', calendar: 'persian', ...props })
  await openDoc(
    browser,
    [
      {
        ...node('fm', 'form', [
          cal('week', { min: '2026-03-21', max: '2028-03-19', step: 7 }),
          cal('early', { min: '0050-03-21', max: '0052-03-21' }),
          cal('zero', { min: '0621-04-01', max: '0622-04-01' }),
          cal('far', { min: '2090-01-01' }),
          cal('past', { max: '1850-01-01' }),
          cal('none', { min: 'today', max: '2020-01-01' }),
          button('go', { label: 'Send', type: 'submit' }),
        ]),
        props: { formId: 'F' },
      } as Node,
    ],
    {},
    async p => {
      await p.evaluate(watch)
      const lists = (id: string) => `${q(id)}.nextElementSibling.children`
      const choose = async (id: string, ...at: number[]) => {
        for (const i of [2, 1, 0])
          await p.evaluate(
            `(s => { s.value = '${at[i]}'; s.dispatchEvent(new Event('change', { bubbles: true })) })(${lists(id)}[${i}])`,
          )
        return p.evaluate(`${q(id)}.value`)
      }
      const years = (id: string) =>
        p.evaluate(
          `(o => [o.length, o[0]?.value, o.at(-1)?.value])([...${lists(id)}[2].options].slice(1))`,
        )
      assert.equal(await choose('week', 8, 1, 1405), '2026-03-28')
      // the ninth is no whole week after the start
      assert.equal(
        await p.evaluate(`${lists('week')}[0].options[9].disabled`),
        true,
      )
      assert.equal(
        ((await p.evaluate(send)) as { week: string } | undefined)?.week,
        '2026-03-28',
      )
      assert.equal(await choose('early', 1, 1, -571), '0050-03-21')
      assert.equal(await choose('zero', 15, 1, 0), '0621-04-04')
      assert.equal(((await years('far')) as unknown[])[0], 11)
      assert.deepEqual(((await years('past')) as unknown[])[0], 101)
      assert.deepEqual(((await years('none')) as unknown[])[0], 0)
    },
  )
})

test('the words of a Persian date and a link to it go to its first list, and a new language is heard', async () => {
  await openDoc(
    browser,
    [
      button('to', {
        label: 'To the date',
        link: { url: '#day' },
      }),
      {
        ...node('fm', 'form', [
          field('day', { input: 'date', calendar: 'persian', label: 'Trip' }),
        ]),
        props: { formId: 'F' },
      } as Node,
    ],
    {},
    async p => {
      const at = `(e => e.closest('.s-cal') && [...e.parentElement.children].indexOf(e))(document.activeElement)`
      await p.evaluate(`${q('day')}.closest('label').click()`)
      assert.equal(await p.evaluate(at), 0)
      // a list that is pressed keeps the focus
      await p.evaluate(
        `(s => { s.focus(); s.click() })(document.querySelectorAll('.s-cal select')[1])`,
      )
      assert.equal(await p.evaluate(at), 1)
      await settled(
        p,
        `(document.activeElement.blur(), document.querySelector('main a').click())`,
      )
      assert.equal(
        await p.evaluate(`document.querySelector(':target')?.localName`),
        'select',
      )
      // as a change of page in place does it
      await settled(
        p,
        `(document.documentElement.lang = 'fa', document.querySelector('main form').insertAdjacentHTML('beforeend', '<label>L<input type="date" name="later" data-cal="persian"></label>'))`,
      )
      assert.equal(
        await p.evaluate(
          `${q('later')}.nextElementSibling.children[0].getAttribute('aria-label')`,
        ),
        'روز',
      )
    },
  )
})

/** A field `city` that shows the value `city` and sets it. */
const city = {
  ...node('city', 'field'),
  props: { label: 'city', key: 'city' },
  bind: { value: { from: 'value', field: 'city' } },
  on: [{ on: 'change', do: { value: 'city', from: 'city' } }],
} as Node
const cityNow = `[document.querySelector('[data-key=city]').value, __culm.get('city')]`
const typeCity = (v: string) =>
  `(e => { e.value = '${v}'; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })) })(document.querySelector('[data-key=city]'))`
const resetForm = `document.querySelector('form').reset()`

test('a reset after a save gives the saved value, and after a failed one the value before', async () => {
  for (const then of [[{ store: 'city', field: 'city' }], []])
    await openDoc(
      browser,
      [
        {
          ...node('fm', 'form', [
            city,
            button('go', { label: 'Send', type: 'submit' }),
            button(
              'look',
              { label: 'Check' },
              { on: [{ on: 'click', do: { load: 'chk' } }] },
            ),
            {
              ...node('chk', 'box', [text('ct', 'Checked')]),
              live: {
                source: 'check',
                load: 'trigger',
                send: { city: { value: 'city' } },
              },
            } as Node,
          ]),
          props: {},
          required: false,
          live: {
            source: 'save',
            load: 'submit',
            send: { city: { field: 'city' } },
            ...(then.length && { then }),
          },
        } as Node,
      ],
      {
        site: {
          backends: [{ name: 'api', url: 'https://api.example' }],
          liveSources: [
            { name: 'save', backend: 'api', path: '/save', method: 'POST' },
            { name: 'check', backend: 'api', path: '/check', method: 'POST' },
          ],
          values: [
            { name: 'city', type: 'text', initial: 'Oslo', keep: 'view' },
          ],
        },
      },
      async p => {
        const what = JSON.stringify(then)
        const send = (status: number, answer: string, wait = 0) =>
          p.evaluate(
            `(window.fetch = async () => (await new Promise(r => setTimeout(r, ${wait})), new Response('{"city":"${answer}"}', { status: ${status} })), document.querySelector('[type=submit]').click())`,
          )
        const is = async (v: string, why: string) =>
          assert.deepEqual(await p.evaluate(cityNow), [v, v], `${why} ${what}`)
        // another block of the form that asks is no save, by itself or while one is refused
        const check = `(window.asked = 0, window.save = window.fetch, window.fetch = async (u, o) => u.endsWith('/check') ? (asked++, new Response('{}')) : save(u, o), document.querySelector('main button:not([type=submit])').click())`
        await settled(p, typeCity('Rome'))
        await settled(p, check)
        assert.equal(await p.evaluate(`asked`), 1)
        await settled(p, resetForm)
        await is('Oslo', 'only checked')
        await settled(p, typeCity('Rome'))
        await send(500, '', 60)
        await settled(p, check)
        await p.evaluate(`new Promise(r => setTimeout(r, 100))`)
        assert.equal(await p.evaluate(`asked`), 1)
        await settled(p, resetForm)
        await is('Oslo', 'checked while refused')
        await settled(p, typeCity('Rome'))
        await send(500, '')
        await settled(p, `0`)
        await settled(p, resetForm)
        await is('Oslo', 'refused')
        await settled(p, typeCity('Rome'))
        await send(200, 'Rome')
        await settled(p, `0`)
        await settled(p, resetForm)
        await is('Rome', 'saved')
        // changed again after the save, with no reset between
        await settled(p, typeCity('Bonn'))
        await send(200, 'Bonn')
        await settled(p, `0`)
        await settled(p, typeCity('Kyiv'))
        await settled(p, resetForm)
        await is('Bonn', 'changed after the save')
        if (then.length) return
        // changed while the save was on its way
        await settled(p, typeCity('Lima'))
        await send(200, 'Lima', 60)
        await settled(p, typeCity('Kyiv'))
        await p.evaluate(`new Promise(r => setTimeout(r, 100))`)
        await settled(p, resetForm)
        await is('Lima', 'changed during the save')
      },
    )
})

test('after Back a reset gives a kept value back, and the history entry holds none that is not kept', async () => {
  for (const keep of ['view', 'tab', 'visits'] as const)
    await openDoc(
      browser,
      [
        {
          ...node('fm', 'form', [city]),
          props: { formId: 'F' },
          required: false,
        } as Node,
      ],
      {
        site: {
          values: [{ name: 'city', type: 'text', initial: 'Oslo', keep }],
        },
      },
      async p => {
        await settled(p, typeCity('Rome'))
        assert.equal(
          JSON.stringify(await p.evaluate(`history.state`)).includes('Oslo'),
          keep !== 'view',
          keep,
        )
        for (const n of [1, 2]) {
          await goBack(p, `window.__culm && ${loaded}`)
          await settled(p, `0`)
          assert.deepEqual(
            await p.evaluate(cityNow),
            ['Rome', keep === 'view' ? 'Oslo' : 'Rome'],
            `${keep} Back ${n}`,
          )
        }
        await settled(p, resetForm)
        assert.deepEqual(await p.evaluate(cityNow), ['Oslo', 'Oslo'], keep)
        if (keep === 'tab') {
          // back to the text it starts with, which the browser does not keep
          await settled(p, typeCity('Rome'))
          await settled(p, `__culm.set('city', 'Bonn')`)
          await settled(p, resetForm)
          await settled(p, typeCity('Oslo'))
          await goBack(p, `window.__culm && ${loaded}`)
          await settled(p, resetForm)
          assert.deepEqual(await p.evaluate(cityNow), ['Bonn', 'Bonn'])
        }
        if (keep !== 'visits') return
        // what another tab has set while the page was away stays
        await settled(p, typeCity('Rome'))
        await p.evaluate(
          `addEventListener('pagehide', () => localStorage.setItem('culm-v-city', '"Kyiv"'))`,
        )
        await goBack(p, `window.__culm && ${loaded}`)
        await settled(p, `0`)
        await settled(p, resetForm)
        assert.deepEqual(await p.evaluate(cityNow), ['Kyiv', 'Kyiv'])
        await p.evaluate(`localStorage.clear()`)
      },
    )
})

test('after Back a field that asks for no autocomplete follows its value, and one with no name is known beside a Persian date', async () => {
  const bound = (id: string, props: object = {}) =>
    ({
      ...node(id, 'field'),
      props: { label: id, ...props },
      on: [{ on: 'change', do: { clear: 'other' } }],
      ...(id !== 'day' && {
        bind: { value: { from: 'value', field: 'city' } },
      }),
    }) as Node
  await openDoc(
    browser,
    [
      bound('day', { input: 'date', calendar: 'persian' }),
      bound('off', { autocomplete: 'off' }),
      bound('mine'),
      bound('left'),
    ],
    {
      site: {
        values: ['city', 'other'].map(name => ({
          name,
          type: 'text',
          initial: 'oslo',
          keep: 'tab',
        })),
      },
    },
    async p => {
      const texts = `[...document.querySelectorAll('main input:not([type=date])')]`
      await settled(p, `__culm.set('city', 'rome')`)
      await p.evaluate(
        `${texts}.slice(0, 2).forEach(e => { e.value = 'typed'; e.dispatchEvent(new Event('input', { bubbles: true })) })`,
      )
      await goBack(p, `window.__culm && ${loaded}`)
      await settled(p, `__culm.set('city', 'bonn')`)
      assert.deepEqual(await p.evaluate(`${texts}.map(e => e.value)`), [
        'bonn',
        'typed',
        'bonn',
      ])
    },
  )
})

test('a live form sends a range with several handles as a list from low to high, and one with one handle as a number', async () => {
  const slider = (id: string, value: number | number[]) =>
    ({
      ...node(id, 'field'),
      props: { label: id, input: 'range', key: id, value },
      style: { base: { appearance: 'none' } },
    }) as Node
  const live = {
    ...node('fm', 'form'),
    live: {
      source: 'save',
      load: 'submit',
      send: { many: { field: 'many' }, one: { field: 'one' } },
    },
    children: [
      slider('many', [20, 80]),
      slider('one', 7),
      button('go', { label: 'Send', type: 'submit' }),
    ],
  } as Node
  await openDoc(
    browser,
    [live],
    {
      site: {
        backends: [{ name: 'api', url: 'https://api.example' }],
        liveSources: [
          { name: 'save', backend: 'api', path: '/save', method: 'POST' },
        ],
      },
    },
    async p => {
      const sent = await p.evaluate<string>(`(async () => {
        let body
        window.fetch = async (u, o) => ((body = o.body), new Response('{}', { headers: { 'content-type': 'application/json' } }))
        // the first handle passes the second
        document.querySelector('[data-key=many]').value = 90
        document.querySelector('[type=submit]').click()
        await new Promise(r => setTimeout(r, 50))
        return body
      })()`)
      assert.deepEqual(JSON.parse(sent), { many: [80, 90], one: 7 })
    },
  )
})
