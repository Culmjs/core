import assert from 'node:assert/strict'
import test from 'node:test'
import { priceModule, priceText, withListener } from '../tools-spike.ts'

test('a module is priced in UTF-8 bytes against its budget and the appScripts room', () => {
  assert.deepEqual(priceModule('aé', 2, 12_001), {
    bytes: 3,
    budgetFree: -1,
    appScripts: 12_001,
    pageFree: -1,
  })
})

test('tokens are characters divided by 4, rounded up, and the draft adds the difference', () => {
  assert.deepEqual(priceText('abcde', 'abcdefghi'), {
    chars: 5,
    tokens: 2,
    draftChars: 9,
    draftTokens: 3,
    addedTokens: 1,
  })
})

test('the listener goes before the first await of mount', () => {
  assert.equal(
    withListener(
      '// c\nexport default async function (el) {\n  await 1\n}\n',
      '  L\n',
    ),
    '// c\nexport default async function (el) {\n  L\n  await 1\n}\n',
  )
})
