import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkedInput, prepare, siteElement } from '../../src/compile/page.ts'
import { writeHtml } from '../../src/compile/html.ts'
import { compilePage } from '../../src/compile/index.ts'
import type { Data } from '../../src/data/index.ts'
import { find, type Node, type SiteDocument } from '../../src/document/index.ts'
import { n, PROFILE, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'

const prepared = (doc: SiteDocument, data?: Data, form?: () => string) => {
  const registry = surfaceRegistry()
  const options = {
    registry,
    data,
    mode: 'measure' as const,
    ...(form
      ? { links: { page: (s: string) => s, file: () => '', form } }
      : {}),
  }
  const checked = checkedInput(doc, options, PROFILE)
  assert.deepEqual(checked.problems, [])
  const page = checked.doc.pages[0]
  const p = prepare(
    checked.doc,
    [page.root, checked.doc.header, checked.doc.footer],
    options,
    undefined,
    { sources: new Map(registry.sources().map(s => [s.name, s])) },
  )
  return { doc: checked.doc, page, p }
}

const draw = (doc: SiteDocument, data?: Data, form?: () => string) => {
  const d = prepared(doc, data, form)
  return writeHtml(siteElement(d.doc, d.page, d.p, { used: false })!)
}

/** The opening tags drawn for `id` and its copies, in order. */
const tags = (html: string, id: string) =>
  html.match(
    new RegExp(`<[a-z]+ [^<>]*data-id="${id}(~[a-z0-9~]*)?"[^<>]*>`, 'g'),
  ) ?? []
const tag = (html: string, id: string) => {
  const [first, ...more] = tags(html, id)
  assert.ok(first && !more.length, id)
  return first
}

const save = { name: 'save', description: 'Save the note' }
const click = (what: object) => ({ on: [{ on: 'click', do: what }] })
const button = (id: string, more: object = {}, props: object = {}) =>
  n(id, 'button', { props: { label: id, ...props }, ...more })
const field = (id: string, more: object = {}) =>
  n(id, 'field', {
    props: { name: 'message', label: id, key: 'note' },
    ...more,
  })
const actionForm = (...children: Node[]) =>
  n('fm', 'form', { action: save, children })

test('only a plain button submits an action form, which has no address and no names', () => {
  const html = draw(
    surfaceDoc(
      actionForm(
        button('away', click({ goTo: { url: 'https://example.com/' } })),
        button('flip', {
          state: [{ name: 'flipped', values: 'on-off', initial: 'off' }],
          ...click({ toggle: 'flipped' }),
        }),
        field('note'),
        n('wrap', 'box', {
          children: [
            n('more', 'details', {
              props: { summary: 'More', name: 'group' },
              children: [
                n('in', 'box', {
                  children: [
                    field('extra', { props: { name: 'name', key: 'who' } }),
                  ],
                }),
              ],
            }),
          ],
        }),
        button('send'),
      ),
    ),
  )
  assert.match(tag(html, 'send'), /type="submit"/)
  assert.match(tag(html, 'flip'), /type="button"/)
  assert.match(tag(html, 'away'), /type="button"/)
  const form = tag(html, 'fm')
  assert.match(form, /^<form /)
  assert.match(form, /method="dialog"/)
  assert.match(form, /data-a="save"/)
  assert.doesNotMatch(html, /action=|s-trap|type="hidden"/)
  assert.deepEqual(html.match(/ name="[^"]*"/g), [' name="group"'])
  assert.match(tag(html, 'more'), / name="group"/)
})

test('outside an action form a button is a button, and a plain form has no names', () => {
  const html = draw(
    surfaceDoc(
      button('go', { action: save }),
      button('idle'),
      button('read', {}, { link: { url: 'https://example.com/a' } }),
      n('plain', 'form', { children: [button('inplain'), field('inside')] }),
    ),
  )
  for (const id of ['go', 'idle', 'inplain'])
    assert.match(tag(html, id), /^<button [^>]*type="button"/, id)
  assert.match(tag(html, 'go'), /data-a="save"/)
  assert.doesNotMatch(tag(html, 'idle'), /data-a=/)
  assert.match(tag(html, 'read'), /^<a [^>]*href="https:\/\/example.com\/a"/)
  assert.match(tag(html, 'plain'), /method="dialog"/)
  assert.doesNotMatch(html, / name=|action=|type="submit"|s-trap/)
})

test('the form address of the caller is never asked for', () => {
  let asked = 0
  draw(
    surfaceDoc(actionForm(field('note'), button('send'))),
    undefined,
    () => (asked++, '/post'),
  )
  assert.equal(asked, 0)
})

const rowLinks = () =>
  surfaceDoc(
    actionForm(
      n('wrap', 'box', {
        children: [
          n('rows', 'list', {
            repeat: { source: 'tasks' },
            children: [
              n('item', 'box', {
                children: [
                  button('open', {
                    bind: { link: { from: 'item', field: 'title' } },
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
      button('send'),
    ),
  )
const ROWS: Data = {
  rows: {
    tasks: [
      { id: 'a', title: 'https://example.com/a' },
      { id: 'b', title: '' },
    ],
  },
}

test('a button whose row link is empty never submits', () => {
  // `expand` drops `bind` and leaves an empty address: that is what makes `submits` say no
  const d = prepared(rowLinks(), ROWS)
  const copy = find(d.p.trees[0], 'open~k62')!
  assert.equal(copy.bind, undefined)
  assert.deepEqual(copy.props?.link, { url: '' })

  const html = draw(rowLinks(), ROWS)
  const [full, empty, ...more] = tags(html, 'open')
  assert.equal(more.length, 0)
  assert.match(full!, /data-id="open~k61".*href="https:\/\/example.com\/a"/)
  assert.match(empty!, /^<a [^>]*data-id="open~k62"/)
  assert.doesNotMatch(empty!, /href=|type=/)
  assert.equal(html.match(/type="submit"/g)?.length, 1)
})

test('a mail link keeps its address', () => {
  const to = 'mailto:a@example.com'
  const html = draw(
    surfaceDoc(
      n('t', 'text', {
        props: { runs: [{ text: 'Write', link: { url: to } }] },
      }),
      button('mail', {}, { link: { url: to } }),
    ),
  )
  assert.equal(html.match(/href="mailto:a@example.com"/g)?.length, 2)
  assert.doesNotMatch(html, /data-u|data-d/)
})

test('rows without their own key stop a surface and not a site', () => {
  const registry = surfaceRegistry()
  const data = { rows: { tasks: [{ id: 'a' }, { id: 'a' }, {}] } }
  const doc = surfaceDoc()
  assert.deepEqual(
    checkedInput(doc, { registry, data }, PROFILE).problems.map(p => [
      p.rule,
      p.path,
    ]),
    [
      ['surface.rowKey', 'tasks.1.id'],
      ['surface.rowKey', 'tasks.2.id'],
    ],
  )
  assert.deepEqual(checkedInput(doc, { registry, data }).problems, [])
})

test('a site form still posts, with its trap', () => {
  const doc = surfaceDoc(
    n('fm', 'form', { children: [field('note'), button('send')] }),
  )
  const out = compilePage(doc, 'home', { registry: surfaceRegistry() })
  assert.ok(out.ok)
  assert.match(out.html, /<form [^>]*method="post"/)
  assert.match(out.html, /class="s-trap"/)
  assert.match(out.html, /name="website"/)
  assert.match(out.html, /name="form" value="Contact"/)
  assert.match(out.html, /<textarea [^>]*name="message"/)
  assert.match(out.html, /type="submit"/)
  assert.doesNotMatch(out.html, /data-a=/)
})
