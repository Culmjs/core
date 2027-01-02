import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { mountSurface as Declared } from '../src/mount.js'
import { compileSurface, fieldType } from '@culmjs/core'
import type { HtmlNode, Look, LookFamily } from '@culmjs/core'
import { urlOk as coreUrlOk } from '../../core/src/document/rules.ts'
import { mountSurface, typedValue, urlOk } from '../src/mountHost.ts'
import { everything } from './kit.ts'

test('mount.d.ts declares the mount as written', () => {
  const same: typeof Declared = mountSurface
  assert.equal(typeof same, 'function')
})

test("the address pattern is core's", () => {
  for (const v of [
    'https://a.test/',
    'http://a.test',
    'HTTPS://A.TEST',
    'mailto:a@b.test',
    '#x',
    '/a',
    '/',
    '//a.test',
    '\\\\a',
    '/a\\b',
    'javascript:x',
    ' https://a.test',
    'https://a.test/\n',
    'data:x',
    'file:///x',
    'ftp://a.test',
    'a/b',
    '?q',
    '',
    '\x7f',
  ])
    assert.equal(urlOk(v), coreUrlOk(v), JSON.stringify(v))
})

test('the typed value follows the drawn input, as fieldType says', () => {
  const { doc, options } = everything()
  const c = compileSurface(doc, options)
  assert.ok(c.ok)
  const drawn = new Map<string, HtmlNode>()
  const find = (e: HtmlNode | string) => {
    if (typeof e === 'string') return
    const id = e.attrs?.['data-id']
    if (typeof id === 'string' && (e.tag === 'label' || e.tag === 'form'))
      drawn.set(id, e)
    e.children?.forEach(find)
  }
  find(c.tree)
  const form = doc.pages[0]!.root.children!.find(w => w.id === 'af')!
  const inputs = new Set<string | null>()
  // a checkbox and a switch give a boolean, which `type` alone says; a select and a radio their value
  const other = ['select', 'radio', 'checkbox', 'switch']
  for (const f of form.children!.filter(
    w => w.kind === 'field' && !other.includes(w.props!.input as string),
  )) {
    const input = drawn
      .get(f.id)!
      .children!.find(
        (x): x is HtmlNode =>
          typeof x !== 'string' && (x.tag === 'input' || x.tag === 'textarea'),
      )!
    const type = input.tag === 'textarea' ? null : String(input.attrs?.type)
    inputs.add(f.props!.input === undefined ? 'absent' : type)
    assert.equal(
      typeof typedValue(type, '5') === 'number',
      fieldType({ ...f.props }) === 'number',
      f.id,
    )
  }
  assert.deepEqual([...inputs].sort(), [
    'absent',
    'date',
    'email',
    'number',
    'range',
    'search',
  ])
  assert.ok(form.children!.some(w => w.props?.name === 'message'))
  assert.equal(typedValue('number', ''), undefined)
  assert.equal(typedValue('number', '1.5'), 1.5)
  assert.equal(typedValue('time', '09:05'), '09:05')
  assert.equal(typedValue('time', ''), '')
  assert.equal(fieldType({ name: 'name', input: 'time' }), 'string')
  assert.equal(typedValue('text', ''), '')
  assert.equal(typedValue(null, 'a'), 'a')
})

test('the family of a look is one of the known names, checked as it is typed', () => {
  const family = (f: LookFamily): Look['family'] => f
  assert.equal(family('Notebook'), 'Notebook')
  // @ts-expect-error a name in lower case is not a family
  family('notebook')
})
