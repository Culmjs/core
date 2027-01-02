import {
  registry as trainsReg,
  trains,
  said,
  sheet,
  details,
  item,
} from '../../../core/__tests__/rowsKit.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  API_VERSION,
  createRegistry,
  defaultSiteStyles,
  emptySite,
  insertBlock,
  LOOK_FAMILIES,
  validateSite,
} from '@culmjs/core'
import type { Node, Plugin, Registry } from '@culmjs/core'
import { Ajv2020 } from 'ajv/dist/2020.js'
import type { ErrorObject } from 'ajv/dist/2020.js'
import { copyFixture } from '../fixtures.ts'
import { openProject } from '../../src/folder/project.ts'
import { parseFile } from '../../src/folder/jsonc.ts'
import { authoringSchema } from '../../src/schema/authoring.ts'
import { FIXTURES } from '../../../core/__tests__/compile/fixtures.ts'
import {
  BAND_REFUSED,
  DARK_STATE_STYLES,
  DISABLED_STYLES,
} from '../../../core/src/document/kinds.ts'
import { SCHEMES } from '../../../core/src/document/listTools.ts'
import { LOOK_VOCAB } from '../../../core/src/style/look.ts'
import { MARKERS } from '../../../core/src/validate/data.ts'
import {
  geometryBad,
  NODE_KEYS,
  RUN_KEYS,
  RUN_STYLE,
} from '../../../core/src/validate/tree.ts'
import {
  LABEL_KEYS,
  LANGUAGE_KEYS,
  LOOK_KEYS,
  PAGE_KEYS,
  TOP_KEYS,
} from '../../../core/src/validate/validate.ts'
import { EVENTS } from '../../../core/src/validate/states.ts'
import { sampleBlocks } from '../fixtures/sample-blocks.ts'
import { LOOK } from '../../../core/__tests__/kit.ts'

// compiling the schema takes seconds, and most tests ask for the same one
const compiled = new Map<string, ReturnType<Ajv2020['compile']>>()
const check = (registry: Registry) => {
  const schema = authoringSchema(registry)
  const key = JSON.stringify(schema)
  const validate =
    compiled.get(key) ?? new Ajv2020({ allErrors: true }).compile(schema)
  compiled.set(key, validate)
  return (value: unknown): { ok: boolean; errors: ErrorObject[] } => ({
    ok: validate(value) as boolean,
    errors: [...(validate.errors ?? [])],
  })
}

const sample = async () => {
  const dir = await copyFixture('site-basic')
  return { dir, project: await openProject(dir) }
}

test('every file of site-basic passes', async () => {
  const { project } = await sample()
  const ok = check(project.registry)
  const files = project.loaded.files
  assert.ok(files.length >= 8)
  for (const f of files) {
    const r = ok(parseFile(f.text).value)
    assert.ok(r.ok, `${f.path}: ${JSON.stringify(r.errors)}`)
  }
})

test('every valid document fixture of core tests, written out as a page file, passes', () => {
  assert.ok(FIXTURES.length > 5)
  for (const [name, doc, options] of FIXTURES) {
    const ok = check(options.registry ?? createRegistry())
    for (const p of doc.pages) {
      const r = ok(p)
      assert.ok(r.ok, `${name} page ${p.id}: ${JSON.stringify(r.errors)}`)
    }
    const chrome = ok({
      name: doc.name,
      look: doc.look,
      ...(doc.styles ? { styles: doc.styles } : {}),
      header: doc.header,
      footer: doc.footer,
    })
    assert.ok(chrome.ok, `${name} chrome: ${JSON.stringify(chrome.errors)}`)
    for (const c of doc.components) {
      const r = ok({ id: c.id, name: c.name, settings: c.props, root: c.root })
      assert.ok(r.ok, `${name} piece ${c.id}: ${JSON.stringify(r.errors)}`)
    }
  }
})

test("a language's labels are in the schema: the ten known words pass, an unknown, non-text, empty or over-long one fails", () => {
  const ok = check(createRegistry())
  const site = (labels: unknown) => ({
    name: 'S',
    languages: [{ code: 'ar', dir: 'rtl', labels }],
  })
  assert.ok(
    ok(
      site({
        siteMenu: 'قائمة الموقع',
        footerMenu: 'قائمة التذييل',
        menu: 'القائمة',
        languages: 'اللغات',
        breadcrumb: 'مسار التنقل',
        skip: 'انتقل إلى المحتوى',
        consent: 'ملفات تعريف الارتباط',
        consentText: 'يستخدم هذا الموقع ملفات من:',
        accept: 'أقبل',
        decline: 'أرفض',
      }),
    ).ok,
  )
  assert.equal(ok(site({ x: 'y' })).ok, false)
  assert.equal(ok(site({ siteMenu: 3 })).ok, false)
  assert.equal(ok(site({ siteMenu: '' })).ok, false)
  assert.equal(ok(site({ siteMenu: 'x'.repeat(61) })).ok, false)
  assert.equal(ok(site({ siteMenu: 'x'.repeat(60) })).ok, true)
  assert.equal(ok(site({ consentText: 'x'.repeat(200) })).ok, true)
  assert.equal(ok(site({ consentText: 'x'.repeat(201) })).ok, false)
  assert.equal(ok(site({ accept: 'x'.repeat(61) })).ok, false)
})

test('a misspelt kind fails and the error lists the kinds', async () => {
  const { project } = await sample()
  const r = check(project.registry)({
    id: 'p',
    title: 'P',
    slug: '/p',
    root: { kind: 'colunm', children: [] },
  })
  assert.equal(r.ok, false)
  const e = r.errors.find(
    x => x.keyword === 'enum' && x.instancePath === '/root/kind',
  )
  assert.ok(e, JSON.stringify(r.errors))
  const allowed = (e.params as { allowedValues: string[] }).allowedValues
  for (const k of ['column', 'row', 'text', 'button'])
    assert.ok(allowed.includes(k), k)
})

test('a misspelt setting on a short form fails', async () => {
  const { project } = await sample()
  const ok = check(project.registry)
  const page = (child: unknown) => ({
    id: 'p',
    title: 'P',
    slug: '/p',
    root: { kind: 'column', children: [child] },
  })
  assert.ok(ok(page({ block: 'hero', title: 'Hi', titleSize: 40 })).ok)
  const r = ok(page({ block: 'hero', titel: 'Hi' }))
  assert.equal(r.ok, false)
  assert.ok(
    r.errors.some(
      x =>
        x.keyword === 'additionalProperties' &&
        (x.params as { additionalProperty: string }).additionalProperty ===
          'titel',
    ),
    JSON.stringify(r.errors),
  )
  assert.equal(ok(page({ block: 'hero', titleSize: 'big' })).ok, false)
  assert.equal(ok(page({ block: 'nope' })).ok, false)
})

test('a page id must be 1-20 lowercase letters or digits', async () => {
  const { project } = await sample()
  const ok = check(project.registry)
  const page = (id: string) => ({
    id,
    title: 'P',
    slug: '/p',
    root: { kind: 'column' },
  })
  assert.ok(ok(page('about2')).ok)
  for (const id of ['About', 'a b', '', 'a'.repeat(21)])
    assert.equal(ok(page(id)).ok, false, id)
})

test('a comment-only difference does not matter: the schema is applied to the parsed value', async () => {
  const { project } = await sample()
  const ok = check(project.registry)
  const plain = '{"id":"p","title":"P","slug":"/p","root":{"kind":"column"}}'
  const noisy = `// a page\n{\n "id": "p", /* the id */ "title": "P",\n "slug": "/p",\n "root": { "kind": "column", }, // end\n}`
  assert.deepEqual(parseFile(noisy).value, parseFile(plain).value)
  assert.ok(ok(parseFile(plain).value).ok)
  assert.ok(ok(parseFile(noisy).value).ok)
})

test('the schema changes when a block is registered', () => {
  const plugin: Plugin = {
    name: 'extra',
    version: 1,
    api: [API_VERSION],
    runs: ['load', 'edit', 'build'],
    trust: 'declarative',
    blocks: [
      {
        id: 'banner',
        version: 1,
        name: 'Banner',
        category: 'content',
        looks: [
          {
            id: 'plain',
            name: 'Plain',
            tree: { id: 'root', kind: 'column', name: 'Banner', slot: {} },
          },
        ],
        settings: [],
      },
    ],
  }
  const before = createRegistry()
  const after = createRegistry()
  after.use(plugin)
  const page = {
    id: 'p',
    title: 'P',
    slug: '/p',
    root: { kind: 'column', children: [{ block: 'banner' }] },
  }
  assert.notDeepEqual(authoringSchema(before), authoringSchema(after))
  assert.equal(check(before)(page).ok, false)
  assert.ok(check(after)(page).ok)
})

test('piece and use may carry id and name; a block file and a data file pass', () => {
  const ok = check(createRegistry())
  assert.ok(
    ok({
      id: 'visit',
      name: 'Visit card',
      settings: [{ key: 'note', label: 'Note', type: 'text', part: 'line' }],
      root: { kind: 'box' },
    }).ok,
  )
  assert.ok(
    ok({
      id: 'p',
      title: 'P',
      slug: '/p',
      root: {
        kind: 'column',
        children: [
          { use: '../pieces/v.json', id: 'u', name: 'Card', note: 'x' },
        ],
      },
    }).ok,
  )
  assert.ok(
    ok({
      fields: { name: 'text', rows: { rows: { a: 'number' } } },
      rows: [{ name: 'a' }],
    }).ok,
  )
  assert.equal(ok({ fields: { name: 'texte' } }).ok, false)
})

test('a use may set a piece setting called name to any value, and a non-text look is not refused', async () => {
  const { project } = await sample()
  const ok = check(project.registry)
  const page = (child: unknown) => ({
    id: 'p',
    title: 'P',
    slug: '/p',
    root: { kind: 'column', children: [child] },
  })
  assert.ok(ok(page({ use: '../pieces/v.json', name: 20 })).ok)
  assert.ok(ok(page({ use: '../pieces/v.json', name: 'Card' })).ok)
  assert.ok(ok(page({ block: 'hero', look: 5 })).ok)
  assert.equal(ok(page({ block: 'hero', look: 'nope' })).ok, false)
})

test('authoringSchema never throws for a block whose settings or options are malformed', () => {
  const r = createRegistry()
  r.use({
    name: 'odd',
    version: 1,
    api: [API_VERSION],
    runs: ['load'],
    trust: 'declarative',
    blocks: [
      {
        id: 'odd',
        version: 1,
        name: 'Odd',
        category: 'c',
        looks: [
          {
            id: 'a',
            name: 'A',
            tree: { id: 'r', kind: 'box', name: 'B', slot: {} },
          },
        ],
        settings: [
          null,
          1,
          { label: 'no key', type: 'text' },
          { key: 'pick', label: 'P', type: 'select', options: [null] },
          { key: 'pick2', label: 'P', type: 'select' },
        ],
      },
    ] as never,
  } as Plugin)
  assert.doesNotThrow(() => authoringSchema(r))
})

test('culm.json has a shape: plugins is a list of names, out a string', () => {
  const ok = check(createRegistry())
  assert.ok(ok({ plugins: ['a', '@b/c'], out: 'dist' }).ok)
  assert.ok(ok({}).ok)
  assert.ok(!ok({ plugins: [1] }).ok)
  assert.ok(!ok({ plugins: 'a' }).ok)
  assert.ok(!ok({ out: 1 }).ok)
})

test('GPU descriptor, references, capability and attachment have separate schema shapes', () => {
  const valid = check(createRegistry())
  const d = {
    name: 'mist',
    settings: { tint: { type: 'color', default: '#abcdef' } },
    sourceFile: 'mist.frag',
  }
  const motion = {
    trigger: 'enter-view',
    gpu: 'mist',
    settings: { tint: '#123456' },
  }
  for (const value of [
    d,
    { customEffects: ['effects/mist.json'] },
    { features: { gpu: true } },
    { root: { kind: 'box', motion } },
  ])
    assert.ok(valid(value).ok)
  for (const value of [
    { ...d, wasm: {} },
    { ...d, sourceFile: '../mist.frag' },
    { customEffects: ['mist.frag'] },
    { features: { approvedWasmPlugins: [] } },
    { root: { kind: 'box', motion: { ...motion, steps: [] } } },
  ])
    assert.equal(valid(value).ok, false)
})

test('declared tools: agents has one shape in site.json and another in culm.json; tool and acts on a node', () => {
  const ok = check(createRegistry())
  const tool = { name: 'save', description: 'Saves.', confirm: 'visitor' }
  for (const value of [
    { name: 'S', agents: { tools: true } },
    { agents: { mayTurnToolsOn: true } },
    { agents: {} },
    { root: { kind: 'form', tool } },
    { root: { kind: 'island', acts: ['add'] } },
    {
      root: {
        kind: 'list',
        tool: { name: 'read', description: 'Reads.', returns: 'text' },
      },
    },
  ])
    assert.ok(ok(value).ok, JSON.stringify(value))
  for (const value of [
    // neither shape, so the culm.json branch does not hide a broken site file
    { name: 'S', agents: { tools: false } },
    { name: 'S', agents: { tools: true }, header: 1 },
    { name: 'S', agents: {} },
    { name: 'S', agents: { tool: true } },
    { agents: { mayTurnToolsOn: 'yes' } },
    { agents: { tools: true, mayTurnToolsOn: true } },
    { root: { kind: 'form', tool: { name: 'save' } } },
    { root: { kind: 'form', tool: { ...tool, confirm: 'agent' } } },
    { root: { kind: 'form', tool: { ...tool, extra: 1 } } },
    { root: { kind: 'list', tool: { ...tool, returns: 'html' } } },
    { root: { kind: 'island', acts: [1] } },
  ])
    assert.equal(ok(value).ok, false, JSON.stringify(value))
})

test("the schema holds a tool name to core's grammar", () => {
  const ok = check(createRegistry())
  const named = (name: string) =>
    ok({ root: { kind: 'form', tool: { name, description: 'Saves.' } } }).ok
  for (const name of ['a', 'a'.repeat(128), 'a_b-c.d'])
    assert.equal(named(name), true, name)
  for (const name of ['', 'a'.repeat(129), 'a b', 'é', 'a\n'])
    assert.equal(named(name), false, JSON.stringify(name))
})

test('culm.json with only limits, host, images, packages, favicon, forms, analytics or head is validated as culm.json, not rejected or masked by site', () => {
  const ok = check(createRegistry())
  for (const valid of [
    { limits: { css: 32000 } },
    { limits: { css: false } },
    { limits: { depth: 18, appScripts: 24000 } },
    { host: 'cloudflare' },
    { images: { provider: 'openai', model: 'gpt-image-1' } },
    { packages: { shop: { trusted: true, sources: { items: 'catalog' } } } },
    { favicon: 'assets/favicon.ico' },
    { favicon: 'assets/brand/mark.svg' },
    { forms: { Contact: 'https://forms.example/a' } },
    { forms: { 'Sign in': { to: '/sign-in', passwords: true } } },
    { analytics: { plausible: { domain: 'example.com' } } },
    {
      analytics: {
        umami: { website: '123e4567-e89b-42d3-a456-426614174000', path: '/a' },
        vendors: { ga4: 'G-ABCD1234', metaPixel: '123456' },
        widenPolicy: true,
        consent: 'none',
      },
    },
    { head: [{ meta: { name: 'google-site-verification', content: 'abc' } }] },
  ])
    assert.ok(ok(valid).ok, JSON.stringify(valid))
  for (const invalid of [
    { limits: { css: 0 } },
    { limits: { css: true } },
    { limits: { html: 100 } },
    { limits: { depth: 40 } },
    { limits: { depth: 11 } },
    { limits: { appScripts: 50000 } },
    { limits: { appScripts: 11999 } },
    { limits: { depth: 12.5 } },
    { host: 'not-a-host' },
    { images: { provider: 'not-a-provider' } },
    { packages: { shop: { trusted: false } } },
    { favicon: '/assets/favicon.ico' },
    { favicon: 'https://example.com/favicon.ico' },
    { favicon: 'assets/favicon.gif' },
    { favicon: 'assets/../favicon.ico' },
    { favicon: 'assets/./favicon.ico' },
    { favicon: 'assets//favicon.ico' },
    { favicon: 'assets/sub\\favicon.ico' },
    { favicon: 'assets/bad\n.ico' },
    { favicon: 5 },
    { forms: { Contact: '//forms.example/a' } },
    { forms: { Contact: { passwords: true } } },
    { analytics: { gtag: {} } },
    { analytics: { plausible: {} } },
    { analytics: { plausible: { domain: 'a.com', site: 'x' } } },
    {
      analytics: {
        umami: {
          website: '123e4567-e89b-42d3-a456-426614174000',
          path: '/' + 'a'.repeat(64),
        },
      },
    },
    { analytics: { vendors: { ga4: 'UA-1-1' } } },
    { analytics: { vendors: { hotjar: 'x' } } },
    { analytics: { consent: 'yes' } },
    { head: [{ link: { rel: 'canonical' } }] },
    { head: [{ meta: { name: 'a' } }] },
    { head: [{ meta: { name: 'viewport', content: 'width=device-width' } }] },
    { head: [{ meta: { name: 'VIEWPORT', content: 'width=device-width' } }] },
    { head: [{ meta: { name: '', content: 'abc' } }] },
    { head: [{ meta: { name: 'bad name', content: 'abc' } }] },
    { head: [{ meta: { name: 'a'.repeat(101), content: 'abc' } }] },
    { head: [{ meta: { name: 'google-site-verification', content: '' } }] },
    {
      head: [
        {
          meta: { name: 'google-site-verification', content: 'a'.repeat(501) },
        },
      ],
    },
    {
      head: [
        { meta: { name: 'google-site-verification', content: 'line1\nline2' } },
      ],
    },
    { head: {} },
  ])
    assert.equal(ok(invalid).ok, false, JSON.stringify(invalid))
})

test('live.load.every enforces upper bound and image link prop passes schema', () => {
  const ok = check(createRegistry())
  assert.ok(
    ok({
      root: {
        kind: 'column',
        live: { source: 'items', load: { every: 60 } },
        children: [
          {
            kind: 'image',
            props: { src: 'hero.png', alt: 'Hero', link: { page: '/about' } },
          },
        ],
      },
    }).ok,
  )
  assert.equal(
    ok({
      root: {
        kind: 'column',
        live: { source: 'items', load: { every: 86401 } },
      },
    }).ok,
    false,
  )
})

test('a data-bound block that validation accepts passes, inserted as a page', () => {
  const registry = createRegistry()
  registry.use(sampleBlocks)
  const ok = check(registry)
  for (const b of sampleBlocks.blocks!)
    for (const l of b.looks) {
      const made = insertBlock(registry, b.id, l.id, 'abc')
      assert.ok(made.ok, l.id)
      const doc = emptySite('S', LOOK)
      doc.pages[0]!.root.children = [made.root]
      assert.deepEqual(validateSite(doc, registry), [], l.id)
      const r = ok(doc.pages[0])
      assert.ok(r.ok, `${l.id}: ${JSON.stringify(r.errors)}`)
    }
})

const page = (node: object) => ({
  id: 'p',
  title: 'P',
  slug: '/p',
  root: node,
})
const node = (more: object) => page({ kind: 'column', ...more })

test('a chart takes min, max, dir, format and a phone view in the authoring schema, and a wrong one fails', () => {
  const ok = check(createRegistry())
  const chart = (more: object) =>
    ok(
      page({
        kind: 'shape',
        props: {
          label: 'Sales',
          geometry: {
            type: 'chart',
            chart: 'line',
            series: [{ values: [1, 2] }],
            ...more,
          },
        },
      }),
    )
  for (const good of [
    { min: -1.5, max: 4 },
    { dir: 'ltr' },
    { dir: 'rtl' },
    { format: { currency: 'GBP' } },
    { format: { unit: ' °C' } },
    { format: { currency: 'GBP', unit: '/kg' } },
    { phone: { view: [360, 240] } },
  ])
    assert.ok(chart(good).ok, JSON.stringify(good))
  for (const [wrong, path] of [
    [{ min: '0' }, 'min'],
    [{ max: null }, 'max'],
    [{ dir: 'left' }, 'dir'],
    [{ format: {} }, 'format'],
    [{ format: { currency: 'gbp' } }, 'format'],
    [{ format: { currency: 'EURO' } }, 'format'],
    [{ format: { unit: '' } }, 'format'],
    [{ format: { unit: 'thirteen chars' } }, 'format'],
    [{ format: { decimals: 2 } }, 'format'],
    [{ phone: { view: [360] } }, 'phone'],
    [{ phone: { width: 360 } }, 'phone'],
  ] as const) {
    const r = chart(wrong)
    assert.ok(!r.ok, JSON.stringify(wrong))
    assert.match(JSON.stringify(r), new RegExp(path), JSON.stringify(wrong))
  }
})

test('outline is a style of a button, an icon and a field, in its forms, in the focus layers', () => {
  const ok = check(createRegistry())
  const ring = { shadow: { x: 0, y: 0, blur: 0, spread: 3, color: 'brand' } }
  const forms = [
    { color: 'brand', width: 2, offset: -2 },
    { color: 'brand' },
    { color: 'brand', offset: 2 },
    'none',
  ]
  for (const kind of ['button', 'icon', 'field'])
    for (const layer of ['focus', 'darkFocus'])
      for (const outline of forms)
        assert.ok(
          ok(page({ kind, style: { [layer]: { outline, ...ring } } })).ok,
          `${kind} ${layer} ${JSON.stringify(outline)}`,
        )
})

test('a row, a column and a box take a link, and with it the focus layers and the outline', () => {
  const ok = check(createRegistry())
  const link = { url: 'https://x.org/' }
  const style = {
    focus: { outline: { color: 'brand', width: 2 } },
    darkFocus: { outline: 'none' },
  }
  for (const kind of ['row', 'column', 'box'])
    assert.ok(ok(page({ kind, props: { link }, style })).ok, kind)
  const props = (kind: string) =>
    (
      authoringSchema(createRegistry()) as {
        $defs: Record<string, { properties: { props: { properties: object } } }>
      }
    ).$defs[`kind.${kind}`]!.properties.props.properties
  for (const kind of ['row', 'column', 'box'])
    assert.ok('link' in props(kind), kind)
  for (const kind of ['grid', 'list', 'free', 'text'])
    assert.ok(!('link' in props(kind)), kind)
})

test('a row, a column, a box and a list take keys: "arrows" in the authoring schema, and no other kind does', () => {
  const ok = check(createRegistry())
  for (const kind of ['row', 'column', 'box', 'list'])
    assert.ok(ok(page({ kind, props: { keys: 'arrows' } })).ok, kind)
  assert.ok(!ok(page({ kind: 'column', props: { keys: 'wasd' } })).ok)
  const props = (kind: string) =>
    (
      authoringSchema(createRegistry()) as {
        $defs: Record<
          string,
          {
            properties: {
              props: {
                properties: Record<string, { enum?: string[] }>
              }
            }
          }
        >
      }
    ).$defs[`kind.${kind}`]!.properties.props.properties
  for (const kind of ['row', 'column', 'box', 'list'])
    assert.deepEqual(props(kind).keys?.enum, ['arrows'], kind)
  for (const kind of ['grid', 'free', 'text', 'button'])
    assert.ok(!('keys' in props(kind)), kind)
})

test('a button takes openOn: "hover" in the authoring schema, and no other value', () => {
  const ok = check(createRegistry())
  const opener = (openOn: string) =>
    page({
      kind: 'button',
      props: { label: 'x', opens: 'lay', command: 'toggle-popover', openOn },
    })
  assert.ok(ok(opener('hover')).ok)
  assert.ok(!ok(opener('focus')).ok)
})

test('a details takes a summaryIcon, a summary decl, a markerColor and the focus layers in the authoring schema, and the dark state layers take its markerColor but not its summary', () => {
  const ok = check(createRegistry())
  const ring = { shadow: { x: 0, y: 0, blur: 0, spread: 3, color: 'brand' } }
  const details = (style: object, props: object = {}) =>
    page({
      kind: 'details',
      props: { summary: 'Q', ...props },
      style,
      children: [],
    })
  const good = details(
    {
      base: { summary: { padding: [16, 0, 16, 0], radius: 6 } },
      hover: { summary: { underline: true }, markerColor: 'ink' },
      focus: { outline: 'none', summary: { shadow: ring.shadow } },
      open: { summary: { color: 'ink' } },
      darkHover: { markerColor: 'ink' },
      darkFocus: { outline: 'none', markerColor: 'brand' },
    },
    {
      marker: 'chevron',
      summaryIcon: { name: 'chevron-down', size: 16, turn: true },
    },
  )
  const r = ok(good)
  assert.ok(r.ok, JSON.stringify(!r.ok && r.errors))
  for (const bad of [
    { base: { summary: {} } },
    { base: { summary: { width: 4 } } },
    { base: { summary: { bg: 'red' } } },
    { base: { markerColor: 'red' } },
    { darkFocus: { summary: { bg: 'ink' } } },
    { darkHover: { summary: { bg: 'ink' } } },
  ])
    assert.equal(ok(details(bad)).ok, false, JSON.stringify(bad))
  // the decl is offered to a details alone
  const schema = authoringSchema(createRegistry()) as {
    $defs: Record<string, { properties: Record<string, unknown> }>
  }
  for (const key of ['summary', 'markerColor']) {
    assert.ok(key in schema.$defs['decl.details']!.properties, key)
    assert.ok(!(key in schema.$defs['decl.box']!.properties), key)
  }
  const style = schema.$defs['kind.details']!.properties.style as {
    properties: object
  }
  assert.ok('focus' in style.properties)
})

test('a button takes an iconSize of 4 to 128 px in the authoring schema, and no other kind offers it', () => {
  const ok = check(createRegistry())
  const button = (style: object) =>
    page({ kind: 'button', props: { label: 'Go', icon: 'star' }, style })
  for (const good of [
    { base: { iconSize: 16 } },
    {
      base: { iconSize: 16 },
      hover: { iconSize: 20 },
      phone: { iconSize: 12 },
    },
  ])
    assert.ok(ok(button(good)).ok, JSON.stringify(good))
  for (const bad of [3, 129, '16', null, {}])
    assert.ok(
      ok(button({ base: { iconSize: bad } })).errors.some(
        e => e.instancePath === '/root/style/base/iconSize',
      ),
      JSON.stringify(bad),
    )
  const schema = authoringSchema(createRegistry()) as {
    $defs: Record<string, { properties: Record<string, unknown> }>
  }
  assert.ok('iconSize' in schema.$defs['decl.button']!.properties)
  for (const kind of ['box', 'text', 'icon', 'field'])
    assert.ok(!('iconSize' in schema.$defs[`decl.${kind}`]!.properties), kind)
})

test('darkHover is a style layer of every kind and darkFocus of the kinds that take focus, and each takes paint only', () => {
  const schema = authoringSchema(createRegistry()) as {
    $defs: Record<string, { properties: { style: { properties: object } } }>
  }
  const layers = (kind: string) =>
    Object.keys(schema.$defs[`kind.${kind}`]!.properties.style.properties)
  for (const kind of ['box', 'text', 'button', 'icon', 'field'])
    assert.ok(layers(kind).includes('darkHover'), kind)
  for (const kind of ['button', 'icon', 'field'])
    assert.ok(layers(kind).includes('darkFocus'), kind)
  for (const kind of ['box', 'text', 'image', 'menu'])
    assert.ok(!layers(kind).includes('darkFocus'), kind)
  const ok = check(createRegistry())
  const ring = { shadow: { x: 0, y: 0, blur: 0, spread: 3, color: 'brand' } }
  assert.ok(
    ok(page({ kind: 'button', style: { darkHover: ring, darkFocus: ring } }))
      .ok,
  )
  for (const layer of ['darkHover', 'darkFocus']) {
    assert.ok(
      ok(page({ kind: 'button', style: { [layer]: { bg: 7 } } })).errors.some(
        e => e.instancePath === `/root/style/${layer}/bg`,
      ),
      layer,
    )
    // paint only: a key outside the allowlist fails at its path, and the definition names the allowlist's keys and no others
    assert.ok(
      ok(
        page({ kind: 'button', style: { [layer]: { scale: 1.1 } } }),
      ).errors.some(e => e.instancePath === `/root/style/${layer}`),
      layer,
    )
    const def = schema.$defs[`decl.button.${layer}`] as unknown as {
      properties: object
      additionalProperties: boolean
    }
    assert.equal(def.additionalProperties, false)
    for (const k of Object.keys(def.properties))
      assert.ok(
        [...DARK_STATE_STYLES, 'outline'].includes(k as never),
        `${layer} ${k}`,
      )
    assert.ok('bg' in def.properties && 'color' in def.properties)
    assert.ok(!('opacity' in def.properties) && !('scale' in def.properties))
  }
  assert.ok(
    'outline' in
      (
        schema.$defs['decl.button.darkFocus'] as unknown as {
          properties: object
        }
      ).properties,
  )
  assert.ok(
    !(
      'outline' in
      (
        schema.$defs['decl.button.darkHover'] as unknown as {
          properties: object
        }
      ).properties
    ),
  )
})

test('focusWithin is a style layer of every container and of no leaf, and takes paint only', () => {
  const schema = authoringSchema(createRegistry()) as {
    $defs: Record<string, { properties: { style: { properties: object } } }>
  }
  const layers = (kind: string) =>
    Object.keys(schema.$defs[`kind.${kind}`]!.properties.style.properties)
  for (const kind of [
    'box',
    'row',
    'column',
    'grid',
    'list',
    'form',
    'details',
  ])
    assert.ok(layers(kind).includes('focusWithin'), kind)
  for (const kind of ['text', 'image', 'button', 'icon', 'field', 'menu'])
    assert.ok(!layers(kind).includes('focusWithin'), kind)
  const ok = check(createRegistry())
  const ring = { shadow: { x: 0, y: 0, blur: 0, spread: 3, color: 'brand' } }
  assert.ok(ok(page({ kind: 'box', style: { focusWithin: ring } })).ok)
  assert.ok(
    ok(page({ kind: 'box', style: { focusWithin: { bg: 7 } } })).errors.some(
      e => e.instancePath === '/root/style/focusWithin/bg',
    ),
  )
  // paint only: a key outside the allowlist fails at the layer, and the definition names the allowlist's keys and no others
  assert.ok(
    ok(
      page({ kind: 'box', style: { focusWithin: { scale: 1.1 } } }),
    ).errors.some(e => e.instancePath === '/root/style/focusWithin'),
  )
  const def = schema.$defs['decl.box.focusWithin'] as unknown as {
    properties: object
    additionalProperties: boolean
  }
  assert.equal(def.additionalProperties, false)
  for (const k of Object.keys(def.properties))
    assert.ok(DARK_STATE_STYLES.includes(k as never), k)
  assert.ok('shadow' in def.properties && 'borderColor' in def.properties)
  assert.ok(!('outline' in def.properties) && !('opacity' in def.properties))
  assert.ok(!('decl.button.focusWithin' in schema.$defs))
})

test('queryWidth, atWidth and has are in the schema of the kinds that take them, with their limits, and a bad entry fails at its path', () => {
  const schema = authoringSchema(createRegistry()) as {
    $defs: Record<string, { properties: { style: { properties: object } } }>
  }
  const keys = (kind: string) =>
    Object.keys(schema.$defs[`kind.${kind}`]!.properties.style.properties)
  for (const kind of [
    'box',
    'row',
    'column',
    'grid',
    'form',
    'text',
    'button',
  ]) {
    assert.ok(keys(kind).includes('atWidth'), kind)
    assert.ok(keys(kind).includes('has'), kind)
  }
  const base = (kind: string) =>
    Object.keys(
      (
        schema.$defs[`decl.${kind}`] as unknown as {
          properties: Record<string, unknown>
        }
      ).properties,
    )
  for (const kind of ['box', 'row', 'column', 'grid', 'form'])
    assert.ok(base(kind).includes('queryWidth'), kind)
  for (const kind of ['text', 'button', 'image'])
    assert.ok(!base(kind).includes('queryWidth'), kind)
  const ok = check(createRegistry())
  const q = { kind: 'box', style: { base: { queryWidth: true } } }
  assert.ok(ok(page(q)).ok)
  assert.ok(
    ok(
      page({ kind: 'box', style: { base: { queryWidth: false } } }),
    ).errors.some(e => e.instancePath === '/root/style/base/queryWidth'),
  )
  const at = (list: unknown) =>
    ok(page({ kind: 'box', style: { atWidth: list } }))
  assert.ok(at([{ min: 448, decl: { padding: 4, clampLines: 2 } }]).ok)
  // the validator refuses z in an atWidth entry and takes it in has and when
  assert.ok(!at([{ min: 448, decl: { z: 2 } }]).ok)
  for (const style of [
    { has: [{ child: 'text', decl: { z: 2 } }] },
    { when: [{ state: 's', is: 'on', decl: { z: 2 } }] },
  ])
    assert.ok(ok(page({ kind: 'box', style })).ok, JSON.stringify(style))
  assert.ok(
    at([{ min: 119 }]).errors.some(
      e => e.instancePath === '/root/style/atWidth/0/min',
    ),
  )
  assert.ok(
    at([{ min: 2001 }]).errors.some(
      e => e.instancePath === '/root/style/atWidth/0/min',
    ),
  )
  assert.ok(
    at([{ min: 448.5 }]).errors.some(
      e => e.instancePath === '/root/style/atWidth/0/min',
    ),
  )
  // an entry's own layers, its darkHover paint only
  const entry = (part: object) =>
    ok(
      page({
        kind: 'box',
        style: { when: [{ state: 's', is: 'on', decl: {}, ...part }] },
      }),
    )
  assert.ok(
    entry({
      hover: { padding: 4 },
      dark: { bg: 'ink' },
      darkHover: { bg: 'bg' },
    }).ok,
  )
  assert.ok(
    entry({ dark: { padding: 'x' } }).errors.some(
      e => e.instancePath === '/root/style/when/0/dark/padding',
    ),
  )
  assert.ok(!entry({ darkHover: { padding: 4 } }).ok)
  const five = Array(5).fill({ min: 300, decl: {} })
  assert.ok(at(five).errors.some(e => e.instancePath === '/root/style/atWidth'))
  assert.ok(
    at([{ min: 300, decl: { padding: 'x' } }]).errors.some(
      e => e.instancePath === '/root/style/atWidth/0/decl/padding',
    ),
  )
  const has = (list: unknown) => ok(page({ kind: 'box', style: { has: list } }))
  assert.ok(has([{ before: 'row', decl: { padding: [4, 12, 4, 8] } }]).ok)
  assert.ok(
    has([{ child: 5, decl: {} }]).errors.some(
      e => e.instancePath === '/root/style/has/0/child',
    ),
  )
  assert.ok(
    has(Array(9).fill({ child: 'text', decl: {} })).errors.some(
      e => e.instancePath === '/root/style/has',
    ),
  )
})

test('a button takes type button or submit, the one that lets a close button press its form', () => {
  const schema = authoringSchema(createRegistry()) as {
    $defs: Record<
      string,
      { properties: { props: { properties: Record<string, unknown> } } }
    >
  }
  assert.deepEqual(
    schema.$defs['kind.button']!.properties.props.properties.type,
    { enum: ['button', 'submit'] },
  )
})

test('a field takes disabled, checked and value, and it, a text, a block and a button take disabled with a layer of paint and opacity only', () => {
  const schema = authoringSchema(createRegistry()) as {
    $defs: Record<
      string,
      {
        properties: Record<string, unknown> & {
          props?: { properties: Record<string, unknown> }
          style?: { properties: Record<string, unknown> }
        }
        additionalProperties?: boolean
      }
    >
  }
  const field = schema.$defs['kind.field']!.properties
  assert.deepEqual(field.props!.properties.disabled, { type: 'boolean' })
  assert.deepEqual(field.props!.properties.checked, { type: 'boolean' })
  // a radio or a select starts on a text, a range on a number, or on one for each handle
  assert.deepEqual(field.props!.properties.value, {
    anyOf: [
      { type: 'number' },
      { type: 'string' },
      { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 10 },
    ],
  })
  assert.ok('disabled' in field.style!.properties)
  const kindOf = (kind: string) => schema.$defs[`kind.${kind}`]!.properties
  for (const kind of ['icon', 'details', 'image', 'list', 'free']) {
    assert.ok(!('disabled' in kindOf(kind).style!.properties), kind)
    assert.ok(!('disabled' in kindOf(kind).props!.properties), kind)
  }
  for (const kind of ['text', 'row', 'column', 'box', 'grid', 'button'])
    assert.deepEqual(
      [
        kindOf(kind).props!.properties.disabled,
        kindOf(kind).style!.properties.disabled,
      ],
      [{ type: 'boolean' }, { $ref: `#/$defs/decl.${kind}.disabled` }],
      kind,
    )
  for (const kind of ['text', 'row', 'grid', 'button', 'field']) {
    const { additionalProperties, properties } =
      schema.$defs[`decl.${kind}.disabled`]!
    assert.equal(additionalProperties, false)
    for (const k of Object.keys(properties))
      assert.ok([...DISABLED_STYLES].includes(k as never), `${kind} ${k}`)
  }
  const def = schema.$defs['decl.field.disabled']!
  assert.ok(
    'bg' in def.properties && 'opacity' in def.properties,
    'paint and opacity',
  )
  assert.ok(
    !('padding' in def.properties) &&
      !('scale' in def.properties) &&
      !('outline' in def.properties),
  )
  const ok = check(createRegistry())
  const form = (style: object) =>
    page({
      kind: 'form',
      children: [{ id: 'f', kind: 'field', props: { name: 'name' }, style }],
    })
  assert.ok(ok(form({ disabled: { opacity: 0.5, bg: 'ink' } })).ok)
  for (const bad of [{ padding: 4 }, { scale: 1.1 }, { opacity: 2 }])
    assert.ok(
      ok(form({ disabled: bad })).errors.some(e =>
        e.instancePath.startsWith('/root/children/0/style/disabled'),
      ),
      JSON.stringify(bad),
    )
})

test('a field takes a switch input, appearance, mark, gap and the size of an input, and the layers that paint only take the colour of a mark', () => {
  const schema = authoringSchema(createRegistry()) as unknown as {
    $defs: Record<
      string,
      {
        properties: Record<string, unknown> & {
          props?: { properties: Record<string, unknown> }
        }
      }
    >
  }
  const field = schema.$defs['kind.field']!.properties
  assert.deepEqual(field.props!.properties.input, {
    enum: [
      'text',
      'email',
      'password',
      'search',
      'number',
      'date',
      'time',
      'select',
      'checkbox',
      'radio',
      'switch',
      'range',
      'tel',
      'file',
    ],
  })
  const decl = schema.$defs['decl.field']!.properties
  for (const k of ['appearance', 'mark', 'gap', 'input'])
    assert.ok(k in decl, k)
  assert.deepEqual(
    (schema.$defs['style.appearance'] as unknown as { enum: string[] }).enum,
    ['none'],
  )
  const input = schema.$defs['style.input'] as unknown as {
    properties: Record<string, unknown>
  }
  assert.ok('width' in input.properties && 'height' in input.properties)
  // whole pixels only, as validation says
  for (const [k, maximum] of [
    ['width', 640],
    ['height', 96],
  ] as const)
    assert.deepEqual(input.properties[k], {
      type: 'integer',
      minimum: 4,
      maximum,
    })
  const ok = check(createRegistry())
  const form = (style: object, props: object = {}) =>
    page({
      kind: 'form',
      children: [
        {
          id: 'f',
          kind: 'field',
          props: { name: 'name', input: 'switch', ...props },
          style,
        },
      ],
    })
  assert.ok(
    ok(
      form({
        base: {
          appearance: 'none',
          mark: { color: 'bg', size: 14 },
          input: { width: 32, height: 18 },
          gap: 12,
        },
        checked: { mark: { size: 12 } },
        darkHover: { mark: { color: 'ink' } },
        darkFocus: { mark: { color: 'ink' } },
        disabled: { mark: { color: 'ink' } },
      }),
    ).ok,
  )
  for (const bad of [
    { base: { appearance: 'auto' } },
    { base: { mark: {} } },
    { base: { mark: { size: 3 } } },
    { base: { input: { width: 3 } } },
  ])
    assert.equal(ok(form(bad)).ok, false, JSON.stringify(bad))
  // a range: its bounds and value are numbers, and its track and thumb take the same forms (a 6 px track is an input.height of 6)
  const slider = ok(
    form(
      {
        base: {
          appearance: 'none',
          input: { height: 6 },
          mark: { color: 'bg', size: 16 },
        },
        hover: { mark: { color: 'ink' } },
      },
      { input: 'range', min: 0, max: 100, step: 5, value: 40 },
    ),
  )
  assert.ok(slider.ok, JSON.stringify(slider.errors))
  // a native time field accepts string bounds, numeric step and string value
  const clock = ok(
    form(
      {},
      {
        input: 'time',
        post: 'start',
        label: 'Start time',
        min: '09:05',
        max: '23:59',
        step: 900,
        value: '09:05',
      },
    ),
  )
  assert.ok(clock.ok, JSON.stringify(clock.errors))
  // paint only: a mark's size is refused in the layers that take colour alone, which name the colour's own definition
  for (const layer of ['darkHover', 'darkFocus', 'disabled'])
    assert.ok(
      ok(form({ [layer]: { mark: { size: 12 } } })).errors.some(e =>
        e.instancePath.startsWith(`/root/children/0/style/${layer}/mark`),
      ),
      layer,
    )
})

test('a field takes a placeholder colour, a control size and a colour scheme, a button takes the scheme, and the dark layers of a state take the placeholder but not the scheme or the size', () => {
  const schema = authoringSchema(createRegistry()) as unknown as {
    $defs: Record<string, { properties: Record<string, unknown> }>
  }
  assert.ok('placeholder' in schema.$defs['decl.field']!.properties)
  assert.ok('colorScheme' in schema.$defs['decl.field']!.properties)
  assert.ok('colorScheme' in schema.$defs['decl.button']!.properties)
  assert.ok(!('placeholder' in schema.$defs['decl.button']!.properties))
  assert.ok(!('colorScheme' in schema.$defs['decl.text']!.properties))
  assert.deepEqual(
    (schema.$defs['style.colorScheme'] as unknown as { enum: string[] }).enum,
    ['light', 'dark', 'normal'],
  )
  assert.deepEqual(
    (
      schema.$defs['style.input'] as unknown as {
        properties: Record<string, unknown>
      }
    ).properties.size,
    { type: 'number', minimum: 8, maximum: 240 },
  )
  const ok = check(createRegistry())
  const form = (style: object, kind = 'field') =>
    page({
      kind: 'form',
      children: [
        kind === 'field'
          ? { id: 'f', kind, props: { name: 'name' }, style }
          : { id: 'f', kind, props: { label: 'Go' }, style },
      ],
    })
  const good = ok(
    form({
      base: {
        placeholder: 'muted',
        colorScheme: 'light',
        input: { size: 14, bg: 'bg' },
      },
      md: { input: { size: 16 } },
      dark: { placeholder: { style: 'muted', alpha: 0.5 } },
      darkHover: { placeholder: 'ink' },
      darkFocus: { placeholder: 'ink' },
      disabled: { placeholder: 'muted' },
    }),
  )
  assert.ok(good.ok, JSON.stringify(good.errors))
  const btn = ok(
    form(
      { base: { colorScheme: 'dark' }, dark: { colorScheme: 'normal' } },
      'button',
    ),
  )
  assert.ok(btn.ok, JSON.stringify(btn.errors))
  for (const bad of [
    { base: { colorScheme: 'auto' } },
    { base: { placeholder: 'nope' } },
    { base: { input: { size: 7 } } },
    { base: { input: { size: 241 } } },
    { darkHover: { colorScheme: 'dark' } },
    { disabled: { colorScheme: 'dark' } },
  ])
    assert.equal(ok(form(bad)).ok, false, JSON.stringify(bad))
})

test('a field takes rows (a number, like its neighbours; the validator holds 1 to 20) and the decls fieldSizing and resize, and no dark state layer, the disabled layer, a button or a text takes them', () => {
  const schema = authoringSchema(createRegistry()) as unknown as {
    $defs: Record<
      string,
      {
        properties: Record<string, unknown> & {
          props?: { properties: Record<string, unknown> }
        }
      }
    >
  }
  assert.deepEqual(
    schema.$defs['kind.field']!.properties.props!.properties.rows,
    {
      type: 'number',
    },
  )
  assert.ok('fieldSizing' in schema.$defs['decl.field']!.properties)
  assert.ok('resize' in schema.$defs['decl.field']!.properties)
  assert.ok(!('fieldSizing' in schema.$defs['decl.button']!.properties))
  assert.ok(!('resize' in schema.$defs['decl.text']!.properties))
  assert.deepEqual(
    (schema.$defs['style.fieldSizing'] as unknown as { enum: string[] }).enum,
    ['content'],
  )
  assert.deepEqual(
    (schema.$defs['style.resize'] as unknown as { enum: string[] }).enum,
    ['none', 'vertical'],
  )
  const ok = check(createRegistry())
  const form = (props: object, style?: object) =>
    page({
      kind: 'form',
      children: [
        {
          id: 'f',
          kind: 'field',
          props: { name: 'message', ...props },
          ...(style ? { style } : {}),
        },
      ],
    })
  const good = ok(
    form(
      { rows: 5 },
      {
        base: { fieldSizing: 'content', resize: 'none' },
        dark: { resize: 'vertical' },
        md: { fieldSizing: 'content' },
      },
    ),
  )
  assert.ok(good.ok, JSON.stringify(good.errors))
  for (const bad of [
    form({ rows: '5' }),
    form({}, { base: { fieldSizing: 'fixed' } }),
    form({}, { base: { resize: 'both' } }),
    form({}, { darkHover: { resize: 'none' } }),
    form({}, { disabled: { fieldSizing: 'content' } }),
  ])
    assert.equal(ok(bad).ok, false, JSON.stringify(bad))
})

test('a field takes an icon as text, and a select takes appearance and a mark beside it', () => {
  const schema = authoringSchema(createRegistry()) as unknown as {
    $defs: Record<
      string,
      { properties: { props?: { properties: Record<string, unknown> } } }
    >
  }
  const icon = schema.$defs['kind.field']!.properties.props!.properties.icon
  assert.equal((icon as { type: string }).type, 'string')
  const ok = check(createRegistry())
  const form = (style: object, props: object = {}) =>
    page({
      kind: 'form',
      children: [
        {
          id: 'f',
          kind: 'field',
          props: {
            name: 'name',
            input: 'select',
            options: [{ value: 'a', label: 'A' }],
            icon: 'chevron-down',
            ...props,
          },
          style,
        },
      ],
    })
  const r = ok(
    form({
      base: { appearance: 'none', mark: { color: '#71717a80', size: 16 } },
      hover: { mark: { color: 'ink' } },
    }),
  )
  assert.ok(r.ok, JSON.stringify(r.errors))
  assert.equal(ok(form({ base: { appearance: 'auto' } })).ok, false)
  assert.equal(ok(form({ base: { mark: { size: 3 } } })).ok, false)
})

test("a mark's colour and an input's colours take an alpha and a mix in the schema, and their description names both forms", () => {
  const schema = authoringSchema(createRegistry()) as unknown as {
    $defs: Record<string, { description?: string }>
  }
  for (const k of ['style.mark', 'style.input'])
    for (const form of [
      '{"style":"<site colour id>","alpha":0 to 1}',
      '{"mix":[{"style":"<id>"},{"style":"<id>"},0 to 100]}',
    ])
      assert.ok(schema.$defs[k]!.description!.includes(form), `${k} ${form}`)
  const ok = check(createRegistry())
  const tint = { style: 'a', alpha: 0.5 }
  const mix = { mix: [{ style: 'a' }, { style: 'b' }, 5] }
  const form = (input: string, style: object) =>
    page({
      kind: 'form',
      children: [
        {
          id: 'f',
          kind: 'field',
          props: { name: 'name', input },
          style,
        },
      ],
    })
  for (const input of ['checkbox', 'switch'])
    for (const c of [tint, mix]) {
      const r = ok(
        form(input, {
          base: { mark: { color: c }, input: { bg: c, color: c, border: c } },
          darkHover: { mark: { color: c } },
          darkFocus: { mark: { color: c } },
          disabled: { mark: { color: c } },
        }),
      )
      assert.ok(r.ok, JSON.stringify(r.errors))
    }
  for (const bad of [
    { base: { mark: { color: { style: 'a', alpha: 2 } } } },
    { disabled: { mark: { color: { mix: [{ style: 'a' }, 5] } } } },
    { base: { input: { border: { style: 'a', alpha: 0.5, extra: 1 } } } },
  ])
    assert.equal(ok(form('checkbox', bad)).ok, false, JSON.stringify(bad))
})

test('md and sm are style layers of every kind, between tablet and phone, and take every decl but z and clampLines', () => {
  const schema = authoringSchema(createRegistry()) as {
    $defs: Record<
      string,
      {
        properties: { style?: { properties: Record<string, unknown> } }
        additionalProperties?: boolean
      }
    >
  }
  const layers = (kind: string) =>
    Object.keys(schema.$defs[`kind.${kind}`]!.properties.style!.properties)
  for (const kind of ['box', 'text', 'button', 'icon', 'field', 'details']) {
    const l = layers(kind)
    assert.deepEqual(
      l.slice(0, 5),
      ['base', 'tablet', 'md', 'sm', 'phone'],
      kind,
    )
  }
  for (const band of ['md', 'sm']) {
    const def = schema.$defs[`decl.row.${band}`] as unknown as {
      additionalProperties: boolean
      properties: Record<string, unknown>
    }
    assert.equal(def.additionalProperties, false)
    assert.ok(!('z' in def.properties) && !('clampLines' in def.properties))
    assert.ok(
      'hidden' in def.properties &&
        'order' in def.properties &&
        'gap' in def.properties,
    )
    for (const k of BAND_REFUSED) assert.ok(!(k in def.properties), k)
  }
  const ok = check(createRegistry())
  const text = (style: object) => page({ kind: 'text', style })
  assert.ok(
    ok(text({ md: { padding: 8, hidden: true }, sm: { textAlign: 'center' } }))
      .ok,
  )
  for (const layer of ['md', 'sm'])
    for (const bad of [{ z: 1 }, { clampLines: 2 }, { padding: 'x' }])
      assert.ok(
        ok(text({ [layer]: bad })).errors.some(e =>
          e.instancePath.startsWith(`/root/style/${layer}`),
        ),
        `${layer} ${JSON.stringify(bad)}`,
      )
})

test('a field takes direction, row or column, in the layers a width changes: the schema lists it for every layer of a field, and a form with a row field passes', () => {
  const schema = authoringSchema(createRegistry()) as unknown as {
    $defs: Record<
      string,
      { properties: Record<string, unknown>; enum?: string[] }
    >
  }
  assert.ok('direction' in schema.$defs['decl.field']!.properties)
  assert.deepEqual(schema.$defs['style.direction']!.enum, ['row', 'column'])
  const ok = check(createRegistry())
  const form = (style: object) =>
    page({
      kind: 'form',
      children: [{ id: 'f', kind: 'field', props: { name: 'name' }, style }],
    })
  assert.ok(
    ok(
      form({
        base: { direction: 'row', gap: 8 },
        phone: { direction: 'column' },
      }),
    ).ok,
  )
  assert.equal(ok(form({ base: { direction: 'diagonal' } })).ok, false)
})

test("md and sm of a field take a tick control's mark, the size of its input, a gap and a site colour at an alpha, as tablet and phone do", () => {
  const schema = authoringSchema(createRegistry()) as unknown as {
    $defs: Record<
      string,
      {
        $ref?: string
        properties: Record<string, unknown> & {
          style?: { properties: Record<string, { $ref?: string }> }
        }
      }
    >
  }
  // tablet and phone are the field's whole decl; md and sm are that decl without the keys a band refuses
  const layers = schema.$defs['kind.field']!.properties.style!.properties
  for (const l of ['tablet', 'phone'])
    assert.equal(layers[l]!.$ref, '#/$defs/decl.field', l)
  const whole = Object.keys(schema.$defs['decl.field']!.properties)
  for (const k of ['appearance', 'mark', 'input', 'gap'])
    assert.ok(whole.includes(k), k)
  for (const layer of ['md', 'sm'])
    assert.deepEqual(
      Object.keys(schema.$defs[`decl.field.${layer}`]!.properties),
      whole.filter(k => !(BAND_REFUSED as readonly string[]).includes(k)),
      layer,
    )
  const ok = check(createRegistry())
  const form = (style: object) =>
    page({
      kind: 'form',
      children: [
        {
          id: 'f',
          kind: 'field',
          props: { name: 'name', input: 'switch' },
          style,
        },
      ],
    })
  const tint = { style: 'a', alpha: 0.5 }
  for (const layer of ['md', 'sm']) {
    const r = ok(
      form({
        [layer]: {
          mark: { color: tint, size: 10 },
          input: { bg: tint, width: 32, height: 18 },
          gap: 8,
        },
      }),
    )
    assert.ok(r.ok, JSON.stringify(r.errors))
    for (const bad of [{ mark: { size: 3 } }, { input: { width: 3 } }])
      assert.equal(
        ok(form({ [layer]: bad })).ok,
        false,
        `${layer} ${JSON.stringify(bad)}`,
      )
  }
})

test("an atWidth and a has entry of a field take a thumb's or an icon's mark, the size of its input and a site colour at an alpha or a mix, as tablet does", () => {
  const ok = check(createRegistry())
  const form = (input: string, style: object) =>
    page({
      kind: 'form',
      style: { base: { queryWidth: true } },
      children: [
        { id: 'f', kind: 'field', props: { name: 'name', input }, style },
      ],
    })
  const tint = { style: 'a', alpha: 0.5 }
  const mix = { mix: [{ style: 'a' }, { style: 'b' }, 5] }
  const decl = {
    mark: { color: tint, size: 20 },
    input: { bg: mix, height: 6 },
    bg: tint,
  }
  for (const input of ['range', 'switch']) {
    const r = ok(
      form(input, {
        atWidth: [{ min: 448, decl }],
        has: [{ before: 'text', decl }],
      }),
    )
    assert.ok(r.ok, `${input} ${JSON.stringify(r.errors)}`)
  }
  for (const list of ['atWidth', 'has'])
    for (const bad of [{ mark: { size: 3 } }, { input: { height: 3 } }])
      assert.equal(
        ok(
          form('range', {
            [list]: [
              list === 'has'
                ? { before: 'text', decl: bad }
                : { min: 448, decl: bad },
            ],
          }),
        ).ok,
        false,
        `${list} ${JSON.stringify(bad)}`,
      )
})

test('a transition takes opening: true as an optional key, and nothing else in its place', () => {
  const ok = check(createRegistry())
  const t = { what: 'all', ms: 200, ease: 'smooth' }
  const layer = (transition: unknown) =>
    page({
      kind: 'box',
      props: { layer: 'dialog' },
      style: { base: { transition } },
    })
  assert.ok(ok(layer(t)).ok)
  assert.ok(ok(layer({ ...t, opening: true })).ok)
  for (const bad of [false, 1, 'yes'])
    assert.ok(
      ok(layer({ ...t, opening: bad })).errors.some(
        e => e.instancePath === '/root/style/base/transition/opening',
      ),
      String(bad),
    )
  const def = (
    authoringSchema(createRegistry()) as {
      $defs: Record<string, { properties: object; required: string[] }>
    }
  ).$defs['style.transition']!
  assert.deepEqual((def.properties as Record<string, unknown>).opening, {
    const: true,
  })
  assert.ok(!def.required.includes('opening'))
})

test('a style takes animate as pulse, spin or shimmer, and a transition takes the ease sine', () => {
  const ok = check(createRegistry())
  const base = (b: object) => page({ kind: 'box', style: { base: b } })
  for (const v of ['pulse', 'spin', 'shimmer'])
    assert.ok(ok(base({ animate: v })).ok, v)
  for (const bad of ['loop', '', 1, true])
    assert.ok(
      ok(base({ animate: bad })).errors.some(
        e => e.instancePath === '/root/style/base/animate',
      ),
      String(bad),
    )
  assert.ok(
    ok(base({ transition: { what: 'opacity', ms: 200, ease: 'sine' } })).ok,
  )
  assert.ok(
    ok(base({ transition: { what: 'opacity', ms: 200, ease: 'ease' } })).ok,
  )
  for (const k of ['maxWidth', 'maxHeight'])
    for (const v of [{ fillLess: 32 }, 'none'])
      assert.ok(ok(base({ [k]: v })).ok, k)
  for (const k of ['width', 'minHeight'])
    assert.ok(!ok(base({ [k]: { fillLess: 32 } })).ok, k)
  assert.ok(
    !ok(base({ transition: { what: 'opacity', ms: 200, ease: 'bounce' } })).ok,
  )
})

test('a bad style value, look, repeat or trigger fails at its path', () => {
  const ok = check(createRegistry())
  const bad: [unknown, string][] = [
    [
      page({ kind: 'text', style: { base: { size: 'huge' } } }),
      '/root/style/base/size',
    ],
    [
      node({ style: { base: { overflow: 'auto' } } }),
      '/root/style/base/overflow',
    ],
    [
      node({ style: { base: { pulse: { kind: 'ping', ms: 100 } } } }),
      '/root/style/base/pulse/ms',
    ],
    [
      node({ style: { when: [{ state: 'a', is: 'on', decl: { gap: -1 } }] } }),
      '/root/style/when/0/decl/gap',
    ],
    [
      page({
        kind: 'button',
        style: { focus: { outline: { width: 0, color: 'brand', offset: 2 } } },
      }),
      '/root/style/focus/outline',
    ],
    [
      page({ kind: 'button', style: { focus: { outline: { width: 2 } } } }),
      '/root/style/focus/outline',
    ],
    [
      page({ kind: 'button', style: { focus: { outline: 'auto' } } }),
      '/root/style/focus/outline',
    ],
    [{ name: 'S', look: { corners: -1 } }, '/look/corners'],
    [
      { name: 'S', styles: { colors: [{ id: 'a', name: 'A', value: 'red' }] } },
      '/styles/colors/0/value',
    ],
    [page({ kind: 'list', repeat: { source: 12 } }), '/root/repeat/source'],
    [
      node({ bind: { text: { from: 'row', field: 'a' } } }),
      '/root/bind/text/from',
    ],
    [node({ showIf: { from: 'item', field: '' } }), '/root/showIf/field'],
    [node({ showIfAny: [] }), '/root/showIfAny'],
    [node({ on: [{ on: 'tap', do: { toggle: 'a' } }] }), '/root/on/0/on'],
    [
      node({ on: [{ on: 'click', do: { toggle: 1 } }] }),
      '/root/on/0/do/toggle',
    ],
  ]
  for (const [value, path] of bad) {
    const r = ok(value)
    assert.equal(r.ok, false, path)
    assert.ok(
      r.errors.some(e => e.instancePath === path),
      `${path}: ${JSON.stringify(r.errors)}`,
    )
  }
})

test('every action, repeat setting and look word that core holds passes', () => {
  const ok = check(createRegistry())
  const passes = (value: unknown) => {
    const r = ok(value)
    assert.ok(r.ok, `${JSON.stringify(value)}: ${JSON.stringify(r.errors)}`)
  }
  const ref = { from: 'item', field: 'a', outer: 1 }
  const acts = [
    { set: 'a', to: 'b' },
    { toggle: 'a' },
    { step: 'a', by: -1, over: ['x', 'y'] },
    { scrollTo: 'n' },
    { goTo: { page: '/a' } },
    { goTo: { url: 'https://example.com' } },
    { goTo: { email: 'a@example.com' } },
    { goTo: { file: 'f' } },
    { open: 'n' },
    { close: 'n' },
    { play: 'n' },
    { pause: 'n' },
    { value: 'v', to: 1 },
    { value: 'v', from: 'key' },
    { value: 'v', by: 1 },
    { clear: 'v' },
    { load: 'n' },
    { copy: 'address' },
    { progress: 'page' },
    { filter: 'n' },
    { more: 'n' },
    { turn: 'n', by: 1 },
    ...SCHEMES.map(scheme => ({ scheme })),
  ]
  for (const act of acts) passes(node({ on: [{ on: 'click', do: act }] }))
  for (const on of EVENTS) passes(node({ on: [{ on, do: { toggle: 'a' } }] }))
  for (const marker of MARKERS)
    passes(
      page({
        kind: 'list',
        repeat: {
          source: ref,
          filter: { field: 'a', is: true, of: ref },
          exclude: { field: 'a', is: 2 },
          sort: { field: 'a', dir: 'desc' },
          group: { field: 'a' },
          max: 3,
          skip: 0,
          marker,
        },
        bind: { text: ref },
        showIf: { from: 'value', field: 'v' },
        showIfAny: [{ from: 'site', field: 's.t' }],
      }),
    )
  const look = (more: object) => passes({ name: 'S', look: more })
  for (const family of LOOK_FAMILIES) look({ family })
  for (const [k, words] of Object.entries(LOOK_VOCAB))
    for (const v of words) look({ [k]: v })
  look({
    edge: { width: 3, color: '#000000' },
    labelFont: 'up:a',
    custom: true,
  })
  const { text, shadows, space, colors } = defaultSiteStyles({
    headingFont: 'sys:serif',
    bodyFont: 'sys:sans',
  } as never)
  passes({ name: 'S', styles: { text, shadows, space, colors, motion: 'off' } })
  passes({ name: 'S', styles: { textRange: { min: 11, max: 96 } } })
  const layer = { x: 0, y: 1, blur: 3, spread: 0, color: '#0000001a' }
  passes({
    name: 'S',
    styles: { shadows: [{ id: 'sm', name: 'Sm', value: [layer, layer] }] },
  })
})

test('the authoring schema types options and bound fields, and has an islands/*.json definition', () => {
  const ok = check(createRegistry())
  const field = (props: object) =>
    page({
      kind: 'form',
      children: [{ kind: 'field', props: { name: 'name', ...props } }],
    })
  // what validation accepts passes
  assert.ok(
    ok(
      field({
        input: 'select',
        options: [
          { value: 'a', label: 'A', group: 'G' },
          { value: 'b', label: 'B' },
        ],
        min: 1,
        max: '2030-01-31',
        step: 2,
      }),
    ).ok,
  )
  // the same fields wrongly typed fail at the field
  for (const [props, at] of [
    [{ options: 'a' }, 'options'],
    [{ options: [{ value: 1, label: 'A' }] }, 'options'],
    [{ options: [{ value: 'a' }] }, 'options'],
    [{ options: [{ value: 'a', label: 'A', group: 3 }] }, 'options'],
    [{ min: true }, 'min'],
    [{ max: [] }, 'max'],
    [{ step: {} }, 'step'],
  ] as const) {
    const r = ok(field(props))
    assert.equal(r.ok, false, at)
    assert.ok(
      r.errors.some(e => e.instancePath.includes(`/props/${at}`)),
      `${at}: ${JSON.stringify(r.errors.map(e => e.instancePath))}`,
    )
  }
  // an island descriptor: what folder/islands.ts reads
  const island = {
    budget: 4000,
    size: { h: 240, w: 320, maxH: 400 },
    load: 'visible',
    settings: [{ key: 'title', label: 'Title', type: 'text' }],
    sources: ['rows'],
    persistent: true,
    keep: true,
    fetch: 'self',
    creates: ['form'],
    guide: 'A chart.',
    acts: [{ name: 'read', description: 'Reads it.', class: 'read' }],
  }
  const r = ok(island)
  assert.ok(r.ok, JSON.stringify(r.errors))
  assert.ok(ok({ budget: 1, size: { h: 1 }, load: 'now' }).ok)
  for (const [bad, at] of [
    [{ ...island, budget: 'big' }, '/budget'],
    [{ ...island, size: { h: 'tall' } }, '/size/h'],
    [{ ...island, load: 'soon' }, '/load'],
    [{ ...island, creates: ['embed'] }, '/creates/0'],
    [{ ...island, acts: 'read' }, '/acts'],
    [{ ...island, settings: 5 }, '/settings'],
  ] as const) {
    const x = ok(bad)
    assert.equal(x.ok, false, at)
    assert.ok(
      x.errors.some(e => e.instancePath === at),
      `${at}: ${JSON.stringify(x.errors.map(e => e.instancePath))}`,
    )
  }
})

test('the schema names closedBy with its three words on a layer kind, and backdrop and maxHeight among the style keys of the kinds that take them', () => {
  const defs = (
    authoringSchema(createRegistry()) as {
      $defs: Record<
        string,
        { properties: Record<string, unknown> } & Record<string, never>
      >
    }
  ).$defs
  for (const k of ['free', 'box', 'row', 'column']) {
    const props = (
      defs[`kind.${k}`]!.properties.props as {
        properties: Record<string, unknown>
      }
    ).properties
    assert.deepEqual(
      props.closedBy,
      { enum: ['any', 'closerequest', 'none'] },
      k,
    )
    assert.ok('backdrop' in defs[`decl.${k}`]!.properties, k)
    assert.ok('maxHeight' in defs[`decl.${k}`]!.properties, k)
  }
  // a text takes maxHeight and no backdrop; a kind that is no layer takes no closedBy
  assert.ok('maxHeight' in defs['decl.text']!.properties)
  assert.ok(!('backdrop' in defs['decl.text']!.properties))
  assert.ok(
    !(
      'closedBy' in
      (
        (defs['kind.text']!.properties.props ?? { properties: {} }) as {
          properties: object
        }
      ).properties
    ),
  )
})

test('an anchor on a popover layer passes the authoring schema in the base, tablet, md, sm and phone layers, and a bad side, gap or key fails; a text takes none', () => {
  const ok = check(createRegistry())
  const page = (style: object, kind = 'box') => ({
    id: 'p',
    title: 'P',
    slug: '/p',
    root: {
      kind: 'column',
      children: [{ kind, props: { layer: 'popover-auto' }, style }],
    },
  })
  const a = { side: 'end', align: 'start', gap: 8, width: 'min-button' }
  for (const kind of ['free', 'box', 'row', 'column']) {
    const r = ok(
      page(
        {
          base: { anchor: a },
          tablet: { anchor: { side: 'start' } },
          md: { anchor: { side: 'top', width: 'button' } },
          sm: { anchor: { side: 'end', align: 'end' } },
          phone: { anchor: { side: 'bottom', gap: 0 } },
        },
        kind,
      ),
    )
    assert.ok(r.ok, `${kind}: ${JSON.stringify(r.errors)}`)
  }
  for (const [bad, at] of [
    [{ side: 'left' }, '/side'],
    [{}, ''],
    [{ side: 'bottom', align: 'middle' }, '/align'],
    [{ side: 'bottom', gap: 65 }, '/gap'],
    [{ side: 'bottom', gap: -1 }, '/gap'],
    [{ side: 'bottom', width: 'fill' }, '/width'],
    [{ side: 'bottom', flip: false }, ''],
  ] as const) {
    const x = ok(page({ base: { anchor: bad } }))
    assert.equal(x.ok, false, JSON.stringify(bad))
    assert.ok(
      x.errors.some(e => e.instancePath.endsWith(`/anchor${at}`)),
      `${JSON.stringify(bad)}: ${JSON.stringify(x.errors.map(e => e.instancePath))}`,
    )
  }
  const defs = (
    authoringSchema(createRegistry()) as {
      $defs: Record<string, { properties: Record<string, unknown> }>
    }
  ).$defs
  for (const k of ['free', 'box', 'row', 'column'])
    assert.ok('anchor' in defs[`decl.${k}`]!.properties, k)
  for (const k of ['text', 'grid', 'button', 'details', 'image'])
    assert.ok(!('anchor' in defs[`decl.${k}`]!.properties), k)
})

test('a colour at an alpha and a mix of two pass in a decl, a site text style and a site shadow, and a bad one fails', () => {
  const ok = check(createRegistry())
  const A = { style: 'a' }
  const tint = { style: 'a', alpha: 0.5 }
  const mix = { mix: [A, { style: 'b' }, 5] }
  const layer = (color: unknown) => ({
    x: 0,
    y: 1,
    blur: 2,
    spread: 0,
    color,
  })
  const page = (base: object, hover: object = {}) => ({
    id: 'p',
    title: 'P',
    slug: '/p',
    root: {
      kind: 'column',
      children: [{ kind: 'box', style: { base, hover } }],
    },
  })
  for (const c of [tint, mix]) {
    const r = ok(
      page(
        {
          bg: c,
          color: c,
          border: { width: 1, color: c },
          shadow: [layer(c), { style: 'xs' }],
          gradient: {
            angle: 90,
            stops: [
              { color: c, at: 0 },
              { color: A, at: 100 },
            ],
          },
        },
        { bg: c },
      ),
    )
    assert.ok(r.ok, JSON.stringify(r.errors))
    const chrome = ok({
      name: 'S',
      styles: {
        colors: [
          { id: 'a', name: 'A', value: '#112233' },
          { id: 'b', name: 'B', value: '#445566' },
        ],
        text: [{ id: 't', name: 'T', decl: { color: c } }],
        shadows: [{ id: 's', name: 'S', value: layer(c) }],
      },
    })
    assert.ok(chrome.ok, JSON.stringify(chrome.errors))
  }
  for (const bad of [
    { style: 'a', alpha: 2 },
    { style: 'a', alpha: '0.5' },
    { style: 'a', alpha: 0.5, extra: 1 },
    { mix: [A, A] },
    { mix: [A, A, 101] },
    { mix: ['brand', A, 5] },
    { mix: [A, { style: 'a', alpha: 0.5 }, 5] },
    { mix: [A, A, 5], extra: 1 },
  ])
    assert.equal(ok(page({ bg: bad })).ok, false, JSON.stringify(bad))
})

test('a shape fill and a stroke colour of "currentColor" pass the authoring schema', () => {
  const ok = check(createRegistry())
  const page = (props: object) => ({
    id: 'p',
    title: 'P',
    slug: '/p',
    root: { kind: 'column', children: [{ kind: 'shape', props }] },
  })
  const r = ok(
    page({
      geometry: { type: 'ellipse' },
      fill: 'currentColor',
      stroke: { color: 'currentColor', width: 2 },
    }),
  )
  assert.ok(r.ok, JSON.stringify(r.errors))
})

test('a placement from the end edge passes the authoring schema, in the base, tablet and phone layers', () => {
  const ok = check(createRegistry())
  const r = ok({
    id: 'p',
    title: 'P',
    slug: '/p',
    root: {
      kind: 'column',
      children: [
        {
          kind: 'shape',
          props: { geometry: { type: 'ellipse' } },
          placement: {
            mode: 'behind',
            x: 12,
            from: 'end',
            tablet: { from: 'start' },
            phone: { from: 'end', x: 4 },
          },
        },
      ],
    },
  })
  assert.ok(r.ok, JSON.stringify(r.errors))
})

test('a scrolling block takes scrollbar, scrollPadding, overscroll and edgeFade in the authoring schema, and each bad value fails at its own path', () => {
  const ok = check(createRegistry())
  const row = (layer: string, d: object) =>
    page({ kind: 'row', style: { [layer]: d } })
  for (const layer of ['base', 'phone', 'dark'])
    assert.ok(
      ok(
        row(layer, {
          overflow: 'scroll-x',
          scrollbar: 'none',
          scrollPadding: 4,
          overscroll: 'contain',
          edgeFade: true,
        }),
      ).ok,
      layer,
    )
  assert.ok(ok(row('base', { scrollbar: 'thin', edgeFade: false })).ok)
  for (const [key, bad] of [
    ['scrollbar', 'auto'],
    ['scrollPadding', -1],
    ['scrollPadding', 201],
    ['overscroll', 'none'],
    ['edgeFade', 'yes'],
  ] as const)
    assert.ok(
      ok(row('base', { [key]: bad })).errors.some(
        e => e.instancePath === `/root/style/base/${key}`,
      ),
      `${key} ${bad}`,
    )
  // a layer of paint takes none of them
  const hover = ok(row('darkHover', { edgeFade: true }))
  assert.ok(!hover.ok)
})

test('scrollbarGutter is stable or auto in the authoring schema, on kinds with overflow and never in paint-only layers', () => {
  const reg = createRegistry()
  const ok = check(reg)
  const row = (l: string, d: object) => page({ kind: 'row', style: { [l]: d } })
  const btn = (l: string) =>
    page({
      kind: 'button',
      props: { label: 'Go' },
      style: { [l]: { scrollbarGutter: 'stable' } },
    })
  for (const l of ['base', 'tablet', 'md', 'sm', 'phone', 'dark'])
    for (const scrollbarGutter of ['stable', 'auto'])
      assert.ok(ok(row(l, { scrollbarGutter })).ok, `${l} ${scrollbarGutter}`)
  for (const bad of ['both-edges', true])
    assert.ok(
      ok(row('base', { scrollbarGutter: bad })).errors.some(
        e => e.instancePath === '/root/style/base/scrollbarGutter',
      ),
    )
  for (const l of ['darkHover', 'focusWithin', 'disabled'])
    assert.ok(!ok(row(l, { scrollbarGutter: 'stable' })).ok, l)
  assert.ok(ok(btn('base')).ok && !ok(btn('darkFocus')).ok)
  const defs = authoringSchema(reg).$defs as Record<
    string,
    { properties?: Record<string, unknown> }
  >
  assert.ok('scrollbarGutter' in (defs['decl.row']?.properties ?? {}))
  assert.ok(!('scrollbarGutter' in (defs['decl.table-row']?.properties ?? {})))
})

test('cache is true, false or 1 to 31536000 whole seconds in the schema, on the site and on a page', () => {
  const ok = check(createRegistry())
  const { page, site } = authoringSchema(createRegistry()).$defs as Record<
    string,
    { properties: Record<string, unknown> }
  >
  // a page file with a bad key still passes as a piece, whose shape is open, so the page's form is held to the site's
  assert.deepEqual(page!.properties.cache, site!.properties.cache)
  for (const cache of [true, false, 1, 31536000])
    assert.ok(ok({ name: 'x', cache }).ok, `${cache}`)
  for (const cache of [0, 1.5, 31536001, 'no', null])
    assert.ok(!ok({ name: 'x', cache }).ok, `${cache}`)
})

test('navigation is swap or prefetch in the schema', () => {
  const ok = check(createRegistry())
  for (const v of ['swap', 'prefetch'])
    assert.ok(ok({ name: 'x', navigation: v }).ok, v)
  assert.ok(!ok({ name: 'x', navigation: 'fade' }).ok)
})

test('dnsPrefetch is true or false in the schema, on the site and on a page', () => {
  const ok = check(createRegistry())
  const { page } = authoringSchema(createRegistry()).$defs as Record<
    string,
    { properties: Record<string, unknown> }
  >
  assert.deepEqual(page!.properties.dnsPrefetch, { type: 'boolean' })
  for (const v of [true, false])
    assert.ok(ok({ name: 'x', dnsPrefetch: v }).ok, `${v}`)
  for (const v of ['on', 1, null])
    assert.ok(!ok({ name: 'x', dnsPrefetch: v }).ok, `${v}`)
})

test('a run, a link, a state, a slot, a placement, a hide, a geometry and a motion step have a shape, and the schema and the validator agree on each', () => {
  const registry = createRegistry()
  const ok = check(registry)
  const text = (more: object, runs: unknown = [{ text: 'A' }]) => ({
    id: 'a',
    name: 'A',
    slot: {},
    kind: 'text',
    props: { runs },
    ...more,
  })
  const step = {
    target: 'self',
    from: { opacity: 0 },
    to: { opacity: 1 },
    durationMs: 200,
  }
  const moved = (more: object) =>
    text({ motion: { trigger: 'load', steps: [{ ...step, ...more }] } })
  const state = { name: 'menu', values: 'on-off', initial: 'off' }
  const cases: [string, object, boolean][] = [
    ['runs', text({}, [{ text: 'A' }, { br: true }, { text: 'B' }]), true],
    ['runs', text({}, [{ text: 'A', br: true }]), false],
    ['runs', text({}, [{ txt: 'A' }]), false],
    ['runs', text({}, [{ text: 'A', style: { weight: 700 } }]), true],
    ['runs', text({}, [{ text: 'A', style: { weight: 450 } }]), false],
    ['runs', text({}, [{ text: 'A', style: { padding: 4 } }]), false],
    ['link', text({}, [{ text: 'A', link: { page: '/' } }]), true],
    [
      'link',
      text({}, [{ text: 'A', link: { page: '/', url: 'https://a.example' } }]),
      false,
    ],
    ['style.weight', text({ style: { base: { weight: 450 } } }), false],
    ['state', text({ state: [state] }), true],
    ['state', text({ state: [{ ...state, values: ['one'] }] }), false],
    ['state', text({ state: [{ ...state, initial: undefined }] }), false],
    ['slot', text({ slot: { grow: 1, align: 'end' } }), true],
    ['slot', text({ slot: { grow: 13 } }), false],
    ['slot', text({ slot: { width: 1 } }), false],
    ['placement', text({ placement: { mode: 'behind', x: 4 } }), true],
    ['placement', text({ placement: { mode: 'over' } }), false],
    ['hide', text({ hide: { phone: true } }), true],
    ['hide', text({ hide: { phone: false } }), false],
    ['motion', moved({ delayMs: 100, ease: 'ease-out' }), true],
    ['motion', moved({ durationMs: 0 }), false],
    [
      'motion',
      text({
        motion: {
          trigger: 'scroll',
          startPercent: 10,
          endPercent: 50,
          steps: [step, { ...step, target: 'words', with: 'previous' }],
        },
      }),
      true,
    ],
    ['motion', moved({ with: 'next' }), false],
    ['motion', moved({ from: { x: 1 }, to: { x: 2 } }), false],
    ['motion', moved({ target: 'parent' }), false],
  ]
  for (const [what, node, good] of cases) {
    const label = `${what} ${JSON.stringify(node)}`
    const doc = emptySite('T', LOOK)
    doc.pages[0]!.root.children = [node as Node]
    assert.equal(validateSite(doc, registry).length === 0, good, label)
    const r = ok({
      root: { kind: 'column', children: [JSON.parse(JSON.stringify(node))] },
    })
    assert.equal(r.ok, good, `${label} ${JSON.stringify(r.errors.at(-1))}`)
  }
  const { $defs } = authoringSchema(registry) as {
    $defs: {
      run: {
        anyOf: { properties: Record<string, { properties?: object }> }[]
      }
      geometry: { properties: { type: { enum: string[] } } }
    }
  }
  const run = $defs.run.anyOf[1]!.properties
  assert.deepEqual(Object.keys(run).sort(), [...RUN_KEYS].sort())
  assert.deepEqual(
    Object.keys(run.style!.properties!).sort(),
    [...RUN_STYLE].sort(),
  )
  for (const type of $defs.geometry.properties.type.enum)
    assert.notEqual(
      geometryBad({ type }),
      'has a type that is not a shape geometry.',
      type,
    )
  assert.equal(
    geometryBad({ type: 'cube' }),
    'has a type that is not a shape geometry.',
  )
})

test('the settings and the looks of a piece have a shape, and the schema and the validator agree on each', () => {
  const registry = createRegistry()
  const ok = check(registry)
  const line = {
    key: 'note',
    label: 'Note',
    type: 'text',
    part: 'line',
    field: 'text',
  }
  const tone = {
    key: 'tone',
    label: 'Tone',
    type: 'choice',
    options: ['calm', 'loud'],
  }
  const root = {
    id: 'card',
    kind: 'column',
    name: 'Card',
    slot: {},
    children: [
      {
        id: 'line',
        kind: 'text',
        name: 'Line',
        slot: {},
        props: { runs: [{ text: 'A' }] },
      },
      {
        id: 'more',
        kind: 'details',
        name: 'More',
        slot: {},
        props: { summary: 'More' },
        children: [],
      },
      {
        id: 'go',
        kind: 'button',
        name: 'Go',
        slot: {},
        props: { label: 'Go' },
      },
    ],
  }
  const cases: [unknown[], unknown[], boolean][] = [
    [[], [], true],
    [[line], [], true],
    [[{ ...line, default: 'Open today' }], [], true],
    [[{ ...line, run: 0 }], [], true],
    [[{ key: 'more', label: 'More', type: 'slot', part: 'card' }], [], true],
    [
      [{ ...tone, default: 'calm' }],
      [
        {
          when: { tone: 'loud' },
          patch: { card: { style: { base: { gap: 8 } } } },
        },
      ],
      true,
    ],
    [[4], [], false],
    [[{ ...line, type: 'switch' }], [], false],
    [[{ ...line, field: 'heading' }], [], false],
    [[{ ...line, part: 'more', field: 'summary' }], [], true],
    [[{ ...line, part: 'go', field: 'icon' }], [], true],
    [[{ ...line, part: 'go', field: 'opens' }], [], true],
    [[{ ...line, run: -1 }], [], false],
    [[{ ...line, label: undefined }], [], false],
    [[{ ...line, hint: 'What to write' }], [], false],
    [[tone], [{ x: 1 }], false],
  ]
  for (const [settings, variants, good] of cases) {
    const file = JSON.parse(JSON.stringify({ settings, variants, root }))
    const label = JSON.stringify([file.settings, file.variants])
    const doc = emptySite('T', LOOK)
    doc.components = [
      {
        id: 'visit',
        name: 'Visit',
        root: file.root,
        props: file.settings,
        variants: file.variants,
      },
    ]
    assert.equal(validateSite(doc, registry).length === 0, good, label)
    assert.equal(ok(file).ok, good, label)
  }
})

test('slot, placement, state and runs are typed in the authoring schema: a wrong value fails at its path', () => {
  const ok = check(createRegistry())
  const page = (o: object) => ({
    id: 'home',
    title: 'H',
    slug: '/',
    root: {
      id: 'r',
      kind: 'column',
      children: [{ id: 't', kind: 'text', props: { runs: [] }, ...o }],
    },
  })
  const good = {
    slot: { grow: 1, basis: { n: 180, unit: 'px' }, align: 'end' },
    placement: { mode: 'front', x: 4, phone: { mode: 'normal' } },
    state: [{ name: 'open', values: 'on-off', initial: 'off' }],
    props: { runs: [{ text: 'a' }, { br: true }] },
  }
  assert.deepEqual(ok(page(good)).errors, [])
  for (const [bad, path] of [
    [{ slot: { basis: 180 } }, 'slot/basis'],
    [{ slot: { cols: 40 } }, 'slot/cols'],
    [{ placement: { mode: 'top' } }, 'placement/mode'],
    [{ state: [{ name: 'open', values: ['a', 'b'] }] }, 'state/0'],
    [{ props: { runs: ['a'] } }, 'props/runs/0'],
  ] as const)
    assert.ok(
      ok(page(bad)).errors.some(e => e.instancePath.endsWith(path)),
      path,
    )
})

test('the schema says that a row stacks on a phone, and how to keep it', () => {
  const defs = authoringSchema(createRegistry()).$defs as Record<
    string,
    { description: string }
  >
  assert.match(defs['kind.row']!.description, /600 px.*"phone"/)
  assert.equal(defs['kind.column']!.description, 'Stack')
})

test('the forms of a list and its rows have a shape, and the schema and the validator agree on each', () => {
  const ok = check(trainsReg)
  const list = () => trains([said('t', 'code')])
  const press = (d: object, more: object = {}) => ({
    id: 'b',
    name: 'B',
    slot: {},
    kind: 'button',
    props: { label: 'B' },
    on: [{ on: 'click', do: d }],
    ...more,
  })
  const find = (d: object) => ({
    id: 'f',
    name: 'F',
    slot: {},
    kind: 'field',
    props: { label: 'F', input: 'search' },
    on: [{ on: 'change', do: d }],
  })
  const count = (bind: object) => ({
    id: 'n',
    name: 'N',
    slot: {},
    kind: 'text',
    props: { level: 'p', runs: [{ text: '', bind }] },
  })
  const when = (is: unknown) =>
    trains([said('t', 'code')], {
      style: { when: [{ state: 'item.seats', is, decl: { opacity: 0.5 } }] },
    } as never)
  const cases: [string, object[], boolean][] = [
    ['when a number', [when(4)], true],
    ['when a list', [when([4])], false],
    [
      'filter',
      [find({ filter: 'trains', field: ['code', 'to'] }), list()],
      true,
    ],
    [
      'filter by a number',
      [find({ filter: 'trains', field: 4 }), list()],
      false,
    ],
    [
      'filter is',
      [press({ filter: 'trains', field: 'seats', is: 4 }), list()],
      true,
    ],
    [
      'filter bound',
      [press({ filter: 'trains', field: 'seats', bound: 'most' }), list()],
      false,
    ],
    [
      'sort',
      [press({ sort: 'trains', field: 'code', dir: 'desc' }), list()],
      true,
    ],
    [
      'sort dir',
      [press({ sort: 'trains', field: 'code', dir: 'down' }), list()],
      false,
    ],
    [
      'count',
      [count({ from: 'list', list: 'trains', field: 'shown' }), list()],
      true,
    ],
    [
      'count of a field',
      [count({ from: 'list', list: 'trains', field: 'code' }), list()],
      false,
    ],
    [
      'count of no list',
      [count({ from: 'list', field: 'shown' }), list()],
      false,
    ],
    [
      'each',
      [
        trains([said('t', 'code'), details()]),
        sheet([
          {
            ...said('h', 'to'),
            props: { level: 'h2', runs: [{ text: '', bind: item('to') }] },
          },
        ]),
      ],
      true,
    ],
    [
      'disabled by the row',
      [
        trains([
          {
            ...press({ value: 'train', to: item('code') }),
            bind: { disabled: item('full') },
          } as never,
        ]),
      ],
      true,
    ],
  ]
  for (const [what, children, good] of cases) {
    const doc = emptySite('T', LOOK)
    doc.values = [{ name: 'train', type: 'text', initial: '', keep: 'view' }]
    doc.pages[0]!.root.children = children as Node[]
    const said = validateSite(doc, trainsReg)
    assert.equal(said.length === 0, good, `${what} ${JSON.stringify(said)}`)
    const r = ok({
      root: { kind: 'column', children: JSON.parse(JSON.stringify(children)) },
    })
    assert.equal(r.ok, good, `${what} ${JSON.stringify(r.errors.at(-1))}`)
  }
})

test('every key the validator accepts on a site, a page, a node, a look and a language is in the schema', () => {
  type Shape = { properties: Record<string, Shape>; items: Shape }
  const { $defs } = authoringSchema(createRegistry()) as unknown as {
    $defs: Record<string, Shape>
  }
  const site = $defs.site!.properties
  const language = site.languages!.items.properties
  // a folder holds its pieces in files of their own, the definition of each kind has its props and style, and only a surface takes `action`
  const elsewhere = ['components', 'props', 'style', 'action']
  for (const [name, keys, has] of [
    ['site', TOP_KEYS, site],
    ['page', PAGE_KEYS, $defs.page!.properties],
    ['node', NODE_KEYS, $defs.plainNode!.properties],
    ['look', LOOK_KEYS, site.look!.properties],
    ['language', LANGUAGE_KEYS, language],
    ['labels', LABEL_KEYS, language.labels!.properties],
  ] as const)
    assert.deepEqual(
      [...keys].filter(k => !elsewhere.includes(k) && !Object.hasOwn(has, k)),
      [],
      name,
    )
  for (const [name, def] of Object.entries($defs))
    if (
      ['site', 'culm', 'page', 'piece', 'block', 'data', 'island'].includes(
        name,
      )
    )
      assert.ok(def.properties.$schema, name)
})
