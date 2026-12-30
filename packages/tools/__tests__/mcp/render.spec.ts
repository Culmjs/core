import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import {
  access,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, basename } from 'node:path'
import {
  API_VERSION,
  createRegistry,
  emptySite,
  insertBlock,
  walk,
  type Plugin,
  type Registry,
  type SiteDocument,
} from '@culmjs/core'
import { memoryStore } from '@culmjs/core/ops'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { main } from '../../src/cli/main.ts'
import { nodesWithin, renderImage } from '../../src/render/render.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { LOOK, node, siteWith } from '../../../core/__tests__/kit.ts'
import { siteWithPlugins } from '../fixtures.ts'

const dirs: string[] = []
after(async () => {
  await Promise.all(dirs.map(d => rm(d, { recursive: true, force: true })))
})

async function makeDir() {
  const d = await mkdtemp(join(tmpdir(), 'culm-render-unit-'))
  dirs.push(d)
  return d
}

test('MCP render exports standalone SVG without browser and blocks path escape', async () => {
  const dir = await makeDir()
  const store = memoryStore({ s: emptySite('R', LOOK) })
  const server = createMcpServer({
    store,
    registry: createRegistry(),
    site: 's',
    data: { rows: {} },
    cwd: dir,
    jsonOps: true,
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  try {
    const res = await client.callTool({
      name: 'render',
      arguments: {
        out: 'assets/chart.svg',
        size: '800x400',
        node: {
          kind: 'shape',
          id: 'c1',
          chart: {
            chart: 'bar',
            labels: ['Mon', 'Tue', 'Wed'],
            series: [{ name: 'Runs', values: [4, 9, 7] }],
          },
        },
      },
    })
    assert.equal(res.isError, undefined, JSON.stringify(res))
    const json = JSON.parse((res.content as { text: string }[])[0]!.text)
    assert.equal(json.out, 'assets/chart.svg')
    assert.equal(json.format, 'svg')
    assert.equal(json.width, 800)
    assert.equal(json.height, 400)
    const svg = await readFile(join(dir, 'assets/chart.svg'), 'utf8')
    assert.match(
      svg,
      /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="800" height="400"/,
    )
    assert.equal(svg.includes('var(--s-'), false)

    // Path traversal outside cwd is refused
    const esc = await client.callTool({
      name: 'render',
      arguments: {
        out: '../outside.svg',
        node: { kind: 'shape', stamp: { text: 'SEAL' } },
      },
    })
    assert.equal(esc.isError, true)
    const errJson = JSON.parse((esc.content as { text: string }[])[0]!.text)
    assert.equal(errJson.problems[0].code, 'POLICY_VIOLATION')
  } finally {
    await client.close()
  }
})

test('render refuses an out path that is not an image file', async () => {
  const dir = await makeDir()
  const server = createMcpServer({
    store: memoryStore({ s: emptySite('R', LOOK) }),
    registry: createRegistry(),
    site: 's',
    data: { rows: {} },
    cwd: dir,
    jsonOps: true,
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  const call = async (out: string) => {
    const res = await client.callTool({
      name: 'render',
      arguments: {
        out,
        format: 'svg',
        node: { kind: 'shape', stamp: { text: 'SEAL' } },
      },
    })
    return JSON.parse((res.content as { text: string }[])[0]!.text)
  }
  try {
    await mkdir(join(dir, 'pages'), { recursive: true })
    await writeFile(join(dir, 'pages/home.json'), 'ORIGINAL')
    for (const out of [
      'pages/home.json',
      'site.json',
      'package.json',
      'culm.json',
      '.culm/head',
      '.culm/x.svg',
      'node_modules/x.svg',
      // installed packages at any depth, in any spelling this disk folds to node_modules (case, the long s)
      'pages/node_modules/x.svg',
      'tools/node_modules/dep/x.svg',
      'pages/Node_Modules/x.svg',
      'pages/node_moduleſ/x.svg',
      // island code is a person's file: no tool of the agent writes in islands/
      'islands/x.js',
      'islands/x.json',
      'islands/x.svg',
      // a package is copied by culm add and approved by a person: no tool of the agent writes there
      'packages/x.svg',
      'packages/shop/x.svg',
      'culm.lock.json',
    ]) {
      const reply = await call(out)
      assert.notEqual(reply.ok, true, out)
      assert.equal(reply.problems[0].code, 'POLICY_VIOLATION', out)
      assert.equal(reply.problems[0].path, 'out', out)
      await assert.rejects(
        readFile(join(dir, out), 'utf8').then(t => {
          if (out === 'pages/home.json') throw new Error(t)
          return t
        }),
        out === 'pages/home.json' ? /ORIGINAL/ : /ENOENT/,
      )
    }
    const ok = await call('renders/hero.svg')
    assert.equal(ok.out, 'renders/hero.svg')
  } finally {
    await client.close()
  }
})

test('render writes over a file only through no link, outside what Culm keeps, and with a copy of it', async () => {
  const dir = await makeDir()
  const away = await makeDir()
  const render = (out: string, text = 'SEAL', more: object = {}) =>
    renderImage(
      { out, node: { kind: 'shape', stamp: { text } }, ...more },
      { cwd: dir, containInDir: true },
    )
  const refused = async (out: string, why: RegExp, more?: object) => {
    const r = await render(out, 'SEAL', more)
    assert.ok(!r.ok, out)
    assert.equal(r.problems[0]!.path, 'out', out)
    assert.match(r.problems[0]!.message, why, out)
  }
  for (const d of ['assets/icons/x', 'assets/gen', 'site/a', 'real'])
    await mkdir(join(dir, d), { recursive: true })
  await writeFile(join(dir, 'assets/icons/x/star.svg'), 'ICON')
  await writeFile(
    join(dir, 'site/culm-manifest.json'),
    JSON.stringify({ build: 'a'.repeat(64) }),
  )
  await writeFile(join(dir, 'real/mine.svg'), 'MINE')
  await writeFile(join(away, 'theirs.svg'), 'THEIRS')
  await symlink('real/mine.svg', join(dir, 'link.svg'))
  await symlink(join(away, 'gone.svg'), join(dir, 'dangling.svg'))
  await symlink('real', join(dir, 'folder'))
  await refused('assets/icons/x/star.svg', /culm add icon/)
  await refused('Assets/ICONS/x/star.svg', /culm add icon/)
  await refused('assets/gen/a.svg', /culm add icon/)
  await refused('site/a/x.svg', /site\/, which culm build writes/)
  // before the first build too: a build refuses a folder with a file it did not write
  await writeFile(join(dir, 'culm.json'), '{ "out": "./public/site/" }')
  await refused(
    'public/site/a/x.svg',
    /public\/site\/, which culm build writes/,
  )
  assert.ok((await render('public/x.svg')).ok)
  await refused('link.svg', /not a plain file/)
  await refused('dangling.svg', /not a plain file/)
  await refused('folder/new.svg', /symbolic link/)
  await refused('x.svg', /ends in \.svg and the picture is png/, {
    format: 'png',
  })
  await refused('x.png', /ends in \.png and the picture is svg/, {
    format: 'svg',
  })
  assert.equal(await readFile(join(dir, 'real/mine.svg'), 'utf8'), 'MINE')
  assert.deepEqual(await readdir(away), ['theirs.svg'])

  // a file a person put there is kept; an earlier render is not
  const first = await render('real/mine.svg', 'ONE')
  assert.ok(first.ok, JSON.stringify(first))
  const kept =
    /kept as (\.culm\/replaced\/real\/mine\.svg\.[0-9a-f]{64})\.$/.exec(
      first.note ?? '',
    )?.[1]
  assert.ok(kept, first.note)
  assert.equal(await readFile(join(dir, kept), 'utf8'), 'MINE')
  const second = await render('real/mine.svg', 'TWO')
  assert.ok(second.ok && second.note === undefined)
  // the one copy, and the record of the last render
  assert.deepEqual((await readdir(join(dir, '.culm/replaced/real'))).sort(), [
    'mine.svg.drawn',
    basename(kept),
  ])
  assert.ok(!(await readdir(join(dir, '.culm'))).includes('lock'))

  // a record that is a link is not read, wherever it leads: the picture counts as unknown and is kept
  const record = join(dir, '.culm/replaced/real/mine.svg.drawn')
  const last = createHash('sha256')
    .update(await readFile(join(dir, 'real/mine.svg')))
    .digest('hex')
  await writeFile(join(away, 'record'), last)
  await rm(record)
  await symlink(join(away, 'record'), record)
  const planted = await render('real/mine.svg', 'THREE')
  assert.ok(planted.ok)
  assert.match(planted.note ?? '', /kept as/)
  assert.equal(await readFile(join(away, 'record'), 'utf8'), last)
  // a named pipe would hold the render, and the lock with it, for ever
  if (process.platform !== 'win32') {
    await rm(record)
    execFileSync('mkfifo', [record])
    const free = setTimeout(() => writeFileSync(record, ''), 3000)
    const t = Date.now()
    assert.ok((await render('real/mine.svg', 'FOUR')).ok)
    clearTimeout(free)
    assert.ok(Date.now() - t < 2500, 'the render waited for the pipe')
  }

  // no history through a link, and no lock left
  await rm(join(dir, '.culm'), { recursive: true })
  await symlink(away, join(dir, '.culm'))
  const linked = await render('new.svg')
  assert.ok(!linked.ok)
  assert.match(linked.problems[0]!.message, /\.culm is a symbolic link/)
})

test('CLI culm render works standalone outside a project folder for SVG specs', async () => {
  const dir = await makeDir()
  const specPath = join(dir, 'emblem.json')
  await writeFile(
    specPath,
    JSON.stringify({
      kind: 'shape',
      stamp: { text: 'STATIC · CHECKED · 2026', center: 'OK', teeth: 18 },
    }),
  )
  let out = ''
  let err = ''
  const code = await main(
    ['render', 'emblem.json', '--out', 'emblem.svg', '--size', 'icon'],
    {
      cwd: dir,
      out: s => void (out += s),
      err: s => void (err += s),
    },
  )
  assert.equal(code, 0, err)
  assert.match(out, /Rendered emblem\.svg \(svg, 512x512@1x/)
  const svg = await readFile(join(dir, 'emblem.svg'), 'utf8')
  assert.match(svg, /STATIC · CHECKED · 2026/)
  assert.match(svg, /width="512" height="512"/)
})

// Replayed from out-g-head: 72 refused renders, all out:"/tmp/<name>.png"
test('an out outside the project is refused with a relative example; a scratch path in the compact profile writes nothing and says so', async () => {
  const dir = await makeDir()
  const open = async (jsonOps: boolean) => {
    const server = createMcpServer({
      store: memoryStore({ s: emptySite('R', LOOK) }),
      registry: createRegistry(),
      site: 's',
      data: { rows: {} },
      cwd: dir,
      jsonOps,
    })
    const [a, b] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'test', version: '0' })
    await Promise.all([server.connect(b), client.connect(a)])
    return client
  }
  const shape = { kind: 'shape', stamp: { text: 'SEAL' } }
  const call = async (client: Client, out: string) => {
    const res = await client.callTool({
      name: 'render',
      arguments: { out, format: 'svg', node: shape },
    })
    return JSON.parse((res.content as { text: string }[])[0]!.text)
  }
  const scratch = join(tmpdir(), `culm-scratch-${basename(dir)}.svg`)
  const compact = await open(true)
  const full = await open(false)
  try {
    const r = await call(compact, scratch)
    assert.equal(r.ok, true, JSON.stringify(r))
    assert.equal(r.out, undefined)
    assert.match(r.svg, /^<svg /)
    assert.equal(
      r.note,
      `Nothing written: ${scratch} is outside the project; use a relative path such as out:"shots/home.png".`,
    )
    await assert.rejects(access(scratch))
    // the slash-tmp spelling the agent used
    const tmp = await call(compact, `/tmp/${basename(dir)}.svg`)
    assert.equal(tmp.ok, true)
    await assert.rejects(access(`/tmp/${basename(dir)}.svg`))
    // the full profile and every other outside path are refused, with the fix
    for (const [client, out] of [
      [full, scratch],
      [compact, '/etc/culm-x.svg'],
      [compact, '../outside.svg'],
      [compact, join(tmpdir(), '..', 'culm-up.svg')],
      [compact, '/Users/nobody/x.svg'],
    ] as const) {
      const bad = await call(client, out)
      assert.notEqual(bad.ok, true, out)
      assert.equal(bad.problems[0].code, 'POLICY_VIOLATION', out)
      assert.equal(
        bad.problems[0].message,
        'out path must stay inside the project folder; use a relative path such as out:"shots/home.png".',
        out,
      )
    }
    // an absolute path that is inside the project is written there, and the guards are as before
    const inside = join(dir, 'shots/a.svg')
    const ok = await call(compact, inside)
    assert.equal(ok.out, 'shots/a.svg')
    await access(inside)
    for (const out of [
      join(dir, 'islands/x.svg'),
      join(dir, 'packages/x.svg'),
      join(dir, '.culm/x.svg'),
      join(dir, 'culm.json'),
    ]) {
      const bad = await call(compact, out)
      assert.equal(bad.problems[0].code, 'POLICY_VIOLATION', out)
    }
    // a scratch path that climbs out of the folder with .. is checked after normalising
    const sneaky = await call(compact, join(dir, '..', 'escape.svg'))
    assert.equal(
      sneaky.ok,
      true,
      'it is a scratch path (the temp folder) so nothing is written',
    )
    await assert.rejects(access(join(dir, '..', 'escape.svg')))
  } finally {
    await compact.close()
    await full.close()
  }
})

test('the note echoes at most 120 characters of a long scratch path', async () => {
  const dir = await makeDir()
  const server = createMcpServer({
    store: memoryStore({ s: emptySite('R', LOOK) }),
    registry: createRegistry(),
    site: 's',
    data: { rows: {} },
    cwd: dir,
    jsonOps: true,
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  try {
    const out = `/tmp/${'a'.repeat(15900)}.svg`
    const res = await client.callTool({
      name: 'render',
      arguments: {
        out,
        format: 'svg',
        node: { kind: 'shape', stamp: { text: 'SEAL' } },
      },
    })
    const r = JSON.parse((res.content as { text: string }[])[0]!.text)
    assert.equal(r.ok, true, JSON.stringify(r).slice(0, 200))
    assert.ok(r.note.length < 260, String(r.note.length))
    assert.ok(r.note.startsWith(`Nothing written: /tmp/${'a'.repeat(115)} is`))
  } finally {
    await client.close()
  }
})

test('render of a shape by id lifts it out of a grid', async () => {
  const doc = emptySite('R', LOOK)
  doc.pages[0]!.root.children = [
    {
      id: 'g1',
      kind: 'grid',
      name: 'G',
      slot: {},
      props: { cols: 2 } as never,
      children: [
        {
          id: 'dot',
          kind: 'shape',
          name: 'dot',
          slot: { cols: 2 },
          props: { geometry: { type: 'ellipse' }, fill: 'brand' } as never,
        },
      ],
    },
  ]
  const r = await renderImage(
    { page: 'home', id: 'dot', format: 'svg', size: '200x200' },
    { doc, registry: createRegistry() },
  )
  assert.equal(r.ok, true, JSON.stringify(!r.ok && r.problems))
})

test('render --id: the nodes inside the id, or none when no tree of the page holds it', () => {
  const doc = siteWith([
    node('card', 'box', [node('in', 'text')]),
    node('out', 'text'),
  ])
  assert.deepEqual([...nodesWithin(doc, 'home', 'card')!].sort(), [
    'card',
    'in',
  ])
  // an instance part or a repeated row is unrolled from a node the tree holds
  assert.deepEqual([...nodesWithin(doc, 'home', 'card.title')!], ['card.title'])
  // a row is held as its template: the measurements name its nodes so
  assert.deepEqual([...nodesWithin(doc, 'home', 'card~2')!], ['card~2', 'card'])
  // an id no tree holds would keep no finding: it is refused instead
  assert.equal(nodesWithin(doc, 'home', 'ghost'), undefined)
  assert.equal(nodesWithin(doc, 'home', 'ghost.part'), undefined)
})

test("render --id: an instance part holds the parts inside it, as the page draws them, and not the instance's other parts", () => {
  const doc: SiteDocument = {
    ...siteWith([
      {
        id: 'i1',
        kind: 'instance',
        name: 'i1',
        slot: {},
        component: 'tile',
        props: {},
      } as never,
    ]),
    components: [
      {
        id: 'tile',
        name: 'Tile',
        props: [],
        variants: [],
        root: node('root', 'box', [
          node('panel', 'box', [node('copy', 'text')]),
          node('aside', 'text'),
        ]),
      } as never,
    ],
  }
  assert.deepEqual([...nodesWithin(doc, 'home', 'i1.panel')!].sort(), [
    'i1.copy',
    'i1.panel',
  ])
})

test('render --id: a repeated row is held as its template too, since the measurements name a row by its template id (render leaves the other rows out of them)', () => {
  const doc = siteWith([
    {
      ...node('plist', 'list', [node('plisttitle', 'text')]),
      repeat: { source: 'items' },
    } as never,
  ])
  const data = { rows: { items: [{ t: 'a' }, { t: 'b' }] } }
  assert.deepEqual(
    [...nodesWithin(doc, 'home', 'plisttitle~0', data)!].sort(),
    ['plisttitle', 'plisttitle~0'],
  )
})

// A fake Chrome whose probe finds one 36 x 36 button, `b1`, at any width.
function fakeBrowser() {
  const page = {
    close: async () => {},
    blocked: [] as string[],
    errors: [] as string[],
    setViewport: async () => {},
    setScheme: async () => {},
    setReducedMotion: async () => {},
    setTouch: async () => {},
    pointer: async () => {},
    tab: async () => {},
    setScripts: async () => {},
    unblock: async () => {},
    answer: async () => {},
    goto: async () => ({ ok: true }),
    capture: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    evaluate: async (expr: string) => {
      const m = /\)\(document, window, (\d+)\)$/.exec(expr)
      if (m)
        return {
          width: +m[1]!,
          docWidth: +m[1]!,
          wide: [],
          nodes: [
            {
              id: 'b1',
              tag: 'a',
              box: { x: 0, y: 0, w: 36, h: 36 },
              visible: true,
              bg: null,
              clip: false,
              fixedOrSticky: false,
              tap: { w: 36, h: 36 },
            },
          ],
        }
      return expr.includes('fonts.ready') ? true : []
    },
  }
  return {
    version: 'Fake/1',
    newPage: async () => page,
    close: async () => {},
  }
}
const kitPlugin = (allow: Plugin['allow']): Plugin => ({
  name: 'kit',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  allow,
  blocks: [
    {
      id: 'kit.btn',
      version: 1,
      name: 'Btn',
      category: 'utility',
      looks: [
        {
          id: 'default',
          name: 'Default',
          tree: {
            ...node('btn', 'button'),
            props: { label: 'Go' },
          },
        },
      ],
      settings: [],
    },
  ],
})
const kitSite = (allow: Plugin['allow']) => {
  const registry = createRegistry()
  registry.use(kitPlugin(allow))
  const doc = emptySite('R', LOOK)
  const b = insertBlock(registry, 'kit.btn', 'default', 'b1')
  assert.ok(b.ok)
  doc.pages[0]!.root.children = [b.root]
  return { registry, doc }
}

test('MCP render marks a finding a plug-in allows and counts it apart, and counts an accepted one; with neither the reply has no count', async () => {
  const dir = await makeDir()
  const cases: [Plugin['allow'], boolean, boolean?][] = [
    [[{ rule: 'tap-target' }], true],
    [undefined, false],
    [undefined, false, true],
  ]
  for (const [allow, marked, accepts] of cases) {
    const { registry, doc } = kitSite(allow)
    if (accepts)
      walk(doc.pages[0]!.root, x => {
        if (x.kind === 'button') x.accept = { 'tap-target': 'Small.' }
      })
    const server = createMcpServer({
      store: memoryStore({ s: doc }),
      registry,
      site: 's',
      data: { rows: {} },
      cwd: dir,
      jsonOps: true,
      browser: fakeBrowser() as never,
    })
    const [a, b] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'test', version: '0' })
    await Promise.all([server.connect(b), client.connect(a)])
    try {
      const res = await client.callTool({
        name: 'render',
        arguments: { page: 'home', size: '390x600' },
      })
      const json = JSON.parse((res.content as { text: string }[])[0]!.text)
      assert.equal(res.isError, undefined, JSON.stringify(json))
      const tap = json.findings.filter(
        (f: { check: string }) => f.check === 'tap-target',
      )
      assert.equal(tap.length, 1, JSON.stringify(json.findings))
      assert.equal('allowedBy' in tap[0], marked)
      if (marked) {
        assert.equal(tap[0].allowedBy, 'kit')
        assert.equal(json.allowed, 1)
      } else assert.equal('allowed' in json, false)
      assert.equal(json.accepted, accepts ? 1 : undefined)
    } finally {
      await client.close()
    }
  }
})

test('render reports an incomplete measurement if Chrome closes while opening the page', async () => {
  const browser = {
    ...fakeBrowser(),
    newPage: async () => {
      throw new Error('Chrome closed')
    },
  }
  const result = await renderImage(
    { out: 'home.png' },
    { cwd: await makeDir(), doc: siteWith([]), browser },
  )
  assert.ok(!result.ok)
  assert.equal(result.problems[0]!.code, 'MEASUREMENT_INCOMPLETE')
  assert.match(result.problems[0]!.message, /Chrome closed/)
})

test('CLI render exits 2 with the reason if Chrome closes during capture', async () => {
  const dir = await makeDir()
  await writeFile(
    join(dir, 'frame.json'),
    JSON.stringify({ kind: 'text', id: 't1', text: 'Hello' }),
  )
  const browser = fakeBrowser()
  const page = await browser.newPage()
  page.capture = async () => {
    throw new Error('Chrome closed')
  }
  let err = ''
  const code = await main(['render', 'frame.json', '--out', 'frame.png'], {
    cwd: dir,
    browser: browser as never,
    err: s => void (err += s),
  })
  assert.equal(code, 2, err)
  assert.match(err, /MEASUREMENT_INCOMPLETE.*Chrome closed/)
  await assert.rejects(access(join(dir, 'frame.png')), /ENOENT/)
})

test('CLI render prints an allowed finding and exits 0 when it is the only one; any other finding exits 1', async () => {
  for (const [allow, code] of [
    [[{ rule: 'tap-target' }], 0],
    [undefined, 1],
  ] as const) {
    const dir = await siteWithPlugins({
      kit: `export default ${JSON.stringify(kitPlugin(allow as never))}`,
    })
    // the fixture's header is a block still as inserted, which is a finding of its own
    const site = join(dir, 'site.json')
    await writeFile(
      site,
      (await readFile(site, 'utf8')).replace(
        '"header": { "block": "top" },',
        '',
      ),
    )
    await writeFile(
      join(dir, 'pages/home.json'),
      JSON.stringify({
        id: 'home',
        title: 'Home',
        slug: '/',
        on: true,
        root: {
          id: 'homeroot',
          kind: 'column',
          name: 'Page',
          children: [{ block: 'kit.btn', id: 'b1' }],
        },
      }),
    )
    let out = ''
    let err = ''
    const got = await main(
      ['render', 'home', '--out', 'shots/h.png', '--size', '390x600'],
      {
        cwd: dir,
        out: s => void (out += s),
        err: s => void (err += s),
        browser: fakeBrowser() as never,
      },
    )
    assert.equal(got, code, err)
    assert.match(err, /tap-target/)
    assert.equal(/\(allowed by kit\)/.test(err), code === 0)
    assert.equal(/\(1 allowed\)/.test(out), code === 0, out)
  }
})

test('nodesWithin forwards registry plugin kinds and styles when unrolling component overrides', () => {
  const reg = createRegistry()
  reg.use({
    name: 'kit',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    styles: {
      namespace: 'kit',
      colors: [{ id: 'kit-mint', name: 'Mint', value: '#22aa88' }],
      shadows: [
        {
          id: 'kit-soft',
          name: 'Soft',
          value: { x: 0, y: 4, blur: 12, spread: 0, color: '#000000' },
        },
      ],
    },
    kinds: {
      badge: {
        role: 'leaf',
        parents: 'any',
        tag: () => 'span',
        display: () => 'inline',
        props: { label: { type: 'text' } },
        styles: ['color', 'shadow'],
        states: [],
        bindable: [],
        repeatable: false,
        label: 'Badge',
        icon: 'star',
      },
    },
  })
  const doc: SiteDocument = {
    ...siteWith([
      {
        id: 'i1',
        kind: 'instance',
        name: 'i1',
        slot: {},
        component: 'card',
        props: {},
        overrides: {
          tag: {
            props: { label: 'Sale' },
            style: { base: { color: 'kit-mint', shadow: 'kit-soft' } },
          },
        },
      } as never,
    ]),
    components: [
      {
        id: 'card',
        name: 'Card',
        props: [],
        variants: [],
        root: node('root', 'box', [
          {
            id: 'tag',
            kind: 'badge',
            name: 'Badge',
            slot: {},
            props: { label: 'New' },
          } as never,
          {
            ...node('rows', 'list', [node('item', 'text')]),
            repeat: { source: 'items' },
          } as never,
        ]),
      } as never,
    ],
  }
  const data = { rows: { items: [{ t: 'a' }, { t: 'b' }] } }
  let kindsReads = 0
  let stylesReads = 0
  const tracked: Registry = {
    ...reg,
    kinds: () => (kindsReads++, reg.kinds()),
    styles: () => (stylesReads++, reg.styles()),
  }
  const withReg = nodesWithin(doc, 'home', 'i1', data, tracked)
  assert.ok(withReg)
  assert.ok(kindsReads >= 1, 'nodesWithin reads registry.kinds()')
  assert.ok(stylesReads >= 1, 'nodesWithin reads registry.styles()')
  assert.equal(withReg.has('i1.tag'), true)
  assert.equal(withReg.has('i1.item~0'), true)
  assert.equal(withReg.has('i1.item~1'), true)
})

test('renderImage replaces env.doc.look cleanly for shipped plugin looks and rejects encoded separators in frameAnswers', async () => {
  const reg = createRegistry()
  reg.use({
    name: 'kit',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    styles: { namespace: 'kit' },
    looks: [
      {
        id: 'kit-paper',
        name: 'Paper',
        family: 'Editorial',
        brand: '#224488',
        ink: '#111111',
        bg: '#faf8f4',
        headingFont: 'cat:lora',
        bodyFont: 'cat:inter',
        corners: 6,
        dark: 'auto',
      },
    ],
  })
  let capturedAnswer:
    | ((
        url: string,
      ) => Promise<{ type: string; body: string | Uint8Array } | undefined>)
    | undefined
  const browser = {
    version: 'Fake/1',
    close: async () => {},
    newPage: async () => ({
      close: async () => {},
      blocked: [] as string[],
      errors: [] as string[],
      setViewport: async () => {},
      setScheme: async () => {},
      setReducedMotion: async () => {},
      setTouch: async () => {},
      pointer: async () => {},
      tab: async () => {},
      setScripts: async () => {},
      unblock: async () => {},
      answer: async (fn: typeof capturedAnswer) => {
        capturedAnswer = fn
      },
      goto: async () => ({ ok: true }),
      capture: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
      evaluate: async (expr: string) =>
        expr.includes('fonts.ready')
          ? true
          : expr.includes('PROBE') ||
              /\)\(document, window, (\d+)\)$/.test(expr)
            ? { width: 800, docWidth: 800, wide: [], nodes: [] }
            : [],
    }),
  }
  const envDoc = siteWith([])
  envDoc.look = {
    ...envDoc.look,
    bg: '#123456',
    accent: '#ff0099',
    texture: 'grain',
  }
  const r = await renderImage(
    {
      node: { kind: 'text', id: 't1', text: 'Hello' },
      look: { id: 'kit-paper' },
      size: '800x600',
    },
    {
      doc: envDoc,
      registry: reg,
      lenient: true,
      browser: browser as never,
      assets: async p =>
        p === 'assets/sub/a.png' ? new Uint8Array([1, 2, 3]) : undefined,
    },
  )
  assert.equal(r.ok, true, JSON.stringify(!r.ok && r.problems))
  assert.ok(capturedAnswer)
  const pageAns = await capturedAnswer!('https://frame.culm.invalid/')
  assert.ok(pageAns && typeof pageAns.body === 'string')
  // Shipped plugin look bg is applied and old env.doc.look accent/texture do not leak
  assert.match(pageAns.body, /#faf8f4/i)
  assert.doesNotMatch(pageAns.body, /#ff0099/i)
  assert.doesNotMatch(pageAns.body, /feTurbulence/)

  // frameAnswers decodes per segment and rejects %2F and %5C
  assert.ok(
    await capturedAnswer!('https://frame.culm.invalid/assets/sub/a.png'),
  )
  assert.equal(
    await capturedAnswer!('https://frame.culm.invalid/assets/sub%2Fa.png'),
    undefined,
  )
  assert.equal(
    await capturedAnswer!('https://frame.culm.invalid/assets/sub%5Ca.png'),
    undefined,
  )

  // non-shipped input.look font overrides work on folder sites even when env.doc.fonts lacks that font
  const fontDoc = siteWith([])
  fontDoc.fonts = ['sys:sans']
  const overridden = await renderImage(
    {
      node: { kind: 'text', id: 't2', text: 'Font Override' },
      look: { headingFont: 'cat:lora', bodyFont: 'cat:inter' },
      size: '800x600',
    },
    {
      doc: fontDoc,
      registry: reg,
      lenient: true,
      browser: browser as never,
    },
  )
  assert.equal(
    overridden.ok,
    true,
    JSON.stringify(!overridden.ok && overridden.problems),
  )
})

test('B28: a shipped look renders with its own heading and body fonts, whatever fonts the folder site lists', async () => {
  const reg = createRegistry()
  reg.use({
    name: 'kit',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    styles: { namespace: 'kit' },
    looks: [
      {
        id: 'kit-paper',
        name: 'Paper',
        family: 'Editorial',
        brand: '#224488',
        ink: '#111111',
        bg: '#faf8f4',
        headingFont: 'cat:lora',
        bodyFont: 'cat:inter',
        corners: 6,
        dark: 'auto',
      },
    ],
  })
  for (const fonts of [[], ['sys:serif']] as const) {
    let answer:
      | ((url: string) => Promise<{ body: string | Uint8Array } | undefined>)
      | undefined
    const browser = fakeBrowser()
    const page = await browser.newPage()
    page.answer = (async (fn: typeof answer) => {
      answer = fn
    }) as never
    const doc = siteWith([])
    doc.fonts = [...fonts]
    const r = await renderImage(
      {
        node: { kind: 'text', id: 't1', text: 'Hello' },
        look: { id: 'kit-paper' },
        size: '800x600',
      },
      { doc, registry: reg, lenient: true, browser: browser as never },
    )
    assert.equal(r.ok, true, JSON.stringify(!r.ok && r.problems))
    const body = String((await answer!('https://frame.culm.invalid/'))!.body)
    assert.match(body, /font-family:"Lora"/, fonts.join())
    assert.match(body, /font-family:"Inter"/, fonts.join())
  }
})
