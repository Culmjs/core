import assert from 'node:assert/strict'
import test from 'node:test'
import {
  LISTENERS,
  priceModule,
  priceText,
  withListener,
} from '../tools-spike.ts'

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

test('every measured listener acknowledges and replies with JSON data before it returns', () => {
  for (const [name, source] of Object.entries(LISTENERS)) {
    const bar = { style: { background: '' } }
    let listener: ((e: unknown) => void) | undefined
    new Function('el', source)({
      children: [bar],
      addEventListener: (type: string, f: (e: unknown) => void) => {
        assert.equal(type, 'culm-act')
        listener = f
      },
    })
    let acknowledged = false
    let reply: unknown
    listener!({
      detail: {
        name: 'highlight',
        input: { row: 0 },
        reply: (data: unknown) => (reply = data),
      },
      preventDefault: () => (acknowledged = true),
    })
    assert.ok(acknowledged, name)
    assert.ok(JSON.stringify(reply), name)
    assert.equal(!!bar.style.background, name.includes('highlight'), name)
  }
})
