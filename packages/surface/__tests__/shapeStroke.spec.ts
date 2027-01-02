import assert from 'node:assert/strict'
import { test } from 'node:test'
import { STROKE_CAPS, STROKE_JOINS, STROKE_VECTOR_EFFECTS } from '@culmjs/core'
import { checkPatch } from '../src/mountHost.ts'
import { make, merge } from './kit.ts'

const PATH = { type: 'path', d: 'M10 10L50 90L90 10', view: [100, 100] }
const SLOT = { x: 0, y: 0, w: 100, h: 100 }

test('a surface accepts stroke cap, join and vectorEffect on standalone and grouped shapes with mount-safe patches', () => {
  const s = make()
  let state = s.snapshot()
  const r = s.apply([
    {
      op: 'add',
      parent: 'homeroot',
      index: 0,
      node: {
        id: 'solo',
        kind: 'shape',
        props: {
          geometry: PATH,
          fill: 'none',
          stroke: {
            color: 'ink',
            width: 2,
            cap: 'round',
            join: 'bevel',
            vectorEffect: 'non-scaling-stroke',
          },
        },
      },
    },
    {
      op: 'add',
      parent: 'homeroot',
      index: 1,
      node: {
        id: 'grp',
        kind: 'shape',
        props: {
          geometry: { type: 'group', combine: 'union', view: [100, 100] },
          fill: 'none',
          stroke: {
            color: 'brand',
            width: 3,
            cap: 'square',
            join: 'round',
            vectorEffect: 'non-scaling-stroke',
          },
        },
        children: [
          {
            id: 'gp',
            kind: 'shape',
            slot: SLOT,
            props: { geometry: PATH, fill: 'none' },
          },
        ],
      },
    },
  ])
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  checkPatch(r.patch)
  assert.equal(r.patch.newer, undefined)
  state = merge(state, r.patch)
  const snap = s.snapshot()
  checkPatch(snap)
  assert.equal(state.css, snap.css)
  assert.ok(typeof snap.css === 'string')
  assert.match(
    snap.css,
    /stroke-linecap:round!important;stroke-linejoin:bevel!important/,
  )
  assert.match(
    snap.css,
    /stroke-linecap:square!important;stroke-linejoin:round!important/,
  )
  assert.match(snap.css, /\{vector-effect:non-scaling-stroke!important\}/)
})

test('a surface refuses invalid cap, join and vectorEffect values and keeps omitted strokes free of them', () => {
  const s = make()
  const ok = s.apply([
    {
      op: 'add',
      parent: 'homeroot',
      index: 0,
      node: {
        id: 'plain',
        kind: 'shape',
        props: {
          geometry: PATH,
          fill: 'none',
          stroke: { color: 'ink', width: 2 },
        },
      },
    },
  ])
  assert.ok(ok.ok, JSON.stringify(!ok.ok && ok.problems))
  const plainCss = s.snapshot().css
  assert.ok(typeof plainCss === 'string')
  assert.doesNotMatch(plainCss, /stroke-linecap|stroke-linejoin|vector-effect/)

  for (const stroke of [
    { color: 'ink', width: 2, cap: 'flat' },
    { color: 'ink', width: 2, join: 'arcs' },
    { color: 'ink', width: 2, vectorEffect: 'non-scaling-size' },
    { color: 'ink', width: 2, miterLimit: 4 },
  ]) {
    const bad = s.apply([
      {
        op: 'add',
        parent: 'homeroot',
        index: 1,
        node: {
          id: 'bad',
          kind: 'shape',
          props: { geometry: PATH, stroke: stroke as never },
        },
      },
    ])
    assert.ok(!bad.ok, JSON.stringify(stroke))
    assert.equal(bad.problems[0]?.path, 'props.stroke')
  }

  for (const cap of STROKE_CAPS)
    for (const join of STROKE_JOINS)
      for (const vectorEffect of STROKE_VECTOR_EFFECTS) {
        const set = s.apply([
          {
            op: 'setProps',
            id: 'plain',
            props: {
              stroke: { color: 'ink', width: 2, cap, join, vectorEffect },
            },
          },
        ])
        assert.ok(set.ok, `${cap}/${join}/${vectorEffect}`)
      }
})
