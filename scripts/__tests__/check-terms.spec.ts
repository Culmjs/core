import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { ROOTS, termHits } from '../check-terms.ts'

test('product terms are found as whole words, any case', () => {
  assert.equal(
    termHits([{ path: 'a.ts', source: '// lists the Papers of a scholar' }])
      .length,
    2,
  )
})
test('CV is matched in capitals only, and parts of words are not hits', () => {
  assert.deepEqual(
    termHits([
      {
        path: 'a.ts',
        source: 'const cv = newspaper + stalk + label + planet;',
      },
    ]),
    [],
  )
  assert.equal(termHits([{ path: 'a.ts', source: '// the CV page' }]).length, 1)
})
test('a hit names the file, line and term', () => {
  assert.deepEqual(termHits([{ path: 'a.ts', source: 'ok\nmarketplace' }]), [
    'a.ts:2 marketplace',
  ])
})
test('a generated CSP digest is opaque; neighbouring identifiers are still scanned', () => {
  const path = 'packages/core/src/scripts/scriptsMin.ts'
  const hash = 'sha256-Oh2O0QuCVPk8qdAFLngcqGEQ7tI71S2lGXwaXsw658A='
  assert.deepEqual(termHits([{ path, source: `const paperId = "${hash}"` }]), [
    `${path}:1 paper`,
  ])
  assert.deepEqual(termHits([{ path: 'a.ts', source: hash }]), ['a.ts:1 CV'])
})
test('terms inside identifiers are hits; cv in lower case is not', () => {
  for (const id of [
    'paperId',
    'PaperList',
    'isPremium',
    'talk_count',
    'labName',
    'myCV',
  ]) {
    assert.equal(
      termHits([{ path: 'a.ts', source: `const ${id} = 1` }]).length,
      1,
      id,
    )
  }
  assert.deepEqual(termHits([{ path: 'a.ts', source: 'const cv = 1' }]), [])
})

test('lowercase compound Culm ids are hits', () => {
  for (const id of ['paperlist', 'scholarprofile', 'bookingform']) {
    assert.equal(
      termHits([{ path: 'a.ts', source: JSON.stringify({ id }) }]).length > 0,
      true,
      id,
    )
  }
})

test('compound hits are reported under their own term', () => {
  assert.deepEqual(termHits([{ path: 'a.ts', source: 'paperlist' }]), [
    'a.ts:1 paper',
  ])
  assert.deepEqual(termHits([{ path: 'a.ts', source: 'talkpage' }]), [
    'a.ts:1 talk',
  ])
})

for (const word of [
  'scholars',
  'labs',
  'bookings',
  'paper2',
  'PDFPaper',
  'CVList',
  'scholarosWidget',
  'CVs',
  'CVsList',
  'getCVsFor',
  'myCVs',
  'LABs',
  'evoscholar',
  'publications',
  'talks',
])
  test(`${word} is a hit`, () =>
    assert.equal(termHits([{ path: 'a.ts', source: word }]).length > 0, true))

test('GitLab is a known false hit', () =>
  assert.deepEqual(termHits([{ path: 'a.ts', source: 'GitLab' }]), [
    'a.ts:1 lab',
  ]))

test('the check needs packages/core/src: run from a directory without it, it exits 1 with a message', () => {
  const dir = mkdtempSync(join(tmpdir(), 'terms-'))
  try {
    const r = spawnSync(
      process.execPath,
      [
        '--conditions=@culmjs/source',
        '--import',
        import.meta.resolve('tsx'),
        join(process.cwd(), 'scripts', 'check-terms.ts'),
      ],
      { cwd: dir, encoding: 'utf8' },
    )
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.match(r.stdout + r.stderr, /packages\/core\/src/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

for (const [term, sources] of [
  ['WebMCP', ['// the WebMCP draft', 'const webmcp = 1', 'useWebMCPTools()']],
  [
    'modelContext',
    ['navigator.modelContext.registerTool(t)', 'const ModelContext = 1'],
  ],
] as const)
  test(`${term} is a hit as written, camelCase and all`, () => {
    for (const source of sources)
      assert.deepEqual(termHits([{ path: 'a.ts', source }]), [`a.ts:1 ${term}`])
  })
test("the MCP SDK's package name and the protocol's name are not hits", () => {
  const source =
    "import { Server } from '@modelcontextprotocol/sdk/server/index.js' // ModelContextProtocol, Model Context Protocol, MCP"
  assert.deepEqual(termHits([{ path: 'a.ts', source }]), [])
})

test('the webmcp package, which names the browser API, is not a checked root', () => {
  assert.deepEqual(
    ROOTS.filter(r => r.startsWith('packages/webmcp')),
    [],
  )
})

test("TED's addresses are exempt in the embed table only, and the rest of their line is still scanned", () => {
  const path = 'packages/core/src/document/embed.ts'
  const source = "src: 'https://embed.ted.com/talks/{id}',"
  assert.deepEqual(termHits([{ path, source }]), [])
  assert.deepEqual(termHits([{ path, source: `${source} // a talk` }]), [
    `${path}:1 talk`,
  ])
  assert.deepEqual(
    termHits([{ path, source: "'https://notted.com/talks/{id}'" }]),
    [`${path}:1 talk`],
  )
  for (const outside of [
    'const x = 1 /* https://embed.ted.com/talks/id*/talk()',
    "src: 'https://example.com/https://embed.ted.com/talks/id'",
  ])
    assert.deepEqual(termHits([{ path, source: outside }]), [`${path}:1 talk`])
  assert.deepEqual(termHits([{ path: 'a.ts', source }]), ['a.ts:1 talk'])
})

test('the surface package is checked for product terms', () => {
  assert.ok(ROOTS.includes('packages/surface/src'))
})

test('MCP Apps is a hit outside the MCP Apps files and exempt inside them; A2UI is exempt nowhere', () => {
  assert.deepEqual(
    termHits([
      { path: 'packages/surface/src/stream.ts', source: '// mcp apps' },
    ]),
    ['packages/surface/src/stream.ts:1 MCP Apps'],
  )
  const path = 'packages/surface/src/mcpApps.ts'
  assert.deepEqual(termHits([{ path, source: '// mcp apps' }]), [])
  assert.deepEqual(termHits([{ path, source: '// a2ui' }]), [`${path}:1 A2UI`])
  assert.deepEqual(termHits([{ path, source: '// a paper' }]), [
    `${path}:1 paper`,
  ])
})

test('MCP Apps identifiers are hits outside the MCP Apps files and exempt inside them', () => {
  for (const source of ['mcpAppsResource(o)', 'MCP_APPS_ACTION_TOOL']) {
    assert.deepEqual(
      termHits([{ path: 'packages/surface/src/stream.ts', source }]),
      ['packages/surface/src/stream.ts:1 MCP Apps'],
      source,
    )
    assert.deepEqual(
      termHits([{ path: 'packages/surface/src/mcpApps.ts', source }]),
      [],
      source,
    )
  }
})
