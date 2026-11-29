import assert from 'node:assert/strict'
import { test } from 'node:test'
import { islandProblems } from '../../src/index.ts'
import { counter } from '../islandKit.ts'

const act = (more: Record<string, unknown> = {}) => ({
  name: 'highlight',
  description: 'Highlight one bar.',
  class: 'page',
  input: [{ key: 'index', label: 'Bar', type: 'number' }],
  ...more,
})
const check = (acts: unknown) =>
  islandProblems(counter({ acts: acts as never })).map(p => [p.code, p.path])

test('an island may declare acts, with or without an input', () => {
  assert.deepEqual(check([act(), act({ name: 'total', input: undefined })]), [])
})

test('two acts of one name are refused', () => {
  assert.deepEqual(check([act(), act()]), [['INVALID_NODE', 'acts.1.name']])
})

test('an act needs a name and a description of non-empty plain text', () => {
  for (const key of ['name', 'description'])
    for (const v of ['', '<b>', 'a > b', 3, undefined])
      assert.deepEqual(
        check([act({ [key]: v })]),
        [['INVALID_NODE', `acts.0.${key}`]],
        `${key} ${v}`,
      )
})

test('an act input takes only setting types that have an input row', () => {
  assert.deepEqual(
    check([act({ input: [{ key: 'to', label: 'To', type: 'link' }] })]),
    [['INVALID_NODE', 'acts.0.input.0']],
  )
  assert.deepEqual(check([act({ input: [{ key: 'to' }] })]), [
    ['INVALID_NODE', 'acts.0.input.0'],
  ])
  assert.deepEqual(check([act({ input: 'index' })]), [
    ['INVALID_NODE', 'acts.0.input'],
  ])
})

test('acts of the wrong shape or class are refused without throwing', () => {
  assert.deepEqual(check('all'), [['INVALID_NODE', 'acts']])
  assert.deepEqual(check([null]), [['INVALID_NODE', 'acts.0']])
  assert.deepEqual(check([act({ class: 'write' })]), [
    ['INVALID_NODE', 'acts.0.class'],
  ])
})
