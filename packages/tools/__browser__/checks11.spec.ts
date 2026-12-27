import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { validateSite, type Node, type SiteDocument } from '@culmjs/core'
import type { Finding, Report } from '@culmjs/core/measure'
import { copyFixture } from '../__tests__/fixtures.ts'
import { openProject, type Project } from '../src/folder/project.ts'
import { openBrowser, type Browser } from '../src/measure/browser.ts'
import { runMeasure, type MeasureInput } from '../src/measure/run.ts'

let browser: Browser
let project: Project
before(async () => {
  const o = await openBrowser()
  assert.ok(o.ok, o.ok ? '' : JSON.stringify(o.problems))
  browser = o.browser
  project = await openProject(await copyFixture('site-basic'))
})
after(async () => {
  await browser?.close()
})

const n = (
  kind: string,
  id: string,
  base: object = {},
  children?: Node[],
  more: object = {},
): Node =>
  ({
    id,
    kind,
    name: id,
    slot: {},
    style: { base },
    ...(children ? { children } : {}),
    ...more,
  }) as Node
const words = (id: string, said: string, base: object = {}, level = 'p') =>
  n('text', id, base, undefined, { props: { level, runs: [{ text: said }] } })
const LONG =
  'The tide comes in twice a day and the boats go out with it, past the marker and the long wall. '.repeat(
    6,
  )

/** The report of a page of these blocks, on the fixture's site with these site fields. */
async function measure(
  kids: Node[],
  over: Partial<MeasureInput> = {},
  site: Partial<SiteDocument> = {},
): Promise<Report> {
  const doc = structuredClone(project.loaded.doc!)
  Object.assign(doc, site)
  doc.pages.find(p => p.id === 'home')!.root = n('column', 'top', {}, kids)
  assert.deepEqual(
    validateSite(doc, project.registry).map(
      p => `${p.nodeId} ${p.path} ${p.message}`,
    ),
    [],
  )
  const r = await runMeasure({
    doc,
    registry: project.registry,
    data: project.loaded.data,
    revision: 0,
    browser,
    pages: ['home'],
    ...over,
  })
  assert.deepEqual(r.incomplete, [])
  assert.deepEqual(
    r.findings.filter(f => f.check === 'invalid').map(f => f.message),
    [],
  )
  return r
}
const of = (r: Report, check: string): Finding[] =>
  r.findings.filter(f => f.check === check)
const at = (r: Report, check: string) =>
  of(r, check).map(f => `${f.nodes.join()} ${f.width}`)
const WIDE = { widths: [1280], themes: ['light'] } as Partial<MeasureInput>
const PHONE = { widths: [390], themes: ['light'] } as Partial<MeasureInput>

test('text that wraps round a picture or runs in columns does not overlap; a block pulled over it does', async () => {
  const box = (float: boolean, pull = 0) => [
    n('box', 'fig', { width: { n: 600, unit: 'px' } }, [
      n('box', 'pic', {
        width: { n: 240, unit: 'px' },
        height: { n: 160, unit: 'px' },
        bg: '#336699',
        ...(float ? { float: 'end' } : {}),
        ...(pull ? { margin: [0, 0, pull, 0] } : {}),
      }),
      words('para', LONG),
    ]),
  ]
  assert.deepEqual(at(await measure(box(true), WIDE), 'overlap'), [])
  assert.deepEqual(at(await measure(box(false, -60), WIDE), 'overlap'), [
    'pic,para 1280',
  ])
  const columns = [
    n('box', 'cols', { textColumns: 2, width: { n: 700, unit: 'px' } }, [
      words('p1', LONG),
      words('p2', LONG),
      words('p3', LONG),
    ]),
  ]
  assert.deepEqual(at(await measure(columns, WIDE), 'overlap'), [])
})

test('contrast reads the fill of a table row', async () => {
  const table = (color: string) => [
    n('table', 'tb', { width: 'fill' }, [
      n('table-row', 'r1', { bg: '#111111' }, [
        n('table-cell', 'c1', {}, [words('x1', 'Departures', { color })]),
      ]),
    ]),
  ]
  assert.deepEqual(at(await measure(table('#ffffff'), WIDE), 'contrast'), [])
  assert.deepEqual(at(await measure(table('#222222'), WIDE), 'contrast'), [
    'x1 1280',
  ])
})

test('a site with one scheme is measured in that one; a scheme button, or a request for both, measures two', async () => {
  const faint = words('f', 'Faint words', { color: '#777777', bg: '#888888' })
  const button = n('button', 'sw', {}, undefined, {
    props: { label: 'Scheme' },
    on: [{ on: 'click', do: { scheme: 'toggle' } }],
  })
  const themes = async (
    dark: 'light' | 'dark' | 'auto',
    kids: Node[] = [],
    over: Partial<MeasureInput> = {},
  ) => {
    const r = await measure(
      [faint, ...kids],
      { widths: [1280], ...over },
      { look: { ...project.loaded.doc!.look, dark } },
    )
    assert.deepEqual(
      [...new Set(r.findings.map(f => f.theme))].filter(
        t => !r.measured.some(m => m.theme === t),
      ),
      [],
      'every finding is of a scheme that was measured',
    )
    return of(r, 'contrast')
      .filter(f => f.nodes[0] === 'f')
      .map(f => f.theme)
  }
  assert.deepEqual(await themes('light'), ['light'])
  assert.deepEqual(await themes('dark'), ['dark'])
  assert.deepEqual(await themes('auto'), ['light', 'dark'])
  assert.deepEqual(await themes('light', [button]), ['light', 'dark'])
  assert.deepEqual(await themes('light', [], { themes: ['light', 'dark'] }), [
    'light',
    'dark',
  ])
})

const scene = (
  id: string,
  view: [number, number],
  marks: object[],
  base = {},
) =>
  n(
    'shape',
    id,
    { width: 'fill', aspect: view[0] / view[1], ...base },
    undefined,
    {
      props: { geometry: { type: 'scene', view }, marks },
    },
  )

test("a drawing's label is found when it is drawn too small on a phone, or cut by the side of its view", async () => {
  const label = { label: 'Can you read this', at: [20, 60], size: 14 }
  const small = await measure([scene('dr', [1440, 400], [label])], {
    widths: [1280, 390],
    themes: ['light'],
  })
  assert.deepEqual(at(small, 'small-label'), ['dr 390'])
  assert.match(
    of(small, 'small-label')[0]!.message,
    /"Can you read this" at 3\.\d px/,
  )
  // drawn for the phone, it is read there
  assert.deepEqual(
    at(await measure([scene('dr', [360, 200], [label])], PHONE), 'small-label'),
    [],
  )
  const near = (x: number) =>
    scene(
      'dr',
      [880, 400],
      [{ label: 'start with the beginning', at: [x, 60], size: 30 }],
    )
  const cut = await measure([near(652)], WIDE)
  assert.deepEqual(at(cut, 'cut-label'), ['dr 1280'])
  assert.match(of(cut, 'cut-label')[0]!.message, /"start with the beginning"/)
  assert.deepEqual(at(await measure([near(40)], WIDE), 'cut-label'), [])
})

test('contrast of a label is judged by what is behind its letters, and names the label', async () => {
  const tick = (to: number) =>
    scene(
      'dr',
      [600, 200],
      [
        { rect: [0, 0, 600, 200], fill: '#101c40' },
        { label: 'Vega', at: [40, 100], size: 30, fill: '#ffffff' },
        { path: `M 73 60 L 73 ${to}`, stroke: { width: 3, color: '#ffffff' } },
      ],
    )
  assert.deepEqual(at(await measure([tick(79)], WIDE), 'contrast'), [])
  // a pale plate behind the letters themselves
  const pale = scene(
    'dr',
    [600, 200],
    [
      { rect: [0, 0, 600, 200], fill: '#101c40' },
      { rect: [40, 70, 40, 40], fill: '#f4f4f4' },
      { label: 'Vega', at: [40, 100], size: 30, fill: '#ffffff' },
    ],
  )
  const f = of(await measure([pale], WIDE), 'contrast')
  assert.deepEqual(
    f.map(x => x.nodes),
    [['dr']],
  )
  assert.match(f[0]!.message, /the text "Vega"/)
})

test('a layer whose words a clipping block cuts is found; one put away whole, one inside and one not clipped are not', async () => {
  const card = (left: number, clip = true, holds = true) => [
    n(
      'box',
      'cd',
      {
        width: { n: 400, unit: 'px' },
        height: { n: 200, unit: 'px' },
        ...(clip ? { overflow: 'clip' } : {}),
        ...(holds ? { position: 'relative' } : {}),
      },
      [
        n(
          'box',
          'ly',
          {
            position: 'absolute',
            inset: {
              top: { n: 20, unit: 'px' },
              left: { n: left, unit: 'px' },
            },
            width: { n: 200, unit: 'px' },
          },
          [words('lw', 'Quick view of the thing', { nowrap: true })],
        ),
      ],
    ),
  ]
  const seen = async (...a: Parameters<typeof card>) =>
    at(await measure(card(...a), WIDE), 'cut-layer')
  assert.deepEqual(await seen(300), ['lw 1280'])
  assert.deepEqual(await seen(20), [])
  assert.deepEqual(await seen(500), [])
  assert.deepEqual(await seen(300, false), [])
})

test('a block taken out of the flow overlaps the words it hides, and not the words it lies behind or shows through', async () => {
  const card = (panel: object, front: object = {}, inside: Node[] = []) => [
    n('box', 'cd', { position: 'relative', width: { n: 500, unit: 'px' } }, [
      n(
        'box',
        'pn',
        {
          position: 'absolute',
          inset: { top: { n: 0, unit: 'px' }, left: { n: 0, unit: 'px' } },
          width: { n: 90, unit: 'px' },
          height: { n: 90, unit: 'px' },
          ...panel,
        },
        inside,
      ),
      words('tx', 'Words that start under the panel', front),
    ]),
  ]
  const seen = async (...a: Parameters<typeof card>) =>
    at(await measure(card(...a), WIDE), 'overlap')
  assert.deepEqual(await seen({ bg: '#ffd100' }), ['pn,tx 1280'])
  assert.deepEqual(
    await seen({}, {}, [
      n('box', 'in', { bg: '#ffd100', height: { n: 90, unit: 'px' } }),
    ]),
    ['pn,tx 1280'],
  )
  assert.deepEqual(await seen({ bg: '#ffd100' }, { position: 'relative' }), [])
  assert.deepEqual(await seen({ bg: '#ffd100', opacity: 0.2 }), [])
  assert.deepEqual(await seen({}), [])
})

test('contrast reads the placeholder of an empty field', async () => {
  const form = (placeholder?: string) => [
    n('form', 'fm', {}, [
      n(
        'field',
        'fd',
        { bg: '#e2f0f0', ...(placeholder ? { placeholder } : {}) },
        undefined,
        {
          props: {
            name: 'email',
            label: 'Mail',
            placeholder: 'you@example.org',
          },
        },
      ),
      n('button', 'go', {}, undefined, { props: { label: 'Send' } }),
    ]),
  ]
  assert.deepEqual(at(await measure(form('#a9a9a9'), PHONE), 'contrast'), [
    'fd 390',
  ])
  assert.deepEqual(at(await measure(form('#333333'), PHONE), 'contrast'), [])
  // a field that takes no input is left out, as its value is
  const off = form('#a9a9a9')
  Object.assign(off[0]!.children![0]!.props!, { disabled: true })
  assert.deepEqual(at(await measure(off, PHONE), 'contrast'), [])
})

test('an accepted finding is reported with its reason, and the page is the same', async () => {
  const faint = (more: object) =>
    n('text', 'f', { color: '#6f6f6f', bg: '#eeeeee' }, undefined, {
      props: { level: 'p', runs: [{ text: 'Faint words' }] },
      ...more,
    })
  const f = of(
    await measure([faint({ accept: { contrast: 'Only a stamp.' } })], WIDE),
    'contrast',
  )
  assert.equal(f.length, 1)
  assert.equal(f[0]!.accepted, 'Only a stamp.')
})
