// A static form posts a password only to an address the host says expects one (`links.passwords`).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  compilePage,
  compileSite,
  compileSubtree,
} from '../../src/compile/index.ts'
import type { Links, Node, SiteDocument } from '../../src/index.ts'
import { node, sampleRegistry, siteWith } from '../kit.ts'
import { comp, using } from '../validate/helpers.ts'

const registry = sampleRegistry()
const SAID =
  'This form would post the password to the address `links.form` gives, and the host has not said that address expects one: set `links.passwords: true` where it is a sign-in service, or make this a live form with a POST source.'
const PLAIN =
  'This form would post the password to an address that is not https, where others can read it on the way: give `links.form` an https address or a path of this site, or make this a live form with a POST source.'
const UNUSABLE =
  'This form should post the password to the address `links.form` gives, but that address cannot be used: write it as `https://host/path`, or as a path of this site that starts with one `/`, with no space before it.'
const field = (id: string, props: object = {}): Node => ({
  ...node(id, 'field'),
  props: { name: 'name', label: id, ...props },
})
const pass = (id = 'pw', props: object = {}) =>
  field(id, { input: 'password', post: 'secret', ...props })
const form = (id: string, children: Node[], more: object = {}): Node =>
  ({ ...node(id, 'form', children), ...more }) as Node
const links = (to?: string, passwords?: unknown): Links => ({
  page: s => s,
  file: f => f,
  ...(to !== undefined && { form: () => to }),
  ...(passwords !== undefined && { passwords: passwords as boolean }),
})
const page = (
  doc: SiteDocument,
  l: Links,
  mode: 'live' | 'edit' | 'measure' = 'live',
) => compilePage(doc, 'home', { registry, mode, links: l })
const told = (r: { problems: unknown[] }) =>
  (r.problems as Record<string, unknown>[]).map(p => [
    p.code,
    p.nodeId,
    p.path,
    p.message,
  ])
const signIn = siteWith([form('f', [field('who'), pass()])])
const HOST = 'https://forms.example/x'

test('a password in a static form with an address is refused at the field, until the host says the address expects one', () => {
  for (const to of [HOST, '/_forms'])
    for (const passwords of [undefined, false, 'yes', 1]) {
      const r = page(signIn, links(to, passwords))
      assert.equal(r.ok, false)
      assert.deepEqual(told(r), [
        ['POLICY_VIOLATION', 'pw', 'props.input', SAID],
      ])
    }
  for (const to of [HOST, '/_forms']) {
    const r = page(signIn, links(to, true))
    assert.ok(r.ok)
    assert.ok(r.html.includes(`action="${to}"`))
    assert.deepEqual(r.problems, [])
  }
})

test('an address that others can read on the way is refused even for a sign-in service', () => {
  for (const to of [
    'http://sign-in.example/x',
    'HTTP://sign-in.example',
    'http:sign-in.example',
    'http://localhost.example',
    'http://127.0.0.1.example',
    'mailto:me@example.com',
  ]) {
    const r = page(signIn, links(to, true))
    assert.equal(r.ok, false, to)
    assert.deepEqual(told(r), [
      ['POLICY_VIOLATION', 'pw', 'props.input', PLAIN],
    ])
  }
  for (const to of [
    'http://localhost:8787/in',
    'http://app.localhost/in',
    'http://127.0.0.1:3000',
    'http://[::1]:3000/',
    'HTTPS://sign-in.example',
  ])
    assert.ok(page(signIn, links(to, true)).ok, to)
})

test('an address that cannot be used is told where the host says it expects a password, not dropped', () => {
  for (const to of [
    'sign-in',
    '//sso.example/in',
    ' https://sso.example',
    '?x',
    'javascript:x',
    '',
  ]) {
    const r = page(signIn, links(to, true))
    assert.equal(r.ok, false, to)
    assert.deepEqual(told(r), [
      ['POLICY_VIOLATION', 'pw', 'props.input', UNUSABLE],
    ])
    // the host's contact form is as before
    assert.ok(
      page(siteWith([form('f', [field('who')])]), links(to, true)).ok,
      to,
    )
  }
})

test('a password field in a list is told once, at its id in the document', () => {
  const list = {
    ...node('l', 'list', [node('row', 'column', [form('f', [pass()])])]),
    repeat: { source: 'projects' },
  } as Node
  const r = compilePage(siteWith([list]), 'home', {
    registry,
    links: links(HOST),
    data: {
      rows: { projects: [{ title: 'a' }, { title: 'b' }, { title: 'c' }] },
    } as never,
  })
  assert.equal(r.ok, false)
  assert.deepEqual(told(r), [['POLICY_VIOLATION', 'pw', 'props.input', SAID]])
})

test('with no address, or none that is safe, the form posts to its own page and nothing is refused', () => {
  for (const l of [links(), links(''), links('javascript:x'), links('//x.y')]) {
    const r = page(signIn, l)
    assert.ok(r.ok)
    assert.doesNotMatch(r.html, /<form[^>]* action=/)
    assert.deepEqual(r.problems, [])
    assert.deepEqual(compileSite(signIn, { registry, links: l }).problems, [])
  }
})

test('a form with no password, and a live form with one, are taken with any address', () => {
  assert.ok(page(siteWith([form('f', [field('who')])]), links(HOST)).ok)
  const doc: SiteDocument = {
    ...siteWith([
      form(
        'f',
        [
          field('who', { key: 'who' }),
          field('pw', { key: 'pw', input: 'password' }),
        ],
        {
          live: {
            load: 'submit',
            source: 'login',
            send: { who: { field: 'who' }, pw: { field: 'pw' } },
          },
        },
      ),
    ]),
    backends: [{ name: 'api', url: 'https://api.example' }],
    liveSources: [
      { name: 'login', backend: 'api', path: '/login', method: 'POST' },
    ],
  } as never
  const r = page(doc, links(HOST))
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.ok(!r.html.includes(HOST))
})

test('the page is judged as it is drawn: a component part, an override, a look, deep in a form, the header and the footer', () => {
  const card = (props: object, more: object = {}) =>
    comp('card', form('root', [field('p', props)]), { props: [], ...more })
  const of = (use: object, c: ReturnType<typeof comp>): SiteDocument => ({
    ...siteWith([{ ...using(use), slot: {} } as Node]),
    components: [c],
  })
  const at = (d: SiteDocument) => {
    const r = page(d, links(HOST))
    assert.equal(r.ok, false)
    return told(r)
  }
  const use = using().id
  const want = [['POLICY_VIOLATION', `${use}.p`, 'props.input', SAID]]
  assert.deepEqual(at(of({}, card({ input: 'password' }))), want)
  assert.deepEqual(
    at(of({ overrides: { p: { props: { input: 'password' } } } }, card({}))),
    want,
  )
  assert.deepEqual(
    at(
      of(
        { set: { look: 'b' } },
        card(
          {},
          {
            props: [
              {
                key: 'look',
                label: 'Look',
                type: 'choice',
                options: ['a', 'b'],
              },
            ],
            variants: [
              {
                when: { look: 'b' },
                patch: { p: { props: { input: 'password' } } },
              },
            ],
          },
        ),
      ),
    ),
    want,
  )
  assert.ok(page(of({ set: {} }, card({})), links(HOST)).ok)
  assert.deepEqual(
    at(
      siteWith([
        form('f', [node('c', 'column', [node('b', 'box', [pass()])])]),
      ]),
    ),
    [['POLICY_VIOLATION', 'pw', 'props.input', SAID]],
  )
  for (const where of ['header', 'footer'] as const) {
    const d = siteWith([])
    d[where] = { ...d[where], children: [form('f', [pass()])] }
    assert.deepEqual(at(d), [['POLICY_VIOLATION', 'pw', 'props.input', SAID]])
  }
})

test('compileSite leaves the page out with the same problem, and keeps the other pages', () => {
  const d = structuredClone(signIn)
  d.pages.push({
    ...structuredClone(d.pages[0]!),
    id: 'two',
    slug: '/two',
    root: node('r2', 'column', []),
  })
  const r = compileSite(d, { registry, links: links(HOST) })
  assert.deepEqual(told(r), [
    ['POLICY_VIOLATION', 'pw', 'pages.home.props.input', SAID],
  ])
  assert.deepEqual(
    r.manifest.pages.map(p => p.id),
    ['two'],
  )
  assert.ok(r.files.every(f => !f.content.includes('type="password"')))
  const ok = compileSite(d, { registry, links: links(HOST, true) })
  assert.deepEqual(ok.problems, [])
})

test('the editor opens the page, is told, and draws the form without the address; a measured page is refused as the live one is', () => {
  const r = page(signIn, links(HOST), 'edit')
  assert.ok(r.ok, JSON.stringify(r.problems))
  assert.ok(r.html.includes('type="password"'))
  assert.ok(!r.html.includes(HOST))
  const want = [['POLICY_VIOLATION', 'pw', 'props.input', SAID]]
  assert.deepEqual(told(r), want)
  const part = compileSubtree(signIn, 'home', 'f', {
    registry,
    links: links(HOST),
  })
  assert.ok(part.ok && !part.html.includes(HOST))
  assert.deepEqual(told(part), want)
  const measured = page(signIn, links(HOST), 'measure')
  assert.equal(measured.ok, false)
  assert.deepEqual(told(measured), want)
  for (const mode of ['edit', 'measure'] as const) {
    const ok = page(signIn, links(HOST, true), mode)
    assert.ok(ok.ok && ok.html.includes(HOST), mode)
    assert.deepEqual(ok.problems, [])
    // with no address from the host there is nothing to refuse
    assert.deepEqual(page(signIn, links(), mode).problems, [])
  }
})

test('a host whose links are a class instance is read the same', () => {
  class Host {
    passwords = true
    to = HOST
    page(s: string) {
      return s
    }
    file(f: string) {
      return f
    }
    form() {
      return this.to
    }
  }
  assert.ok(page(signIn, new Host()).ok)
})

test('a password is judged for the form it is in', () => {
  const doc = siteWith([
    form('in', [pass('p1')], { props: { formId: 'Sign in' } }),
    form('news', [pass('p2')], { props: { formId: 'News' } }),
  ])
  const r = page(doc, {
    page: s => s,
    file: f => f,
    form: () => HOST,
    passwords: id => id === 'Sign in',
  })
  assert.equal(r.ok, false)
  assert.deepEqual(told(r), [['POLICY_VIOLATION', 'p2', 'props.input', SAID]])
})
