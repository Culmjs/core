import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dialogName } from '../../src/document/names.ts'
import type { Node } from '../../src/document/index.ts'
import { validateSite } from '../../src/validate/index.ts'
import { fs, n, put, reg } from './helpers.ts'

const NAME =
  'A dialog needs a name: give it a heading, or set labelledBy to the text that names it.'
const head = (id: string, level = 'h2'): Node =>
  n({
    id,
    kind: 'text',
    name: id,
    slot: fs(),
    props: { level, runs: [{ text: id }] },
  })
const dlg = (props: object = {}, ...children: Node[]): Node =>
  n({
    id: 'dlg',
    kind: 'box',
    name: 'D',
    slot: fs(),
    props: { layer: 'dialog', ...props },
    children,
  })
const named = (d: Node, ...more: Node[]) =>
  validateSite(put(d, ...more), reg).filter(p => p.path === 'props.labelledBy')

test('a dialog with no heading and no labelledBy is refused with the naming message', () => {
  const got = named(dlg({}, head('p', 'p')))
  assert.equal(got.length, 1)
  assert.equal(got[0].message, NAME)
  assert.equal(got[0].nodeId, 'dlg')
  assert.equal(named(dlg()).length, 1, 'an empty dialog')
})

test('a dialog with a heading, or a labelledBy that names a node on the page, passes', () => {
  assert.equal(named(dlg({}, head('h'))).length, 0)
  assert.equal(
    named(
      dlg(
        {},
        n({
          id: 'c',
          kind: 'column',
          name: 'c',
          slot: {},
          children: [head('h3x', 'h3')],
        }),
      ),
    ).length,
    0,
    'a heading deeper down',
  )
  assert.equal(named(dlg({ labelledBy: 'cap' }), head('cap', 'p')).length, 0)
})

test('a labelledBy that names a node that is not on the page is refused, and a heading saves it', () => {
  const got = named(dlg({ labelledBy: 'ghost' }))
  assert.equal(got.length, 1)
  assert.equal(
    got[0].message,
    "A dialog's labelledBy names ghost, which is not on this page, so the dialog has no name: point labelledBy at the text that names it, or give the dialog a heading.",
  )
  assert.equal(named(dlg({ labelledBy: 'ghost' }, head('h'))).length, 0)
})

test('dialogName: a labelledBy that resolves wins, else the first heading in document order', () => {
  const all = () => true
  const none = () => false
  assert.equal(dialogName(dlg({ labelledBy: 'cap' }, head('h')), all), 'cap')
  assert.equal(dialogName(dlg({ labelledBy: 'cap' }, head('h')), none), 'h')
  assert.equal(
    dialogName(dlg({}, head('p', 'p'), head('a'), head('b')), all),
    'a',
  )
  assert.equal(dialogName(dlg(), all), undefined)
  assert.equal(dialogName(dlg({ labelledBy: 7 }), all), undefined)
})
