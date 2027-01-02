import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from 'node:test'
import { renderClient } from '../../../scripts/build-client.ts'
import { PROBES, runProbes, type Client, type Result } from './parityProbes.ts'

/** What client.js answered at d2ebe8d3, before the site-only checks left it. */
const BASELINE = JSON.parse(
  readFileSync(
    new URL('./refusal-parity.d2ebe8d3.json', import.meta.url),
    'utf8',
  ),
) as { from: string; probes: Record<string, Result> }

const NO_RUN =
  'It has a tool but nothing a tool can run (a component use cannot carry one; put it on a part).'
const SPLIT = 'Only text can be split into lines, words or letters.'
/** The site checker's own problems that no longer follow a surface's refusal, by probe. The `surface.*` problem stays. */
const DROPPED: Record<string, string[]> = {
  // a node whose kind has to change is not told to complete that kind
  embed: ['Its provider is missing.', 'Its id is missing.'],
  island: ['Its island is missing.'],
  'motion not an object': ['Motion must be an object.'],
  'motion with a bad trigger': ['This motion trigger is not valid.'],
  'tool on a button': [NO_RUN],
  'bad tool on a button': [NO_RUN],
  'apply: add a button with a tool': [NO_RUN],
  ...Object.fromEntries(
    ['header', 'footer', 'homeroot'].flatMap(at => [
      [`${at} itself: malformed motion`, ['Motion must be an object.']],
      [`${at} itself: motion`, [SPLIT]],
      [`${at} itself: tool`, [NO_RUN]],
    ]),
  ),
  'piece, not placed: malformed motion': ['Motion must be an object.'],
  'piece, placed: malformed motion': ['Motion must be an object.'],
  'radio field': [
    'A surface cannot have a select, checkbox or radio field, or a field with a bound.',
  ],
  // a filled app key is refused before the tree is checked, so the tree's own surface refusals are not listed beside it
  'values and a motion': ['A surface cannot have motion.'],
}
/** Probes refused in other words now, and their whole answer: a malformed app entry is refused as any entry is, before a tree check reads it. */
const REWORDED: Record<string, Result> = {
  // a site may set "prefetch" too
  'navigation x': {
    ok: false,
    problems: [
      {
        code: 'INVALID_DOCUMENT',
        message: 'navigation must be "swap" or "prefetch".',
        path: 'navigation',
      },
    ],
  },
  ...Object.fromEntries(
    [
      ['values', 'value'],
      ['liveSources', 'backend'],
      ['grants', 'backend'],
      ['backends', 'backend'],
      ['origins', 'backend', ['img "x"']],
    ].flatMap(([key, rule, entries = ['[null]', '[{}]', '["x"]']]) =>
      (entries as string[]).map(entry => [
        `${key} ${entry}`,
        {
          ok: false,
          problems: [
            {
              code: 'POLICY_VIOLATION',
              message: `A surface cannot have ${key}.`,
              rule: `surface.${rule}`,
            },
          ],
        },
      ]),
    ),
  ),
}

/** Probes a surface takes now: beta.11 draws a checkbox. */
const TAKEN = [
  'checkbox field',
  'apply: add a checkbox form',
  'piece, not placed: checkbox form',
  'piece, placed: checkbox form',
]

type Said = {
  code: string
  rule?: string
  message: string
  nodeId?: string
  path?: string
  allowed?: string[]
}
/** Operations a surface has taken since beta.11: the refusal of an unknown one offers them too. */
const NEW_OPS = ['replace', 'setStates', 'bindData', 'reset']
const UNIT_HOVER =
  'A per-unit hover needs a motion that splits this text into letters or words.'
/**
 * Since beta.11 a `surface.*` refusal goes on after the sentence it had: it says what to do, and has a path. One is reworded: a
 * per-unit hover is no longer told to take the motion a surface refuses. Any other difference is returned as it is.
 */
const asBefore = (now: Said, was: Said | undefined): Said => {
  if (!was || now.nodeId !== was.nodeId) return now
  if (was.message.startsWith('Unknown operation '))
    return {
      ...now,
      allowed: now.allowed?.filter(o => !NEW_OPS.includes(o)),
    }
  if (was.message === UNIT_HOVER && now.rule === 'surface.motion') return was
  const same = now.message.startsWith(`${was.message} `)
  return was.rule?.startsWith('surface.') &&
    now.rule === was.rule &&
    now.code === was.code &&
    same &&
    now.path
    ? was
    : now
}

test('client.js refuses what it refused at d2ebe8d3, with the same problems', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'culm-parity-'))
  try {
    const file = join(dir, 'client.js')
    writeFileSync(file, await renderClient())
    const got = runProbes((await import(pathToFileURL(file).href)) as Client)
    assert.deepEqual(Object.keys(BASELINE.probes), Object.keys(PROBES))
    for (const [name, was] of Object.entries(BASELINE.probes)) {
      if (TAKEN.includes(name)) {
        assert.deepEqual(got[name], { ok: true, problems: [] }, name)
        continue
      }
      const gone = DROPPED[name] ?? []
      const want = REWORDED[name] ?? {
        ok: was.ok,
        problems: was.problems.filter(
          p => !gone.includes((p as { message: string }).message),
        ),
      }
      // each entry above names a refused probe and a problem it held
      if (gone.length || REWORDED[name])
        assert.ok(!was.ok && !want.ok && want.problems.length, name)
      assert.equal(
        want.problems.length,
        REWORDED[name]
          ? want.problems.length
          : was.problems.length - gone.length,
        name,
      )
      assert.deepEqual(
        {
          ...got[name],
          problems: got[name]!.problems.map((x, i) =>
            asBefore(x as Said, want.problems[i] as Said | undefined),
          ),
        },
        want,
        name,
      )
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
