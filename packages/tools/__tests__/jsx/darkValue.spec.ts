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

const withPaper = () => ({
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
})
const themed = (theme: Record<string, unknown>) =>
  buildWrite(
    withPaper(),
    createRegistry(),
    { page: 'home', jsx: '<Text>Hi</Text>', theme },
    { convert: true },
  )

test('theme colors with {value, darkValue} gives no look-token warning', () => {
  const r = themed({
    colors: { paper: { value: '#eee8da', darkValue: '#111' } },
  })
  assert.ok(r.ok, JSON.stringify(r))
  assert.deepEqual(
    r.warnings.filter(w => /theme\.colors/.test(w.message)),
    [],
  )
  const moved = themed({ colors: { brand: '#112233' } })
  assert.ok(
    moved.ok && moved.warnings.some(w => /theme\.colors/.test(w.message)),
  )
})

test('darkBg, darkInk and darkBrand are normalised like bg', () => {
  const r = themed({
    bg: '#ABC',
    darkBg: '#ABC',
    darkInk: '#DEF',
    darkBrand: '#123',
  })
  assert.ok(r.ok, JSON.stringify(r))
  const look = (
    r.ops.find(o => o.op === 'setLook') as { look: Record<string, string> }
  ).look
  assert.equal(look.bg, '#aabbcc')
  assert.equal(look.darkBg, '#aabbcc')
  assert.equal(look.darkInk, '#ddeeff')
  assert.equal(look.darkBrand, '#112233')
})

test('theme colors darkValue: null clears the dark value', () => {
  const r = themed({ colors: { paper: { value: '#eee8da', darkValue: null } } })
  assert.ok(r.ok, JSON.stringify(r))
  assert.deepEqual(r.errors, [])
  const op = r.ops.find(o => o.op === 'setSiteStyles') as {
    styles: { colors: { id: string; value: string; darkValue?: string }[] }
  }
  const paper = op.styles.colors.find(c => c.id === 'paper')!
  assert.equal(paper.value, '#eee8da')
  assert.ok(!('darkValue' in paper), JSON.stringify(paper))
})
