// Runs an agent on each task with a skill and without it, and says whether the skill earned its place. Each run is paid for.
//   node --conditions=@culmjs/source --import tsx scripts/skill-bench/run.ts skills/culm-site/SKILL.md --out skills/culm-site/results.json
// The skill may be a stranger's: the agent has the tools of `culm mcp` for a site in a temporary folder, and no shell, files or web.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { main } from '../../packages/tools/src/cli/main.ts'
import { skillProblems } from './check.ts'
import { checkSite, readSite, TASKS, writeSite, type Task } from './tasks.ts'
import {
  MIN_RUNS,
  verdict,
  type Arm,
  type Run,
  type Verdict,
} from './verdict.ts'

export type Results = Verdict & {
  skill: string
  /** Of the text that was run: another text needs runs of its own. */
  sha256: string
  model: string
  claude: string
  culm: string
  date: string
  all: Run[]
}

export const hashOf = (text: string) =>
  createHash('sha256').update(text).digest('hex')

/** The commands of `culm`, as its help lists them. */
export async function culmCommands(): Promise<string[]> {
  let help = ''
  await main(['--help'], { out: s => void (help += s) })
  return [...new Set([...help.matchAll(/^ {2}([a-z]+)\b/gm)].map(m => m[1]!))]
}
/** The scripts of a new site's package.json. */
export const SITE_SCRIPTS = ['dev', 'build', 'check', 'mcp']

const TOOLS = ['describe', 'write', 'find', 'measure', 'build', 'render'].map(
  t => `mcp__culm__${t}`,
)
const MCP = JSON.stringify({
  mcpServers: {
    culm: {
      command: process.execPath,
      args: [
        '--conditions=@culmjs/source',
        '--import',
        import.meta.resolve('tsx'),
        fileURLToPath(
          new URL(
            '../../packages/tools/__tests__/cli/culm.ts',
            import.meta.url,
          ),
        ),
        'mcp',
      ],
    },
  },
})
// the agent and its tools get these alone, so a run does not hang on what else this computer has set
const ENV = [
  'PATH',
  'HOME',
  'USER',
  'TMPDIR',
  'CULM_CHROME',
  'ANTHROPIC_API_KEY',
]

type Part = {
  type: string
  id?: string
  name?: string
  input?: { skill?: string }
  tool_use_id?: string
  is_error?: boolean | null
}
/** What `claude --output-format stream-json` said: the last line is the result. Throws when the agent could not work at all. */
export function readStream(
  out: string,
  skill: string,
): Pick<Run, 'tokens' | 'turns' | 'costUsd' | 'opened'> & { stopped?: string } {
  const lines = out
    .split('\n')
    .filter(l => l.startsWith('{'))
    .map(l => JSON.parse(l))
  const end = lines.findLast(l => l.type === 'result')
  // a limit that was reached is the agent's own; any other error is a key, a network or a service
  const limit = /^error_max_/.test(end?.subtype ?? '')
  if (!end || (end.is_error && !limit))
    throw new Error(`The agent did not run: ${end?.result ?? out.slice(-500)}`)
  const u = end.usage
  const parts: Part[] = lines.flatMap(l =>
    Array.isArray(l.message?.content) ? l.message.content : [],
  )
  return {
    tokens:
      u.input_tokens +
      (u.cache_creation_input_tokens ?? 0) +
      (u.cache_read_input_tokens ?? 0) +
      u.output_tokens,
    turns: end.num_turns,
    costUsd: end.total_cost_usd,
    // a call that was refused leaves the skill unread
    opened: parts.some(
      c =>
        c.type === 'tool_use' &&
        c.name === 'Skill' &&
        c.input?.skill === skill &&
        parts.some(
          r =>
            r.type === 'tool_result' && r.tool_use_id === c.id && !r.is_error,
        ),
    ),
    ...(limit && { stopped: `The agent was stopped: ${end.subtype}.` }),
  }
}

function claude(cwd: string, args: string[], input = ''): Promise<string> {
  return new Promise((ok, no) => {
    const env = Object.fromEntries(ENV.map(k => [k, process.env[k]]))
    const p = spawn('claude', args, { cwd, env, timeout: 15 * 60_000 })
    let out = ''
    let err = ''
    p.stdout.on('data', d => (out += d))
    p.stderr.on('data', d => (err += d))
    p.on('error', no)
    p.on('close', code =>
      out ? ok(out) : no(new Error(`claude ended with ${code}: ${err}`)),
    )
    p.stdin.end(input)
  })
}

async function once(
  task: Task,
  arm: Arm,
  skill: { name: string; file: string },
  model: string,
): Promise<Run> {
  const dir = await mkdtemp(join(tmpdir(), 'culm-skill-'))
  try {
    await writeSite(dir)
    const before = await readSite(dir)
    if (typeof before === 'string') throw new Error(before)
    if (arm === 'with') {
      const to = join(dir, '.claude/skills', skill.name)
      await mkdir(to, { recursive: true })
      await cp(skill.file, join(to, 'SKILL.md'))
    }
    const began = performance.now()
    const out = await claude(
      dir,
      // both arms have the tool that opens a skill, so they differ by the skill alone
      `-p --verbose --output-format stream-json --no-session-persistence --permission-mode dontAsk --setting-sources project --strict-mcp-config --max-budget-usd 2 --tools Skill --model ${model}`
        .split(' ')
        .concat(
          '--mcp-config',
          MCP,
          '--allowedTools',
          ['Skill', ...TOOLS].join(','),
          // a second lock: check.ts already refuses a skill with either
          '--settings',
          '{"disableAllHooks":true,"disableSkillShellExecution":true}',
        ),
      task.prompt,
    )
    const seconds = Math.round((performance.now() - began) / 1000)
    const { stopped, ...said } = readStream(out, skill.name)
    const after = await readSite(dir)
    const problems = [
      ...(stopped ? [stopped] : []),
      ...(typeof after === 'string'
        ? [after]
        : [...task.grade(before, after), ...(await checkSite(dir))]),
    ]
    return { task: task.id, arm, problems, ...said, seconds }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

async function cli(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      runs: { type: 'string', default: String(MIN_RUNS) },
      model: { type: 'string', default: 'claude-sonnet-5-6' },
      task: { type: 'string' },
      'max-usd': { type: 'string', default: '20' },
      out: { type: 'string' },
      null: { type: 'boolean', default: false },
    },
  })
  const file = resolve(positionals[0] ?? '')
  const runs = Number(values.runs)
  const most = Number(values['max-usd'])
  const tasks = TASKS.filter(t => !values.task || t.id === values.task)
  if (
    basename(file) !== 'SKILL.md' ||
    !(Number.isInteger(runs) && runs >= 1 && runs <= 20) ||
    !(most > 0) ||
    !tasks.length ||
    !/^[\w.-]+$/.test(values.model)
  ) {
    console.error(
      'Usage: run.ts <folder>/SKILL.md [--runs 1-20] [--model id] [--task edit|page] [--max-usd n] [--out results.json] [--null]',
    )
    return 2
  }
  const text = await readFile(file, 'utf8')
  const name = basename(dirname(file))
  const wrong = skillProblems(name, text, await culmCommands(), SITE_SCRIPTS)
  if (wrong.length) {
    console.error(wrong.join('\n'))
    return 1
  }
  const all: Run[] = []
  const spent = () => all.reduce((n, r) => n + r.costUsd, 0)
  for (let i = 0; i < runs; i++)
    for (const task of tasks) {
      if (spent() >= most) {
        console.error(
          `Stopped at $${spent().toFixed(2)}: --max-usd is ${most}.`,
        )
        return 2
      }
      // the two arms at the same time, so a slow hour of the service is the same for both
      const pair = await Promise.all(
        (['with', 'without'] as const).map(async arm => ({
          // --null: no skill in either arm, to see how much two arms differ by chance
          ...(await once(
            task,
            values.null ? 'without' : arm,
            { name, file },
            values.model,
          )),
          arm,
        })),
      )
      for (const r of pair)
        console.log(
          `${task.id} ${i + 1}/${runs} ${r.arm}: ${r.problems.length ? `NO (${r.problems.join(' ')})` : 'done'}, ${r.tokens} tokens, ${r.turns} turns, $${r.costUsd.toFixed(3)}, ${r.seconds} s${r.opened ? ', opened the skill' : ''}`,
        )
      all.push(...pair)
    }
  const v = verdict(all)
  const pkg = new URL('../../packages/tools/package.json', import.meta.url)
  const results: Results = {
    skill: name,
    sha256: hashOf(text),
    ...v,
    model: values.model,
    claude: (await claude(tmpdir(), ['--version'])).trim(),
    culm: JSON.parse(await readFile(pkg, 'utf8')).version,
    date: new Date().toISOString().slice(0, 10),
    all,
  }
  if (values.out && !values.null)
    await writeFile(values.out, `${JSON.stringify(results, null, 2)}\n`)
  console.log(
    `${values.null ? 'NULL' : v.pass ? 'PASS' : 'FAIL'}: ${v.why} Done ${v.good.with}/${v.runs} with and ${v.good.without}/${v.runs} without; ${v.tokenRatio} times the tokens; opened in ${v.opened}; $${spent().toFixed(2)} in all.`,
  )
  return v.pass || values.null ? 0 : 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  cli().then(
    code => (process.exitCode = code),
    e => {
      console.error(e instanceof Error ? e.message : e)
      process.exitCode = 2
    },
  )
