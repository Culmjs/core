import {
  toolsOf,
  type CompiledSite,
  type Problem,
  type Registry,
  type SiteDocument,
  type ToolEntry,
} from '@culmjs/core'
import type { Finding } from '@culmjs/core/measure'
import { shown } from '@culmjs/core/internal/projection'
import { line } from '../packages/approve.ts'
import { CHANGES } from '../packages/facts.ts'
import type { PluginRecord } from '../folder/plugins.ts'
import { worse } from '../measure/worst.ts'
import type { ShippedTools } from '../build/bundle.ts'

type Where = { file?: string; line?: number; column?: number }

/** `file:line:column code-or-check message`, and the allowed values on the next line, with no character that could change what the person sees. A part the problem lacks is left out. */
export function formatLocated(p: (Problem | Finding) & Where): string {
  const at = [p.file, p.line, p.column].filter(x => x !== undefined).join(':')
  const what = 'code' in p ? p.code : p.check
  const allowed = 'allowed' in p && p.allowed?.length ? p.allowed : undefined
  return (
    shown(
      [at, what, p.message].filter(Boolean).join(' ') +
        ('allowedBy' in p && p.allowedBy
          ? ` (allowed by ${p.allowedBy})`
          : 'accepted' in p && p.accepted !== undefined
            ? ` (accepted: ${p.accepted})`
            : 'advice' in p && p.advice
              ? ' (advice)'
              : ''),
    ) + (allowed ? `\n  allowed: ${shown(allowed.join(', '))}` : '')
  )
}

/** A notice, which fails neither a build nor a check: printed as advice, without the code of a problem. */
export const noticeLine = (n: Problem & Where): string =>
  formatLocated({ ...n, code: undefined, advice: true } as never)

/**
 * A line for each finding of a check, with the cells it was seen in. One block may be measured many times: at each width, in each scheme, on
 * each page that draws the header, and at each use of a piece. Findings at one place in the files that name the same parts are one line, with the words of the worst of them.
 */
export function findingLines(findings: (Finding & Where)[]): string[] {
  const rows = new Map<
    string,
    { worst: Finding & Where; cells: Set<string>; blocks: Set<string> }
  >()
  for (const f of findings) {
    // the part's own id: `card~1.go` and `card~2.go` are one part, used twice
    const parts = f.nodes.map(id => id.slice(id.lastIndexOf('.') + 1))
    const key = JSON.stringify([
      f.check,
      ...(f.line === undefined
        ? [f.page, f.nodes, f.message]
        : [f.file, f.line, f.column, parts]),
      f.allowedBy,
      f.accepted,
      f.check === 'fonts' ? f.observed : '',
    ])
    const row = rows.get(key) ?? {
      worst: f,
      cells: new Set<string>(),
      blocks: new Set<string>(),
    }
    rows.set(key, row)
    row.worst = worse(row.worst, f)
    row.cells.add(
      `${f.width}${f.theme === 'dark' ? ' dark' : ''}${f.dir === 'rtl' ? ' rtl' : ''}`,
    )
    row.blocks.add(JSON.stringify([f.page, f.nodes]))
  }
  return [...rows.values()].map(({ worst, cells, blocks }) => {
    const seen = [
      cells.size > 1 ? `at ${[...cells].join(', ')}` : '',
      blocks.size > 1 ? `in ${blocks.size} places` : '',
    ].filter(Boolean)
    return `${formatLocated(worst)}${seen.length ? ` [${seen.join('; ')}]` : ''}`
  })
}

/** The counts a summary adds to its findings, each only when there are some: ` (1 allowed, 2 accepted, 3 advice)`. */
export function countsText(findings: Finding[]): string {
  const n = [
    [findings.filter(f => f.allowedBy).length, 'allowed'],
    [
      findings.filter(f => !f.allowedBy && f.accepted !== undefined).length,
      'accepted',
    ],
    [
      findings.filter(f => !f.allowedBy && f.accepted === undefined && f.advice)
        .length,
      'advice',
    ],
  ].filter(([k]) => k)
  return n.length ? ` (${n.map(x => x.join(' ')).join(', ')})` : ''
}

/** Each of `all` as `formatLocated` prints it, the equal ones once: with the other lines of the file it is at, and the number of pages it is on. */
export function foldLocated(
  all: ((Problem | Finding) & Where & { page?: string })[],
): string[] {
  const groups = new Map<string, typeof all>()
  for (const p of all) {
    const key = formatLocated({ ...p, line: undefined, column: undefined })
    groups.set(key, [...(groups.get(key) ?? []), p])
  }
  return [...groups.values()].map(same => {
    const [first] = same as [(typeof all)[number]]
    const pages = new Set(same.flatMap(p => p.page ?? [])).size
    const lines = [...new Set(same.flatMap(p => p.line ?? []))].filter(
      l => l !== first.line,
    )
    const more = [
      ...(pages > 1 ? [`on ${pages} pages`] : []),
      ...(lines.length
        ? [
            `also at line ${lines.slice(0, 12).join(', ')}${lines.length > 12 ? ` and ${lines.length - 12} more` : ''}`,
          ]
        : []),
    ]
    return `${formatLocated(first)}${more.length ? `\n  ${more.join('; ')}` : ''}`
  })
}

/** A line for each listed code plug-in: what loaded and from where, or why it did not. */
export const pluginLines = ({ loaded, refused }: PluginRecord): string[] => [
  // a path is not cut short in practice: a cut one would not say where the code is
  ...loaded.map(
    p => `plugin ${line(p.name, 214)} ${p.npmVersion} ${line(p.root, 4096)}`,
  ),
  ...refused.map(
    p => `plugin ${line(p.name, 214)} refused: ${line(p.reason, 5000)}`,
  ),
]

type Shown = Pick<
  ToolEntry,
  'name' | 'class' | 'description' | 'confirm' | 'changes'
>

// What an author or an agent wrote is escaped, kept on its own line and cut, so that one text cannot push the rest off the screen.
const text = (v: string) => line(v, 200)

/** A page's tools under its id. */
export const toolLines = (page: string, ...tools: Shown[]): string =>
  `${text(page)}:\n${tools.map(toolLine).join('')}`
const toolLine = (t: Shown) =>
  `  ${[
    text(t.name),
    t.class,
    t.confirm === 'visitor'
      ? 'waits for the visitor'
      : 'runs without the visitor',
    ...(t.changes ? [CHANGES] : []),
    text(t.description),
  ].join('  ')}\n`

/** Whether tools are on, then each page's declared tools, on or off. */
export function toolsText(doc: SiteDocument, registry: Registry): string {
  const pages = doc.pages.flatMap(p => {
    const tools = toolsOf(doc, registry, p.id)
    return tools.length ? [toolLines(p.id, ...tools)] : []
  })
  return `Tools are ${doc.agents === undefined ? 'off' : 'on'}.\n${
    pages.join('') || 'No page declares a tool.\n'
  }`
}

const UNSHIPPED =
  'Tools are on, and no listed plugin ships them to the browser.'
const NO_PAGE = 'Tools are on, and no page has one.'

/** For a site with tools on: who supplies the tool script, and at most one thing to know about it. It does not build. */
export function toolNotices(
  doc: SiteDocument,
  registry: Registry,
  { loaded }: PluginRecord,
): string[] {
  if (doc.agents?.tools !== true) return []
  const by = loaded.find(p => p.toolScript)
  if (!by) return [UNSHIPPED]
  const supplies = `plugin ${line(by.name, 214)} supplies a tool script`
  const on = doc.pages.filter(p => p.on)
  return on.some(p => toolsOf(doc, registry, p.id).length)
    ? [supplies]
    : [supplies, NO_PAGE]
}

const NAMED = 10

/** For a site with `navigation: "swap"`: how many pages change in place, and why each other page does not. */
export function swapText(swap: CompiledSite['swap']): string {
  if (!swap) return ''
  const { pages, full } = swap
  const named = full
    .slice(0, NAMED)
    .map(p => `${text(p.title)} (${p.why.join(', ')})`)
  const more = full.length - named.length
  return `navigation swap: ${pages - full.length} of ${pages} pages change in place\n${
    full.length
      ? `loaded in full: ${named.join(', ')}${more ? ` and ${more} more` : ''}\n`
      : ''
  }`
}

/** The index a visitor who searches loads, in each language. */
export const searchText = (search: CompiledSite['search'] = []): string =>
  search
    .map(
      s =>
        `search index ${s.path}: ${s.sections} sections, ${s.bytes.toLocaleString('en')} bytes\n`,
    )
    .join('')

/** The size of the page module of `@culmjs/surface`, on a site with a surface; empty on any other. */
export const surfaceText = (s: CompiledSite['surface']): string =>
  s
    ? `surface script: ${s.bytes} of ${s.limit} bytes, apart from appScripts, on ${s.pages.length} ${s.pages.length === 1 ? 'page' : 'pages'}\n${
        s.tools
          ? `script of its page tools: ${s.tools.bytes} of ${s.tools.limit} bytes, apart from appScripts\n`
          : ''
      }`
    : ''

/** What a build says of the tools it shipped, or that it could ship none; empty when there is nothing to say. */
export function shippedText({
  script,
  largestTable,
  unshipped,
  noPage,
}: ShippedTools): string {
  if (unshipped) return `${UNSHIPPED}\n`
  if (noPage) return `${NO_PAGE}\n`
  // a table has bytes, so none means no page shipped one
  if (!script || !largestTable) return ''
  return [
    `${line(script.plugin, 214)}: ${script.bytes} bytes`,
    ...(script.more === undefined
      ? []
      : [
          `${line(script.plugin, 214)}, second script (agent-tools.js): ${script.more} bytes`,
        ]),
    `largest tool table: ${largestTable} bytes`,
  ]
    .map(l => `${l}\n`)
    .join('')
}

/** How many tools there are, which no number of lines above can scroll away when it is printed last. No newline at its end. */
export function toolsCount(doc: SiteDocument, registry: Registry): string {
  const pages = doc.pages
    .map(p => toolsOf(doc, registry, p.id))
    .filter(tools => tools.length)
  // a header or footer tool is on every page and is one tool
  const all = [
    ...new Map(pages.flat().map(t => [`${t.node} ${t.name}`, t])).values(),
  ]
  const send = all.filter(t => t.class === 'send')
  const alone = send.filter(t => t.confirm !== 'visitor').length
  const some = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`
  return `${some(all.length, 'tool')} on ${some(pages.length, 'page')}: ${send.length} send, ${alone} of them without the visitor`
}

export const printTools = (
  doc: SiteDocument,
  registry: Registry,
  out: (text: string) => void,
) => out(toolsText(doc, registry))
