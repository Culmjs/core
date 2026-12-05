import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { withdraw, type Result } from '../standing-eval.ts'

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
  copyFileSync(
    join(import.meta.dirname, '../../docs/evaluation/results.json'),
    join(root, 'docs/evaluation/results.json'),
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
    /\| read \| not run: harness refused or failed: Refusing to start: protocol not frozen/,
  )
  assert.ok(!out.includes(SENTINEL))
})
