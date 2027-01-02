// A field that takes a file: what it writes, how its form is sent, and every place that cannot read one.
import '../asWritten.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { compilePage, validateSite, type Node } from '../../src/index.ts'
import { node, sampleRegistry, siteWith } from '../kit.ts'
import { found, surfaceDoc } from '../surfaceKit.ts'

const registry = sampleRegistry()
const file = (props: object = {}, more: object = {}): Node =>
  ({
    ...node('f', 'field'),
    props: { name: 'name', label: 'CV', input: 'file', ...props },
    ...more,
  }) as Node
const form = (f: Node, more: object = {}): Node =>
  ({ ...node('fm', 'form', [f]), ...more }) as Node
const html = (w: Node) => {
  const r = compilePage(siteWith([w]), 'home', { registry, mode: 'live' })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.html
}
const said = (w: Node) =>
  validateSite(siteWith([w]), registry).map(p => [p.nodeId, p.path])
const own = (props: object, more: object = {}) =>
  said(form(file(props, more))).map(x => x[1])

test('a file field writes an input that takes a file, and its form posts files', () => {
  const page = html(
    form(
      file({
        post: 'cv',
        fileTypes: '.pdf, image/*,text/plain',
        multiple: true,
        required: true,
        hint: 'A PDF.',
      }),
    ),
  )
  const input = /<input[^>]*type="file"[^>]*>/.exec(page)![0]
  for (const part of [
    ' name="cv"',
    ' accept=".pdf, image/*,text/plain"',
    ' multiple',
    ' required',
    ' aria-describedby=',
  ])
    assert.ok(input.includes(part), `${part} in ${input}`)
  assert.match(page, /<form[^>]* enctype="multipart\/form-data"/)
  // a form with no file is sent as before, and a live form sends nothing by itself
  assert.ok(!html(form(file({ input: 'text' }))).includes('enctype'))
  assert.ok(!html(form(file({ input: 'text' }))).includes('file-selector'))
  assert.ok(page.includes('::file-selector-button'))
})

test('what does not fit a file is refused', () => {
  assert.deepEqual(own({}), [])
  for (const fileTypes of ['.pdf', 'image/*', 'image/png,.heic', '.tar.gz'])
    assert.deepEqual(own({ fileTypes }), [], fileTypes)
  for (const fileTypes of [
    '',
    'pdf',
    'image',
    '.pdf;.doc',
    '*/*x',
    'image/*,',
    7,
  ])
    assert.deepEqual(own({ fileTypes }), ['props.fileTypes'], String(fileTypes))
  assert.deepEqual(own({ fileTypes: '.pdf', input: 'text' }), [
    'props.fileTypes',
  ])
  assert.deepEqual(own({ multiple: true, input: 'text' }), ['props.multiple'])
  assert.deepEqual(own({ value: 'a.pdf' }), ['props.value'])
  assert.deepEqual(own({ autocomplete: 'name' }), ['props.autocomplete'])
  assert.deepEqual(own({}, { style: { base: { placeholder: 'ink' } } }), [
    'style.base.placeholder',
  ])
  assert.deepEqual(own({}, { style: { base: { fieldSizing: 'content' } } }), [
    'style.base.fieldSizing',
  ])
})

test('drawn as an icon, it is a button with that icon, named by its words', () => {
  const style = { base: { appearance: 'none' } }
  const page = html(
    form({
      ...file({}, { style }),
      props: {
        name: 'name',
        input: 'file',
        placeholder: 'Attach a file',
        icon: 'plus',
      },
    } as Node),
  )
  const input = /<input[^>]*type="file"[^>]*>/.exec(page)![0]
  assert.match(input, / aria-label="Attach a file"/)
  assert.ok(!input.includes(' placeholder='))
  assert.match(page, /<span class="[^"]*s-file[^"]*"><input[^>]*><svg/)
  // the browser's button has words of its own, so an icon needs it gone, and a file field without its button needs one
  assert.deepEqual(own({ icon: 'plus' }), ['props.icon'])
  assert.deepEqual(own({}, { style }), ['style.base.appearance'])
  assert.deepEqual(own({ icon: 'plus' }, { style }), [])
  // its size is the control's; what would show nothing is told
  assert.deepEqual(
    own(
      { icon: 'plus' },
      {
        style: {
          base: {
            appearance: 'none',
            padding: 30,
            input: {
              width: 36,
              height: 36,
              color: 'brand',
              weight: 700,
              size: 20,
            },
          },
        },
      },
    ),
    [
      'style.base.padding',
      'style.base.input.color',
      'style.base.input.size',
      'style.base.input.weight',
    ],
  )
})

test('a file is refused where a value is read as text', () => {
  const tool = { name: 'go', description: 'Goes.' }
  assert.ok(
    validateSite(siteWith([form(file(), { tool })]), registry).some(p =>
      /takes a file/.test(p.message),
    ),
  )
  assert.ok(found(surfaceDoc(file({ key: 'cv' }))).length)
  // a surface does not offer what it refuses
  assert.ok(
    found(surfaceDoc(file({ key: 'cv', input: 'datee' }))).every(
      x => !JSON.stringify(x).includes('file'),
    ),
  )
  const site = {
    ...siteWith([
      form(file({ key: 'cv' }), {
        live: { source: 'save', load: 'submit', send: {} },
      }),
    ]),
    backends: [{ name: 'api', url: 'https://api.example' }],
    liveSources: [
      { name: 'save', backend: 'api', path: '/save', method: 'POST' },
    ],
  } as never
  assert.deepEqual(
    validateSite(site, registry).map(p => p.path),
    ['props.input'],
  )
})
