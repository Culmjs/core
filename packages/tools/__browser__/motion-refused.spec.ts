import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { createRegistry, type Node, type Step } from '@culmjs/core'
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
const check = async (nodes: Node[], widths = [1280]) => {
  const r = await runMeasure({
    doc: siteWith(nodes, {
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

test('culm check names each region that stays flat, with the reason and the block that gives it', async () => {
  const badge: Node = {
    ...text('badge', 'New'),
    style: {
      base: {
        position: 'absolute',
        inset: { top: { n: 8, unit: 'px' }, left: { n: 200, unit: 'px' } },
      },
    },
  }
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
  ])
  assert.deepEqual(
    found.map(f => [f.nodes, f.observed, f.class]),
    [
      [['round'], 'around', 2],
      [['badged'], 'inside badge', 2],
      [['split'], 'inside d', 2],
    ],
  )
  assert.match(
    found[1]!.message,
    /^Column "badged" shows its flat background, not its shader: a block in it .*\(Text "badge"\)\.$/,
  )
  assert.ok(found.every(f => f.fix))
})

test('culm check names a text that is not split, at the widths where it is not', async () => {
  const joined: Node = {
    ...text('joined', 'مرحبا'),
    motion: { trigger: 'load', steps: [letters] },
  }
  const latin: Node = {
    ...text('latin', 'Field notes'),
    motion: { trigger: 'scroll', steps: [letters] },
  }
  const found = await check([latin, joined], [1280, 390])
  assert.deepEqual(
    found.map(f => [f.nodes, f.width, f.observed]),
    [
      [['joined'], 1280, 'split'],
      [['joined'], 390, 'split'],
    ],
  )
})
