// Runtime surfaces spike (stage 8, phase 0): a throwaway measurement run in the repository's Chromium. Production code never imports this file.
//   node --conditions=@culmjs/source --import tsx scripts/surface-spike.ts
// A row it could not observe prints `not answered: <reason>` and is never a pass.
import { arch, cpus, release, totalmem, type } from 'node:os'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import {
  openBrowser,
  type Answer,
  type Page,
} from '../packages/tools/src/measure/browser.ts'
import { countElements } from '../packages/core/src/compile/live.ts'
import {
  checkedInput,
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

// ---- the questions ----

const ORIGIN = 'http://spike.test'

export type Ctx = {
  page: Page
  /** Adds files, keyed by path without the leading slash, and returns their origin. */
  serve(files: Record<string, Answer>): Promise<string>
}

const QUESTIONS: [string, (ctx: Ctx) => Promise<Omit<Outcome, 'question'>>][] =
  []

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
