import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveHas } from '../../src/document/has.ts'
import { node, text } from '../kit.ts'

test('a child that its own entry hides is no child for the block round it, and one that it shows is', () => {
  const at = (written: boolean, makes: boolean) =>
    resolveHas({
      ...node('box', 'box', [
        text('t', 'Words'),
        {
          ...node('i', 'icon'),
          style: {
            base: { hidden: written },
            has: [{ before: 'text', decl: { hidden: makes } }],
          },
        },
      ]),
      style: { has: [{ child: 'icon', decl: { gap: 8 } }] },
    }).style!.base
  assert.deepEqual(at(false, true), {})
  assert.deepEqual(at(true, false), { gap: 8 })
})
