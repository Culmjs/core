import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import {
  createRegistry,
  type Node,
  type SiteDocument,
  type Step,
} from '@culmjs/core'
import { node, siteWith, text } from '../../core/__tests__/kit.ts'
import { openBrowser, type Browser } from '../src/measure/browser.ts'
import { runMeasure } from '../src/measure/run.ts'

// `culm check` says which shader regions and split texts the page leaves static, and why.
let browser: Browser
before(async () => {
  const r = await openBrowser()
  assert.ok(r.ok, JSON.stringify(r))
  browser = r.browser
})
after(() => browser?.close())

const px = (n: number) => ({ n, unit: 'px' as const })
const letters: Step = {
  target: 'letters',
  from: { opacity: 0 },
  to: { opacity: 1 },
  durationMs: 100,
}
const region = (id: string, children: Node[], base = {}): Node => ({
  ...node(id, 'column', children),
  style: { base: { bg: '#224466', height: { n: 300, unit: 'px' }, ...base } },
  motion: { trigger: 'enter-view', gpu: 'fx' },
})
/** A layer of its own, which a blend in it does not leave. */
const held = (child: Node): Node => ({
  ...node('held', 'box', [child]),
  style: { base: { grain: 0.1 } },
})
const check = async (
  nodes: Node[],
  widths = [1280],
  more: Partial<SiteDocument> = {},
) => {
  const r = await runMeasure({
    doc: siteWith(nodes, {
      ...more,
      customEffects: [
        {
          name: 'fx',
          settings: {},
          source: 'vec4 shade(vec2 uv){return vec4(uv,0.0,1.0);}',
        },
      ],
    }),
    registry: createRegistry({ gpu: { enabled: true } }),
    data: { rows: {} },
    revision: 0,
    browser,
    widths,
  })
  assert.deepEqual(r.incomplete, [])
  assert.deepEqual(r.blocked, [])
  return r.findings.filter(f => f.check === 'motion-refused')
}

test('culm check names a region that a filter or a blend keeps flat, and passes round, badged and split ones', async () => {
  const badge: Node = {
    ...text('badge', 'New'),
    style: {
      base: {
        position: 'absolute',
        inset: { top: { n: 8, unit: 'px' }, left: { n: 200, unit: 'px' } },
      },
    },
  }
  const mixed = (id: string, base: object): Node => ({
    ...text(id, 'Field notes'),
    style: { base },
  })
  const found = await check([
    region('fine', [text('a', 'Field notes')]),
    region('round', [text('b', 'Field notes')], { radius: 12 }),
    region('badged', [text('c', 'Field notes'), badge], {
      position: 'relative',
    }),
    region('split', [
      {
        ...text('d', 'Field notes'),
        motion: { trigger: 'load', steps: [letters] },
      },
    ]),
    region('faint', [mixed('e', { opacity: 0 })]),
    held(
      region('multiplied', [text('g', 'Field notes')], { blend: 'multiply' }),
    ),
    region('blended', [mixed('h', { blend: 'difference' })]),
    {
      ...node('stack', 'box', [
        region('lower', [text('j', 'Field notes')]),
        region('upper', [text('k', 'Field notes')], {
          position: 'absolute',
          inset: { top: px(200), left: px(0) },
        }),
      ]),
      style: { base: { position: 'relative' } },
    },
    {
      ...node('grey', 'column', [region('filtered', [text('i', 'Notes')])]),
      style: { base: { filter: { contrast: 1.5 } } },
    },
  ])
  assert.deepEqual(
    found.map(f => [f.nodes, f.observed, f.class, f.advice]),
    [
      [['multiplied'], 'blend', 2, true],
      [['blended'], 'blend h', 2, true],
      [['upper'], 'pair lower', 2, true],
      [['filtered'], 'blend grey', 2, true],
    ],
  )
  assert.match(
    found[1]!.message,
    /^Column "blended" shows its flat background, not its shader: .*\(Text "h"\)\.$/,
  )
  assert.ok(found.every(f => f.fix))
})

test('culm check names a blend that reaches a region from outside its own box, and passes one that is held', async () => {
  const light = { bg: '#e6e6e6', position: 'absolute' } as const
  const none: Node = {
    ...node('none', 'box', [
      {
        ...node('wide', 'box', []),
        style: { base: { ...light, width: px(1024), height: px(768) } },
      },
    ]),
    style: { base: { position: 'absolute', blend: 'color-dodge' } },
  }
  const shade: Node = {
    ...node('shade', 'box', [text('s', 'Field notes')]),
    style: {
      base: {
        blend: 'color-dodge',
        shadow: { x: 0, y: -100, blur: 0, spread: 100, color: '#e6e6e6' },
      },
    },
  }
  const offer: Node = {
    ...node('offer', 'box', [text('o', 'An offer')]),
    props: { layer: 'popover-manual' },
    style: { base: { blend: 'difference', bg: '#e6e6e6' } },
  }
  const hero = region('hero', [text('a', 'Field notes')])
  for (const [nodes, more, reason] of [
    [[hero, none], {}, ['blend none']],
    [[hero, shade], {}, ['blend shade']],
    [[hero], { footer: none }, ['blend none']],
    [[hero, held(none)], {}, []],
    [[hero, held(shade)], {}, []],
    // closed as the page loads, and out of the layer around it once it is open
    [[hero, held(offer)], {}, ['blend offer']],
    [[hero, held({ ...offer, style: {} })], {}, []],
  ] as const) {
    const found = await check([...nodes], [1280], more)
    assert.deepEqual(
      found.map(f => f.observed),
      reason,
      nodes.at(-1)!.id,
    )
    // the way out that the build notice gives too
    for (const f of found)
      assert.match(
        f.fix!,
        /put the blend in a block that is a layer of its own.* In Chrome and Edge .* in Safari and Firefox .* popover or dialog: take that one off\.$/,
      )
  }
})

test('culm check passes tall regions, wherever their text is, on a wide and a narrow screen', async () => {
  const tall = (id: string, px: number, justify: 'start' | 'end') =>
    region(id, [text(id + 'text', 'Field notes')], {
      height: { n: px, unit: 'px' },
      justify,
    })
  assert.deepEqual(
    await check(
      [
        tall('top', 1200, 'start'),
        tall('taller', 1900, 'start'),
        tall('end', 1900, 'end'),
      ],
      [1280, 390],
    ),
    [],
  )
})

test('culm check says why a text is not split: joined letters, or words that run against the page', async () => {
  const split = (id: string, words: string, target: Step['target']): Node => ({
    ...text(id, words),
    motion: { trigger: 'load', steps: [{ ...letters, target }] },
  })
  const nodes = [
    split('latin', 'Field notes today', 'letters'),
    split('joined', 'مرحبا', 'letters'),
    split('word', 'مرحبا', 'words'),
    split('arabic', 'مرحبا بكم في الدار', 'words'),
  ]
  const told: string[] = []
  const seen = async (dir: 'ltr' | 'rtl') => {
    const found = await check(nodes, [1280, 390], {
      languages: [
        {
          code: dir === 'rtl' ? 'ar' : 'en',
          name: 'x',
          ...(dir === 'rtl' && { dir }),
        },
      ],
    })
    told.push(...found.map(f => `${f.expected} | ${f.message}`))
    return found.map(f => `${f.nodes[0]} ${f.width} ${f.observed}`)
  }
  assert.deepEqual(await seen('ltr'), [
    'joined 1280 joined',
    'arabic 1280 against',
    'joined 390 joined',
    'arabic 390 against',
  ])
  assert.deepEqual(await seen('rtl'), [
    'latin 1280 against',
    'joined 1280 joined',
    'latin 390 against',
    'joined 390 joined',
  ])
  // no block here has a shader
  for (const m of told)
    assert.match(
      m,
      /^text that splits \| Text ".*" is not split, so it does not move: /,
    )
})

test('culm check names a refused text far below the fold, which is split only once it is on screen', async () => {
  const later = (id: string): Node => ({
    ...text(id, 'مرحبا'),
    motion: { trigger: 'enter-view', steps: [letters] },
  })
  const gap = (id: string): Node => ({
    ...node(id, 'box', []),
    style: { base: { height: px(2000) } },
  })
  const found = await check(
    [gap('one'), later('low'), gap('two'), later('lowest'), gap('three')],
    [1280, 390],
  )
  assert.deepEqual(
    found.map(f => `${f.nodes[0]} ${f.width} ${f.observed}`),
    [
      'low 1280 joined',
      'lowest 1280 joined',
      'low 390 joined',
      'lowest 390 joined',
    ],
  )
})
