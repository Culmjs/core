import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import {
  BUDGETS,
  checkBudgets,
  compilePage,
  compileSite,
  type Motion,
  type Node,
  type PageStats,
  type Step,
} from '../../src/index.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'

const registry = sampleRegistry()
const compile = (doc: ReturnType<typeof siteWith>) =>
  compilePage(doc, 'home', { registry, mode: 'live' })
const ok = (doc: ReturnType<typeof siteWith>) => {
  const r = compile(doc)
  assert.ok(r.ok, JSON.stringify(r.problems))
  return r
}
const refusedAt = (doc: ReturnType<typeof siteWith>, path: string) => {
  const r = compile(doc)
  assert.ok(!r.ok, 'expected a refusal at ' + path)
  assert.ok(
    r.problems.some(p => p.path === path),
    JSON.stringify(r.problems),
  )
}

const follower = (follow: unknown, more: Partial<Node> = {}): Node => ({
  ...node('chip', 'box'),
  style: { base: { follow } } as Node['style'],
  ...more,
})
const tracked = (
  children: Node[],
  track: unknown = true,
  more: Partial<Node> = {},
): Node => ({
  ...node('stage', 'column', children),
  props: { track } as Node['props'],
  ...more,
})
const sha = (s: string) =>
  `sha256-${createHash('sha256').update(s).digest('base64')}`

test('a follow on the container with track itself is named as such, whether or not a container tracks around it', () => {
  const own = (more: Partial<Node>) =>
    follower({ x: 40 }, { props: { track: true } as Node['props'], ...more })
  for (const doc of [siteWith([own({})]), siteWith([tracked([own({})])])]) {
    const r = compile(doc)
    assert.ok(!r.ok)
    assert.equal(
      r.problems.find(p => p.path === 'style.base.follow')?.message,
      'A follow cannot be on the container with track itself; put it on a block inside it.',
    )
  }
})

test('a follow needs a tracked container around it, a move, and numbers in range', () => {
  // no tracked ancestor
  refusedAt(siteWith([follower({ x: 40 })]), 'style.base.follow')
  // a plain column around it is not tracked
  refusedAt(
    siteWith([node('plain', 'column', [follower({ x: 40 })])]),
    'style.base.follow',
  )
  // nothing moves
  refusedAt(siteWith([tracked([follower({ lag: 0.5 })])]), 'style.base.follow')
  refusedAt(siteWith([tracked([follower({})])]), 'style.base.follow')
  refusedAt(
    siteWith([tracked([follower({ x: 0, y: 0 })])]),
    'style.base.follow',
  )
  // out of range, or an unknown field
  for (const bad of [
    { x: 201 },
    { y: -201 },
    { rotate: 181 },
    { scale: -0.95 },
    { scale: 2.1 },
    { x: 10, lag: 1.1 },
    { x: 10, lag: -0.1 },
    { x: 10, z: 1 },
    { x: '10' },
  ])
    refusedAt(siteWith([tracked([follower(bad)])]), 'style.base.follow')
  // a tracked grandparent counts, and so does a page-wide track
  ok(siteWith([tracked([node('mid', 'row', [follower({ x: 40, y: 24 })])])]))
  ok(siteWith([tracked([follower({ x: 40 })], 'page')]))
  // on another layer it is checked in the same way
  refusedAt(
    siteWith([
      {
        ...node('chip', 'box'),
        style: { hover: { follow: { x: 10 } } } as Node['style'],
      },
    ]),
    'style.hover.follow',
  )
})

test('track takes true or "page", on the layout containers', () => {
  refusedAt(siteWith([tracked([], 'window')]), 'props.track')
  refusedAt(siteWith([tracked([], false)]), 'props.track')
  refusedAt(siteWith([tracked([], 1)]), 'props.track')
  for (const kind of ['box', 'row', 'column', 'grid', 'free'] as const)
    ok(
      siteWith([
        {
          ...node('stage', kind),
          props: { track: 'page' } as Node['props'],
        },
      ]),
    )
  refusedAt(
    siteWith([
      {
        ...text('t', 'Hello'),
        props: { ...text('t', 'x').props, track: true },
      },
    ]),
    'props.track',
  )
})

test('a page with a track loads _culm/pointer.js by hash, and a page without one does not', () => {
  const r = ok(siteWith([tracked([follower({ x: 40, y: 24 })])]))
  const pointer = r.scripts.find(s => s.name === 'pointer')
  assert.ok(pointer, JSON.stringify(r.scripts))
  assert.equal(pointer.src, '/_culm/pointer.js')
  const file = r.assets?.find(a => a.path === '_culm/pointer.js')
  assert.ok(file, JSON.stringify(r.assets?.map(a => a.path)))
  assert.equal(pointer.integrity, sha(file.content))
  assert.ok(
    r.html.includes(
      `<script defer src="/_culm/pointer.js" integrity="${pointer.integrity}"></script>`,
    ),
  )
  assert.ok(
    r.html.includes(`&#39;${pointer.integrity}&#39;`),
    'listed in the policy',
  )
  assert.match(r.html, /data-track(?=[ >])/)
  assert.ok(r.stats.scriptBytes.pointer! > 0)
  assert.ok(r.stats.scriptBytes.pointer! <= 1500)
  // the pointer file is not a states script: no data-s-* is written for it
  assert.deepEqual(
    r.scripts.map(s => s.name),
    ['base', 'pointer'],
  )
  // page-wide
  const page = ok(siteWith([tracked([], 'page')]))
  assert.match(page.html, /data-track="page"/)
  assert.ok(page.scripts.some(s => s.name === 'pointer'))

  for (const doc of [
    siteWith([text('a', 'Hello')]),
    siteWith([node('plain', 'column', [node('b', 'box')])]),
  ]) {
    const none = ok(doc)
    assert.deepEqual(
      none.scripts.map(s => s.name),
      ['base'],
    )
    assert.ok(!/_culm\/pointer|data-track/.test(none.html))
    assert.equal(none.stats.scriptBytes.pointer, undefined)
    assert.equal(none.assets, undefined)
  }
  // the editor canvas runs no script
  const edit = compilePage(siteWith([tracked([follower({ x: 40 })])]), 'home', {
    registry,
    mode: 'edit',
  })
  assert.ok(edit.ok, JSON.stringify(edit.problems))
  assert.ok(!edit.html.includes('_culm/pointer.js'))
})

test('a tracked page is loaded in full under swap navigation', () => {
  const swap = (children: Node[]) =>
    ok(siteWith(children, { navigation: 'swap' }))
  assert.match(swap([tracked([])]).html, /<html[^>]* data-n="0"/)
  assert.match(swap([text('a', 'Hello')]).html, /<html[^>]* data-n="1"/)
})

test('a site lists the pointer file once, priced, with its hash in the one policy', () => {
  const doc = siteWith([tracked([follower({ x: 40 })])])
  const r = compileSite(doc, { registry, mode: 'live' })
  assert.deepEqual(r.problems, [])
  const file = r.files.find(f => f.path === '_culm/pointer.js')
  assert.ok(file)
  const headers = r.files.find(f => f.path === '_headers')!.content
  assert.ok(headers.includes(`'${sha(file.content)}'`))
  assert.deepEqual(
    r.manifest.scripts.find(s => s.name === 'pointer'),
    {
      name: 'pointer',
      bytes: Buffer.byteLength(file.content),
      pages: ['home'],
    },
  )
})

test('follow compiles to the individual transform properties, reading the tracked variables', () => {
  const css = (follow: unknown) =>
    ok(siteWith([tracked([follower(follow)])])).css
  assert.match(
    css({ x: 40, y: 24 }),
    /translate:calc\(var\(--pdx,0\)\*40px\) calc\(var\(--pdy,0\)\*24px\)/,
  )
  assert.match(css({ y: 24 }), /translate:calc\(var\(--pdx,0\)\*0px\) calc/)
  assert.match(css({ rotate: -15 }), /rotate:calc\(var\(--pdx,0\)\*-15deg\)/)
  assert.match(css({ scale: 0.2 }), /scale:calc\(1 \+ var\(--pin,0\)\*0\.2\)/)
  const lag = css({ x: 40, rotate: 5, scale: 0.1, lag: 0.5 })
  assert.match(
    lag,
    /transition-property:translate,rotate,scale;transition-duration:350ms;transition-timing-function:ease-out/,
  )
  // longhands, so the reduced-motion rule (written whenever `transition-property:` is) turns the lag off
  const lagged = ok(siteWith([tracked([follower({ x: 20, lag: 0.5 })])])).css
  assert.match(
    lagged,
    /transition-property:translate;transition-duration:350ms;transition-timing-function:ease-out/,
  )
  assert.ok(
    lagged.includes(
      '@media (prefers-reduced-motion: reduce){:where(.s-site) *{transition:none!important}}',
    ),
  )
  assert.doesNotMatch(css({ x: 40 }), /transition/)
  // only the properties it moves are written
  assert.doesNotMatch(css({ x: 40 }), /rotate:calc|scale:calc/)
  // a transition the block sets is written after the lag, so it wins
  const own = ok(
    siteWith([
      tracked([
        {
          ...node('chip', 'box'),
          style: {
            base: {
              follow: { x: 40, lag: 0.5 },
              transition: { what: 'all', ms: 200, ease: 'smooth' },
            },
          } as Node['style'],
        },
      ]),
    ]),
  ).css
  assert.ok(
    own.indexOf('transition-property:translate;') <
      own.indexOf('transition-property:all'),
  )
})

test('the shapes a host upgrade emits validate unchanged', () => {
  const r = ok(
    siteWith([
      tracked([
        follower({ x: 40, y: 24, rotate: 8, scale: 0.1, lag: 0.4 }),
        follower({ x: 40, y: 24 }, { id: 'chip2', name: 'chip2' }),
      ]),
      tracked([], true, {
        id: 'glow',
        name: 'glow',
        style: {
          base: { spotlight: { size: 300, color: 'brand', strength: 0.5 } },
        } as Node['style'],
      }),
      tracked([], 'page', { id: 'wide', name: 'wide' }),
    ]),
  )
  // spotlight reads the variables the pointer host writes
  assert.match(
    r.css,
    /calc\(var\(--px,\.5\)\*100%\) calc\(var\(--py,\.5\)\*100%\)/,
  )
  assert.ok(r.scripts.some(s => s.name === 'pointer'))
})

test('a follow is not combined with motion or a pulse that moves the same property', () => {
  const move = (target: Step['target']) =>
    ({
      trigger: 'enter-view',
      steps: [
        {
          target,
          from: { opacity: 0, yPx: 20 },
          to: { opacity: 1, yPx: 0 },
          durationMs: 400,
        },
      ],
    }) as Motion
  // on the node itself
  refusedAt(
    siteWith([tracked([follower({ y: 24 }, { motion: move('self') })])]),
    'motion.steps.0',
  )
  // from a container around it, by id or as one of its children
  refusedAt(
    siteWith([
      tracked([follower({ x: 24 })], true, { motion: move('children') }),
    ]),
    'motion.steps.0',
  )
  refusedAt(
    siteWith([
      tracked([follower({ x: 24 })], true, { motion: move({ id: 'chip' }) }),
    ]),
    'motion.steps.0',
  )
  // a fade alone, or a motion on another property, is fine
  ok(
    siteWith([
      tracked([
        follower(
          { rotate: 10 },
          {
            motion: {
              trigger: 'enter-view',
              steps: [
                {
                  target: 'self',
                  from: { opacity: 0, yPx: 20 },
                  to: { opacity: 1, yPx: 0 },
                  durationMs: 400,
                },
              ],
            } as Motion,
          },
        ),
      ]),
    ]),
  )
  // a beat pulse animates scale
  refusedAt(
    siteWith([
      tracked([
        {
          ...node('chip', 'box'),
          style: {
            base: { follow: { scale: 0.2 }, pulse: { kind: 'beat', ms: 1800 } },
          } as Node['style'],
        },
      ]),
    ]),
    'style.base.follow',
  )
  ok(
    siteWith([
      tracked([
        {
          ...node('chip', 'box'),
          style: {
            base: { follow: { x: 20 }, pulse: { kind: 'beat', ms: 1800 } },
          } as Node['style'],
        },
      ]),
    ]),
  )
})

test('a follow inside a component is left to where it is used', () => {
  const doc = siteWith(
    [
      tracked([
        {
          id: 'use',
          kind: 'instance',
          name: 'use',
          slot: {},
          component: 'card',
        } as Node,
      ]),
    ],
    {
      components: [
        {
          id: 'card',
          name: 'Card',
          props: [],
          variants: [],
          root: follower({ x: 30 }),
        },
      ],
    },
  )
  const r = ok(doc)
  assert.match(r.css, /translate:calc\(var\(--pdx,0\)\*30px\)/)
})

test('pointerScript is its own row and counts in appScripts', () => {
  assert.equal(BUDGETS.pointerScript, 1500)
  const base: PageStats = {
    bytes: 1,
    styleBytes: 1,
    scriptBytes: { base: 1, states: 0 },
    elements: 1,
    depth: 1,
  }
  const over = checkBudgets({
    ...base,
    scriptBytes: { ...base.scriptBytes, pointer: 1501 },
  })
  assert.ok(over.some(p => p.path === 'pointerScript'))
  const app = checkBudgets({
    ...base,
    scriptBytes: {
      ...base.scriptBytes,
      pointer: 1000,
      live: BUDGETS.appScripts - 999,
    },
  })
  assert.ok(
    app.some(p => p.path === 'appScripts'),
    JSON.stringify(app),
  )
})

test("a follow's lag clears a delay an earlier layer left on the block", () => {
  const css = ok(siteWith([tracked([follower({ x: 80, lag: 0.5 })])])).css
  assert.match(css, /transition-duration:350ms;[^}]*transition-delay:0ms/)
})
