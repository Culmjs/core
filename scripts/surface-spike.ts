// Runtime surfaces spike (stage 8, phase 0): a throwaway measurement run in the repository's Chromium. Production code never imports this file.
//   node --conditions=@culmjs/source --import tsx scripts/surface-spike.ts
// A row it could not observe prints `not answered: <reason>` and is never a pass.
import { SITE_PARTS } from '../packages/core/src/compile/siteParts.ts'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { arch, cpus, loadavg, release, tmpdir, totalmem, type } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { brotliCompressSync } from 'node:zlib'
import { build } from 'esbuild'
import {
  openBrowser,
  type Answer,
  type Page,
} from '../packages/tools/src/measure/browser.ts'
import { countElements } from '../packages/core/src/compile/live.ts'
import {
  checkedInput,
  compilePage,
  prepare,
  siteElement,
} from '../packages/core/src/compile/page.ts'
import { writeHtml, type HtmlNode } from '../packages/core/src/compile/html.ts'
import type { Data } from '../packages/core/src/data/index.ts'
import {
  emptySite,
  type Node,
  type SiteDocument,
} from '../packages/core/src/document/index.ts'
import { plan } from '../packages/core/src/ops/plan.ts'
import type { Op } from '../packages/core/src/ops/types.ts'
import {
  API_VERSION,
  createRegistry,
  type Registry,
} from '../packages/core/src/registry/index.ts'
import { BASE_CSS } from '../packages/core/src/style/baseCss.ts'
import { LOOK } from '../packages/core/__tests__/kit.ts'

// ---- pure parts ----

export type Outcome = {
  question: string
  verdict: 'pass' | 'fail' | 'figures' | 'not answered'
  detail: string
}

/** Nearest rank. */
export function percentile(values: number[], p: number): number {
  if (!values.length) throw new Error('percentile of an empty list')
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.max(0, Math.ceil((p * sorted.length) / 100) - 1)]!
}

/** The keys that differ. Nothing expected is a failed comparison, never a match. */
export function sameValues(
  expected: Record<string, unknown>,
  actual: Record<string, unknown>,
): string[] {
  const keys = Object.keys(expected)
  if (!keys.length) return ['nothing to compare']
  return [...new Set([...keys, ...Object.keys(actual)])].filter(
    k =>
      !Object.hasOwn(expected, k) ||
      !Object.hasOwn(actual, k) ||
      !isDeepStrictEqual(expected[k], actual[k]),
  )
}

export async function ask(
  question: string,
  run: () => Promise<Omit<Outcome, 'question'>>,
): Promise<Outcome> {
  try {
    return { question, ...(await run()) }
  } catch (e) {
    return {
      question,
      verdict: 'not answered',
      detail: e instanceof Error ? e.message : String(e),
    }
  }
}

/** One Markdown table row. */
export function row(o: Outcome): string {
  const cell = (s: string) => s.replaceAll('|', '\\|').replace(/\r?\n/g, ' ')
  const [verdict, detail] =
    o.verdict === 'not answered'
      ? [`not answered: ${o.detail}`, '']
      : [o.verdict, o.detail]
  return `| ${cell(o.question)} | ${cell(verdict)} | ${cell(detail)} |`
}

const WIDTHS = { desktop: 1200, tablet: 800, phone: 390 } as const
type Layout = keyof typeof WIDTHS

/** The top-level `head{body}` blocks of a sheet, braces in quoted strings skipped (as `compile/subtree.ts`, which does not export it). */
function blocks(css: string): { head: string; body: string }[] {
  const out: { head: string; body: string }[] = []
  let [start, open, depth, quote] = [0, 0, 0, '']
  for (let i = 0; i < css.length; i++) {
    const ch = css[i]
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = ''
    } else if (ch === '"' || ch === "'") quote = ch
    else if (ch === '{') {
      if (depth++ === 0) open = i
    } else if (ch === '}' && --depth === 0) {
      out.push({ head: css.slice(start, open), body: css.slice(open + 1, i) })
      start = i + 1
    }
  }
  if (start !== css.length) throw new Error('the css does not end with a block')
  return out
}

/** The sheet with its width queries already answered for one layout. */
export function forLayout(css: string, layout: Layout): string {
  const width = WIDTHS[layout]
  return blocks(css)
    .map(({ head, body }) => {
      if (head.startsWith('@supports'))
        return `${head}{${forLayout(body, layout)}}`
      if (!head.startsWith('@media')) return `${head}{${body}}`
      const inner = forLayout(body, layout)
      const query = head.slice('@media'.length).trim()
      if (!/(min|max)-width/.test(query)) return `${head}{${inner}}`
      // `core` writes query lists, but none with a width term
      if (query.includes(',') || /\bnot\b/.test(query))
        throw new Error(`cannot rewrite "${head}"`)
      const rest: string[] = []
      for (const term of query.split(/\s+and\s+/)) {
        if (!/(min|max)-width/.test(term)) {
          rest.push(term)
          continue
        }
        const m = /^\((min|max)-width:\s*(\d+)px\)$/.exec(term)
        if (!m) throw new Error(`cannot rewrite "${head}"`)
        if (m[1] === 'max' ? width > Number(m[2]) : width < Number(m[2]))
          return ''
      }
      return rest.length ? `@media ${rest.join(' and ')}{${inner}}` : inner
    })
    .join('')
}

/** The largest element count whose p95 is within the ceiling. */
export function within(p95: [number, number][], ms = 8): string {
  const ok = p95.filter(([, t]) => t <= ms).map(([n]) => n)
  return ok.length ? String(Math.max(...ok)) : `none at ${p95[0]![0]}`
}

// ---- fixture, compile and diff ----

const node = (
  id: string,
  kind: Node['kind'],
  more: Partial<Node> = {},
): Node => ({ id, kind, name: id, slot: {}, ...more })

const text = (id: string, runs: object[] = [{ text: id }], more = {}): Node =>
  node(id, 'text', { props: { level: 'p', runs } as Node['props'], ...more })

/** One page, `home`, with a node of each shape the questions need; filler texts bring it to `elements`. */
export function fixture(elements?: number): {
  doc: SiteDocument
  registry: Registry
  data: Data
} {
  const registry = createRegistry()
  registry.use({
    name: 'tasks',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    sources: [
      { name: 'tasks', fields: { id: 'text', title: 'text' }, sample: [] },
    ],
  })
  const data: Data = {
    rows: {
      tasks: [
        { id: '1', title: 'Water the plants' },
        { id: '2', title: 'Post the letter' },
      ],
    },
  }
  const doc = emptySite('Spike', LOOK)
  const children: Node[] = [
    text('title'),
    node('box', 'column', {
      state: [{ name: 'menu', values: 'on-off', initial: 'off' }],
      children: [
        node('flip', 'button', {
          props: { label: 'Menu' },
          on: [{ on: 'click', do: { toggle: 'menu' } }],
        }),
      ],
    }),
    node('grid', 'grid', {
      props: { cols: 3, tabletCols: 2, phoneCols: 1 },
      children: [text('cell1'), text('cell2'), text('cell3')],
    }),
    text('deskonly', undefined, { hide: { phone: true } }),
    text('mixed', [
      { text: 'a ' },
      { text: 'b', link: { url: 'https://example.com' } },
    ]),
    node('more', 'details', {
      props: { summary: 'More' },
      children: [text('moretext')],
    }),
    node('form', 'form', {
      children: [
        node('note', 'field', {
          props: { name: 'name', label: 'Note', key: 'note' },
        }),
      ],
    }),
    node('list', 'list', {
      repeat: { source: 'tasks' },
      children: [
        node('item', 'column', {
          children: [
            text('itemtitle', [
              { text: '', bind: { from: 'item', field: 'title' } },
            ]),
          ],
        }),
      ],
    }),
  ]
  doc.pages[0]!.root.children = children
  const f = { doc, registry, data }
  if (elements !== undefined) {
    const missing = elements - compileFragment(f).elements
    if (missing < 0)
      throw new Error(`the fixture is already past ${elements} elements`)
    for (let i = 0; i < missing; i++) children.push(text(`filler${i}`))
  }
  return f
}

/** The site's element tree as the compiler builds it before writing HTML, and the CSS it needs. */
export function compileFragment(
  f: ReturnType<typeof fixture>,
  doc: SiteDocument = f.doc,
  o: { splitMail?: boolean; validated?: boolean } = {},
): { tree: HtmlNode; css: string; elements: number } {
  const options = {
    registry: f.registry,
    data: f.data,
    mode: 'measure' as const,
  }
  // `validated`: the caller's `plan` already validated `doc`; neither it nor the rows are checked again
  const checked = o.validated
    ? { doc, problems: [] }
    : checkedInput(doc, options)
  const bad = (problems: { message: string }[]) =>
    new Error(problems.map(p => p.message).join(' '))
  if (checked.problems.length) throw bad(checked.problems)
  const page = checked.doc.pages[0]!
  const p = prepare(
    checked.doc,
    [page.root, checked.doc.header, checked.doc.footer],
    options,
    undefined,
    undefined,
    undefined,
    SITE_PARTS,
  )
  if (p.over) throw new Error('the page was cut at the element or depth limit')
  // the compiler's type requires `mail`; without it an address is written whole
  const mail = o.splitMail ? { used: false } : undefined
  const tree = siteElement(checked.doc, page, p, mail as { used: boolean })
  return {
    tree,
    css: BASE_CSS + p.sheet().css,
    elements: countElements(tree),
  }
}

/** Content core writes that follows the window or a min-width query, with the CSS that shows it was written. */
export const FEATURES: { name: string; node: Node; emits: string }[] = [
  {
    name: 'fluid type (default)',
    node: text('fluid', undefined, {
      style: { base: { fluidSize: { min: 16, max: 96 } } },
    }),
    emits: '(100vw - 390px)',
  },
  {
    name: 'fluid type (vw)',
    node: text('fluidvw', undefined, {
      style: { base: { fluidSize: { min: 16, max: 96, vw: 5 } } },
    }),
    emits: '5vw',
  },
  {
    name: 'width 50vw',
    node: node('vwbox', 'column', {
      style: { base: { width: { n: 50, unit: 'vw' } } },
      children: [text('vwtext')],
    }),
    emits: 'width:50vw',
  },
  {
    name: 'height 10vh',
    node: node('vhbox', 'column', {
      style: { base: { height: { n: 10, unit: 'vh' } } },
      children: [text('vhtext')],
    }),
    emits: 'height:10vh',
  },
  {
    name: 'fit width',
    node: text('fitted', [{ text: 'Fit this line' }], {
      style: { base: { fitWidth: true } },
    }),
    emits: '100cqw',
  },
  {
    name: 'details foldOn phone',
    node: node('fold', 'details', {
      props: { summary: 'Fold', foldOn: 'phone' },
      children: [text('foldtext')],
    }),
    emits: '(min-width:601px)',
  },
  {
    name: 'menu foldOn phone',
    node: node('navmenu', 'menu', { props: { foldOn: 'phone' } }),
    emits: '(min-width:601px)',
  },
]

/** The base fixture with one node added at the end of the page. */
export function withNode(added: Node): ReturnType<typeof fixture> {
  const f = fixture()
  f.doc.pages[0]!.root.children!.push(structuredClone(added))
  return f
}

export type Entry = {
  tag: string
  attrs: Record<string, string>
  content: (string | { id: string } | Entry)[]
}

/** One entry per `data-id` element (`''` is the root); a child with its own id is a reference, any other is inline. */
export function toEntries(tree: HtmlNode): Record<string, Entry> {
  const out: Record<string, Entry> = {}
  const entry = (e: HtmlNode): Entry => {
    const attrs: Record<string, string> = {}
    // as `writeHtml` writes them
    for (const [name, v] of Object.entries(e.attrs ?? {}))
      if (v !== false && v !== undefined)
        attrs[name] = v === true ? '' : String(v)
    return {
      tag: e.tag,
      attrs,
      content: e.raw
        ? [e.raw.content]
        : (e.children ?? []).map(c => {
            if (typeof c === 'string') return c
            const id = c.attrs?.['data-id']
            if (typeof id !== 'string') return entry(c)
            add(id, c)
            return { id }
          }),
    }
  }
  const add = (id: string, e: HtmlNode) => {
    if (Object.hasOwn(out, id)) throw new Error(`two elements have id "${id}"`)
    out[id] = entry(e)
  }
  add('', tree)
  return out
}

/** New and changed entries. A removed one needs no mention: its parent's content changes. */
export function diffEntries(
  prev: Record<string, Entry>,
  next: Record<string, Entry>,
): Record<string, Entry> {
  return Object.fromEntries(
    Object.entries(next).filter(
      ([id, e]) => !Object.hasOwn(prev, id) || !isDeepStrictEqual(prev[id], e),
    ),
  )
}

// ---- the browser side ----

/** A source file and what it imports, as one script; the `iife` form defines `window.S`. */
export async function bundleFor(
  entry: string,
  format: 'iife' | 'esm' = 'iife',
): Promise<string> {
  const out = await build({
    entryPoints: [entry],
    bundle: true,
    minify: true,
    write: false,
    format,
    globalName: 'S',
    target: 'es2022',
    conditions: ['@culmjs/source'],
  })
  return out.outputFiles[0]!.text
}

// shortcut: a spike prototype with no checks and no focus handling; raw content (an icon's SVG markup) is drawn as text. The real renderer is the design's.
export const mountScript = `
window.mount = (host, css) => {
  const root = host.attachShadow({ mode: 'open' })
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(css)
  root.adoptedStyleSheets = [sheet]
  return root
}
window.apply = (root, nodes) => {
  const SVG = 'http://www.w3.org/2000/svg'
  const els = (root._els ??= {})
  const done = new Set()
  const make = (tag, svg) =>
    svg || tag === 'svg' ? document.createElementNS(SVG, tag) : document.createElement(tag)
  const element = (id, svg) => {
    const entry = nodes[id]
    let el = els[id]
    if (entry && el?.localName !== entry.tag) {
      const next = make(entry.tag, svg)
      next._id = id
      el?.replaceWith(next)
      el = els[id] = next
    }
    if (!el) throw new Error('no entry for "' + id + '"')
    if (entry && !done.has(id)) {
      done.add(id)
      update(el, entry)
    }
    return el
  }
  const update = (el, entry) => {
    // against the last applied entry, not the DOM: what a script set on the element stays
    const prev = el._entry?.attrs ?? {}
    for (const name in prev) if (!(name in entry.attrs)) el.removeAttribute(name)
    for (const [name, v] of Object.entries(entry.attrs))
      if (prev[name] !== v) el.setAttribute(name, v)
    const old = [...el.childNodes]
    const svg = el.namespaceURI === SVG && el.localName !== 'foreignObject'
    const want = entry.content.map((c, i) => {
      let n = old[i]
      if (typeof c === 'string') {
        if (n?.nodeType !== 3) return document.createTextNode(c)
        if (n.data !== c) n.data = c
        return n
      }
      if (!('tag' in c)) return element(c.id, svg)
      if (n?.nodeType !== 1 || n._id !== undefined || n.localName !== c.tag) n = make(c.tag, svg)
      update(n, c)
      return n
    })
    want.forEach((n, i) => {
      if (el.childNodes[i] !== n) el.insertBefore(n, el.childNodes[i] ?? null)
    })
    while (el.childNodes.length > want.length) el.lastChild.remove()
    el._entry = entry
  }
  if ('' in nodes) {
    const top = element('', false)
    if (!top.parentNode) root.append(top)
  }
  for (const id in nodes)
    if (els[id]) element(id, els[id].parentNode?.namespaceURI === SVG)
  for (const id in nodes)
    if (!done.has(id)) throw new Error('"' + id + '" was not drawn')
}
void 0`

// ---- the questions ----

const ORIGIN = 'http://spike.test'

export type Ctx = {
  page: Page
  /** Adds files, keyed by path without the leading slash, and returns their origin. */
  serve(files: Record<string, Answer>): Promise<string>
}

const QUESTIONS: [string, (ctx: Ctx) => Promise<Omit<Outcome, 'question'>>][] =
  []

/** An unobserved page must never produce a verdict. */
async function goto(page: Page, url: string): Promise<void> {
  const r = await page.goto(url, 15_000)
  if (!r.ok) throw new Error(`${url} did not load: ${r.problem}`)
}

const blank = (body = '') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;${body}}</style></head><body><div id="host" style="width:1200px"></div></body></html>`

/** A blank page with the fixture drawn in a shadow root, as `window.root`. */
async function mounted(
  { page, serve }: Ctx,
  css: string,
  nodes: Record<string, Entry>,
  file: { name: string; policy?: string; body?: string } = {
    name: 'blank.html',
  },
): Promise<void> {
  const origin = await serve({
    [file.name]: {
      type: 'text/html',
      body: blank(file.body),
      policy: file.policy,
    },
  })
  await goto(page, `${origin}/${file.name}`)
  await page.evaluate(mountScript)
  await page.evaluate(
    `window.root = mount(document.getElementById('host'), ${JSON.stringify(css)}); apply(root, ${JSON.stringify(nodes)})`,
  )
}

QUESTIONS.push([
  'states',
  async ctx => {
    const { page } = ctx
    const f = fixture()
    const { tree, css } = compileFragment(f)
    const before = toEntries(tree)
    await mounted(ctx, css, before)
    await page.evaluate(
      await bundleFor(
        fileURLToPath(
          new URL(
            '../packages/core/src/scripts/statesHost.ts',
            import.meta.url,
          ),
        ),
      ),
    )
    await page.evaluate(`
      window.q = id => root.querySelector('[data-id="' + id + '"]')
      window.run = () => {
        const c = new AbortController()
        S.hostStates(
          { querySelectorAll: s => root.querySelectorAll(s), getElementById: id => root.getElementById(id) },
          { matchMedia: s => window.matchMedia(s), location: { href: location.href } },
          c.signal,
        )
        return c
      }
      window.menu = () => q('box').getAttribute('data-s-menu')
      // one click, with the clicks the button got and the times the state was written
      window.click = () => {
        let clicks = 0
        const count = () => clicks++
        const seen = new MutationObserver(() => {})
        seen.observe(q('box'), { attributes: true, attributeFilter: ['data-s-menu'] })
        q('flip').addEventListener('click', count)
        q('flip').click()
        q('flip').removeEventListener('click', count)
        const writes = seen.takeRecords().length
        seen.disconnect()
        return { clicks, writes, menu: menu(), expanded: q('flip').getAttribute('aria-expanded') }
      }
      for (let i = 0; i < 3; i++) {
        window.last?.abort()
        window.last = run()
      }
    `)
    const start = await page.evaluate<string>('menu()')
    if (start !== 'off') throw new Error(`the state starts as ${start}`)
    type Click = {
      clicks: number
      writes: number
      menu: string
      expanded: string
    }
    const clicked = await page.evaluate<Click>('click()')
    if (clicked.clicks !== 1) throw new Error('the click did not reach `flip`')

    const planned = plan(f.doc, f.registry, {
      site: 'spike',
      baseRevision: 0,
      key: 'states',
      ops: [
        { op: 'setText', tree: { page: 'home' }, id: 'title', text: 'Renamed' },
        // a new child changes the holder's own entry, so `box` is applied again
        {
          op: 'add',
          tree: { page: 'home' },
          parent: 'box',
          index: 1,
          node: {
            id: 'inbox',
            kind: 'text',
            props: { level: 'p', runs: [{ text: 'Inside' }] },
          },
        },
      ],
    })
    if (!planned.ok)
      throw new Error(planned.problems.map(p => p.message).join(' '))
    const changed = diffEntries(
      before,
      toEntries(compileFragment(f, planned.doc).tree),
    )
    const patched = await page.evaluate<{
      title: string
      inside: string | undefined
      menu: string
    }>(
      `apply(root, ${JSON.stringify(changed)}); last.abort(); last = run(); ({ title: q('title').textContent, inside: q('box').querySelector('[data-id="inbox"]')?.textContent, menu: menu() })`,
    )
    if (
      !changed.title ||
      !changed.box ||
      patched.title !== 'Renamed' ||
      patched.inside !== 'Inside'
    )
      throw new Error(
        `the patch did not land: ${JSON.stringify({ changed: Object.keys(changed), ...patched })}`,
      )
    // the control: with one run left in place and a second added, a click toggles twice
    const doubled = await page.evaluate<Click>('run(); click()')
    return {
      verdict:
        clicked.menu === 'on' &&
        clicked.writes === 1 &&
        patched.menu === 'on' &&
        doubled.writes === 2 &&
        doubled.menu === patched.menu
          ? 'pass'
          : 'fail',
      detail: `after 3 runs one click: data-s-menu ${clicked.menu}, written ${clicked.writes} time(s), aria-expanded ${clicked.expanded}; after patching ${JSON.stringify(Object.keys(changed))} and a re-run: ${patched.menu}; control (a second run without abort): written ${doubled.writes} time(s), then ${doubled.menu}`,
    }
  },
])

const PROPERTIES = [
  'color',
  'background-color',
  'font-family',
  'font-size',
  'line-height',
  'display',
  'width',
  'height',
  'margin-top',
  'padding-top',
  'border-top-width',
]

/** Inherited properties a host page may set; each is also read in the second comparison. */
const INHERITED = [
  'letter-spacing',
  'word-spacing',
  'text-align',
  'text-transform',
  'font-weight',
  'font-style',
  'visibility',
  'white-space',
]
const HOSTILE =
  'letter-spacing:3px;word-spacing:5px;text-align:center;text-transform:uppercase;font:italic 700 24px monospace;line-height:3;color:rgb(200,0,0);visibility:hidden;white-space:pre'

/** Page source: the computed values of every `[data-id]` under `scope`, and the site's markup without what the states script adds. */
const read = (scope: string, properties = PROPERTIES) => `({
  values: Object.fromEntries([...${scope}.querySelectorAll('[data-id]')].flatMap(el => {
    const s = getComputedStyle(el)
    return ${JSON.stringify(properties)}.map(p => [el.getAttribute('data-id') + ' ' + p, s.getPropertyValue(p)])
  })),
  markup: ${scope}.querySelector('.s-site').outerHTML.replaceAll(/ aria-expanded="[^"]*"/g, ''),
})`

QUESTIONS.push([
  'styles',
  async ctx => {
    const { page, serve } = ctx
    const f = fixture()
    const compiled = compilePage(f.doc, 'home', {
      registry: f.registry,
      data: f.data,
      mode: 'measure',
    })
    if (!compiled.ok)
      throw new Error(compiled.problems.map(p => p.message).join(' '))
    await page.setViewport(1200, 900)
    const origin = await serve({
      'reference.html': { type: 'text/html', body: compiled.html },
    })
    await goto(page, `${origin}/reference.html`)
    type Read = { values: Record<string, string>; markup: string }
    const expected = await page.evaluate<Read>(read('document'))
    const all = [...PROPERTIES, ...INHERITED]
    const wide = await page.evaluate<Read>(read('document', all))
    const errors = page.errors.splice(0)
    const { tree, css } = compileFragment(f)
    const nodes = toEntries(tree)
    await mounted(ctx, css, nodes)
    const actual = await page.evaluate<Read>(read('root'))
    errors.push(...page.errors.splice(0))
    if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
    const differ = sameValues(expected.values, actual.values)

    await mounted(ctx, css, nodes, { name: 'hostile.html', body: HOSTILE })
    const spacing = await page.evaluate<string>(
      'getComputedStyle(document.body).letterSpacing',
    )
    if (spacing !== '3px')
      throw new Error(`the host page's body styles were not in force`)
    const hosted = await page.evaluate<Read>(read('root', all))
    const leaked = sameValues(wide.values, hosted.values)
    // per property: how many elements differ, and the first
    const byProperty = all.flatMap(p => {
      const keys = leaked.filter(k => k.endsWith(` ${p}`))
      const k = keys[0]
      return k
        ? [
            `${p} x${keys.length} (${k.split(' ')[0]}: ${wide.values[k]} != ${hosted.values[k]})`,
          ]
        : []
    })

    await mounted(ctx, css, nodes, {
      name: 'strict.html',
      policy: "default-src 'none'; style-src 'self'",
    })
    const strict = await page.evaluate<{
      margin: string
      display: string
      color: string
    }>(`(() => {
      const probe = document.createElement('div')
      root.append(probe)
      probe.setAttribute('style', 'color: rgb(1, 2, 3)')
      return {
        margin: getComputedStyle(document.body).marginTop,
        display: getComputedStyle(root.querySelector('[data-id="homeroot"]')).display,
        color: getComputedStyle(probe).color,
      }
    })()`)
    // the control: the blank page's own <style> is blocked, so the browser's 8px margin shows
    if (strict.margin !== '8px')
      throw new Error(`the strict policy was not in force: ${strict.margin}`)
    // only the compiled sheet makes this `div` a flex box
    const adopted = strict.display === 'flex'
    const inline = strict.color === 'rgb(1, 2, 3)'
    return {
      verdict: !differ.length && adopted ? 'pass' : 'fail',
      detail: [
        `${Object.keys(expected.values).length} values compared, ${differ.length} differ`,
        ...differ
          .slice(0, 10)
          .map(k => `${k}: ${expected.values[k]} != ${actual.values[k]}`),
        `same markup as the compiled page: ${expected.markup === actual.markup ? 'yes' : 'no'}`,
        `on a host whose body sets inherited properties: ${Object.keys(wide.values).length} values compared, ${leaked.length} differ${byProperty.length ? `: ${byProperty.join(', ')}` : ''}`,
        `under style-src 'self': (a) the adopted sheet ${adopted ? 'applies' : 'does not apply'}, (b) a style attribute set by script ${inline ? 'takes effect' : 'is blocked'}`,
      ].join('; '),
    }
  },
])

QUESTIONS.push([
  'fonts',
  async ({ page, serve }) => {
    const origin = await serve({
      'fonts.html': { type: 'text/html', body: blank() },
      'f.woff2': {
        type: 'font/woff2',
        body: await readFile(
          fileURLToPath(
            new URL(
              '../../website/fonts/archivo/400-800.woff2',
              import.meta.url,
            ),
          ),
        ),
      },
    })
    await goto(page, `${origin}/fonts.html`)
    const r = await page.evaluate<{
      before: number
      after: number
      serif: number
      faces: string[]
      requests: number
    }>(`(async () => {
      const root = document.getElementById('host').attachShadow({ mode: 'open' })
      const width = family => {
        const span = document.createElement('span')
        span.style.cssText = 'white-space:nowrap;font-size:16px;font-family:' + family
        span.textContent = 'The quick brown fox jumps over the lazy dog 0123456789'
        root.append(span)
        const w = span.getBoundingClientRect().width
        span.remove()
        return w
      }
      // the control: the same family name before the face is registered
      const before = width('SpikeFace, serif')
      const sheet = new CSSStyleSheet()
      sheet.replaceSync('@font-face{font-family:"SpikeFace";src:url(${ORIGIN}/f.woff2) format("woff2")}')
      document.adoptedStyleSheets = [sheet]
      const faces = (await document.fonts.load('16px SpikeFace')).map(f => f.family + ' ' + f.status)
      return {
        before,
        after: width('SpikeFace, serif'),
        serif: width('serif'),
        faces,
        requests: performance.getEntriesByName('${ORIGIN}/f.woff2').length,
      }
    })()`)
    if (!r.faces.length || !r.requests)
      throw new Error(
        `the font was not loaded: ${JSON.stringify({ faces: r.faces, requests: r.requests, errors: page.errors })}`,
      )
    if (r.before !== r.serif)
      throw new Error(`before registration ${r.before} != serif ${r.serif}`)
    return {
      verdict: r.after !== r.serif ? 'pass' : 'fail',
      detail: `SpikeFace ${r.after} px, serif ${r.serif} px; the file was requested ${r.requests} time(s), fonts.load returned ${r.faces.join(', ')}; control (before the face was registered): ${r.before} px, the same as serif`,
    }
  },
])

/** Around a 300x200 host at (100, 100) in 800x600, with a point in each that an escaper without containment covers. */
const STRIPS = {
  above: { x: 0, y: 0, w: 800, h: 100, point: [5, 5] },
  left: { x: 0, y: 100, w: 100, h: 200, point: [5, 200] },
  right: { x: 400, y: 100, w: 400, h: 200, point: [600, 200] },
  below: { x: 0, y: 300, w: 800, h: 300, point: [250, 450] },
}

const ESCAPERS = {
  fixed:
    '<div style="position:fixed;width:100vw;height:100vh;background:red"></div>',
  absolute:
    '<div style="position:absolute;top:-90px;left:-90px;width:100px;height:400px;background:blue"></div>',
  shadow:
    '<div style="width:10px;height:10px;box-shadow:0 0 0 999px red"></div>',
}

QUESTIONS.push([
  'containment',
  async ({ page, serve }) => {
    await page.setViewport(800, 600)
    let files = 0
    // a fresh page each time: the strips before and after the content, and what was hit. `mount` is set on the element itself, as the mount would; `rule` is the product page's own
    const shoot = async (
      mount: Record<string, string>,
      priority: 'important' | '',
      content: string,
      { rule = '', open = '' } = {},
    ) => {
      const name = `containment${files++}.html`
      const origin = await serve({
        [name]: {
          type: 'text/html',
          body: `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0}#host{width:300px;height:200px;margin:100px 0 0 100px}${rule}</style></head><body><div id="host"></div></body></html>`,
        },
      })
      await goto(page, `${origin}/${name}`)
      const state = await page.evaluate<{ rect: string; style: string }>(
        `(() => {
          const host = document.getElementById('host')
          for (const [k, v] of Object.entries(${JSON.stringify(mount)})) host.style.setProperty(k, v, '${priority}')
          window.root = host.attachShadow({ mode: 'open' })
          const r = host.getBoundingClientRect()
          const s = getComputedStyle(host)
          return { rect: [r.x, r.y, r.width, r.height].join(), style: 'display ' + s.display + ', contain ' + s.contain }
        })()`,
      )
      // an unforced host under the page's own rule may be anywhere: that is the control
      if ((!rule || priority) && state.rect !== '100,100,300,200')
        throw new Error(`the host is at ${state.rect} (${state.style})`)
      const strips = async () => {
        const out: Uint8Array[] = []
        for (const clip of Object.values(STRIPS))
          out.push(await page.screenshot(clip))
        return out
      }
      const inside = () => page.screenshot({ x: 100, y: 100, w: 300, h: 200 })
      const [empty, blankHost] = [await strips(), await inside()]
      await page.evaluate(
        `root.innerHTML = ${JSON.stringify(content)}; ${open}`,
      )
      const full = await strips()
      const painted = !Buffer.from(blankHost).equals(await inside())
      const names = Object.keys(STRIPS)
      const changed = names.filter(
        (_, i) => !Buffer.from(empty[i]!).equals(full[i]!),
      )
      const hit = await page.evaluate<string[]>(
        `Object.entries(${JSON.stringify(STRIPS)}).filter(([, s]) => document.elementFromPoint(...s.point) === root.host).map(([name]) => name)`,
      )
      return { changed, hit, painted, style: state.style }
    }
    const list = (v: string[]) => v.join('+') || 'none'
    const all = Object.values(ESCAPERS).join('')
    const mount = { display: 'block', contain: 'layout paint' }
    const normal = '#host{display:inline;contain:none}'
    const forced = '#host{display:inline!important;contain:none!important}'
    const held: string[] = []
    let failed = false
    for (const [name, rule] of [
      ['no page rule', ''],
      ['page rule', normal],
      ['page rule with !important', forced],
    ]) {
      const c = await shoot(mount, 'important', all, { rule })
      if (!c.painted) throw new Error('the content did not paint in the host')
      failed ||= c.changed.length > 0 || c.hit.length > 0
      held.push(
        `${name}: ${c.style}, strips changed: ${list(c.changed)}, host hit in: ${list(c.hit)}`,
      )
    }
    const controls: string[] = []
    for (const [name, content] of [...Object.entries(ESCAPERS), ['all', all]]) {
      const c = await shoot({ display: 'block' }, '', content!)
      if (!c.changed.length)
        throw new Error(`without containment ${name} changes no strip`)
      controls.push(
        `${name}: strips ${list(c.changed)}, host hit in ${list(c.hit)}`,
      )
    }
    const weak = await shoot(mount, '', all, { rule: forced })
    if (!weak.changed.length)
      throw new Error('the page rule does not beat a plain inline style')
    // reported only: a surface refuses both, so neither is part of the verdict
    const layer =
      'margin:0;border:0;padding:0;width:100vw;height:100vh;max-width:none;max-height:none;background:red'
    const top: string[] = []
    for (const [name, content, open] of [
      [
        'popover=manual',
        `<div popover="manual" style="${layer}"></div>`,
        'root.firstChild.showPopover()',
      ],
      [
        'showModal() dialog',
        `<dialog style="${layer}"></dialog>`,
        'root.firstChild.showModal()',
      ],
    ]) {
      const c = await shoot(mount, 'important', content!, { open })
      top.push(
        `${name}: strips changed ${list(c.changed)}, host hit in ${list(c.hit)}`,
      )
    }
    return {
      verdict: failed ? 'fail' : 'pass',
      detail: [
        `display and contain set inline with !important; ${held.join('; ')}`,
        `control without containment (${controls.join('; ')})`,
        `control, the !important page rule against the same inline style without !important: ${weak.style}, strips changed ${list(weak.changed)}, host hit in ${list(weak.hit)}`,
        `top layer, not part of the verdict (${top.join('; ')})`,
      ].join('; '),
    }
  },
])

/** Page source: the rounded box of every `[data-id]` under `scope`, relative to `.s-site`. */
const boxes = (scope: string) => `(() => {
  const site = ${scope}.querySelector('.s-site')
  const o = site.getBoundingClientRect()
  return Object.fromEntries([...site.querySelectorAll('[data-id]')].flatMap(el => {
    const r = el.getBoundingClientRect()
    const id = el.getAttribute('data-id')
    return [['x', r.x - o.x], ['y', r.y - o.y], ['width', r.width], ['height', r.height]].map(([k, v]) => [id + ' ' + k, Math.round(v)])
  }))
})()`

type Boxes = Record<string, number>

/** The keys more than 1 px apart, or present on one side only. */
const apart = (expected: Boxes, actual: Boxes) =>
  sameValues(
    expected,
    Object.fromEntries(
      Object.entries(actual).map(([k, v]) => {
        const e = expected[k]
        return [k, e !== undefined && Math.abs(v - e) <= 1 ? e : v]
      }),
    ),
  )

QUESTIONS.push([
  'layout',
  async ctx => {
    const { page, serve } = ctx
    const layouts = Object.keys(WIDTHS) as Layout[]
    let files = 0
    // the compiled page's boxes at each layout's window width, 900 tall
    const references = async (f: ReturnType<typeof fixture>) => {
      const compiled = compilePage(f.doc, 'home', {
        registry: f.registry,
        data: f.data,
        mode: 'measure',
      })
      if (!compiled.ok)
        throw new Error(compiled.problems.map(p => p.message).join(' '))
      const name = `reference${files++}.html`
      const origin = await serve({
        [name]: { type: 'text/html', body: compiled.html },
      })
      const out = {} as Record<Layout, Boxes>
      for (const layout of layouts) {
        await page.setViewport(WIDTHS[layout], 900)
        await goto(page, `${origin}/${name}`)
        out[layout] = await page.evaluate<Boxes>(boxes('document'))
      }
      return out
    }
    const candidate = async (
      layout: Layout,
      sheet: string,
      nodes: Record<string, Entry>,
      height = 900,
    ) => {
      await page.setViewport(1400, height)
      await mounted(ctx, sheet, nodes)
      await page.evaluate(
        `document.getElementById('host').style.width = '${WIDTHS[layout]}px'`,
      )
      return {
        boxes: await page.evaluate<Boxes>(boxes('root')),
        site: await page.evaluate<number>(
          `root.querySelector('.s-site').getBoundingClientRect().height`,
        ),
      }
    }
    const rewritten = (css: string, layout: Layout) =>
      `${forLayout(css, layout)}.s-site{min-height:0}`
    const largest = (differ: string[], e: Boxes, a: Boxes) =>
      Math.max(0, ...differ.map(k => Math.abs(e[k]! - a[k]!) || 0))
    const shown = (differ: string[], e: Boxes, a: Boxes, count: number) =>
      differ
        .slice(0, count)
        .map(k => `${k}: ${e[k]} != ${a[k]}`)
        .join(', ')
    let failed = false

    // the base fixture
    const f = fixture()
    const reference = await references(f)
    // the grid's own box follows the viewport width even with one column, so count the columns
    const columns = layouts.map(
      l =>
        new Set(['cell1', 'cell2', 'cell3'].map(c => reference[l][`${c} x`]))
          .size,
    )
    if (columns.join() !== '3,2,1')
      throw new Error(`the grid has ${columns.join()} columns, not 3,2,1`)
    const { tree, css } = compileFragment(f)
    const nodes = toEntries(tree)
    const found: string[] = []
    const controls: string[] = []
    const heights: string[] = []
    for (const layout of layouts) {
      const expected = reference[layout]
      const actual = await candidate(layout, rewritten(css, layout), nodes)
      const differ = apart(expected, actual.boxes)
      failed ||= differ.length > 0 || actual.site >= 900
      found.push(
        `${layout} (${WIDTHS[layout]} px): ${Object.keys(expected).length} values, ${differ.length} differ${differ.length ? ` (${shown(differ, expected, actual.boxes, 5)})` : ''}`,
      )
      // the control: unrewritten, the queries answer for the 1400 px viewport
      const raw = apart(
        expected,
        (await candidate(layout, `${css}.s-site{min-height:0}`, nodes)).boxes,
      ).length
      if (layout !== 'desktop' && !raw)
        throw new Error(`the unrewritten css already matches ${layout}`)
      controls.push(`${layout} ${raw}`)
      // the control: without the override the wrapper is at least the window's height
      const tall = (await candidate(layout, forLayout(css, layout), nodes)).site
      if (tall < 900)
        throw new Error(`without the override .s-site is already ${tall} tall`)
      heights.push(
        `${layout} ${Math.round(actual.site)} (without the override ${Math.round(tall)})`,
      )
    }

    // one variant per feature, so what differs is that feature's
    const features: string[] = []
    for (const feature of FEATURES) {
      const v = withNode(feature.node)
      const expected = await references(v)
      const compiled = compileFragment(v)
      if (!compiled.css.includes(feature.emits))
        throw new Error(`${feature.name}: core did not write ${feature.emits}`)
      const entries = toEntries(compiled.tree)
      const own = `${feature.node.id} `
      const parts: string[] = []
      for (const layout of layouts) {
        const e = expected[layout]
        if (!(`${own}height` in e))
          throw new Error(`${feature.name} is not on the reference page`)
        const a = (
          await candidate(layout, rewritten(compiled.css, layout), entries)
        ).boxes
        const differ = apart(e, a)
        failed ||= differ.length > 0
        parts.push(
          differ.length
            ? `${layout} ${differ.length}/${Object.keys(e).length} differ, up to ${largest(differ, e, a)} px (${shown(differ, e, a, 3)})`
            : `${layout} 0/${Object.keys(e).length}`,
        )
      }
      // controls for a feature that can match: each must show the comparison sees it
      if (feature.emits === '(min-width:601px)') {
        const raw = (
          await candidate(
            'phone',
            `${compiled.css}.s-site{min-height:0}`,
            entries,
          )
        ).boxes
        const seen = apart(expected.phone, raw).filter(k => k.startsWith(own))
        if (!seen.length)
          throw new Error(
            `${feature.name}: its query changes no box of its own`,
          )
        parts.push(
          `control, css not rewritten at phone: ${shown(seen, expected.phone, raw, 2)}`,
        )
      }
      if (feature.emits === '100cqw') {
        const own3 = layouts.map(l => expected[l][`${own}height`])
        if (new Set(own3).size !== 3)
          throw new Error(`the fitted line does not follow the width: ${own3}`)
        parts.push(`control, its reference height by layout: ${own3.join('/')}`)
      }
      if (feature.emits === 'height:10vh') {
        // both windows above are 900 tall, so a surface in a window of another height is shown apart
        const a = (
          await candidate(
            'desktop',
            rewritten(compiled.css, 'desktop'),
            entries,
            600,
          )
        ).boxes
        const seen = apart(expected.desktop, a)
        if (!seen.length) throw new Error('a 600 px window changes no 10vh box')
        parts.push(
          `matches only at equal window heights; not part of the verdict, candidate window 600 tall against the 900 tall reference: ${shown(seen, expected.desktop, a, 2)}`,
        )
      }
      features.push(`[${feature.name}] ${parts.join(', ')}`)
    }
    if (page.errors.length)
      throw new Error(`page errors: ${page.errors.join('; ')}`)
    return {
      verdict: failed ? 'fail' : 'pass',
      detail: [
        `base fixture: ${found.join('; ')}`,
        `grid columns ${columns.join('/')}`,
        `.s-site height in the 900 px window: ${heights.join(', ')}`,
        `control (css not rewritten, values that differ): ${controls.join(', ')}`,
        `features, one variant each: ${features.join(' ')}`,
      ].join('; '),
    }
  },
])

/** Every element of a tree, the tree's own included. */
const all = (e: HtmlNode): HtmlNode[] => [
  e,
  ...(e.children ?? []).flatMap(c => (typeof c === 'string' ? [] : all(c))),
]

QUESTIONS.push([
  'base script',
  async () => {
    // the three things the base script's parts query (`scripts/base.ts`)
    const count = (tree: HtmlNode) => {
      const es = all(tree).map(e => e.attrs ?? {})
      const has = (a: Record<string, unknown>, k: string) =>
        a[k] !== undefined && a[k] !== false
      return {
        '[data-s-pattern]': es.filter(a => has(a, 'data-s-pattern')).length,
        '[popover][data-s-open]': es.filter(
          a => has(a, 'popover') && has(a, 'data-s-open'),
        ).length,
        '[data-u]': es.filter(a => has(a, 'data-u')).length,
      }
    }
    const shown = (tree: HtmlNode) =>
      Object.entries(count(tree))
        .filter(([, n]) => n)
        .map(([k, n]) => `${k} x${n}`)
        .join(', ') || 'none of the three'
    const pattern = (cursor?: 'glow') =>
      withNode(
        node('patterned', 'column', {
          props: {
            pattern: { tile: 'dots', color: 'brand', strength: 40, cursor },
          } as Node['props'],
          children: [text('patterntext')],
        }),
      )
    const mail = withNode(
      text('mail', [
        { text: 'a@example.com', link: { url: 'mailto:a@example.com' } },
      ]),
    )
    // the pattern layer is the one `aria-hidden` child; without it the prop was ignored
    const layer = (tree: HtmlNode) => {
      const box = all(tree).find(e => e.attrs?.['data-id'] === 'patterned')
      if (!box || !all(box).some(e => e.attrs?.['aria-hidden'] === 'true'))
        throw new Error('the pattern layer was not drawn')
      return tree
    }
    const link = (tree: HtmlNode, href: string) => {
      if (!all(tree).some(e => e.tag === 'a' && e.attrs?.href === href))
        throw new Error(`no link with href ${href}`)
      return tree
    }
    const bare = fixture()
    const variants: [string, HtmlNode][] = [
      ['the bare fixture', compileFragment(bare).tree],
    ]
    for (const [name, cursor] of [
      ['pattern with cursor', 'glow'],
      ['pattern without cursor', undefined],
    ] as const) {
      const f = pattern(cursor)
      variants.push([name, layer(compileFragment(f).tree)])
    }
    variants.push(
      [
        'mailto link, splitMail true (href "#")',
        link(compileFragment(mail, mail.doc, { splitMail: true }).tree, '#'),
      ],
      [
        'mailto link, splitMail false (href whole)',
        link(
          compileFragment(mail, mail.doc, { splitMail: false }).tree,
          'mailto:a@example.com',
        ),
      ],
    )
    return {
      verdict: 'figures',
      detail: `${variants.map(([name, tree]) => `${name}: ${shown(tree)}`).join('; ')}; no variant has a layer, so this does not test the refusal of popovers in a surface`,
    }
  },
])

/** Page source: the child nodes of `parent` as plain data; adjacent text is merged and empty text dropped, as the HTML parser does. */
const serialise = (parent: string) => `(() => {
  const list = nodes => {
    const out = []
    for (const n of nodes) {
      if (n.nodeType === 1)
        out.push([n.namespaceURI, n.localName, [...n.attributes].map(a => [a.name, a.value]).sort(), list(n.childNodes)])
      else if (n.nodeType !== 3) out.push(['node type', n.nodeType])
      else if (n.data && typeof out.at(-1) === 'string') out[out.length - 1] += n.data
      else if (n.data) out.push(n.data)
    }
    return out
  }
  return JSON.stringify(list(${parent}.childNodes))
})()`

/** Page source: `writeHtml` output parsed into a detached template. */
const parsed = (tree: HtmlNode) =>
  serialise(
    `Object.assign(document.createElement('template'), { innerHTML: ${JSON.stringify(writeHtml(tree))} }).content`,
  )

const home = { page: 'home' }
const PATCHES: {
  name: string
  op: Op
  /** An entry the diff must name. */
  names: string
}[] = [
  {
    name: 'move title into box',
    op: {
      op: 'move',
      tree: home,
      id: 'title',
      parent: 'box',
      index: 1,
    },
    names: 'box',
  },
  {
    name: 'insert a styled text at index 0',
    op: {
      op: 'add',
      tree: home,
      parent: 'homeroot',
      index: 0,
      node: {
        id: 'styled',
        kind: 'text',
        props: { level: 'p', runs: [{ text: 'Styled' }] },
        style: { base: { color: 'brand' } },
      },
    },
    names: 'styled',
  },
  {
    name: "change mixed's link run text",
    op: {
      op: 'setProps',
      tree: home,
      id: 'mixed',
      props: {
        runs: [
          { text: 'a ' },
          { text: 'changed', link: { url: 'https://example.com' } },
        ],
      },
    },
    names: 'mixed',
  },
  {
    // the visitor-input setting in props, not the `setRequired` removal mark
    name: "change the field's label and set required",
    op: {
      op: 'setProps',
      tree: home,
      id: 'note',
      props: { label: 'Subject', required: true },
    },
    names: 'note',
  },
  {
    name: 'remove title',
    op: { op: 'remove', tree: home, id: 'title' },
    names: 'homeroot',
  },
]

QUESTIONS.push([
  'patch format',
  async ctx => {
    const { page } = ctx
    const f = fixture()
    const prev = compileFragment(f)
    const before = toEntries(prev.tree)
    const failing: string[] = []
    const found: string[] = []
    for (const patch of PATCHES) {
      const planned = plan(f.doc, f.registry, {
        site: 'spike',
        baseRevision: 0,
        key: 'patch',
        ops: [patch.op],
      })
      if (!planned.ok)
        throw new Error(
          `${patch.name}: ${planned.problems.map(p => p.message).join(' ')}`,
        )
      const next = compileFragment(f, planned.doc)
      const after = toEntries(next.tree)
      const changed = diffEntries(before, after)
      if (!changed[patch.names])
        throw new Error(`${patch.name}: the diff does not name ${patch.names}`)
      if (
        patch.names === 'note' &&
        !all(next.tree).some(
          e => e.tag === 'input' && e.attrs?.required !== undefined,
        )
      )
        throw new Error('no input is required in the next tree')
      await mounted(ctx, prev.css, before)
      const start = await page.evaluate<string>(serialise('root'))
      // the controls: the mount is the previous tree, and that is not already the next one
      if (start !== (await page.evaluate<string>(parsed(prev.tree))))
        throw new Error(`${patch.name}: the mount is not the previous tree`)
      const expected = await page.evaluate<string>(parsed(next.tree))
      if (start === expected)
        throw new Error(`${patch.name}: the two trees are the same`)
      await page.evaluate(
        `root.adoptedStyleSheets[0].replaceSync(${JSON.stringify(next.css)}); apply(root, ${JSON.stringify(changed)})`,
      )
      const equal =
        (await page.evaluate<string>(serialise('root'))) === expected
      let fresh = ''
      if (!equal) {
        // which side is wrong: a mount of the whole next state, with no patch
        await mounted(ctx, next.css, after)
        fresh = `, a fresh mount of the next state is ${(await page.evaluate<string>(serialise('root'))) === expected ? 'equal' : 'also unequal'}`
        failing.push(patch.name)
      }
      // entries the previous state already had, other than the one the case is about
      const others = Object.keys(changed).filter(
        id => id in before && id !== patch.names,
      )
      if (patch.names === 'styled') {
        if (
          next.css === prev.css ||
          !others.some(
            id =>
              id !== 'homeroot' &&
              before[id]!.attrs.class !== after[id]!.attrs.class,
          )
        )
          throw new Error('the styled insert renamed no class')
      }
      found.push(
        `${patch.name}: ${equal ? 'equal' : 'differs'}${fresh}, ${Object.keys(changed).length} of ${Object.keys(after).length} entries sent (${Object.keys(changed).join(' ')}), css ${next.css === prev.css ? 'unchanged' : 'changed'}`,
      )
    }
    if (page.errors.length)
      throw new Error(`page errors: ${page.errors.join('; ')}`)
    return {
      verdict: failing.length ? 'fail' : 'pass',
      detail: `${failing.length ? `failing: ${failing.join(', ')}; ` : `all ${PATCHES.length} equal; `}${found.join('; ')}`,
    }
  },
])

const SIZES = [100, 200, 300]
const BATCHES = 100

QUESTIONS.push([
  'time and size',
  async ctx => {
    const { page } = ctx
    await page.setViewport(1200, 900)
    const ms = (v: number) => v.toFixed(2)
    const both = (v: number[]) =>
      `${ms(percentile(v, 50))}/${ms(percentile(v, 95))}`
    const bytes = (v: string) => Buffer.byteLength(v)
    const p95: [number, number][] = []
    const times: string[] = []
    const sizes: string[] = []
    let full: number[] = []
    const once: string[] = []
    let resolution = 0
    const load = () =>
      loadavg()
        .map(v => v.toFixed(2))
        .join('/')
    let loaded = ''
    // the first round is a discarded warm-up
    for (const [round, n] of [SIZES.at(-1)!, ...SIZES].entries()) {
      const warmUp = round === 0
      if (round === 1) loaded = load()
      const f = fixture(n)
      const base = compileFragment(f)
      const before = toEntries(base.tree)
      await mounted(ctx, base.css, before)
      resolution ||= await page.evaluate<number>(`(() => {
        let min = Infinity
        for (let i = 0; i < 100; i++) {
          const t = performance.now()
          let u
          while ((u = performance.now()) === t);
          min = Math.min(min, u - t)
        }
        return min
      })()`)
      await page.evaluate(
        `window.base = ${JSON.stringify({ css: base.css, nodes: before })}`,
      )
      const sum: number[] = []
      const node: number[] = []
      const paged: number[] = []
      const fulls: number[] = []
      const byOp = { setText: [] as number[], add: [] as number[] }
      const patches: Record<string, string> = {}
      const ops: Op[] = []
      const diffs: [Record<string, Entry>, string | null][] = []
      // plan to diff, the Node part of a batch
      const batch = (i: number, validated: boolean) => {
        const planned = plan(f.doc, f.registry, {
          site: 'surface',
          baseRevision: 0,
          key: `k${i}`,
          ops: [ops[i]!],
        })
        if (!planned.ok)
          throw new Error(planned.problems.map(p => p.message).join(' '))
        const next = compileFragment(f, planned.doc, { validated })
        const changed = diffEntries(before, toEntries(next.tree))
        return { next, changed }
      }
      for (let i = 0; i < BATCHES; i++) {
        const kind = i % 2 ? 'add' : 'setText'
        const op: Op =
          kind === 'setText'
            ? { op: 'setText', tree: home, id: 'title', text: `Renamed ${i}` }
            : {
                op: 'add',
                tree: home,
                parent: 'homeroot',
                index: 0,
                node: {
                  id: 'added',
                  kind: 'text',
                  props: { level: 'p', runs: [{ text: `Added ${i}` }] },
                },
              }
        ops.push(op)
        const t = performance.now()
        const { next, changed } = batch(i, false)
        const inNode = performance.now() - t

        const [id, written] =
          kind === 'setText'
            ? ['title', `Renamed ${i}`]
            : ['added', `Added ${i}`]
        if (!changed[id])
          throw new Error(`${kind}: the diff does not name ${id}`)
        const css = next.css === base.css ? null : next.css
        if (kind === 'add' && css === null)
          throw new Error('the added node left the css unchanged')
        // a fresh host each time: `apply` keeps elements by id, so a restored one would make the next add cheaper
        const r = await page.evaluate<{
          full: number
          patch: number
          text: string | undefined
          elements: number
        }>(`(() => {
          const old = document.getElementById('host')
          const host = old.cloneNode(false)
          old.replaceWith(host)
          host.offsetHeight
          let t = performance.now()
          const root = mount(host, base.css)
          apply(root, base.nodes)
          host.offsetHeight
          const full = performance.now() - t
          const nodes = ${JSON.stringify(changed)}
          const css = ${JSON.stringify(css)}
          t = performance.now()
          if (css !== null) root.adoptedStyleSheets[0].replaceSync(css)
          apply(root, nodes)
          host.offsetHeight
          const patch = performance.now() - t
          return {
            full,
            patch,
            text: root.querySelector('[data-id="${id}"]')?.textContent,
            elements: root.querySelectorAll('[data-id]').length,
          }
        })()`)
        // `''` is the root, which has no `data-id`
        const elements =
          Object.keys(before).length - 1 + (kind === 'add' ? 1 : 0)
        if (r.text !== written || r.elements !== elements)
          throw new Error(
            `${kind} did not land: ${JSON.stringify({ text: r.text, elements: r.elements, expected: elements })}`,
          )
        diffs.push([changed, css])
        node.push(inNode)
        paged.push(r.patch)
        sum.push(inNode + r.patch)
        byOp[kind].push(inNode + r.patch)
        fulls.push(r.full)
        patches[kind] ??= `${bytes(
          JSON.stringify({ nodes: changed, ...(css === null ? {} : { css }) }),
        )} B (css ${css === null ? 'not sent' : `${bytes(css)} B`}, ${Object.keys(changed).length} entries)`
      }
      // apart from the loop above, so the main figure carries none of this work
      const sumOnce = diffs.map((main, i) => {
        const t = performance.now()
        const { next, changed } = batch(i, true)
        const inNode = performance.now() - t
        const css = next.css === base.css ? null : next.css
        if (!isDeepStrictEqual([changed, css], main))
          throw new Error(`batch ${i}: validating once changes the patch`)
        return inNode + paged[i]!
      })
      if (warmUp) continue
      if (n === 300) full = fulls
      once.push(`${n}: ${both(sumOnce)}`)
      p95.push([n, percentile(sum, 95)])
      times.push(
        `${n}: sum ${both(sum)} (Node ${both(node)}, page ${both(paged)}; setText sum ${both(byOp.setText)}, add sum ${both(byOp.add)})`,
      )
      sizes.push(
        `${n}: full state ${bytes(JSON.stringify({ css: base.css, nodes: before }))} B (css ${bytes(base.css)} B), setText patch ${patches.setText}, add patch ${patches.add}`,
      )
    }
    if (page.errors.length)
      throw new Error(`page errors: ${page.errors.join('; ')}`)

    const source = (path: string) =>
      fileURLToPath(new URL(`../packages/core/src/${path}`, import.meta.url))
    const states = await bundleFor(source('scripts/statesHost.ts'), 'esm')
    // re-exports, so nothing named is shaken away; written outside the repository for `bundleFor`
    const dir = await mkdtemp(join(tmpdir(), 'surface-spike-'))
    let surface: string
    try {
      const entry = join(dir, 'entry.ts')
      const from = (names: string, path: string) =>
        `export { ${names} } from ${JSON.stringify(source(path))}\n`
      await writeFile(
        entry,
        from('plan', 'ops/plan.ts') +
          from('checkedInput, prepare, siteElement', 'compile/page.ts') +
          from('BASE_CSS', 'style/baseCss.ts'),
      )
      surface = await bundleFor(entry, 'esm')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }

    return {
      verdict: 'figures',
      detail: [
        `figures from throwaway code; largest element count whose p95 sum is at most 8 ms: ${within(p95)}`,
        `ms as median/p95 of ${BATCHES} batches (half setText, half add), each over a freshly mounted base state; sum is per batch plan to applied patch with forced layout, no transport, parsing of the patch or paint; the p95 of the parts do not add up to the p95 of the sum`,
        `one discarded warm-up round of ${BATCHES} batches at ${SIZES.at(-1)} before the first size`,
        `load average (1/5/15 min, ${cpus().length} CPUs) ${loaded} after the warm-up, ${load()} after the last size`,
        ...times,
        `estimate only, not the figure above: what a design that validates once could reach, sum as median/p95 with the planned document compiled through prepare and siteElement without checkedInput (document and row checks skipped, same patch; Node timed in a second pass, page times reused): ${once.join(', ')}`,
        `page timer step ${ms(resolution)} ms`,
        `bytes of JSON.stringify, uncompressed: ${sizes.join('; ')}`,
        `full state into an empty root at 300 (new sheet, apply, forced layout): ${both(full)} ms over ${full.length} runs`,
        `states bundle (esm, minified): ${bytes(states)} B`,
        `plan, checkedInput, prepare, siteElement and BASE_CSS (esm, minified): ${brotliCompressSync(surface).length} B Brotli, ${bytes(surface)} B before; a lower bound (no createSurface yet); the mount does not exist, so its size is not measured`,
      ].join('; '),
    }
  },
])

function context(page: Page): Ctx {
  const served = new Map<string, Answer>()
  return {
    page,
    async serve(files) {
      for (const [path, file] of Object.entries(files))
        served.set(`${ORIGIN}/${path}`, file)
      await page.answer(async url => served.get(url))
      return ORIGIN
    },
  }
}

// ---- CLI ----

async function main() {
  const opened = await openBrowser()
  if (!opened.ok) {
    for (const p of opened.problems) console.error(p.message)
    process.exitCode = 1
    return
  }
  const { browser } = opened
  try {
    const outcomes: Outcome[] = []
    for (const [question, run] of QUESTIONS)
      outcomes.push(
        // a page per question, so none sees another's files or errors
        await ask(question, async () => {
          const page = await browser.newPage()
          try {
            return await run(context(page))
          } finally {
            await page.close().catch(() => {})
          }
        }),
      )
    console.log(`Browser: ${browser.version}.`)
    console.log(
      `Machine: ${cpus()[0]?.model ?? 'unknown CPU'}, ${cpus().length} CPUs, ${Math.round(totalmem() / 2 ** 30)} GiB, ${type()} ${release()} ${arch()}; Node ${process.versions.node}.\n`,
    )
    console.log('| Question | Verdict | Detail |\n| --- | --- | --- |')
    for (const o of outcomes) console.log(row(o))
    if (
      outcomes.some(o => o.verdict === 'fail' || o.verdict === 'not answered')
    )
      process.exitCode = 1
  } finally {
    await browser.close()
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main()
}
