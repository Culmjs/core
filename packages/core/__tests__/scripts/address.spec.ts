import assert from 'node:assert/strict'
import test from 'node:test'
import { SHARE_SCRIPT } from '../../src/index.ts'

/** What the page script stores for an address: `v` is one entry of `data-share`, `[value, name, type, storage, pattern]`. */
function took(
  search: string,
  v: unknown[] = ['p', 'n', 't', 'session', ''],
  refuse = false,
) {
  const stored: Record<string, string> = {}
  const told: unknown[][] = []
  const storage = (kind: string) => ({
    setItem(k: string, x: string) {
      if (refuse) throw new Error('refused')
      stored[`${kind} ${k}`] = x
    },
  })
  new Function('window', 'document', 'location', SHARE_SCRIPT)(
    {
      sessionStorage: storage('session'),
      localStorage: storage('local'),
      __culm: { set: (...a: unknown[]) => told.push(a) },
      addEventListener() {},
    },
    { querySelector: () => ({ getAttribute: () => JSON.stringify([v]) }) },
    { search },
  )
  return { stored, told }
}
const none = { stored: {}, told: [] }

test('a text from the address is taken whole or not at all', () => {
  assert.deepEqual(took('?n=PW-1'), {
    stored: { 'session culm-v-p': '"PW-1"' },
    told: [['p', 'PW-1']],
  })
  assert.deepEqual(took('?m=1'), none)
  assert.deepEqual(took('?n='), none)
  assert.equal(took(`?n=${'x'.repeat(200)}`).told.length, 1)
  assert.deepEqual(took(`?n=${'x'.repeat(201)}`), none)
  for (const c of ['%00', '%0A', '%1F', '%7F'])
    assert.deepEqual(took(`?n=a${c}b`), none, c)
  // the pattern matches the whole text, also one with a choice in it
  const v = ['p', 'n', 't', 'local', 'a|bc']
  assert.deepEqual(took('?n=bc', v).stored, { 'local culm-v-p': '"bc"' })
  for (const x of ['ab', 'xbc', 'bcx', 'c'])
    assert.deepEqual(took(`?n=${x}`, v), none, x)
})

test('a number and a boolean from the address are one, or are not taken', () => {
  const n = ['p', 'n', 'n', 'session', '']
  assert.deepEqual(took('?n=-1.5', n).told, [['p', -1.5]])
  for (const x of ['x', '%20', '1e999', 'NaN'])
    assert.deepEqual(took(`?n=${x}`, n), none, x)
  const b = ['p', 'n', 'b', 'session', '']
  assert.deepEqual(took('?n=true', b).told, [['p', true]])
  assert.deepEqual(took('?n=false', b).told, [['p', false]])
  for (const x of ['1', 'yes', 'True'])
    assert.deepEqual(took(`?n=${x}`, b), none, x)
})

test('where the browser refuses the storage the page still gets the value', () => {
  assert.deepEqual(took('?n=PW-1', undefined, true), {
    stored: {},
    told: [['p', 'PW-1']],
  })
})
