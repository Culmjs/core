// The tool table of a page and the marks that point it at the page's elements. Experimental.
import type { ToolPlan } from '../validate/index.ts'
import { byteLength } from './budgets.ts'
import { jsonText, type HtmlNode } from './html.ts'

const CLASS = { read: 'r', page: 'p', send: 's' }
const KIND = { click: 'c', form: 'f', trigger: 't', act: 'a' }

/** Node id to the tool names its element carries, and to the names it fires; space-separated. */
export function toolMarks(plans: ToolPlan[]) {
  const tools = new Map<string, string>()
  const fires = new Map<string, string>()
  const add = (to: Map<string, string>, id: string, name: string) => {
    const had = to.get(id)
    to.set(id, had === undefined ? name : `${had} ${name}`)
  }
  for (const p of plans) {
    add(tools, p.node, p.name)
    if (p.fire !== undefined) add(fires, p.fire, p.name)
  }
  return { tools, fires }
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

const entry = (p: ToolPlan) => ({
  n: p.name,
  d: p.description,
  i: p.input,
  c: CLASS[p.class],
  k: KIND[p.kind],
  ...(p.confirm === 'visitor' ? { w: 1 } : {}),
  ...(p.live ? { l: 1 } : {}),
  ...(p.params.length
    ? { p: Object.fromEntries(p.params.map(x => [x.name, x.value])) }
    : {}),
  ...(p.state === undefined ? {} : { s: p.state }),
})

/** The inert table element for the tools whose elements were drawn, and the bytes of its JSON as written; undefined when none were. */
export function lowerTools(
  root: HtmlNode,
  plans: ToolPlan[],
): { node: HtmlNode; bytes: number } | undefined {
  const tools = written(root, 'data-t')
  const fires = written(root, 'data-tf')
  // a trigger-loaded tool cannot be run without its firing element
  const kept = plans.filter(
    p => tools.has(p.name) && (p.fire === undefined || fires.has(p.name)),
  )
  if (!kept.length) return
  const content = JSON.stringify(kept.map(entry))
  return {
    node: {
      tag: 'script',
      attrs: { type: 'application/json', id: 'culm-tools' },
      raw: { kind: 'json', content },
    },
    bytes: byteLength(jsonText(content)),
  }
}
