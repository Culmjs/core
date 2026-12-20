import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRegistry, emptySite } from '@culmjs/core'
import { LOOK, STYLES } from '../../src/cli/blank.ts'
import { buildWrite, diagnose } from '../../src/jsx/write.ts'
import { colour } from '../../src/jsx/normalise.ts'

const doc = {
  ...emptySite('S', LOOK),
  styles: {
    ...STYLES,
    shadows: [{ id: 'card', name: 'Card', value: 'soft' as const }],
  },
}
const registry = createRegistry()
type Obj = Record<string, unknown>

function writeOne(jsx: string) {
  const b = buildWrite(doc, registry, { page: 'home', jsx })
  assert.ok(b.ok, JSON.stringify(!b.ok && b.problems))
  const found = diagnose(b, doc, registry)
  assert.deepEqual(found, [], JSON.stringify(found))
  const add = b.ops.find(o => o.op === 'add')!
  return {
    node: add.node as Obj,
    warnings: b.warnings.map(w => w.message),
  }
}

test('normalise: multi-layer CSS box-shadow parses up to 4 layers without dropping layers 2-4', () => {
  const two = writeOne(
    '<Column style={{ shadow: "0 1px 2px rgba(0,0,0,0.2), 0 4px 8px -1px #112233" }} />',
  )
  assert.deepEqual((two.node.style as Obj).base, {
    shadow: [
      { x: 0, y: 1, blur: 2, spread: 0, color: '#00000033' },
      { x: 0, y: 4, blur: 8, spread: -1, color: '#112233' },
    ],
  })
  assert.deepEqual(two.warnings, [])

  const five = writeOne(
    '<Column style={{ shadow: "0 1px 1px #111, 0 2px 2px #222, 0 3px 3px #333, 0 4px 4px #444, 0 5px 5px #555" }} />',
  )
  const layers = ((five.node.style as Obj).base as Obj).shadow as Obj[]
  assert.equal(layers.length, 4)
  assert.equal(layers[3]!.y, 4)
  assert.match(
    five.warnings.join('\n'),
    /5 shadows; Culm takes up to 4, the first 4 were kept/,
  )
})

test('normalise: a later shadow layer Culm cannot read is left out with a note, the readable ones kept', () => {
  const r = writeOne(
    '<Column style={{ shadow: "0 1px 2px #112233, 0 0 0 1px var(--ring), 0 4px 8px #445566" }} />',
  )
  assert.deepEqual((r.node.style as Obj).base, {
    shadow: [
      { x: 0, y: 1, blur: 2, spread: 0, color: '#112233' },
      { x: 0, y: 4, blur: 8, spread: 0, color: '#445566' },
    ],
  })
  assert.match(r.warnings.join('\n'), /shadow layer 2 .*left out/)
})

test('normalise: textShadow still keeps only the first CSS layer and omits spread', () => {
  const r = writeOne(
    '<Text level="p" style={{ textShadow: "1px 2px 3px #111, 4px 5px 6px #222" }}>Hi</Text>',
  )
  assert.deepEqual(((r.node.style as Obj).base as Obj).textShadow, {
    x: 1,
    y: 2,
    blur: 3,
    color: '#111111',
  })
  assert.match(r.warnings.join('\n'), /2 shadows; Culm takes one/)
})

test('normalise: shadow array elements normalize colours while keeping style refs intact', () => {
  const r = writeOne(
    '<Column style={{ shadow: [{ style: "card" }, { x: 0, y: 2, blur: 4, spread: 0, color: "rgba(255,0,0,0.5)" }, { x: 0, y: 1, blur: 0, spread: 1, color: "#fff" }] }} />',
  )
  assert.deepEqual(((r.node.style as Obj).base as Obj).shadow, [
    { style: 'card' },
    { x: 0, y: 2, blur: 4, spread: 0, color: '#ff000080' },
    { x: 0, y: 1, blur: 0, spread: 1, color: '#ffffff' },
  ])
  assert.deepEqual(r.warnings, [])
})

test('normalise: a colour that is a site colour at an alpha or a mix of two passes through, and a shadow layer in it is kept', () => {
  const tint = { style: 'brand', alpha: 0.5 }
  const mix = { mix: [{ style: 'brand' }, { style: 'ink' }, 5] }
  assert.deepEqual(colour(tint), tint)
  assert.deepEqual(colour(mix), mix)
  assert.equal(colour({ alpha: 0.5 }), undefined)
  const r = writeOne(
    `<Column style={{ shadow: { x: 0, y: 1, blur: 2, spread: 0, color: ${JSON.stringify(mix)} }, bg: ${JSON.stringify(tint)} }} />`,
  )
  const base = (r.node.style as Obj).base as Obj
  assert.deepEqual(base.shadow, {
    x: 0,
    y: 1,
    blur: 2,
    spread: 0,
    color: mix,
  })
  assert.deepEqual(base.bg, tint)
})
