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
  // type submit changes nothing outside a form, or on a command that is not close
  assert.equal(
    compiled([button('b', { ...CLOSE, type: 'submit' })]),
    compiled([button('b', CLOSE)]),
  )
  assert.equal(
    compiled([
      form(
        button('b', { command: 'show-modal', opens: 'dlg', type: 'submit' }),
      ),
    ]),
    compiled([form(button('b', { command: 'show-modal', opens: 'dlg' }))]),
  )
  // a close button with a link inside a form follows the link: an a submits nothing
  assert.match(
    compiled([form(button('b', { ...CLOSE, ...LINK, type: 'submit' }))]),
    /<a class="c2" data-s-on="click:close:w-dlg" href="https:\/\/example\.com\/next">b<\/a>/,
  )
})

test('type takes button and submit, and no other word', () => {
  assert.deepEqual(said([button('b', { ...CLOSE, type: 'submit' })]), [])
  assert.deepEqual(said([button('b', { ...CLOSE, type: 'button' })]), [])
  assert.deepEqual(
    said([button('b', { ...CLOSE, type: 'reset' })]).map(x => [x[1], x[2]]),
    [['props.type', 'Its type is not one of the choices.']],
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

test('closedby none counts a plain close button as a way out, and not one that also follows a link or presses a form', () => {
  const trap = (kids: Node[]) =>
    validateSite(
      siteWith([
        {
          ...dialog,
          props: { layer: 'dialog', closedby: 'none' },
          children: [...dialog.children!, ...kids],
        } as Node,
      ]),
      reg,
    ).map(p => [p.nodeId, p.path])
  assert.deepEqual(trap([button('b', CLOSE)]), [])
  assert.deepEqual(trap([button('b', { ...CLOSE, link: { url: '#dlg' } })]), [
    ['dlg', 'props.closedby'],
  ])
  assert.deepEqual(trap([button('b', { ...CLOSE, type: 'submit' })]), [
    ['dlg', 'props.closedby'],
  ])
  // a plain one beside them is the way out
  assert.deepEqual(
    trap([
      button('b', { ...CLOSE, type: 'submit' }),
      button('c', { ...CLOSE, link: { url: '#dlg' } }),
      button('d', CLOSE),
    ]),
    [],
  )
})

test('an instance override that gives a close button a link makes it the link, as the same props on a page do; another command keeps being the command, as at base', () => {
  const card = (command: string) =>
    comp(
      'card',
      master([
        { ...dialog, id: 'dlg' } as Node,
        button('go', { command, opens: 'dlg' }),
      ]),
      { props: [] },
    )
  const page = (command: string) => {
    const doc = withComps(
      [using({ overrides: { go: { props: { link: { url: '#dlg' } } } } })],
      card(command),
    )
    assert.deepEqual(validateSite(doc, reg), [])
    const r = compilePage(doc, 'home', { registry: reg, mode: 'live' })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return r.html
  }
  assert.match(
    page('close'),
    /<a [^>]*data-s-on="click:close:w-[^"]*"[^>]*href=/,
  )
  assert.doesNotMatch(page('close'), /command="close"/)
  assert.match(page('show-modal'), /command="show-modal"/)
  assert.doesNotMatch(page('show-modal'), /<a [^>]*href="#/)
})
