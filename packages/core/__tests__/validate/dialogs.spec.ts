import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dialogName } from '../../src/document/names.ts'
import type { Node } from '../../src/document/index.ts'
import { validateSite } from '../../src/validate/index.ts'
import { fs, n, put, reg } from './helpers.ts'

const NAME =
  'A dialog needs a name: give it a heading, or set labelledBy to the text that names it.'
const head = (id: string, level = 'h2'): Node =>
  n({
    id,
    kind: 'text',
    name: id,
    slot: fs(),
    props: { level, runs: [{ text: id }] },
  })
const dlg = (props: object = {}, ...children: Node[]): Node =>
  n({
    id: 'dlg',
    kind: 'box',
    name: 'D',
    slot: fs(),
    props: { layer: 'dialog', ...props },
    children,
  })
const named = (d: Node, ...more: Node[]) =>
  validateSite(put(d, ...more), reg).filter(p => p.path === 'props.labelledBy')

test('a dialog with no heading and no labelledBy is refused with the naming message', () => {
  const got = named(dlg({}, head('p', 'p')))
  assert.equal(got.length, 1)
  assert.equal(got[0].message, NAME)
  assert.equal(got[0].nodeId, 'dlg')
  assert.equal(named(dlg()).length, 1, 'an empty dialog')
})

test('a dialog with a heading, or a labelledBy that names a node on the page, passes', () => {
  assert.equal(named(dlg({}, head('h'))).length, 0)
  assert.equal(
    named(
      dlg(
        {},
        n({
          id: 'c',
          kind: 'column',
          name: 'c',
          slot: {},
          children: [head('h3x', 'h3')],
        }),
      ),
    ).length,
    0,
    'a heading deeper down',
  )
  assert.equal(named(dlg({ labelledBy: 'cap' }), head('cap', 'p')).length, 0)
})

test('a labelledBy that names a node that is not on the page is refused, and a heading saves it', () => {
  const got = named(dlg({ labelledBy: 'ghost' }))
  assert.equal(got.length, 1)
  assert.equal(
    got[0].message,
    "A dialog's labelledBy names ghost, which is not on this page, so the dialog has no name: point labelledBy at the text that names it, or give the dialog a heading.",
  )
  assert.equal(named(dlg({ labelledBy: 'ghost' }, head('h'))).length, 0)
})

test('dialogName: a labelledBy that resolves wins, else the first heading in document order', () => {
  const all = () => true
  const none = () => false
  assert.equal(dialogName(dlg({ labelledBy: 'cap' }, head('h')), all), 'cap')
  assert.equal(dialogName(dlg({ labelledBy: 'cap' }, head('h')), none), 'h')
  assert.equal(
    dialogName(dlg({}, head('p', 'p'), head('a'), head('b')), all),
    'a',
  )
  assert.equal(dialogName(dlg(), all), undefined)
  assert.equal(dialogName(dlg({ labelledBy: 7 }), all), undefined)
})

test('a dialog whose heading sits inside a child component instance passes; one whose instance has no heading is refused', () => {
  const txt = (id: string, level = 'h2'): Node =>
    n({
      id,
      kind: 'text',
      name: id,
      slot: {},
      props: { level, runs: [{ text: id }] },
    })
  const hdrComp = (level: string) => ({
    id: 'hdr',
    name: 'Hdr',
    props: [],
    variants: [],
    root: n({
      id: 'hroot',
      kind: 'column',
      name: 'hroot',
      slot: {},
      children: [txt('ht', level)],
    }),
  })
  const inst = n({
    id: 'u',
    kind: 'instance',
    name: 'u',
    slot: {},
    component: 'hdr',
  })
  const docWith = (level: string) => ({
    ...put(dlg({}, inst)),
    components: [hdrComp(level)],
  })
  assert.deepEqual(validateSite(docWith('h2'), reg), [])
  const bad = validateSite(docWith('p'), reg)
  assert.deepEqual(
    bad.map(p => [p.nodeId, p.path]),
    [['dlg', 'props.labelledBy']],
  )
})

test('instance overrides and component variants that create unnamed dialogs, demote headings, hide headings, or break labelledBy are refused', () => {
  const txt = (id: string, level = 'h2'): Node =>
    n({
      id,
      kind: 'text',
      name: id,
      slot: {},
      props: { level, runs: [{ text: id }] },
    })
  const look = { key: 'look', label: 'L', type: 'choice', options: ['a', 'b'] }
  const makeComp = (
    boxProps: object,
    children: Node[],
    variants: object[] = [],
    extra: Node[] = [],
  ) => ({
    id: 'c1',
    name: 'C1',
    props: variants.length ? [look] : [],
    variants,
    root: n({
      id: 'croot',
      kind: 'column',
      name: 'croot',
      slot: {},
      children: [
        n({
          id: 'b',
          kind: 'box',
          name: 'b',
          slot: {},
          props: boxProps,
          children,
        }),
        ...extra,
      ],
    }),
  })
  const use = (more: object = {}) =>
    n({
      id: 'u',
      kind: 'instance',
      name: 'u',
      slot: fs(),
      component: 'c1',
      ...more,
    })

  // override sets layer: 'dialog' with no heading
  assert.deepEqual(
    validateSite(
      {
        ...put(use({ overrides: { b: { props: { layer: 'dialog' } } } })),
        components: [makeComp({}, [txt('p', 'p')])],
      },
      reg,
    ).map(p => [p.nodeId, p.path]),
    [['u', 'parts.b.props.labelledBy']],
  )
  // override demotes dialog heading h2 -> p
  assert.deepEqual(
    validateSite(
      {
        ...put(use({ overrides: { h: { props: { level: 'p' } } } })),
        components: [makeComp({ layer: 'dialog' }, [txt('h', 'h2')])],
      },
      reg,
    ).map(p => [p.nodeId, p.path]),
    [['u', 'parts.b.props.labelledBy']],
  )
  // override hides dialog heading on all layouts
  assert.deepEqual(
    validateSite(
      {
        ...put(
          use({
            overrides: {
              h: { hide: { desktop: true, tablet: true, phone: true } },
            },
          }),
        ),
        components: [makeComp({ layer: 'dialog' }, [txt('h', 'h2')])],
      },
      reg,
    ).map(p => [p.nodeId, p.path]),
    [['u', 'parts.b.props.labelledBy']],
  )
  // override breaks labelledBy to nonexistent id
  assert.deepEqual(
    validateSite(
      {
        ...put(use({ overrides: { b: { props: { labelledBy: 'ghost' } } } })),
        components: [
          makeComp(
            { layer: 'dialog', labelledBy: 'cap' },
            [],
            [],
            [txt('cap', 'p')],
          ),
        ],
      },
      reg,
    ).map(p => [p.nodeId, p.path]),
    [['u', 'parts.b.props.labelledBy']],
  )
  // non-default variant (unused) sets layer: 'dialog' without a heading
  assert.deepEqual(
    validateSite(
      {
        ...put(),
        components: [
          makeComp(
            {},
            [txt('p', 'p')],
            [
              {
                when: { look: 'b' },
                patch: { b: { props: { layer: 'dialog' } } },
              },
            ],
          ),
        ],
      },
      reg,
    ).map(p => [p.nodeId, p.path]),
    [['croot', 'variants.0.patch.b.props.labelledBy']],
  )
  // non-default variant demotes dialog heading h2 -> p
  assert.deepEqual(
    validateSite(
      {
        ...put(),
        components: [
          makeComp(
            { layer: 'dialog' },
            [txt('h', 'h2')],
            [{ when: { look: 'b' }, patch: { h: { props: { level: 'p' } } } }],
          ),
        ],
      },
      reg,
    ).map(p => [p.nodeId, p.path]),
    [['croot', 'variants.0.patch.b.props.labelledBy']],
  )
  // non-default variant breaks labelledBy
  assert.deepEqual(
    validateSite(
      {
        ...put(),
        components: [
          makeComp(
            { layer: 'dialog', labelledBy: 'cap' },
            [],
            [
              {
                when: { look: 'b' },
                patch: { b: { props: { labelledBy: 'ghost' } } },
              },
            ],
            [txt('cap', 'p')],
          ),
        ],
      },
      reg,
    ).map(p => [p.nodeId, p.path]),
    [['croot', 'variants.0.patch.b.props.labelledBy']],
  )
  // default variant breaking a dialog (child part or root part) reports once, not twice
  assert.deepEqual(
    validateSite(
      {
        ...put(use()),
        components: [
          makeComp(
            { layer: 'dialog' },
            [txt('h', 'h2')],
            [{ when: { look: 'a' }, patch: { h: { props: { level: 'p' } } } }],
          ),
        ],
      },
      reg,
    ).map(p => [p.nodeId, p.path]),
    [['croot', 'variants.0.patch.b.props.labelledBy']],
  )
  const rootDlgComp = {
    id: 'c1',
    name: 'C1',
    props: [look],
    variants: [
      { when: { look: 'a' }, patch: { h: { props: { level: 'p' } } } },
    ],
    root: n({
      id: 'croot',
      kind: 'box',
      name: 'croot',
      slot: {},
      props: { layer: 'dialog' },
      children: [txt('h', 'h2')],
    }),
  }
  assert.deepEqual(
    validateSite({ ...put(use()), components: [rootDlgComp] }, reg).map(p => [
      p.nodeId,
      p.path,
    ]),
    [['croot', 'variants.0.patch.croot.props.labelledBy']],
  )
})

test('all-layout-hidden and untouched sample headings do not name a dialog; a second visible heading saves it', () => {
  const hiddenH: Node = {
    ...head('hh', 'h2'),
    hide: { desktop: true, tablet: true, phone: true },
  }
  const sampleH: Node = {
    ...head('sh', 'h2'),
    props: { level: 'h2', runs: [{ text: 'Placeholder' }], sample: true },
  }
  assert.equal(named(dlg({}, hiddenH)).length, 1)
  assert.equal(named(dlg({}, sampleH)).length, 1)
  assert.equal(named(dlg({}, hiddenH, head('ok', 'h3'))).length, 0)
  assert.equal(named(dlg({}, sampleH, head('ok', 'h3'))).length, 0)
  // labelledBy targeting an all-layout-hidden or untouched sample text does not name it either
  assert.equal(named(dlg({ labelledBy: 'hh' }), hiddenH).length, 1)
  assert.equal(named(dlg({ labelledBy: 'sh' }), sampleH).length, 1)
  // dialogName skips hidden and untouched sample headings
  assert.equal(
    dialogName(dlg({}, hiddenH, head('ok', 'h3')), () => true),
    'ok',
  )
  assert.equal(
    dialogName(dlg({}, sampleH, head('ok', 'h3')), () => true),
    'ok',
  )
  assert.equal(
    dialogName(dlg({}, hiddenH), () => true),
    undefined,
  )
  assert.equal(
    dialogName(dlg({}, sampleH), () => true),
    undefined,
  )
})

test('a free dialog without a heading gives a heading-only refusal message (since free has no labelledBy prop)', () => {
  const freeDlg = n({
    id: 'fdlg',
    kind: 'free',
    name: 'FD',
    slot: fs(),
    props: { layer: 'dialog' },
    children: [],
  })
  const ps = validateSite(put(freeDlg), reg)
  assert.equal(ps.length, 1)
  assert.equal(ps[0]!.nodeId, 'fdlg')
  assert.equal(ps[0]!.path, 'props.layer')
  assert.equal(ps[0]!.message, 'A dialog needs a name: give it a heading.')
})

test('a dialog a component leaves unnamed is told once, on the component nearest to it, and not again at its uses', () => {
  const txt = (id: string, level = 'h2'): Node =>
    n({
      id,
      kind: 'text',
      name: id,
      slot: {},
      props: { level, runs: [{ text: id }] },
    })
  const use = (id: string, component: string, more: object = {}): Node =>
    n({ id, kind: 'instance', name: id, slot: {}, component, ...more })
  const comp = (id: string, children: Node[], more: object = {}) => ({
    id,
    name: id,
    props: [],
    variants: [],
    root: n({ id: `${id}root`, kind: 'column', name: id, slot: {}, children }),
    ...more,
  })
  const dialog = (...children: Node[]): Node =>
    n({
      id: 'd',
      kind: 'box',
      name: 'd',
      slot: {},
      props: { layer: 'dialog' },
      children,
    })
  const at = (uses: Node[], components: object[]) =>
    validateSite(
      {
        ...put(...uses.map(u => ({ ...u, slot: fs() }))),
        components,
      },
      reg,
    ).map(p => [p.nodeId, p.path])
  const demoted = { overrides: { h: { props: { level: 'p' } } } }

  // the master's dialog holds a use that brings no heading
  const plain = comp('b', [txt('p', 'p')])
  const holder = comp('a', [dialog(use('i', 'b'))])
  assert.deepEqual(at([use('u1', 'a'), use('u2', 'a')], [holder, plain]), [
    ['d', 'props.labelledBy'],
  ])
  // a use that would complete it does not excuse the component
  const completed = use('u1', 'a', {
    overrides: { 'i.p': { props: { level: 'h2' } } },
  })
  assert.deepEqual(at([completed], [holder, plain]), [
    ['d', 'props.labelledBy'],
  ])

  // an override three components down, whatever order the components are in
  const named = comp('b', [dialog(txt('h'))])
  const chain = [
    comp('z', [use('y', 'a')]),
    comp('a', [use('i', 'b', demoted)]),
    named,
  ]
  for (const components of [chain, chain.toReversed()])
    assert.deepEqual(at([use('u1', 'z')], components), [
      ['i', 'parts.d.props.labelledBy'],
    ])

  // two looks, each of which leaves a heading, chosen together
  const look = (key: string) => ({
    key,
    label: key,
    type: 'choice',
    options: ['a', 'b'],
  })
  const looks = comp('b', [dialog(txt('h1'), txt('h2'))], {
    props: [look('x'), look('y')],
    variants: [
      { when: { x: 'b' }, patch: { h1: { props: { level: 'p' } } } },
      { when: { y: 'b' }, patch: { h2: { props: { level: 'p' } } } },
    ],
  })
  assert.deepEqual(at([use('u1', 'b', { set: { x: 'b' } })], [looks]), [])
  const both = { set: { x: 'b', y: 'b' } }
  assert.deepEqual(at([use('u1', 'b', both)], [looks]), [
    ['u1', 'parts.d.props.labelledBy'],
  ])
  assert.deepEqual(
    at([use('u1', 'a')], [comp('a', [use('i', 'b', both)]), looks]),
    [['i', 'parts.d.props.labelledBy']],
  )
})
