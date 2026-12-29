// `props.disabled` and the `disabled` layer on a text, a row, column, box or grid, and a button. A field's are in disabled.spec.ts.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { toolPlans, validateSite } from '../../src/index.ts'
import type { Node, SiteDocument } from '../../src/index.ts'
import { DISABLED_STYLES, KINDS } from '../../src/document/kinds.ts'
import { checkStyle } from '../../src/style/decl.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'
import { comp, inst, using, withComps } from '../validate/helpers.ts'

const reg = sampleRegistry()
const OFF = { disabled: true }
const GROUPS = ['row', 'column', 'box', 'grid'] as const
const btn = (id: string, props: object = {}, more: object = {}): Node => ({
  ...node(id, 'button'),
  props: { label: id, ...props },
  ...more,
})
const group = (
  kind: Node['kind'],
  kids: Node[],
  props: object = {},
  more: object = {},
): Node => ({
  ...node('g', kind, kids),
  props: { ...OFF, ...props },
  ...more,
})
const said = (doc: SiteDocument) =>
  validateSite(doc, reg).map(p => [p.nodeId, p.path, p.message])
const compiled = (doc: SiteDocument, mode: 'live' | 'edit' = 'live') => {
  const r = compilePage(doc, 'home', { registry: reg, mode })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
/** The opening tag of the first `name` in the page body that holds `has`, with no class. */
const tag = (html: string, name: string, has = '') => {
  const t = (html.match(new RegExp(`<${name}\\b[^>]*>`, 'g')) ?? []).find(x =>
    x.includes(has),
  )
  assert.ok(t, `no <${name}> with ${has} in ${html}`)
  return t.replace(/ class="[^"]*"/, '')
}

const HELD = (what: string, id: string, also = true) =>
  `Its disabled marks the block and switches off nothing inside it, and it holds ${what} ("${id}") that still works: ${also ? `set disabled on "${id}" too, ` : ''}take "${id}" out of the block, or remove disabled.`
const LINK =
  'Its disabled cannot hold on a link, which has no disabled state: remove the link, or remove disabled.'
const TAB =
  'It is the tab selected when the page loads, and a disabled tab would leave its panel open with no way back to it: start the state on another tab, or remove disabled.'

// ---- the prop

test('disabled is a switch of a text, a row, column, box and grid, and a button, and of no other new kind', () => {
  assert.deepEqual(
    Object.keys(KINDS).filter(k => 'disabled' in KINDS[k as 'box'].props),
    ['box', 'row', 'column', 'grid', 'text', 'button', 'field'],
  )
  for (const w of [
    text('g', 'Words', { props: { runs: [{ text: 'a' }], ...OFF } }),
    btn('g', OFF),
    ...GROUPS.map(k => group(k, [text('t', 'Words')])),
  ]) {
    assert.deepEqual(said(siteWith([w])), [], w.kind)
    assert.deepEqual(
      said(
        siteWith([{ ...w, props: { ...w.props, disabled: 'yes' } } as Node]),
      ).map(x => x.slice(0, 2)),
      [['g', 'props.disabled']],
      w.kind,
    )
  }
  assert.ok(
    said(siteWith([{ ...node('d', 'divider'), props: OFF }])).length > 0,
  )
})

// ---- what is written

test('a disabled button writes the native attribute in a live page, and the editor, which disables every button, marks it', () => {
  const live = (props: object, more: object = {}) =>
    tag(compiled(siteWith([btn('go', props, more), POP])).html, 'button')
  const POP: Node = { ...node('pop', 'box'), props: { layer: 'popover-auto' } }
  assert.equal(live(OFF), '<button type="button" disabled="">')
  assert.equal(live({}), '<button type="button">')
  assert.equal(
    live({ ...OFF, opens: 'pop', command: 'toggle-popover' }),
    '<button commandfor="w-pop" command="toggle-popover" popovertarget="w-pop" popovertargetaction="toggle" type="button" disabled="">',
  )
  const edit = (props: object) =>
    tag(compiled(siteWith([btn('go', props)]), 'edit').html, 'button')
  assert.equal(
    edit(OFF),
    '<button data-id="go" data-off="" type="button" disabled="">',
  )
  assert.equal(edit({}), '<button data-id="go" type="button" disabled="">')
})

test('a disabled submit button of a form carries the attribute', () => {
  const form = node('f', 'form', [
    { ...node('who', 'field'), props: { name: 'name', label: 'Who' } },
    btn('send', OFF),
  ])
  assert.equal(
    tag(compiled(siteWith([form])).html, 'button'),
    '<button type="submit" disabled="">',
  )
})

test('a disabled button keeps its click trigger, which a disabled button never fires, and writes no other trigger and no hover or press motion', () => {
  const on = [
    { on: 'click', do: { toggle: 'x' } },
    { on: 'hover', do: { toggle: 'x' } },
    { on: 'enter-view', do: { toggle: 'x' } },
  ]
  const steps = [
    {
      target: 'self',
      from: { opacity: 1 },
      to: { opacity: 0.4 },
      durationMs: 200,
      ease: 'ease-out',
    },
  ]
  const page = (props: object, trigger: string) =>
    compiled(
      siteWith([
        {
          ...node('h', 'box', [
            btn('go', props, { on, motion: { trigger, steps } }),
          ]),
          state: [{ name: 'x', values: 'on-off', initial: 'off' }],
        } as unknown as Node,
      ]),
    )
  for (const trigger of ['hover', 'press']) {
    const off = page(OFF, trigger)
    assert.equal(
      tag(off.html, 'button'),
      '<button data-s-on="click:toggle:x" type="button" disabled="">',
    )
    assert.ok(!off.html.includes('class="c2 cm-'), trigger)
    const lit = page({}, trigger)
    assert.match(
      tag(lit.html, 'button'),
      /data-s-on="click:toggle:x hover:toggle:x enter-view:toggle:x"/,
    )
    assert.match(lit.html, /<button class="[^"]*cm-t1/)
  }
  // an entrance is not the visitor's doing: it plays
  assert.match(page(OFF, 'enter-view').html, /cm-t1|data-culm-motion/)
})

test('a hover or press motion of a disabled text or block is not written, so it takes no tab stop', () => {
  const motion = {
    trigger: 'press',
    steps: [
      {
        target: 'self',
        from: { opacity: 1 },
        to: { opacity: 0.4 },
        durationMs: 200,
        ease: 'ease-out',
      },
    ],
  }
  const html = (props: object) =>
    compiled(
      siteWith([
        {
          ...node('g', 'box', [text('t', 'Words')]),
          props,
          motion,
        } as unknown as Node,
      ]),
    ).html
  assert.match(html({}), /tabindex="0"/)
  assert.doesNotMatch(html(OFF), /tabindex|data-culm-motion/)
})

test('a disabled row, column, box or grid is a group a screen reader hears as disabled', () => {
  for (const kind of GROUPS)
    for (const mode of ['live', 'edit'] as const)
      assert.match(
        tag(
          compiled(siteWith([group(kind, [text('t', 'Words')])]), mode).html,
          'div',
          'data-off',
        ),
        /^<div(?: data-id="g")? data-off="" role="group" aria-disabled="true">$/,
        `${kind} ${mode}`,
      )
})

test('a disabled block that already has a role or a tag of its own keeps it, with aria-disabled only where ARIA allows it', () => {
  const t = text('t', 'Words')
  const one = (w: Node, name: string) =>
    tag(compiled(siteWith([w])).html, name, 'data-off')
  for (const as of ['section', 'article', 'aside'])
    assert.equal(one(group('column', [t], { as }), as), `<${as} data-off="">`)
  assert.equal(
    one(group('row', [t], { as: 'nav' }), 'nav'),
    '<nav data-off="">',
  )
  // the item of a list stays an item
  assert.equal(
    one(node('l', 'list', [group('row', [t])]), 'li'),
    '<li data-off="">',
  )
  // named by a text, it is a group already
  assert.equal(
    one(group('box', [t], { labelledBy: 't' }), 'div'),
    '<div data-off="" aria-labelledby="w-t" role="group" aria-disabled="true">',
  )
})

test('a disabled tab list is heard as disabled beside its role, and a disabled tab panel or dialog keeps its role with the mark alone', () => {
  const doc = tabs('none', 'abc')
  for (const k of doc.children!)
    if (['l', 'pb'].includes(k.id)) k.props = { ...k.props, ...OFF }
  assert.deepEqual(said(siteWith([doc])), [])
  const { html } = compiled(siteWith([doc]))
  assert.equal(
    tag(html, 'div', 'role="tablist"'),
    '<div data-off="" role="tablist" aria-disabled="true">',
  )
  assert.match(
    tag(html, 'div', 'id="w-pb"'),
    /^<div data-off="" id="w-pb" [^>]*role="tabpanel" aria-labelledby="w-tb">$/,
  )
  const dialog = group(
    'column',
    [text('dh', 'T', { props: { level: 'h2', runs: [{ text: 'T' }] } })],
    { layer: 'dialog' },
  )
  const d = tag(compiled(siteWith([dialog])).html, 'dialog')
  assert.match(d, / data-off=""/)
  assert.doesNotMatch(d, /role=|aria-disabled/)
})

test('a disabled text carries a data attribute alone, since ARIA allows no aria-disabled on plain text', () => {
  for (const [level, name] of [
    ['p', 'p'],
    ['h2', 'h2'],
    ['span', 'span'],
    ['code', 'pre'],
  ] as const)
    for (const mode of ['live', 'edit'] as const)
      assert.match(
        tag(
          compiled(
            siteWith([
              text('t', 'Words', {
                props: { level, runs: [{ text: 'a' }], ...OFF },
              }),
            ]),
            mode,
          ).html,
          name,
          'data-off',
        ),
        new RegExp(`^<${name}(?: data-id="t")? data-off="">$`),
      )
})

// ---- the layer

test('the disabled layer takes the same keys on the new kinds as on a field: paint and opacity', () => {
  for (const kind of ['text', ...GROUPS, 'button']) {
    const spec = KINDS[kind as 'box']
    assert.ok(spec.states.includes('disabled'), kind)
    for (const key of spec.styles) {
      const p = checkStyle(kind as 'box', {
        disabled: { [key]: { nope: 1 } },
      }).problems
      assert.equal(p.length, 1, `${kind} ${key}`)
      if (DISABLED_STYLES.includes(key))
        assert.match(
          p[0]!,
          /has a value that is not allowed|has a key it does not take: "nope"/,
        )
      else
        assert.doesNotMatch(
          p[0]!,
          /has a value that is not allowed|has a key it does not take/,
        )
    }
    assert.deepEqual(
      checkStyle(kind as 'box', { disabled: { padding: 2 } }).problems,
      [
        'style.disabled.padding is not allowed: the disabled layer changes paint and opacity only; set padding in style.base',
      ],
    )
  }
  assert.deepEqual(checkStyle('image', { disabled: { opacity: 1 } }).problems, [
    'style.disabled does not apply to image',
  ])
})

test('the layer is written after the dark layers and before the width layers: a button by :disabled, a text and a block by the mark, and in the editor all by the mark', () => {
  const style = {
    base: { opacity: 1, bg: '#ffffff' },
    hover: { bg: '#00ff00' },
    dark: { bg: '#303030' },
    darkHover: { bg: '#00aa00' },
    disabled: { opacity: 0.5, bg: '#ff00ff' },
    phone: { bg: '#0000ff' },
  } as const
  for (const w of [
    btn('g', OFF, { style }),
    text('g', 'a', { props: { runs: [{ text: 'a' }], ...OFF }, style }),
    ...GROUPS.map(k => group(k, [text('t', 'a')], {}, { style })),
  ])
    for (const mode of ['live', 'edit'] as const) {
      const { css } = compiled(siteWith([w as Node]), mode)
      const when =
        w.kind === 'button' && mode === 'live' ? ':disabled' : '[data-off]'
      const rule = `:where(${when}){background-color:#ff00ff;opacity:0.5}`
      const at = css.indexOf(rule)
      assert.ok(at > 0, `${w.kind} ${mode} ${css}`)
      assert.ok(at > css.lastIndexOf('#00aa00'), 'after darkHover')
      assert.ok(at < css.indexOf('background-color:#0000ff'), 'before phone')
      assert.ok(
        !css.includes(':has(:disabled)') && !css.includes(':has([data-off])'),
      )
    }
})

test('a disabled text, block and button take a maximum that fills less, and a disabled text and button keep their shimmer', () => {
  const maxWidth = { fillLess: 32 }
  const style = {
    base: { maxWidth },
    disabled: { opacity: 0.5 },
    phone: { maxWidth: 'none' },
  } as Node['style']
  const loop = { base: { maxWidth, animate: 'shimmer' } } as Node['style']
  const run = { runs: [{ text: 'a' }], ...OFF }
  const doc = siteWith([
    ...GROUPS.map(k => group(k, [], {}, { id: k, style })),
    text('t', 'a', { props: run, style: loop }),
    btn('b', OFF, { style: loop }),
  ])
  assert.deepEqual(said(doc), [])
  const { css } = compiled(doc)
  assert.match(css, /max-width:calc\(100% - 32px\)/)
  assert.match(css, /max-width:none/)
  // the loop is written for both, with nothing that stops it while disabled
  assert.match(css, /\.\w+,\.\w+\{background-image:linear-gradient\(110deg/)
  assert.doesNotMatch(css, /:disabled[^{]*\{[^}]*animation/)
})

test('an override and a look that set a key outside the layer are refused at their own path', () => {
  const doc = withComps(
    [
      using({
        overrides: { go: { style: { disabled: { scale: 2 } } } },
      }),
    ],
    comp('card', node('root', 'box', [btn('go', OFF)]), {
      props: [{ key: 'kind', label: 'K', type: 'choice', options: ['a', 'b'] }],
      variants: [
        {
          when: { kind: 'b' },
          patch: { go: { style: { disabled: { scale: 3 } } } },
        },
      ],
    } as never),
  )
  const all = validateSite(doc, reg)
  assert.equal(all.length, 2, JSON.stringify(all))
  for (const p of all) assert.match(p.message, /disabled\.scale|style/)
  assert.ok(all.some(p => p.path?.startsWith('overrides.go')))
  assert.ok(all.some(p => p.path?.startsWith('variants')))
})

// ---- what it must not promise

test('a disabled button, text or block that is a link is refused at props.disabled', () => {
  const link = { url: 'https://a.example/' }
  for (const w of [
    btn('g', { ...OFF, link }),
    text('g', 'a', { props: { runs: [{ text: 'a', link }], ...OFF } }),
    group('row', [text('t', 'a')], { link }),
  ])
    assert.deepEqual(said(siteWith([w])), [['g', 'props.disabled', LINK]])
})

test('a disabled block that holds something a visitor can operate is refused, and one whose controls are disabled too is not', () => {
  const field = (props: object = {}): Node => ({
    ...node('x', 'field'),
    props: { name: 'name', label: 'Who', ...props },
  })
  const link = { url: 'https://a.example/' }
  const held = (kids: Node[]) => said(siteWith([group('row', kids)]))
  const at = (m: string) => [['g', 'props.disabled', m]]
  assert.deepEqual(held([btn('x')]), at(HELD('a button', 'x')))
  assert.deepEqual(held([btn('x', { link })]), at(HELD('a button', 'x', false)))
  assert.deepEqual(
    held([node('in', 'column', [btn('x')])]),
    at(HELD('a button', 'x')),
  )
  assert.deepEqual(
    held([node('f', 'form', [field(), btn('s', OFF)])]),
    at(HELD('a field', 'x')),
  )
  assert.deepEqual(
    held([text('x', 'a', { props: { runs: [{ text: 'a', link }] } })]),
    at(HELD('a link', 'x', false)),
  )
  assert.deepEqual(
    held([{ ...node('x', 'box', [text('t', 'a')]), props: { link } }]),
    at(HELD('a link', 'x', false)),
  )
  assert.deepEqual(
    held([
      {
        ...node('x', 'details', [text('t', 'a')]),
        props: { summary: 'More' },
      },
    ]),
    at(HELD('a details', 'x', false)),
  )
  assert.deepEqual(
    held([btn('y', OFF), node('f', 'form', [field(OFF), btn('s', OFF)])]),
    [],
  )
  // a run whose address a live row fills is a link too
  const rows = (item: Node) =>
    said(
      siteWith(
        [
          {
            ...node('l', 'list', [item]),
            live: { source: 'items', load: 'view', rows: 'rows' },
            repeat: { source: 'projects' },
          } as Node,
        ],
        {
          backends: [{ name: 'api', url: 'https://api.example.com' }],
          liveSources: [{ name: 'items', backend: 'api', path: '/items' }],
        },
      ),
    )
  const bound = (props: object) =>
    text('x', 'a', {
      props: {
        runs: [{ text: 'a', bindHref: { from: 'item', field: 'title' } }],
        ...props,
      },
    })
  assert.deepEqual(rows(node('g', 'row', [bound({})])), [])
  assert.deepEqual(rows(node('g', 'row', [bound(OFF)])), [
    ['x', 'props.disabled', LINK],
  ])
  assert.deepEqual(
    rows(group('row', [bound({})])),
    at(HELD('a link', 'x', false)),
  )
  // a disabled block inside is judged once, on its own
  assert.deepEqual(
    said(
      siteWith([
        {
          ...node('o', 'column', [group('row', [btn('x')])]),
          props: OFF,
        },
      ]),
    ),
    at(HELD('a button', 'x')),
  )
})

test('the composed tree is judged: an override or a look cannot bring a control, a link or the prop past the rule', () => {
  const card = (root: Node, more: object = {}) =>
    comp('card', root, { props: [], ...more } as never)
  const of = (c: ReturnType<typeof card>, use: object = {}) =>
    said(withComps([using(use)], c) as SiteDocument)
  const plain = node('root', 'box', [btn('go')])
  // the use turns the block off and leaves its button on
  assert.deepEqual(of(card(plain), { overrides: { root: { props: OFF } } }), [
    ['i1', 'props.disabled', HELD('a button', 'i1.go')],
  ])
  assert.deepEqual(
    of(card(plain), {
      overrides: { root: { props: OFF }, go: { props: OFF } },
    }),
    [],
  )
  // a look does the same
  const look = (patch: object) => ({
    props: [{ key: 'kind', label: 'K', type: 'choice', options: ['a', 'b'] }],
    variants: [{ when: { kind: 'b' }, patch }],
  })
  assert.deepEqual(
    of(card(plain, look({ root: { props: OFF } })), { set: { kind: 'b' } }),
    [['i1', 'props.disabled', HELD('a button', 'i1.go')]],
  )
  assert.deepEqual(
    of(card(plain, look({ root: { props: OFF } })), { set: { kind: 'a' } }),
    [],
  )
  // the use gives a disabled button a link
  assert.deepEqual(
    of(card(node('root', 'box', [btn('go', OFF)])), {
      overrides: { go: { props: { link: { url: 'https://a.example/' } } } },
    }),
    [['i1', 'parts.go.props.disabled', LINK]],
  )
  // a use inside a disabled block brings its button
  assert.deepEqual(
    said(
      withComps(
        [{ ...group('box', [inst('i1', 'card')]), slot: using().slot }],
        card(plain),
      ) as SiteDocument,
    ),
    [['g', 'props.disabled', HELD('a button', 'i1.go')]],
  )
})

test('a child that answers the pointer, by a hover motion or a hover trigger, is refused inside a disabled block, and one that is disabled too is not', () => {
  const motion = {
    trigger: 'hover',
    steps: [
      {
        target: 'self',
        from: { opacity: 1 },
        to: { opacity: 0.4 },
        durationMs: 200,
        ease: 'ease-out',
      },
    ],
  }
  const on = [{ on: 'hover', do: { toggle: 'x' } }]
  const child = (more: object, props: object = {}) =>
    ({ ...node('x', 'box', [text('t', 'a')]), props, ...more }) as Node
  const page = (kid: Node, more: object = {}) =>
    siteWith([
      {
        ...node('h', 'box', [group('row', [kid], {}, more)]),
        state: [{ name: 'x', values: 'on-off', initial: 'off' }],
      } as unknown as Node,
    ])
  for (const [more, what] of [
    [{ motion }, 'a hover motion'],
    [{ on }, 'a hover trigger'],
  ] as const) {
    assert.deepEqual(said(page(child(more))), [
      ['g', 'props.disabled', HELD(what, 'x')],
    ])
    const off = page(child(more, OFF))
    assert.deepEqual(said(off), [])
    // the disabled child writes neither
    const { html } = compiled(off)
    const tags = html.match(/<div\b[^>]*data-off[^>]*>/g)!
    assert.equal(tags.length, 2)
    for (const x of tags) assert.doesNotMatch(x, /tabindex|cm-|data-s-on/)
  }
  // the block's own hover trigger is not written either; one that is not the pointer's is
  const own = compiled(
    page(text('t', 'a'), {
      on: [...on, { on: 'enter-view', do: { toggle: 'x' } }],
    }),
  ).html
  assert.match(tag(own, 'div', 'data-off'), /data-s-on="enter-view:toggle:x"/)
})

// ---- tabs, filters, dialogs, bars, tools

const tabs = (initial: string, off: string): Node =>
  ({
    ...node('h', 'column', [
      {
        ...node('l', 'row', [
          ...['a', 'b', 'c'].map(v =>
            btn(
              `t${v}`,
              { tabs: 'tab', ...(off.includes(v) ? OFF : {}) },
              { on: [{ on: 'click', do: { set: 'tab', to: v } }] },
            ),
          ),
        ]),
        props: { tabs: 'list' },
      },
      ...['a', 'b', 'c'].map(v => ({
        ...node(`p${v}`, 'box', [text(`w${v}`, v)]),
        props: { tabs: 'panel' },
        style: {
          base: { hidden: true },
          when: [{ state: 'tab', is: v, decl: { hidden: false } }],
        },
      })),
    ]),
    state: [{ name: 'tab', values: ['a', 'b', 'c', 'none'], initial }],
  }) as unknown as Node

test('a tab takes disabled, but not the one selected when the page loads', () => {
  assert.deepEqual(said(siteWith([tabs('a', 'b')])), [])
  assert.deepEqual(said(siteWith([tabs('b', 'b')])), [
    ['tb', 'props.disabled', TAB],
  ])
  const { html } = compiled(siteWith([tabs('a', 'b')]))
  assert.match(
    tag(html, 'button', 'id="w-tb"'),
    /aria-selected="false" tabindex="-1" aria-controls="w-pb" type="button" disabled="">$/,
  )
})

test('a page of disabled tabs is checked in bounded time', () => {
  const page = (off: string) =>
    siteWith(
      // 150 sets of 12 nodes, each with ids of its own
      Array.from({ length: 150 }, (_, i) =>
        JSON.parse(
          JSON.stringify(tabs('a', off)).replace(
            /"id":"(\w+)"/g,
            (_, id) => `"id":"${id}x${i}"`,
          ),
        ),
      ) as Node[],
    )
  const took = (off: string) => {
    const doc = page(off)
    let ms = Infinity
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now()
      const found = said(doc)
      ms = Math.min(ms, performance.now() - t0)
      assert.deepEqual(found, [])
    }
    return ms
  }
  // The same page with no disabled tab, timed in the same run: reading the whole page for each disabled tab took 7 times as long.
  const plain = took('')
  const off = took('bc')
  assert.ok(
    off < plain * 5,
    `with disabled tabs ${Math.round(off)} ms, without ${Math.round(plain)} ms`,
  )
})

test('a disabled set of tabs is told what to do about its selected tab, and not to disable it', () => {
  const doc = tabs('a', 'bc')
  const list = doc.children![0]!
  list.props = { ...list.props, ...OFF }
  assert.deepEqual(said(siteWith([doc])), [
    [
      'l',
      'props.disabled',
      'Its disabled marks the block and switches off nothing inside it, and it holds the tab selected when the page loads ("ta"), which cannot be disabled: leave the selected tab enabled and remove disabled from the block, or draw the set without tabs.',
    ],
  ])
})

test('a bar that opens by itself is judged where it is used: an override or a look cannot disable its only close button', () => {
  const close = (id: string) =>
    btn(id, { opens: 'bar', command: 'hide-popover' })
  const root = (...kids: Node[]) =>
    node('root', 'box', [
      {
        ...node('bar', 'row', kids),
        props: { layer: 'popover-manual', open: true },
      },
    ])
  const use = (master: Node, o: object, more: object = {}) =>
    said(
      withComps(
        [using(o)],
        comp('card', master, { props: [], ...more } as never),
      ) as SiteDocument,
    )
  const BAR = [
    ['i1', 'parts.bar.props.open', 'An open bar needs a close button.'],
  ]
  const off = { overrides: { x: { props: OFF } } }
  assert.deepEqual(use(root(close('x')), {}), [])
  assert.deepEqual(use(root(close('x')), off), BAR)
  assert.deepEqual(use(root(close('x'), close('y')), off), [])
  assert.deepEqual(
    use(
      root(close('x')),
      { set: { kind: 'b' } },
      {
        props: [
          { key: 'kind', label: 'K', type: 'choice', options: ['a', 'b'] },
        ],
        variants: [{ when: { kind: 'b' }, patch: { x: { props: OFF } } }],
      },
    ),
    BAR,
  )
  // told once when the master itself is wrong
  const wrong = root({
    ...close('x'),
    props: { ...close('x').props, ...OFF },
  } as Node)
  assert.deepEqual(use(wrong, {}), [
    ['bar', 'props.open', 'An open bar needs a close button.'],
  ])
})

test('with no tab selected the tab stop is the first tab that is not disabled', () => {
  const { html } = compiled(siteWith([tabs('none', 'a')]))
  assert.match(tag(html, 'button', 'id="w-ta"'), / tabindex="-1"/)
  assert.match(tag(html, 'button', 'id="w-tb"'), / tabindex="0"/)
  assert.match(tag(html, 'button', 'id="w-tc"'), / tabindex="-1"/)
})

test('a filter and a scheme button take disabled as any button does', () => {
  const w = btn('s', OFF, { on: [{ on: 'click', do: { scheme: 'toggle' } }] })
  assert.deepEqual(said(siteWith([w])), [])
  assert.equal(
    tag(compiled(siteWith([w])).html, 'button'),
    '<button data-s-on="click:scheme:toggle" type="button" disabled="">',
  )
})

test('a dialog with closedBy none needs a close button that is not disabled, and so does a bar that opens by itself', () => {
  const dialog = (...kids: Node[]): Node => ({
    ...node('d', 'column', [
      text('dh', 'Title', { props: { level: 'h2', runs: [{ text: 'T' }] } }),
      ...kids,
    ]),
    props: { layer: 'dialog', closedBy: 'none' },
  })
  const close = (id: string, props: object = {}) =>
    btn(id, { opens: 'd', command: 'close', ...props })
  assert.deepEqual(said(siteWith([dialog(close('x'))])), [])
  const trap = said(siteWith([dialog(close('x', OFF))]))
  assert.deepEqual(
    trap.map(x => x.slice(0, 2)),
    [['d', 'props.closedBy']],
  )
  assert.match(trap[0]![2]!, /never hidden or disabled/)
  assert.deepEqual(said(siteWith([dialog(close('x', OFF), close('y'))])), [])
  // one that a state switches off is off when the visitor needs it
  const held: Node = {
    ...close('x'),
    style: { when: [{ state: 'busy', is: 'on', props: { disabled: true } }] },
  }
  const busy = (...kids: Node[]): Node => ({
    ...dialog(...kids),
    state: [{ name: 'busy', values: 'on-off', initial: 'off' }],
  })
  assert.deepEqual(
    said(siteWith([busy(held)])).map(x => x.slice(0, 2)),
    [['d', 'props.closedBy']],
  )
  assert.deepEqual(said(siteWith([busy(held, close('y'))])), [])
  // one that is off only while the form sends comes back with the answer, or without one
  const sending = (is: string) =>
    said(
      siteWith(
        [
          {
            ...dialog({
              ...node('f', 'form', [
                {
                  ...close('x'),
                  style: {
                    when: [{ state: 'live', is, props: { disabled: true } }],
                  },
                } as Node,
              ]),
              props: {},
              required: false,
              live: { source: 'save', load: 'submit' },
            } as Node),
          },
        ],
        {
          backends: [{ name: 'api', url: 'https://api.example' }],
          liveSources: [
            { name: 'save', backend: 'api', path: '/save', method: 'POST' },
          ],
        } as never,
      ),
    ).map(x => x.slice(0, 2))
  assert.deepEqual(sending('sending'), [])
  for (const is of ['loading', 'ready', 'error'])
    assert.deepEqual(sending(is), [['d', 'props.closedBy']], is)
  const bar = (props: object): Node => ({
    ...node('b', 'row', [
      btn('x', { opens: 'b', command: 'hide-popover', ...props }),
    ]),
    props: { layer: 'popover-manual', open: true },
  })
  assert.deepEqual(said(siteWith([bar({})])), [])
  assert.deepEqual(said(siteWith([bar(OFF)])), [
    ['b', 'props.open', 'An open bar needs a close button.'],
  ])
})

test('a disabled button offers no tool', () => {
  const doc = (props: object) => ({
    ...siteWith([
      {
        ...node('h', 'box', [
          btn('go', props, {
            on: [{ on: 'click', do: { toggle: 'x' } }],
            tool: { name: 'flip', description: 'Flips it' },
          }),
        ]),
        state: [{ name: 'x', values: 'on-off', initial: 'off' }],
      } as unknown as Node,
    ]),
    agents: { tools: true as const },
  })
  assert.deepEqual(said(doc({})), [])
  assert.equal(toolPlans(doc({}), reg, 'home').length, 1)
  assert.deepEqual(said(doc(OFF)), [
    ['go', 'tool', 'It is a disabled button, so a tool has nothing to press.'],
  ])
  assert.equal(toolPlans(doc(OFF), reg, 'home').length, 0)
})

// ---- a surface

test('a surface takes a disabled button, with its layer, and writes no action on it', () => {
  const go = (props: object) =>
    surfaceDoc(
      n('go', 'button', {
        props: { label: 'Go', ...props },
        action: { name: 'go', description: 'Goes' },
        style: { disabled: { opacity: 0.5 } },
      }),
    )
  const draw = (props: object) => {
    assert.deepEqual(found(go(props)), [])
    const r = compileSurface(go(props), {
      registry: surfaceRegistry(),
      profile: PROFILE,
      links: { page: s => s, file: () => '' },
    })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return r
  }
  const off = draw(OFF)
  assert.match(JSON.stringify(off.tree), /"disabled":""/)
  assert.doesNotMatch(JSON.stringify(off.tree), /"data-a"/)
  assert.match(off.css, /:where\(:disabled\)\{opacity:0\.5\}/)
  assert.match(JSON.stringify(draw({}).tree), /"data-a":"go"/)
  // the rules of a button hold there too
  assert.deepEqual(
    validateSite(
      surfaceDoc(
        n('go', 'button', {
          props: { label: 'Go', ...OFF, link: { url: 'https://a.example/' } },
        }),
      ),
      surfaceRegistry(),
      PROFILE,
    ).map(p => [p.nodeId, p.path, p.message]),
    [['go', 'props.disabled', LINK]],
  )
})

test('a surface takes disabled on a text and a block, marked and drawn as on a site', () => {
  const style = { disabled: { opacity: 0.5 } }
  const marks = {
    text: { 'data-off': '' },
    block: { 'data-off': '', role: 'group', 'aria-disabled': 'true' },
  }
  for (const w of [
    n('x', 'text', { props: { runs: [{ text: 'a' }], ...OFF }, style }),
    ...GROUPS.map(k => n('x', k, { props: OFF, style, children: [] })),
  ]) {
    const doc = surfaceDoc(w)
    assert.deepEqual(found(doc), [], w.kind)
    const r = compileSurface(doc, {
      registry: surfaceRegistry(),
      profile: PROFILE,
      links: { page: s => s, file: () => '' },
    })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    const t = JSON.stringify(r.tree)
    for (const [a, v] of Object.entries(
      marks[w.kind === 'text' ? 'text' : 'block'],
    ))
      assert.ok(t.includes(`"${a}":"${v}"`), `${w.kind} ${a} in ${t}`)
    if (w.kind === 'text') assert.doesNotMatch(t, /aria-disabled/)
    assert.match(r.css, /:where\(\[data-off\]\)\{opacity:0\.5\}/)
  }
})

test('a surface refuses a disabled block that holds something that still works, and a disabled link, as a site does', () => {
  const told = (w: Node) =>
    validateSite(surfaceDoc(w), surfaceRegistry(), PROFILE).map(p => [
      p.nodeId,
      p.path,
      p.message,
    ])
  const go = (props: object) =>
    n('go', 'button', {
      props: { label: 'Go', ...props },
      action: { name: 'go', description: 'Goes' },
    })
  for (const k of GROUPS) {
    assert.deepEqual(
      told(n('x', k, { props: OFF, children: [go({})] })),
      [['x', 'props.disabled', HELD('a button', 'go')]],
      k,
    )
    assert.deepEqual(
      told(n('x', k, { props: OFF, children: [go(OFF)] })),
      [],
      k,
    )
  }
  assert.deepEqual(
    told(
      n('x', 'text', {
        props: {
          runs: [{ text: 'a', link: { url: 'https://a.example/' } }],
          ...OFF,
        },
      }),
    ),
    [['x', 'props.disabled', LINK]],
  )
})

test('on a page that holds a disabled node, the hover and press looks of its kind leave it out, and no other page or kind changes', () => {
  const style = {
    hover: { bg: 'ink' },
    pressed: { bg: 'line' },
    darkHover: { bg: 'bg' },
  }
  const hov: Node['style'] = {
    hover: { bg: 'ink', opacity: 0.9 },
    darkHover: { bg: 'bg' },
  }
  const field = (id: string, props: object = {}): Node => ({
    ...node(id, 'field'),
    props: { name: 'name', label: id, post: id, ...props },
    style: hov,
  })
  const doc = (off: object) =>
    siteWith([
      btn('a', off, { style }),
      btn('b', {}, { style }),
      node('fm', 'form', [field('f', off)]),
      group('box', [text('t', 'x')], off, { style: hov }),
      { ...node('r', 'row', [text('u', 'x')]), style: hov },
    ])
  const tails = (css: string) => [
    ...new Set(css.match(/:where\(:(?:hover|active)[^{]*(?=\{)/g)),
  ]
  const on = compiled(doc({ disabled: false }))
  assert.ok(tails(on.css).length && !tails(on.css).join().includes(':not('))
  assert.ok(!on.css.includes('button:disabled'))
  const live = compiled(doc(OFF)).css
  for (const x of [
    ':where(:hover:not(:disabled))',
    ':where(:active:not(:disabled))',
    ':where(:hover:not(:has(:disabled)))',
    ':where(:hover:not([data-off]))',
  ])
    assert.ok(live.includes(x), x)
  // the row is of another kind than the disabled box
  assert.match(live, /:where\(:hover\)/)
  assert.equal(
    live.split(':where(.s-site button:disabled){cursor:default}').length,
    2,
  )
  const edit = compiled(doc(OFF), 'edit').css
  assert.ok(edit.includes(':where(:hover:not([data-off]))'))
  assert.ok(!/:not\(:disabled|button:disabled\)/.test(edit))
})
