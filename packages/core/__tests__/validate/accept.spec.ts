import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage } from '../../src/compile/index.ts'
import { onlyScheme } from '../../src/document/index.ts'
import type { Node } from '../../src/document/index.ts'
import { validateSite } from '../../src/validate/index.ts'
import { LOOK, node, sampleRegistry, siteWith, text } from '../kit.ts'

const accepting = (accept: unknown, more: Partial<Node> = {}) =>
  siteWith([text('t', 'Words', { accept, ...more } as Partial<Node>)])
const said = (accept: unknown) =>
  validateSite(accepting(accept), sampleRegistry()).map(p => [
    p.path,
    p.message,
  ])

test('accept takes a finding of culm check with a one-line reason of at most 200 characters, and nothing else', () => {
  assert.deepEqual(said({ 'gradient-text': 'The wordmark is a gradient.' }), [])
  assert.deepEqual(said({ overlap: 'x'.repeat(200) }), [])
  for (const [bad, path, message] of [
    ['overlap', 'accept', /must be an object of finding names/],
    [{}, 'accept', /must be an object of finding names/],
    [['overlap'], 'accept', /must be an object of finding names/],
    [{ nope: 'why' }, 'accept', /"nope", which is not a finding/],
    [{ 'taste.x': 'why' }, 'accept', /"taste.x", which is not a finding/],
    [{ invalid: 'why' }, 'accept', /"invalid", which cannot be accepted/],
    [
      { 'unnamed-link': 'why' },
      'accept',
      /"unnamed-link", which cannot be accepted: a screen reader/,
    ],
    [
      { 'h-scroll': 'why' },
      'accept',
      /"h-scroll", which cannot be accepted: .*names no block/,
    ],
    [{ overlap: '' }, 'accept.overlap', /needs a reason/],
    [{ overlap: '  ' }, 'accept.overlap', /needs a reason/],
    [{ overlap: true }, 'accept.overlap', /needs a reason/],
    [{ overlap: 'a\nb' }, 'accept.overlap', /needs a reason/],
    [{ overlap: 'x'.repeat(201) }, 'accept.overlap', /1 to 200 characters/],
  ] as const) {
    const out = said(bad)
    assert.equal(out.length, 1, JSON.stringify([bad, out]))
    assert.equal(out[0]![0], path)
    assert.match(out[0]![1]!, message)
  }
  const unknown = validateSite(accepting({ nope: 'why' }), sampleRegistry())
  assert.ok(unknown[0]!.allowed?.includes('overlap'))
  assert.ok(!unknown[0]!.allowed?.includes('invalid'))
})

test('accept is refused on a component use, with where to write it', () => {
  const doc = siteWith([
    {
      ...node('use', 'instance'),
      component: 'card',
      accept: { overlap: 'why' },
    } as Node,
  ])
  doc.components = [
    {
      id: 'card',
      name: 'Card',
      root: node('c', 'box'),
      props: [],
      variants: [],
    },
  ]
  const at = validateSite(doc, sampleRegistry()).filter(
    p => p.path === 'accept',
  )
  assert.equal(at.length, 1)
  assert.match(at[0]!.message, /on a part inside the component/)
})

test('accept writes nothing to the page, live or measured', () => {
  const html = (accept: object | undefined, mode?: 'measure') => {
    const r = compilePage(accepting(accept), 'home', {
      registry: sampleRegistry(),
      data: { rows: {} },
      links: { page: s => s, file: s => s },
      ...(mode ? { mode } : {}),
    })
    assert.ok(r.ok, JSON.stringify(r))
    return r.html
  }
  for (const mode of [undefined, 'measure'] as const)
    assert.equal(
      html({ 'orphan-heading': 'SECRET REASON' }, mode),
      html(undefined, mode),
    )
})

test('a look fixed to light is not refused for a dark palette no visitor gets; a scheme button brings the check back', () => {
  const at = (dark: 'light' | 'auto', kids: Node[] = []) =>
    validateSite(
      siteWith(kids, { look: { ...LOOK, brand: '#0b0b0b', dark } }),
      sampleRegistry(),
    ).filter(p => /^In dark/.test(p.message)).length
  const button: Node = {
    ...node('sw', 'button'),
    props: { label: 'Dark' },
    on: [{ on: 'click', do: { scheme: 'dark' } }],
  }
  assert.equal(at('auto'), 1)
  assert.equal(at('light'), 0)
  assert.equal(at('light', [button]), 1)
})

test('onlyScheme names the one scheme a visitor can get, and assumes no shape of the document', () => {
  const site = siteWith([], { look: { ...LOOK, dark: 'dark' } })
  assert.equal(onlyScheme(site), 'dark')
  assert.equal(onlyScheme(siteWith([])), undefined)
  for (const v of [undefined, null, 1, [], {}, { look: 1 }])
    assert.equal(onlyScheme(v), undefined)
  const loop: Record<string, unknown> = { look: { dark: 'light' } }
  loop.pages = [loop]
  assert.equal(onlyScheme(loop), 'light')
})
