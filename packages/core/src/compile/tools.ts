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
  const add = (to: Map<string, string>, id: string, name: string) => {
    const had = to.get(id)
    to.set(id, had === undefined ? name : `${had} ${name}`)
  }
  for (const p of plans) {
    add(p.changes ? changes : tools, p.node, p.name)
    if (p.fire !== undefined) add(fires, p.fire, p.name)
  }
  return { tools, fires, changes }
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

/** Keeps in each mark only the names in `listed`; a mark left empty is removed. */
function prune(e: HtmlNode | string, listed: Set<string>) {
  if (typeof e === 'string') return
  for (const attr of ['data-t', 'data-tf', 'data-tm']) {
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
  ...((p.kind === 'act' || p.returns) && { untrustedContentHint: true }),
})

const entry = (p: ToolPlan, trap: string, to?: string) => {
  const e = {
    ...entryOf(p, trap),
    // the address the call answers, known before the page goes
    ...(p.goes && { g: to }),
  }
  // what only the second script can run is wrapped: the first one passes over it, and the second unwraps it when it starts
  return e.v || e.o || e.g || e.q || p.changes ? { m: e } : e
}

/** Whether the rows script answers it (scripts/rowsHost.ts), as an island answers an act. */
const byRows = (p: ToolPlan) => p.verb !== undefined && p.verb !== 'scheme'

const entryOf = (p: ToolPlan, trap: string) => ({
  n: p.name,
  d: p.description,
  i: p.input,
  h: hints(p),
  k: p.changes ? 'm' : byRows(p) ? 'a' : KIND[p.kind],
  // the name the island hears
  ...(p.act === undefined ? {} : { a: { name: p.act } }),
  ...(byRows(p) && { a: { name: p.verb, rows: 1 } }),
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
  ...(p.verb === 'scheme' && { s: 'data-scheme' }),
  // the script leaves these words out of the text it returns
  ...(p.returns === 'text' ? { x: trap || UI.trap } : {}),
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
  prune(root, new Set(kept.map(p => p.name)))
  if (!kept.length) return
  const table = kept.map(p => entry(p, trap, to.get(p.name)))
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
