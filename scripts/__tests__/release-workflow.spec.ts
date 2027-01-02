import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const read = (name: string) =>
  readFileSync(
    join(import.meta.dirname, '../../.github/workflows', name),
    'utf8',
  )
const ci = read('ci.yml')
const release = read('release.yml')
const packages = read('github-packages.yml')
const skills = read('skills.yml')

// the text of each job, by name: a job starts at a two-space key under `jobs:`
const jobs = (workflow: string) => {
  const body = workflow.slice(workflow.indexOf('\njobs:\n') + 7)
  const out: Record<string, string> = {}
  for (const part of body.split(/\n(?= {2}[\w-]+:\n)/)) {
    const name = /^\s*([\w-]+):/.exec(part)?.[1]
    if (name) out[name] = part
  }
  return out
}
const top = (workflow: string) => workflow.slice(0, workflow.indexOf('\njobs:'))

test('every action is pinned to a commit', () => {
  for (const [name, text] of [
    ['ci.yml', ci],
    ['release.yml', release],
    ['github-packages.yml', packages],
    ['skills.yml', skills],
  ]) {
    const uses = [...text.matchAll(/uses:\s*(\S+)/g)].map(m => m[1])
    assert.ok(uses.length > 0, name)
    for (const ref of uses)
      assert.match(
        ref,
        /^(\.\/|[\w-]+\/[\w-]+@[0-9a-f]{40}$)/,
        `${name}: ${ref}`,
      )
  }
})

test('no checkout leaves the token in the git config', () => {
  for (const text of [ci, release, skills]) {
    const checkouts = text.split(/uses:\s*actions\/checkout@/).slice(1)
    assert.ok(checkouts.length > 0)
    for (const step of checkouts)
      assert.match(step.split('\n      - ')[0], /persist-credentials: false/)
  }
})

test('the workflows start read-only; only the publishing job may write', () => {
  assert.match(top(ci), /\npermissions:\n {2}contents: read\n/)
  assert.match(top(release), /\npermissions:\n {2}contents: read\n/)
  assert.doesNotMatch(top(release), /:\s*write\b/)
  assert.doesNotMatch(ci, /:\s*write\b/)
  const writers = Object.entries(jobs(release))
    .filter(([, text]) => /: write|secrets\./.test(text))
    .map(([name]) => name)
  assert.deepEqual(writers, ['publish', 'github-packages'])
  // the second writer only calls github-packages.yml, after npm has the release, and may write packages alone
  const call = jobs(release)['github-packages']
  assert.match(call, /needs: publish\n/)
  assert.match(call, /uses: \.\/\.github\/workflows\/github-packages\.yml/)
  assert.doesNotMatch(call, /contents: write|id-token|secrets\./)
  assert.match(top(packages), /\npermissions:\n {2}contents: read\n/)
  assert.doesNotMatch(top(packages), /:\s*write\b/)
})

test('GitHub Packages gets the release tarballs of the four scoped packages, and runs nothing of the repository', () => {
  const { publish } = jobs(packages)
  assert.match(publish, /packages: write/)
  assert.doesNotMatch(
    publish,
    /contents: write|id-token|actions\/checkout|npm (ci|install|run)/,
  )
  assert.deepEqual(loopOver(publish), ['core tools surface webmcp'])
  assert.match(publish, /gh release download/)
  assert.match(publish, /registry-url: https:\/\/npm\.pkg\.github\.com/)
  // the tag input reaches the shell only through env
  assert.doesNotMatch(publish.slice(publish.indexOf('run: |')), /\$\{\{/)
})

test('the publishing job waits for the whole of CI, the browser suite included', () => {
  const { publish, ...rest } = jobs(release)
  const [name] =
    Object.entries(rest).find(([, text]) =>
      /uses: \.\/\.github\/workflows\/ci\.yml/.test(text),
    ) ?? []
  assert.ok(name, 'release.yml calls ci.yml')
  assert.match(publish, new RegExp(`needs: \\[?${name}\\]?\\n`))
  assert.match(ci, /\n {2}workflow_call:/)
  assert.match(jobs(ci).browser, /npm run test:browser/)
  // a tag push also starts ci.yml directly: the called run must not share its group, or one cancels the other
  assert.match(top(ci), /group: .*\$\{\{ github\.workflow \}\}/)
})

test('the job that holds the tokens runs no install script, test or lint', () => {
  const { publish } = jobs(release)
  assert.match(publish, /npm ci --ignore-scripts/)
  assert.doesNotMatch(
    publish,
    /npm (run )?(test|lint)|npm run (typecheck|check:)/,
  )
})

test('the packages are published by trusted publishing, with no npm token', () => {
  const { publish } = jobs(release)
  assert.doesNotMatch(release, /NPM_TOKEN|NODE_AUTH_TOKEN/)
  assert.match(publish, /id-token: write/)
  const npm = publish.match(
    /npm install --global --ignore-scripts npm@(\d+)\.(\d+)\.(\d+)/,
  )
  assert.ok(npm, 'the job installs an exact npm')
  const [major, minor, patch] = npm.slice(1).map(Number)
  assert.ok(
    major > 11 || (major === 11 && (minor > 5 || (minor === 5 && patch >= 1))),
    'npm 11.5.1 or later',
  )
  assert.ok(
    publish.indexOf('npm install --global') < publish.indexOf('npm publish'),
  )
})

test('every package is built before the first publish, so a run after a partial publish still has core', () => {
  const { publish } = jobs(release)
  const build = publish.indexOf('npm run pack:all')
  assert.ok(build > 0, 'the publishing job builds every package')
  assert.ok(build < publish.indexOf('npm publish'))
})

const scripts: Record<string, string> = JSON.parse(
  readFileSync(join(import.meta.dirname, '../../package.json'), 'utf8'),
).scripts

const PACKAGES = ['core', 'tools', 'surface', 'webmcp', 'culmjs']
const loopOver = (text: string) =>
  [...text.matchAll(/for dir in ([\w ]+); do/g)].map(m => m[1])

test('the version check and the publish loop cover the five packages, the launcher last, after the tools it pins', () => {
  const { publish } = jobs(release)
  assert.deepEqual(loopOver(publish), [PACKAGES.join(' '), PACKAGES.join(' ')])
})

test('culmjs is published under latest, the scoped packages under the tag of the version', () => {
  const { publish } = jobs(release)
  const publishStep = publish.slice(publish.indexOf('name: Publish to npm'))
  assert.match(publishStep, /ponytail: culmjs always takes latest/)
  // one publish command, and its tag is chosen by package
  assert.equal(publishStep.match(/npm publish/g)?.length, 1)
  assert.match(
    publishStep,
    /if \[ "\$dir" = culmjs \]; then tag=latest; else tag="\$NPM_TAG"; fi/,
  )
  assert.match(publishStep, /npm publish [^\n]*--tag "\$tag"/)
})

test('pack:all packs the five packages, the launcher after the tools', () => {
  const packed = [
    ...scripts['pack:all'].matchAll(/npm pack --workspace=packages\/(\w+)/g),
  ].map(m => m[1])
  assert.deepEqual([...packed].sort(), [...PACKAGES].sort())
  assert.ok(packed.indexOf('culmjs') > packed.indexOf('tools'))
})

test('a test that hangs is stopped and reported: both test scripts set a limit per test', () => {
  assert.match(scripts.test, /--test-timeout=\d+/)
  assert.match(scripts['test:browser'], /--test-timeout=\d+/)
})

test('no root script needs a POSIX shell: no single-quoted glob, no mkdir, rm, cp or mv', () => {
  for (const [name, text] of Object.entries(scripts)) {
    assert.doesNotMatch(text, /'[^']*\*[^']*'/, name)
    assert.doesNotMatch(text, /(^|&&\s*)(mkdir|rm|cp|mv)\s/, name)
  }
})

test('the unit tests run on the lowest Node the packages allow, and on a newer line', () => {
  const { check } = jobs(ci)
  const cells = [
    ...check.matchAll(/- \{ os: ([\w.-]+), node: '([\d.]+)' \}/g),
  ].map(m => ({ os: m[1], node: m[2] }))
  const floor = JSON.parse(
    readFileSync(join(import.meta.dirname, '../../package.json'), 'utf8'),
  ).engines.node.replace('>=', '')
  assert.ok(
    cells.some(c => c.node.startsWith(`${floor}.`)),
    `no cell on Node ${floor}`,
  )
  assert.ok(
    cells.some(c => Number(c.node.split('.')[0]) > Number(floor.split('.')[0])),
    'no cell on a newer Node line',
  )
  assert.match(check, /runs-on: \$\{\{ matrix\.os \}\}/)
  assert.match(check, /node-version: \$\{\{ matrix\.node \}\}/)
})

test('the paid run of a skill is started by hand from main, runs the code of main, and gives the key to one step', () => {
  assert.match(skills, /\non:\n {2}workflow_dispatch:\n/)
  assert.doesNotMatch(top(skills), /pull_request|push:|schedule:/)
  assert.match(top(skills), /\npermissions:\n {2}contents: read\n/)
  assert.doesNotMatch(skills, /:\s*write\b/)
  const { bench } = jobs(skills)
  assert.match(bench, /if: github\.ref == 'refs\/heads\/main'/)
  assert.match(bench, /environment: skill-benchmark\n/)
  // of a pull request it reads one file, and checks nothing out
  assert.doesNotMatch(bench, /\bref:|git (checkout|switch|merge)/)
  assert.equal(bench.match(/secrets\./g)?.length, 1)
  // an input is a value of the environment, never a part of a script
  for (const run of bench.split(/\brun: /).slice(1))
    assert.doesNotMatch(run.split(/\n {6}- |\n {8}env:/)[0]!, /\$\{\{/)
})
