// Task 1.32: a button that closes a dialog may also follow its link or submit its form.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage } from '../../src/compile/index.ts'
import { validateSite } from '../../src/index.ts'
import type { Node } from '../../src/index.ts'
import { found, n, surfaceDoc } from '../surfaceKit.ts'
import { sampleRegistry, siteWith } from '../kit.ts'
import { comp, master, using, withComps } from '../validate/helpers.ts'

const reg = sampleRegistry()
const button = (id: string, props: Record<string, unknown>, more = {}): Node =>
  ({
    id,
    kind: 'button',
    name: id,
    slot: {},
    props: { label: id, ...props },
    ...more,
  }) as Node
const dialog = {
  id: 'dlg',
  kind: 'box',
  name: 'D',
  slot: {},
  props: { layer: 'dialog' },
  children: [
    {
      id: 'dh',
      kind: 'text',
      name: 'H',
      slot: {},
      props: { level: 'h2', runs: [{ text: 'Hello' }] },
    },
  ],
} as Node
const form = (...kids: Node[]): Node =>
  ({ id: 'fm', kind: 'form', name: 'Fm', slot: {}, children: kids }) as Node
const said = (nodes: Node[]) =>
  validateSite(siteWith([...nodes, dialog]), reg).map(p => [
    p.nodeId,
    p.path,
    p.message,
  ])
const compiled = (nodes: Node[], mode: 'live' | 'edit' = 'live') => {
  const r = compilePage(siteWith([...nodes, dialog]), 'home', {
    registry: reg,
    mode,
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.html.match(/<main[\s\S]*<\/main>/)![0]
}
const CLOSE = { command: 'close', opens: 'dlg' }
const LINK = { link: { url: 'https://example.com/next' } }

test('a button with the command close may carry a link, and a button with any other command may not', () => {
  assert.deepEqual(said([button('b', { ...CLOSE, ...LINK })]), [])
  assert.deepEqual(said([button('b', { ...CLOSE, link: { url: '#dlg' } })]), [])
  assert.deepEqual(
    said([button('b', { command: 'show-modal', opens: 'dlg', ...LINK })]),
    [
      [
        'b',
        'props.link',
        'A button with a command cannot also have a link, unless the command is close.',
      ],
    ],
  )
  // a bad link is still the link's own refusal
  assert.deepEqual(
    said([button('b', { ...CLOSE, link: { url: 'javascript:alert(1)' } })]).map(
      x => x[1],
    ),
    ['props.link'],
  )
})

test('a close button with a link is an a with the link, and the states script closes the dialog on the click', () => {
  const html = compiled([button('b', { ...CLOSE, ...LINK })])
  assert.match(
    html,
    /<a class="c1" data-s-on="click:close:w-dlg" href="https:\/\/example\.com\/next"[^>]*>b<\/a>/,
  )
  assert.doesNotMatch(html, /<button/)
  assert.doesNotMatch(html, /command=/)
  // the same link to an anchor on the page: the one a browser would otherwise follow with the dialog still open
  assert.match(
    compiled([button('b', { ...CLOSE, link: { url: '#dlg' } })]),
    /<a class="c1" data-s-on="click:close:w-dlg" href="#w-dlg">b<\/a>/,
  )
  // the editor draws the link and runs no script
  const edit = compiled([button('b', { ...CLOSE, ...LINK })], 'edit')
  assert.match(edit, /<a [^>]*href="https:\/\/example\.com\/next"/)
  assert.doesNotMatch(edit, /data-s-on/)
})

test('a close button inside a form with type submit submits it and closes the dialog once the form is valid; with no type it keeps the command and presses nothing', () => {
  const html = compiled([
    form(
      button('save', { ...CLOSE, type: 'submit' }),
      button('cancel', CLOSE),
      button('plain', {}),
    ),
  ])
  assert.match(
    html,
    /<button class="c2" data-s-on="click:close:w-dlg" type="submit">save<\/button>/,
  )
  assert.match(
    html,
    /<button class="c2" commandfor="w-dlg" command="close" type="button">cancel<\/button>/,
  )
  assert.match(html, /<button class="c2" type="submit">plain<\/button>/)
})

const SUBMIT_ONLY =
  'Only a button in a form takes type "submit": one with no link, tab or click action, and no command but close. Remove type, or put the button in a form.'
const refused = (nodes: Node[]) =>
  said(nodes).filter(x => x[1] === 'props.type')

test('type takes button and submit, and no other word', () => {
  assert.deepEqual(said([form(button('b', { ...CLOSE, type: 'submit' }))]), [])
  assert.deepEqual(said([button('b', { ...CLOSE, type: 'button' })]), [])
  assert.deepEqual(
    said([button('b', { ...CLOSE, type: 'reset' })]).map(x => [x[1], x[2]]),
    [['props.type', 'Its type is not one of the choices: "button", "submit".']],
  )
})

test('type submit is refused on a button outside a form, with a link, a tab or a click action, or with a command other than close', () => {
  const expect = [['b', 'props.type', SUBMIT_ONLY]]
  // outside any form (a close button too: the compiler writes it as a native command, which presses nothing)
  assert.deepEqual(refused([button('b', { ...CLOSE, type: 'submit' })]), expect)
  assert.deepEqual(refused([button('b', { type: 'submit' })]), expect)
  // inside a form, a link, another command, a tab and a click action each keep it from submitting
  assert.deepEqual(
    refused([form(button('b', { ...LINK, type: 'submit' }))]),
    expect,
  )
  assert.deepEqual(
    refused([form(button('b', { ...CLOSE, ...LINK, type: 'submit' }))]),
    expect,
  )
  assert.deepEqual(
    refused([
      form(
        button('b', { command: 'show-modal', opens: 'dlg', type: 'submit' }),
      ),
    ]),
    expect,
  )
  assert.deepEqual(
    refused([form(button('b', { tabs: 'tab', type: 'submit' }))]),
    expect,
  )
  assert.deepEqual(
    refused([
      form(
        button(
          'b',
          { type: 'submit' },
          { on: [{ on: 'click', do: { close: 'dlg' } }] },
        ),
      ),
    ]),
    expect,
  )
  // accepted: a button in a form (at any depth) with no link, tab or click action, with no command or with close
  const deep = {
    id: 'bx',
    kind: 'box',
    name: 'Bx',
    slot: {},
    children: [button('b', { type: 'submit' })],
  } as Node
  for (const kid of [
    button('b', { type: 'submit' }),
    button('b', { ...CLOSE, type: 'submit' }),
    deep,
  ])
    assert.deepEqual(refused([form(kid)]), [])
  // a button of a component may sit in a form of the page that uses it, which its own tree cannot see (wave 5: the use is judged where it sits)
  assert.deepEqual(
    validateSite(
      siteWith([form(using({ slot: {} }) as Node), dialog], {
        components: [
          comp('card', master([button('go', { type: 'submit' })]), {
            props: [],
          }),
        ],
      }),
      reg,
    ),
    [],
  )
})

test('a document that uses neither form compiles as before', () => {
  assert.equal(
    compiled([button('out', CLOSE)]),
    '<main><div class="c0"><button class="c1" commandfor="w-dlg" command="close" type="button">out</button><dialog class="c2" id="w-dlg" aria-labelledby="w-dh"><h2 id="w-dh">Hello</h2></dialog></div></main>',
  )
  assert.equal(
    compiled([button('out', { command: 'show-modal', opens: 'dlg' })]),
    '<main><div class="c0"><button class="c1" commandfor="w-dlg" command="show-modal" type="button">out</button><dialog class="c2" id="w-dlg" aria-labelledby="w-dh"><h2 id="w-dh">Hello</h2></dialog></div></main>',
  )
  // a close button in a form, in the editor too, and a trigger that closes a dialog, are written as they were
  for (const mode of ['live', 'edit'] as const)
    assert.match(
      compiled(
        [
          form(
            button('in', CLOSE),
            button('inb', { ...CLOSE, type: 'button' }),
          ),
        ],
        mode,
      ),
      /<button [^>]*commandfor="w-dlg" command="close" type="button"[^>]*>in<\/button><button [^>]*commandfor="w-dlg" command="close" type="button"[^>]*>inb<\/button>/,
    )
  const on = button('on', {}, { on: [{ on: 'click', do: { close: 'dlg' } }] })
  assert.match(
    compiled([form(on)]),
    /<button class="c2" commandfor="w-dlg" command="close" type="button">on<\/button>/,
  )
})

test('a surface refuses a dialog button with a command, link or not', () => {
  const doc = surfaceDoc(
    n('b', 'button', { props: { label: 'Go', ...CLOSE, ...LINK } }),
  )
  assert.ok(
    found(doc).some(x => x[1] === 'surface.overlay' && x[2] === 'b'),
    JSON.stringify(found(doc)),
  )
})

test('a surface takes type submit on a button, which is the submit button a form with an action needs', () => {
  const doc = surfaceDoc(
    n('fm', 'form', {
      action: { name: 'save', description: 'Save the note' },
      children: [n('b', 'button', { props: { label: 'b', type: 'submit' } })],
    }),
  )
  assert.deepEqual(found(doc), [])
})

test('closedBy none counts a plain close button as a way out, and not one that also follows a link or presses a form', () => {
  const trap = (kids: Node[]) =>
    validateSite(
      siteWith([
        {
          ...dialog,
          props: { layer: 'dialog', closedBy: 'none' },
          children: [...dialog.children!, ...kids],
        } as Node,
      ]),
      reg,
    ).map(p => [p.nodeId, p.path])
  assert.deepEqual(trap([button('b', CLOSE)]), [])
  assert.deepEqual(trap([button('b', { ...CLOSE, link: { url: '#dlg' } })]), [
    ['dlg', 'props.closedBy'],
  ])
  assert.deepEqual(trap([form(button('b', { ...CLOSE, type: 'submit' }))]), [
    ['dlg', 'props.closedBy'],
  ])
  // outside a form the button is refused at its own type, and is told so
  assert.deepEqual(
    trap([button('b', { ...CLOSE, type: 'submit' })]).filter(
      x => x[1] === 'props.type',
    ),
    [['b', 'props.type']],
  )
  // a plain one beside them is the way out
  assert.deepEqual(
    trap([
      form(button('b', { ...CLOSE, type: 'submit' })),
      button('c', { ...CLOSE, link: { url: '#dlg' } }),
      button('d', CLOSE),
    ]),
    [],
  )
})

test('an instance override that gives a close button a link makes it the link, as the same props on a page do; another command is refused at the use, as on a page', () => {
  const card = (command: string) =>
    comp(
      'card',
      master([
        { ...dialog, id: 'dlg' } as Node,
        button('go', { command, opens: 'dlg' }),
      ]),
      { props: [] },
    )
  const doc = (command: string) =>
    withComps(
      [using({ overrides: { go: { props: { link: { url: '#dlg' } } } } })],
      card(command),
    )
  assert.deepEqual(validateSite(doc('close'), reg), [])
  const r = compilePage(doc('close'), 'home', { registry: reg, mode: 'live' })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.match(r.html, /<a [^>]*data-s-on="click:close:w-[^"]*"[^>]*href=/)
  assert.doesNotMatch(r.html, /command="close"/)
  // wave 5: the link a show-modal button would drop is refused at the use, as the same props on a page are
  assert.deepEqual(
    validateSite(doc('show-modal'), reg).map(p => [
      p.nodeId,
      p.path,
      p.message,
    ]),
    [['i1', 'parts.go.props.link', LINK_COMMAND]],
  )
})

const LINK_COMMAND =
  'A button with a command cannot also have a link, unless the command is close.'
const look = { key: 'look', label: 'L', type: 'choice', options: ['a', 'b'] }
/** A component `card` whose root holds the dialog and the part `go`, with variants over `look` when given. */
const cardOf = (go: Node, variants: object[] = []) =>
  comp('card', master([{ ...dialog, id: 'dlg' } as Node, go]), {
    props: variants.length ? [look] : [],
    variants,
  } as object)
const dropped = (doc: object) =>
  validateSite(doc, reg)
    .filter(p => /props\.(type|link)$/.test(p.path ?? ''))
    .map(p => [p.nodeId, p.path, p.message])

test('a use or a variant patch that brings type submit or a link the compiler would drop is refused with the rule of a page button', () => {
  // a use inside a form sits in its column, so it takes no free position
  const inForm = (use: object) => [form({ ...use, slot: {} } as Node)]
  // an override that adds type submit to a part of a use outside a form, or beside a link, or on a show-modal part
  assert.deepEqual(
    dropped(
      withComps(
        [using({ overrides: { go: { props: { type: 'submit' } } } })],
        cardOf(button('go', {})),
      ),
    ),
    [['i1', 'parts.go.props.type', SUBMIT_ONLY]],
  )
  assert.deepEqual(
    dropped(
      siteWith(
        inForm(
          using({
            overrides: { go: { props: { type: 'submit', ...LINK } } },
          }),
        ),
        { components: [cardOf(button('go', {}))] },
      ),
    ),
    [['i1', 'parts.go.props.type', SUBMIT_ONLY]],
  )
  assert.deepEqual(
    dropped(
      siteWith(
        inForm(using({ overrides: { go: { props: { type: 'submit' } } } })),
        {
          components: [
            cardOf(button('go', { command: 'show-modal', opens: 'dlg' })),
          ],
        },
      ),
    ),
    [['i1', 'parts.go.props.type', SUBMIT_ONLY]],
  )
  // a master part with type submit is judged where it is used: outside a form refused at the use, inside one accepted
  assert.deepEqual(
    dropped(withComps([using()], cardOf(button('go', { type: 'submit' })))),
    [['i1', 'parts.go.props.type', SUBMIT_ONLY]],
  )
  // a variant patch is judged once over its part, at the component
  assert.deepEqual(
    dropped(
      withComps(
        [using()],
        cardOf(button('go', { command: 'show-modal', opens: 'dlg' }), [
          { when: { look: 'b' }, patch: { go: { props: LINK } } },
        ]),
      ),
    ),
    [['root', 'variants.0.patch.go.props.link', LINK_COMMAND]],
  )
  assert.deepEqual(
    dropped(
      siteWith(inForm(using()), {
        components: [
          cardOf(button('go', LINK), [
            {
              when: { look: 'b' },
              patch: { go: { props: { type: 'submit' } } },
            },
          ]),
        ],
      }),
    ),
    [['root', 'variants.0.patch.go.props.type', SUBMIT_ONLY]],
  )
  // said once: a master already refused is not told again at its use, and a variant a use picks is told at the component only
  assert.deepEqual(
    dropped(
      siteWith(inForm(using()), {
        components: [cardOf(button('go', { type: 'submit', ...LINK }))],
      }),
    ),
    [['go', 'props.type', SUBMIT_ONLY]],
  )
  assert.deepEqual(
    dropped(
      withComps(
        [using({ set: { look: 'b' } })],
        cardOf(button('go', { command: 'show-modal', opens: 'dlg' }), [
          { when: { look: 'b' }, patch: { go: { props: LINK } } },
        ]),
      ),
    ),
    [['root', 'variants.0.patch.go.props.link', LINK_COMMAND]],
  )
  // accepted: a submit or a close that the compiler writes
  const okDocs = [
    siteWith(
      inForm(using({ overrides: { go: { props: { type: 'submit' } } } })),
      { components: [cardOf(button('go', {}))] },
    ),
    siteWith(
      inForm(using({ overrides: { go: { props: { type: 'submit' } } } })),
      { components: [cardOf(button('go', CLOSE))] },
    ),
    siteWith(inForm(using()), {
      components: [cardOf(button('go', { type: 'submit' }))],
    }),
    withComps(
      [using({ overrides: { go: { props: LINK } } })],
      cardOf(button('go', CLOSE)),
    ),
  ]
  for (const d of okDocs) assert.deepEqual(dropped(d), [])
  const r = compilePage(okDocs[1]!, 'home', { registry: reg, mode: 'live' })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.match(
    r.html,
    /<button [^>]*data-s-on="click:close:w-[^"]*" type="submit">go<\/button>/,
  )
})

test('a type submit that an instance override gives a part of a nested component is judged at the page use, with the form around it', () => {
  // component a holds ib, a use of b, and ib's override makes b's plain button submit
  const nested = (...page: object[]) =>
    siteWith(page as Node[], {
      components: [
        comp('b', master([button('go', {})]), { props: [] }),
        comp(
          'a',
          master([
            using({
              id: 'ib',
              component: 'b',
              slot: {},
              overrides: { go: { props: { type: 'submit' } } },
            }) as Node,
          ]),
          { props: [] },
        ),
      ],
    })
  const ia = using({ id: 'ia', component: 'a', slot: {} })
  assert.deepEqual(dropped(nested(ia)), [
    ['ia', 'parts.ib.go.props.type', SUBMIT_ONLY],
  ])
  const ok = nested(form({ ...ia, slot: {} } as Node))
  assert.deepEqual(dropped(ok), [])
  const r = compilePage(ok, 'home', { registry: reg, mode: 'live' })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.match(r.html, /<button [^>]*type="submit"[^>]*>go<\/button>/)
})

test('a link that a nested instance override gives a show-modal part is told once, at the inner use', () => {
  const doc = siteWith(
    [using({ id: 'ia', component: 'a', slot: {} }) as Node],
    {
      components: [
        comp(
          'b',
          master([
            { ...dialog, id: 'dlg' } as Node,
            button('go', { command: 'show-modal', opens: 'dlg' }),
          ]),
          { props: [] },
        ),
        comp(
          'a',
          master([
            using({
              id: 'ib',
              component: 'b',
              slot: {},
              overrides: { go: { props: LINK } },
            }) as Node,
          ]),
          { props: [] },
        ),
      ],
    },
  )
  assert.deepEqual(dropped(doc), [['ib', 'parts.go.props.link', LINK_COMMAND]])
})
