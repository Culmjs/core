import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, basename } from 'node:path'
import { createRegistry, emptySite, type SiteDocument } from '@culmjs/core'
import { memoryStore } from '@culmjs/core/ops'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { main } from '../../src/cli/main.ts'
import { nodesWithin, renderImage } from '../../src/render/render.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { LOOK, node, siteWith } from '../../../core/__tests__/kit.ts'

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
