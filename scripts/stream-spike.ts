// Generative UI spike (stage 9, part A): replays hand-written streams, one op per line, into a surface and prints every refusal.
//   node --conditions=@culmjs/source --import tsx scripts/stream-spike.ts
import { pathToFileURL } from 'node:url'
import type { Problem, SurfaceOp, SurfaceProfile } from '@culmjs/core'
import {
  make,
  readStream,
  rows,
  STREAMS,
} from '../packages/surface/__tests__/kit.ts'
import { ask, type Outcome } from './surface-spike.ts'

export type Replayed = { line: number; ok: boolean; problems?: Problem[] }

/** The spike's stand-in for the writer: each line is its own batch on one surface. */
export function replay(
  lines: string[],
  o: { profile?: SurfaceProfile } = {},
): Replayed[] {
  const surface = make({
    data: rows(['a', 'Write the report'], ['b', 'Send the invoice']),
    ...(o.profile && { profile: o.profile }),
  })
  return lines.map((text, i) => {
    const line = i + 1
    let op: SurfaceOp
    try {
      op = JSON.parse(text)
    } catch (e) {
      return {
        line,
        ok: false,
        problems: [
          {
            code: 'INVALID_OPERATION',
            message: `The line is not JSON: ${(e as Error).message}`,
          },
        ],
      }
    }
    const r = surface.apply([op])
    return r.ok ? { line, ok: true } : { line, ok: false, problems: r.problems }
  })
}

type Added = { id?: unknown; children?: Added[] }
/** Calls `visit` on an added node and every node under it. */
export function walkAdded(node: Added, visit: (n: Added) => void): void {
  visit(node)
  for (const c of node.children ?? []) walkAdded(c, visit)
}

/** What the natural-order run found, in plain words: each is a rule about the order of lines, for the writer's description. */
export const ORDER_RULES: string[] = [
  "A form with an action must arrive with its submit button in the same add: put the button, a button with no action, in the form's children. A button added to the form later comes too late, and the form is refused.",
  'A list must arrive with its row, at least one child, in the same add. An empty list is refused.',
  'A field can only be added inside a form that is already there.',
  'A node whose add was refused is not in the page: every later line that names it as a parent or target is refused, and every later index in the same parent is one too high.',
]

const QUESTIONS: [string, () => Promise<Omit<Outcome, 'question'>>][] = [
  [
    'natural streams',
    async () => {
      const out: string[] = []
      for (const name of STREAMS) {
        const lines = readStream(name)
        const result = replay(lines)
        const bad = result.filter(r => !r.ok)
        out.push(
          `${name}: ${lines.length - bad.length}/${lines.length} accepted`,
        )
        for (const r of bad)
          for (const p of r.problems!)
            out.push(
              `  line ${r.line}: ${p.code} rule=${p.rule ?? '-'} node=${p.nodeId ?? '-'} ${p.message}`,
            )
      }
      return { verdict: 'figures', detail: out.join('\n') }
    },
  ],
]

async function main() {
  const outcomes: Outcome[] = []
  for (const [question, run] of QUESTIONS)
    outcomes.push(await ask(question, run))
  for (const o of outcomes) {
    console.log(`${o.question}: ${o.verdict}`)
    console.log(o.detail)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main()
