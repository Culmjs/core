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

test('a chart with a phone view is read on a phone, and one without is found', async () => {
  const chart = (phone?: object) =>
    n('shape', 'ch', { width: 'fill' }, undefined, {
      props: {
        label: 'Visitors',
        geometry: {
          type: 'chart',
          chart: 'line',
          view: [760, 280],
          labels: ['January', 'February', 'March'],
          series: [{ values: [4, 11, 7] }],
          ...phone,
        },
      },
    })
  const both = { widths: [1280, 390], themes: ['light' as const] }
  assert.deepEqual(at(await measure([chart()], both), 'small-label'), [
    'ch 390',
  ])
  const two = await measure([chart({ phone: { view: [360, 240] } })], both)
  assert.deepEqual(at(two, 'small-label'), [])
  assert.deepEqual(at(two, 'cut-label'), [])
})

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

const len = (n: number) => ({ n, unit: 'px' })
/** A block taken out of the flow, at this place in the nearest block that holds one. */
const over = (
  id: string,
  [left, top, width, height]: [number, number, number, number],
  base: object = {},
  kids: Node[] = [],
) =>
  n(
    'box',
    id,
    {
      position: 'absolute',
      inset: { top: len(top), left: len(left) },
      width: len(width),
      height: len(height),
      ...base,
    },
    kids,
  )
const holder = (...kids: Node[]) => [
  n('box', 'cd', { position: 'relative', width: len(500) }, kids),
]
const YELLOW = { bg: '#ffd100' }

test('a block over a control, a picture or a drawing is found: over a control when it takes the click, painted or not', async () => {
  const seen = async (...kids: Node[]) =>
    at(await measure(holder(...kids), WIDE), 'overlap')
  const field = n('field', 'fd', {}, undefined, {
    props: { name: 'email', label: 'Mail' },
  })
  const icon = n('button', 'bt', { size: 40 }, undefined, {
    props: { label: '', icon: 'star', tip: 'Keep' },
  })
  const button = n('button', 'bt', { padding: [30, 30, 30, 30] }, undefined, {
    props: { label: 'Go on' },
  })
  const all: [number, number, number, number] = [0, 0, 500, 300]
  const form = n('form', 'fm', {}, [
    field,
    n('button', 'go', {}, undefined, { props: { label: 'Send' } }),
  ])
  assert.deepEqual(await seen(form, over('cv', all, YELLOW)), ['fm,cv 1280'])
  assert.deepEqual(await seen(icon, over('cv', all, YELLOW)), ['bt,cv 1280'])
  // nothing is drawn, and the button cannot be pressed
  assert.deepEqual(await seen(button, over('cv', all)), ['bt,cv 1280'])
  // two fifths of it do nothing, though its middle can be pressed; a button there is one to press
  const wide = n('button', 'bt', { padding: [30, 200, 30, 200] }, undefined, {
    props: { label: 'Go on' },
  })
  assert.deepEqual(await seen(wide, over('cv', [0, 0, 190, 200], YELLOW)), [
    'bt,cv 1280',
  ])
  const send = n(
    'button',
    'cv',
    {
      position: 'absolute',
      inset: { top: len(0), left: len(0) },
      width: len(190),
      height: len(80),
    },
    undefined,
    { props: { label: 'Send' } },
  )
  assert.deepEqual(await seen(wide, send), [])
  // the click lands beside
  assert.deepEqual(await seen(button, over('cv', [0, 0, 12, 12], YELLOW)), [])

  const art = scene(
    'dr',
    [500, 300],
    [{ rect: [0, 0, 500, 300], fill: '#101c40' }],
  )
  assert.deepEqual(await seen(art, over('cv', all, YELLOW)), ['dr,cv 1280'])
  // a badge on a picture, and a veil that lets it through
  assert.deepEqual(await seen(art, over('cv', [10, 10, 90, 40], YELLOW)), [])
  assert.deepEqual(
    await seen(art, over('cv', all, { ...YELLOW, opacity: 0.6 })),
    [],
  )
})

test('a linked picture is a control first: a veil that takes its click is found, a button on it is not', async () => {
  const pic = (link: boolean) =>
    n('image', 'pic', { width: len(300), height: len(200) }, undefined, {
      props: {
        assetId: 'a.jpg',
        alt: 'The harbour',
        ...(link ? { link: { page: '/about' } } : {}),
      },
    })
  const seen = async (...kids: Node[]) =>
    at(await measure(holder(...kids), WIDE), 'overlap')
  const veil = over('sc', [0, 0, 300, 200], { bg: '#00000040' }, [
    words('cap', 'The harbour at dawn', { color: '#ffffff' }),
  ])
  assert.deepEqual(await seen(pic(true), veil), ['pic,sc 1280'])
  assert.deepEqual(await seen(pic(false), veil), [])
  const play = (base: object) =>
    n('button', 'sc', { position: 'absolute', ...base }, undefined, {
      props: { label: 'Play' },
    })
  const middle = { inset: { top: len(80), left: len(110) }, width: len(80) }
  assert.deepEqual(await seen(pic(true), play(middle)), [])
  assert.deepEqual(
    await seen(
      pic(true),
      play({
        inset: { top: len(0), left: len(0) },
        width: len(300),
        height: len(200),
      }),
    ),
    ['pic,sc 1280'],
  )
})

test('a text under 3:1 is named before one of the same block that may be accepted', async () => {
  const label = (y: number, size: number, fill: string) => ({
    label: `Label ${size}`,
    at: [20, y],
    size,
    fill,
  })
  const drawing = (...marks: object[]) => [
    n('box', 'w', { bg: '#ffffff' }, [
      {
        ...scene('dr', [400, 200], marks),
        accept: { contrast: 'Faint on purpose.' },
      } as Node,
    ]),
  ]
  const read = async (...marks: object[]) =>
    of(await measure(drawing(...marks), WIDE), 'contrast').map(f => [
      f.observed,
      f.accepted,
    ])
  const small = label(40, 14, '#929292')
  assert.deepEqual(await read(small), [[3.1, 'Faint on purpose.']])
  assert.deepEqual(await read(small, label(140, 40, '#b2b2b2')), [
    [2.1, undefined],
  ])
})

test('words under a solid gradient, or under a bar over their upper part, are found; under a glow they are not', async () => {
  const seen = async (rect: [number, number, number, number], base: object) =>
    at(
      await measure(
        holder(words('tx', 'Words under the block'), over('cv', rect, base)),
        WIDE,
      ),
      'overlap',
    )
  const gradient = (alpha: number) => ({
    gradient: {
      angle: 90,
      stops: [
        { color: 'brand', at: 0, alpha },
        { color: 'ink', at: 100, alpha },
      ],
    },
  })
  assert.deepEqual(await seen([0, 0, 500, 60], gradient(1)), ['tx,cv 1280'])
  assert.deepEqual(await seen([0, 0, 500, 60], gradient(0.2)), [])
  assert.deepEqual(await seen([0, 0, 500, 11], YELLOW), ['tx,cv 1280'])
  assert.deepEqual(await seen([0, 0, 500, 4], YELLOW), [])
})

test('the ring of words of a stamp is no small label; the ring round the words in its middle is not behind them', async () => {
  const stamp = (size: number, center = 'VMS-70') => [
    n('box', 'dk', { bg: '#14101c' }, [
      n('shape', 'st', { width: len(size), height: len(size) }, undefined, {
        props: {
          geometry: {
            type: 'stamp',
            text: 'WAX CIRCUIT DETROIT · HALF-SPEED 180G · ',
            center,
            rings: 2,
            teeth: 28,
            rotate: -8,
            view: [180, 180],
          },
          fill: '#ffe600',
          stroke: { width: 1.6, color: '#a98bff' },
        },
      }),
    ]),
  ]
  assert.deepEqual(at(await measure(stamp(90), WIDE), 'small-label'), [])
  // the box of these words ends on the ring in the usual sans fonts; the sans of Linux is wider, and longer words do cross the ring there
  for (const c of process.platform === 'linux'
    ? ['VMS70', 'VMS7I']
    : ['VMS-70', 'VMS 70', 'VMSI70'])
    assert.deepEqual(at(await measure(stamp(148, c), WIDE), 'contrast'), [], c)
})

test('a rail of layers cut at its end, and a word cropped by the window, are no cut layer', async () => {
  const cards = [0, 180, 360].map((x, i) =>
    over(`c${i}`, [x, 20, 160, 100], {}, [
      words(`w${i}`, 'Quick view of it', { nowrap: true }),
    ]),
  )
  const box = (kids: Node[], width: object) =>
    n(
      'box',
      'cd',
      { position: 'relative', overflow: 'clip', height: len(200), ...width },
      kids,
    )
  const cut = async (...kids: Node[]) =>
    at(await measure(kids, WIDE), 'cut-layer')
  assert.deepEqual(await cut(box(cards, { width: len(420) })), [])
  assert.deepEqual(await cut(box([cards[2]!], { width: len(420) })), [
    'w2 1280',
  ])
  const big = over('bg', [900, 20, 900, 100], {}, [
    words('bw', 'UNDERTOW', { size: 96, nowrap: true }),
  ])
  assert.deepEqual(await cut(box([big], { width: 'fill' })), [])
})

test('a picture far down the page, which waits to be fetched, is not empty, covered or cut, and the words on it are judged over it', async () => {
  // one dark pixel, served late
  const dark = Buffer.from(
    'R0lGODlhAQABAIAAABAQEAAAACwAAAAAAQABAAACAkQBADs=',
    'base64',
  )
  const pic = (id: string, base: object = {}) =>
    n('image', id, { width: len(480), height: len(300), ...base }, undefined, {
      props: {
        assetId: `${id}.gif`,
        alt: 'The harbour',
        width: 480,
        height: 300,
      },
    })
  const page = [
    ...[1, 2, 3].map(i =>
      n('box', `t${i}`, { height: len(1800), bg: '#eeeeee' }, [
        words(`w${i}`, 'A long way down'),
      ]),
    ),
    pic('p1'),
    ...holder(
      pic('p2'),
      over('cap', [20, 200, 300, 60], {}, [
        words('ct', 'The harbour at dawn', { color: '#ffffff' }),
        words('cd2', 'And at dusk', { color: '#222222' }),
      ]),
    ),
  ]
  const asked = new Set<string>()
  const r = await measure(page, {
    ...WIDE,
    assets: async path => {
      asked.add(path)
      await new Promise(ok => setTimeout(ok, 300))
      return dark
    },
  })
  assert.deepEqual(
    r.findings
      .filter(f => /p1|p2|cap|ct|cd/.test(f.nodes.join()))
      .map(f => `${f.check} ${f.nodes.join()}`),
    // dark words on the dark picture: it was there when the page was read
    ['contrast cd2'],
  )
  assert.equal(asked.size, 2)
})

test('the link past the header trips no check', async () => {
  const link = (id: string) =>
    n('button', id, {}, undefined, {
      props: { label: id, link: { page: '/about' } },
    })
  const header = (...kids: Node[]) => ({
    header: n('row', 'hd', { padding: [16, 16, 16, 16], gap: 16 }, kids),
  })
  const read = async (...kids: Node[]) =>
    (
      await measure(
        [words('w', 'The harbour')],
        { widths: [1280, 390] },
        header(...kids),
      )
    ).findings.map(f => `${f.check} ${f.nodes.join()} ${f.width}`)
  assert.deepEqual(
    (await read(link('one'), link('two'))).filter(f => !f.includes(' two ')),
    await read(link('one')),
  )
})
