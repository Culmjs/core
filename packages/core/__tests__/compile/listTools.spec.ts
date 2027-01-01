import { brotliCompressSync } from 'node:zlib'
import '../asWritten.ts'
import assert from 'node:assert/strict'
import { withPattern } from '../withPattern.ts'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  BUDGETS,
  checkBudgets,
  compilePage,
  compileSite,
  type Node,
  type PageStats,
  type SiteDocument,
} from '../../src/index.ts'
import { itemsRegistry, node, siteWith, text } from '../kit.ts'
import {
  LIST_SCRIPT,
  NAV_SCRIPT,
  PAGE_SCRIPT,
  SCHEME_INTEGRITY,
  SCHEME_SCRIPT,
  TOOLS_SCRIPT,
} from '../../src/scripts/scriptsMin.ts'

const registry = itemsRegistry()
const plain = JSON.parse(
  readFileSync(new URL('./listTools-plain.json', import.meta.url), 'utf8'),
) as { rows: Record<string, unknown[]>; children: Node[] }
const data = { rows: plain.rows as never }
const compile = (doc: SiteDocument, mode: 'live' | 'edit' = 'live') => {
  const r = compilePage(doc, 'home', { registry, mode, data })
  assert.ok(r.ok, JSON.stringify(r.problems))
  return r
}
const sha = (s: string) =>
  `sha256-${createHash('sha256').update(s).digest('base64')}`

const rows = (id = 'rows', props: Node['props'] = {}): Node => ({
  ...node(id, 'list', [
    {
      ...node(`${id}it`, 'column', [
        text(`${id}tt`, '', {
          props: {
            level: 'p',
            runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
          },
        }),
      ]),
      bind: { tag: { from: 'item', field: 'themes' } },
    },
  ]),
  repeat: { source: 'items' },
  props,
})
const btn = (id: string, on: unknown[], props: Node['props'] = {}): Node => ({
  ...node(id, 'button'),
  props: { label: id, ...props },
  on: on as Node['on'],
})
const click = (d: object) => ({ on: 'click', do: d })
const bar: Node = {
  ...node('bar', 'box'),
  on: [{ on: 'scroll', do: { progress: 'page' } }],
}

test('a page with no new action loads no tools script, and its HTML equals beta.2, but for the rules of one body Task 1.33 shares', () => {
  // captured from v0.0.1-beta.2 with the same document, rows and registry
  const before = readFileSync(
    new URL('./listTools-plain.html.txt', import.meta.url),
    'utf8',
  )
  const r = compile(siteWith(plain.children))
  assert.equal(withPattern(r.html), before)
  assert.ok(!/_culm\/(page|(list-)?tools)\.js/.test(r.html))
  assert.equal(r.stats.scriptBytes.tools, undefined)
  assert.deepEqual(
    r.scripts.filter(s => s.src).map(s => s.name),
    [],
  )
})

test('a state named like a tool setting is still a state: its attribute and the states script stay as in beta.2', () => {
  // captured from v0.0.1-beta.2: a holder of that state and nothing else loads the states script
  const all = JSON.parse(
    readFileSync(new URL('./listTools-state.json', import.meta.url), 'utf8'),
  ) as Record<string, { children: Node[] }>
  assert.deepEqual(Object.keys(all), ['tag', 'done', 'busy', 'chunk', 'label'])
  for (const [name, f] of Object.entries(all)) {
    const before = readFileSync(
      new URL(`./listTools-state-${name}.html.txt`, import.meta.url),
      'utf8',
    )
    const r = compile(siteWith(f.children))
    assert.equal(withPattern(r.html), before, name)
    assert.ok(r.html.includes(`data-s-${name}="on"`), name)
    assert.deepEqual(
      r.scripts.map(s => s.name),
      ['states'],
      name,
    )
  }
})

test('a page with a tool action loads the one file that holds what it uses, by hash, listed in its policy', () => {
  for (const [what, nodes, name] of [
    ['copy', [text('q', 'Words'), btn('b', [click({ copy: 'q' })])], 'page'],
    ['address', [btn('b', [click({ copy: 'address' })])], 'page'],
    ['progress', [bar], 'page'],
    ['filter', [rows(), btn('b', [click({ filter: 'rows' })])], 'list-tools'],
    [
      'more',
      [rows('rows', { chunk: 2 }), btn('b', [click({ more: 'rows' })])],
      'list-tools',
    ],
    [
      'turn',
      [rows(), btn('b', [click({ turn: 'rows', by: -1 })])],
      'list-tools',
    ],
    ['scheme', [btn('b', [click({ scheme: 'toggle' })])], 'page'],
    ['both', [rows(), bar, btn('b', [click({ filter: 'rows' })])], 'tools'],
    [
      'both on one button',
      [rows(), btn('b', [click({ filter: 'rows' }), click({ copy: 'rows' })])],
      'tools',
    ],
  ] as [string, Node[], string][]) {
    const r = compile(siteWith(nodes))
    const path = `_culm/${name}.js`
    const tools = r.scripts.find(s => s.name === name)
    assert.ok(tools, what)
    assert.equal(tools.src, '/' + path)
    assert.deepEqual(
      r.assets?.map(a => a.path),
      [path],
      what,
    )
    const file = r.assets![0]!
    assert.equal(tools.integrity, sha(file.content))
    assert.ok(
      r.html.includes(
        `<script defer src="/${path}" integrity="${tools.integrity}"></script>`,
      ),
      what,
    )
    assert.ok(r.html.includes(`&#39;${tools.integrity}&#39;`), what)
    assert.ok(r.stats.scriptBytes.tools! > 0)
    // the states script ignores the list tools, so a page with only those does not load it
    assert.deepEqual(
      r.scripts.map(s => s.name),
      [name],
      what,
    )
  }
  // the editor canvas runs no script
  const edit = compile(
    siteWith([text('q', 'Words'), btn('b', [click({ copy: 'q' })])]),
    'edit',
  )
  assert.ok(!edit.html.includes('_culm/page.js'))
})

test('no page loads more tools script than before the split, and none may pass what tools.js was', () => {
  // with Brotli, as a visitor downloads them. 1,901 bytes was tools.js of 0.0.1-beta.11 (3,693 before compression)
  for (const [s, most] of [
    [PAGE_SCRIPT, 820],
    [LIST_SCRIPT, 1380],
    [TOOLS_SCRIPT, 1901],
  ] as const) {
    const sent = brotliCompressSync(s).length
    assert.ok(sent <= most, `${sent} > ${most}`)
  }
})

test('the actions are written as data-s-on entries naming their targets by DOM id', () => {
  const r = compile(
    siteWith([
      text('q', 'Words'),
      rows('rows', { chunk: 2 }),
      btn('cp', [click({ copy: 'q' })], { done: 'Copied' }),
      btn('ca', [click({ copy: 'address' })]),
      btn('fi', [click({ filter: 'rows' })], { tag: 'AI' }),
      btn('mo', [click({ more: 'rows' })], { busy: 'Loading', done: 'All' }),
      btn('nx', [click({ turn: 'rows', by: 1 })]),
      btn('pv', [click({ turn: 'rows', by: -1 })]),
      btn('sc', [click({ scheme: 'dark' })]),
      bar,
      {
        ...node('bar2', 'box'),
        on: [{ on: 'scroll', do: { progress: 'q' } }],
      },
    ]),
  )
  const h = r.html
  for (const entry of [
    'click:copy:w-q',
    'click:copy:address',
    'click:filter:w-rows',
    'click:more:w-rows',
    'click:turn:w-rows:1',
    'click:turn:w-rows:-1',
    'click:scheme:dark',
    'scroll:progress:page',
    'scroll:progress:w-q',
  ])
    assert.ok(h.includes(`data-s-on="${entry}"`), entry)
  // the targets carry the id the script finds them by
  assert.match(h, /<p [^>]*id="w-q"/)
  assert.match(h, /<ul [^>]*id="w-rows"/)
  // a list's chunk, a button's words, the tags (lower-cased, a bound list joined by spaces)
  assert.match(h, /<ul [^>]*data-s-chunk="2"/)
  assert.match(h, /data-s-done="Copied"/)
  assert.match(h, /data-s-busy="Loading"/)
  assert.match(h, /data-s-tag="ai"/)
  assert.match(h, /<li [^>]*data-s-tag="ai ml"/)
  assert.match(h, /<li [^>]*data-s-tag="web"/)
  // a button with words to show holds its label in a span the script rewrites, so an icon stays
  assert.ok(h.includes('<span data-s-label>cp</span>'))
  // a filter button is written as draw leaves it: the one with no tag is pressed, a tagged one is not
  assert.match(h, /aria-pressed="false"/)
  assert.equal(h.match(/aria-pressed/g)?.length, 1)
})

test('the filter button with no tag is pressed in the HTML, the others are not', () => {
  const r = compile(
    siteWith([
      rows('rows', { chunk: 2 }),
      btn('fai', [click({ filter: 'rows' })], { tag: 'ai' }),
      btn('fall', [click({ filter: 'rows' })]),
      btn('mo', [click({ more: 'rows' })]),
    ]),
  )
  const pressed = [...r.html.matchAll(/<button [^>]*>/g)]
    .map(m => m[0])
    .filter(b => b.includes('click:filter'))
    .map(b => /aria-pressed="(\w+)"/.exec(b)?.[1])
  assert.deepEqual(pressed, ['false', 'true'])
  assert.equal(r.html.match(/aria-pressed/g)?.length, 2)
})

test('tool settings alone load neither the states nor the tools script', () => {
  const r = compile(
    siteWith([
      rows('rows', { chunk: 2 }),
      { ...node('bx', 'box'), props: { tag: 'ai' } },
      btn('b', [], { done: 'Done', busy: 'Busy', tag: 'x' }),
    ]),
  )
  assert.deepEqual(
    r.scripts.map(s => s.name),
    [],
  )
})

test('showFirst draws only the first chunk of rows, hidden in the markup, until a turn', () => {
  const r = compile(
    siteWith([
      rows('rows', { chunk: 1, showFirst: true }),
      btn('nx', [click({ turn: 'rows', by: 1 })]),
    ]),
  )
  const list = /<ul [^>]*>(.*?)<\/ul>/.exec(r.html)!
  assert.match(list[0], /aria-live="polite"/)
  const lis = [...list[1].matchAll(/<li([^>]*)>/g)].map(m => m[1])
  assert.equal(lis.length, 3)
  assert.ok(!/hidden/.test(lis[0]), lis[0])
  for (const li of lis.slice(1)) {
    assert.match(li, / hidden(?=[ >=])/)
    assert.match(li, /style="[^"]*display:none/)
  }
  // without showFirst every row is drawn
  const all = compile(
    siteWith([
      rows('rows', { chunk: 1 }),
      btn('nx', [click({ turn: 'rows', by: 1 })]),
    ]),
  )
  assert.ok(!/<li[^>]* hidden/.test(all.html))
})

test('a page with a tool action changes in place under swap navigation, unless nav.js would take its scripts over the ceiling', () => {
  const swap = (nodes: Node[], appScripts: number = BUDGETS.appScripts) => {
    const doc = siteWith(nodes, { navigation: 'swap' })
    const r = compilePage(doc, 'home', {
      registry: Object.assign(Object.create(registry), {
        limits: { ...registry.limits, appScripts },
      }),
      mode: 'live',
      data,
    })
    assert.ok(r.ok)
    assert.deepEqual(r.problems, [])
    const n = /<html[^>]* data-n="(\d)"/.exec(r.html)?.[1]
    // the mark, the file, the price and the policy say the same
    assert.equal(r.html.includes('_culm/nav.js'), n === '1')
    assert.equal(r.stats.scriptBytes.nav !== undefined, n === '1')
    return n
  }
  assert.equal(swap([text('a', 'Hello')]), '1')
  assert.equal(swap([bar]), '1')
  assert.equal(swap([rows(), btn('b', [click({ filter: 'rows' })])]), '1')
  // a page of exactly the ceiling swaps; with one byte less room it loads in full, and is not refused
  const both = [rows(), bar, btn('b', [click({ filter: 'rows' })])]
  const size = Buffer.byteLength(TOOLS_SCRIPT) + Buffer.byteLength(NAV_SCRIPT)
  assert.equal(swap(both, size), '1')
  assert.equal(swap(both, size - 1), '0')
  const dark = [btn('b', [click({ scheme: 'dark' })])]
  const less =
    Buffer.byteLength(PAGE_SCRIPT) +
    Buffer.byteLength(SCHEME_SCRIPT) +
    Buffer.byteLength(NAV_SCRIPT)
  assert.equal(swap(dark, less), '1')
  assert.equal(swap(dark, less - 1), '0')
})

test('a page with a tool and no room for one more element loads in full, and is not refused', () => {
  const at = (n: number) => {
    const doc = siteWith(
      [
        btn('b', [click({ copy: 'address' })]),
        ...Array.from({ length: n }, (_, i) => text(`t${i}`, 'x')),
      ],
      { navigation: 'swap' },
    )
    const r = compile(doc)
    return {
      n: /<html[^>]* data-n="(\d)"/.exec(r.html)?.[1],
      elements: r.stats.elements,
      problems: r.problems.length,
    }
  }
  const few = at(10)
  assert.equal(few.n, '1')
  const most = BUDGETS.elements - (few.elements - 1 - 10)
  assert.deepEqual(at(most), {
    n: '0',
    elements: BUDGETS.elements,
    problems: 0,
  })
})

test('a site lists the tools file once, priced, with its hash in the one policy', () => {
  const doc = siteWith([btn('b', [click({ scheme: 'toggle' })])])
  const r = compileSite(doc, { registry, mode: 'live', data })
  assert.deepEqual(r.problems, [])
  const file = r.files.find(f => f.path === '_culm/page.js')
  assert.ok(file)
  const headers = r.files.find(f => f.path === '_headers')!.content
  assert.ok(headers.includes(`'${sha(file.content)}'`))
  assert.deepEqual(
    r.manifest.scripts.find(s => s.name === 'page'),
    { name: 'page', bytes: Buffer.byteLength(file.content), pages: ['home'] },
  )
})

test('the tools script counts in appScripts', () => {
  const base: PageStats = {
    bytes: 1,
    styleBytes: 1,
    scriptBytes: { base: 1, states: 0 },
    elements: 1,
    depth: 1,
  }
  const app = checkBudgets({
    ...base,
    scriptBytes: {
      ...base.scriptBytes,
      tools: 1000,
      live: BUDGETS.appScripts - 999,
    },
  })
  assert.ok(
    app.some(p => p.path === 'appScripts'),
    JSON.stringify(app),
  )
})

test('a page with a list action carries the busy ring and the end cue; every other page carries neither', () => {
  const r = compile(
    siteWith([rows('rows', { chunk: 2 }), btn('b', [click({ more: 'rows' })])]),
  )
  assert.ok(r.css.includes('[aria-busy=true][data-s-busy]::before'))
  assert.ok(r.css.includes('@keyframes s-spin'))
  assert.match(
    r.css,
    /\[data-s-on\*=":turn:"\]\[aria-disabled=true\]\{opacity:\.35/,
  )
  const plainCss = compile(siteWith(plain.children)).css
  assert.ok(!plainCss.includes('s-spin'))
  assert.ok(!plainCss.includes('data-s-busy'))
})

test('a filter or scheme button shows its current layer while pressed; a more button does not (the menu rule is pinned in styles.spec)', () => {
  const style = { current: { bg: 'brand' } } as Node['props']
  const sel = (on: unknown[]) => {
    const css = compile(
      siteWith([
        rows('rows', { chunk: 2 }),
        { ...btn('b', on), style: style as never },
      ]),
    ).css
    return css.match(
      /\.[\w-]+:where\(\[aria-current="page"\][^)]*\)\{background/,
    )?.[0]
  }
  assert.match(
    sel([click({ filter: 'rows' })]) ?? '',
    /\[aria-pressed="true"\]\)\{background/,
  )
  assert.match(
    sel([click({ scheme: 'toggle' })]) ?? '',
    /\[aria-pressed="true"\]\)\{background/,
  )
  assert.doesNotMatch(sel([click({ more: 'rows' })]) ?? '', /aria-pressed/)
})

test('a scheme action puts its restore script right after .s-site, listed in the policy, and priced in tools', () => {
  const r = compile(siteWith([btn('b', [click({ scheme: 'toggle' })])]))
  assert.equal(SCHEME_INTEGRITY, sha(SCHEME_SCRIPT))
  // the next sibling of the site, before the base script
  const at = r.html.indexOf(`<script>${SCHEME_SCRIPT}</script>`)
  assert.ok(at > 6)
  assert.equal(r.html.slice(at - 6, at), '</div>')
  assert.ok(r.html.lastIndexOf('s-site', at) > 0)
  // the policy lists its hash
  assert.ok(r.html.includes(`&#39;${SCHEME_INTEGRITY}&#39;`))
  assert.equal(r.stats.scriptBytes.base, 0)
  assert.equal(
    r.stats.scriptBytes.tools,
    Buffer.byteLength(PAGE_SCRIPT) + Buffer.byteLength(SCHEME_SCRIPT),
  )
  // it is not in `scripts`: the host reads the shipped hashes from the site policy
  assert.ok(!r.scripts.some(s => 'code' in s && s.code === SCHEME_SCRIPT))
  // the element count grows by the one script
  const copy = compile(siteWith([btn('b', [click({ copy: 'address' })])]))
  assert.equal(r.stats.elements, copy.stats.elements + 1)
})

test('a page with a list, copy or progress action and no scheme has no restore script', () => {
  for (const [nodes, script] of [
    [[btn('b', [click({ copy: 'address' })])], PAGE_SCRIPT],
    [[bar], PAGE_SCRIPT],
    [[rows(), btn('b', [click({ filter: 'rows' })])], LIST_SCRIPT],
  ] as [Node[], string][]) {
    const r = compile(siteWith(nodes))
    assert.ok(!r.html.includes(SCHEME_SCRIPT))
    assert.ok(!r.html.includes(SCHEME_INTEGRITY))
    assert.equal(r.stats.scriptBytes.tools, Buffer.byteLength(script))
  }
})

test('the editing canvas draws every row of a showFirst list: it runs no script to turn it', () => {
  const r = compile(
    siteWith([
      rows('rows', { chunk: 1, showFirst: true }),
      btn('nx', [click({ turn: 'rows', by: 1 })]),
    ]),
    'edit',
  )
  assert.ok(!/<li[^>]* hidden/.test(r.html))
})

test('a member of a bound tag list that is no text or number is dropped, not coerced', () => {
  const r = compilePage(
    siteWith([rows(), btn('f', [click({ filter: 'rows' })])]),
    'home',
    {
      registry,
      mode: 'live',
      data: {
        rows: {
          items: [{ title: 'A', themes: [{ toString: null }, 'ai', 7] }],
        } as never,
      },
    },
  )
  assert.ok(r.ok, JSON.stringify(r.problems))
  assert.match(r.html, /data-s-tag="ai 7"/)
})

test('measure mode reports the same styleBytes as live, though it writes no tools css', () => {
  for (const nodes of [
    [rows(), btn('b', [click({ filter: 'rows' })])],
    [rows('rows', { chunk: 2 }), btn('b', [click({ more: 'rows' })])],
    [btn('b', [click({ scheme: 'toggle' })])],
    [text('t', 'Words')],
  ] as Node[][]) {
    const doc = siteWith(nodes)
    const stats = (mode: 'live' | 'measure') => {
      const r = compilePage(doc, 'home', { registry, mode, data })
      assert.ok(r.ok, JSON.stringify(r.problems))
      return r.stats.styleBytes
    }
    assert.equal(stats('measure'), stats('live'))
  }
})

test('a bound tag that loses a word is an INVALID_NODE problem at bind.tag, and the page keeps the rest', () => {
  const build = (themes: string[]) => {
    const r = compilePage(siteWith([rows()]), 'home', {
      registry,
      mode: 'live',
      data: { rows: { items: [{ title: 'One', themes }] } as never },
    })
    assert.ok(r.ok, JSON.stringify(r.problems))
    return r
  }
  const bad = build(['Кофе', 'tea', 'قهوة'])
  assert.match(bad.html, /<li [^>]*data-s-tag="tea"/)
  assert.equal(bad.problems.length, 1)
  const [p] = bad.problems
  assert.equal(p!.code, 'INVALID_NODE')
  assert.equal(p!.path, 'bind.tag')
  assert.equal(p!.nodeId, 'rowsit')
  assert.match(p!.message, /кофе/)
  assert.match(p!.message, /قهوة/)
  assert.deepEqual(build(['tea']).problems, [])
})
