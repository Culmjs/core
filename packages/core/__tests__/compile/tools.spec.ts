import { SITE_PARTS } from '../../src/compile/siteParts.ts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { toElements } from '../../src/compile/elements.ts'
import type { ElementCtx } from '../../src/compile/elementsBase.ts'
import { jsonText, writeHtml, type HtmlNode } from '../../src/compile/html.ts'
import { buildIdentity } from '../../src/compile/identity.ts'
import { compilePage, prepare } from '../../src/compile/page.ts'
import { compileSite, type CompiledSite } from '../../src/compile/site.ts'
import { compileSubtree } from '../../src/compile/subtree.ts'
import { policyMeta } from '../../src/compile/gpuPolicy.ts'
import { lowerTools, toolMarks } from '../../src/compile/tools.ts'
import { toolPlans, type ToolPlan } from '../../src/validate/index.ts'
import { ACT_EVENT, API_VERSION, type SiteDocument } from '../../src/index.ts'
import type { Node } from '../../src/index.ts'
import { integrityOf } from '../../src/registry/island.ts'
import { counter, island, registryWith } from '../islandKit.ts'
import {
  agentRegistry,
  node,
  pressTool,
  siteWith,
  stateful,
  text,
  twoPages,
} from '../kit.ts'

const plan = (name: string, x: Partial<ToolPlan> = {}): ToolPlan => ({
  name,
  description: `Does ${name}.`,
  input: { type: 'object', properties: {} },
  class: 'page',
  node: name,
  kind: 'click',
  live: false,
  params: [],
  ...x,
})
const marked = (t?: string, tf?: string): HtmlNode => ({
  tag: 'div',
  attrs: { 'data-t': t, 'data-tf': tf },
})
/** The element of a form's tool: with its spam trap. */
const trapping = (t: string): HtmlNode => ({
  ...marked(t),
  children: [{ tag: 'label', attrs: { class: 's-trap' } }],
})
const tree = (...children: HtmlNode[]): HtmlNode => ({ tag: 'div', children })
const read = (out: ReturnType<typeof lowerTools>) =>
  JSON.parse(out!.node.raw!.content) as Record<string, unknown>[]

const ctx = (extra: Partial<ElementCtx> = {}): ElementCtx => ({
  doc: { pages: [] } as ElementCtx['doc'],
  links: { page: s => s, file: s => s, form: () => '/_forms' },
  mode: 'live',
  parts: SITE_PARTS,
  classOf: new Map(),
  ...extra,
})
const kinded = (
  id: string,
  kind: Node['kind'],
  x: Partial<Node> = {},
): Node => ({ id, kind, name: id, slot: {}, ...x })
const drawn = (w: Node, plans: ToolPlan[], extra: Partial<ElementCtx> = {}) =>
  toElements(w, ctx({ ...toolMarks(plans), ...extra }))!

test('toolMarks maps a node to its tool names and its firing node to the names it fires', () => {
  const { tools, fires } = toolMarks([
    plan('a', { node: 'isl', kind: 'act' }),
    plan('b', { node: 'isl', kind: 'act' }),
    plan('c', { node: 'out', kind: 'trigger', fire: 'go' }),
  ])
  assert.deepEqual(
    [...tools],
    [
      ['isl', 'a b'],
      ['out', 'c'],
    ],
  )
  assert.deepEqual([...fires], [['go', 'c']])
})

test('the table holds every key of its kind, in order', () => {
  const input = {
    type: 'object' as const,
    properties: { q: { type: 'string' as const, description: 'Words' } },
  }
  const q = [{ name: 'q', by: 'key' as const, value: 'k1' }]
  const plans = [
    plan('click', { state: 'tab' }),
    plan('scroll'),
    plan('live', {
      kind: 'form',
      class: 'send',
      live: true,
      confirm: 'visitor',
      input,
      params: q,
    }),
    plan('posted', {
      kind: 'form',
      class: 'send',
      params: [{ name: 'email', by: 'name', value: 'email' }],
    }),
    plan('lazy', { kind: 'trigger', class: 'read', live: true, fire: 'go' }),
    plan('act', { kind: 'act', class: 'read', act: 'its_own' }),
    plan('told', { kind: 'trigger', live: true, fire: 'go', returns: 'text' }),
  ]
  const out = lowerTools(
    tree(
      marked('click scroll live posted lazy act told'),
      marked(undefined, 'lazy told'),
    ),
    plans,
  )
  const empty = { type: 'object', properties: {} }
  const rest = (n: string, h: object, k: string) => ({
    n,
    d: `Does ${n}.`,
    i: empty,
    h,
    k,
  })
  const sends = { consequentialHint: true }
  const reads = { readOnlyHint: true }
  const words = { untrustedContentHint: true }
  const open = ':enabled:not(.s-trap *)'
  const expected = [
    { ...rest('click', {}, 'c'), s: 'data-s-tab' },
    rest('scroll', {}, 'c'),
    {
      m: {
        ...rest('live', sends, 'f'),
        i: input,
        w: 1,
        l: 1,
        p: { q: `[data-key="k1"]${open}` },
      },
    },
    { ...rest('posted', sends, 'f'), p: { email: `[name="email"]${open}` } },
    { ...rest('lazy', reads, 't'), l: 1 },
    { ...rest('act', { ...reads, ...words }, 'a'), a: { name: 'its_own' } },
    { m: { ...rest('told', words, 't'), l: 1, x: '' } },
  ]
  assert.equal(out!.node.raw!.content, JSON.stringify(expected))
  assert.deepEqual(
    { ...out!.node, raw: out!.node.raw!.kind },
    {
      tag: 'script',
      attrs: { type: 'application/json', id: 'culm-tools' },
      raw: 'json',
    },
  )
})

test('how a parameter’s field is found: its key on a live form, its posted name on a static one', () => {
  const field = (id: string, props: Record<string, unknown>) =>
    kinded(id, 'field', { props: props as never })
  const doc = siteWith(
    [
      kinded('live', 'form', {
        tool: { name: 'save', description: 'Save.' },
        live: { source: 'read', load: 'submit', send: { q: { field: 'k1' } } },
        children: [field('a', { key: 'k1', name: 'email', label: 'Words' })],
      }),
      kinded('posted', 'form', {
        tool: { name: 'contact', description: 'Write to us.' },
        children: [field('b', { key: 'k2', label: 'Your name' })],
      }),
    ],
    {
      backends: [{ name: 'api', url: 'https://api.example.com' }],
      liveSources: [{ name: 'read', backend: 'api', path: '/r' }],
    },
  )
  const plans = toolPlans(doc, registryWith(counter()), 'home')
  const out = lowerTools(tree(marked('save contact')), plans)
  assert.deepEqual(
    read(out).map(e => [e.n, e.p]),
    [
      ['save', { q: '[data-key="k1"]:enabled:not(.s-trap *)' }],
      ['contact', { name: '[name="name"]:enabled:not(.s-trap *)' }],
    ],
  )
})

test('data-t lands on the outer element of a button, a form, a box, a list and an in-page island', () => {
  const kids = [node('row', 'column', [])]
  const cases: Node[] = [
    kinded('n', 'button', { props: { label: 'Go' } }),
    kinded('n', 'form', { children: [] }),
    kinded('n', 'box'),
    kinded('n', 'list', { children: kids }),
  ]
  for (const w of cases) {
    const e = drawn(w, [plan('t', { node: 'n' })])
    assert.equal(e.attrs!['data-t'], 't', w.kind)
    assert.equal(writeHtml(e).match(/data-t=/g)?.length, 1, w.kind)
  }
  const registry = registryWith(counter())
  const two = ['a', 'b'].map(n => plan(n, { node: 'chart', kind: 'act' }))
  const e = drawn(island('chart'), two, {
    islands: new Map(registry.islands().map(i => [i.name, i])),
  })
  assert.equal(e.attrs!['data-i'], 'counter')
  assert.equal(e.attrs!['data-t'], 'a b')
  assert.equal(writeHtml(e).match(/data-t=/g)?.length, 1)
})

test('data-tf is on the firing node', () => {
  const root = node('r', 'column', [
    node('out', 'column', []),
    kinded('go', 'button', { props: { label: 'Go' } }),
  ])
  const html = writeHtml(
    drawn(root, [plan('t', { node: 'out', fire: 'go', kind: 'trigger' })]),
  )
  assert.match(html, /<div data-t="t">/)
  assert.match(html, /<button data-tf="t" type="button">Go<\/button>/)
})

test('a plan whose element was not written is left out; none written gives undefined', () => {
  const plans = [
    plan('here'),
    plan('gone'),
    // a trigger-loaded tool needs both its element and the one that fires it
    plan('unfired', { kind: 'trigger', live: true, fire: 'go' }),
    plan('unloaded', { kind: 'trigger', live: true, fire: 'go' }),
  ]
  const root = tree(tree(marked('here unfired')), marked(undefined, 'unloaded'))
  assert.deepEqual(
    read(lowerTools(root, plans)).map(e => e.n),
    ['here'],
  )
  assert.equal(lowerTools(tree(marked('other')), plans), undefined)
  assert.equal(lowerTools(tree(), []), undefined)
})

test('table_cannot_break_out', () => {
  const label = '</script><script>x()</script> <!--   é'
  const input = {
    type: 'object' as const,
    properties: { q: { type: 'string' as const, description: label } },
  }
  const out = lowerTools(tree(marked('a')), [
    plan('a', { description: label, input }),
  ])!
  const html = writeHtml(tree(marked('a'), out.node))
  assert.equal(html.match(/<script/gi)?.length, 1)
  assert.equal(html.match(/<\/script/gi)?.length, 1)
  assert.ok(!html.includes('<!--'))
  const text = /<script [^>]*>(.*)<\/script>/s.exec(html)![1]!
  const [entry] = JSON.parse(text)
  assert.equal(entry.d, label)
  assert.equal(entry.i.properties.q.description, label)
})

test('bytes is the UTF-8 length of the JSON text as written', () => {
  const out = lowerTools(tree(marked('a')), [
    plan('a', { description: 'Café <b> — 東京' }),
  ])!
  const text = jsonText(out.node.raw!.content)
  assert.ok(writeHtml(out.node).includes(`>${text}</script>`))
  assert.equal(out.bytes, Buffer.byteLength(text, 'utf8'))
  assert.notEqual(out.bytes, Buffer.byteLength(out.node.raw!.content, 'utf8'))
})

test('component_part_id', () => {
  const registry = registryWith(counter())
  const part = kinded('part', 'button', {
    props: { label: 'Go' },
    tool: { name: 'go', description: 'Go.' },
    on: [{ on: 'click', do: { scrollTo: 'part' } }],
  })
  const doc = siteWith(
    [kinded('u1', 'instance' as Node['kind'], { component: 'card' })],
    {
      components: [
        {
          id: 'card',
          name: 'Card',
          root: node('root', 'column', [part]),
          props: [],
          variants: [],
        },
      ],
    },
  )
  const plans = toolPlans(doc, registry, 'home')
  assert.deepEqual(
    plans.map(p => p.node),
    ['u1.part'],
  )
  const p = prepare(
    doc,
    [doc.pages[0]!.root],
    {
      registry,
      links: { page: s => s, file: s => s },
    },
    undefined,
    undefined,
    undefined,
    SITE_PARTS,
  )
  const root = toElements(p.trees[0]!, ctx({ ...toolMarks(plans), ids: true }))!
  assert.match(
    writeHtml(root),
    /<button[^>]* data-id="u1\.part"[^>]* data-t="go"/,
  )
  assert.deepEqual(
    read(lowerTools(root, plans)).map(e => e.n),
    ['go'],
  )
})

test('with no marks given, an element is drawn as before', () => {
  const islands = new Map(
    registryWith(counter())
      .islands()
      .map(i => [i.name, i]),
  )
  const cell = kinded('c', 'table-cell')
  const root = node('r', 'column', [
    kinded('go', 'button', { props: { label: 'Go' } }),
    kinded('f', 'form', { children: [] }),
    island('chart'),
    kinded('l', 'list', { children: [node('row', 'column', [])] }),
    kinded('tb', 'table', {
      children: [kinded('tr', 'table-row', { children: [cell] })],
    }),
  ])
  const html = (extra: Partial<ElementCtx>) =>
    writeHtml(toElements(root, ctx({ islands, ...extra }))!)
  const before = html({})
  for (const tag of ['<button', '<form', 'data-i="counter"', '<ul', '<table'])
    assert.ok(before.includes(tag), `${tag} in ${before}`)
  assert.ok(!/data-tf?=/.test(before))
  assert.equal(html(toolMarks([])), before)
})

// The page compiler: a two-page site, its home page offering one click tool, and the plug-in `agent` with or without a tool script.
const SCRIPT = 'void 0'
const scripted = () => agentRegistry(SCRIPT)
const plain = () => agentRegistry()
const AGENT = scripted().toolScript()!
const toolSite = (
  home: Node[] = [pressTool('go')],
  more: Partial<SiteDocument> = {},
): SiteDocument =>
  twoPages(home, [text('words', 'About us')], {
    agents: { tools: true },
    navigation: 'swap',
    ...more,
  })
const off = (doc: SiteDocument): SiteDocument => ({
  ...doc,
  agents: undefined,
})
const links = { page: (s: string) => s, file: (s: string) => s }
const site = (doc: SiteDocument, registry = scripted()) =>
  compileSite(doc, { registry, links })
const file = (s: CompiledSite, path: string) =>
  s.files.find(f => f.path === path)?.content ?? ''
const shipped = (s: CompiledSite) => ({
  files: s.files,
  policy: s.policy,
  manifest: s.manifest,
  problems: s.problems,
})
/** A compiled site as it was before tools: equal to `site` in every file, its policy and its manifest, and carrying no table. */
const unchanged = (s: CompiledSite, today: CompiledSite) => {
  assert.deepEqual(shipped(s), shipped(today))
  assert.deepEqual(s.toolPages, [])
  for (const f of s.files)
    assert.ok(!/culm-tools|data-tf?=|agent\.js/.test(f.content), f.path)
}
const withoutPolicy = (html: string, s: CompiledSite) =>
  html.replace(policyMeta(s.policy), '')

test('emission: tools off, with or without a tool script, is the build of today', () => {
  const today = site(off(toolSite()), plain())
  assert.deepEqual(today.problems, [])
  unchanged(today, today)
  unchanged(site(off(toolSite()), scripted()), today)
})

test('emission: tools on and no tool script is the build of today, with or without a tool on a page', () => {
  unchanged(site(toolSite(), plain()), site(off(toolSite()), plain()))
  const none = toolSite([text('t', 'Hi')])
  unchanged(site(none, plain()), site(off(none), plain()))
})

test('emission: tools on, a tool script and no page with a drawn tool ships nothing', () => {
  const none = toolSite([text('t', 'Hi')])
  unchanged(site(none), site(none, plain()))
  // the only tool page is off: it is not built
  const dark = toolSite()
  dark.pages[0] = { ...dark.pages[0]!, on: false }
  const s = site(dark)
  assert.deepEqual(s.toolPages, [])
  unchanged({ ...s, problems: [] }, { ...site(dark, plain()), problems: [] })
})

test('emission: tools on and a tool script ship the table, the marks, and the tag on the page with a tool, which changes in place', () => {
  const s = site(toolSite())
  assert.deepEqual(s.problems, [])
  const home = file(s, 'index.html')
  assert.match(home, /<html lang="en" data-n="1">/)
  // the table is the last thing in what a page change replaces
  assert.match(
    home,
    /<script type="application\/json" id="culm-tools">[^<]*<\/script><\/div><script/,
  )
  // a site that loads every page in full has it after that
  const whole = file(
    site(toolSite(undefined, { navigation: undefined })),
    'index.html',
  )
  assert.ok(whole.indexOf('id="culm-tools"') > whole.lastIndexOf('</div>'))
  assert.match(home, /<button [^>]*data-t="go"[^>]*>go<\/button>/)
  const table =
    /<script type="application\/json" id="culm-tools">(.*?)<\/script>/.exec(
      home,
    )
  assert.deepEqual(
    JSON.parse(table![1]!).map((e: { n: string }) => e.n),
    ['go'],
  )
  assert.ok(
    home.includes(
      `<script defer src="/_culm/agent.js" integrity="${AGENT.integrity}"></script>`,
    ),
  )
  assert.equal(file(s, '_culm/agent.js'), SCRIPT)
  assert.ok(file(s, '_headers').includes(`'${AGENT.integrity}'`))
  assert.ok(s.policy.includes(`'${AGENT.integrity}'`))
  assert.deepEqual(s.toolPages, [
    { id: 'home', tableBytes: Buffer.byteLength(table![1]!) },
  ])
})

test('emission: a page with no tool, on a site whose other page has one, differs only in its policy tag', () => {
  const s = site(toolSite())
  const today = site(toolSite(), plain())
  const about = file(s, 'about/index.html')
  assert.match(about, /<html lang="en" data-n="1">/)
  assert.ok(about.includes(AGENT.integrity))
  assert.notEqual(about, file(today, 'about/index.html'))
  assert.equal(
    withoutPolicy(about, s),
    withoutPolicy(file(today, 'about/index.html'), today),
  )
})

test('the tool tag sits after the live tag and before the island tags', () => {
  const reg = registryWith(counter(), 'in-page', {
    runs: ['build', 'browser'],
    toolScript: { code: SCRIPT, table: 2 },
  })
  const home = [
    pressTool('go'),
    {
      ...node('out', 'column', []),
      live: { source: 'read', load: 'view' },
    } as Node,
    island('chart'),
  ]
  const s = site(
    toolSite(home, {
      backends: [{ name: 'api', url: 'https://api.example.com' }],
      liveSources: [{ name: 'read', backend: 'api', path: '/r' }],
    }),
    reg,
  )
  assert.deepEqual(s.problems, [])
  const srcs = [
    ...file(s, 'index.html').matchAll(
      /<script[^>]*(?:id="culm-[a-z]+"|src="([^"]+)")/g,
    ),
  ].map(m => m[1] ?? m[0].match(/id="([^"]+)"/)![1])
  assert.deepEqual(srcs.slice(0, 5), [
    'culm-tools',
    'culm-live',
    '/_culm/live.js',
    '/_culm/nav.js',
    '/_culm/agent.js',
  ])
  assert.ok(
    srcs.slice(5).length > 0 && srcs.slice(5).every(x => x!.includes('island')),
    String(srcs),
  )
})

test('the second tool script is on the pages that need it only, before the first; every page has its hash', async () => {
  const both = agentRegistry(SCRIPT, 'void 1')
  const doc = toolSite(
    [
      kinded('f', 'form', {
        tool: { name: 'start', description: 'Start.', returns: ['ref'] },
        live: {
          source: 'read',
          load: 'submit',
          then: [{ store: 'ref', field: 'id' }],
        },
        children: [],
      }),
    ],
    {
      backends: [{ name: 'api', url: 'https://api.example.com' }],
      liveSources: [{ name: 'read', backend: 'api', path: '/r' }],
      values: [{ name: 'ref', type: 'text', initial: '', keep: 'view' }],
    },
  )
  doc.pages[1]!.root.children!.push(pressTool('go'))
  const s = site(doc, both)
  assert.deepEqual(s.problems, [])
  const { more } = both.toolScript()!
  const [home, about] = [file(s, 'index.html'), file(s, 'about/index.html')]
  assert.ok(
    home.includes(
      `</script><script defer src="/_culm/agent-tools.js" integrity="${more!.integrity}"></script><script defer src="/_culm/agent.js"`,
    ),
  )
  assert.deepEqual(
    JSON.parse(/id="culm-tools">(.*?)<\/script>/.exec(home)![1]!).map(
      (e: { m?: { v: unknown } }) => e.m?.v,
    ),
    [[['ref'], []]],
  )
  assert.ok(!about.includes('agent-tools.js"'))
  assert.ok(s.policy.includes(`'${more!.integrity}'`))
  assert.ok(about.includes(more!.integrity))
  assert.equal(file(s, '_culm/agent-tools.js'), 'void 1')
  assert.deepEqual(
    s.toolPages.map(p => [p.id, p.more]),
    [
      ['home', true],
      ['about', undefined],
    ],
  )
  // the build is another when only the second script is
  const id = (r: typeof both) => buildIdentity(doc, { rows: {} }, r)
  assert.notEqual(await id(both), await id(agentRegistry(SCRIPT, 'void 2')))
  // a plug-in with one script cannot run it
  assert.deepEqual(
    site(doc).problems.map(p => p.message),
    [
      'The page "home" has a tool that needs the second tool script, and plug-in "agent" has none.',
    ],
  )
})

test('a tool that follows a link holds the address the page writes, and is left out with a link that leads nowhere', () => {
  const link = { page: '/about' }
  const goes = (id: string, x: Partial<Node>) =>
    kinded(id, 'button', {
      tool: { name: id, description: 'Go.' },
      ...x,
      props: { label: id, ...x.props },
    })
  const home = [
    goes('linked', { props: { link } }),
    goes('part', { props: { link: { url: '#w-linked' } } }),
    goes('click', { on: [{ on: 'click', do: { goTo: link } }] }),
    kinded('box', 'box', {
      tool: { name: 'box', description: 'Go.' },
      props: { link },
    }),
    kinded('pic', 'image', {
      tool: { name: 'pic', description: 'Go.' },
      props: { link, src: '/a.png', alt: 'A' },
    }),
  ]
  const both = agentRegistry(SCRIPT, 'void 1')
  const at = (doc: SiteDocument) => {
    const s = site(doc, both)
    const table = /id="culm-tools">(.*?)<\/script>/.exec(file(s, 'index.html'))
    return table
      ? (JSON.parse(table[1]!) as { m: { n: string; g: string } }[]).map(
          ({ m }) => [m.n, m.g],
        )
      : []
  }
  assert.deepEqual(at(toolSite(home)), [
    ['linked', '/about'],
    ['part', '#w-linked'],
    ['click', '/about'],
    ['box', '/about'],
    ['pic', '/about'],
  ])
  const dark = toolSite(home)
  dark.pages[1]!.on = false
  assert.deepEqual(at(dark), [['part', '#w-linked']])
})

test('a header or footer tool is on every page, and every page changes in place', () => {
  for (const strip of ['header', 'footer'] as const) {
    const doc = toolSite([text('t', 'Hi')])
    doc[strip] = { ...doc[strip], children: [pressTool('menu')] }
    const s = site(doc)
    assert.deepEqual(s.problems, [], strip)
    for (const path of ['index.html', 'about/index.html']) {
      assert.match(file(s, path), /data-n="1"/, path)
      assert.match(file(s, path), /id="culm-tools"/, path)
      assert.match(
        file(s, path),
        new RegExp(`<${strip}[^>]*>.*data-t="menu".*</${strip}>`),
        path,
      )
    }
    assert.deepEqual(
      s.toolPages.map(p => p.id),
      ['home', 'about'],
      strip,
    )
  }
  const doc = toolSite([text('t', 'Hi')])
  doc.header = { ...doc.header, children: [pressTool('menu')] }
  const s = site(doc)
  assert.deepEqual(
    s.toolPages.map(p => p.id),
    ['home', 'about'],
  )
  assert.deepEqual(
    s.manifest.scripts.find(x => x.name === 'tool'),
    {
      name: 'tool',
      bytes: AGENT.bytes,
      pages: ['home', 'about'],
    },
  )
})

test('a header hidden on every layout cannot hold a tool; one hidden on a layout still offers it', () => {
  const doc = toolSite([text('t', 'Hi')])
  doc.header = {
    ...doc.header,
    style: { base: { hidden: true } },
    children: [pressTool('menu')],
  }
  assert.ok(site(doc).problems.some(p => p.code === 'INVALID_NODE'))
  doc.header = { ...doc.header, style: undefined, hide: { phone: true } }
  const s = site(doc)
  assert.deepEqual(s.problems, [])
  assert.match(file(s, 'about/index.html'), /id="culm-tools"/)
})

test('edit and measure modes, and a subtree, get no table, no marks and no script', () => {
  const doc = toolSite()
  for (const mode of ['edit', 'measure'] as const) {
    const r = compilePage(doc, 'home', { registry: scripted(), links, mode })
    assert.ok(r.ok, mode)
    assert.ok(!/culm-tools|data-tf?=|agent\.js/.test(r.html), mode)
    assert.ok(!r.scripts.some(x => x.name === 'tool'), mode)
    assert.ok(!(r.assets ?? []).some(a => a.path === AGENT.path), mode)
    assert.equal(r.stats.toolTableBytes, undefined)
  }
  const sub = compileSubtree(doc, 'home', 'go', { registry: scripted(), links })
  assert.ok(sub.ok)
  assert.ok(!/data-tf?=/.test(sub.html))
})

test('the tool script is a file: written as its bytes, and a closing script tag in it never reaches the page', () => {
  for (const code of ['"</script><script>x()</script>"', 'x="\ud800"']) {
    const reg = agentRegistry(code)
    const r = compilePage(toolSite(), 'home', { registry: reg, links })
    assert.ok(r.ok)
    const asset = r.assets!.find(a => a.path === '_culm/agent.js')!
    assert.equal(asset.content, code)
    assert.equal(
      integrityOf(new TextEncoder().encode(asset.content)),
      reg.toolScript()!.integrity,
    )
    assert.equal(
      r.html.match(/<\/script/g)?.length,
      r.html.match(/<script/g)?.length,
    )
    assert.ok(!r.html.includes('x()'))
    assert.deepEqual(
      r.scripts.find(x => x.name === 'tool'),
      {
        name: 'tool',
        src: '/_culm/agent.js',
        integrity: reg.toolScript()!.integrity,
      },
    )
    assert.equal(r.stats.scriptBytes.tool, reg.toolScript()!.bytes)
  }
})

test('a component root fires a trigger-loaded tool by the id of its use, and its part is found by the composed id', () => {
  // a component's trigger reaches only its own tree, and a load is fired by a click or a submit: the root is a form that loads the part it holds
  const out: Node = {
    ...node('out', 'column', []),
    tool: { name: 'refresh', description: 'Load again.' },
    live: { source: 'read', load: 'trigger' },
  }
  const root: Node = {
    ...node('box', 'column', [
      out,
      {
        id: 'go',
        kind: 'button',
        name: 'go',
        slot: {},
        props: { label: 'Go' },
      },
    ]),
    kind: 'form',
    on: [{ on: 'submit', do: { load: 'out' } }],
  }
  const doc = toolSite(
    [{ id: 'u1', kind: 'instance', name: 'u1', slot: {}, component: 'card' }],
    {
      backends: [{ name: 'api', url: 'https://api.example.com' }],
      liveSources: [{ name: 'read', backend: 'api', path: '/r' }],
      components: [{ id: 'card', name: 'Card', root, props: [], variants: [] }],
    },
  )
  const plans = toolPlans(doc, scripted(), 'home')
  assert.deepEqual(
    plans.map(p => [p.node, p.fire]),
    [['u1.out', 'u1']],
  )
  const r = compilePage(doc, 'home', { registry: scripted(), links })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.match(
    r.html,
    /<form [^>]*data-tf="refresh"[^>]*>.*<div [^>]*id="w-u1.out"[^>]*data-t="refresh"/,
  )
  const table = /id="culm-tools">(.*?)<\/script>/.exec(r.html)!
  assert.deepEqual(
    JSON.parse(table[1]!).map((e: { n: string }) => e.n),
    ['refresh'],
  )
})

test('pins of API version 2: what core writes and the tool script reads', () => {
  assert.equal(API_VERSION, 2)
  assert.equal(ACT_EVENT, 'culm-act')
  // the source and not the minified text, where a word that others begin with may be written in two parts
  assert.match(
    readFileSync(
      new URL('../../src/scripts/liveHost.ts', import.meta.url),
      'utf8',
    ),
    /'data-s-live', e\._L \? 'sending' : 'loading'/,
  )
  const out = lowerTools(tree(marked('a'), marked(undefined, 'a')), [
    plan('a', {
      kind: 'trigger',
      live: true,
      fire: 'f',
      confirm: 'visitor',
      params: [{ name: 'q', by: 'key', value: 'k' }],
      state: 's',
      act: 'own',
      returns: 'text',
    }),
  ])!
  assert.deepEqual(out.node.attrs, {
    type: 'application/json',
    id: 'culm-tools',
  })
  // the second script unwraps it
  assert.deepEqual(Object.keys(read(out)[0]!.m as object), [
    'n',
    'd',
    'i',
    'h',
    'k',
    'a',
    'w',
    'o',
    'l',
    'p',
    's',
    'x',
  ])
  assert.deepEqual(Object.keys(toolMarks([]) as object), [
    'tools',
    'fires',
    'changes',
    'picks',
  ])
  const field = (id: string, props: Record<string, unknown>): Node => ({
    id,
    kind: 'field',
    name: id,
    slot: {},
    props: props as never,
  })
  const doc = toolSite(
    [
      {
        id: 'posted',
        kind: 'form',
        name: 'posted',
        slot: {},
        tool: { name: 'contact', description: 'Write to us.' },
        children: [
          field('n', { key: 'k2', name: 'email', label: 'Email' }),
          {
            id: 'send',
            kind: 'button',
            name: 'send',
            slot: {},
            props: { label: 'Send' },
          } as Node,
        ],
      },
      {
        id: 'live',
        kind: 'form',
        name: 'live',
        slot: {},
        tool: { name: 'save', description: 'Save.' },
        live: { source: 'read', load: 'submit', send: { q: { field: 'k1' } } },
        children: [field('a', { key: 'k1', label: 'Words' })],
      },
      stateful(),
      {
        ...node('out', 'column', []),
        tool: { name: 'refresh', description: 'Load again.' },
        live: { source: 'read', load: 'trigger' },
      },
      {
        id: 'more',
        kind: 'button',
        name: 'more',
        slot: {},
        props: { label: 'More' },
        on: [{ on: 'click', do: { load: 'out' } }],
      },
    ],
    {
      backends: [{ name: 'api', url: 'https://api.example.com' }],
      liveSources: [{ name: 'read', backend: 'api', path: '/r' }],
    },
  )
  const r = compilePage(doc, 'home', {
    registry: scripted(),
    links: { ...links, form: () => '/_forms' },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  for (const pin of [
    'id="culm-tools"',
    'data-t="contact"',
    'data-tf="refresh"',
    'name="email"',
    'type="submit"',
    'data-key="k1"',
    'data-s-live',
    'data-s-tab',
  ])
    assert.ok(r.html.includes(pin), pin)
})

test('a page carries only the marks its table lists, and none without a table', () => {
  const api = {
    backends: [{ name: 'api', url: 'https://api.example.com' }],
    liveSources: [{ name: 'read', backend: 'api', path: '/r' }],
  }
  const gone = { showIf: { from: 'site' as const, field: 'show' } }
  const out = (x: Partial<Node> = {}): Node => ({
    ...node('out', 'column', []),
    tool: { name: 'refresh', description: 'Load again.' },
    live: { source: 'read', load: 'trigger' },
    ...x,
  })
  const go = (x: Partial<Node> = {}): Node => ({
    id: 'go',
    kind: 'button',
    name: 'go',
    slot: {},
    props: { label: 'Go' },
    on: [{ on: 'click', do: { load: 'out' } }],
    ...x,
  })
  // the firing node is not drawn; then the tool node is not, its firing node is
  for (const home of [
    [out(), go(gone)],
    [out(gone), go()],
  ]) {
    const doc = toolSite(home, api)
    const s = site(doc)
    assert.deepEqual(s.problems, [])
    unchanged(s, site(doc, plain()))
    // one listed tool beside the unlisted one: only the listed one is marked
    const both = site(toolSite([...home, pressTool('press')], api))
    const html = file(both, 'index.html')
    assert.deepEqual(html.match(/data-tf?="[^"]*"/g), ['data-t="press"'])
    assert.match(html, /id="culm-tools"/)
  }
})

test('an element with several acts keeps the names its table lists', () => {
  const root = tree(marked('a b c', 'b'), marked(undefined, 'z'))
  lowerTools(
    root,
    [
      plan('a', { kind: 'act' }),
      plan('b', { kind: 'trigger', fire: 'f' }),
      plan('c', { kind: 'act' }),
      plan('z', { kind: 'trigger', fire: 'f' }),
    ].filter(p => p.name !== 'c'),
  )
  assert.equal(
    writeHtml(root),
    '<div><div data-t="a b" data-tf="b"></div><div></div></div>',
  )
  const none = tree(marked('x', 'y'))
  assert.equal(lowerTools(none, [plan('q')]), undefined)
  assert.equal(writeHtml(none), '<div><div></div></div>')
})

test('only a tool that returns text carries x in the table: the words of the spam trap in its node, if any', () => {
  const lazy = { kind: 'trigger', class: 'read', live: true } as const
  const out = lowerTools(
    tree(trapping('a b'), marked('c'), marked(undefined, 'a b c')),
    [
      plan('a', { ...lazy, fire: 'go', returns: 'text' }),
      plan('b', { ...lazy, fire: 'go' }),
      plan('c', { ...lazy, fire: 'go', returns: 'text' }),
    ],
  )
  assert.deepEqual(
    // the second script answers with the text, so its entry is wrapped
    read(out)
      .map(e => (e.m ?? e) as Record<string, unknown>)
      .map(e => [e.n, e.x]),
    [
      ['a', 'Leave this empty'],
      ['b', undefined],
      // a list may say the same words, and keeps them
      ['c', ''],
    ],
  )
  const one = [plan('a', { ...lazy, fire: 'go', returns: 'text' })]
  const root = () => tree(trapping('a'), marked(undefined, 'a'))
  assert.equal(
    (read(lowerTools(root(), one, 'Laisser vide'))[0]!.m as { x: string }).x,
    'Laisser vide',
  )
})

test("an act input's enum and bounds reach the table", () => {
  const [, start, , tone] = counter().settings!
  const reg = registryWith(
    counter({
      acts: [
        {
          name: 'pick',
          description: 'Picks.',
          class: 'page',
          input: [tone!, start!],
        },
      ],
    }),
  )
  const doc = twoPages([island('chart', {}, { acts: ['pick'] })], [], {
    agents: { tools: true },
  })
  const plans = toolPlans(doc, reg, 'home')
  const out = lowerTools(tree(marked('pick')), plans)
  assert.deepEqual(read(out)[0]!.i, {
    type: 'object',
    properties: {
      tone: { type: 'string', description: 'Tone', enum: ['calm', 'bold'] },
      start: { type: 'number', description: 'Start', minimum: 0, maximum: 10 },
    },
  })
})

test('the scheme a tool sets is read from the class of the page, with no rows script', () => {
  const button = kinded('dark', 'button', {
    props: { label: 'Dark' },
    tool: { name: 'dark', description: 'Make it dark.' },
    on: [{ on: 'click', do: { scheme: 'dark' } }],
  })
  const html = file(site(toolSite([button])), 'index.html')
  assert.match(html, /"k":"c","s":"class\^=s-site"/)
  assert.match(html, /<div class="s-site s-scheme-\w+[ "]/)
  assert.ok(!html.includes('rows.js'))
})

test('a tool of a row button stands on the list once, and names up to 50 rows that are drawn with the page', () => {
  const p = plan('choose', {
    kind: 'act',
    node: 'go',
    rows: { list: 'rows', field: 'code' },
    input: {
      type: 'object',
      properties: { code: { type: 'string', description: 'Which row' } },
      required: ['code'],
    },
  })
  assert.deepEqual([...toolMarks([p]).tools], [['rows', 'choose']])
  assert.deepEqual([...toolMarks([p]).picks], [['go', 'choose']])
  const row = (n: string): HtmlNode => ({
    tag: 'button',
    attrs: {
      'data-l-on': `click:value:train:to:${encodeURIComponent(n)} click:load:w-book`,
      'data-r-tool': 'choose',
    },
  })
  const list = (rows: HtmlNode[], names = 'choose') =>
    tree({ tag: 'ul', attrs: { 'data-t': names }, children: rows })
  const many = Array.from({ length: 51 }, (_, i) => row(`N${i}`))
  const read1 = (rows: HtmlNode[]) =>
    read(lowerTools(list(rows), [p])) as unknown as [
      { a: object; i: { properties: { code: { enum?: string[] } } } },
    ]
  const [e] = read1([row('N 1'), row('é'), row('é')])
  assert.deepEqual(e.a, { name: 'choose', rows: 'code' })
  assert.deepEqual(e.i.properties.code.enum, ['N 1', 'é'])
  assert.equal(read1(many.slice(1))[0].i.properties.code.enum?.length, 50)
  assert.equal(read1(many)[0].i.properties.code.enum, undefined)
  // a live list has its rows later
  assert.equal(
    read1([
      {
        tag: 'button',
        attrs: {
          'data-r-tool': 'choose',
          'data-r-set': '["click:load:w-book",["train","code","text"]]',
        },
      },
    ])[0].i.properties.code.enum,
    undefined,
  )
  assert.equal(lowerTools(list([row('a')]), [p])!.rows, true)
  // a tool the table leaves out leaves no mark on the rows either
  const root = list([row('a')], 'other')
  lowerTools(root, [plan('other')])
  assert.ok(!writeHtml(root).includes('data-r-tool'))
})

test('the script for the tools of a surface is on a page that offers its act, after the others and outside appScripts', async () => {
  const TOOLS = 'void 2'
  const acts = [
    { name: 'counter', description: 'Now', class: 'send', changes: true },
  ] as const
  const reg = (tools = TOOLS) =>
    registryWith(
      counter({ surface: true, acts: [...acts], tools }),
      'in-page',
      {
        runs: ['build', 'browser'],
        toolScript: { code: SCRIPT, more: 'void 1', table: 2 },
      },
    )
  const doc = (props = {}) => {
    const d = toolSite([
      island('a', props, { acts: ['counter'] } as Partial<Node>),
    ])
    d.pages[1]!.root.children!.push(island('b'))
    return d
  }
  const s = site(doc(), reg())
  assert.deepEqual(s.problems, [])
  const srcs = (html: string) =>
    [...html.matchAll(/<script defer src="\/_culm\/([^"]+)"/g)].map(m => m[1])
  const tools = srcs(file(s, 'index.html'))
  assert.deepEqual(
    tools.filter(x => /agent|surface-tools/.test(x!)),
    ['agent-tools.js', 'agent.js', 'surface-tools.js'],
  )
  assert.equal(file(s, '_culm/surface-tools.js'), TOOLS)
  const hash = integrityOf(new TextEncoder().encode(TOOLS))
  assert.ok(s.policy.includes(`'${hash}'`))
  // a page may be changed to in place, so each knows the hash
  assert.ok(file(s, 'about/index.html').includes(hash))
  assert.ok(!file(s, 'about/index.html').includes('surface-tools.js'))
  assert.deepEqual(s.surface!.tools, { bytes: 6, limit: 4_000 })

  const sizes = (r: ReturnType<typeof reg>) => {
    const one = compilePage(doc(), 'home', { registry: r, links })
    assert.ok(one.ok)
    return one.stats.scriptBytes
  }
  assert.equal(sizes(reg(TOOLS + ';')).tool! - sizes(reg()).tool!, 1)
  assert.deepEqual(
    { ...sizes(reg(TOOLS + ';')), tool: 0 },
    { ...sizes(reg()), tool: 0 },
  )
  const id = (r: ReturnType<typeof reg>) =>
    buildIdentity(doc(), { rows: {} }, r)
  assert.notEqual(await id(reg()), await id(reg('void 3')))

  // no tools on the site, or a surface in a frame: no script
  assert.ok(
    !site(off(doc()), reg()).files.some(f => /surface-tools/.test(f.path)),
  )
  assert.ok(
    !site(doc({ run: 'framed' }), reg()).files.some(f =>
      /surface-tools/.test(f.path),
    ),
  )
})
