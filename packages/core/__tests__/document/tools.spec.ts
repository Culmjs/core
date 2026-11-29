import assert from 'node:assert/strict'
import { test } from 'node:test'
import { INPUT_TABLE, isPlainText, postedName } from '../../src/index.ts'

const field = (name: string, input?: string) =>
  INPUT_TABLE.find(
    r =>
      !r.setting &&
      (r.name === undefined || r.name === name) &&
      (r.input === undefined || r.input === input),
  )?.type
const setting = (type: string) =>
  INPUT_TABLE.find(r => r.setting === type)?.type

test('a field posts under one of four names', () => {
  for (const n of ['email', 'message', 'subject', 'name'])
    assert.equal(postedName({ name: n }), n)
  assert.equal(postedName({ name: 'other' }), 'name')
  assert.equal(postedName({}), 'name')
})

test('the input table is read top to bottom for a field', () => {
  assert.equal(field('name', 'password'), 'refused')
  assert.equal(field('message', 'password'), 'refused')
  assert.equal(field('message', 'number'), 'string')
  assert.equal(field('message'), 'string')
  assert.equal(field('name', 'number'), 'number')
  for (const input of ['text', 'email', 'search', undefined])
    assert.equal(field('email', input), 'string')
})

test('a setting type has the schema type of its stored value, or no row', () => {
  assert.equal(setting('number'), 'number')
  assert.equal(setting('switch'), 'boolean')
  for (const t of ['select', 'text', 'textarea', 'color', 'asset'])
    assert.equal(setting(t), 'string', t)
  assert.equal(setting('link'), undefined)
  assert.equal(setting('unknown'), undefined)
})

test('plain text holds no angle bracket', () => {
  assert.equal(isPlainText('Send a message & wait'), true)
  assert.equal(isPlainText(''), true)
  assert.equal(isPlainText('a < b'), false)
  assert.equal(isPlainText('a > b'), false)
})
