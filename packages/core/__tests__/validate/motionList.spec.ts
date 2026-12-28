import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compilePage,
  createRegistry,
  plan,
  validateSite,
  type Motion,
  type Node,
  type Step,
} from '../../src/index.ts'
import { startsUnseen } from '../../src/compile/motion.ts'
import { retarget } from '../../src/document/tree.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'

const reg = sampleRegistry()
const step = (
  target: Step['target'],
  from: Step['from'],
  to: Step['to'],
  more: Partial<Step> = {},
): Step => ({ target, from, to, durationMs: 300, ...more })
const enter = step('self', { opacity: 0 }, { opacity: 1 })
const lift = step('self', { yPx: 0 }, { yPx: -8 })
const card = (motion: unknown, kids: Node[] = [text('title', 'Reed')]) => ({
  ...node('card', 'column', kids),
  motion: motion as Motion[],
})
const said = (motion: unknown, kids?: Node[], registry = reg) =>
  validateSite(siteWith([card(motion, kids)]), registry).map(p => [
    p.path,
    p.message,
  ])
const on = (trigger: Motion['trigger'], ...steps: Step[]) => ({
  trigger,
  steps,
})
const page = (motion: unknown, kids?: Node[]) => {
  const r = compilePage(siteWith([card(motion, kids)]), 'home', {
    registry: reg,
  })
  assert.ok(r.ok, JSON.stringify(r.problems))
  return r
}
const scenes = (html: string) =>
  [...html.matchAll(/data-culm-motion="([^"]*)"/g)].map(m =>
    JSON.parse(m[1]!.replaceAll('&quot;', '"').replaceAll('&amp;', '&')),
  )

test('a card enters and lifts: each motion of a list keeps its own trigger', () => {
  const { html, css } = page([on('enter-view', enter), on('hover', lift)])
  assert.equal(scenes(html)[0].trigger, 'enter-view')
  assert.match(css, /:is\(:hover,:focus-visible\)\{animation:/)
  // two that need the script are one list, and one alone is written as before
  const both = scenes(
    page([{ ...on('enter-view', enter) }, { ...on('hover', lift), host: true }])
      .html,
  )
  assert.deepEqual(
    both[0].map((s: { trigger: string }) => s.trigger),
    ['enter-view', 'hover'],
  )
  assert.equal(
    page([on('enter-view', enter)]).html,
    page(on('enter-view', enter)).html,
  )
})

test('a list has 1 to 4 motions, and one pin, one shader and one split text', () => {
  assert.deepEqual(said([]), [['motion', 'A list of motions has 1 to 4.']])
  assert.deepEqual(said(Array(5).fill(on('load', enter))), [
    ['motion', 'A list of motions has 1 to 4.'],
  ])
  assert.deepEqual(said([on('load', enter), 3]), [
    ['motion.1', 'Motion must be an object.'],
  ])
  const pin = (s: Step) => ({ ...on('scroll', s), pinPx: 200 })
  assert.deepEqual(said([pin(enter), pin(lift)]), [
    [
      'motion.1',
      'Only one motion of a block may have pinPx: the block has one.',
    ],
  ])
  const gpu = { trigger: 'enter-view', gpu: 'contours' }
  assert.deepEqual(
    said([gpu, gpu], undefined, createRegistry({ gpu: { enabled: true } })),
    [
      [
        'motion.1',
        'Only one motion of a block may have gpu: the block has one.',
      ],
    ],
  )
  const letters = step('letters', { opacity: 0 }, { opacity: 1 })
  const words = step('words', { yPx: 9 }, { yPx: 0 })
  assert.deepEqual(
    validateSite(
      siteWith([
        text('t', 'Reed', {
          motion: [on('load', letters), on('hover', words)],
        } as Partial<Node>),
      ]),
      reg,
    ).map(p => p.path),
    ['motion.1'],
  )
})

test('two motions may not move the same thing of a target, whatever their triggers', () => {
  const same = (a: Step, b: Step) => said([on('load', a), on('hover', b)])
  assert.deepEqual(
    same(enter, step('self', { opacity: 1 }, { opacity: 0.5 })),
    [
      [
        'motion.1.steps.0.target',
        'Two motions of this block move the opacity of the block itself, and each holds it at rest. Put the steps in one motion, or one of them on a block around it.',
      ],
    ],
  )
  assert.match(
    same(
      step('children', { xPx: 5 }, { xPx: 0 }),
      step({ id: 'title' }, { yPx: 5 }, { yPx: 0 }),
    )[0]![1]!,
    /move the position of "title"/,
  )
  assert.equal(
    same(
      step('self', { scale: 1 }, { scale: 2 }),
      step('self', { scaleX: 1 }, { scaleX: 2 }),
    ).length,
    1,
  )
  assert.deepEqual(same(enter, lift), [])
  // a fault inside a motion of a list is named by its place
  assert.deepEqual(
    said([on('load', enter), on('hover', { ...lift, durationMs: 0 })])[0]![0],
    'motion.1.steps.0.durationMs',
  )
})

test('part children: the blocks inside a block, one after the other', () => {
  const kids = () => [
    node('lamps', 'row', [text('a', 'A'), text('b', 'B'), text('c', 'C')]),
  ]
  const m = on(
    'enter-view',
    step(
      { id: 'lamps', part: 'children' },
      { opacity: 0 },
      { opacity: 1 },
      {
        staggerMs: 60,
      },
    ),
  )
  assert.deepEqual(said(m, kids()), [])
  const [scene] = scenes(page(m, kids()).html)
  assert.deepEqual(
    scene.tracks[0][0].map((r: number[]) => r[1]),
    [0, 60, 120],
  )
  assert.equal(new Set(scene.tracks[0][0].map((r: number[]) => r[0])).size, 3)
  assert.equal(
    said(
      on(
        'load',
        step({ id: 'lamps', part: 'kids' } as never, enter.from, enter.to),
      ),
      kids(),
    )[0]![0],
    'motion.steps.0.target',
  )
  // the script plays it, also without a stagger
  assert.equal(
    scenes(
      page(on('load', { ...m.steps[0]!, staggerMs: undefined }), kids()).html,
    ).length,
    1,
  )
})

test('1 to 64 steps', () => {
  const many = (n: number) => on('load', ...Array<Step>(n).fill(enter))
  assert.deepEqual(said(many(64)), [])
  assert.deepEqual(said(many(65)), [
    ['motion.steps', 'A motion sequence needs 1 to 64 steps.'],
  ])
})

test('renamed ids, unitHover, setMotion and detach read every motion of a list', () => {
  const w = card([
    on('load', enter),
    on('hover', step({ id: 'title', part: 'children' }, lift.from, lift.to)),
  ])
  retarget(w, new Map([['title', 'n1']]))
  assert.deepEqual((w.motion[1] as { steps: Step[] }).steps[0]!.target, {
    id: 'n1',
    part: 'children',
  })
  const t = text('t', 'Reed', {
    motion: [
      on('load', enter),
      on('hover', step('letters', { opacity: 1 }, { opacity: 0.5 })),
    ],
    style: { base: { unitHover: { yPx: -4 } } },
  } as Partial<Node>)
  assert.deepEqual(validateSite(siteWith([t]), reg), [])

  const list = [
    on('load', enter),
    on('hover', step({ id: 'title' }, lift.from, lift.to)),
  ]
  const doc = siteWith([{ ...node('use', 'instance'), component: 'card' }], {
    components: [
      { id: 'card', name: 'Card', props: [], variants: [], root: card(null) },
    ],
  })
  delete (doc.components[0]!.root as { motion?: unknown }).motion
  const r = plan(doc, reg, {
    site: 's',
    key: 'k',
    baseRevision: 0,
    ops: [
      {
        op: 'setMotion',
        tree: { component: 'card' },
        id: 'card',
        motion: list,
      },
      { op: 'detach', tree: { page: 'home' }, id: 'use' },
    ],
  })
  assert.ok(r.ok, JSON.stringify(r))
  const made = r.doc.pages[0]!.root.children![0]!
  assert.deepEqual((made.motion as typeof list)[1]!.steps[0]!.target, {
    id: made.children![0]!.id,
  })
})

test('startsUnseen lists the blocks a motion hides until it plays', () => {
  const of = (motion: unknown) =>
    [
      ...startsUnseen(
        card(motion, [
          text('title', 'Reed'),
          node('lamps', 'row', [text('a', 'A'), text('b', 'B')]),
        ]),
      ),
    ].map(n => n.id)
  assert.deepEqual(of(on('enter-view', enter)), ['card'])
  assert.deepEqual(of(on('hover', enter)), [])
  assert.deepEqual(of(on('load', lift)), [])
  assert.deepEqual(
    of([
      on(
        'load',
        step({ id: 'lamps', part: 'children' }, { scale: 0 }, { scale: 1 }),
      ),
      on('scroll', step({ id: 'title' }, { opacity: 0 }, { opacity: 1 })),
    ]),
    ['a', 'b', 'title'],
  )
  // it fades in again after it went away: it is there before the motion plays
  assert.deepEqual(
    of(on('scroll', step('self', { opacity: 1 }, { opacity: 0 }), enter)),
    [],
  )
})
