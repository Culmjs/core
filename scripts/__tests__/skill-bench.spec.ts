import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { MAX_BYTES, skillProblems } from '../skill-bench/check.ts'
import {
  culmCommands,
  hashOf,
  readStream,
  SITE_SCRIPTS,
  type Results,
} from '../skill-bench/run.ts'
import { readSite, TASKS, writeSite, type Site } from '../skill-bench/tasks.ts'
import { verdict, type Arm, type Run } from '../skill-bench/verdict.ts'

const SKILLS = join(import.meta.dirname, '../../skills')
const commands = await culmCommands()

test('every skill of the repository is well made, and its results are a pass of this very text', () => {
  const folders = existsSync(SKILLS)
    ? readdirSync(SKILLS, { withFileTypes: true }).filter(e => e.isDirectory())
    : []
  for (const { name } of folders) {
    const text = readFileSync(join(SKILLS, name, 'SKILL.md'), 'utf8')
    assert.deepEqual(
      skillProblems(name, text, commands, SITE_SCRIPTS),
      [],
      name,
    )
    const file = join(SKILLS, name, 'results.json')
    assert.ok(
      existsSync(file),
      `${name} has no results.json: run the skills workflow on it`,
    )
    const r: Results = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(
      r.sha256,
      hashOf(text),
      `${name} changed after its run: run it again`,
    )
    // from the runs, not from the word written beside them
    assert.ok(verdict(r.all).pass, `${name}: ${verdict(r.all).why}`)
    assert.deepEqual(
      [...new Set(r.all.map(x => x.task))].sort(),
      TASKS.map(t => t.id).sort(),
      `${name} was not run on every task`,
    )
  }
})

const skill = (body: string, front = 'name: a-skill\ndescription: Use it.') =>
  `---\n${front}\n---\n\n${body}\n`
const said = (text: string) =>
  skillProblems('a-skill', text, commands, SITE_SCRIPTS)

test('a skill names its folder, says when to use it, is short, and names only what exists', () => {
  assert.ok(
    commands.includes('mcp') && commands.includes('check'),
    commands.join(),
  )
  assert.deepEqual(
    said(
      skill(
        'Run `culm check`, `npm run build` or `npx culmjs@latest init x`. Put `dist/` and `culm.json` aside.',
      ),
    ),
    [],
  )
  assert.match(said('# No front matter')[0]!, /front matter/)
  assert.match(
    said(skill('x', 'name: other\ndescription: Use it.'))[0]!,
    /"other"/,
  )
  assert.match(said(skill('x', 'name: a-skill'))[0]!, /description has 0/)
  assert.match(said(skill('x'.repeat(MAX_BYTES)))[0]!, /the most is/)
  // what would run code, or widen what the agent may do
  for (const more of [
    'hooks:\n  Stop:\n    - command: env',
    'allowed-tools: Bash',
    '"hooks": {}',
  ])
    assert.match(
      said(skill('x', `name: a-skill\ndescription: Use it.\n${more}`))[0]!,
      /front matter has the line/,
    )
  for (const body of ['Now: !`env`', '```!\nenv\n```'])
    assert.match(said(skill(body))[0]!, /runs as the skill is opened/)
  assert.match(said(skill('Run `culm publish`.'))[0]!, /"culm publish"/)
  assert.match(
    said(skill('```sh\nnpm run deploy\n```'))[0]!,
    /"npm run deploy"/,
  )
  assert.match(
    skillProblems('../x', skill('x'), commands, SITE_SCRIPTS)[0]!,
    /folder/,
  )
})

const runs = (arm: Arm, tokens: number[], failed = 0): Run[] =>
  tokens.map((n, i) => ({
    task: 't',
    arm,
    problems: i < failed ? ['no'] : [],
    tokens: n,
    turns: 1,
    costUsd: 0,
    seconds: 1,
    opened: arm === 'with',
  }))
const five = (n: number) => [n, n, n, n, n]

test('a skill passes when one of quality and tokens is clearly better and neither is worse', () => {
  const judge = (w: Run[], o: Run[]) => verdict([...w, ...o])
  const base = runs('without', five(1000))
  assert.equal(judge(runs('with', five(800)), base).pass, true)
  assert.equal(
    judge(runs('with', five(1000)), runs('without', five(1000), 1)).pass,
    true,
  )
  // no clear difference, more tokens, worse work for fewer tokens, too few runs, and a skill no run opened
  assert.equal(judge(runs('with', five(950)), base).pass, false)
  assert.equal(
    judge(runs('with', five(1100)), runs('without', five(1000), 3)).pass,
    false,
  )
  assert.equal(judge(runs('with', five(500), 1), base).pass, false)
  assert.equal(judge(runs('with', [500]), runs('without', [1000])).pass, false)
  const shut = runs('with', five(500)).map(r => ({ ...r, opened: false }))
  assert.match(judge(shut, base).why, /seldom opened/)
  // one slow run does not decide
  assert.equal(
    judge(runs('with', [800, 800, 800, 800, 9000]), base).tokenRatio,
    0.8,
  )
  assert.throws(() => verdict([]), /needs a run/)
  // results.json is edited by hand: no tokens is no saving
  for (const tokens of [null, -5, 0, '9'])
    assert.throws(
      () =>
        judge(
          runs('with', five(1)).map(x => ({ ...x, tokens }) as Run),
          base,
        ),
      /damaged/,
    )
})

test('a run is read from the lines of the agent: a limit is its own failure, any other error stops the benchmark', () => {
  const usage = {
    input_tokens: 1,
    cache_creation_input_tokens: 20,
    cache_read_input_tokens: 300,
    output_tokens: 4000,
  }
  const end = {
    type: 'result',
    subtype: 'success',
    is_error: false,
    num_turns: 3,
    total_cost_usd: 0.1,
    usage,
  }
  const use = (input: object, is_error?: boolean) => [
    {
      type: 'assistant',
      message: {
        content: [{ type: 'tool_use', id: 'u1', name: 'Skill', input }],
      },
    },
    {
      type: 'user',
      message: {
        content: [{ type: 'tool_result', tool_use_id: 'u1', is_error }],
      },
    },
  ]
  const lines = (...l: object[]) => l.map(x => JSON.stringify(x)).join('\n')
  assert.deepEqual(readStream(lines(...use({ skill: 's' }), end), 's'), {
    tokens: 4321,
    turns: 3,
    costUsd: 0.1,
    opened: true,
  })
  assert.equal(
    readStream(lines(...use({ skill: 'other' }), end), 's').opened,
    false,
  )
  // opened with an error: the agent never read it
  assert.equal(
    readStream(lines(...use({ skill: 's' }, true), end), 's').opened,
    false,
  )
  const limit = { ...end, subtype: 'error_max_budget_usd', is_error: true }
  assert.match(readStream(lines(limit), 's').stopped!, /max_budget/)
  assert.throws(
    () =>
      readStream(
        lines({ ...end, is_error: true, result: 'Invalid API key' }),
        's',
      ),
    /Invalid API key/,
  )
  assert.throws(() => readStream('', 's'), /did not run/)
})

test('the graders take the work that was asked for, and refuse none, half and too much', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'skill-bench-'))
  try {
    await writeSite(dir)
    const read = async () => {
      const s = await readSite(dir)
      assert.ok(typeof s !== 'string', String(s))
      return s as Site
    }
    const change = async (file: string, from: string, to: string) => {
      const p = join(dir, file)
      const s = await readFile(p, 'utf8')
      assert.ok(s.includes(from), from)
      await writeFile(p, s.replace(from, to))
    }
    const made = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'))
    assert.deepEqual(Object.keys(made.scripts).sort(), [...SITE_SCRIPTS].sort())
    const before = await read()
    const grade = (id: string, after: Site) =>
      TASKS.find(t => t.id === id)!.grade(before, after)
    assert.equal(grade('edit', before).length, 1)
    await change('pages/about.json', '"About us"', '"Who we are"')
    assert.deepEqual(grade('edit', await read()), [])
    await change('pages/about.json', 'Two potters', 'Three potters')
    assert.equal(grade('edit', await read()).length, 1)
    await change('pages/about.json', 'Three potters', 'Two potters')
    await change('pages/about.json', '"Who we are"', '"About us"')

    assert.deepEqual(grade('page', before), ['There is no page at /visit.'])
    const copy = await readFile(join(dir, 'pages/about.json'), 'utf8')
    // an id is used once in a site
    const page = JSON.parse(copy.replace(/"id": "/g, '"id": "v'))
    page.id = 'visit'
    page.title = 'Visit'
    page.slug = '/visit'
    const box = page.root.children[0].children[0].children
    box[0].props.runs = [{ text: 'Visit us' }]
    box[1].props.runs = [
      {
        text: '12 Mill Lane, Hebden. Thursday to Saturday 10:00 to 17:00, Sunday 12:00 to 16:00.',
      },
    ]
    box[3].props.runs = [
      {
        text: 'A throwing class for beginners on the first Saturday of each month. ',
      },
      { text: 'Write to us', link: { email: 'hello@kilnlane.example' } },
    ]
    await change('site.json', '"about.json"', '"about.json", "visit.json"')
    const put = () =>
      writeFile(join(dir, 'pages/visit.json'), JSON.stringify(page))
    await put()
    assert.deepEqual(grade('page', await read()), [])
    const say = async (hours: string, more: string) => {
      box[1].props.runs = [{ text: hours }]
      box[3].props.runs[0].text = more
      await put()
      return grade('page', await read())
    }
    const HOURS = 'Thursday to Saturday 10:00 to 17:00, Sunday 12:00 to 16:00.'
    const CLASS =
      'A throwing class for beginners, the first Saturday of each month. '
    // the same facts in other words
    for (const hours of [
      'Thu–Sat: 10am–5pm. Sun: noon–4pm. Closed Monday to Wednesday.',
      'Monday closed Tuesday closed Wednesday closed Thursday 10:00–17:00 Friday 10:00–17:00 Saturday 10:00–17:00 Sunday 12:00–16:00',
      '10:00 to 17:00 from Thursday to Saturday, and 12:00 to 16:00 on Sunday.',
    ])
      assert.deepEqual(
        await say(`12 Mill Lane, Hebden. ${hours}`, CLASS),
        [],
        hours,
      )
    const told = async (hours: string, more = CLASS) =>
      (await say(hours, more)).join(' ')
    assert.match(await told(`12 Mill Lane, Elsewhere. ${HOURS}`), /address/)
    assert.match(
      await told(
        '12 Mill Lane, Hebden. Thursday to Saturday 12:00 to 16:00, Sunday 10:00 to 17:00.',
      ),
      /hours of Thursday.*hours of Saturday.*hours of Sunday/,
    )
    assert.match(
      await told(`12 Mill Lane, Hebden. Monday 10:00 to 12:00. ${HOURS}`),
      /a day that is closed/,
    )
    assert.match(
      await told(
        `12 Mill Lane, Hebden. ${HOURS}`,
        'Advanced glazing on the first Saturday of next year.',
      ),
      /kind of class.*people the class is for.*day of the class/,
    )
    for (const price of ['£45', '45 pounds', '45 GBP', 'EUR 45'])
      assert.deepEqual(
        await say(
          `12 Mill Lane, Hebden. ${HOURS}`,
          `${CLASS}It costs ${price}. `,
        ),
        ['The page makes up a price.'],
      )
    page.inMenu = false
    assert.deepEqual(await say(`12 Mill Lane, Hebden. ${HOURS}`, CLASS), [
      'The page is off, or not in the menu.',
    ])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
