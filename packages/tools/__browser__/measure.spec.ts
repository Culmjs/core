import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import type { Color, Data, Node, SiteDocument } from '@culmjs/core'
import { apply, memoryStore } from '@culmjs/core/ops'
import { walk } from '@culmjs/core/document'
import { copyFixture } from '../__tests__/fixtures.ts'
import { buildFiles, buildSite } from '../src/build/bundle.ts'
import { openProject, type Project } from '../src/folder/project.ts'
import { openBrowser, type Browser } from '../src/measure/browser.ts'
import { contrastOf } from '../src/measure/contrast.ts'
import {
  measureSince,
  runMeasure,
  type MeasureInput,
} from '../src/measure/run.ts'

let browser: Browser
let project: Project
let dir: string
let doc: SiteDocument
before(async () => {
  const o = await openBrowser()
  assert.ok(o.ok, o.ok ? '' : JSON.stringify(o.problems))
  browser = o.browser
  dir = await copyFixture('site-basic')
  project = await openProject(dir)
  doc = project.loaded.doc!
})
after(async () => {
  await browser?.close()
})

const data = (): Data => project.loaded.data
const input = (over: Partial<MeasureInput> = {}): MeasureInput => ({
  doc,
  registry: project.registry,
  data: data(),
  revision: 0,
  browser,
  assets: async p => readFile(join(dir, p)).catch(() => undefined),
  ...over,
})
const clone = (): SiteDocument => structuredClone(doc)
const find = (d: SiteDocument, id: string): Node => {
  let found: Node | undefined
  for (const r of [...d.pages.map(p => p.root), d.header, d.footer])
    walk(r, n => {
      if (n.id === id) found = n
    })
  assert.ok(found, id)
  return found
}

// first, before anything else of CUJ 3 is written
test('the fixture nowrap title raises overflow at 390', async () => {
  const r = await runMeasure(input({ pages: ['home'] }))
  const f = r.findings.find(x => x.check === 'overflow' && x.width === 390)
  assert.ok(f, JSON.stringify(r.findings.map(x => [x.check, x.width, x.nodes])))
  assert.equal(f.check, 'overflow')
  assert.equal(f.width, 390)
  assert.deepEqual(f.nodes, ['hero1.title'])
  assert.equal(typeof f.observed, 'number')
  assert.ok((f.observed as number) > 0)
  console.log('overflow observed px:', f.observed, '|', f.message)
  console.log('browser used:', r.browser)
  assert.equal(
    r.findings.some(x => x.check === 'overflow' && x.width !== 390),
    false,
    'only the phone overflows',
  )
})

test('a text of #777 on #888 raises contrast, with the ratio as observed', async () => {
  const d = clone()
  find(d, 'intro').style = {
    base: { size: 18, color: '#777777', bg: '#888888' },
  }
  const r = await runMeasure(input({ doc: d, pages: ['home'], widths: [1280] }))
  const fs = r.findings.filter(
    x => x.check === 'contrast' && x.nodes[0] === 'intro',
  )
  assert.ok(
    fs.length >= 1,
    JSON.stringify(r.findings.map(x => [x.check, x.nodes])),
  )
  for (const f of fs) {
    assert.equal(f.class, 2)
    assert.equal(typeof f.observed, 'number')
    // 777777 on 888888 is 1.2:1 (WCAG), cut to one decimal
    assert.equal(f.observed, 1.2)
    assert.equal(f.expected, 'at least 4.5:1')
  }
  assert.deepEqual(fs.map(f => f.theme).sort(), ['dark', 'light'])
  assert.equal(
    r.findings.some(x => x.check === 'contrast' && x.nodes[0] === 'hero1.lead'),
    false,
  )
})

test('contrast leaves out a component whose top block an override or a look hides on the phone, and reports it where it shows', async () => {
  const dim = { base: { size: 18, color: '#777777', bg: '#888888' } } as const
  const hide = { phone: true } as const
  for (const [use, variants] of [
    [{ overrides: { t: { hide } } }, []],
    [{ set: { look: 'b' } }, [{ when: { look: 'b' }, patch: { t: { hide } } }]],
    [{}, []],
  ] as [Partial<Node>, SiteDocument['components'][number]['variants']][]) {
    const d = clone()
    const top: Node = {
      id: 't',
      kind: 'text',
      name: 't',
      slot: {},
      props: { level: 'p', runs: [{ text: 'Dim words' }] },
      style: dim,
    }
    d.components = [
      ...d.components,
      {
        id: 'dim',
        name: 'Dim',
        root: top,
        props: [
          { key: 'look', label: 'L', type: 'choice', options: ['a', 'b'] },
        ],
        variants,
      },
    ]
    const root = d.pages[0]!.root
    root.children = [
      ...(root.children ?? []),
      {
        id: 'dimuse',
        kind: 'instance',
        name: 'dimuse',
        slot: {},
        component: 'dim',
        ...use,
      },
    ]
    const r = await runMeasure(
      input({ doc: d, pages: ['home'], widths: [390, 1280] }),
    )
    const at = new Set(
      r.findings
        .filter(x => x.check === 'contrast' && x.nodes[0] === 'dimuse')
        .map(x => x.width),
    )
    assert.deepEqual(
      [...at].sort(),
      Object.keys(use).length ? [1280] : [1280, 390],
      JSON.stringify(use),
    )
  }
})

test('a fixed-dark site with a scheme toggle is measured light too, and one without is not', async () => {
  const seen = async (toggle: boolean) => {
    const d = clone()
    d.look.dark = 'dark'
    if (toggle)
      d.pages
        .find(p => p.id === 'home')!
        .root.children!.push({
          id: 'sw',
          name: 'sw',
          kind: 'button',
          slot: {},
          props: { label: 'Scheme' },
          on: [{ on: 'click', do: { scheme: 'toggle' } }],
        })
    const classes: string[] = []
    const spy: Browser = {
      ...browser,
      newPage: async () => {
        const page = await browser.newPage()
        const set = page.setScheme.bind(page)
        page.setScheme = async v => {
          await set(v)
          classes.push(
            `${v}:${await page.evaluate<string>(`(document.querySelector('.s-site')?.className.match(/s-scheme-\\w+/)||[''])[0]`)}`,
          )
        }
        return page
      },
    }
    await runMeasure(
      input({ doc: d, browser: spy, pages: ['home'], widths: [1280] }),
    )
    return [...new Set(classes)].sort()
  }
  assert.deepEqual(await seen(true), [
    'dark:s-scheme-dark',
    'light:s-scheme-light',
  ])
  assert.deepEqual(await seen(false), ['dark:s-scheme-dark'])
})

test('a fixed-dark site measured light presses its Light button, as the tools script would', async () => {
  const d = clone()
  d.look.dark = 'dark'
  const button = (v: 'light' | 'dark' | 'toggle'): Node => ({
    id: v,
    name: v,
    kind: 'button',
    slot: {},
    props: { label: v },
    on: [{ on: 'click', do: { scheme: v } }],
  })
  d.pages
    .find(p => p.id === 'home')!
    .root.children!.push(button('light'), button('dark'), {
      ...button('toggle'),
      id: 'tg',
      name: 'tg',
    })
  const pressed: string[] = []
  const spy: Browser = {
    ...browser,
    newPage: async () => {
      const page = await browser.newPage()
      const set = page.setScheme.bind(page)
      page.setScheme = async v => {
        await set(v)
        pressed.push(
          `${v}:${await page.evaluate<string>(`[...document.querySelectorAll('[data-s-on*=":scheme:"]')].map(e=>e.getAttribute('aria-pressed')).join()`)}`,
        )
      }
      return page
    },
  }
  await runMeasure(
    input({ doc: d, browser: spy, pages: ['home'], widths: [1280] }),
  )
  assert.deepEqual([...new Set(pressed)].sort(), [
    'dark:false,true,',
    'light:true,false,',
  ])
})

test('two runs of one revision give equal finding keys and equal build identities', async () => {
  const files = await buildFiles(project, doc, data())
  const a = await runMeasure(input({ files }))
  const b = await runMeasure(input({ files }))
  assert.ok(a.findings.length > 0)
  assert.deepEqual(
    a.findings.map(f => f.key),
    b.findings.map(f => f.key),
  )
  assert.equal(a.build, b.build)
  assert.match(a.build, /^[0-9a-f]{64}$/)
  assert.deepEqual(a.measured, b.measured)
  assert.equal(a.measured.length, 3 * 3 * 2) // three pages, three widths, two themes
})

test('an image by an outside address is listed in blocked and no request leaves the bundle', async () => {
  let hits = 0
  const server: Server = createServer((_, res) => {
    hits++
    res.end('x')
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  try {
    // the site policy refuses an image from any other http: address before the driver sees the request, so the site declares this one
    const origin = `http://localhost:${(server.address() as { port: number }).port}`
    const outside = `${origin}/pic.png`
    const d = clone()
    d.origins = { img: [origin] }
    const home = d.pages.find(p => p.id === 'home')!.root
    home.children = [
      ...home.children!,
      {
        id: 'far',
        kind: 'image',
        name: 'Far',
        slot: {},
        props: { src: outside, alt: 'far' },
      },
    ]
    const r = await runMeasure(
      input({ doc: d, pages: ['home'], widths: [1280], themes: ['light'] }),
    )
    assert.deepEqual(r.blocked, [outside])
    assert.equal(hits, 0)
    assert.ok(
      r.findings.every(f => f.assets === false),
      'the finding says the assets did not all load',
    )
  } finally {
    server.close()
  }
})

test('a page that fails to load is incomplete and the other pages are still measured', async () => {
  const flaky: Browser = {
    ...browser,
    newPage: async () => {
      const page = await browser.newPage()
      return {
        ...page,
        goto: (url, ms) =>
          url.endsWith('/about')
            ? Promise.resolve({ ok: false, problem: 'net::ERR_FAILED' })
            : page.goto(url, ms),
      }
    },
  }
  const r = await runMeasure(
    input({ browser: flaky, widths: [390], themes: ['light'] }),
  )
  assert.deepEqual(
    r.incomplete.map(i => [i.page, i.problem.code]),
    [['about', 'MEASUREMENT_INCOMPLETE']],
  )
  assert.match(r.incomplete[0]!.problem.message, /ERR_FAILED/)
  assert.deepEqual([...new Set(r.measured.map(m => m.page))].sort(), [
    'home',
    'menu',
  ])
})

test('classes [3] returns class 3 findings; the default returns classes 1 and 2', async () => {
  const three = await runMeasure(input({ classes: [3] }))
  const dflt = await runMeasure(input())
  assert.ok(three.findings.length > 0, 'the fixture has class 3 findings')
  assert.ok(three.findings.every(f => f.class === 3))
  assert.ok(dflt.findings.length > 0)
  assert.ok(dflt.findings.every(f => f.class === 1 || f.class === 2))
})

test('a site with an rtl language is measured in both directions', async () => {
  const d = clone()
  d.languages = [{ code: 'en' }, { code: 'ar', dir: 'rtl' }]
  const r = await runMeasure(input({ doc: d, pages: ['about'], widths: [390] }))
  assert.deepEqual([...new Set(r.measured.map(m => m.dir))].sort(), [
    'ltr',
    'rtl',
  ])
  assert.equal(r.measured.length, 1 * 1 * 2 * 2)
  const only = await runMeasure(
    input({ doc: d, pages: ['about'], widths: [390], directions: ['rtl'] }),
  )
  assert.deepEqual([...new Set(only.measured.map(m => m.dir))], ['rtl'])
})

test('measureSince after the repair batch marks the overflow fixed and lists nothing added', async () => {
  const store = memoryStore({ site: doc })
  const done = await apply(store, project.registry, {
    site: 'site',
    baseRevision: 0,
    key: 'repair-1',
    ops: [
      {
        op: 'setStyle',
        tree: { page: 'home' },
        id: 'hero1.title',
        layer: 'phone',
        decl: { nowrap: false, size: 28 },
      },
    ],
  })
  assert.ok(done.ok, JSON.stringify(done))
  const r = await measureSince({
    store,
    site: 'site',
    since: 0,
    registry: project.registry,
    data: data(),
    pages: ['home'],
    browser,
  })
  assert.ok(r.ok, JSON.stringify(r))
  assert.equal(r.report.revision, 1)
  const was = r.comparison.was.find(w => w.finding.check === 'overflow')
  assert.ok(was, 'the earlier run had the overflow')
  assert.deepEqual(was.finding.nodes, ['hero1.title'])
  assert.equal(was.status, 'fixed')
  assert.deepEqual(r.comparison.added, [])
  assert.equal(
    r.report.findings.some(f => f.check === 'overflow'),
    false,
  )
})

test('every declared state is listed in skipped', async () => {
  const d = clone()
  find(d, 'intro').state = [
    { name: 'tab', values: ['first', 'second'], initial: 'first' },
    { name: 'open', values: 'on-off', initial: 'off' },
  ]
  const r = await runMeasure(
    input({ doc: d, pages: ['home'], widths: [1280], themes: ['light'] }),
  )
  assert.deepEqual([...r.skipped].sort(), ['state:open=on', 'state:tab=second'])
})

// carried from the old engine's browser.test.ts
test('text over a gradient is sampled from pixels', async () => {
  const d = clone()
  find(d, 'intro').style = {
    base: {
      size: 18,
      color: '#808080',
      gradient: {
        angle: 90,
        stops: [
          { color: '#7a7a7a', at: 0 },
          { color: '#868686', at: 100 },
        ],
      },
    },
  }
  const r = await runMeasure(
    input({ doc: d, pages: ['home'], widths: [1280], themes: ['light'] }),
  )
  const f = r.findings.find(
    x => x.check === 'contrast' && x.nodes[0] === 'intro',
  )
  assert.ok(f, JSON.stringify(r.findings.map(x => [x.check, x.nodes])))
  assert.match(f.message, /sampled over a picture or gradient/)
  assert.ok((f.observed as number) < 1.5)
})

test('a 600 px wide block is measured past the phone edge', async () => {
  const d = clone()
  find(d, 'intro').style = { base: { size: 18, width: { n: 600, unit: 'px' } } }
  const r = await runMeasure(
    input({ doc: d, pages: ['home'], widths: [390], themes: ['light'] }),
  )
  const f = r.findings.find(x => x.nodes[0] === 'intro' && x.width === 390)
  assert.ok(f, JSON.stringify(r.findings.map(x => [x.check, x.nodes, x.width])))
  assert.equal(f.class, 2)
})

const textNode = (id: string, level: string, text: string): Node =>
  ({
    id,
    kind: 'text',
    name: id,
    slot: {},
    props: { level, runs: [{ text }] },
  }) as Node

test('a long code block at 390px is not off-screen: it scrolls inside itself', async () => {
  const d = clone()
  const home = d.pages.find(p => p.id === 'home')!.root
  home.children = [
    ...home.children!,
    textNode('longcode', 'code', 'x'.repeat(200)),
  ]
  const r = await runMeasure(
    input({ doc: d, pages: ['home'], widths: [390], themes: ['light'] }),
  )
  assert.deepEqual(
    r.findings.filter(f => f.check === 'off-screen'),
    [],
  )
})

test('a non-scrolling paragraph whose nowrap text spills past 390px is still off-screen', async () => {
  const d = clone()
  const home = d.pages.find(p => p.id === 'home')!.root
  home.children = [
    ...home.children!,
    {
      ...textNode('longword', 'p', 'x'.repeat(200)),
      style: { base: { nowrap: true } },
    } as Node,
  ]
  const r = await runMeasure(
    input({ doc: d, pages: ['home'], widths: [390], themes: ['light'] }),
  )
  assert.ok(
    r.findings.some(
      f => f.check === 'off-screen' && f.nodes.includes('longword'),
    ),
    JSON.stringify(r.findings.map(x => [x.check, x.nodes])),
  )
})

test('the page of a list reports node ids without the repeat suffix', async () => {
  const r = await runMeasure(input({ pages: ['menu'], classes: [1, 2, 3] }))
  assert.ok(r.measured.length > 0)
  assert.ok(r.findings.every(f => f.nodes.every(n => !n.includes('~'))))
})

test('an overflow in the header is found, with the header node id', async () => {
  const d = clone()
  d.header.children = [
    {
      id: 'hbox',
      kind: 'column',
      name: 'Header box',
      slot: {},
      style: { base: { overflow: 'clip', padding: 16 } },
      children: [
        {
          id: 'hrow',
          kind: 'row',
          name: 'Header row',
          slot: {},
          children: [
            {
              id: 'htitle',
              kind: 'text',
              name: 'Header title',
              slot: {},
              style: { base: { width: 'fit', size: 64, nowrap: true } },
              props: {
                level: 'h2',
                runs: [{ text: 'Fresh sourdough baked every morning here' }],
              },
            },
          ],
        },
      ],
    },
  ]
  const r = await runMeasure(
    input({ doc: d, pages: ['about'], widths: [390], themes: ['light'] }),
  )
  const f = r.findings.find(
    x => x.check === 'overflow' && x.nodes[0] === 'htitle',
  )
  assert.ok(f, JSON.stringify(r.findings.map(x => [x.check, x.nodes])))
  assert.equal(f.width, 390)
})

test('the build identity of a run is the one of culm build for the same project, with an unused family and an orphan font file in fonts/', async () => {
  await mkdir(join(dir, 'fonts/unused'), { recursive: true })
  await writeFile(join(dir, 'fonts/unused/400.woff2'), 'x')
  await writeFile(join(dir, 'fonts/.lock-unused'), '1')
  const built = await buildSite(await openProject(dir), join(dir, 'dist-id'))
  assert.ok(built.ok, JSON.stringify(built))
  const r = await runMeasure(
    input({
      pages: ['about'],
      widths: [390],
      themes: ['light'],
      files: await buildFiles(project, doc, data()),
    }),
  )
  assert.equal(r.build, built.manifest.build)
})

test('a width outside the profile is reported, and the others are measured', async () => {
  const r = await runMeasure(
    input({ pages: ['about'], widths: [390, 1000], themes: ['light'] }),
  )
  assert.deepEqual(
    r.incomplete.map(i => [i.page, i.width, i.problem.code]),
    [['about', 1000, 'MEASUREMENT_INCOMPLETE']],
  )
  assert.match(r.incomplete[0]!.problem.message, /1000 is not in the profile/)
  assert.deepEqual(
    r.measured.map(m => m.width),
    [390],
  )
})

test('a state declared inside a component definition is listed in skipped', async () => {
  const d = clone()
  const c = d.components[0]!
  c.root.state = [{ name: 'flap', values: ['a', 'b'], initial: 'a' }]
  const r = await runMeasure(
    input({ doc: d, pages: ['home'], widths: [1280], themes: ['light'] }),
  )
  assert.deepEqual(r.skipped, ['state:flap=b'])
})

test('a split-word load fade gives the same findings on every run and no contrast finding', async () => {
  const d = clone()
  const n = find(d, 'intro')
  n.style = { base: { size: 18, color: '#111111', bg: '#ffffff' } }
  n.motion = {
    trigger: 'load',
    steps: [
      {
        target: 'words',
        from: { opacity: 0, yPx: 18 },
        to: { opacity: 1, yPx: 0 },
        durationMs: 5000,
        staggerMs: 80,
      },
    ],
  }
  const keys: string[][] = []
  for (let k = 0; k < 3; k++) {
    const r = await runMeasure(
      input({ doc: d, pages: ['home'], widths: [1280] }),
    )
    // a run that measured nothing would have no contrast finding, and the same findings as the next
    assert.deepEqual(r.incomplete, [])
    assert.deepEqual(
      r.measured.map(m => m.theme),
      ['light', 'dark'],
    )
    assert.equal(
      r.findings.some(x => x.check === 'contrast' && x.nodes[0] === 'intro'),
      false,
      JSON.stringify(r.findings.map(x => [x.check, x.nodes])),
    )
    keys.push(r.findings.map(f => f.key))
  }
  assert.deepEqual(keys[1], keys[0])
  assert.deepEqual(keys[2], keys[0])
})

test("a stamp's ring text is measured against what is behind its glyphs, not its rings", async () => {
  const d = clone()
  const px = (n: number) => ({ n, unit: 'px' as const })
  const stamp = (
    id: string,
    bg?: 'ink' | 'brand' | '#ffffff',
    color?: string,
  ): Node => ({
    id: `${id}box`,
    name: `${id} box`,
    kind: 'column',
    slot: {},
    style: { base: { padding: 24, ...(bg ? { bg } : {}) } },
    children: [
      {
        kind: 'shape',
        id,
        name: id,
        slot: {},
        props: {
          geometry: {
            type: 'stamp',
            text: 'MERIDIAN · QUARTERLY · NO 14 ·',
            teeth: 24,
          },
          ...(color ? { stroke: { color, width: 1 } } : {}),
        },
        style: { base: { width: px(320), height: px(320) } },
      },
    ],
  })
  d.pages
    .find(p => p.id === 'home')!
    .root.children!.push(
      stamp('sealplain'),
      stamp('sealgrey', '#ffffff', '#777777'),
      stamp('sealink', 'ink', 'ink'),
      stamp('sealbrand', 'brand'),
    )
  const r = await runMeasure(input({ doc: d, pages: ['home'], widths: [1280] }))
  assert.equal(r.measured.length, 2, JSON.stringify(r.findings))
  const seen = (id: string) =>
    r.findings
      .filter(x => x.check === 'contrast' && x.nodes[0] === id)
      .map(x => [x.theme, x.observed])
      .sort()
  const both = (n: number) => [
    ['dark', n],
    ['light', n],
  ]
  assert.deepEqual(
    {
      plain: seen('sealplain'),
      grey: seen('sealgrey'),
      ink: seen('sealink'),
      brand: seen('sealbrand'),
    },
    // 777777 on ffffff is 4.48:1 (WCAG), cut to one decimal
    { plain: [], grey: both(4.4), ink: both(1), brand: both(1) },
  )
})

test('a haloed label on a diagonal edge has no contrast finding', async () => {
  const d = clone()
  const diagram = (id: string, row: number, label: string): Node => ({
    kind: 'shape',
    id,
    name: id,
    slot: {},
    props: {
      geometry: {
        type: 'diagram',
        nodes: [
          { id: 'a', label: 'Intake', col: 0, row: 0 },
          { id: 'b', label: 'Ledger', col: 1, row },
        ],
        edges: [['a', 'b', label]],
      },
    },
    style: { base: { width: { n: 1100, unit: 'px' } } },
  })
  // a 12-character label once ran under the node boxes; the edge crosses the short one where the check samples
  d.pages
    .find(p => p.id === 'home')!
    .root.children!.push(
      diagram('flowlong', 2, 'posts ledger'),
      diagram('flowshort', 1, 'settles'),
    )
  const r = await runMeasure(input({ doc: d, pages: ['home'], widths: [1280] }))
  assert.equal(r.measured.length, 2, JSON.stringify(r.findings))
  assert.deepEqual(
    r.findings
      .filter(x => x.check === 'contrast' && x.nodes[0]!.startsWith('flow'))
      .map(x => [x.nodes[0], x.theme, x.observed]),
    [],
  )
})

test('a haloed label in a half-transparent diagram is measured as drawn, not against its halo', async () => {
  const at = async (opacity: number) => {
    const d = clone()
    // dark: a near-black halo and near-white glyphs, at half opacity on a white box, show near-white on grey
    d.pages
      .find(p => p.id === 'home')!
      .root.children!.push({
        kind: 'column',
        id: 'fadebox',
        name: 'fadebox',
        slot: {},
        style: { base: { bg: '#ffffff', padding: 24 } },
        children: [
          {
            kind: 'shape',
            id: 'fade',
            name: 'fade',
            slot: {},
            props: {
              opacity,
              geometry: {
                type: 'diagram',
                nodes: [
                  { id: 'a', label: ' ', col: 0, row: 0 },
                  { id: 'b', label: ' ', col: 1, row: 0 },
                ],
                edges: [['a', 'b', 'settles']],
              },
            },
            style: { base: { width: { n: 600, unit: 'px' } } },
          },
        ],
      } as Node)
    const r = await runMeasure(
      input({ doc: d, pages: ['home'], widths: [1280] }),
    )
    assert.equal(r.measured.length, 2, JSON.stringify(r.findings))
    return r.findings
      .filter(x => x.check === 'contrast' && x.nodes[0] === 'fade')
      .map(x => x.theme)
      .sort()
  }
  assert.deepEqual(await at(0.5), ['dark', 'light'])
  // at 0.9 the halo still shows dark under light glyphs: the check composites it over the box, and finds nothing
  assert.deepEqual(await at(0.9), [])
})

test('a haloed label over a node in the same half-transparent diagram takes the opacity once', async () => {
  const d = clone()
  // the edge a→c crosses the middle node, black (ink) in the light theme; the label's sampled backdrop is that node, already at the diagram's opacity
  d.pages
    .find(p => p.id === 'home')!
    .root.children!.push({
      kind: 'column',
      id: 'overbox',
      name: 'overbox',
      slot: {},
      style: { base: { bg: '#ffffff', padding: 24 } },
      children: [
        {
          kind: 'shape',
          id: 'over',
          name: 'over',
          slot: {},
          props: {
            opacity: 0.5,
            geometry: {
              type: 'diagram',
              nodes: [
                { id: 'a', label: ' ', col: 0, row: 0 },
                { id: 'b', label: ' ', col: 1, row: 0, fill: 'ink' },
                { id: 'c', label: ' ', col: 2, row: 0 },
              ],
              edges: [['a', 'c', 'settles']],
            },
          },
          style: { base: { width: { n: 600, unit: 'px' } } },
        },
      ],
    } as Node)
  const r = await runMeasure(input({ doc: d, pages: ['home'], widths: [1280] }))
  assert.equal(r.measured.length, 2, JSON.stringify(r.findings))
  // light: #111111 glyphs at half over the white box show #888888 on the white halo, 3.54:1; laying the opacity again over the node (already #888888) read 4.9:1 and passed.
  // dark: #ecebf0 glyphs and the #16151b halo at half over the white box, 3.16:1
  assert.deepEqual(
    r.findings
      .filter(x => x.check === 'contrast' && x.nodes[0] === 'over')
      .map(x => [x.theme, x.observed])
      .sort(),
    [
      ['dark', 3.1],
      ['light', 3.5],
    ],
  )
})

/** The contrast of each `data-id` text of a page that is only `body` (on white, 800 px wide), as `contrastOf` reads it in the light scheme. */
const contrastIn = async (body: string) => {
  const page = await browser.newPage()
  try {
    await page.answer(async () => ({
      type: 'text/html',
      body: `<!doctype html><body style="margin:0;background:#fff"><style>text{font:12px sans-serif;fill:#111;stroke:#fff;stroke-width:4px;paint-order:stroke}</style>${body}`,
    }))
    await page.setViewport(800, 600)
    await page.goto('https://site.culm.invalid/', 5000)
    const { contrast: raw } = await contrastOf(page, 'light', 800)
    return Object.fromEntries(
      raw.map(r => [r.id, Math.round(r.ratio * 10) / 10]),
    )
  } finally {
    await page.close()
  }
}

test('a haloed label in one translucent group is sampled over another group it sits on, which stays visible', async () => {
  // the upper label lies over the lower diagram's black node (0.9 over white, #1a1a1a): glyphs 0.5 over it are #161616, the halo #8d8d8d, 5.5:1.
  // hiding both groups put the label on white instead: 3.5:1, a false finding
  const r = await contrastIn(
    '<div style="position:absolute;left:0;top:0;opacity:0.9"><svg width=400 height=200><rect x=200 y=0 width=200 height=200 fill="#000"/><text data-id=low x=20 y=100>lower</text></svg></div>' +
      '<div style="position:absolute;left:220px;top:0;opacity:0.5"><svg width=200 height=200><text data-id=up x=20 y=100>upper</text></svg></div>',
  )
  // ±0.2, in whole tenths so the edges pass: Chrome builds round antialiased pixels differently (5.4 on CI, 5.5 locally); the bug read 3.5
  assert.ok(Math.abs(Math.round(r.up * 10) - 55) <= 2, JSON.stringify(r))
})

test('a haloed label in a translucent group inside another keeps the outer group background between them', async () => {
  // a diagram at 0.75 in a black box at 0.75, on white: glyphs #111111 show #4a4a4a, the white halo #cfcfcf, 5.7:1.
  // with only the outer box hidden and both opacities multiplied, the box's black was lost: 4.4:1, a false finding
  const r = await contrastIn(
    '<div style="background:#000;opacity:0.75;padding:20px"><svg width=200 height=100 style="opacity:0.75;display:block"><text data-id=nest x=20 y=50>nested</text></svg></div>',
  )
  assert.ok(Math.abs(Math.round(r.nest * 10) - 57) <= 2, JSON.stringify(r)) // the bug read 4.4
})

test('contrast leaves out the text of a block marked data-culm-skip (another row of the one render --id names), and keeps a row by its template id', async () => {
  const rows = (skip: string) =>
    contrastIn(
      `<p data-id="t~0" style="color:#111">good</p><p data-id="t~1"${skip} style="color:#eee">faint</p>`,
    )
  // a report reads every row, by the template's id, and keeps the worst
  assert.deepEqual(Object.keys(await rows('')), ['t'])
  assert.ok((await rows('')).t! < 2)
  assert.ok((await rows(' data-culm-skip')).t! > 15)
})

test('contrast leaves out the label of a field whose control is disabled, as it leaves out the control, and keeps the label of an enabled one', async () => {
  const faint = 'style="color:#eee;display:block"'
  const r = await contrastIn(
    `<label data-id=on ${faint}>Enabled <input></label>` +
      `<label data-id=off ${faint}>Disabled <input disabled></label>` +
      `<label data-id=tick ${faint}><input type=checkbox disabled>Ticked</label>` +
      `<fieldset><legend data-id=group ${faint}>Group</legend><label data-id=opt ${faint}><input type=radio disabled>One</label></fieldset>` +
      `<fieldset><legend data-id=live ${faint}>Live</legend><label data-id=liveopt ${faint}><input type=radio>Two</label></fieldset>` +
      `<label for=far data-id=far ${faint}>Far</label><input id=far disabled>`,
  )
  // the enabled field's label is measured: pale on white; nothing else is
  assert.deepEqual(
    Object.keys(r).sort(),
    ['live', 'liveopt', 'on'],
    JSON.stringify(r),
  )
  assert.ok(r.on! < 2 && r.live! < 2 && r.liveopt! < 2, JSON.stringify(r))
})

test('contrast leaves out a disabled text, a disabled block with everything in it and a disabled button, and keeps the same ones enabled', async () => {
  const faint = { base: { color: '#eeeeee' } }
  const pale = (id: string, props: object = {}) => ({
    id,
    kind: 'text',
    name: id,
    slot: {},
    props: { runs: [{ text: 'Faint words' }], ...props },
    style: faint,
  })
  const run = async (props: object) => {
    const d = clone()
    d.pages[0]!.root.children!.push(
      pale('xt', props) as never,
      {
        id: 'xg',
        kind: 'row',
        name: 'g',
        slot: {},
        props,
        children: [
          {
            id: 'xi',
            kind: 'box',
            name: 'i',
            slot: {},
            children: [pale('xw')],
          },
        ],
      } as never,
      {
        id: 'xb',
        kind: 'button',
        name: 'b',
        slot: {},
        props: { label: 'Faint', ...props },
        style: { base: { color: '#eeeeee', bg: '#ffffff' } },
      } as never,
    )
    const r = await runMeasure(
      input({ doc: d, pages: ['home'], widths: [1280], themes: ['light'] }),
    )
    return r.findings
      .filter(x => x.check === 'contrast' && /^x/.test(x.nodes[0]!))
      .map(x => x.nodes[0])
      .sort()
  }
  assert.deepEqual(await run({}), ['xb', 'xt', 'xw'])
  assert.deepEqual(await run({ disabled: true }), [])
})

test('contrast reads a colour written as color-mix in oklab, as an alpha or a mix of site colours computes, in the text and in the background', async () => {
  // Chrome computes these as oklab(); read as nothing, the first was judged on the white page under it (1.2:1) and the second not judged at all
  const r = await contrastIn(
    '<p data-id=bg style="color:#eee;background:color-mix(in oklab,#000 100%,transparent)">on black</p>' +
      '<p data-id=fg style="color:color-mix(in oklab,#000 100%,transparent)">black</p>' +
      '<p data-id=half style="color:color-mix(in oklab,#000 50%,transparent)">half</p>',
  )
  assert.ok(r.bg! >= 17.5 && r.bg! <= 18.5, JSON.stringify(r)) // #eee on black
  assert.ok(r.fg! >= 20.5, JSON.stringify(r))
  // black at half strength over white is #808080: 3.9:1
  assert.ok(r.half! >= 3.8 && r.half! <= 4.1, JSON.stringify(r))
})

/** A text whose letters are a gradient clipped to them, as a textFill paints it: `fill` is the gradient, `around` the style of a box that holds it. */
const clipped = (id: string, fill: string, around = '') =>
  `<div style="${around}"><p data-id=${id} style="margin:0;font-size:24px;color:transparent;-webkit-text-fill-color:transparent;background-image:${fill};-webkit-background-clip:text;background-clip:text">gradient</p></div>`

test('contrast reads a gradient text fill by its stops, the lowest of them, over a flat backdrop', async () => {
  const r = await contrastIn(
    clipped('dark', 'linear-gradient(90deg,#111,#222)') +
      // #ddd on white is 1.4:1: the pale end is what is read, not the dark one
      clipped('pale', 'linear-gradient(90deg,#000,#ddd)') +
      // black at half strength over white is #808080: 3.9:1 (with the other stop black)
      clipped('half', 'linear-gradient(90deg,#000,rgba(0,0,0,.5))') +
      // three stops: the middle one, #777, is the lowest on white (4.5:1)
      clipped('three', 'linear-gradient(90deg,#111,#777,#111)') +
      // on black, the dimmer stop #888 is 5.9:1
      clipped('onblack', 'linear-gradient(90deg,#fff,#888)', 'background:#000'),
  )
  assert.ok(r.dark! >= 15 && r.dark! <= 17, JSON.stringify(r)) // read as 1:1 before
  assert.ok(r.pale! >= 1.3 && r.pale! <= 1.5, JSON.stringify(r))
  assert.ok(r.half! >= 3.8 && r.half! <= 4.1, JSON.stringify(r))
  assert.ok(r.three! >= 4.4 && r.three! <= 4.6, JSON.stringify(r))
  assert.ok(r.onblack! >= 5.7 && r.onblack! <= 6.1, JSON.stringify(r))
})

test('contrast reads the stops of a gradient text fill over a picture or gradient too, with its own gradient left out of the backdrop', async () => {
  // the box behind is a gradient (sampled from pixels): white letters on black are 21:1, not the 1:1 of the letters' own gradient sampled as the backdrop
  const r = await contrastIn(
    clipped(
      'over',
      'linear-gradient(90deg,#fff,#fff)',
      'background-image:linear-gradient(#000,#000)',
    ),
  )
  assert.ok(r.over! >= 20, JSON.stringify(r))
})

test('contrast hides the gradient of the element that paints it when the letters sit in a run inside it, over a gradient', async () => {
  const r = await contrastIn(
    clipped(
      'run',
      'linear-gradient(90deg,#fff,#fff)',
      'background-image:linear-gradient(#000,#000)',
    ).replace('>gradient<', '><span>gradient</span><'),
  )
  assert.ok(r.run! >= 20, JSON.stringify(r))
})

test('contrast reads 1:1 where a gradient text fill passes through the colour behind it, over a flat backdrop and a sampled one', async () => {
  const ends = 'linear-gradient(90deg,#000,#fff)'
  const r = await contrastIn(
    clipped('flat', ends, 'background:#808080') +
      clipped(
        'picture',
        ends,
        'background-image:linear-gradient(#808080,#808080)',
      ) +
      // both ends on one side of the backdrop: the nearer one is what is read
      clipped('above', 'linear-gradient(90deg,#fff,#ccc)', 'background:#333') +
      // a translucent end is judged as it looks over the backdrop: black at a fifth over #808080 is darker still than it
      clipped(
        'alpha',
        'linear-gradient(90deg,rgba(0,0,0,.2),#fff)',
        'background:#808080',
      ),
  )
  assert.equal(r.flat, 1, JSON.stringify(r)) // the ends alone read 3.95
  assert.equal(r.picture, 1, JSON.stringify(r))
  assert.equal(r.alpha, 1, JSON.stringify(r))
  assert.ok(r.above! > 7.5, JSON.stringify(r))
})

test('contrast samples each text of a page taller than one picture at its own place, and takes full-width bands and no whole page', async () => {
  const page = await browser.newPage()
  try {
    await page.setViewport(600, 900)
    const p = (id: string, top: number, bg: string) =>
      `<p data-id=${id} style="position:absolute;top:${top}px;left:40px;margin:0;font-size:24px;color:#000;background-image:linear-gradient(${bg},${bg})">Field notes</p>`
    await page.answer(async () => ({
      type: 'text/html',
      body: `<!doctype html><body style="margin:0;height:33000px">${p('light', 3000, '#fff')}${p('dark', 3400, '#333')}${p('split', 15990, '#808080')}${p('last', 32900, '#ccc')}`,
    }))
    await page.goto('https://site.culm.invalid/', 9000)
    const clips: { x: number; y: number; w: number; h: number }[] = []
    const { contrast } = await contrastOf(
      {
        ...page,
        screenshot: clip => (clips.push(clip!), page.screenshot(clip)),
      },
      'light',
      600,
    )
    assert.deepEqual(
      contrast.map(c => [c.id, c.sampled, c.ratio.toFixed(1)]),
      [
        ['light', true, '21.0'],
        ['dark', true, '1.7'],
        ['split', true, '5.3'],
        ['last', true, '13.1'],
      ],
    )
    assert.equal(clips.length, 3)
    assert.ok(
      clips.every(c => c.x === 0 && c.w === 600),
      JSON.stringify(clips),
    )
    // the first holds what lies between its first text and the end of the picture; the others only a line of text
    assert.ok(clips[0]!.y >= 3000 && clips[1]!.h < 40 && clips[2]!.h < 40)
  } finally {
    await page.close()
  }
})

test('contrast lays translucent stops over the colour the same element paints in the letters, which is no backdrop', async () => {
  const faint = (around: string) =>
    clipped(
      'x',
      'linear-gradient(90deg,rgba(255,255,255,.1),rgba(255,255,255,.1))',
      around,
    ).replace('margin:0;', 'margin:0;background-color:#fff;')
  // white letters on black
  for (const around of [
    'background:#000',
    'background-image:linear-gradient(#000,#000)',
  ]) {
    const r = await contrastIn(faint(around))
    assert.ok(r.x! >= 20, `${around} ${JSON.stringify(r)}`)
  }
})

test("contrast takes no stops from another block's gradient letters under a transparent text", async () => {
  const r = await contrastIn(
    '<div style="position:relative;height:40px">' +
      clipped('under', 'linear-gradient(90deg,#000,#000)') +
      '<p data-id=over style="position:absolute;inset:0;margin:0;font-size:24px;color:transparent">gradient</p></div>',
  )
  assert.ok(r.over! < 1.5, JSON.stringify(r))
  assert.ok(r.under! >= 20, JSON.stringify(r))
})

test('contrast keeps sampling a clipped gradient whose stops it cannot read, as before', async () => {
  const r = await contrastIn(
    clipped('radial', 'radial-gradient(#111,#222)') +
      clipped('mixed', 'linear-gradient(90deg,#111,lch(40% 50 30))'),
  )
  assert.ok(r.radial! < 1.5 && r.mixed! < 1.5, JSON.stringify(r))
})

test('a looping shimmer is judged by its plain letters in light and in dark: a measured page draws no band', async () => {
  const run = async (bg: string, style: object) => {
    const d = clone()
    d.look.dark = 'auto'
    d.pages[0]!.root.children!.push({
      id: 'xb',
      kind: 'box',
      name: 'b',
      slot: {},
      style: { base: { bg } },
      children: [
        {
          id: 'xt',
          kind: 'text',
          name: 't',
          slot: {},
          props: { runs: [{ text: 'Uploading report.pdf' }] },
          style: { base: style },
        },
      ],
    } as never)
    const r = await runMeasure(
      input({ doc: d, pages: ['home'], widths: [1280] }),
    )
    return r.findings
      .filter(x => x.check === 'contrast' && x.nodes[0] === 'xt')
      .map(x => [x.theme, x.observed])
      .sort()
  }
  const animate = 'shimmer'
  // the centre of a light band is the letters at a fifth, under 2:1: a check that saw it would report every shimmer
  assert.deepEqual(await run('bg', { animate, color: 'ink' }), [])
  // a faint one is reported with the ratio of its own colour
  assert.deepEqual(await run('#888888', { animate, color: '#777777' }), [
    ['dark', 1.2],
    ['light', 1.2],
  ])
})

test('a textFill on a block with a fill of its own is judged against that fill, a colour or a gradient, in the scheme that shows it', async () => {
  const stops = (c: string) => [
    { color: c, at: 0 },
    { color: c, at: 100 },
  ]
  const run = async (
    style: object,
    themes: ('light' | 'dark')[] = ['light'],
  ) => {
    const d = clone()
    find(d, 'intro').style = style as never
    const r = await runMeasure(
      input({ doc: d, pages: ['home'], widths: [1280], themes }),
    )
    return r.findings
      .filter(x => x.check === 'contrast' && x.nodes[0] === 'intro')
      .map(x => [x.theme, x.observed])
  }
  const pale = {
    size: 18,
    color: '#111111',
    textFill: { from: '#dddddd', to: '#eeeeee', angle: 90 },
  }
  // pale letters: unreadable on the white page, readable on the block's own dark fill
  assert.deepEqual(await run({ base: pale }), [['light', 1.1]])
  assert.deepEqual(await run({ base: { ...pale, bg: '#111111' } }), [])
  assert.deepEqual(
    await run({
      base: { ...pale, gradient: { angle: 0, stops: stops('#111111') } },
    }),
    [],
  )
  // and on a pale fill of its own the ratio is the letters' against that fill
  assert.deepEqual(
    await run({
      base: {
        ...pale,
        textFill: { from: '#ffffff', to: '#ffffff', angle: 90 },
        bg: '#7ac0e8',
      },
    }),
    [['light', 1.9]],
  )
  assert.deepEqual(
    await run({
      base: {
        ...pale,
        textFill: { from: '#ffffff', to: '#ffffff', angle: 90 },
        gradient: { angle: 0, stops: stops('#7ac0e8') },
      },
    }),
    [['light', 1.9]],
  )
  assert.deepEqual(
    await run({ base: { ...pale, bg: '#111111' }, dark: { bg: '#ffffff' } }, [
      'light',
      'dark',
    ]),
    [['dark', 1.1]],
  )
})

test('a textFill is judged by its stops: a dark one passes, a pale one raises contrast with the lowest stop as observed', async () => {
  const run = async (from: Color, to: Color) => {
    const d = clone()
    find(d, 'intro').style = {
      base: { size: 18, textFill: { from, to, angle: 90 } },
    }
    const r = await runMeasure(
      input({ doc: d, pages: ['home'], widths: [1280], themes: ['light'] }),
    )
    return r.findings.filter(
      x => x.check === 'contrast' && x.nodes[0] === 'intro',
    )
  }
  assert.deepEqual(await run('#111111' as Color, '#222222' as Color), [])
  const pale = await run('#000000' as Color, '#dddddd' as Color)
  assert.equal(pale.length, 1, JSON.stringify(pale))
  assert.equal(pale[0]!.observed, 1.3) // #ddd on white is 1.36:1, cut to one decimal
  assert.doesNotMatch(pale[0]!.message, /sampled/)
})

test('a page that says its language is measured in its own direction only', async () => {
  const two = clone()
  two.languages = [{ code: 'en' }, { code: 'fa', dir: 'rtl' }]
  const seen = async (d: SiteDocument, over: Partial<MeasureInput> = {}) => {
    const r = await runMeasure(
      input({
        doc: d,
        pages: ['home', 'about'],
        widths: [1280],
        themes: ['light'],
        ...over,
      }),
    )
    assert.deepEqual(r.incomplete, [])
    return r.measured.map(m => `${m.page} ${m.dir}`).sort()
  }
  assert.equal((await seen(two)).length, 4)
  two.pages.find(p => p.id === 'about')!.lang = 'fa'
  assert.deepEqual(await seen(two), ['about rtl', 'home ltr'])
  assert.deepEqual(await seen(two, { directions: ['rtl'] }), ['about rtl'])
})

test('a page made from each row is measured on its first row, and one with no rows is not measured', async () => {
  const made = clone()
  const page = made.pages.find(p => p.id === 'about')!
  Object.assign(page, {
    each: 'menu',
    slug: '/bread/{name}',
    title: '{name}',
    on: true,
  })
  const seen = async (rows: Data['rows'][string], pages?: string[]) => {
    const r = await runMeasure(
      input({
        ...(pages && { pages }),
        doc: made,
        data: { rows: { menu: rows } },
        widths: [1280],
        themes: ['light'],
      }),
    )
    assert.deepEqual(r.incomplete, [])
    return r.measured.filter(m => m.page === 'about').length
  }
  assert.equal(await seen([{ name: 'rye' }, { name: 'oat' }]), 1)
  assert.equal(await seen([]), 0)
  // the ids a build answers with name the page they come from
  assert.equal(
    await seen([{ name: 'rye' }, { name: 'oat' }], ['about~0', 'about~1']),
    1,
  )
})

/** Makes the intro 600 px wide on a phone, as an island that answers a resize may. */
const LATE = `const fit=()=>{const e=document.querySelector('[data-id=intro]');if(e)e.style.cssText=innerWidth<500?'width:600px;max-width:none':''}`
for (const [when, script] of [
  [
    'a ResizeObserver',
    `addEventListener('DOMContentLoaded',()=>new ResizeObserver(fit).observe(document.body))`,
  ],
  [
    'one animation frame',
    `addEventListener('resize',()=>requestAnimationFrame(fit))`,
  ],
  [
    'two animation frames',
    `addEventListener('resize',()=>requestAnimationFrame(()=>requestAnimationFrame(fit)))`,
  ],
] as const)
  test(`a block that a script makes too wide after a change of width, in ${when}, is found`, async () => {
    const o = await openBrowser({ initScript: `{${LATE};${script}}` })
    assert.ok(o.ok)
    try {
      for (let i = 0; i < 5; i++) {
        const r = await runMeasure(
          input({ browser: o.browser, pages: ['home'], widths: [1280, 390] }),
        )
        assert.deepEqual(r.incomplete, [])
        const found = r.findings.filter(f => f.nodes.includes('intro'))
        assert.ok(
          found.some(f => f.width === 390 && f.class <= 2 && !f.advice),
          `run ${i}: ${JSON.stringify(r.findings.map(f => [f.check, f.width, f.nodes]))}`,
        )
      }
    } finally {
      await o.browser.close()
    }
  })
