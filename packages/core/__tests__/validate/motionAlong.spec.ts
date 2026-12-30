import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compilePage,
  validateSite,
  type Motion,
  type Node,
  type Step,
} from '../../src/index.ts'
import { retarget, stepRefs } from '../../src/document/tree.ts'
import {
  PLAYBACK_TIMELINE_SCRIPT,
  TIMELINE_SCRIPT,
  TRIGGERS_TIMELINE_SCRIPT,
} from '../../src/scripts/scriptsMin.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'

const reg = sampleRegistry()
const line = (id = 'swash'): Node => ({
  ...node(id, 'shape'),
  props: {
    geometry: { type: 'path', view: [10, 10], d: 'M0 0L10 10' },
    fill: 'none',
  },
})
const go: Step = {
  target: { id: 'dot' },
  path: 'swash',
  from: { along: 0 },
  to: { along: 1 },
  durationMs: 100,
}
const doc = (steps: unknown[], more: Partial<Motion> = {}, kids?: Node[]) =>
  siteWith([
    {
      ...node('flight', 'column', kids ?? [line(), text('dot', 'o')]),
      motion: { trigger: 'load', steps, ...more } as Motion,
    },
  ])
const said = (steps: unknown[], kids?: Node[]) =>
  validateSite(doc(steps, {}, kids), reg).map(p => [p.path, p.message])

test('along_refusals: along and path need each other, a line beside the block, and nothing else that moves it', () => {
  assert.deepEqual(said([go]), [])
  assert.deepEqual(said([{ ...go, path: undefined }]), [
    [
      'motion.steps.0.path',
      'along needs path, the id of a path shape in this block.',
    ],
  ])
  assert.deepEqual(said([{ ...go, from: { xPx: 0 }, to: { xPx: 9 } }]), [
    [
      'motion.steps.0.path',
      'path is the line that along follows: name along in from and to, or leave path out.',
    ],
  ])
  assert.deepEqual(said([{ ...go, path: 'dot' }]), [
    ['motion.steps.0.path', 'path names "dot", which is not a path shape.'],
  ])
  assert.match(
    said([{ ...go, path: 'nope' }])[0]![1]!,
    /^path names "nope", which is no block inside this one/,
  )
  const inside =
    'The line "swash" is in the block that moves along it, so it would move too. Put the line beside that block.'
  assert.deepEqual(said([{ ...go, target: 'self' }]), [
    ['motion.steps.0.path', inside],
  ])
  assert.deepEqual(said([{ ...go, target: 'children' }]), [
    ['motion.steps.0.path', inside],
  ])
  assert.deepEqual(said([{ ...go, target: { id: 'swash', part: 'path' } }]), [
    [
      'motion.steps.0.target',
      'along moves a whole block: not a line, and not the parts of a text.',
    ],
  ])
  assert.deepEqual(
    said([
      go,
      {
        target: { id: 'dot' },
        from: { yPx: 0 },
        to: { yPx: 9 },
        durationMs: 100,
      },
    ]),
    [
      [
        'motion.steps.1',
        'along already sets where "dot" is. Leave the x and y fields out, or put them on a block around it.',
      ],
    ],
  )
})

test('along_ids: a copy renames the line a step follows', () => {
  const n = structuredClone(doc([go]).pages[0]!.root.children![0]!)
  retarget(
    n,
    new Map([
      ['dot', 'dot2'],
      ['swash', 'swash2'],
    ]),
  )
  const m = n.motion as Extract<Motion, { steps: Step[] }>
  assert.deepEqual(stepRefs(m.steps[0]!), [
    ['dot2', ['target', 'id']],
    ['swash2', ['path']],
  ])
})

test('timeline_texts: a page gets the pin and the line only when it has one', () => {
  const code = (d: ReturnType<typeof doc>) => {
    const r = compilePage(d, 'home', { registry: reg })
    assert.ok(r.ok, JSON.stringify(r.problems))
    return r.scripts.find(s => s.name === 'timeline')?.code
  }
  const fade = {
    target: 'self',
    from: { opacity: 0 },
    to: { opacity: 1 },
    durationMs: 9,
  }
  assert.equal(
    code(doc([fade], { trigger: 'enter-view' })),
    PLAYBACK_TIMELINE_SCRIPT,
  )
  assert.equal(
    code(doc([fade], { trigger: 'hover', host: true } as never)),
    TRIGGERS_TIMELINE_SCRIPT,
  )
  assert.equal(code(doc([go])), TIMELINE_SCRIPT)
  assert.equal(
    code(
      doc([fade], { trigger: 'scroll', pinPx: 100 } as never, [
        text('dot', 'o'),
      ]),
    ),
    TIMELINE_SCRIPT,
  )
  assert.ok(!TRIGGERS_TIMELINE_SCRIPT.includes('getPointAtLength'))
  assert.ok(!TRIGGERS_TIMELINE_SCRIPT.includes('focusin'))
})
