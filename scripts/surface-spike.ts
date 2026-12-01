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
