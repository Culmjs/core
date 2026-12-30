import assert from 'node:assert/strict'
import test from 'node:test'
import {
  helped,
  htmlOf,
  steps,
} from '../../../tools/__browser__/forms.fixtures.ts'
import { node, text } from '../kit.ts'

test('a hint and an error describe the control, and are no part of its name', () => {
  const html = htmlOf([helped()])
  assert.match(
    html,
    /<span id="w-em-l">Email<\/span><input name="email" aria-describedby="w-em-h w-em-e" aria-labelledby="w-em-l" aria-invalid="true"[^>]*><span id="w-em-h" class="s-hint">/,
  )
  // a radio group says it once, on the group
  assert.match(html, /<fieldset[^>]* aria-describedby="w-sz-h"><legend>/)
  assert.equal(html.match(/aria-describedby="w-sz-h"/g)!.length, 1)
})

test('only a form a browser may refuse carries the form script', () => {
  assert.ok(htmlOf([steps()]).includes('document._A'))
  assert.ok(!htmlOf([helped()]).includes('document._A'))
})

test('a form the server checks turns the browser off, and an alert takes the focus', () => {
  const f = steps()
  const html = htmlOf([
    {
      ...node('al', 'column', [text('t', 'Fix this')]),
      props: { alert: true },
    },
    { ...f, props: { ...f.props, validate: 'server' } },
  ])
  assert.match(html, /<form[^>]* novalidate/)
  assert.match(html, /<div[^>]* role="alert" tabindex="-1" autofocus/)
  assert.ok(!html.includes('document._A'))
})

test('autocomplete and `valid` are checked', () => {
  const bad = helped()
  bad.children![0]!.props!.autocomplete = 'Work, Email'
  assert.throws(() => htmlOf([bad]), /props\.autocomplete/)
  const out = steps(true)
  const next = out.children!.find(c => c.id === 'nx')!
  out.children = out.children!.filter(c => c !== next)
  assert.throws(
    () =>
      htmlOf([
        {
          ...node('w', 'column', [out, next]),
          state: out.state,
          required: false,
        },
      ]),
    /form/,
  )
})

test('`valid` is refused where nothing would read it', () => {
  const linked = steps(true)
  linked.children!.find(c => c.id === 'nx')!.props!.link = {
    url: 'https://a.test/',
  }
  assert.throws(() => htmlOf([linked]), /valid works on a button with no link/)
  const server = steps(true)
  server.props = { ...server.props, validate: 'server' }
  assert.throws(() => htmlOf([server]), /leaves that to the server/)
})

test('autocomplete reaches a select and a message, and is refused on a tick box', () => {
  const f = helped()
  const by = (id: string) => f.children!.find(c => c.id === id)!
  by('pk').props!.autocomplete = 'country'
  by('em').props = { name: 'message', autocomplete: 'street-address' }
  const html = htmlOf([f])
  assert.match(html, /<select[^>]* autocomplete="country"/)
  assert.match(html, /<textarea[^>]* autocomplete="street-address"/)
  by('ok').props!.autocomplete = 'name'
  assert.throws(() => htmlOf([f]), /takes no autocomplete/)
})
