import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { attempt, withdraw, type Result } from '../standing-eval.ts'

const res = (favourable: boolean, release: string): Result => ({
  measurement: 'build',
  date: '2026-01-01',
  release,
  favourable,
  report: 'x.md',
})

test('no result is withdrawn, "no run"', () => {
  const w = withdraw(undefined, '0.3.0')
  assert.equal(w.withdraw, true)
  assert.match(w.why, /no run/)
})

test('an unfavourable result is withdrawn at any release', () => {
  for (const v of ['0.0.0', '0.1.0', '5.0.0'])
    assert.equal(withdraw(res(false, '0.0.0'), v).withdraw, true)
})

test('a favourable result at 0.1.0 is kept at 0.3.0, withdrawn at 0.4.0 and 1.0.0', () => {
  assert.equal(withdraw(res(true, '0.1.0'), '0.3.0').withdraw, false)
  assert.equal(withdraw(res(true, '0.1.0'), '0.4.0').withdraw, true)
  assert.equal(withdraw(res(true, '0.1.0'), '1.0.0').withdraw, true)
})

const SENTINEL = 'sentinel-key-do-not-print-7f3a'
const script = join(import.meta.dirname, '..', 'standing-eval.ts')
function run(root: string) {
  const env = { ...process.env, AI_GATEWAY_API_KEY: SENTINEL }
  const out = execFileSync(
    process.execPath,
    [
      '--conditions=@culmjs/source',
      '--import',
      'tsx',
      script,
      '--root',
      root,
      '--date',
      '2026-12-05',
    ],
    { env, encoding: 'utf8' },
  )
  return {
    out,
    report: readFileSync(join(root, 'docs/evaluation/2026-12-05.md'), 'utf8'),
  }
}
function tempRoot() {
  const root = mkdtempSync(join(tmpdir(), 'standing-eval-'))
  mkdirSync(join(root, 'packages-private'))
  mkdirSync(join(root, 'docs/evaluation'), { recursive: true })
  // A fixed record of two unfavourable results, not the repository's live results.json, which changes with every measurement.
  writeFileSync(
    join(root, 'docs/evaluation/results.json'),
    JSON.stringify([
      {
        measurement: 'render',
        date: '2026-12-04',
        release: '0.0.0',
        favourable: false,
        report: 'docs/comparison/stage-9-v2.md',
      },
      {
        measurement: 'build',
        date: '2026-11-27',
        release: '0.0.0',
        favourable: false,
        report: 'docs/comparison/stage-5.md',
        note: 'not judged: ruling 24 was written after this run (Open question 8)',
      },
    ]),
  )
  return root
}

test('without --paid, an empty packages-private gives three "not run" with causes; no key in output; same text twice', () => {
  const root = tempRoot()
  const a = run(root)
  const rows = a.report
    .split('\n')
    .filter(l => /^\| (build|render|read) /.test(l))
  assert.equal(rows.length, 3)
  for (const r of rows) assert.match(r, /not run: \S/)
  assert.match(rows[0]!.split(' | ')[1]!, /stage-5\.md/)
  assert.match(a.report, /none apply/)
  assert.ok(!a.out.includes(SENTINEL) && !a.report.includes(SENTINEL))
  assert.equal(run(root).report, a.report)
})

test('with --paid, a harness that refuses is "not run" with its refusal as the cause, never a verdict', () => {
  const root = tempRoot()
  mkdirSync(join(root, 'packages-private/read-compare'))
  // a stand-in harness, not the real one: it refuses and exits 1
  writeFileSync(
    join(root, 'packages-private/read-compare/run.ts'),
    "console.error('Refusing to start: protocol not frozen'); process.exit(1)\n",
  )
  const env = { ...process.env, AI_GATEWAY_API_KEY: SENTINEL }
  const out = execFileSync(
    process.execPath,
    [
      '--conditions=@culmjs/source',
      '--import',
      'tsx',
      script,
      '--root',
      root,
      '--date',
      '2026-12-05',
      '--paid',
    ],
    { env, encoding: 'utf8' },
  )
  assert.match(
    out,
    /\| read \| not run: refused: Refusing to start: protocol not frozen/,
  )
  assert.ok(!out.includes(SENTINEL))
})

function paidRun(
  root: string,
  env: Record<string, string | undefined>,
  extra: string[] = [],
) {
  return spawnSync(
    process.execPath,
    [
      '--conditions=@culmjs/source',
      '--import',
      'tsx',
      script,
      '--root',
      root,
      '--date',
      '2026-12-05',
      '--paid',
      ...extra,
    ],
    {
      env: {
        ...process.env,
        AI_GATEWAY_API_KEY: undefined,
        ...env,
      } as NodeJS.ProcessEnv,
      encoding: 'utf8',
    },
  )
}
function standIn(root: string, body: string) {
  mkdirSync(join(root, 'packages-private/read-compare'), { recursive: true })
  writeFileSync(join(root, 'packages-private/read-compare/run.ts'), body)
}

test('a clean paid run says no result is recorded and where to add it', () => {
  const root = tempRoot()
  standIn(root, "console.log('done')\n")
  const r = paidRun(root, { AI_GATEWAY_API_KEY: SENTINEL })
  assert.match(
    r.stdout,
    /\| read \| run: no result recorded yet; add it to results\.json from the harness's analysis \(packages-private\/read-compare\/records-/,
  )
  assert.match(r.stdout, /needs a Result added to results\.json by hand/)
})

test('a harness that prints the key and stops partway: key masked, wording says paid calls may have been made', () => {
  const root = tempRoot()
  standIn(
    root,
    `console.log('key ${SENTINEL}'); console.error('boom ${SENTINEL}'); process.exit(3)\n`,
  )
  const r = paidRun(root, { AI_GATEWAY_API_KEY: SENTINEL })
  assert.match(r.stdout, /stopped \(exit 3\), paid calls may have been made/)
  assert.ok(!r.stdout.includes(SENTINEL) && !r.stderr.includes(SENTINEL))
  assert.ok(
    !readFileSync(join(root, 'docs/evaluation/2026-12-05.md'), 'utf8').includes(
      SENTINEL,
    ),
  )
})

test('--paid with the key unset starts no harness', () => {
  const root = tempRoot()
  standIn(
    root,
    `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(join(root, 'started'))}, '1')\n`,
  )
  const r = paidRun(root, {})
  assert.match(r.stdout, /\| read \| not run: AI_GATEWAY_API_KEY is not set/)
  assert.match(r.stdout, /\| render \| not run: harness missing/)
  assert.equal(existsSync(join(root, 'started')), false)
})

test('bad flags and a malformed results.json are errors', () => {
  const root = tempRoot()
  const raw = (...args: string[]) =>
    spawnSync(
      process.execPath,
      ['--conditions=@culmjs/source', '--import', 'tsx', script, ...args],
      { encoding: 'utf8' },
    ).status
  assert.equal(raw('--root', root, '--date', '../x'), 2)
  assert.equal(raw('--root'), 2)
  assert.equal(raw('--root', '--paid'), 2)
  writeFileSync(
    join(root, 'docs/evaluation/results.json'),
    '[{"measurement":"x"}]',
  )
  assert.equal(raw('--root', root), 2)
  writeFileSync(join(root, 'docs/evaluation/results.json'), '{nope')
  assert.equal(raw('--root', root), 2)
})

test('a harness that cannot start or is killed is a row, not a crash; no hand-added line without a run row', () => {
  const root = tempRoot()
  standIn(root, '')
  const was = process.env.AI_GATEWAY_API_KEY
  process.env.AI_GATEWAY_API_KEY = SENTINEL
  try {
    const stub = (r: object) => (() => r) as unknown as typeof spawnSync
    const noStart = attempt(
      'read',
      root,
      true,
      stub({
        error: Object.assign(new Error(SENTINEL), { code: 'ENOENT' }),
        status: null,
        stderr: undefined,
        stdout: undefined,
      }),
    )
    assert.deepEqual(noStart, {
      ran: false,
      cause: 'harness could not start (ENOENT)',
    })
    const killed = attempt(
      'read',
      root,
      true,
      stub({ status: null, signal: 'SIGKILL', stderr: '', stdout: '' }),
    )
    assert.match(
      killed.cause!,
      /^stopped \(signal SIGKILL\), paid calls may have been made/,
    )
  } finally {
    if (was === undefined) delete process.env.AI_GATEWAY_API_KEY
    else process.env.AI_GATEWAY_API_KEY = was
  }
  const plain = run(tempRoot()).report
  assert.ok(!plain.includes('by hand'))
})
