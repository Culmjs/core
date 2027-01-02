import test from 'node:test'
import assert from 'node:assert/strict'
import { Ajv2020 } from 'ajv/dist/2020.js'
import type { ErrorObject } from 'ajv/dist/2020.js'
import {
  KINDS,
  STROKE_CAPS,
  STROKE_JOINS,
  STROKE_VECTOR_EFFECTS,
  createRegistry,
  emptySite,
  validateSite,
  type Node,
} from '@culmjs/core'
import { LOOK } from '../../../core/__tests__/kit.ts'
import { longForm } from '../../src/folder/short.ts'
import { buildRequest } from '../../src/jsx/batch.ts'
import { emit } from '../../src/jsx/tree.ts'
import { renderImage } from '../../src/render/render.ts'
import { authoringSchema } from '../../src/schema/authoring.ts'

const PATH = { type: 'path', d: 'M10 10L50 90L90 10', view: [100, 100] }

const check = () => {
  const schema = authoringSchema(createRegistry())
  const validate = new Ajv2020({ allErrors: true }).compile(schema)
  return (value: unknown): { ok: boolean; errors: ErrorObject[] } => ({
    ok: validate(value) as boolean,
    errors: [...(validate.errors ?? [])],
  })
}

const pageWith = (child: object) => ({
  id: 'p',
  title: 'P',
  slug: '/p',
  root: { kind: 'column', children: [child] },
})

const validInCore = (child: object) => {
  const doc = emptySite('T', LOOK)
  doc.pages[0]!.root.children = [
    { id: 's', name: 'S', slot: {}, ...child } as Node,
  ]
  return validateSite(doc, createRegistry()).length === 0
}

test('authoringSchema and validateSite agree on stroke cap, join and vectorEffect for standalone, grouped and mark strokes', () => {
  const ok = check()
  const defs = authoringSchema(createRegistry()).$defs as Record<
    string,
    { properties?: Record<string, { enum?: string[] }> }
  >
  assert.deepEqual(defs.stroke?.properties?.cap?.enum, [...STROKE_CAPS])
  assert.deepEqual(defs.stroke?.properties?.join?.enum, [...STROKE_JOINS])
  assert.deepEqual(defs.stroke?.properties?.vectorEffect?.enum, [
    ...STROKE_VECTOR_EFFECTS,
  ])

  for (const cap of STROKE_CAPS)
    for (const join of STROKE_JOINS)
      for (const vectorEffect of STROKE_VECTOR_EFFECTS) {
        const stroke = {
          color: 'ink',
          width: 2,
          dash: [4, 2],
          cap,
          join,
          vectorEffect,
        }
        const longNode = {
          kind: 'shape',
          props: { geometry: PATH, fill: 'none', stroke },
        }
        const shortNode = {
          kind: 'shape',
          geometry: PATH,
          fill: 'none',
          stroke,
        }
        assert.ok(
          ok(pageWith(longNode)).ok,
          `long ${cap}/${join}/${vectorEffect}`,
        )
        assert.ok(
          ok(pageWith(shortNode)).ok,
          `short ${cap}/${join}/${vectorEffect}`,
        )
        assert.equal(validInCore(longNode), true)
      }

  // currentColor is allowed on shape stroke (with options) and refused on mark stroke in both schema and validator
  const shapeCc = {
    kind: 'shape',
    props: {
      geometry: PATH,
      fill: 'none',
      stroke: {
        color: 'currentColor',
        width: 2,
        cap: 'round',
        join: 'bevel',
        vectorEffect: 'non-scaling-stroke',
      },
    },
  }
  assert.ok(ok(pageWith(shapeCc)).ok)
  assert.equal(validInCore(shapeCc), true)

  const markCc = {
    kind: 'shape',
    props: {
      geometry: { type: 'scene', view: [100, 100] },
      marks: [
        {
          path: 'M0 0L10 10',
          stroke: {
            color: 'currentColor',
            width: 2,
            cap: 'round',
            vectorEffect: 'non-scaling-stroke',
          },
        },
      ],
    },
  }
  assert.equal(ok(pageWith(markCc)).ok, false)
  assert.equal(validInCore(markCc), false)

  // Invalid values and unknown keys fail in both authoringSchema and validateSite
  const badStrokes: object[] = [
    { color: 'ink', width: 2, cap: 'flat' },
    { color: 'ink', width: 2, join: 'arcs' },
    { color: 'ink', width: 2, vectorEffect: 'non-scaling-size' },
    { color: 'ink', width: 2, vectorEffect: true },
    { color: 'ink', width: 2, linecap: 'round' },
    { color: 'ink', width: 2, miterLimit: 4 },
    { color: 'ink', width: 201, cap: 'round' },
  ]
  for (const stroke of badStrokes) {
    const solo = { kind: 'shape', props: { geometry: PATH, stroke } }
    assert.equal(ok(pageWith(solo)).ok, false, `solo ${JSON.stringify(stroke)}`)
    assert.equal(
      validInCore(solo),
      false,
      `core solo ${JSON.stringify(stroke)}`,
    )

    const grouped = {
      kind: 'shape',
      props: { geometry: { type: 'group', view: [100, 100] } },
      children: [
        {
          id: 'c',
          name: 'C',
          kind: 'shape',
          slot: { x: 0, y: 0, w: 100, h: 100 },
          props: { geometry: PATH, stroke },
        },
      ],
    }
    assert.equal(
      ok(pageWith(grouped)).ok,
      false,
      `group ${JSON.stringify(stroke)}`,
    )
    assert.equal(
      validInCore(grouped),
      false,
      `core group ${JSON.stringify(stroke)}`,
    )

    const marked = {
      kind: 'shape',
      props: {
        geometry: { type: 'scene', view: [100, 100] },
        marks: [{ path: 'M0 0L10 10', stroke }],
      },
    }
    assert.equal(
      ok(pageWith(marked)).ok,
      false,
      `mark ${JSON.stringify(stroke)}`,
    )
    assert.equal(
      validInCore(marked),
      false,
      `core mark ${JSON.stringify(stroke)}`,
    )
  }
})

test('short-form folder loading, JSX emit and JSON/JSX batch writes preserve stroke cap, join and vectorEffect', () => {
  const stroke = {
    color: 'ink' as const,
    width: 2,
    dash: [4, 2] as [number, number],
    cap: 'round' as const,
    join: 'bevel' as const,
    vectorEffect: 'non-scaling-stroke' as const,
  }
  const expanded = longForm(
    { kind: 'shape', geometry: PATH, fill: 'none', stroke },
    'shape',
    KINDS.shape,
    new Set(),
  )
  assert.deepEqual(expanded.refused, [])
  assert.deepEqual(
    (expanded.node.props as Record<string, unknown>).stroke,
    stroke,
  )

  const registry = createRegistry()
  const doc = emptySite('S', LOOK)
  const shapeNode = {
    id: 'p1',
    kind: 'shape',
    name: 'p1',
    slot: {},
    props: { geometry: PATH, fill: 'none', stroke },
  } as unknown as Node
  const jsx = emit(shapeNode, '', registry)
  for (const input of [{ jsx }, { json: [shapeNode] }]) {
    const built = buildRequest(doc, registry, { page: 'home', ...input })
    assert.ok(built.ok, JSON.stringify(!built.ok && built.problems))
    const add = built.ops.find(op => op.op === 'add') as
      { node: Node } | undefined
    assert.deepEqual(add?.node.props?.stroke, stroke)
  }
})

test('renderImage SVG export writes cap, join and vector-effect and stays clean when omitted', async () => {
  const plain = await renderImage({
    node: {
      kind: 'shape',
      props: {
        geometry: PATH,
        fill: 'none',
        stroke: { color: 'ink', width: 2 },
      },
    },
    format: 'svg',
    width: 100,
    height: 100,
  })
  assert.ok(plain.ok, JSON.stringify(!plain.ok && plain.problems))
  assert.doesNotMatch(
    plain.svg!,
    /stroke-linecap|stroke-linejoin|vector-effect/,
  )

  const rich = await renderImage({
    node: {
      kind: 'shape',
      props: {
        geometry: PATH,
        fill: 'none',
        stroke: {
          color: 'ink',
          width: 2,
          cap: 'square',
          join: 'round',
          vectorEffect: 'non-scaling-stroke',
        },
      },
    },
    format: 'svg',
    width: 200,
    height: 200,
  })
  assert.ok(rich.ok, JSON.stringify(!rich.ok && rich.problems))
  assert.match(rich.svg!, /stroke-linecap:square;stroke-linejoin:round/)
  assert.match(
    rich.svg!,
    /<path d="M10 10L50 90L90 10" style="vector-effect:non-scaling-stroke"><\/path>/,
  )
})
