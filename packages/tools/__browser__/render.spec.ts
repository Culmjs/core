import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { access, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRegistry, emptySite, type SiteFonts } from '@culmjs/core'
import { memoryStore } from '@culmjs/core/ops'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { inspectImageBytes } from '../src/image/generate.ts'
import { createMcpServer } from '../src/mcp/server.ts'
import { openBrowser, type Browser } from '../src/measure/browser.ts'
import { decodePng } from '../src/measure/png.ts'
import { renderImage } from '../src/render/render.ts'
import {
  LOOK,
  node,
  projectsList,
  sampleRegistry,
  siteWith,
  text,
} from '../../core/__tests__/kit.ts'

let browser: Browser
const dirs: string[] = []

before(async () => {
  const opened = await openBrowser()
  assert.ok(opened.ok, opened.ok ? '' : JSON.stringify(opened.problems))
  browser = opened.browser
})

after(async () => {
  await browser?.close()
  await Promise.all(dirs.map(d => rm(d, { recursive: true, force: true })))
})

async function makeDir() {
  const d = await mkdtemp(join(tmpdir(), 'culm-render-browser-'))
  dirs.push(d)
  return d
}

test('a render says which layout it drew: phone to 600 px, tablet to 1024, as the page itself turns', async () => {
  // red on a phone, green on a tablet, blue past it
  const doc = siteWith([
    {
      ...node('box', 'box'),
      style: {
        base: { bg: '#0000ff', height: { n: 100, unit: 'px' } },
        tablet: { bg: '#00ff00' },
        phone: { bg: '#ff0000' },
      },
    },
  ])
  const dir = await makeDir()
  for (const [width, layout, red, green] of [
    [600, 'phone', 255, 0],
    [601, 'tablet', 0, 255],
    [1024, 'tablet', 0, 255],
    [1025, 'desktop', 0, 0],
  ] as const) {
    const out = `at${width}.png`
    const r = await renderImage(
      { page: 'home', id: 'box', size: `${width}x400`, out },
      { cwd: dir, doc, registry: createRegistry(), browser },
    )
    assert.ok(r.ok, r.ok ? '' : JSON.stringify(r.problems))
    assert.equal(r.layout, layout, String(width))
    const png = decodePng(await readFile(join(dir, out)))
    assert.deepEqual([...png.rgba.slice(0, 2)], [red, green], String(width))
  }
})

test('renderImage exports PNG (@1x, @2x), WebP, and transparent alpha PNG verified by decodePng', async () => {
  const dir = await makeDir()

  // 1. Standalone 1200x630 OG card as PNG @1x and @2x
  const ogNode = {
    kind: 'box',
    id: 'og',
    style: {
      width: 'fill',
      height: 'fill',
      bg: 'deep',
      color: 'on-deep',
      padding: 64,
      overflow: 'clip',
    },
    children: [
      {
        kind: 'shape',
        placement: { mode: 'behind' },
        contours: { seed: 11, bands: 10 },
        style: { width: 'fill', height: 'fill', opacity: 0.35 },
      },
      {
        kind: 'column',
        style: { gap: 20 },
        children: [
          {
            kind: 'text',
            level: 'h1',
            text: 'Low-Token Graphics',
            style: { size: 64, weight: 800, color: 'on-deep' },
          },
          {
            kind: 'box',
            style: { width: 540, bg: 'bg', padding: 16, radius: 12 },
            children: [
              {
                kind: 'shape',
                chart: {
                  chart: 'area',
                  series: [{ values: [15, 42, 38, 74, 92], color: 'brand' }],
                },
                style: { width: 'fill', height: 180 },
              },
            ],
          },
        ],
      },
    ],
  }
  const png1 = await renderImage(
    { out: 'out/og.png', node: ogNode, size: 'og', scale: 1 },
    { cwd: dir, browser },
  )
  assert.equal(png1.ok, true, JSON.stringify(png1))
  if (png1.ok) {
    assert.deepEqual(png1.findings, [])
    const img = decodePng(await readFile(join(dir, 'out/og.png')))
    assert.equal(img.width, 1200)
    assert.equal(img.height, 630)
  }

  const png2 = await renderImage(
    { out: 'out/og2x.png', node: ogNode, size: '600x315', scale: 2 },
    { cwd: dir, browser },
  )
  assert.equal(png2.ok, true, JSON.stringify(png2))
  if (png2.ok) {
    const img2 = decodePng(await readFile(join(dir, 'out/og2x.png')))
    assert.equal(img2.width, 1200)
    assert.equal(img2.height, 630)
  }

  // 2. WebP output
  const webp = await renderImage(
    { out: 'out/og.webp', node: ogNode, size: '600x315', format: 'webp' },
    { cwd: dir, browser },
  )
  assert.equal(webp.ok, true, JSON.stringify(webp))
  const webpBytes = await readFile(join(dir, 'out/og.webp'))
  assert.equal(inspectImageBytes(webpBytes)?.ext, 'webp')

  // 3. Transparent alpha channel verification (corner pixel alpha === 0, center non-zero)
  const alphaRes = await renderImage(
    {
      out: 'out/badge.png',
      size: '200x200',
      transparent: true,
      node: {
        kind: 'shape',
        id: 'dot',
        geometry: { type: 'ellipse' },
        fill: 'brand',
        style: { width: 100, height: 100, margin: 50 },
      },
    },
    { cwd: dir, browser },
  )
  assert.equal(alphaRes.ok, true, JSON.stringify(alphaRes))
  const alphaImg = decodePng(await readFile(join(dir, 'out/badge.png')))
  assert.equal(alphaImg.rgba[3], 0, 'corner pixel must be transparent')
  const centerIdx = (100 * alphaImg.width + 100) * 4
  assert.equal(alphaImg.rgba[centerIdx + 3], 255, 'center pixel must be opaque')
})

test('MCP render clips an existing site node by id and reports contrast findings automatically', async () => {
  const dir = await makeDir()
  const store = memoryStore({ s: emptySite('RenderSite', LOOK) })
  const server = createMcpServer({
    store,
    registry: createRegistry(),
    site: 's',
    data: { rows: {} },
    browser,
    cwd: dir,
    jsonOps: true,
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  try {
    const wr = await client.callTool({
      name: 'write',
      arguments: {
        baseRevision: 0,
        page: 'home',
        ops: [
          {
            op: 'insert',
            node: {
              kind: 'box',
              id: 'card',
              style: { width: 420, padding: 24, bg: '#ffffff' },
              children: [
                {
                  kind: 'text',
                  id: 'faint',
                  text: 'Low contrast text',
                  style: { color: '#f4f4f4', size: 16 },
                },
              ],
            },
          },
        ],
      },
    })
    assert.equal(wr.isError, undefined, JSON.stringify(wr))

    const clipped = await client.callTool({
      name: 'render',
      arguments: {
        out: 'assets/card.png',
        page: 'home',
        id: 'card',
        size: '800x600',
      },
    })
    assert.equal(clipped.isError, undefined, JSON.stringify(clipped))
    const json = JSON.parse((clipped.content as { text: string }[])[0]!.text)
    assert.equal(json.width, 420)
    assert.ok(
      json.findings.some((f: { check: string }) => f.check === 'contrast'),
      `expected contrast finding, got ${JSON.stringify(json.findings)}`,
    )
    const png = decodePng(await readFile(join(dir, 'assets/card.png')))
    assert.equal(png.width, 420)
  } finally {
    await client.close()
  }
})

// Replayed from out-g-head: out:"/tmp/home.png" (72), no out with format png (12), format:"svg" of a page or a section (7)
test('the compact render checks a page when out is a scratch path, missing, or svg for a page, and writes nothing', async () => {
  const dir = await makeDir()
  const server = createMcpServer({
    store: memoryStore({ s: emptySite('RenderSite', LOOK) }),
    registry: createRegistry(),
    site: 's',
    data: { rows: {} },
    browser,
    cwd: dir,
    jsonOps: true,
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  const render = async (args: Record<string, unknown>) =>
    JSON.parse(
      (
        (await client.callTool({ name: 'render', arguments: args }))
          .content as {
          text: string
        }[]
      )[0]!.text,
    )
  try {
    const wr = await client.callTool({
      name: 'write',
      arguments: {
        baseRevision: 0,
        page: 'home',
        ops: [
          {
            op: 'insert',
            node: {
              kind: 'box',
              id: 'card',
              style: { width: 420, padding: 24, bg: '#ffffff' },
              children: [
                {
                  kind: 'text',
                  id: 'faint',
                  text: 'Low contrast text',
                  style: { color: '#f4f4f4', size: 16 },
                },
              ],
            },
          },
        ],
      },
    })
    assert.equal(wr.isError, undefined, JSON.stringify(wr))
    const scratch = `/tmp/culm-g1-${Date.now()}.png`
    const cases: [Record<string, unknown>, RegExp][] = [
      [
        { out: scratch, page: 'home', size: '800x600', format: 'png' },
        /^Nothing written: .* is outside the project; use a relative path such as out:"shots\/home\.png"\.$/,
      ],
      [
        { page: 'home', size: '800x600' },
        /^Nothing written: pass out:"shots\/home\.png" to keep the image\.$/,
      ],
      [
        { page: 'home', format: 'svg', size: '800x600' },
        /^format:"svg" needs a shape node; checked as a png\. Nothing written\.$/,
      ],
      [
        { page: 'home', id: 'card', format: 'svg', size: '800x600' },
        /^format:"svg" needs a shape node; checked as a png\. Nothing written\.$/,
      ],
    ]
    for (const [args, note] of cases) {
      const r = await render(args)
      assert.equal(r.ok, true, JSON.stringify(r))
      assert.equal(r.format, 'png', JSON.stringify(args))
      assert.equal(r.out, undefined)
      assert.match(r.note, note)
      assert.ok(r.sha256 && r.bytes > 0)
    }
    // the findings came back: the faint text in the card is a contrast finding
    const r = await render({ page: 'home', id: 'card', size: '800x600' })
    assert.ok(r.findings.some((f: { check: string }) => f.check === 'contrast'))
    await assert.rejects(access(scratch))
    assert.deepEqual(await readdir(dir), [])
    // an svg with an out is not turned into a png file: it is refused as before
    const kept = await render({ page: 'home', format: 'svg', out: 'x.svg' })
    assert.equal(kept.ok, undefined)
    assert.match(kept.problems[0].message, /^SVG export requires a shape node/)
  } finally {
    await client.close()
  }
})

test('a scratch render of a node fetches no font, generates no image and leaves the project folder as it was', async () => {
  const dir = await makeDir()
  let generated = 0
  const server = createMcpServer({
    store: memoryStore({ s: emptySite('RenderSite', LOOK) }),
    registry: createRegistry(),
    site: 's',
    data: { rows: {} },
    browser,
    cwd: dir,
    jsonOps: true,
    imageProvider: async () => {
      generated++
      throw new Error('a render that writes nothing must not pay for an image')
    },
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  const node = {
    kind: 'column',
    id: 'card',
    style: { padding: 24, bg: '#ffffff' },
    children: [
      {
        kind: 'text',
        id: 'title',
        text: 'Pacifico title',
        style: { font: 'Pacifico', size: 32 },
      },
      { kind: 'image', id: 'pic', generate: 'a lobster', alt: 'x' },
    ],
  }
  try {
    for (const args of [
      { out: `/tmp/culm-g1-node-${Date.now()}.png`, node, size: '600x400' },
      { node, size: '600x400' },
    ]) {
      const res = await client.callTool({ name: 'render', arguments: args })
      const r = JSON.parse((res.content as { text: string }[])[0]!.text)
      assert.equal(r.ok, true, JSON.stringify(r).slice(0, 300))
      assert.match(r.note, /^Nothing written: /)
      assert.match(
        r.note,
        /Fonts not held: Pacifico \(rendered with the fallback; a write fetches them\)\.$/,
      )
      assert.equal(r.out, undefined)
    }
    assert.equal(generated, 0)
    assert.deepEqual(await readdir(dir), [])
  } finally {
    await client.close()
  }
})

test('a throwaway svg render of a node fetches nothing: a layout node is refused first, a shape renders with what the project holds', async () => {
  const dir = await makeDir()
  let generated = 0
  const server = createMcpServer({
    store: memoryStore({ s: emptySite('RenderSite', LOOK) }),
    registry: createRegistry(),
    site: 's',
    data: { rows: {} },
    browser,
    cwd: dir,
    jsonOps: true,
    imageProvider: async () => {
      generated++
      throw new Error('no image for a render that is refused or thrown away')
    },
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  const call = async (args: Record<string, unknown>) =>
    JSON.parse(
      (
        (await client.callTool({ name: 'render', arguments: args }))
          .content as {
          text: string
        }[]
      )[0]!.text,
    )
  try {
    const layout = await call({
      format: 'svg',
      node: {
        kind: 'column',
        id: 'card',
        children: [
          { kind: 'text', id: 't', text: 'Hi', style: { font: 'Pacifico' } },
          { kind: 'image', id: 'pic', generate: 'a lobster', alt: 'x' },
        ],
      },
    })
    assert.equal(layout.ok, undefined)
    assert.match(
      layout.problems[0].message,
      /^SVG export requires a shape root node/,
    )
    // with an out the render would write, so only the order of the checks keeps it from fetching
    const written = await call({
      format: 'svg',
      out: 'card.svg',
      node: {
        kind: 'column',
        id: 'card2',
        children: [
          { kind: 'image', id: 'pic2', generate: 'a lobster', alt: 'x' },
        ],
      },
    })
    assert.match(
      written.problems[0].message,
      /^SVG export requires a shape root node/,
    )
    // a shape with a font the project does not hold: rendered, nothing fetched, the lack is named
    const shape = await call({
      format: 'svg',
      fonts: [{ google: 'Pacifico' }],
      node: { kind: 'shape', stamp: { text: 'SEAL' } },
    })
    assert.equal(shape.ok, true, JSON.stringify(shape).slice(0, 300))
    assert.match(shape.note, /^Fonts not held: Pacifico /)
    // four families: three are named
    const four = await call({
      format: 'svg',
      fonts: ['Lobster', 'Pacifico', 'Oswald', 'Anton'].map(google => ({
        google,
      })),
      node: { kind: 'shape', stamp: { text: 'SEAL' } },
    })
    assert.match(four.note, /Fonts not held: Lobster, Pacifico, Oswald … \(/)
    assert.equal(generated, 0)
    assert.deepEqual(await readdir(dir), [])
  } finally {
    await client.close()
  }
})

test('a page render reads the held fonts: a held face that covers the text clears the fonts finding beside a catalogue font', async () => {
  const doc = siteWith(
    [
      {
        id: 'ar',
        kind: 'text',
        name: 'Arabic',
        slot: {},
        props: { level: 'p', runs: [{ text: 'مرحبا بالعالم' }] },
        // set in the held font: the check exempts a system font such as the look's body font
        style: { base: { font: 'up:amiri' } },
      },
    ],
    { fonts: ['cat:inter', 'up:amiri'] },
  )
  const amiri = (range?: string): SiteFonts => ({
    amiri: {
      family: 'Amiri',
      kind: 'serif',
      licence: 'OFL-1.1',
      source: 'https://fonts.googleapis.com/css2?family=Amiri',
      files: [
        {
          weight: 400,
          style: 'normal',
          file: range ? '400-arabic.woff2' : '400.woff2',
          ...(range ? { range } : {}),
        },
      ],
    },
  })
  const fontsOf = async (fonts: SiteFonts) => {
    const r = await renderImage(
      { page: 'home', size: '800x600' },
      { doc, fonts, browser, registry: createRegistry(), lenient: true },
    )
    assert.ok(r.ok, JSON.stringify(r))
    return r.findings.filter(f => f.check === 'fonts')
  }
  assert.deepEqual(await fontsOf(amiri('U+0600-06FF, U+0750-077F')), [])
  // the control: a latin-only held face leaves the arabic text uncovered
  assert.equal((await fontsOf(amiri())).length, 1)
})

test('render --id keeps only the findings inside that node, an instance part included', async () => {
  const faint = { style: { base: { color: '#f4f4f4' as const, size: 16 } } }
  const card = (id: string, kids: ReturnType<typeof text>[]) => ({
    ...node(id, 'box', kids),
    style: { base: { bg: '#ffffff' as const } },
  })
  const doc = siteWith(
    [
      card('card', [
        text('in', 'Low contrast text', faint),
        { ...node('i2', 'instance'), component: 'tile' },
      ]),
      card('other', [text('out', 'Low contrast elsewhere', faint)]),
      { ...node('i1', 'instance'), component: 'tile' },
    ],
    {
      components: [
        {
          id: 'tile',
          name: 'Tile',
          root: card('root', [text('part', 'Low contrast part', faint)]),
          props: [],
          variants: [],
        },
      ],
    },
  )
  const run = async (id?: string) => {
    const r = await renderImage(
      { page: 'home', ...(id ? { id } : {}), size: '800x600' },
      { doc, browser, lenient: true, limits: { css: 1 } },
    )
    assert.ok(r.ok, JSON.stringify(r))
    return r.findings
  }
  const ids = async (id?: string) =>
    (await run(id)).flatMap(f => f.nodes).sort()
  // a finding that names no node (the page's css ceiling, here 1 byte) is nobody's
  const named = async (id?: string) =>
    (await run(id)).filter(f => f.check === 'invalid' && !f.nodes.length).length
  assert.equal(await named(), 1)
  assert.equal(await named('card'), 0)
  const all = await ids()
  assert.ok(all.includes('out') && all.includes('in'), all.join())
  // the instance sits inside card: its part is card's finding
  assert.deepEqual(await ids('card'), ['i2.part', 'in'])
  assert.deepEqual(await ids('i1'), ['i1.part'])
  assert.deepEqual(await ids('i1.part'), ['i1.part'])
})

test('render --id <template>~N keeps only the findings measured on row N', async () => {
  // a narrow row: row 1's one long word spills out of it, row 0's short one does not
  const list = projectsList()
  list.children![0]!.style = { base: { width: { n: 80, unit: 'px' } } }
  const doc = siteWith([list])
  const data = {
    rows: {
      projects: [
        { title: 'Ok', kind: 'a' },
        { title: 'Pneumonoultramicroscopic', kind: 'b' },
      ],
    },
  }
  let full: unknown
  const run = async (id?: string) => {
    const r = await renderImage(
      { page: 'home', ...(id ? { id } : {}), size: '800x600' },
      { doc, data, registry: sampleRegistry(), browser, lenient: true },
    )
    assert.ok(r.ok, JSON.stringify(r))
    if (!id) full = r.findings
    return r.findings
      .filter(f => f.nodes.includes('plisttitle'))
      .map(f => f.check)
      .sort()
  }
  const all = await run()
  // a render without id is as it was: one finding, named by the template's id
  assert.deepEqual(full, [
    {
      page: 'home',
      width: 834,
      theme: 'light',
      dir: 'ltr',
      check: 'broken-word',
      class: 2,
      revision: 0,
      nodes: ['plisttitle'],
      state: 'default',
      fonts: true,
      assets: true,
      observed: 'split',
      expected: 'every word on one line',
      fix: 'Give the column more room, or use a smaller size on phone.',
      message: 'Text "plisttitle" has a word split across two lines on tablet.',
      key: 'broken-word|home|plisttitle|834|light|ltr',
    },
  ])
  assert.deepEqual(await run('plistitem~0'), [])
  assert.deepEqual(await run('plistitem~1'), all)
  // the list holds both rows, so it keeps row 1's findings, as a page render does
  assert.deepEqual(await run('plist'), all)
})

test('render --id <child>~N measures the parents in its own row alone, so a merged copy of them hides no overflow', async () => {
  // a row of 80px items, each holding a 120px title: every title overflows its own item
  const list = projectsList()
  list.style = { base: { direction: 'row' } }
  const item = list.children![0]!
  item.style = { base: { width: { n: 80, unit: 'px' } } }
  item.children![0]!.style = { base: { width: { n: 120, unit: 'px' } } }
  const doc = siteWith([list])
  const data = {
    rows: {
      projects: [
        { title: 'One', kind: 'a' },
        { title: 'Two', kind: 'b' },
      ],
    },
  }
  const checks = async (id: string) => {
    const r = await renderImage(
      { page: 'home', id, size: '800x600' },
      { doc, data, registry: sampleRegistry(), browser, lenient: true },
    )
    assert.ok(r.ok, JSON.stringify(r))
    return r.findings.map(f => f.check)
  }
  assert.ok((await checks('plistitem~0')).includes('overflow'))
  // with both item copies kept, the merged 160px parent held the 120px title
  assert.ok((await checks('plisttitle~0')).includes('overflow'))
})
