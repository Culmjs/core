import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as core from '../src/index.ts'

// The compatibility promise: a new public name is a decision, so it must be added here on purpose.
const PUBLIC_NAMES = [
  'ACT_EVENT',
  'API_VERSION',
  'BACK_SCRIPT',
  'BAND_REFUSED',
  'BASE_SCRIPT',
  'BUDGETS',
  'CALENDAR_SCRIPT',
  'CHECK_IDS',
  'CODES',
  'CODE_NAMES',
  'CODE_PARTS',
  'DARK_STATE_STYLES',
  'DAYS_SCRIPT',
  'DECL_SCHEMAS',
  'DISABLED_STYLES',
  'EMAIL_SCRIPT',
  'EMBEDS',
  'EMBED_ORIGINS',
  'EMBED_PROVIDERS',
  'FILM_SCRIPT',
  'FOLLOW_SCRIPT',
  'FONTS',
  'FORM_SCRIPT',
  'FRAMEWORK_VERSION',
  'GPU_HOST_INTEGRITY',
  'GPU_HOST_PATH',
  'GPU_HOST_SCRIPT',
  'GPU_LOADER_SCRIPT',
  'GPU_REFUSAL_SCRIPT',
  'HOST_LIMITS',
  'ICONS',
  'ICON_LICENCES',
  'ICON_NAME_RE',
  'INPUT_TABLE',
  'ISLAND_NAME',
  'KEYS_SCRIPT',
  'KINDS',
  'LAYER_NAMES',
  'LAYER_SCRIPT',
  'LIVE_SCRIPT',
  'LOOK_FAMILIES',
  'MAX_DEPTH',
  'MAX_NODES',
  'MEASURE_HITS_MAX',
  'MEASURE_PROBE_MAX',
  'MEASURE_PROFILE',
  'MigrationError',
  'NEVER_ACCEPTED',
  'OPEN_SCRIPT',
  'PROBE_SCRIPT',
  'READ_CAP',
  'READ_SCRIPT',
  'ROWS_SCRIPT',
  'SAY_SCRIPT',
  'SCHEMA_VERSION',
  'SHADER_LIMITS',
  'SHARE_SCRIPT',
  'SHORTCUT_SCRIPT',
  'STATES_SCRIPT',
  'STROKE_CAPS',
  'STROKE_JOINS',
  'STROKE_VECTOR_EFFECTS',
  'TABS_SCRIPT',
  'TARGET_KEYS',
  'THRESHOLDS',
  'TIMELINE_SCRIPT',
  'TOOL_NAME',
  'TOOL_SCRIPT_MAX',
  'VENDORS',
  'apply',
  'applySetting',
  'asDrawn',
  'buildIdentity',
  'buildReport',
  'builtPage',
  'catalogue',
  'checkBudgets',
  'checkDeclaration',
  'checkLook',
  'checkRows',
  'checkShader',
  'checkSiteFont',
  'checkSiteStyles',
  'chromeRoots',
  'compareReports',
  'compileFrame',
  'compilePage',
  'compileSite',
  'compileSubtree',
  'compileSurface',
  'count',
  'coversScript',
  'createRegistry',
  'createdRoots',
  'declSchemas',
  'defaultSiteStyles',
  'diffSites',
  'embedIdOk',
  'embedUrl',
  'emptySite',
  'escapeHtml',
  'escapeMarkdown',
  'expand',
  'failsCheck',
  'fieldType',
  'find',
  'findingKey',
  'fontSlug',
  'hasSignIn',
  'hostGpu',
  'hostMotion',
  'hostStates',
  'insert',
  'insertBlock',
  'isAsInserted',
  'isPlainText',
  'isRequired',
  'islandProblems',
  'kindSpec',
  'languageTarget',
  'linkTextNotices',
  'llmsIndex',
  'lowerMotion',
  'memoryStore',
  'migrate',
  'motionsOf',
  'move',
  'onlyScheme',
  'originsOf',
  'pageOutline',
  'pageScriptPolicy',
  'pageSource',
  'parentOf',
  'plan',
  'policyHeader',
  'policyMeta',
  'postedName',
  'previewMigration',
  'readNode',
  'readSettings',
  'remove',
  'replace',
  'restore',
  'rowPages',
  'rowsOf',
  'runChecks',
  'scriptsIn',
  'search',
  'settingType',
  'sharedHostNotices',
  'silentLosses',
  'siteIcon',
  'siteOutline',
  'sitePolicy',
  'stepRefs',
  'targetOf',
  'textOf',
  'textRangeFor',
  'toolPlans',
  'toolsOf',
  'treeKey',
  'twinPath',
  'unrolledTrees',
  'unshownValueNotices',
  'validateSite',
  'walk',
  'writeHtml',
  'writeMarkdown',
]

test('the package entry exports exactly the public names', () => {
  assert.deepEqual(Object.keys(core).sort(), PUBLIC_NAMES)
})

test('internal helpers are not reachable from the entry', () => {
  for (const n of [
    'cyclicComponents',
    'unrollInstances',
    'paths',
    'overrideProblem',
    'stateAttrs',
    'triggerTargets',
    'linkProps',
    'mailParts',
    'toElements',
    'compileStyles',
    'urlOk',
    'isObj',
    'add',
    'setText',
    'nextIds',
    'paged',
    'canonicalJson',
    'sha256',
    'hiddenBy',
    'OPERATIONS',
    'OP_NAMES',
    'diffAll',
    'why',
    'lostRequired',
    'MAX_OPS',
    'measureNodes',
    'outlineOf',
    'WIDTH_OF',
  ])
    assert.equal(n in core, false, n)
})

test('the entry compiles a site made only from what it exports', () => {
  const look = {
    id: 'plain',
    name: 'Plain',
    family: 'Minimal' as const,
    brand: '#2255aa',
    ink: '#111111',
    bg: '#ffffff',
    headingFont: 'sys:serif' as const,
    bodyFont: 'sys:sans' as const,
    corners: 4,
    dark: 'auto' as const,
  }
  const doc = core.emptySite('Ada', look)
  const r = core.compilePage(doc, 'home', { registry: core.createRegistry() })
  assert.ok(r.ok)
  assert.deepEqual(r.problems, [])
})

test('the stage 1 names remove, move, insert and insertBlock are still the stage 1 functions', () => {
  assert.equal(core.insertBlock.length, 4)
  assert.equal(core.remove.length, 2)
  assert.equal(core.insert.length, 4)
  assert.equal(core.move.length, 5)
  // and they still take a tree and give a tree, not an operation result
  const leaf = (id: string) => ({ id, kind: 'box', name: id, slot: {} })
  const root = { ...leaf('r'), children: [leaf('a'), leaf('b')] } as never
  const ids = (n: { children?: { id: string }[] }) =>
    (n.children ?? []).map(c => c.id)
  const moved = core.move(root, 'b', 'r', 0)
  assert.deepEqual(ids(moved), ['b', 'a'])
  const inserted = core.insert(root, 'r', 1, leaf('x') as never)
  assert.deepEqual(ids(inserted), ['a', 'x', 'b'])
  const removed = core.remove(root, 'a')
  assert.deepEqual(ids(removed), ['b'])
  for (const t of [moved, inserted, removed]) assert.equal('ok' in t, false)
  assert.deepEqual(ids(root), ['a', 'b'])
})

test('LAYER_NAMES is frozen, so a caller cannot change the layers core reads', () => {
  assert.ok(Object.isFrozen(core.LAYER_NAMES))
  assert.equal(core.LAYER_NAMES[0], 'base')
  assert.ok(Object.isFrozen(core.DARK_STATE_STYLES))
  assert.ok(core.DARK_STATE_STYLES.includes('bg'))
  assert.ok(!core.DARK_STATE_STYLES.includes('scale'))
  assert.ok(Object.isFrozen(core.BAND_REFUSED))
  assert.deepEqual([...core.BAND_REFUSED], ['z', 'clampLines'])
  assert.ok(Object.isFrozen(core.DISABLED_STYLES))
  assert.ok(core.DISABLED_STYLES.includes('opacity'))
  assert.ok(!core.DISABLED_STYLES.includes('scale'))
  assert.ok(Object.isFrozen(core.STROKE_CAPS))
  assert.deepEqual([...core.STROKE_CAPS], ['butt', 'round', 'square'])
  assert.ok(Object.isFrozen(core.STROKE_JOINS))
  assert.deepEqual([...core.STROKE_JOINS], ['miter', 'round', 'bevel'])
  assert.ok(Object.isFrozen(core.STROKE_VECTOR_EFFECTS))
  assert.deepEqual(
    [...core.STROKE_VECTOR_EFFECTS],
    ['none', 'non-scaling-stroke'],
  )
})
