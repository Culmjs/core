import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BASE_SCRIPT } from '../../src/scripts/scriptsMin.ts'
import { integrityOf } from '../../src/registry/island.ts'
import {
  BASE_PARTS as ALL,
  executableHashes,
} from '../../src/compile/gpuPolicy.ts'

const BASE_PARTS = ALL.slice(1)

const hashes = (code: string) => executableHashes([{ name: 'base', code }])
const refused = (code: string, why: string) =>
  assert.throws(() => hashes(code), /Unknown base script/, why)

test('any parts of the base script are known, in order', () => {
  assert.equal(ALL[0], BASE_SCRIPT)
  for (let set = 1; set < 1 << ALL.length; set++) {
    const code = ALL.filter((_, i) => set & (1 << i)).join('')
    assert.deepEqual(hashes(code), [
      integrityOf(new TextEncoder().encode(code)),
    ])
  }
})

test('no other text gets a hash in the policy', () => {
  const evil = ';alert(1)'
  const all = BASE_PARTS.join('')
  refused('', 'nothing')
  refused(all + BASE_SCRIPT, 'the base after its parts')
  refused(BASE_SCRIPT.slice(0, -1), 'a base cut short')
  refused(evil + BASE_SCRIPT + all, 'text before the base')
  refused(BASE_SCRIPT + evil, 'text after the base')
  refused(BASE_SCRIPT + evil + all, 'text before the parts')
  refused(BASE_SCRIPT + all + evil, 'text after the parts')
  refused(BASE_SCRIPT + all + ' ', 'one character more')
  refused(BASE_SCRIPT + BASE_SCRIPT, 'the base twice')
  BASE_PARTS.forEach((part, i) => {
    refused(BASE_SCRIPT + part + part, `part ${i} twice`)
    refused(BASE_SCRIPT + part.slice(0, -1), `part ${i} cut short`)
    refused(BASE_SCRIPT + part + evil, `text after part ${i}`)
    BASE_PARTS.slice(i + 1).forEach((later, j) => {
      refused(BASE_SCRIPT + later + part, `part ${i + 1 + j} before part ${i}`)
      refused(BASE_SCRIPT + part + evil + later, `text between ${i} and ${j}`)
      refused(BASE_SCRIPT + part + later + part, `part ${i} again at the end`)
    })
  })
})

test('no part starts with another, so reading them in order finds each one', () => {
  for (const a of ALL)
    assert.deepEqual(
      ALL.filter(b => b.startsWith(a)),
      [a],
    )
})
