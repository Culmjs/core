import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { validateSite } from '../../src/index.ts'
import type { Node, Style } from '../../src/index.ts'
import { KINDS, STYLE_GROUPS } from '../../src/document/kinds.ts'
import { PROPS, checkStyle, declCss, propsOf } from '../../src/style/decl.ts'
import { declSchemas } from '../../src/style/index.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'
import { sampleRegistry, siteWith } from '../kit.ts'
import {
  comp,
  master,
  reg as hreg,
  using,
  withComps,
} from '../validate/helpers.ts'

const reg = sampleRegistry()
const CLIP = 'background-clip:padding-box'
const ctx = { fileUrl: () => '/f', fontFamily: () => 'x' }
const box = (id: string, style: Style, more: object = {}): Node =>
  ({ id, kind: 'box', name: id, slot: {}, style, ...more }) as Node
const button = (id: string, style: Style): Node =>
  n(id, 'button', { props: { label: 'Go' }, style })
const cssOf = (nodes: Node[]) => {
  const r = compilePage(siteWith(nodes), 'home', {
    registry: reg,
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.css
}
const said = (nodes: Node[]) =>
  validateSite(siteWith(nodes), reg).map(p => [p.nodeId, p.path, p.message])

test('bgClip: padding is background-clip:padding-box, its forms and example are the one word, and the schema takes it', () => {
  assert.equal(PROPS.bgClip.forms, 'one of padding')
  assert.equal(PROPS.bgClip.example, 'padding')
  assert.equal(declCss({ bgClip: 'padding' }, ctx), CLIP)
  assert.deepEqual(propsOf('bgClip', 'padding'), ['background-clip'])
  assert.deepEqual(declSchemas().bgClip!.enum, ['padding'])
  // a fill beside it keeps its own order: the colour, then the clip
  assert.equal(
    declCss({ bgClip: 'padding', bg: 'brand' }, ctx),
    `background-color:var(--s-brand);${CLIP}`,
  )
})

test('bgClip refuses every other value at its own path, with a sentence that says what it takes', () => {
  for (const v of [
    'border',
    'content',
    'text',
    'padding-box',
    'Padding',
    '',
    true,
    1,
    null,
    ['padding'],
    { value: 'padding' },
    'toString',
  ]) {
    const r = checkStyle('button', { base: { bgClip: v } } as never)
    assert.deepEqual(
      r.problems,
      [
        'style.base.bgClip has a value that is not allowed; it takes one of padding, for example "padding"',
      ],
      JSON.stringify(v),
    )
    assert.equal(r.style, undefined)
  }
  // the same sentence on a later layer names that layer
  assert.deepEqual(
    checkStyle('button', { hover: { bgClip: 'border' } } as never).problems,
    [
      'style.hover.bgClip has a value that is not allowed; it takes one of padding, for example "padding"',
    ],
  )
})

test('bgClip is accepted in every layer that takes a fill, on every kind that takes bg, and where a layer takes paint only', () => {
  const LAYERS = [
    'base',
    'hover',
    'focus',
    'pressed',
    'dark',
    'darkHover',
    'darkFocus',
    'focusWithin',
    'tablet',
    'md',
    'sm',
    'phone',
  ] as const
  for (const [kind, spec] of Object.entries(KINDS)) {
    if (!spec.styles.includes('bg')) continue
    assert.ok(spec.styles.includes('bgClip'), `${kind} takes bg, so bgClip`)
    for (const layer of LAYERS) {
      const r = checkStyle(
        kind as 'box',
        {
          [layer]: { bgClip: 'padding' },
        } as never,
      )
      // a layer a kind does not have is refused for that, never for bgClip
      assert.ok(
        r.problems.every(p => !p.includes('bgClip')),
        `${kind} ${layer}: ${r.problems}`,
      )
    }
  }
  assert.ok(STYLE_GROUPS.PAINT.includes('bgClip'))
  // the entries of when, atWidth and has are decls too
  assert.deepEqual(
    checkStyle('box', {
      when: [{ state: 'v', is: true, decl: { bgClip: 'padding' } }],
      atWidth: [{ min: 300, decl: { bgClip: 'padding' } }],
      has: [{ before: 'text', decl: { bgClip: 'padding' } }],
    } as never).problems.filter(p => p.includes('bgClip')),
    [],
  )
  // the disabled layer of a field, and the layers of a button
  assert.deepEqual(
    checkStyle('field', {
      base: { bgClip: 'padding' },
      disabled: { bgClip: 'padding' },
    } as never).problems,
    [],
  )
  // focusWithin is a container's layer, so a box takes it
  for (const layer of LAYERS)
    assert.deepEqual(
      checkStyle(layer === 'focusWithin' ? 'box' : 'button', {
        [layer]: { bgClip: 'padding' },
      } as never).problems,
      [],
      layer,
    )
})

test('bgClip compiles on a base layer, a state, dark and every width layer, each in its own rule', () => {
  const css = cssOf([
    button('go', {
      base: {
        bg: 'brand',
        border: { width: 1, color: '#00000080' },
        bgClip: 'padding',
      },
      hover: { bgClip: 'padding' },
      dark: { bgClip: 'padding' },
      tablet: { bgClip: 'padding' },
      md: { bgClip: 'padding' },
      sm: { bgClip: 'padding' },
      phone: { bgClip: 'padding' },
    }),
  ])
  assert.deepEqual(
    css.match(/(@media[^{]*\{)?[^{}]*\{[^{}]*background-clip[^{}]*\}/g),
    [
      '.c1{min-width:0;background-color:var(--s-brand);background-clip:padding-box;border:1px solid #00000080}',
      '.c1:where(:hover){background-clip:padding-box}',
      ':where(.s-site.s-scheme-dark) .c1{background-clip:padding-box}',
      '@media (prefers-color-scheme: dark){:where(.s-site.s-scheme-auto) .c1{background-clip:padding-box}',
      '@media (max-width: 1024px){:where(.s-site--live) .c1{background-clip:padding-box}',
      '@media (max-width: 767px){:where(.s-site--live) .c1{background-clip:padding-box}',
      '@media (max-width: 639px){:where(.s-site--live) .c1{background-clip:padding-box}',
      '@media (max-width: 600px){:where(.s-site--live) .c1{background-clip:padding-box}',
    ],
  )
})

test('a document without bgClip compiles as before: only the one declaration differs', () => {
  const style = (extra: object): Style => ({
    base: { bg: 'brand', radius: 8, ...extra },
    hover: { bg: 'ink', ...extra },
  })
  const without = cssOf([button('go', style({}))])
  assert.ok(!without.includes('background-clip'), without)
  const withClip = cssOf([button('go', style({ bgClip: 'padding' }))])
  assert.equal(withClip.replaceAll(`;${CLIP}`, ''), without)
  assert.ok(withClip.split(CLIP).length === 3, withClip)
})

test('a component master, an instance override of a part and a look that patches a part take bgClip, and refuse another value at the part', () => {
  const card = (variants: object[] = []) =>
    comp('card', master([button('go', { base: { bgClip: 'padding' } })]), {
      props: [
        { key: 'look', label: 'Look', type: 'choice', options: ['a', 'b'] },
      ],
      variants: variants as never,
    })
  const used = (c: ReturnType<typeof card>, inst: object = {}) =>
    validateSite(withComps([using(inst)], c), hreg).map(p => [p.nodeId, p.path])
  assert.deepEqual(used(card()), [])
  const set = (v: unknown) => ({
    overrides: { go: { style: { base: { bgClip: v } } } },
  })
  assert.deepEqual(used(card(), set('padding')), [])
  assert.deepEqual(
    validateSite(withComps([using(set('border'))], card()), hreg).map(p => [
      p.nodeId,
      p.path,
      p.message,
    ]),
    [
      [
        'i1',
        'overrides.go',
        'Its change to "go" has a style that is not allowed: Its style.base.bgClip has a value that is not allowed; it takes one of padding, for example "padding".',
      ],
    ],
  )
  const look = [
    {
      when: { look: 'b' },
      patch: { go: { style: { hover: { bgClip: 'padding' } } } },
    },
  ]
  assert.deepEqual(used(card(look), { set: { look: 'b' } }), [])
  // a master that is bad is refused in its own tree
  assert.ok(
    validateSite(
      withComps(
        [],
        comp(
          'card',
          master([button('go', { base: { bgClip: 'text' } } as never)]),
        ),
      ),
      hreg,
    ).some(p => p.path === 'style.base.bgClip'),
  )
  assert.deepEqual(
    said([
      box('b', { base: { bgClip: 'padding' } }),
      box('c', { base: { bgClip: 'border' } } as never),
    ]),
    [
      [
        'c',
        'style.base.bgClip',
        'Its style.base.bgClip has a value that is not allowed; it takes one of padding, for example "padding".',
      ],
    ],
  )
})

test('a surface validates and compiles bgClip exactly as a site does', () => {
  const doc = surfaceDoc(
    button('go', { base: { bg: 'brand', bgClip: 'padding' } }),
    n('bad', 'button', {
      props: { label: 'X' },
      style: { base: { bgClip: 'border' } },
    }),
  )
  assert.deepEqual(
    validateSite(doc, surfaceRegistry(), PROFILE).map(p => [p.nodeId, p.path]),
    [['bad', 'style.base.bgClip']],
  )
  doc.pages[0].root.children!.pop()
  assert.deepEqual(found(doc), [])
  const r = compileSurface(doc, {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.ok(r.css.includes(CLIP), r.css)
})

// --- wave 3: bgClip beside the forms of the other lanes

test("bgClip is a paint key in darkHover, darkFocus, focusWithin, disabled, an atWidth and a has entry, and compiles in each; a field's input and a details' summary keep refusing it", () => {
  const text = n('t', 'text', { props: { runs: [{ text: 'Hi' }] } })
  const nodes = [
    n('fm', 'form', {
      style: {
        base: { queryWidth: true },
        focusWithin: { bgClip: 'padding' },
      },
      children: [
        text,
        box('pad', {
          base: { bg: 'brand' },
          atWidth: [{ min: 300, decl: { bgClip: 'padding' } }],
          has: [{ before: 'text', decl: { bgClip: 'padding' } }],
        } as never),
        n('go', 'button', {
          props: { label: 'Go' },
          style: {
            base: { bg: 'brand' },
            darkHover: { bgClip: 'padding' },
            darkFocus: { bgClip: 'padding' },
          },
        }),
        n('f', 'field', {
          props: { name: 'email', label: 'E', input: 'email' },
          style: { base: { bg: 'brand' }, disabled: { bgClip: 'padding' } },
        }),
      ],
    }),
  ]
  assert.deepEqual(said(nodes), [])
  const r = compilePage(siteWith(nodes), 'home', {
    registry: reg,
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const css = r.css
  for (const rule of [
    // focusWithin on the form
    /\.c\d+:where\(:focus-within\)\{background-clip:padding-box\}/,
    // the has entry is merged into the box's base, the atWidth entry is its own container rule
    /\.(c\d+)\{min-width:0;background-color:var\(--s-brand\);background-clip:padding-box\}/,
    /@container s-q \(min-width:300px\)\{\.c\d+\{background-clip:padding-box\}\}/,
    // darkHover and darkFocus in both dark schemes
    /:where\(\.s-site\.s-scheme-dark\) \.c\d+:where\(:hover\)\{background-clip:padding-box\}/,
    /:where\(\.s-site\.s-scheme-auto\) \.c\d+:where\(:hover\)\{background-clip:padding-box\}/,
    /:where\(\.s-site\.s-scheme-dark\) \.c\d+:where\(:focus-visible\)\{background-clip:padding-box\}/,
    // a field's disabled layer
    /\.c\d+:where\(:disabled\)\{background-clip:padding-box\}/,
  ])
    assert.match(css, rule)
  // the two decls that take their own bg are not paint layers of the block: they keep refusing bgClip, at the decl
  assert.deepEqual(
    checkStyle('field', {
      base: { input: { bg: 'brand', bgClip: 'padding' } },
    } as never).problems.map(p => p.split(' has ')[0]),
    ['style.base.input'],
  )
  assert.deepEqual(
    checkStyle('details', {
      base: { summary: { bg: 'brand', bgClip: 'padding' } },
    } as never).problems.map(p => p.split(' has ')[0]),
    ['style.base.summary'],
  )
})

test('bgClip beside a textFill, which clips the fill to the letters, is refused at the bgClip, on a text, a button, a component part and a surface', () => {
  const FILL = { from: 'brand', to: 'ink', angle: 90 }
  const SAID =
    "Its bgClip and its textFill both write the block's background clip: keep one."
  const text = (id: string, style: object) =>
    n(id, 'text', { props: { runs: [{ text: 'Hi' }] }, style: style as Style })
  assert.deepEqual(
    said([
      text('a', { base: { textFill: FILL, bgClip: 'padding' } }),
      text('b', { base: { textFill: FILL }, hover: { bgClip: 'padding' } }),
      n('c', 'button', {
        props: { label: 'Go' },
        style: { base: { textFill: FILL }, phone: { bgClip: 'padding' } },
      }),
      // a textFill only in a later layer paints nothing, so the clip stands
      text('d', { hover: { textFill: FILL }, base: { bgClip: 'padding' } }),
      text('e', { base: { bgClip: 'padding' } }),
    ]),
    [
      ['a', 'style.base.bgClip', SAID],
      ['b', 'style.hover.bgClip', SAID],
      ['c', 'style.phone.bgClip', SAID],
    ],
  )
  // an instance override of a part, beside the master's textFill
  const card = comp(
    'card',
    master([button('go', { base: { textFill: FILL } } as never)]),
    { props: [] },
  )
  assert.deepEqual(
    validateSite(
      withComps(
        [
          using({
            overrides: { go: { style: { hover: { bgClip: 'padding' } } } },
          }),
        ],
        card,
      ),
      hreg,
    ).map(p => p.message),
    [SAID],
  )
  // a look that patches the clip onto the part
  const looked = comp(
    'card',
    master([button('go', { base: { textFill: FILL } } as never)]),
    {
      props: [
        { key: 'look', label: 'Look', type: 'choice', options: ['a', 'b'] },
      ],
      variants: [
        {
          when: { look: 'b' },
          patch: { go: { style: { hover: { bgClip: 'padding' } } } },
        },
      ] as never,
    },
  )
  assert.deepEqual(
    validateSite(withComps([using({ set: { look: 'b' } })], looked), hreg).map(
      p => p.message,
    ),
    [SAID],
  )
  // a textFill in a has entry is merged into the base, so it clips there too
  const words = n('w', 'text', { props: { runs: [{ text: 'Hi' }] } })
  assert.deepEqual(
    said([
      n('q', 'box', {
        style: { base: { queryWidth: true } },
        children: [
          words,
          text('h', {
            base: { bgClip: 'padding' },
            has: [{ before: 'text', decl: { textFill: FILL } }],
          }),
        ],
      }),
    ]),
    [['h', 'style.base.bgClip', SAID]],
  )
  // a surface says the same
  assert.deepEqual(
    validateSite(
      surfaceDoc(
        n('s', 'button', {
          props: { label: 'X' },
          style: { base: { textFill: FILL, bgClip: 'padding' } },
        }),
      ),
      surfaceRegistry(),
      PROFILE,
    ).map(p => [p.nodeId, p.path, p.message]),
    [['s', 'style.base.bgClip', SAID]],
  )
})
