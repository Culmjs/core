// Standing evaluation: the report of the three measurements and the withdrawal rule (ruling 23).
//   R scripts/standing-eval.ts [--paid] [--date YYYY-MM-DD] [--root DIR]
// Without --paid nothing paid runs and the key is never read. --root holds packages-private/ and docs/evaluation/ (default: this repository).
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export type Measurement = 'build' | 'render' | 'read'
export type Result = {
  measurement: Measurement
  date: string
  release: string
  favourable: boolean
  report: string
  note?: string
}

const REPO = join(import.meta.dirname, '..')

/** `paid` is the harness's own paid command. */
export const HARNESSES: Record<
  Measurement,
  { path: string; paid?: string[]; cannotRun?: string }
> = {
  build: {
    path: 'packages-private/agent-compare/run.ts',
    cannotRun:
      'recorded on the removed starter (docs/comparison/stage-5.md line 1)',
  },
  render: {
    path: 'packages-private/render-compare-v2/run.ts',
    paid: ['--phase', 'main', '--paid'],
  },
  read: { path: 'packages-private/read-compare/run.ts', paid: ['--paid'] },
}

const POSITIONING: Record<Measurement, string> = {
  build:
    'Build: agents build with Culm at lower cost and in less time, with the figures',
  render:
    'Render: generative UI as a second product surface, with the full comparison',
  read: 'Read: a line for reading, with the figures',
}

const parts = (v: string) => v.split('.').map(Number) as [number, number]

/** Ruling 23. A major change counts as more than two minors. No input hashes are tracked. */
export function withdraw(
  latest: Result | undefined,
  current: string,
): { withdraw: boolean; why: string } {
  if (!latest) return { withdraw: true, why: 'no run' }
  if (!latest.favourable)
    return { withdraw: true, why: 'latest result is unfavourable' }
  const [cMaj, cMin] = parts(current)
  const [lMaj, lMin] = parts(latest.release)
  if (cMaj !== lMaj || cMin - lMin > 2)
    return {
      withdraw: true,
      why: `release ${current} is more than two minors after ${latest.release}`,
    }
  return {
    withdraw: false,
    why: `release ${current} is within two minors of ${latest.release}`,
  }
}

type Outcome = { ran: boolean; cause?: string }

function attempt(m: Measurement, root: string, paid: boolean): Outcome {
  const h = HARNESSES[m]
  if (h.cannotRun) return { ran: false, cause: h.cannotRun }
  if (!existsSync(join(root, h.path)))
    return { ran: false, cause: `harness missing (${h.path})` }
  if (!paid || !h.paid)
    return { ran: false, cause: 'no owner leave (--paid not given)' }
  // The one place the key is touched: checked for presence, never printed.
  if (!process.env.AI_GATEWAY_API_KEY)
    return { ran: false, cause: 'AI_GATEWAY_API_KEY is not set' }
  const p = spawnSync(
    process.execPath,
    [
      '--conditions=@culmjs/source',
      '--import',
      'tsx',
      join(root, h.path),
      ...h.paid,
    ],
    { encoding: 'utf8', cwd: REPO },
  )
  // A refusal is not a verdict. shortcut: a finished run is not turned into a Result here, add it to results.json from the harness's own analysis.
  if (p.status !== 0)
    return {
      ran: false,
      cause: `harness refused or failed: ${(p.stderr || p.stdout || `exit ${p.status}`).trim().split('\n').slice(0, 3).join(' / ')}`,
    }
  return { ran: true }
}

export function report(
  date: string,
  current: string,
  results: Result[],
  outcomes: Record<Measurement, Outcome>,
): string {
  const ms: Measurement[] = ['build', 'render', 'read']
  const rows = ms.map(m => {
    const latest = results
      .filter(r => r.measurement === m)
      .sort((a, b) => a.date.localeCompare(b.date))
      .at(-1)
    const w = withdraw(latest, current)
    const o = outcomes[m]
    return {
      m,
      w,
      line: `| ${m} | ${o.ran ? 'run' : `not run: ${o.cause}`} | ${latest ? `${latest.date} (${latest.report})` : 'none'} | ${latest?.release ?? '-'} | ${latest ? (latest.favourable ? 'yes' : `no${latest.note ? ` (${latest.note})` : ''}`) : '-'} | ${w.withdraw ? 'yes' : 'no'} | ${w.why} |`,
    }
  })
  const apply = rows
    .filter(r => !r.w.withdraw)
    .map(r => `- ${POSITIONING[r.m]}`)
  return [
    `# Standing evaluation, ${date}`,
    '',
    `Release ${current}.`,
    '',
    '| measurement | run this time | latest run | release | favourable | withdraw? | why |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map(r => r.line),
    '',
    '## Positioning rows that apply',
    '',
    ...(apply.length ? apply : ['None apply.']),
    '',
  ]
    .join('\n')
    .replace('None apply.', 'none apply')
}

if (import.meta.main) {
  const a = process.argv.slice(2)
  const get = (k: string) => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined)
  const root = get('--root') ?? REPO
  const date = get('--date') ?? new Date().toISOString().slice(0, 10)
  const current: string = JSON.parse(
    readFileSync(join(REPO, 'packages/core/package.json'), 'utf8'),
  ).version
  const file = join(root, 'docs/evaluation/results.json')
  const results: Result[] = existsSync(file)
    ? JSON.parse(readFileSync(file, 'utf8'))
    : []
  const outcomes = Object.fromEntries(
    (['build', 'render', 'read'] as const).map(m => [
      m,
      attempt(m, root, a.includes('--paid')),
    ]),
  ) as Record<Measurement, Outcome>
  mkdirSync(join(root, 'docs/evaluation'), { recursive: true })
  const text = report(date, current, results, outcomes)
  writeFileSync(join(root, `docs/evaluation/${date}.md`), text)
  console.log(text)
}
