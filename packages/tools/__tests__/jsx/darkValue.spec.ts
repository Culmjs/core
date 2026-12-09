import test from 'node:test'
import assert from 'node:assert/strict'
import { createRegistry, emptySite } from '@culmjs/core'
import { LOOK, STYLES } from '../../src/cli/blank.ts'
import { buildWrite } from '../../src/jsx/write.ts'

test('<Site colors> on a colour with a darkValue keeps the darkValue', () => {
  const doc = {
    ...emptySite('Ada', LOOK),
    styles: {
      ...STYLES,
      colors: [
        ...STYLES.colors,
        {
          id: 'paper',
          name: 'Paper',
          value: '#efe8da' as const,
          darkValue: '#231b16' as const,
        },
      ],
    },
  }
  const r = buildWrite(doc, createRegistry(), {
    page: 'home',
    jsx: '<Site colors={{ paper: "#eee8da" }} /><Text>Hi</Text>',
  })
  assert.ok(r.ok, JSON.stringify(r))
  const op = r.ops.find(o => o.op === 'setSiteStyles') as {
    styles: { colors: { id: string; value: string; darkValue?: string }[] }
  }
  const paper = op.styles.colors.find(c => c.id === 'paper')
  assert.equal(paper?.value, '#eee8da')
  assert.equal(paper?.darkValue, '#231b16')
})
