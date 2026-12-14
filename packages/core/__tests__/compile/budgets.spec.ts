import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BUDGETS,
  byteLength,
  checkBudgets,
  type PageStats,
} from '../../src/compile/budgets.ts'
import { compilePage, optionProblems } from '../../src/compile/page.ts'
import type { Node, SiteDocument } from '../../src/index.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'
import { counter, island, packageRegistry, registryWith } from '../islandKit.ts'
import { createRegistry } from '../../src/registry/index.ts'
import {
  ISLANDS_SCRIPT,
  FRAME_SCRIPT,
  LIVE_SCRIPT,
  NAV_SCRIPT,
} from '../../src/scripts/scriptsMin.ts'

const ok: PageStats = {
  bytes: 1,
  styleBytes: 16_000,
  scriptBytes: { base: 10_000, states: 6_193 },
  elements: 2_000,
  depth: 12,
}

test('the base, state, style and document ceilings are inclusive', () =>
  assert.deepEqual(checkBudgets(ok), []))

test('one over each ceiling is one problem naming that ceiling', () => {
  const over: [Partial<PageStats>, string][] = [
    [{ styleBytes: 16_001 }, 'css'],
    [{ scriptBytes: { base: 10_001, states: 0 } }, 'baseScript'],
    [{ scriptBytes: { base: 0, states: 6_194 } }, 'statesScript'],
    [
      { scriptBytes: { base: 0, states: 0, timeline: 8_193 } },
      'timelineScript',
    ],
    [{ elements: 2_001 }, 'elements'],
    [{ depth: 13 }, 'depth'],
  ]
  for (const [more, key] of over) {
    const ps = checkBudgets({ ...ok, ...more })
    assert.equal(ps.length, 1)
    assert.equal(ps[0].code, 'RESOURCE_LIMIT_EXCEEDED')
    assert.equal(ps[0].path, key)
  }
})

test('the shared total is checked on its own', () => {
  const ps = checkBudgets({
    ...ok,
    scriptBytes: { base: 10_000, states: 11_761 },
  })
  assert.deepEqual(
    ps.map(p => p.path),
    ['statesScript', 'sharedScripts'],
  )
  assert.match(ps[1].message, /21761/)
  assert.match(ps[1].message, /21760/)
  assert.equal(BUDGETS.sharedScripts, 21_760)
})

test('byteLength counts UTF-8 bytes', () => assert.equal(byteLength('é€'), 5))

test('the shared finding counts all three scripts independently of individual findings', () => {
  assert.equal(BUDGETS.timelineScript, 8192)
  for (const [base, paths] of [
    [7375, []], // exactly 8192 timeline and 21760 combined
    [7376, ['sharedScripts']],
    [10000, ['sharedScripts']], // individual maxima cannot all coexist
    [10001, ['baseScript', 'sharedScripts']],
  ] as const) {
    const findings = checkBudgets({
      ...ok,
      scriptBytes: { base, states: 6193, timeline: 8192 },
    })
    assert.deepEqual(
      findings.map(p => [p.code, p.path]),
      paths.map(k => ['RESOURCE_LIMIT_EXCEEDED', k]),
    )
  }
})

test('the live script is a shipped file within its own ceiling, and with nav and islands within appScripts', () => {
  assert.ok(byteLength(LIVE_SCRIPT) > 0)
  assert.ok(byteLength(LIVE_SCRIPT) <= BUDGETS.liveScript)
  assert.ok(
    byteLength(LIVE_SCRIPT) + BUDGETS.navScript + BUDGETS.islandsScript <=
      BUDGETS.appScripts,
  )
})

test('ISLANDS_SCRIPT is within its ceiling, and the shipped three leave the rest of appScripts for the modules', () => {
  assert.ok(byteLength(ISLANDS_SCRIPT) > 0)
  assert.ok(byteLength(ISLANDS_SCRIPT) <= BUDGETS.islandsScript)
  const room =
    BUDGETS.appScripts -
    byteLength(LIVE_SCRIPT) -
    byteLength(NAV_SCRIPT) -
    byteLength(ISLANDS_SCRIPT)
  // modules count against what is left: at exactly the room it passes, one byte more does not
  const stats = (modules: number): PageStats => ({
    bytes: 0,
    styleBytes: 0,
    scriptBytes: {
      base: 0,
      states: 0,
      live: byteLength(LIVE_SCRIPT),
      nav: byteLength(NAV_SCRIPT),
      islands: byteLength(ISLANDS_SCRIPT),
      modules,
    },
    elements: 1,
    depth: 1,
  })
  assert.deepEqual(checkBudgets(stats(room)), [])
  assert.deepEqual(
    checkBudgets(stats(room + 1)).map(p => p.path),
    ['appScripts'],
  )
  assert.equal(BUDGETS.islandModule, 20_000)
})

test('the frame runtime counts in appScripts with the rest: a page with live, nav, islands and a frame has the room that is left for its module', () => {
  const fixed = [LIVE_SCRIPT, NAV_SCRIPT, ISLANDS_SCRIPT, FRAME_SCRIPT].map(
    byteLength,
  )
  const room = BUDGETS.appScripts - fixed.reduce((a, b) => a + b, 0)
  assert.ok(room > 0, `${room}`)
  const stats = (modules: number): PageStats => ({
    bytes: 0,
    styleBytes: 0,
    scriptBytes: {
      base: 0,
      states: 0,
      live: fixed[0]!,
      nav: fixed[1]!,
      islands: fixed[2]!,
      frame: fixed[3]!,
      modules,
    },
    elements: 1,
    depth: 1,
  })
  assert.deepEqual(checkBudgets(stats(room)), [])
  assert.deepEqual(
    checkBudgets(stats(room + 1)).map(p => p.path),
    ['appScripts'],
  )
})

test('the tool script is reported and is not part of appScripts', () => {
  const stats: PageStats = {
    bytes: 0,
    styleBytes: 0,
    scriptBytes: {
      base: 0,
      states: 0,
      live: byteLength(LIVE_SCRIPT),
      nav: byteLength(NAV_SCRIPT),
      modules:
        BUDGETS.appScripts -
        1 -
        byteLength(LIVE_SCRIPT) -
        byteLength(NAV_SCRIPT),
      tool: BUDGETS.toolScript,
    },
    toolTableBytes: 500,
    elements: 1,
    depth: 1,
  }
  assert.deepEqual(checkBudgets(stats), [])
})

test('a site can raise the CSS ceiling, and only that ceiling', () => {
  assert.deepEqual(
    checkBudgets({ ...ok, styleBytes: 64_000 }, { css: 64_000 }),
    [],
  )
  const over = checkBudgets({ ...ok, styleBytes: 64_001 }, { css: 64_000 })
  assert.equal(over.length, 1)
  assert.equal(over[0]!.path, 'css')
  assert.match(over[0]!.message, /css is 64001, the ceiling is 64000/)
  // the others keep theirs
  const more = checkBudgets({ ...ok, elements: 2_001 }, { css: 64_000 })
  assert.deepEqual(
    more.map(p => p.path),
    ['elements'],
  )
  // with no setting the default stands
  assert.equal(checkBudgets({ ...ok, styleBytes: 16_001 }, {}).length, 1)
  assert.equal(checkBudgets({ ...ok, styleBytes: 16_001 }, undefined).length, 1)
})

test('styleExempt is excluded from both the CSS comparison and the reported measured bytes', () => {
  assert.deepEqual(
    checkBudgets({ ...ok, styleBytes: 16_624, styleExempt: 624 }),
    [],
  )
  const over = checkBudgets({ ...ok, styleBytes: 16_625, styleExempt: 624 })
  assert.equal(over.length, 1)
  assert.equal(over[0]!.path, 'css')
  assert.equal(over[0]!.measured, 16_001)
  assert.equal(over[0]!.limit, 16_000)
  assert.equal(over[0]!.message, 'css is 16001, the ceiling is 16000')
})

test('css: false removes the CSS ceiling and no other', () => {
  assert.deepEqual(
    checkBudgets({ ...ok, styleBytes: 5_000_000 }, { css: false }),
    [],
  )
  const ps = checkBudgets(
    { ...ok, styleBytes: 5_000_000, depth: 13 },
    { css: false },
  )
  assert.deepEqual(
    ps.map(p => p.path),
    ['depth'],
  )
})

test('limits are checked as a compile option', () => {
  const registry = createRegistry()
  const refused = (limits: unknown) =>
    optionProblems({ registry, limits: limits as never }).map(p => p.path)
  assert.deepEqual(refused(undefined), [])
  assert.deepEqual(refused({}), [])
  assert.deepEqual(refused({ css: 1 }), [])
  assert.deepEqual(refused({ css: false }), [])
  for (const bad of [
    { css: 0 },
    { css: -5 },
    { css: 1.5 },
    { css: '64000' },
    { css: true },
    { css: null },
    { elements: 5000 },
    [],
    'css',
  ])
    assert.deepEqual(refused(bad), ['limits'], JSON.stringify(bad))
})

test('measure-mode budgets equal live-mode budgets', () => {
  const pulse = {
    ...node('p', 'box', []),
    style: { base: { pulse: { kind: 'ping', ms: 1800 } } },
  } as Node
  const drift = {
    ...node('d', 'box', []),
    props: {
      pattern: { tile: 'dots', color: 'brand', strength: 40, drift: 'x' },
    },
  } as Node
  // a pulse on the moving block: the motion css reads which classes pulse
  const motion = {
    ...node('hero', 'column', [text('title', 'Reed Ledger')]),
    style: pulse.style,
    motion: {
      trigger: 'enter-view',
      steps: [
        {
          target: 'self',
          from: { opacity: 0, yPx: 16 },
          to: { opacity: 1, yPx: 0 },
          durationMs: 400,
          ease: 'ease-out',
        },
      ],
    },
  } as Node
  const framed = packageRegistry(counter())
  const inPage = registryWith(counter())
  // one module past what the app scripts leave, on a page that swaps (nav)
  const big = packageRegistry(
    counter({
      module: `export default function mount(el){el.textContent="${'x'.repeat(12_000)}"}`,
      budget: 20_000,
    }),
  )
  const pages: [string, SiteDocument, ReturnType<typeof sampleRegistry>][] = [
    ['pulse', siteWith([pulse]), sampleRegistry()],
    ['drift', siteWith([drift]), sampleRegistry()],
    ['motion', siteWith([motion]), sampleRegistry()],
    ['framed island only', siteWith([island('a')]), framed],
    [
      'in-page islands on a swap site',
      siteWith([island('a'), island('b'), island('c')], { navigation: 'swap' }),
      inPage,
    ],
    [
      'framed islands',
      siteWith([island('a'), island('b'), island('c')]),
      framed,
    ],
    [
      'app scripts over budget',
      siteWith([island('a')], { navigation: 'swap' }),
      big,
    ],
  ]
  const links = { page: (s: string) => s, file: (id: string) => `/f/${id}` }
  const APP = ['live', 'nav', 'islands', 'pointer', 'tools', 'frame', 'modules']
  const differ: string[] = []
  for (const [name, doc, registry] of pages) {
    const [live, measured] = (['live', 'measure'] as const).map(mode => {
      const r = compilePage(doc, 'home', { registry, links, mode })
      assert.ok(r.ok, `${name} ${mode}: ${JSON.stringify(!r.ok && r.problems)}`)
      return {
        styleBytes: r.stats.styleBytes,
        elements: r.stats.elements,
        app: Object.fromEntries(
          Object.entries(r.stats.scriptBytes).filter(([k]) => APP.includes(k)),
        ),
        over: r.problems.some(p => p.path === 'appScripts'),
      }
    })
    if (JSON.stringify(measured) !== JSON.stringify(live))
      differ.push(
        `${name}: measured ${JSON.stringify(measured)}, live ${JSON.stringify(live)}`,
      )
    if (name === 'app scripts over budget' && !(live.app.nav && live.over))
      differ.push(`${name}: live is not over, or does not swap`)
  }
  assert.deepEqual(differ, [])
})
