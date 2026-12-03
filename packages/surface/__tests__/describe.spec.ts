import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KINDS } from '@culmjs/core'
import {
  DESCRIBE_VERSION,
  ORDER_RULES,
  describeSurface,
} from '../src/describe.ts'
import { make, P, registry } from './kit.ts'

const NINE = [
  'add',
  'setProps',
  'setText',
  'setStyle',
  'move',
  'remove',
  'insertBlock',
  'setBlockSetting',
  'setAction',
]

function described(profile = P) {
  const r = describeSurface(registry(), profile)
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const exampleLines = (text: string) =>
  text.split('\n').filter(l => l.startsWith('{"op"'))

test('the text for the profile names the nine ops and its kinds', () => {
  const { text, version } = described()
  console.log(`describeSurface(P): ${text.length} characters`)
  assert.equal(version, DESCRIBE_VERSION)
  assert.ok(text.length <= 6000)
  for (const op of NINE) assert.ok(text.includes(`"op":"${op}"`), op)
  for (const k of P.kinds) assert.ok(text.includes(k), k)
  for (const b of P.blocks) assert.ok(text.includes(b), b)
  assert.ok(text.includes('^[a-z0-9]{1,20}$'))
  for (const op of ['theme', 'setLiveSources', 'addPage', 'setTool'])
    assert.ok(!text.includes(op), op)
  for (const l of exampleLines(text)) assert.ok(!l.includes('"tree"'), l)
})

test('each example line is accepted by a stream', () => {
  const lines = exampleLines(described().text)
  assert.equal(lines.length, NINE.length)
  const stream = make().stream()
  const prelude = {
    op: 'add',
    parent: 'homeroot',
    index: 0,
    node: {
      id: 'f',
      kind: 'form',
      children: [{ id: 'fb', kind: 'button', props: { label: 'Go' } }],
    },
  }
  const step = stream.write(
    [JSON.stringify(prelude), ...lines].join('\n') + '\n',
  )
  const bad = step.lines.filter(l => !l.ok)
  assert.deepEqual(bad, [])
  assert.equal(step.lines.length, NINE.length + 1)
})

test('the profile with every kind and block is ok within 6,000 or refused at 6,000', () => {
  const reg = registry()
  const all = {
    ...P,
    kinds: [...Object.keys(KINDS), ...[...reg.kinds()].map(k => k[0])],
    blocks: reg.blocks().map(b => b.id),
  }
  const r = describeSurface(reg, all)
  if (r.ok) {
    console.log(`describeSurface(every kind): ok, ${r.text.length} characters`)
    assert.ok(r.text.length <= 6000)
  } else {
    console.log(
      `describeSurface(every kind): refused, ${JSON.stringify(r.problems)}`,
    )
    assert.equal(r.problems[0]!.code, 'RESOURCE_LIMIT_EXCEEDED')
    assert.equal(r.problems[0]!.path, 'profile')
    assert.equal(r.problems[0]!.limit, 6000)
    assert.ok(Number(r.problems[0]!.measured) > 6000)
  }
})

test('the same inputs give byte-equal text', () => {
  assert.equal(described().text, described().text)
})

test('the text holds each order rule; the first names the submit button', () => {
  const { text } = described()
  for (const rule of ORDER_RULES) assert.ok(text.includes(rule), rule)
  for (const w of ['trigger', 'link', 'repeated rows', 'show conditions'])
    assert.ok(ORDER_RULES[0]!.includes(w), w)
})
