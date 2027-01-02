// Task 1.30: `props.link` on a row, column or box makes the block one link: an `a`, focusable, holding no control of its own.
import '../asWritten.ts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  compilePage,
  compileSite,
  compileSurface,
} from '../../src/compile/index.ts'
import { catalogue } from '../../src/ops/index.ts'
import { checkStyle } from '../../src/style/decl.ts'
import { createRegistry, validateSite } from '../../src/index.ts'
import {
  API_VERSION,
  applySetting,
  insertBlock,
} from '../../src/registry/index.ts'
import type { Node } from '../../src/index.ts'
import { KINDS } from '../../src/document/kinds.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'
import { DEMO_PLUGIN, sampleRegistry, siteWith } from '../kit.ts'
import { comp, fs, inst, txt, withComps } from '../validate/helpers.ts'
import { unlinked } from './containerLinkKit.ts'

const reg = sampleRegistry()
const LINK = { url: 'https://x.org/a' }
const RING = { x: 0, y: 0, blur: 0, spread: 3, color: '#3b82f680' }
const KINDS3 = ['row', 'column', 'box'] as const
const block = (
  id: string,
  kind: string,
  more: object = {},
  children: Node[] = [txt(`${id}t`)],
): Node => ({ id, kind, name: id, slot: {}, children, ...more }) as Node
const linked = (
  kind: string,
  props: Record<string, unknown> = {},
  more: object = {},
  children?: Node[],
): Node =>
  block('lk', kind, { props: { link: LINK, ...props }, ...more }, children)
const said = (node: Node, r = reg) =>
  validateSite(siteWith([node]), r).map(p => [p.nodeId, p.path, p.message])
const compiled = (node: Node) => {
  const r = compilePage(siteWith([node]), 'home', {
    registry: reg,
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const el = (id: string, kind: string, props: object, more: object = {}) =>
  ({ id, kind, name: id, slot: {}, props, ...more }) as Node

test('link is a setting of a row, a column and a box, and of no other container', () => {
  for (const kind of KINDS3)
    assert.deepEqual(KINDS[kind].props.link, {
      type: 'link',
      hint: KINDS[kind].props.link!.hint,
    })
  for (const kind of ['grid', 'list', 'free', 'table-cell'] as const)
    assert.equal(KINDS[kind].props.link, undefined, kind)
  for (const kind of KINDS3) assert.deepEqual(said(linked(kind)), [], kind)
  assert.deepEqual(
    said(block('g', 'grid', { props: { link: LINK } })).map(x => x.slice(0, 2)),
    [['g', 'props.link']],
  )
})

test('a link is a page, a web address, an email or a file, and any other value is refused at props.link', () => {
  for (const link of [
    { url: 'https://x.org/' },
    { email: 'a@b.org' },
    { page: '/' },
  ])
    assert.deepEqual(said(linked('box', { link })), [], JSON.stringify(link))
  for (const link of [
    'https://x.org',
    {},
    { url: 'javascript:alert(1)' },
    { page: 'no slash' },
    { url: 'https://x.org', page: '/' },
    null,
  ])
    assert.deepEqual(
      said(linked('box', { link })).map(x => x.slice(0, 2)),
      [['lk', 'props.link']],
      JSON.stringify(link),
    )
})

test('a linked block is an a with the href, in each kind, and its text stays in it', () => {
  for (const kind of KINDS3) {
    const html = compiled(linked(kind)).html
    assert.match(
      html,
      /<a class="c\d+" href="https:\/\/x\.org\/a"><p( class="c\d+")?>lkt<\/p><\/a>/,
      kind,
    )
  }
  // the page link resolves as a button's does
  assert.match(
    compiled(linked('column', { link: { page: '/' } })).html,
    /<a class="c\d+" href="\/">/,
  )
})

test('a linked block writes the reset an a needs, before its own style, and a box is block', () => {
  const css = (kind: string) =>
    compiled(linked(kind, {}, { style: { base: { padding: 8 } } })).css
  for (const kind of KINDS3)
    assert.match(
      css(kind),
      kind === 'box'
        ? /\.c\d+\{display:block;color:inherit;text-decoration:none;min-width:0;padding:8px\}/
        : /\.c\d+\{color:inherit;text-decoration:none;min-width:0;padding:8px\}/,
      kind,
    )
  // a row or column still lays out as itself
  assert.match(css('row'), /\.c\d+\{display:flex\}\.c\d+\{color:inherit/)
  assert.match(
    css('column'),
    /\{display:flex;flex-direction:column\}\.c\d+\{color:inherit/,
  )
  // a block with no link writes none of it
  assert.ok(!compiled(block('b', 'box')).css.includes('text-decoration:none;'))
})

test('a linked block takes the focus layer and the outline decl, and writes them on the a', () => {
  const style = {
    focus: { outline: { color: 'brand', width: 2, offset: 2 } },
    darkFocus: { outline: { color: 'accent' } },
    hover: { bg: 'accentSoft' },
  }
  for (const kind of KINDS3) {
    assert.deepEqual(
      checkStyle(kind as 'box', style, undefined, undefined, true).problems,
      [],
      kind,
    )
    const r = compiled(linked(kind, {}, { style }))
    assert.deepEqual(said(linked(kind, {}, { style })), [], kind)
    assert.match(
      r.css,
      /\.c\d+:where\(:focus-visible\)\{outline:2px solid var\(--s-brand\);outline-offset:2px\}/,
      kind,
    )
    assert.match(
      r.css,
      /:where\(\.s-site\.s-scheme-dark\) \.c\w+:where\(:focus-visible\)\{outline-color:var\(--s-accent/,
      kind,
    )
  }
})

test('without a link a row, a column and a box refuse the focus layer, the dark one and the outline, as before', () => {
  for (const kind of KINDS3) {
    for (const layer of ['focus', 'darkFocus'])
      assert.deepEqual(
        checkStyle(kind as 'box', { [layer]: { bg: 'ink' } }).problems,
        [
          `style.${layer} does not apply to ${kind} unless it has a link or scrolls`,
        ],
        `${kind} ${layer}`,
      )
    assert.deepEqual(
      checkStyle(kind as 'box', { base: { outline: 'none' } }).problems,
      [`style.base.outline does not apply to ${kind}`],
    )
    assert.deepEqual(
      said(block('b', kind, { style: { focus: { outline: 'none' } } })).map(x =>
        x.slice(0, 2),
      ),
      [['b', 'style.focus']],
      kind,
    )
  }
  // a link in the same node, bad or absent, does not lend it
  assert.deepEqual(
    checkStyle('box', { focus: {} }, undefined, undefined, false).problems,
    ['style.focus does not apply to box unless it has a link or scrolls'],
  )
})

test('the outline still belongs to the focus layers of a linked block, and no other kind gains the layer', () => {
  assert.deepEqual(
    checkStyle(
      'box',
      { hover: { outline: 'none' } },
      undefined,
      undefined,
      true,
    ).problems,
    [
      'style.hover.outline does not belong in this layer: an outline is the focus mark, so set it in style.focus (or style.darkFocus for the dark scheme)',
    ],
  )
  for (const kind of ['text', 'image', 'grid', 'list'] as const)
    assert.deepEqual(
      checkStyle(kind, { focus: {} }, undefined, undefined, true).problems,
      [
        `style.focus does not apply to ${kind}${['grid', 'list'].includes(kind) ? ' unless it scrolls' : ''}`,
      ],
      kind,
    )
})

test('the focus mark is judged on a linked block: removing the outline needs a ring, and focusWithin cannot take it', () => {
  const none = { outline: 'none' }
  assert.deepEqual(
    said(linked('box', {}, { style: { focus: none } })).map(x => x.slice(0, 2)),
    [['lk', 'style.focus.outline']],
  )
  assert.deepEqual(
    said(linked('box', {}, { style: { focus: { ...none, shadow: RING } } })),
    [],
  )
  assert.deepEqual(
    said(
      linked(
        'column',
        {},
        {
          style: {
            focus: { ...none, shadow: RING },
            focusWithin: { shadow: 'soft' },
          },
        },
      ),
    ).map(x => x.slice(0, 2)),
    [['lk', 'style.focusWithin.shadow']],
  )
})

test('a linked block is refused what it cannot also be, each at its own setting', () => {
  const at = (props: Record<string, unknown>, kind = 'box') =>
    said(linked(kind, props)).map(x => x.slice(0, 2))
  assert.deepEqual(at({ as: 'section' }), [['lk', 'props.as']])
  assert.deepEqual(at({ as: 'nav' }, 'row'), [['lk', 'props.as']])
  assert.deepEqual(at({ as: 'breadcrumb' }, 'row'), [['lk', 'props.as']])
  assert.deepEqual(at({ as: 'div' }), [])
  assert.deepEqual(at({ layer: 'popover-auto' }), [['lk', 'props.layer']])
  assert.equal(
    said(linked('box', { as: 'article' }))[0]![2],
    'Its as is article, but a block with a link is drawn as an a: remove the link, or set as to div.',
  )
  assert.equal(
    said(linked('box', { layer: 'popover-auto' }))[0]![2],
    'Its layer makes the block a popover or dialog, but a block with a link is drawn as an a: remove the link, or remove the layer.',
  )
  // a direct child of a list is drawn as the list's li
  const list: Node = block('l', 'list', {}, [linked('box')])
  assert.deepEqual(
    said(list).map(x => x.slice(0, 2)),
    [['lk', 'props.link']],
  )
  assert.equal(
    said(list)[0]![2],
    'Its link cannot sit directly in a list, where the block is drawn as the list item: put the linked block inside the item.',
  )
  assert.deepEqual(
    said(block('l', 'list', {}, [block('it', 'box', {}, [linked('box')])])),
    [],
  )
})

const NEST = (what: string, id: string) =>
  `Its link makes the block one link, which cannot hold ${what} ("${id}"): a link or control inside a link cannot be reached or announced on its own. Remove the link from the block, or take "${id}" out of it.`

test('a linked block holds no control or link of its own: each is refused at props.link, naming what it found', () => {
  const holds = (child: Node, parent = 'column', ...more: Node[]) =>
    said(linked(parent, {}, {}, [child, ...more])).filter(
      x => x[1] === 'props.link',
    )
  const button = el('k', 'button', { label: 'Buy' })
  for (const [child, what] of [
    [button, 'a button'],
    [el('k', 'button', { label: 'Buy', link: LINK }), 'a button'],
    [el('k', 'icon', { name: 'star', link: LINK }), 'a link'],
    [el('k', 'image', { src: '/a.png', alt: 'a', link: LINK }), 'a link'],
    [
      el('k', 'text', {
        level: 'p',
        runs: [{ text: 'See ' }, { text: 'more', link: LINK }],
      }),
      'a link',
    ],
    [linked('row', {}, { id: 'k' }), 'a link'],
    [
      el('k', 'details', { summary: 'More' }, { children: [txt('d')] }),
      'a details',
    ],
    [el('k', 'menu', { links: 'inherit' }), 'a menu'],
    [el('k', 'video', { assetId: 'v' }), 'a video'],
    // a press owner that is not a button or link is given tabindex="0" (compile/motion.ts keyboardOwner)
    [
      block('k', 'box', {
        motion: {
          trigger: 'press',
          steps: [
            {
              target: 'self',
              from: { opacity: 0 },
              to: { opacity: 1 },
              durationMs: 200,
            },
          ],
        },
      }),
      'a pressed motion',
    ],
  ] as [Node, string][]) {
    const got = holds(child)
    assert.deepEqual(
      got.map(x => x[0]),
      ['lk'],
      what,
    )
    assert.equal(got[0]![2], NEST(what, 'k'), what)
  }
  // however deep, and for each of the three kinds
  for (const kind of KINDS3)
    assert.equal(
      holds(block('mid', 'box', {}, [block('deep', 'row', {}, [button])]), kind)
        .length,
      1,
      kind,
    )
  // a field needs a form, so it is judged inside one; the form is refused
  assert.equal(
    holds(
      el(
        'k',
        'form',
        {},
        { children: [el('f', 'field', { name: 'email', label: 'A' })] },
      ),
    )[0]![2],
    NEST('a form', 'k'),
  )
})

test('a linked block refuses a text whose address a live row fills, which is drawn as a link too, and takes one whose words alone it fills', () => {
  const row = (run: object) =>
    validateSite(
      siteWith(
        [
          {
            ...block('l', 'list', {}, [
              block('it', 'box', {}, [
                linked('row', {}, {}, [el('t', 'text', { runs: [run] })]),
              ]),
            ]),
            live: { source: 'items', load: 'view', rows: 'rows' },
            repeat: { source: 'projects' },
          } as Node,
        ],
        {
          backends: [{ name: 'api', url: 'https://api.example.com' }],
          liveSources: [{ name: 'items', backend: 'api', path: '/items' }],
        },
      ),
      reg,
    ).map(p => [p.nodeId, p.path, p.message])
  const field = { from: 'item', field: 'title' }
  assert.deepEqual(row({ text: '', bind: field }), [])
  assert.deepEqual(row({ text: 'a', bindHref: field }), [
    ['lk', 'props.link', NEST('a link', 't')],
  ])
})

test('a linked block may hold text, a plain icon, a plain image, a divider, a shape and other plain blocks', () => {
  const kids: Node[] = [
    txt('a'),
    el('ic', 'icon', { name: 'star' }),
    el('im', 'image', { src: '/a.png', alt: '' }),
    { id: 'dv', kind: 'divider', name: 'dv', slot: {} } as Node,
    block('in', 'column', {}, [block('in2', 'box', {}, [txt('b')])]),
    el('tc', 'text', {
      level: 'h3',
      runs: [{ text: 'Plain', style: { weight: 700 } }],
    }),
  ]
  for (const kind of KINDS3)
    assert.deepEqual(said(linked(kind, {}, {}, kids)), [], kind)
  // a button beside a linked block, not inside it, is fine
  assert.deepEqual(
    validateSite(
      siteWith([linked('box'), el('k', 'button', { label: 'Go' })]),
      reg,
    ).map(p => p.nodeId),
    [],
  )
})

test('a linked block is judged on what a component use brings to it, and at the use', () => {
  const card = comp(
    'card',
    block('root', 'box', { props: { link: LINK } }, [
      txt('title'),
      el('mark', 'icon', { name: 'star' }),
    ]),
  )
  const use = (extra: object = {}) =>
    ({ ...inst('i1', 'card'), slot: fs(), ...extra }) as Node
  const run = (kids: Node[], ...cs: ReturnType<typeof comp>[]) =>
    validateSite(withComps(kids, ...cs), reg).map(p => [
      p.nodeId,
      p.path,
      p.message,
    ])
  assert.deepEqual(run([use()], card), [])
  // an override that gives the icon a link inside the linked master
  const over = run(
    [
      use({
        overrides: { mark: { props: { link: LINK } } },
      }),
    ],
    card,
  )
  assert.equal(over.length, 1)
  assert.equal(over[0]![0], 'i1')
  assert.match(over[0]![2]!, /^Its link makes the block one link/)
  // a slot child that is a button, in a master whose slot is the linked root
  const slotted = comp(
    'card',
    block('root', 'box', { props: { link: LINK } }),
    {
      props: [{ key: 'body', label: 'Body', type: 'slot', part: 'root' }],
    } as never,
  )
  const inside = run(
    [use({ children: [el('k', 'button', { label: 'Buy' })] })],
    slotted,
  )
  assert.equal(inside.length, 1)
  assert.match(inside[0]![2]!, /a button \("/)
  // a part the use styles with focus has to be linked: the master's is not
  const plain = comp('card', block('root', 'box', {}, [txt('title')]))
  assert.deepEqual(
    run(
      [use({ overrides: { root: { style: { focus: { outline: 'none' } } } } })],
      plain,
    ).map(x => x.slice(0, 2)),
    [['i1', 'overrides.root']],
  )
  // and one the master links may take it
  assert.deepEqual(
    run(
      [
        use({
          overrides: {
            root: {
              style: {
                focus: { outline: { color: 'brand' } },
              },
            },
          },
        }),
      ],
      card,
    ),
    [],
  )
})

test('a document that uses no link compiles as it did at beta.9, byte for byte, but for the rules of one body Task 1.33 shares', () => {
  const r = compiled(unlinked())
  const main = /<main[\s\S]*<\/main>/.exec(r.html)![0]
  assert.equal(
    `${r.css}\n=====\n${main}\n`,
    readFileSync(
      new URL('./containerLink-baseline.c3942828.txt', import.meta.url),
      'utf8',
    ),
  )
})

test('a link that points nowhere leaves the block a plain div; the link reset rule left on it is harmless', () => {
  const r = compiled(linked('box', { link: { page: '/nowhere' } }))
  assert.ok(!r.html.includes('<a '), r.html)
  assert.match(r.html, /<div class="c\d+"><p/)
})

test('the twin of a linked block is one link holding its words', () => {
  const r = compileSite(
    siteWith([
      linked('column', {}, {}, [
        { ...txt('h'), props: { level: 'h3', runs: [{ text: 'Title' }] } },
        txt('p'),
      ]),
    ]),
    { registry: reg, mode: 'live' },
    { llms: true },
  )
  assert.deepEqual(r.problems, [])
  const md = r.files.find(f => f.path === 'index.html.md')!.content
  assert.match(md, /\[Title p\]\(<https:\/\/x\.org\/a>\)/)
})

test('a surface takes the link as a site does, and refuses a file that is not a plain asset id', () => {
  const doc = (link: unknown) =>
    surfaceDoc(
      n('card', 'column', {
        props: { link },
        children: [
          n('t', 'text', { props: { level: 'p', runs: [{ text: 'Hi' }] } }),
        ],
        style: { focus: { outline: { color: 'brand' } } },
      }),
    )
  assert.deepEqual(found(doc(LINK)), [])
  const r = compileSurface(doc(LINK), {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const out = JSON.stringify(r.tree)
  assert.match(out, /"tag":"a"/)
  assert.match(out, /"href":"https:\/\/x\.org\/a"/)
  assert.deepEqual(found(doc({ file: 'https://evil.org/x' })), [
    ['POLICY_VIOLATION', 'surface.src', 'card'],
  ])
  // nested controls are refused there as on a site
  const bad = surfaceDoc(
    n('card', 'box', {
      props: { link: LINK },
      children: [n('b', 'button', { props: { label: 'Go' } })],
    }),
  )
  assert.deepEqual(
    validateSite(bad, surfaceRegistry(), PROFILE).map(p => [p.nodeId, p.path]),
    [['card', 'props.link']],
  )
})

test('the catalogue lists link among the settings of a row, column and box, with what it brings', () => {
  const rows = (id?: string) =>
    (
      catalogue(reg, { what: 'kinds', ...(id ? { id } : {}) }) as {
        rows: unknown[]
      }
    ).rows
  for (const kind of KINDS3) {
    const line = rows().find(
      r => typeof r === 'string' && r.startsWith(`${kind}(`),
    ) as string
    assert.match(line, /[ ,]link(,|$)/, kind)
    assert.deepEqual(
      rows(kind).filter(r => (r as { key?: string }).key === 'link'),
      [{ key: 'link', type: 'link', hint: KINDS[kind].props.link!.hint }],
    )
  }
  assert.match(KINDS.box.props.link!.hint!, /style\.focus and style\.outline/)
  assert.ok(KINDS.box.props.link!.hint!.length <= 300)
})

const hoverCard = (link: boolean, extra: object = {}) =>
  block('lk', 'column', link ? { props: { link: LINK } } : {}, [
    block(
      'z',
      'box',
      {
        motion: {
          trigger: 'hover',
          steps: [
            {
              target: 'self',
              from: { scale: 1 },
              to: { scale: 1.1 },
              durationMs: 200,
            },
          ],
          ...extra,
        },
      },
      [txt('t')],
    ),
  ])

test('a hover motion inside a linked block adds no tab stop and plays when the link has keyboard focus', () => {
  assert.deepEqual(said(hoverCard(true)), [])
  const html = compiled(hoverCard(true)).html
  const main = html.match(/<main>[\s\S]*<\/main>/)![0]
  assert.doesNotMatch(main, /tabindex/)
  // the link is the owner: the hovered card plays on the link's :focus-visible, the pointer on the card as before
  assert.match(main, /<a class="c1 cm-l1" href=/)
  assert.match(
    html,
    /:is\(\.cm-t1:hover,\.cm-l1:focus-visible \.cm-t1\)\{animation:cm-k1-0 200ms linear 0ms both\}/,
  )
  // without a link the same document keeps its own tab stop and its rule
  const plain = compiled(hoverCard(false)).html
  assert.match(plain, /<div class="c2 cm-t1" tabindex="0">/)
  assert.match(
    plain,
    /\.cm-t1:is\(:hover,:focus-visible\)\{animation:cm-k1-0 200ms linear 0ms both\}/,
  )
})

test('a hover motion that runs on the motion script cannot sit in a linked block: it would have no keyboard play', () => {
  const r = compilePage(siteWith([hoverCard(true, { host: true })]), 'home', {
    registry: reg,
    mode: 'live',
  })
  assert.ok(!r.ok)
  assert.deepEqual(
    r.problems.map(p => [p.nodeId, p.path]),
    [['lk', 'props.link']],
  )
  assert.match(
    r.problems[0]!.message,
    /Its link cannot hold a hovered motion that runs on the motion script \("z"\)/,
  )
})

// wave 4 seam 7: the tier is known in validation (the registry is threaded to it), so validateSite refuses what the build cannot play
test('validateSite refuses a hover motion that runs on the motion script inside a linked block, at props.link: host, a tier 2 effect, a stagger, and one a component use brings', () => {
  const sentence =
    'Its link cannot hold a hovered motion that runs on the motion script ("z"): the link takes the keyboard and that script cannot play from it. Remove the link from the block, or give "z" a motion that needs no script: no host, no tier 2 effect, no stagger, and one target for every step.'
  assert.deepEqual(said(hoverCard(true, { host: true })), [
    ['lk', 'props.link', sentence],
  ])
  // a stagger over the children is tier 2 by its steps alone
  const stagger = {
    steps: [
      {
        target: 'children',
        from: { opacity: 0 },
        to: { opacity: 1 },
        durationMs: 200,
        staggerMs: 40,
      },
    ],
  }
  assert.deepEqual(said(hoverCard(true, stagger)), [
    ['lk', 'props.link', sentence],
  ])
  // a registered effect of tier 2, and the same effect at tier 1, which CSS plays
  const effectReg = (tier: 1 | 2) => {
    const r = createRegistry()
    r.use({
      ...DEMO_PLUGIN,
      effects: [
        {
          name: 'grow',
          tier,
          settings: {},
          steps: () => [
            {
              target: 'self',
              from: { scale: 1 },
              to: { scale: 1.1 },
              durationMs: 200,
            },
          ],
        },
      ],
    })
    return r
  }
  const fx = () => {
    const card = hoverCard(true)
    card.children![0]!.motion = { trigger: 'hover', effect: 'grow' }
    return card
  }
  assert.deepEqual(said(fx(), effectReg(2)), [['lk', 'props.link', sentence]])
  assert.deepEqual(said(fx(), effectReg(1)), [])
  // the CSS-tier hover stays accepted, and without a link nothing is refused
  assert.deepEqual(said(hoverCard(true)), [])
  assert.deepEqual(said(hoverCard(false, { host: true })), [])
  // a use whose slot child brings a host hover into the master's linked root is refused at the use
  const card = comp('card', block('root', 'box', { props: { link: LINK } }), {
    props: [{ key: 'body', label: 'Body', type: 'slot', part: 'root' }],
  } as never)
  const use = (extra: object) =>
    validateSite(
      withComps([{ ...inst('i1', 'card'), slot: fs(), ...extra }], card),
      reg,
    ).map(p => [p.nodeId, p.path, p.message])
  const hovered = (host: boolean) =>
    hoverCard(false, host ? { host: true } : {}).children![0]!
  assert.deepEqual(use({ children: [hovered(false)] }), [])
  assert.deepEqual(use({ children: [hovered(true)] }), [
    ['i1', 'props.link', sentence],
  ])
})

// wave 4 seam 4: 1.30's linked block with 1.21 current, 1.13 iconSize, the focus mark, 1.14 currentColor and 1.16 optional parts
test('a linked block is no button: current and iconSize are refused on it as on any block, and a current button inside it is refused as a held button', () => {
  for (const kind of KINDS3) {
    assert.deepEqual(said(linked(kind, { current: true })), [
      [
        'lk',
        'props.current',
        'A block is not a link: write current "auto" to mark the links inside it.',
      ],
    ])
    assert.deepEqual(
      said(linked(kind, {}, { style: { base: { iconSize: 20 } } })),
      [
        [
          'lk',
          'style.base.iconSize',
          `Its style.base.iconSize does not apply to ${kind}.`,
        ],
      ],
      kind,
    )
  }
  const held = said(
    linked('row', {}, {}, [
      el('k', 'button', { label: '2', link: { page: '/' }, current: true }),
    ]),
  )
  assert.deepEqual(
    held.map(x => x.slice(0, 2)),
    [['lk', 'props.link']],
  )
  assert.match(held[0]![2]!, /cannot hold a button \("k"\)/)
})

test("a linked block refuses an outline colour of alpha 0 as a button does, and a shape inside the link paints in the link's colour", () => {
  // 1.11: an outline colour of alpha 0 draws no ring, so it is refused at the outline, with a ring beside it or not, as on a button
  const clear = { outline: { color: { style: 'brand', alpha: 0 } } }
  for (const focus of [clear, { ...clear, shadow: RING }])
    assert.deepEqual(
      said(linked('row', {}, { style: { focus } })).map(x => x.slice(0, 2)),
      [['lk', 'style.focus.outline.color']],
    )
  assert.deepEqual(
    said(el('b', 'button', { label: 'Go' }, { style: { focus: clear } })).map(
      x => x.slice(0, 2),
    ),
    [['b', 'style.focus.outline.color']],
  )
  // 1.14: a chevron in currentColor follows the link's colour, which the link takes from its parent and its hover sets
  const chevron = el('chev', 'shape', {
    geometry: { type: 'ellipse' },
    fill: 'currentColor',
    stroke: { color: 'currentColor', width: 2 },
  })
  const card = linked('row', {}, { style: { hover: { color: 'brand' } } }, [
    txt('lkt'),
    chevron,
  ])
  assert.deepEqual(said(card), [])
  const { css, html } = compiled(card)
  const a = /<a class="(c\d+)" href=/.exec(html)![1]
  assert.match(css, new RegExp(`\\.${a}\\{color:inherit;text-decoration:none`))
  assert.match(
    css,
    new RegExp(`\\.${a}:where\\(:hover\\)\\{color:var\\(--s-brand\\)\\}`),
  )
  assert.match(css + html, /fill:currentColor/)
  assert.match(css + html, /stroke:currentColor/)
})

test('an optional part a setting puts into a linked block is judged there: a button part is refused at the link, a plain icon part is not, and taking it out clears it', () => {
  const r = createRegistry()
  r.use({
    name: 'parts',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    blocks: [
      {
        id: 'card',
        version: 1,
        name: 'Card',
        category: 'utility',
        looks: [
          {
            id: 'default',
            name: 'Default',
            tree: block('root', 'row', { props: { link: LINK } }, [
              txt('label'),
              el('mark', 'icon', { name: 'star' }),
              el('buy', 'button', { label: 'Buy' }),
            ]),
            optional: ['mark', 'buy'],
          },
        ],
        settings: [
          {
            key: 'extra',
            label: 'Extra',
            type: 'select',
            options: [
              { label: 'None', value: '' },
              { label: 'Mark', value: 'mark' },
              { label: 'Buy', value: 'buy' },
            ],
            actions: [
              {
                do: 'choose',
                options: {
                  '': { parts: [] },
                  mark: { parts: ['mark'] },
                  buy: { parts: ['buy'] },
                },
                default: '',
              },
            ],
          },
        ],
      },
    ],
  })
  const made = insertBlock(r, 'card', 'default', 'c1')
  assert.ok(made.ok)
  const v = (root: Node) =>
    validateSite(siteWith([root]), r).map(p => [p.nodeId, p.path, p.message])
  assert.deepEqual(v(made.root), [])
  const set = (root: Node, value: string) => {
    const t = applySetting(r, root, 'extra', value)
    assert.ok(t.ok, JSON.stringify(!t.ok && t.problems))
    return t.root
  }
  assert.deepEqual(v(set(made.root, 'mark')), [])
  const buy = set(made.root, 'buy')
  assert.deepEqual(v(buy), [
    [
      'c1',
      'props.link',
      'Its link makes the block one link, which cannot hold a button ("c1.buy"): a link or control inside a link cannot be reached or announced on its own. Remove the link from the block, or take "c1.buy" out of it.',
    ],
  ])
  assert.deepEqual(v(set(buy, '')), [])
})

test("a look's or an override's change with a focus style is drawn whole on a linked part, also one inside a further component", () => {
  const change = {
    style: {
      base: { bg: '#ff00aa' },
      focus: { opacity: 0.5 },
      darkFocus: { outline: { color: 'accent' } },
    },
  }
  const use = (component: string, more: object = {}) =>
    ({ ...inst('u', component), slot: {}, ...more }) as Node
  for (const kind of KINDS3) {
    const part = linked(kind)
    const root = block('root', 'column', {}, [part])
    const looks = comp('c', root, {
      props: [
        { key: 'look', label: 'L', type: 'choice', options: ['a', 'b'] },
      ] as never,
      variants: [{ when: { look: 'b' }, patch: { lk: change } }] as never,
    })
    const plain = comp('c', root, { props: [] })
    const outer = comp('o', block('oroot', 'column', {}, [inst('i', 'c')]), {
      props: [],
    })
    for (const [what, node, components] of [
      ['a look', use('c', { set: { look: 'b' } }), [looks]],
      ['an override', use('c', { overrides: { lk: change } }), [plain]],
      [
        'a nested override',
        use('o', { overrides: { 'i.lk': change } }),
        [outer, plain],
      ],
    ] as [string, Node, ReturnType<typeof comp>[]][]) {
      const page = compilePage(siteWith([node], { components }), 'home', {
        registry: reg,
        mode: 'live',
      })
      const surface = compileSurface(
        { ...surfaceDoc(node), components },
        {
          registry: surfaceRegistry(),
          profile: { ...PROFILE, pieces: components.map(c => c.id) },
          links: { page: s => s, file: () => '' },
        },
      )
      for (const [where, r] of [
        ['site', page],
        ['surface', surface],
      ] as const) {
        assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
        for (const rule of [
          /background-color:#ff00aa/,
          /\.c\w+:where\(:focus-visible\)\{opacity:0\.5\}/,
          /s-scheme-dark\) \.c\w+:where\(:focus-visible\)\{outline-color:var\(--s-accent/,
        ])
          assert.match(r.css, rule, `${what}, ${kind}, ${where}`)
      }
    }
  }
})
