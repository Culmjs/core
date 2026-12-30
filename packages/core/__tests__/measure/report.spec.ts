import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Component, Node } from '../../src/document/index.ts'
import { API_VERSION, createRegistry } from '../../src/registry/index.ts'
import { buildReport, compareReports } from '../../src/measure/report.ts'
import { findingKey } from '../../src/measure/checks.ts'
import type { Cell, Finding, Report } from '../../src/measure/types.ts'
import { node, siteWith } from '../kit.ts'

const cell = (width = 1280): Cell => ({
  page: 'home',
  width,
  theme: 'light',
  dir: 'ltr',
})
const finding = (
  nodes: string[],
  width = 1280,
  check = 'overflow',
): Finding => {
  const f = {
    ...cell(width),
    check,
    class: 2 as const,
    revision: 1,
    nodes,
    state: 'default' as const,
    fonts: true,
    assets: true,
    observed: 5,
    expected: 'x',
    message: 'm',
    key: '',
  }
  return { ...f, key: findingKey(f) }
}
const report = (
  findings: Finding[],
  measured: Cell[] = [cell(1280), cell(390)],
  incomplete: Report['incomplete'] = [],
): Report => ({
  revision: 1,
  build: 'b',
  profile: 1,
  browser: 'c',
  findings,
  measured,
  incomplete,
  blocked: [],
  skipped: [],
})
const doc = (children: Node[]) => siteWith(children)
const status = (before: Report, after: Report, d = doc([node('a', 'box')])) =>
  compareReports(before, after, d).was[0].status

test('a finding whose page, width, theme or direction is absent from `after` is unchecked', () => {
  const f = finding(['a'])
  assert.equal(status(report([f]), report([], [cell(390)])), 'unchecked')
  assert.equal(
    status(report([f]), report([], [{ ...cell(), theme: 'dark' }])),
    'unchecked',
  )
  assert.equal(
    status(report([f]), report([], [{ ...cell(), dir: 'rtl' }])),
    'unchecked',
  )
  assert.equal(
    status(report([f]), report([], [{ ...cell(), page: 'other' }])),
    'unchecked',
  )
})

test('a compile problem is fixed or present in a report that only compiled its page', () => {
  const f = { ...finding([], 1280, 'invalid'), class: 1 as const }
  const after = (found: Finding[], pages: string[]) => ({
    ...report(found, []),
    compiled: pages,
  })
  assert.equal(status(report([f]), after([], ['home'])), 'fixed')
  assert.equal(status(report([f]), after([f], ['home'])), 'present')
  assert.equal(status(report([f]), after([], ['about'])), 'unchecked')
  assert.equal(
    status(report([finding(['a'])]), after([], ['home'])),
    'unchecked',
  )
})

test('a finding whose cell is incomplete in `after` is unchecked', () => {
  const f = finding(['a'])
  const problem = { code: 'MEASUREMENT_INCOMPLETE' as const, message: 'm' }
  assert.equal(
    status(report([f]), report([], undefined, [{ page: 'home', problem }])),
    'unchecked',
  )
  assert.equal(
    status(
      report([f]),
      report([], undefined, [{ page: 'home', width: 1280, problem }]),
    ),
    'unchecked',
  )
  assert.equal(
    status(
      report([f]),
      report([], undefined, [{ page: 'home', width: 390, problem }]),
    ),
    'fixed',
  )
})

test('a finding whose node was removed is unobservable, never fixed', () => {
  const r = compareReports(
    report([finding(['gone'])]),
    report([]),
    doc([node('a', 'box')]),
  )
  assert.equal(r.was[0].status, 'unobservable')
  // several nodes: unobservable only when none is left to observe
  assert.equal(status(report([finding(['gone', 'a'])]), report([])), 'fixed')
  assert.equal(
    status(report([finding(['gone', 'gone2'])]), report([])),
    'unobservable',
  )
})

test('a finding whose node is hidden at that width is unobservable', () => {
  const hidden = { ...node('a', 'box'), hide: { phone: true as const } }
  const d = doc([hidden])
  const after = report([])
  assert.equal(status(report([finding(['a'], 390)]), after, d), 'unobservable')
  assert.equal(status(report([finding(['a'], 1280)]), after, d), 'fixed')
  // hidden through an ancestor, and through a style layer
  const parent = {
    ...node('p', 'column', [node('a', 'box')]),
    style: { phone: { hidden: true } },
  } as Node
  assert.equal(
    status(report([finding(['a'], 390)]), after, doc([parent])),
    'unobservable',
  )
})

test('a block a when or an atWidth entry shows can be observed, so its finding is fixed and not unobservable', () => {
  const off = { base: { hidden: true } }
  const shown = { hidden: false }
  const at = (style: object) => {
    const d = doc([{ ...node('a', 'box'), style } as Node])
    return status(report([finding(['a'])]), report([]), d)
  }
  assert.equal(at(off), 'unobservable')
  assert.equal(
    at({ ...off, when: [{ state: 's', is: 'on', decl: shown }] }),
    'fixed',
  )
  assert.equal(at({ ...off, atWidth: [{ min: 300, decl: shown }] }), 'fixed')
})

test('a finding with the same key in `after` is present', () => {
  const f = finding(['a'])
  assert.equal(status(report([f]), report([{ ...f }])), 'present')
})

test('otherwise it is fixed', () => {
  assert.equal(status(report([finding(['a'])]), report([])), 'fixed')
})

test('findings of `after` with no matching key in `before` are added', () => {
  const old = finding(['a'])
  const fresh = finding(['a'], 1280, 'overlap')
  const r = compareReports(
    report([old]),
    report([old, fresh]),
    doc([node('a', 'box')]),
  )
  assert.deepEqual(r.added, [fresh])
  assert.equal(r.was[0].status, 'present')
})

test('buildReport records the identity, the profile version, the browser build, and MEASUREMENT_INCOMPLETE for a page that did not load', () => {
  const problem = {
    code: 'MEASUREMENT_INCOMPLETE' as const,
    message: 'no load',
  }
  const f = finding(['a'])
  const r = buildReport(
    7,
    'sha',
    {
      version: 1,
      widths: [1280],
      themes: ['light'],
      directions: ['ltr'],
      browser: 'Chrome/1',
    },
    [
      {
        page: 'home',
        findings: [f],
        measured: [cell()],
        incomplete: [],
        blocked: ['http://x'],
        skipped: [],
      },
      {
        page: 'about',
        findings: [],
        measured: [],
        incomplete: [{ page: 'about', problem }],
        blocked: [],
        skipped: ['state:tab=second'],
      },
    ],
  )
  assert.equal(r.revision, 7)
  assert.equal(r.build, 'sha')
  assert.equal(r.profile, 1)
  assert.equal(r.browser, 'Chrome/1')
  assert.deepEqual(r.findings, [f])
  assert.deepEqual(r.measured, [cell()])
  assert.equal(r.incomplete[0].problem.code, 'MEASUREMENT_INCOMPLETE')
  assert.deepEqual(r.blocked, ['http://x'])
  assert.deepEqual(r.skipped, ['state:tab=second'])
})

test('a header node finding present in `after` is present; a node-less finding follows its key', () => {
  const d = doc([node('a', 'box')])
  d.header = { ...d.header, children: [node('hd', 'box')] }
  const h = finding(['hd'])
  assert.equal(status(report([h]), report([{ ...h }]), d), 'present')
  const s = finding([], 1280, 'h-scroll')
  assert.equal(status(report([s]), report([{ ...s }])), 'present')
  assert.equal(status(report([s]), report([])), 'fixed')
})

test('compareReports with registry honours plug-in-styled component overrides when deciding observability', () => {
  const registry = createRegistry()
  registry.use({
    name: 'kit',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    styles: {
      namespace: 'kit',
      colors: [{ id: 'kit-bg', name: 'Bg', value: '#f5f5f5' }],
    },
  })
  const comp: Component = {
    id: 'c1',
    name: 'Card',
    root: node('wrap', 'column', [node('card', 'box')]),
    props: [],
    variants: [],
  }
  const inst: Node = {
    ...node('inst', 'instance'),
    component: 'c1',
    overrides: {
      card: {
        style: {
          phone: { hidden: true, bg: { style: 'kit-bg' } },
        },
      },
    },
  }
  const afterDoc = siteWith([inst], { components: [comp] })
  const phoneFinding = finding(['inst.card'], 390)
  const desktopFinding = finding(['inst.card'], 1280)
  // With registry: plug-in colour validates, so the phone hidden override applies -> unobservable on phone, fixed on desktop
  assert.equal(
    compareReports(report([phoneFinding]), report([]), afterDoc, registry)
      .was[0]!.status,
    'unobservable',
  )
  assert.equal(
    compareReports(report([desktopFinding]), report([]), afterDoc, registry)
      .was[0]!.status,
    'fixed',
  )
  // Without registry: the override using kit-bg is dropped during unroll, so phone stays observable -> misclassified as fixed
  assert.equal(
    compareReports(report([phoneFinding]), report([]), afterDoc).was[0]!.status,
    'fixed',
  )
})

test('a plug-in finding gone after the measure plug-ins changed is unchecked; same plug-ins, or a core finding, is fixed', () => {
  const p = finding(['a'], 1280, 'taste.thing')
  const v1 = [{ name: 'taste', version: 1 }]
  const v2 = [{ name: 'taste', version: 2 }]
  const withPlugins = (r: Report, plugins?: typeof v1) =>
    plugins ? { ...r, plugins } : r
  assert.equal(status(withPlugins(report([p]), v1), report([])), 'unchecked')
  assert.equal(
    status(withPlugins(report([p]), v1), withPlugins(report([]), v2)),
    'unchecked',
  )
  assert.equal(
    status(withPlugins(report([p]), v1), withPlugins(report([]), v1)),
    'fixed',
  )
  assert.equal(
    status(withPlugins(report([finding(['a'])]), v1), report([])),
    'fixed',
  )
  assert.equal(
    status(withPlugins(report([p]), v1), withPlugins(report([{ ...p }]), v2)),
    'present',
  )
})

test('buildReport lists the measure plug-ins that ran, and has no plugins key when none did', () => {
  const profile = {
    version: 1,
    widths: [1280],
    themes: [],
    directions: [],
    browser: 'c',
  }
  assert.equal('plugins' in buildReport(1, 'b', profile as never, []), false)
  assert.deepEqual(
    buildReport(1, 'b', profile as never, [], [{ name: 'taste', version: 1 }])
      .plugins,
    [{ name: 'taste', version: 1 }],
  )
})

test("an incomplete entry naming a plug-in makes only that plug-in's findings unchecked", () => {
  const r = createRegistry()
  r.use({
    name: 'taste-pack',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    styles: { namespace: 'taste', colors: [], shadows: [] },
    measure: { rules: { thing: { class: 2 } }, checks: () => [] },
  })
  const mine = finding(['a'], 1280, 'taste.thing')
  const other = finding(['a'], 1280, 'kit.thing')
  const corePresent = finding(['a'])
  const failed: Report['incomplete'] = [
    {
      page: 'home',
      width: 1280,
      dir: 'ltr',
      plugin: 'taste-pack',
      problem: { code: 'MEASUREMENT_INCOMPLETE', message: 'm' },
    },
  ]
  const was = compareReports(
    report([mine, other, corePresent]),
    report([corePresent], undefined, failed),
    doc([node('a', 'box')]),
    r,
  ).was.map(w => [w.finding.check, w.status])
  assert.deepEqual(was, [
    ['taste.thing', 'unchecked'],
    ['kit.thing', 'fixed'],
    ['overflow', 'present'],
  ])
  // without its plug-in field the same entry covers every finding of the cell, as before
  const plain = { ...failed[0]! }
  delete plain.plugin
  assert.equal(
    status(report([corePresent]), report([corePresent], undefined, [plain])),
    'unchecked',
  )
})

test("an incomplete entry's own namespace decides which findings it covers, whatever the registry says now", () => {
  const r = createRegistry()
  r.use({
    name: 'taste-pack',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    styles: { namespace: 'renamed', colors: [], shadows: [] },
    measure: { rules: { thing: { class: 2 } }, checks: () => [] },
  })
  const mine = finding(['a'], 1280, 'taste.thing')
  const failed: Report['incomplete'] = [
    {
      page: 'home',
      width: 1280,
      dir: 'ltr',
      plugin: 'taste-pack',
      namespace: 'taste',
      problem: { code: 'MEASUREMENT_INCOMPLETE', message: 'm' },
    },
  ]
  const was = compareReports(
    report([mine]),
    report([], undefined, failed),
    doc([node('a', 'box')]),
    r,
  ).was.map(w => w.status)
  assert.deepEqual(was, ['unchecked'])
})

test("one plug-in's failure marks only its own findings unchecked when both reports list the same plug-ins", () => {
  const r = createRegistry()
  for (const [name, namespace] of [
    ['a-pack', 'aa'],
    ['b-pack', 'bb'],
  ] as const)
    r.use({
      name,
      version: 1,
      api: [API_VERSION],
      runs: ['build'],
      trust: 'declarative',
      styles: { namespace, colors: [], shadows: [] },
      measure: { rules: { thing: { class: 2 } }, checks: () => [] },
    })
  const plugins = [
    { name: 'a-pack', version: 1 },
    { name: 'b-pack', version: 1 },
  ]
  const failed: Report['incomplete'] = [
    {
      page: 'home',
      width: 1280,
      dir: 'ltr',
      plugin: 'a-pack',
      namespace: 'aa',
      problem: { code: 'MEASUREMENT_INCOMPLETE', message: 'm' },
    },
  ]
  const was = compareReports(
    {
      ...report([
        finding(['a'], 1280, 'aa.thing'),
        finding(['a'], 1280, 'bb.thing'),
      ]),
      plugins,
    },
    { ...report([], undefined, failed), plugins },
    doc([node('a', 'box')]),
    r,
  ).was.map(w => [w.finding.check, w.status])
  assert.deepEqual(was, [
    ['aa.thing', 'unchecked'],
    ['bb.thing', 'fixed'],
  ])
})

test('a finding of another state is fixed only when that state was measured again', () => {
  const open = { ...finding(['a']), state: 'open:cmd' }
  const looked: Cell = { ...cell(), state: 'open:cmd' }
  assert.equal(status(report([open]), report([])), 'unchecked')
  assert.equal(
    status(report([open]), report([], [cell(), { ...cell(), state: 'x:y' }])),
    'unchecked',
  )
  assert.equal(
    status(report([open]), report([], [cell(), looked])),
    'fixed',
    'the state was looked at and the finding is gone',
  )
  // the key does not say the state, so a finding that moved to the opening state is the same one
  assert.equal(status(report([open]), report([finding(['a'])])), 'present')
  assert.equal(
    status(report([open]), report([]), doc([node('b', 'box')])),
    'unobservable',
  )
})

test('a finding of the opening state is not fixed by a look at another one', () => {
  const f = finding(['a'])
  assert.equal(
    status(report([f]), report([], [{ ...cell(), state: 'open:cmd' }])),
    'unchecked',
  )
})
