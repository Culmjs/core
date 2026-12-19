// Task 2.9: an override reaches the top part of a nested component, which an unrolled tree names by its use's id (`i`, not `i.t`).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { validateSite } from '../../src/index.ts'
import type { Component, Node, SiteDocument } from '../../src/index.ts'
import { plan } from '../../src/ops/index.ts'
import { node, projectsList, sampleRegistry, siteWith } from '../kit.ts'
import { PROFILE, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'

const reg = sampleRegistry()
const use = (id: string, component: string, more: object = {}): Node =>
  ({ ...node(id, 'instance'), component, ...more }) as Node
const comp = (id: string, root: Node, more: object = {}): Component =>
  ({ id, name: id, root, props: [], variants: [], ...more }) as Component
const words = (level = 'p', runs: object[] = [{ text: 'Master' }]): Node =>
  ({ ...node('t', 'text'), props: { level, runs } }) as Node

/** Each way a use can put `b`, whose top part is `t`, one or two components down, with the override key that names `t` and the unrolled id of it. */
const ways = (top: Node, more: object = {}) =>
  [
    ['inside', 'a', 'i.t', 'u.i'],
    ['on top', 'm', 'i.t', 'u'],
    ['two down', 'z', 'j.i.t', 'u.j'],
    ['two down, on top of both', 'y', 'j.i.t', 'u'],
  ].map(([what, component, key, id]) => ({
    what: what!,
    component: component!,
    key: key!,
    id: id!,
    components: [
      comp('b', top, more),
      comp('a', node('aroot', 'column', [use('i', 'b')])),
      comp('m', use('i', 'b')),
      comp('z', node('zroot', 'column', [use('j', 'm')])),
      comp('y', use('j', 'm')),
    ],
  }))
type Way = ReturnType<typeof ways>[number]

const doc = (
  w: Way,
  override: object,
  more: Partial<SiteDocument> = {},
  around = (u: Node) => [u],
) =>
  siteWith(
    around(use('u', w.component, { overrides: { [w.key]: override } })),
    {
      components: w.components,
      ...more,
    },
  )
const problems = (d: SiteDocument) =>
  validateSite(d, reg).map(p => [p.nodeId, p.path])
const html = (d: SiteDocument) => {
  const r = compilePage(d, 'home', { registry: reg, mode: 'live' })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}

test('an override on the top part of a nested component is drawn, on a site and on a surface', () => {
  const change = {
    props: { level: 'h2', runs: [{ text: 'Mine' }] },
    style: { base: { color: '#ff00aa' } },
  }
  for (const w of ways(words())) {
    const d = doc(w, change)
    assert.deepEqual(problems(d), [], w.what)
    const page = html(d)
    assert.match(page.html, /<h2[^>]*>Mine<\/h2>/, w.what)
    assert.doesNotMatch(page.html, /Master/, w.what)
    assert.match(page.css, /color:#ff00aa/, w.what)
    const s = compileSurface(
      {
        ...surfaceDoc(
          use('u', w.component, { overrides: { [w.key]: change } }),
        ),
        components: w.components,
      },
      {
        registry: surfaceRegistry(),
        profile: { ...PROFILE, pieces: w.components.map(c => c.id) },
        links: { page: p => p, file: () => '' },
      },
    )
    assert.ok(s.ok, JSON.stringify(!s.ok && s.problems))
    const tree = JSON.stringify(s.tree)
    assert.match(tree, /"tag":"h2"/, w.what)
    assert.match(tree, /Mine/, w.what)
    assert.match(s.css, /color:#ff00aa/, w.what)
  }
})

test('an override that hides the top part of a nested component hides it, also where that part is the top of the use', () => {
  for (const w of ways(words())) {
    const { css } = html(doc(w, { hide: { phone: true } }))
    const plain = html(doc(w, {})).css
    assert.equal((css.match(/display:none/g) ?? []).length, 1, w.what)
    assert.doesNotMatch(plain, /display:none/, w.what)
    // the use's own hide joins it
    const both = doc(w, { hide: { phone: true } })
    both.pages[0]!.root.children![0]!.hide = { tablet: true }
    assert.equal(
      (html(both).css.match(/display:none/g) ?? []).length,
      2,
      w.what,
    )
  }
})

test('an override on the part wins over a set, a look and a binding on it, which reach it as before', () => {
  const more = {
    props: [
      { key: 'say', label: 'S', type: 'text', part: 't', field: 'text' },
      { key: 'look', label: 'L', type: 'choice', options: ['a', 'b'] },
    ],
    variants: [
      {
        when: { look: 'b' },
        patch: { t: { props: { level: 'h3' } } },
      },
    ],
  }
  const [inside] = ways(words(), more)
  const inner = (extra: object) =>
    ({
      ...inside!,
      components: [
        inside!.components[0]!,
        comp('a', node('aroot', 'column', [use('i', 'b', extra)])),
      ],
    }) as Way
  const picked = inner({ set: { say: 'Set', look: 'b' } })
  assert.match(html(doc(picked, {})).html, /<h3[^>]*>Set<\/h3>/)
  assert.match(
    html(doc(picked, { props: { level: 'h2' } })).html,
    /<h2[^>]*>Set<\/h2>/,
  )
  assert.match(
    html(doc(picked, { props: { runs: [{ text: 'Mine' }] } })).html,
    /<h3[^>]*>Mine<\/h3>/,
  )
  const bound = inner({ bind: { say: { from: 'site', field: 'motto' } } })
  const drawn = (override: object) => {
    const r = compilePage(doc(bound, override), 'home', {
      registry: reg,
      mode: 'live',
      data: { rows: {}, values: { motto: 'Bound' } },
    })
    assert.ok(r.ok)
    return r.html
  }
  assert.match(drawn({}), /<p[^>]*>Bound<\/p>/)
  assert.match(drawn({ props: { level: 'h2' } }), /<h2[^>]*>Bound<\/h2>/)
  assert.match(
    drawn({ props: { runs: [{ text: 'Mine' }] } }),
    /<p[^>]*>Mine<\/p>/,
  )
})

test('an override that names no part, or a part below the top one, is as it was', () => {
  const nested = node('t', 'column', [{ ...words(), id: 'low' }])
  for (const w of ways(nested)) {
    const low = { ...w, key: w.key.replace(/t$/, 'low') }
    assert.match(
      html(doc(low, { props: { level: 'h2' } })).html,
      /<h2[^>]*>Master/,
      w.what,
    )
    const ghost = { ...w, key: w.key.replace(/t$/, 'ghost') }
    assert.deepEqual(
      problems(doc(ghost, { props: { level: 'h2' } })),
      [['u', `overrides.${ghost.key}`]],
      w.what,
    )
  }
})

test('the checks of the composed tree judge the override that is drawn', () => {
  const at = (w: Way, path: string) => [
    ['u', w.id === 'u' ? path : `parts.${w.id.slice(2)}.${path}`],
  ]
  const button = (props: object = {}): Node =>
    ({ ...node('t', 'button'), props: { label: 'Go', ...props } }) as Node
  const each = (
    top: Node,
    override: object,
    path: string,
    more: Partial<SiteDocument> = {},
    around?: (u: Node) => Node[],
  ) => {
    for (const w of ways(top)) {
      assert.deepEqual(problems(doc(w, {}, more, around)), [], w.what)
      assert.deepEqual(
        problems(doc(w, override, more, around)),
        at(w, path),
        `${w.what}: ${path}`,
      )
    }
  }
  // the focus mark
  each(
    button(),
    { style: { focus: { outline: 'none' } } },
    'style.focus.outline',
  )
  // a disabled link, and a disabled block that holds a working button
  each(
    button({ link: { url: 'https://x.org/' } }),
    { props: { disabled: true } },
    'props.disabled',
  )
  each(
    node('t', 'box', [{ ...button(), id: 'go' }]),
    { props: { disabled: true } },
    'props.disabled',
  )
  // a dialog with no name
  each(
    node('t', 'box', [{ ...words(), id: 'p' }]),
    { props: { layer: 'dialog' } },
    'props.labelledBy',
  )
  // a tag that loses a word, and a menu's toggle
  each(node('t', 'box'), { props: { tag: 'été' } }, 'props.tag')
  each(
    { ...node('t', 'menu'), props: { which: 'menu' } } as Node,
    { props: { toggle: 'icon' } },
    'props.toggle',
  )
  // a row of a live list
  const live = {
    backends: [{ name: 'api', url: 'https://api.example.com' }],
    liveSources: [
      { name: 'feed', backend: 'api', path: '/feed', method: 'GET' as const },
    ],
  }
  each(
    words(),
    {
      props: {
        level: 'code',
        runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
      },
    },
    'props.runs',
    live,
    u => [
      {
        ...projectsList('pl'),
        live: { source: 'feed', load: 'view' },
        children: [node('row', 'column', [u])],
      } as Node,
    ],
  )
})

test('detaching a use keeps the override on a nested top part', () => {
  for (const w of ways(words())) {
    const r = plan(doc(w, { props: { level: 'h2' } }), reg, {
      site: 'x',
      baseRevision: 0,
      key: 'k',
      ops: [{ op: 'detach', tree: { page: 'home' }, id: 'u' }],
    } as never)
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    assert.match(JSON.stringify(r.doc.pages), /"level":"h2"/, w.what)
  }
})
