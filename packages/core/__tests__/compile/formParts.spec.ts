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

test('legend styles the question of a radio, in every layer', () => {
  const radio = (style: object, input = 'radio'): Node => ({
    ...field('q', {
      input,
      ...(input === 'radio' && { options: [{ value: 'a', label: 'A' }] }),
    }),
    style: style as Node['style'],
  })
  const html = htmlOf([
    {
      ...form([
        radio({
          base: { size: 16, legend: { size: 24, weight: 700 } },
          phone: { legend: { size: 20 } },
          dark: { legend: { color: 'brand' } },
          invalid: { legend: { color: 'ink' } },
          when: [{ state: 's', is: 'b', decl: { legend: { size: 30 } } }],
        }),
      ]),
      state: [{ name: 's', values: ['a', 'b'], initial: 'a' }],
    },
  ])
  const [, wrap, c] = /<fieldset class="(\S+) (\S+)"/.exec(html)!
  assert.ok(html.includes(`.${c}>legend{font-size:24px;font-weight:700}`), c)
  assert.ok(html.includes(`.${c}>legend{font-size:20px}`))
  assert.ok(
    html.includes(`) .${c}>legend{color:var(--s-brand)}`),
    'the dark layer',
  )
  assert.match(
    html,
    new RegExp(
      `\\.${c}:where\\(:has\\(input[^{]*>legend\\{color:var\\(--s-ink`,
    ),
  )
  assert.ok(
    html.includes(
      `:where([data-s-s="b"]) .${c}>legend,.${c}:where([data-s-s="b"])>legend{font-size:30px}`,
    ),
  )
  // the group and its choices keep their own size
  assert.match(html, new RegExp(`\\.${wrap}\\{[^}]*font-size:16px`))
  assert.throws(
    () => htmlOf([form([radio({ base: { legend: { size: 24 } } }, 'text')])]),
    /legend styles the question of a radio: on this field use size\./,
  )
})
