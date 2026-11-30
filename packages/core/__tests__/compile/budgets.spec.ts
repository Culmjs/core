import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BUDGETS,
  byteLength,
  checkBudgets,
  type PageStats,
} from '../../src/compile/budgets.ts'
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
    scriptBytes: { base: 10_000, states: 10_001 },
  })
  assert.deepEqual(
    ps.map(p => p.path),
    ['statesScript', 'sharedScripts'],
  )
  assert.match(ps[1].message, /20001/)
  assert.match(ps[1].message, /20000/)
  assert.equal(BUDGETS.sharedScripts, 20_000)
})

test('byteLength counts UTF-8 bytes', () => assert.equal(byteLength('é€'), 5))

test('the shared finding counts all three scripts independently of individual findings', () => {
  assert.equal(BUDGETS.timelineScript, 8192)
  for (const [base, paths] of [
    [5615, []], // exactly 8192 timeline and 20000 combined
    [5616, ['sharedScripts']],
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
