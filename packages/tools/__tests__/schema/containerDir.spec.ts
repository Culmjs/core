import assert from 'node:assert/strict'
import test from 'node:test'
import { createRegistry, KINDS } from '@culmjs/core'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { longForm } from '../../src/folder/short.ts'
import { authoringSchema } from '../../src/schema/authoring.ts'

const schema = authoringSchema(createRegistry())
const validate = new Ajv2020({ allErrors: true }).compile(schema)

const page = (child: object) => ({
  id: 'home',
  title: 'Home',
  slug: '/',
  root: {
    id: 'homeroot',
    kind: 'column',
    children: [child],
  },
})

test('authoring schema allows dir ltr or rtl on row, column, grid and box (long and short forms) and rejects other values', () => {
  const defs = schema.$defs as Record<
    string,
    {
      properties?: {
        dir?: { enum?: string[] }
        props?: { properties?: { dir?: { enum?: string[] } } }
      }
    }
  >
  for (const kind of ['row', 'column', 'grid', 'box'] as const) {
    assert.deepEqual(defs[`kind.${kind}`]?.properties?.props?.properties?.dir, {
      enum: ['ltr', 'rtl'],
    })
    assert.deepEqual(defs[`kind.${kind}`]?.properties?.dir, {
      enum: ['ltr', 'rtl'],
    })
    for (const dir of ['ltr', 'rtl']) {
      assert.equal(
        validate(page({ id: 'c', kind, props: { dir } })),
        true,
        `${kind} props.dir=${dir}`,
      )
      assert.equal(
        validate(page({ id: 'c', kind, dir })),
        true,
        `${kind} short dir=${dir}`,
      )
    }
    for (const bad of ['auto', 'up']) {
      assert.equal(
        validate(page({ id: 'c', kind, props: { dir: bad } })),
        false,
        `${kind} props.dir=${bad}`,
      )
      assert.equal(
        validate(page({ id: 'c', kind, dir: bad })),
        false,
        `${kind} short dir=${bad}`,
      )
    }
  }
  for (const kind of ['free', 'list', 'table', 'form', 'details'] as const) {
    assert.equal(
      defs[`kind.${kind}`]?.properties?.props?.properties?.dir,
      undefined,
    )
    assert.equal(defs[`kind.${kind}`]?.properties?.dir, undefined)
  }
})

test('short-form loader lifts dir into props.dir for row, column, grid and box and refuses duplicates', () => {
  const fonts = new Set<string>()
  for (const kind of ['row', 'column', 'grid', 'box'] as const) {
    const out = longForm({ id: 'c', kind, dir: 'ltr' }, kind, KINDS[kind], fonts)
    assert.deepEqual(out.refused, [])
    assert.deepEqual(out.node, { id: 'c', kind, props: { dir: 'ltr' } })
    assert.deepEqual(out.short, [['props.dir', 'dir']])
    const dup = longForm(
      { id: 'c', kind, dir: 'ltr', props: { dir: 'rtl' } },
      kind,
      KINDS[kind],
      fonts,
    )
    assert.equal(dup.refused.length, 1)
    assert.deepEqual(dup.refused[0]!.path, ['dir'])
  }
})
