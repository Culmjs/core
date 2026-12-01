// Runtime surfaces spike (stage 8, phase 0): a throwaway measurement run in the repository's Chromium. Production code never imports this file.
//   node --conditions=@culmjs/source --import tsx scripts/surface-spike.ts
// A row it could not observe prints `not answered: <reason>` and is never a pass.
import { arch, cpus, release, totalmem, type } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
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
import type { HtmlNode } from '../packages/core/src/compile/html.ts'
import type { Data } from '../packages/core/src/data/index.ts'
import {
  emptySite,
  type Node,
  type SiteDocument,
} from '../packages/core/src/document/index.ts'
import { plan } from '../packages/core/src/ops/plan.ts'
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
  o: { splitMail?: boolean } = {},
): { tree: HtmlNode; css: string; elements: number } {
  const options = {
    registry: f.registry,
    data: f.data,
    mode: 'measure' as const,
  }
  const checked = checkedInput(doc, options)
  const bad = (problems: { message: string }[]) =>
    new Error(problems.map(p => p.message).join(' '))
  if (checked.problems.length) throw bad(checked.problems)
  const page = checked.doc.pages[0]!
  const p = prepare(
    checked.doc,
    [page.root, checked.doc.header, checked.doc.footer],
    options,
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
