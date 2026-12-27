import assert from 'node:assert/strict'
import test from 'node:test'
import { htmlOf } from '../../../tools/__browser__/forms.fixtures.ts'
import type { Node } from '../../src/index.ts'
import { node, text } from '../kit.ts'

test('a visually hidden text is on the page with the class that hides it', () => {
  const t = text('t', 'Opens in a new tab')
  const html = htmlOf([
    { ...t, props: { ...t.props, visuallyHidden: true } },
    node('b', 'box', []),
  ])
  assert.match(html, /<p[^>]* class="[^"]*\bs-vh"[^>]*>Opens in a new tab<\/p>/)
  assert.match(html, /\.s-vh\)\{position:absolute/)
})

const field = (id: string, props: object): Node => ({
  ...node(id, 'field'),
  props: { label: id, post: id, ...props },
})
const form = (children: Node[], more: object = {}): Node => ({
  ...node('fm', 'form', children),
  props: { formId: 'F' },
  ...more,
})

test('the direction of a field is written on its control', () => {
  const html = htmlOf([
    form([
      field('tel', { input: 'tel', dir: 'ltr' }),
      field('msg', { name: 'message', dir: 'rtl' }),
    ]),
  ])
  assert.match(html, /<input name="tel" [^>]*dir="ltr"/)
  assert.match(html, /<textarea name="msg" [^>]*dir="rtl"/)
  for (const input of ['checkbox', 'switch', 'range'])
    assert.throws(
      () => htmlOf([form([field('f', { input, dir: 'ltr' })])]),
      /This control has no text of its own: set the direction on its block\./,
      input,
    )
})
