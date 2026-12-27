// Task 2.9: an override reaches the top part of a nested component, which an unrolled tree names by its use's id (`i`, not `i.t`), and a `hide` on a top part is kept.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { validateSite } from '../../src/index.ts'
import type { Component, Node, SiteDocument } from '../../src/index.ts'
import { pageOutline, plan } from '../../src/ops/index.ts'
import { node, projectsList, sampleRegistry, siteWith } from '../kit.ts'
import { unrollEnv, unrollInstances } from '../../src/validate/unroll.ts'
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

const PICK = { set: { look: 'b' } }
type Hide = { desktop?: true; tablet?: true; phone?: true }
const HIDES: Hide[] = [
  { phone: true },
  { tablet: true },
  { desktop: true },
  { desktop: true, tablet: true, phone: true },
]
/**
 * Each way a change hides `top`, the top part `t` of component `b`, with the same site written with that `hide` on the use of `b` itself, which was always
 * kept. The use of `b` sits on the page, inside a component, on top of one, and on top of two.
 */
const hidings = (top: Node, hide: Hide, more: object = {}) => {
  const looked = {
    ...more,
    props: [{ key: 'look', label: 'L', type: 'choice', options: ['a', 'b'] }],
    variants: [{ when: { look: 'b' }, patch: { t: { hide } } }],
  }
  const plain = comp('b', top, more)
  const over = { overrides: { t: { hide } } }
  // the page's use, and the components between it and `b`, for a given use of `b`
  const places: [string, (more: object) => [Node, Component[]]][] = [
    ['on the page', m => [use('u', 'b', m), []]],
    [
      'inside a component',
      m => [
        use('u', 'a'),
        [comp('a', node('aroot', 'column', [use('i', 'b', m)]))],
      ],
    ],
    [
      'on top of a component',
      m => [use('u', 'm'), [comp('m', use('i', 'b', m))]],
    ],
    [
      'on top of two',
      m => [
        use('u', 'y'),
        [comp('y', use('j', 'm')), comp('m', use('i', 'b', m))],
      ],
    ],
  ]
  return places.flatMap(([where, at], n) => {
    const key = ['t', 'i.t', 'i.t', 'j.i.t'][n]!
    const [u, between] = at({})
    // a `hide` written on a component's own top block is the master's, not a use's, so the twin has it on the page's use
    const [twin, around]: [Node, Component[]] = where.startsWith('on top')
      ? [{ ...u, hide }, between]
      : at({ hide })
    const same = { node: twin, components: [...around, plain] }
    const [o, betweenO] = at(over)
    const [l, betweenL] = at(PICK)
    return [
      {
        what: `an override, ${where}`,
        node: o,
        components: [...betweenO, plain],
        same,
        key,
      },
      {
        what: `a look, ${where}`,
        node: l,
        components: [...betweenL, comp('b', top, looked)],
        same,
        key,
      },
    ]
  })
}
type Drawn = { node: Node; components: Component[] }
const siteOf = (
  d: Drawn,
  around = (n: Node): Node[] => [n],
  more: Partial<SiteDocument> = {},
) => siteWith(around(d.node), { components: d.components, ...more })

test("a hide an override or a look gives a component's top part is applied, as one written on the use is: one tree, one page, one surface", () => {
  for (const hide of HIDES)
    for (const h of hidings(words(), hide)) {
      const what = `${h.what}, ${Object.keys(hide)}`
      const tree = (x: Drawn) => {
        const d = siteOf(x)
        assert.deepEqual(problems(d), [], what)
        return unrollInstances(
          d.pages[0]!.root,
          d.components,
          unrollEnv(d, reg.kinds(), reg.styles()),
        )
      }
      // every check and every page is made from this tree
      assert.deepEqual(tree(h), tree(h.same), what)
      const page = html(siteOf(h))
      const twin = html(siteOf(h.same))
      assert.equal(page.html, twin.html, what)
      assert.equal(page.stats.elements, twin.stats.elements, what)
      const all = Object.keys(hide).length === 3
      assert.equal(/Master/.test(page.html), !all, what)
      assert.match(page.css, /display:none/, what)
      const surface = (x: Drawn) => {
        const r = compileSurface(
          { ...surfaceDoc(x.node), components: x.components },
          {
            registry: surfaceRegistry(),
            profile: { ...PROFILE, pieces: x.components.map(c => c.id) },
            links: { page: s => s, file: () => '' },
          },
        )
        assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
        return [r.tree, r.css]
      }
      assert.deepEqual(surface(h), surface(h.same), what)
    }
})

test("a use's own hide joins the one its override or its look gives the top part, and the master's own stays out", () => {
  const read = (x: Drawn) => {
    const d = siteOf(x)
    const root = unrollInstances(
      d.pages[0]!.root,
      d.components,
      unrollEnv(d, reg.kinds(), reg.styles()),
    )
    return root.children![0]!.hide
  }
  for (const h of hidings(words(), { phone: true }).slice(0, 2)) {
    assert.deepEqual(read(h), { phone: true }, h.what)
    assert.deepEqual(
      read({ ...h, node: { ...h.node, hide: { tablet: true } } }),
      { tablet: true, phone: true },
      h.what,
    )
  }
  const own = { ...words(), hide: { phone: true as const } }
  assert.equal(
    read({ node: use('u', 'b'), components: [comp('b', own)] }),
    undefined,
  )
})

test('what judges a hidden block judges a top part that an override or a look hides', () => {
  const box = (props: object, ...children: Node[]): Node =>
    ({ ...node('d', 'box', children), props }) as Node
  const ALL: Hide = { desktop: true, tablet: true, phone: true }
  const cases: [string, Node, Hide, (n: Node) => Node[], RegExp][] = [
    [
      'the heading that names a dialog',
      words('h2'),
      ALL,
      n => [box({ layer: 'dialog' }, n)],
      /^A dialog needs a name/,
    ],
    [
      'the button that closes a dialog',
      {
        ...node('t', 'button'),
        props: { label: 'Close' },
      } as Node,
      { phone: true },
      n => [
        box(
          { layer: 'dialog', closedBy: 'none' },
          { ...words('h2'), id: 'h' },
          {
            ...n,
          },
        ),
      ],
      /^A dialog with closedBy none cannot be closed/,
    ],
    [
      'a form, which is required by its kind',
      {
        ...node('t', 'form', [
          {
            ...node('f', 'field'),
            props: { name: 'email', label: 'Email' },
          } as Node,
        ]),
        props: { formId: 'f' },
      } as Node,
      { phone: true },
      n => [n],
      /must stay on the page, but it is hidden/,
    ],
    [
      'a field of a form',
      {
        ...node('t', 'field'),
        props: { name: 'email', label: 'Email' },
      } as Node,
      { phone: true },
      n => [
        {
          ...node('f', 'form', [n]),
          props: { formId: 'f' },
        } as Node,
      ],
      /must stay on the page, but it is hidden/,
    ],
    [
      'a required text',
      { ...words(), required: true },
      { tablet: true },
      n => [n],
      /must stay on the page, but it is hidden/,
    ],
  ]
  for (const [what, top, hide, around, says] of cases)
    // a component that holds a field outside a form is refused for that, so the field is used on the page only
    for (const h of hidings(top, hide).slice(0, top.kind === 'field' ? 2 : 8)) {
      // the page's use points the button at the page's dialog
      const aim = (x: Drawn): Drawn => {
        if (top.kind !== 'button') return x
        const { overrides = {} } = x.node
        const props = { command: 'close', opens: 'd' }
        return {
          ...x,
          node: {
            ...x.node,
            overrides: {
              ...overrides,
              [h.key]: { ...overrides[h.key], props },
            },
          },
        }
      }
      // a hide written on a use inside a component is also told where it is written, which a look or an override is not
      const told = (x: Drawn) =>
        validateSite(siteOf(aim(x), around), reg).map(x => ({
          ...x,
          message: x.message.replace(
            / The hiding is written in .*?(?= To allow that|$)/,
            '',
          ),
        }))
      const got = told(h)
      const twin = told(h.same)
      assert.ok(got.length > 0, `${what}: ${h.what}`)
      assert.match(got[0]!.message, says, `${what}: ${h.what}`)
      assert.deepEqual(got, twin, `${what}: ${h.what}`)
    }
})

test('the page outline lists the layouts an override or a look hides a use on, as its own hide', () => {
  const row = (x: Drawn) => {
    const r = pageOutline({ revision: 0, doc: siteOf(x) } as never, {
      page: 'home',
    })
    assert.ok(r.ok, JSON.stringify(r))
    return r.rows.find(o => o.id === 'u')!.hidden
  }
  for (const hide of HIDES)
    for (const h of hidings(words(), hide)) {
      // inside a component the hidden block is a part of the use, which the outline of a page does not list
      const want = h.what.endsWith('inside a component')
        ? undefined
        : ['desktop', 'tablet', 'phone'].filter(l => l in hide)
      assert.deepEqual(row(h), want, h.what)
      assert.deepEqual(row(h.same), want, h.what)
    }
  const [first] = hidings(words(), { phone: true })
  assert.deepEqual(
    row({ ...first!, node: { ...first!.node, hide: { tablet: true } } }),
    ['tablet', 'phone'],
  )
  // a component that cannot be read leaves the outline as it was
  for (const bad of [{ id: 'b' }, { ...first!.components[0], variants: [{}] }])
    assert.equal(
      row({ node: use('u', 'b'), components: [bad as Component] }),
      undefined,
    )
})
