// The tool table of a page and the marks that point it at the page's elements. Experimental.
import type { ToolPlan } from '../validate/index.ts'
import { byteLength } from './budgets.ts'
import { UI } from './elementsBase.ts'
import { jsonText, type HtmlNode } from './html.ts'

const KIND = { click: 'c', form: 'f', trigger: 't', act: 'a' }

/** Node id to the tool names its element carries, to the names it fires, and to the name of the act that stands for others; space-separated. */
export function toolMarks(plans: ToolPlan[]) {
  const tools = new Map<string, string>()
  const fires = new Map<string, string>()
  const changes = new Map<string, string>()
  const picks = new Map<string, string>()
  const add = (to: Map<string, string>, id: string, name: string) => {
    const had = to.get(id)
    to.set(id, had === undefined ? name : `${had} ${name}`)
  }
  for (const p of plans) {
    // a row's button is there once for each row: its list carries the name
    add(p.changes ? changes : tools, p.rows?.list ?? p.node, p.name)
    if (p.rows) picks.set(p.node, p.name)
    if (p.fire !== undefined) add(fires, p.fire, p.name)
  }
  return { tools, fires, changes, picks }
}

/** The names written in one mark attribute anywhere in a drawn tree. */
function written(
  e: HtmlNode | string,
  attr: string,
  into = new Set<string>(),
): Set<string> {
  if (typeof e === 'string') return into
  const names = e.attrs?.[attr]
  if (typeof names === 'string') for (const n of names.split(' ')) into.add(n)
  for (const c of e.children ?? []) written(c, attr, into)
  return into
}

/** Where each marked element leads: its own link, the link it is in, or the address its click goes to. */
function addresses(
  e: HtmlNode | string,
  within?: string,
  into = new Map<string, string>(),
): Map<string, string> {
  if (typeof e === 'string') return into
  const { href, 'data-t': names, 'data-s-on': does } = e.attrs ?? {}
  const to = e.tag === 'a' && typeof href === 'string' ? href : within
  const goes = /(?:^| )click:goTo:(\S+)/.exec(String(does ?? ''))?.[1]
  const at = goes === undefined ? to : decodeURIComponent(goes)
  if (typeof names === 'string' && at !== undefined)
    for (const n of names.split(' ')) into.set(n, at)
  for (const c of e.children ?? []) addresses(c, to, into)
  return into
}

const holdsTrap = (e: HtmlNode | string): boolean =>
  typeof e !== 'string' &&
  (e.attrs?.class === 's-trap' || !!e.children?.some(holdsTrap))

/** The tools whose element holds a form's spam trap, so its words. */
function trapped(e: HtmlNode | string, into = new Set<string>()): Set<string> {
  if (typeof e === 'string') return into
  const names = e.attrs?.['data-t']
  if (typeof names === 'string' && holdsTrap(e))
    for (const n of names.split(' ')) into.add(n)
  for (const c of e.children ?? []) trapped(c, into)
  return into
}

/** The most rows of a list drawn with the page that a tool names one by one. */
const NAMED_ROWS = 50

/** What each row's button sets, by its tool; `undefined` for a list the page fills later, or with a row whose word is too long for a click. */
function picked(
  e: HtmlNode | string,
  into = new Map<string, Set<string> | undefined>(),
) {
  if (typeof e === 'string') return into
  const { 'data-r-tool': name, 'data-r-set': later } = e.attrs ?? {}
  if (typeof name === 'string') {
    const to = /(?:^| )click:value:[^:]+:to:(\S*)/.exec(
      String(e.attrs!['data-l-on'] ?? ''),
    )?.[1]
    if (!into.has(name)) into.set(name, new Set())
    if (to === undefined || later !== undefined) into.set(name, undefined)
    else if (to) into.get(name)?.add(decodeURIComponent(to))
  }
  for (const c of e.children ?? []) picked(c, into)
  return into
}

/** The input of a row's tool, with the rows it can name where they are few and all there. */
function withRows(p: ToolPlan, values: Set<string> | undefined): ToolPlan {
  const field = p.rows?.field
  const was = field === undefined ? undefined : p.input.properties[field]
  if (!was || was.type === 'boolean' || !values?.size) return p
  if (values.size > NAMED_ROWS) return p
  const all = [...values].map(v => (was.type === 'number' ? Number(v) : v))
  return {
    ...p,
    input: {
      ...p.input,
      properties: { ...p.input.properties, [field!]: { ...was, enum: all } },
    },
  }
}

/** Keeps in each mark only the names in `listed`; a mark left empty is removed. */
function prune(e: HtmlNode | string, listed: Set<string>) {
  if (typeof e === 'string') return
  for (const attr of ['data-t', 'data-tf', 'data-tm', 'data-r-tool']) {
    const names = e.attrs?.[attr]
    if (typeof names !== 'string') continue
    const kept = names.split(' ').filter(n => listed.has(n))
    if (kept.length) e.attrs![attr] = kept.join(' ')
    else delete e.attrs![attr]
  }
  for (const c of e.children ?? []) prune(c, listed)
}

/** What the browser is told of a tool before it is called. Empty when there is nothing to say: with none at all, the browser gives an agent no hints to read. */
const hints = (p: ToolPlan) => ({
  ...(p.class === 'read' && { readOnlyHint: true }),
  ...(p.class === 'send' && { consequentialHint: true }),
  // its answer can hold words that came from a server
  ...(((p.kind === 'act' && !p.rows) || p.returns) && {
    untrustedContentHint: true,
  }),
})

const entry = (p: ToolPlan, trap: string, to?: string) => {
  const e = {
    ...entryOf(p, trap),
    // the address the call answers, known before the page goes
    ...(p.goes && { g: to }),
  }
  // what only the second script can run is wrapped: the first one passes over it, and the second unwraps it when it starts
  return e.v || e.w || e.x !== undefined || e.g || e.q || p.changes
    ? { m: e }
    : e
}

/** Whether the rows script answers it (scripts/rowsHost.ts), as an island answers an act. */
const byRows = (p: ToolPlan) =>
  !!p.rows || (p.verb !== undefined && p.verb !== 'scheme')

const entryOf = (p: ToolPlan, trap: string) => ({
  n: p.name,
  d: p.description,
  i: p.input,
  h: hints(p),
  k: p.changes ? 'm' : byRows(p) ? 'a' : KIND[p.kind],
  // the name the island hears
  ...(p.act === undefined ? {} : { a: { name: p.act } }),
  ...(byRows(p) && {
    a: p.rows
      ? { name: p.name, rows: p.rows.field }
      : { name: p.verb, rows: 1 },
  }),
  ...(p.confirm === 'visitor' ? { w: 1 } : {}),
  // the call stays open for what the visitor's press brings back
  ...(p.confirm === 'visitor' && p.returns ? { o: 1 } : {}),
  ...(p.live ? { l: 1 } : {}),
  ...(p.params.length
    ? {
        p: Object.fromEntries(
          p.params.map(x => [
            x.name,
            // not a field that is switched off, nor the spam trap's
            `[${x.by === 'key' ? 'data-key' : 'name'}="${x.value}"]:enabled:not(.s-trap *)`,
          ]),
        ),
      }
    : {}),
  ...(p.state === undefined ? {} : { s: `data-s-${p.state}` }),
  // on the root, where the page's own script writes it
  ...(p.verb === 'scheme' && { s: 'class^=s-site' }),
  // the script leaves these words out of the text it returns; '' where the node holds no trap
  ...(p.returns === 'text' ? { x: trap } : {}),
  ...(p.values && { v: p.values }),
  ...(p.asks && { q: p.asks }),
})

/**
 * The inert table element for the tools whose elements were drawn, and the bytes of its JSON as written; undefined when none were.
 * `trap`: the words of a form's spam trap in the page's language.
 * The drawn tree then carries marks only for the tools the table lists, and none when there is no table.
 */
export function lowerTools(
  root: HtmlNode,
  plans: ToolPlan[],
  trap = UI.trap,
  /** Acts the page starts without: the table lists them, and the page's follow part marks the island when their time comes. */
  held: ReadonlySet<string> = new Set(),
): { node: HtmlNode; bytes: number; more: boolean; rows: boolean } | undefined {
  const tools = written(root, 'data-tm', written(root, 'data-t'))
  const fires = written(root, 'data-tf')
  const to = addresses(root)
  // a trigger-loaded tool cannot be run without its firing element, nor a link that leads nowhere (to a page that is off)
  const kept = plans.filter(
    p =>
      tools.has(p.name) &&
      (p.fire === undefined || fires.has(p.name)) &&
      (!p.goes || to.has(p.name)),
  )
  prune(root, new Set(kept.map(p => p.name).filter(n => !held.has(n))))
  if (!kept.length) return
  const values = picked(root)
  const traps = trapped(root)
  const table = kept.map(p =>
    entry(
      withRows(p, values.get(p.name)),
      traps.has(p.name) ? trap || UI.trap : '',
      to.get(p.name),
    ),
  )
  const content = JSON.stringify(table)
  return {
    /** A tool needs the second script. */
    more: table.some(e => 'm' in e),
    /** A tool is answered by the rows script. */
    rows: kept.some(byRows),
    node: {
      tag: 'script',
      attrs: { type: 'application/json', id: 'culm-tools' },
      raw: { kind: 'json', content },
    },
    bytes: byteLength(jsonText(content)),
  }
}
