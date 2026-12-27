import assert from 'node:assert/strict'
import test from 'node:test'
import { htmlOf } from '../../../tools/__browser__/forms.fixtures.ts'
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
