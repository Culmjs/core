// Whether a skill earned its place: quality and tokens no worse than with no skill, and one of them clearly better.

export type Arm = 'with' | 'without'
export type Run = {
  task: string
  arm: Arm
  /** Why the site is not what was asked for; empty: it is. */
  problems: string[]
  /** All the model read and wrote, what came from its cache included. */
  tokens: number
  turns: number
  costUsd: number
  seconds: number
  /** Whether the agent opened the skill. */
  opened: boolean
}
export type Verdict = {
  pass: boolean
  why: string
  /** Runs that did what was asked. */
  good: Record<Arm, number>
  /** Runs of each arm. */
  runs: number
  /** Tokens with the skill for each token without it: the median of each task, and the mean of the tasks. */
  tokenRatio: number
  opened: number
}

/** Fewer runs of a task than this say nothing: two runs of one task often differ more than a skill changes. */
export const MIN_RUNS = 5
/** shortcut: these three are guesses; set them from two arms with no skill (`--null`), once that has been run. */
const TOKENS_BETTER = 0.85
const TOKENS_WORSE = 1.05
const GOOD_BETTER = 0.2

const median = (list: number[]) => {
  const s = [...list].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

const amount = (n: unknown) =>
  typeof n === 'number' && Number.isFinite(n) && n >= 0
/** Whether it is a run: results.json is a file anyone can edit. */
const isRun = (r: Run) =>
  typeof r?.task === 'string' &&
  (r.arm === 'with' || r.arm === 'without') &&
  Array.isArray(r.problems) &&
  r.problems.every(p => typeof p === 'string') &&
  amount(r.tokens) &&
  r.tokens > 0 &&
  [r.turns, r.costUsd, r.seconds].every(amount) &&
  typeof r.opened === 'boolean'

export function verdict(runs: readonly Run[]): Verdict {
  if (!Array.isArray(runs) || !runs.every(isRun))
    throw new Error('A run is damaged: run the benchmark again.')
  const of = (arm: Arm, task?: string) =>
    runs.filter(r => r.arm === arm && (task === undefined || r.task === task))
  const tasks = [...new Set(runs.map(r => r.task))]
  const fewest = Math.min(
    ...tasks.flatMap(t => [of('with', t).length, of('without', t).length]),
  )
  if (!tasks.length || !fewest)
    throw new Error('Each task needs a run with the skill and one without it.')
  const good = (arm: Arm) => of(arm).filter(r => !r.problems.length).length
  const ratios = tasks.map(
    t =>
      median(of('with', t).map(r => r.tokens)) /
      median(of('without', t).map(r => r.tokens)),
  )
  const tokenRatio = ratios.reduce((a, b) => a + b, 0) / ratios.length
  const share = (arm: Arm) => good(arm) / of(arm).length
  // an epsilon, as 0.8 - 0.6 is a little less than 0.2
  const gain = share('with') - share('without') + 1e-9
  const opened = of('with').filter(r => r.opened).length
  const [pass, why] =
    fewest < MIN_RUNS
      ? [false, `${fewest} runs of a task are too few: run ${MIN_RUNS}.`]
      : opened * 2 < of('with').length
        ? [
            false,
            'The agent seldom opened the skill: say in its description when to use it.',
          ]
        : gain < 0
          ? [false, 'Fewer runs did what was asked with the skill.']
          : tokenRatio > TOKENS_WORSE
            ? [false, 'The skill costs more tokens.']
            : gain >= GOOD_BETTER
              ? [true, 'More runs did what was asked, for no more tokens.']
              : tokenRatio <= TOKENS_BETTER
                ? [true, 'The work is as good, for clearly fewer tokens.']
                : [false, 'The skill makes no clear difference.']
  return {
    pass,
    why,
    good: { with: good('with'), without: good('without') },
    runs: of('with').length,
    tokenRatio: Math.round(tokenRatio * 1000) / 1000,
    opened,
  }
}
