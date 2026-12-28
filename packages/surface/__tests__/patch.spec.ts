import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  compileSurface,
  plan,
  type HtmlNode,
  type SiteDocument,
} from '@culmjs/core'
import {
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../../core/__tests__/surfaceKit.ts'
import { editCss } from '../src/mountHost.ts'
import { changed, cssEdits, entries, forMounts } from '../src/patch.ts'
import { make, merge, readStream, STREAMS } from './kit.ts'

const home = { page: 'home' }
const tree = (doc = surfaceDoc()) => {
  const c = compileSurface(doc, {
    registry: surfaceRegistry(),
    profile: PROFILE,
  })
  assert.ok(c.ok)
  return c.tree
}
const after = (doc: SiteDocument, ...ops: unknown[]) => {
  const p = plan(
    doc,
    surfaceRegistry(),
    { site: 's', key: 'k', baseRevision: 0, ops: ops as never },
    undefined,
    PROFILE,
  )
  assert.ok(p.ok, JSON.stringify(!p.ok && p.problems))
  return tree(p.doc)
}
const t = (id: string, runs: object[] = [{ text: id }]) =>
  n(id, 'text', { props: { runs } })
const base = () =>
  surfaceDoc(
    t('a'),
    n('box', 'box', { children: [t('b')] }),
    n('fm', 'form', {
      children: [
        n('f', 'field', { props: { name: 'message', label: 'L' } }),
        n('go', 'button', { props: { label: 'Go' } }),
      ],
    }),
  )
const entry = (e: Map<string, string>, id: string) => JSON.parse(e.get(id)!)
const sent = (...ops: unknown[]) =>
  changed(entries(tree(base())), entries(after(base(), ...ops)))

test('one entry per data-id, and the root', () => {
  const e = entries(tree())
  assert.deepEqual([...e.keys()], ['', 'homeroot'])
  assert.deepEqual(entry(e, ''), {
    tag: 'div',
    attrs: { class: 's-site s-scheme-auto s-site--live' },
    // the page around a surface has the `main`
    content: [{ tag: 'div', attrs: {}, content: [{ id: 'homeroot' }] }],
  })
})

test('attributes are written as writeHtml writes them', () => {
  const e = entries({
    tag: 'input',
    attrs: { required: true, disabled: false, name: undefined, rows: 3 },
  })
  assert.deepEqual(entry(e, '').attrs, { required: '', rows: '3' })
})

test('text beside an inner element stays in order and inline', () => {
  const doc = base()
  doc.pages[0].root.children!.push(
    t('m', [
      { text: 'a ' },
      { text: 'link', link: { url: 'https://example.com' } },
    ]),
  )
  assert.deepEqual(entry(entries(tree(doc)), 'm').content, [
    'a ',
    { tag: 'a', attrs: { href: 'https://example.com' }, content: ['link'] },
  ])
})

test('a field keeps its inner elements inline, a form refers to its children', () => {
  const e = entries(tree(base()))
  const f = entry(e, 'f')
  assert.equal(f.tag, 'label')
  assert.equal(f.content[0], 'L')
  assert.equal(f.content[1].tag, 'textarea')
  const fm = entry(e, 'fm')
  assert.equal(fm.tag, 'form')
  assert.equal(fm.attrs.method, 'dialog')
  assert.deepEqual(fm.content, [{ id: 'f' }, { id: 'go' }])
})

test('a text change sends one entry', () => {
  assert.deepEqual(
    Object.keys(sent({ op: 'setText', tree: home, id: 'a', text: 'z' })),
    ['a'],
  )
})

test("a patch of a field's value sends the field alone, in its own attribute or, for a textarea, in its text", () => {
  const doc = () =>
    surfaceDoc(
      n('fm', 'form', {
        children: [
          n('t', 'field', {
            props: { name: 'name', label: 'T', value: 'Pedro' },
          }),
          n('m', 'field', { props: { name: 'message', label: 'M' } }),
        ],
      }),
    )
  const send = (...ops: unknown[]) =>
    changed(entries(tree(doc())), entries(after(doc(), ...ops)))
  const one = send({
    op: 'setProps',
    tree: home,
    id: 't',
    props: { value: 'Ada' },
  })
  assert.deepEqual(Object.keys(one), ['t'])
  assert.equal(
    (one.t!.content![1] as { attrs: Record<string, string> }).attrs.value,
    'Ada',
  )
  const two = send({
    op: 'setProps',
    tree: home,
    id: 'm',
    props: { value: 'Hi' },
  })
  assert.deepEqual(Object.keys(two), ['m'])
  assert.deepEqual((two.m!.content![1] as { content: string[] }).content, [
    'Hi',
  ])
})

test('a move sends both parents', () => {
  const ids = Object.keys(
    sent({ op: 'move', tree: home, id: 'a', parent: 'box', index: 0 }),
  )
  assert.ok(ids.includes('homeroot') && ids.includes('box'), ids.join())
})

test('a removal sends the parent and not the removed entry', () => {
  const ids = Object.keys(sent({ op: 'remove', tree: home, id: 'a' }))
  assert.ok(ids.includes('homeroot') && !ids.includes('a'), ids.join())
})

test('a styled insert sends the parent and the new entry, and renames no class', () => {
  const styled = (id: string, width: number) => ({
    ...t(id),
    style: { base: { width: { n: width, unit: 'px' as const } } },
  })
  const doc = surfaceDoc(styled('a', 100))
  const prev = entries(tree(doc))
  const next = changed(
    prev,
    entries(
      after(doc, {
        op: 'add',
        tree: home,
        parent: 'homeroot',
        index: 0,
        node: styled('new', 200),
      }),
    ),
  )
  assert.deepEqual(Object.keys(next), ['homeroot', 'new'])
})

test('nothing changed is nothing sent; everything is new to an empty map', () => {
  const e = entries(tree(base()))
  assert.deepEqual(changed(e, e), {})
  assert.deepEqual(Object.keys(changed(new Map(), e)), [...e.keys()])
})

test('returned entries are fresh objects', () => {
  const e = entries(tree(base()))
  const first = changed(new Map(), e)
  first.a.attrs.class = 'mutated'
  first.a.content.push('mutated')
  assert.deepEqual(changed(new Map(), e).a, entry(e, 'a'))
})

test('a repeated id or raw content is refused', () => {
  const x = (...children: HtmlNode[]) => ({
    tag: 'p',
    attrs: { 'data-id': 'x' },
    children,
  })
  assert.throws(() => entries({ tag: 'div', children: [x(), x()] }), /"x"/)
  assert.throws(() => entries({ tag: 'div', children: [x(x())] }), /"x"/)
  assert.throws(
    () => entries({ tag: 'svg', raw: { kind: 'icon', content: '' } }),
    /raw/,
  )
})

test('own __proto__ attribute name is preserved in entries JSON rather than silently dropped', () => {
  const e = entries({
    tag: 'div',
    attrs: JSON.parse('{"__proto__":"x"}') as Record<string, string>,
  })
  assert.match(e.get('')!, /"__proto__":"x"/)
})

test('on a surface an op sets none only beside a ring that draws, and takes the ring away only with none gone', () => {
  const ring = { x: 0, y: 0, blur: 0, spread: 3, color: '#3b82f680' }
  const run = (steps: object[]) => {
    const s = make()
    assert.ok(
      s.apply([
        {
          op: 'add',
          tree: home,
          parent: 'homeroot',
          index: 0,
          node: n('x', 'button', { props: { label: 'Go' } }),
        },
      ]).ok,
    )
    return steps.map(op => {
      const r = s.apply([
        { tree: home, id: 'x', op: 'setStyle', ...op } as never,
      ])
      return r.ok ? 'ok' : r.problems.map(p => `${p.path}`).join()
    })
  }
  const set = (layer: string, decl: object) => ({ layer, decl })
  const none = { outline: 'none' }
  assert.deepEqual(run([set('focus', none)]), ['style.focus.outline'])
  assert.deepEqual(run([set('base', none)]), ['style.base.outline'])
  assert.deepEqual(run([set('focus', { ...none, shadow: ring })]), ['ok'])
  assert.deepEqual(
    run([
      set('focus', { ...none, shadow: ring }),
      set('dark', { shadow: 'soft' }),
    ]),
    ['ok', 'style.dark.shadow'],
  )
  assert.deepEqual(
    run([
      set('focus', { ...none, shadow: ring }),
      set('focus', { shadow: null }),
    ]),
    ['ok', 'style.focus.outline'],
  )
  assert.deepEqual(
    run([
      set('focus', { ...none, shadow: ring }),
      set('focus', { outline: null }),
      set('focus', { shadow: null }),
    ]),
    ['ok', 'ok', 'ok'],
  )
})

test('nodes hold what the mount of beta.10 draws, and newer the full entry only where the two differ', () => {
  const e = (tag: string, attrs = {}, content: unknown[] = []) =>
    ({ tag, attrs, content }) as never
  const plain = e('p', { class: 'a' }, ['x'])
  const cell = e('th', { scope: 'col', class: 'b' }, ['h', { id: 'p' }])
  const inner = e('label', {}, [
    'L',
    e('input', { type: 'number', step: 'any' }),
  ])
  const tick = e('label', {}, [e('input', { type: 'checkbox', checked: '' })])
  const quote = e('blockquote', {}, [{ id: 'p' }])
  const refused = e('needs-newer-mount')
  assert.deepEqual(forMounts({ plain }), { nodes: { plain } })
  assert.deepEqual(forMounts({ plain, cell, inner, tick, quote }), {
    nodes: {
      plain,
      cell: e('th', { class: 'b' }, ['h', { id: 'p' }]),
      inner: e('label', {}, ['L', e('input', { type: 'number' })]),
      tick: refused,
      quote: e('div', {}, [{ id: 'p' }]),
    },
    newer: { cell, inner, tick, quote },
  })
  const odd = forMounts(
    JSON.parse(
      '{"__proto__":{"tag":"th","attrs":{"scope":"col"},"content":[]}}',
    ),
  )
  assert.ok(Object.hasOwn(odd.nodes, '__proto__'))
  assert.ok(Object.hasOwn(odd.newer!, '__proto__'))
})

test('what an older mount would report wrong or never is a node it refuses, so the page can load again', () => {
  const s = make()
  const add = (node: object) =>
    ({ op: 'add', parent: 'homeroot', index: 0, node }) as never
  const act = { name: 'a', description: 'a' }
  assert.ok(
    s.apply([
      add({
        id: 'q',
        kind: 'field',
        props: { label: 'Q', key: 'q', hint: 'h' },
        action: act,
      }),
      add({
        id: 'b',
        kind: 'button',
        props: { label: 'b' },
        action: { ...act, value: 'v' },
      }),
      add({ id: 'd', kind: 'details', props: { summary: 'd' }, action: act }),
    ]).ok,
  )
  const { nodes, newer } = s.snapshot()
  for (const id of ['q', 'b', 'd'])
    assert.equal(nodes[id]!.tag, 'needs-newer-mount')
  assert.equal(newer!.q!.attrs['data-a'], 'a')
  assert.equal(newer!.b!.attrs.value, 'v')
  assert.equal(newer!.d!.attrs['data-a'], 'a')
  const e = {
    tag: 'button',
    attrs: { 'data-move': '', 'aria-pressed': 'false' },
    content: [],
  }
  assert.equal(forMounts({ e }).nodes.e!.tag, 'needs-newer-mount')
  assert.deepEqual(forMounts({ e }).newer, { e })
})

const put = (was: string, css: ReturnType<typeof cssEdits>) =>
  typeof css === 'string' ? css : editCss(was, css)

test('the edits of a CSS text make the next one, in order and apart', () => {
  assert.deepEqual(cssEdits('.a{b:c;d:e}', '.a{b:c;d:e}'), [])
  const rule = (i: number, v = 'x') => `.c${i}{color:${v};width:${i}px}`
  const long = Array.from({ length: 40 }, (_, i) => rule(i))
  const with_ = (at: number, ...to: string[]) => long.toSpliced(at, 1, ...to)
  const was = long.join('')
  for (const now of [
    with_(3, rule(3, 'red')),
    with_(3),
    with_(0, rule(90), rule(0)),
    with_(39, rule(39), '@media print{.c1{color:red}}'),
    with_(5, rule(5, 'red')).toSpliced(30, 2, rule(31), rule(30)),
  ].map(l => l.join(''))) {
    const edits = cssEdits(was, now)
    assert.ok(Array.isArray(edits), now)
    assert.ok(JSON.stringify(edits).length < 200, JSON.stringify(edits))
    assert.equal(editCss(was, edits), now)
  }
  // a text with nothing in common is sent whole
  assert.equal(cssEdits(was, '.z{top:0}'), '.z{top:0}')
  // near ones are one
  const near = cssEdits(`${was}.q{a:b;c:d;e:f}`, `${was}.q{a:1;c:d;e:2}`)
  assert.deepEqual(near, [[was.length + 3, 12, 'a:1;c:d;e:2}']])
})

test('the edits of any two texts give the second, past the size of the table too', () => {
  let seed = 7
  const pick = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const words = ['a', '"x,y;"', 'b:c', '\u{1f600}', '}', '{', ';', ',', '']
  const text = (n: number) =>
    Array.from({ length: n }, () => words[pick(words.length)]).join('')
  for (let i = 0; i < 400; i++) {
    const [head, tail] = [text(pick(20)), text(pick(20))]
    const was = head + text(pick(30)) + tail
    const now = head + text(pick(30)) + tail
    assert.equal(put(was, cssEdits(was, now)), now)
  }
  const many = (v: string) =>
    Array.from({ length: 700 }, (_, i) => `.c${i}{color:${v}${i};top:0}`)
  const keep = 'x'.repeat(40_000) + ';'
  const [was, now] = [keep + many('a').join(''), keep + many('b').join('')]
  const edits = cssEdits(was, now)
  assert.equal(edits.length, 1)
  assert.equal(put(was, edits), now)
})

const cards = (count: number, border = 'line') =>
  Array.from({ length: count }, (_, i) =>
    n(`card${i}`, 'column', {
      style: {
        base: {
          padding: 16 + i,
          border: { width: 1, color: i === 7 ? border : 'line' },
        },
      },
      children: [t(`t${i}`)],
    }),
  )

test('one style on one of 40 cards is a small patch, and a card put first sends no other card', () => {
  const s = make({ look: undefined, document: surfaceDoc(...cards(40)) })
  const base = (op: object) => {
    const was = s.snapshot()
    const r = s.apply([op as never])
    assert.ok(r.ok, JSON.stringify(r))
    assert.equal(merge(was, r.patch).css, s.snapshot().css)
    return r.patch
  }
  const color = base({
    op: 'setStyle',
    id: 'card7',
    layer: 'base',
    decl: { border: { width: 1, color: 'brand' } },
  })
  assert.ok(JSON.stringify(color).length < 500, JSON.stringify(color))
  const first = base({
    op: 'add',
    parent: 'homeroot',
    index: 0,
    node: {
      id: 'top',
      kind: 'column',
      style: { base: { padding: 3 } },
      children: [{ id: 'tt', kind: 'text', props: { runs: [{ text: 'x' }] } }],
    },
  })
  assert.deepEqual(Object.keys(first.nodes).sort(), ['homeroot', 'top', 'tt'])
  assert.ok(Array.isArray(first.css))
  const gone = base({ op: 'remove', id: 'top' })
  assert.deepEqual(Object.keys(gone.nodes), ['homeroot'])
})

test('a block put first gives no other element another class', () => {
  // the two names that a place could decide: of a color in a code block, and of a style attribute
  const pair = (id: string, color: string, iconAfter: boolean) => [
    n(`${id}c`, 'text', {
      props: { level: 'code', runs: [{ text: 'let', style: { color } }] },
    }),
    n(`${id}b`, 'button', { props: { label: 'x', icon: 'mail', iconAfter } }),
  ]
  const find = (e: HtmlNode, id: string): HtmlNode | undefined => {
    if (e.attrs?.['data-id'] === id) return e
    for (const c of e.children ?? []) {
      const hit = typeof c === 'string' ? undefined : find(c, id)
      if (hit) return hit
    }
    return undefined
  }
  const classes = (...blocks: ReturnType<typeof pair>) => {
    const made = tree(surfaceDoc(...blocks))
    return new Map(
      ['ac', 'ab'].map(id => [
        id,
        JSON.stringify(find(made, id))
          .match(/"class":"[^"]*"/g)
          ?.join(),
      ]),
    )
  }
  const was = classes(...pair('a', '#aa0000', false))
  assert.match(was.get('ac')!, /[" ]k[0-9a-z]+"/)
  assert.match(was.get('ab')!, /[" ]s-at[0-9a-z]+/)
  const now = classes(
    ...pair('z', '#0000aa', true),
    ...pair('a', '#aa0000', false),
  )
  for (const id of ['ac', 'ab']) assert.equal(now.get(id), was.get(id), id)
})

test('the patches of each recorded stream, one after the other, give the CSS of the snapshot', () => {
  let edits = 0
  for (const name of STREAMS) {
    const s = make({ profile: { ...PROFILE, blocks: ['note'] } })
    let state = s.snapshot()
    const stream = s.stream()
    for (const l of readStream(name))
      for (const p of stream.write(`${l}\n`).patches) {
        state = merge(state, p)
        if (typeof p.css === 'object') edits++
      }
    assert.equal(state.css, s.snapshot().css, name)
  }
  assert.ok(edits > 10, String(edits))
})

test('a new layout or scheme gives the CSS of the snapshot', () => {
  const s = make({ look: undefined, document: surfaceDoc(...cards(5)) })
  for (const change of [
    () => s.setLayout('phone'),
    () => s.setScheme('dark'),
    () => s.setLayout('desktop'),
  ]) {
    const was = s.snapshot()
    const r = change()
    assert.ok(r.ok)
    assert.equal(merge(was, r.patch).css, s.snapshot().css)
  }
})
