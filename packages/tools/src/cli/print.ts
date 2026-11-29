import {
  toolsOf,
  type Problem,
  type Registry,
  type SiteDocument,
  type ToolEntry,
} from '@culmjs/core'
import type { Finding } from '@culmjs/core/measure'
import { line } from '../packages/approve.ts'

type Where = { file?: string; line?: number; column?: number }

/** `file:line:column code-or-check message`, and the allowed values on the next line. A part the problem lacks is left out. */
export function formatLocated(p: (Problem | Finding) & Where): string {
  const at = [p.file, p.line, p.column].filter(x => x !== undefined).join(':')
  const what = 'code' in p ? p.code : p.check
  const allowed = 'allowed' in p && p.allowed?.length ? p.allowed : undefined
  return (
    `${[at, what, p.message].filter(Boolean).join(' ')}` +
    (allowed ? `\n  allowed: ${allowed.join(', ')}` : '')
  )
}

type Shown = Pick<ToolEntry, 'name' | 'class' | 'description' | 'confirm'>

/** A page's tools under its id. What an author or an agent wrote is escaped and kept on its own line; nothing is cut. */
export const toolLines = (page: string, ...tools: Shown[]): string =>
  `${line(page, Infinity)}:\n${tools.map(toolLine).join('')}`
const toolLine = (t: Shown) =>
  `  ${[
    line(t.name, Infinity),
    t.class,
    t.confirm === 'visitor'
      ? 'waits for the visitor'
      : 'runs without the visitor',
    line(t.description, Infinity),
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

export const printTools = (
  doc: SiteDocument,
  registry: Registry,
  out: (text: string) => void,
) => out(toolsText(doc, registry))
