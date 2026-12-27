import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  API_VERSION,
  createRegistry,
  emptySite,
  type Data,
  type Plugin,
  type SiteDocument,
} from '@culmjs/core'
import { READ_CAP, memoryStore, type Op } from '@culmjs/core/ops'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { LOOK, STYLES } from '../../src/cli/blank.ts'
import { writeDrafts } from '../../src/mcp/drafts.ts'
import { lockPackages, protect } from '../../src/mcp/protect.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { siteWith, text } from '../../../core/__tests__/kit.ts'

const data: Data = { rows: {} }
const closers: (() => Promise<void>)[] = []
const dirs: string[] = []
after(async () => {
  for (const c of closers) await c()
  await Promise.all(dirs.map(d => rm(d, { recursive: true, force: true })))
})

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

function fakeBrowser(opened = { n: 0 }) {
  let serve:
    ((url: string) => Promise<{ body: unknown } | undefined>) | undefined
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
    answer: async (f: typeof serve) => {
      serve = f
    },
    goto: async (url: string) => {
      await serve?.(url)
      return { ok: true }
    },
    capture: async () => new Uint8Array(PNG_1X1),
    evaluate: async (expr: string) => {
      const m = /\)\(document, window, (\d+)\)$/.exec(expr)
      if (m)
        return {
          width: +m[1]!,
          docWidth: +m[1]!,
          nodes: [],
          wide: [],
        }
      return expr.includes('fonts.ready') ? true : []
    },
  }
  return {
    version: 'Fake/1',
    newPage: async () => {
      opened.n++
      return page
    },
    close: async () => {},
  }
}

async function connect(
  more: Partial<Parameters<typeof createMcpServer>[0]> = {},
  site: SiteDocument = { ...emptySite('Ada', LOOK), styles: STYLES },
) {
  const registry = more.registry ?? createRegistry()
  const store = more.store ?? memoryStore({ s: site })
  const opened = { n: 0 }
  const server = createMcpServer({
    store,
    registry,
    site: 's',
    data,
    jsonOps: true,
    browser: fakeBrowser(opened) as never,
    ...more,
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  closers.push(() => client.close())
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args })
    const text = (r.content as { text: string }[])[0]!.text
    assert.ok(text.length <= READ_CAP, `${name} reply is ${text.length} chars`)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { error: r.isError === true, json: JSON.parse(text) as any, text }
  }
  return { call, store, client, opened }
}

test('lockPackages blocks transitive detach and makeComponent through user wrapper components', () => {
  const pkgId = 'pkgcard'
  const doc: SiteDocument = {
    ...siteWith([
      {
        id: 'outer',
        kind: 'box',
        name: 'outer',
        slot: {},
        props: {},
        children: [
          {
            id: 'usewrap',
            kind: 'instance',
            name: 'usewrap',
            slot: {},
            component: 'wrapper',
            props: {},
          } as never,
        ],
      },
    ]),
    components: [
      {
        id: pkgId,
        name: 'Package Card',
        props: [],
        variants: [],
        root: {
          id: 'pkgroot',
          kind: 'box',
          name: 'pkgroot',
          slot: {},
          props: {},
          children: [text('secret', 'Package internals')],
        },
      },
      {
        id: 'wrapper',
        name: 'User Wrapper',
        props: [],
        variants: [],
        root: {
          id: 'wraproot',
          kind: 'box',
          name: 'wraproot',
          slot: {},
          props: {},
          children: [
            {
              id: 'usepkg',
              kind: 'instance',
              name: 'usepkg',
              slot: {},
              component: pkgId,
              props: {},
            } as never,
          ],
        },
      },
    ],
  }
  const guard = lockPackages(id => id === pkgId)
  const detachRes = guard(
    { op: 'detach', tree: { page: 'home' }, id: 'usewrap' } as Op,
    doc,
  )
  assert.equal(detachRes?.code, 'POLICY_VIOLATION')
  assert.equal(detachRes?.rule, 'package')
  assert.match(detachRes?.message ?? '', /pkgcard/)

  const makeRes = guard(
    {
      op: 'makeComponent',
      tree: { page: 'home' },
      id: 'outer',
      component: 'stolen',
      name: 'Stolen',
    } as Op,
    doc,
  )
  assert.equal(makeRes?.code, 'POLICY_VIOLATION')
  assert.equal(makeRes?.rule, 'package')
  assert.match(makeRes?.message ?? '', /pkgcard/)
})

test('lockPackages terminates cleanly on cyclic user components', () => {
  const doc: SiteDocument = {
    ...siteWith([
      {
        id: 'usea',
        kind: 'instance',
        name: 'usea',
        slot: {},
        component: 'compa',
        props: {},
      } as never,
    ]),
    components: [
      {
        id: 'compa',
        name: 'A',
        props: [],
        variants: [],
        root: {
          id: 'aroot',
          kind: 'box',
          name: 'aroot',
          slot: {},
          props: {},
          children: [
            {
              id: 'useb',
              kind: 'instance',
              name: 'useb',
              slot: {},
              component: 'compb',
              props: {},
            } as never,
          ],
        },
      },
      {
        id: 'compb',
        name: 'B',
        props: [],
        variants: [],
        root: {
          id: 'broot',
          kind: 'box',
          name: 'broot',
          slot: {},
          props: {},
          children: [
            {
              id: 'usea2',
              kind: 'instance',
              name: 'usea2',
              slot: {},
              component: 'compa',
              props: {},
            } as never,
          ],
        },
      },
    ],
  }
  const guard = lockPackages(id => id === 'pkgonly')
  assert.equal(
    guard({ op: 'detach', tree: { page: 'home' }, id: 'usea' } as Op, doc),
    undefined,
  )
  const hitGuard = lockPackages(id => id === 'compb')
  assert.equal(
    hitGuard({ op: 'detach', tree: { page: 'home' }, id: 'usea' } as Op, doc)
      ?.rule,
    'package',
  )
})

test('protect handles duplicate secret names and grants without comparator skew', () => {
  const d = siteWith()
  d.values = [
    { name: 'tok', type: 'text', default: '', secret: 'api' },
    { name: 'tok', type: 'text', default: '', secret: 'api' },
  ] as never
  assert.equal(
    protect(
      {
        op: 'setValues',
        values: [
          { name: 'tok', type: 'text', default: '', secret: 'api' },
          { name: 'tok', type: 'text', default: '', secret: 'api' },
        ],
      } as unknown as Op,
      d,
    ),
    undefined,
  )
})

test('MCP render forwards limits.css from server options to renderImage', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'culm-render-limits-'))
  dirs.push(dir)
  // Build a page whose compiled CSS exceeds the 16 KiB default ceiling (~40 KB)
  const children = Array.from({ length: 40 }, (_, i) => {
    const layer = (shift: number) => ({
      padding: [
        (i + shift) % 32,
        (i + shift + 3) % 32,
        (i + shift + 7) % 32,
        (i + shift + 11) % 32,
      ],
      margin: [
        (i + shift) % 16,
        (i + shift + 2) % 16,
        (i + shift + 5) % 16,
        (i + shift + 9) % 16,
      ],
      radius: ((i + shift) % 24) + 1,
      bg: `#${(((i + shift) * 17) & 0xff).toString(16).padStart(2, '0')}2244`,
      border: {
        width: ((i + shift) % 4) + 1,
        style: 'solid',
        color: '#112233',
      },
      opacity: Number(((2 + ((i + shift) % 16)) * 0.05).toFixed(2)),
    })
    return {
      id: `bx${i}`,
      kind: 'box',
      name: `bx${i}`,
      slot: {},
      props: {},
      style: {
        base: layer(0),
        tablet: layer(1),
        phone: layer(2),
        hover: layer(3),
        dark: layer(4),
      },
      children: [text(`tx${i}`, `Item ${i}`)],
    }
  })
  const bigSite = siteWith(children as never)
  const limited = await connect({ cwd: dir }, bigSite)
  const over = await limited.call('render', {
    page: 'home',
    out: 'shots/home.png',
  })
  assert.equal(over.error, false, over.text)
  assert.equal(over.json.ok, true)
  assert.ok(
    (over.json.findings as { check: string; message: string }[]).some(
      f =>
        f.check === 'invalid' &&
        /css is \d+, the ceiling is 16000/.test(f.message),
    ),
    over.text,
  )

  const raised = await connect({ cwd: dir, limits: { css: 128_000 } }, bigSite)
  const ok = await raised.call('render', {
    page: 'home',
    out: 'shots/home.png',
  })
  assert.equal(ok.error, false, ok.text)
  assert.equal(ok.json.ok, true)
  assert.equal(ok.json.format, 'png')
  assert.equal(ok.json.out, 'shots/home.png')
  assert.equal(
    (ok.json.findings as { check: string; message: string }[]).some(
      f => f.check === 'invalid' && /css is/.test(f.message),
    ),
    false,
    ok.text,
  )
})

test('compact write blocks all converted live op shapes on a bare site', async () => {
  const base = {
    ...emptySite('Ada', LOOK),
    styles: STYLES,
  }
  base.pages[0]!.root.children = [text('t1', 'Hello')]
  const { call } = await connect({}, base)
  const live = { source: 'feed', load: 'view' }
  const attempts = [
    [{ op: 'add', node: { kind: 'text', id: 'l1', text: 'x', live } }],
    [{ node: { kind: 'text', id: 'l2', text: 'x', live } }],
    [{ op: 'SET', id: 't1', live }],
    [{ id: 't1', live }],
    [{ op: 'insert', node: [{ kind: 'text', id: 'l3', text: 'x', live }] }],
  ]
  for (const ops of attempts) {
    const r = await call('write', { baseRevision: 0, page: 'home', ops })
    assert.equal(r.error, true, JSON.stringify(ops))
    assert.equal(
      r.json.problems[0].code,
      'INVALID_OPERATION',
      JSON.stringify(r.json),
    )
    assert.match(
      String(r.json.problems[0].message),
      /live sources and live are not offered/,
    )
  }
})

test('compact write receipt sections reflect header, footer, addPage, and mixed addPage+home insert', async () => {
  const { call } = await connect()
  const h = await call('write', {
    baseRevision: 0,
    page: 'header',
    ops: [{ op: 'insert', node: { kind: 'text', id: 'hdr1', text: 'Brand' } }],
  })
  assert.equal(h.error, false, h.text)
  assert.ok(h.json.sections.includes('hdr1'), h.text)

  const f = await call('write', {
    baseRevision: h.json.revision,
    page: 'footer',
    ops: [{ op: 'insert', node: { kind: 'text', id: 'ftr1', text: 'Copy' } }],
  })
  assert.equal(f.error, false, f.text)
  assert.ok(f.json.sections.includes('ftr1'), f.text)

  const home1 = await call('write', {
    baseRevision: f.json.revision,
    page: 'home',
    ops: [{ op: 'insert', node: { kind: 'text', id: 'home1', text: 'Hero' } }],
  })
  assert.equal(home1.error, false, home1.text)
  assert.deepEqual(home1.json.sections, ['home1'])

  const addedOnly = await call('write', {
    baseRevision: home1.json.revision,
    ops: [{ op: 'addPage', page: 'about', title: 'About', slug: '/about' }],
  })
  assert.equal(addedOnly.error, false, addedOnly.text)
  assert.deepEqual(addedOnly.json.pages, [
    { id: 'about', slug: '/about', root: 'n1' },
  ])
  assert.deepEqual(addedOnly.json.sections, [])

  const mixed = await call('write', {
    baseRevision: addedOnly.json.revision,
    ops: [
      { op: 'addPage', page: 'blog', title: 'Blog', slug: '/blog' },
      { op: 'insert', node: { kind: 'text', id: 'home2', text: 'More' } },
    ],
  })
  assert.equal(mixed.error, false, mixed.text)
  assert.deepEqual(mixed.json.pages, [
    { id: 'blog', slug: '/blog', root: 'n2' },
  ])
  assert.deepEqual(mixed.json.sections, ['home1', 'home2'])
})

test('refuseMany terminates cleanly without looping when a single problem exceeds READ_CAP', async () => {
  const { call } = await connect()
  // An unknown key longer than READ_CAP makes a single diagnostic exceed READ_CAP even after field slicing.
  const hugeKey = 'k'.repeat(READ_CAP + 1000)
  const r = await call('write', {
    baseRevision: 0,
    page: 'home',
    ops: [{ op: 'update', id: 'x', [hugeKey]: 1 }],
  })
  assert.equal(r.error, true)
  assert.equal(r.json.cut, true, r.text)
  assert.ok(r.json.problems.length === 1)
  assert.ok(r.text.length <= READ_CAP)
})

test('lookWritten uses the last theme op in a multi-theme batch for contrast refusal suggestions', async () => {
  const { call } = await connect()
  const r = await call('write', {
    baseRevision: 0,
    page: 'home',
    ops: [
      {
        op: 'theme',
        value: { bg: '#ffffff', ink: '#111111', brand: '#1d4ed8' },
      },
      {
        op: 'theme',
        value: { bg: '#0b0f17', ink: '#f8fafc', brand: '#1e293b' },
      },
    ],
  })
  assert.equal(r.error, true)
  const msg = String(r.json.problems[0]?.message ?? '')
  assert.match(msg, /on #0b0f17/i)
  assert.doesNotMatch(msg, /on #ffffff/i)
})

test('changesOf measures every page when op site is combined with a single page edit', async () => {
  const two = { ...emptySite('Ada', LOOK), styles: STYLES }
  two.pages.push({
    id: 'about',
    slug: '/about',
    title: 'About',
    icon: 'file',
    on: true,
    inMenu: true,
    inFooter: false,
    root: {
      id: 'aboutroot',
      kind: 'column',
      name: 'aboutroot',
      slot: {},
      props: {},
      children: [text('ab1', 'About us')],
    },
  })
  const { call, opened } = await connect({}, two)
  const r = await call('write', {
    baseRevision: 0,
    page: 'home',
    measure: true,
    ops: [
      { op: 'site', name: 'Ada Studio' },
      { op: 'insert', node: { kind: 'text', id: 'hm1', text: 'Welcome' } },
    ],
  })
  assert.equal(r.error, false, r.text)
  assert.equal(
    r.json.measure.measured,
    12,
    'both home and about measured (2 pages x 6 cells)',
  )
  assert.ok(opened.n >= 2)
})

test('read format jsx passes registry to nested custom plugin nodes', async () => {
  const plugin: Plugin = {
    name: 'demo-widget',
    version: 1,
    api: [API_VERSION],
    runs: ['load', 'edit', 'build'],
    trust: 'declarative',
    kinds: {
      badge: {
        role: 'leaf',
        parents: 'any',
        tag: () => 'span',
        display: () => 'inline',
        props: { label: { type: 'text' } },
        styles: ['color', 'bg'],
        states: [],
        bindable: [],
        repeatable: false,
        label: 'Badge',
        icon: 'star',
      },
    },
  }
  const registry = createRegistry()
  registry.use(plugin)
  const d = siteWith([
    {
      id: 'wrap',
      kind: 'column',
      name: 'wrap',
      slot: {},
      props: {},
      children: [
        {
          id: 'bdg',
          kind: 'badge',
          name: 'bdg',
          slot: {},
          props: { label: 'New' },
        } as never,
      ],
    },
  ])
  const { call } = await connect({ jsonOps: false, registry }, d)
  const r = await call('read', { page: 'home', format: 'jsx' })
  assert.equal(r.error, false, r.text)
  assert.match(r.json.jsx, /<Badge\b/)
  assert.match(r.json.jsx, /label="New"/)
})

test('find validates boolean full and render validates argument types', async () => {
  const { call } = await connect()
  const badFind = await call('find', { full: 'false' })
  assert.equal(badFind.error, true)
  assert.equal(badFind.json.problems[0].code, 'INVALID_OPERATION')
  assert.equal(badFind.json.problems[0].path, 'full')

  const badRenders: [Record<string, unknown>, string][] = [
    [{ page: 123 }, 'page'],
    [{ id: 123 }, 'id'],
    [{ format: 123 }, 'format'],
    [{ width: '100' }, 'width'],
    [{ height: '100' }, 'height'],
    [{ scale: '2' }, 'scale'],
    [{ transparent: 'yes' }, 'transparent'],
    [{ dark: 'no' }, 'dark'],
    [{ look: 'bad' }, 'look'],
    [{ fonts: 'bad' }, 'fonts'],
  ]
  for (const [args, path] of badRenders) {
    const r = await call('render', args)
    assert.equal(r.error, true, path)
    assert.equal(r.json.problems[0].code, 'INVALID_OPERATION', path)
    assert.equal(r.json.problems[0].path, path, path)
  }
})

test('concurrent writes at the same baseRevision with different keys commit one and conflict the other', async () => {
  const { call, store } = await connect()
  const [r1, r2] = await Promise.all([
    call('write', {
      baseRevision: 0,
      page: 'home',
      key: 'k1',
      ops: [{ op: 'insert', node: { kind: 'text', id: 'a1', text: 'One' } }],
    }),
    call('write', {
      baseRevision: 0,
      page: 'home',
      key: 'k2',
      ops: [{ op: 'insert', node: { kind: 'text', id: 'a2', text: 'Two' } }],
    }),
  ])
  const ok = [r1, r2].filter(r => !r.error)
  const bad = [r1, r2].filter(r => r.error)
  assert.equal(ok.length, 1)
  assert.equal(bad.length, 1)
  assert.equal(ok[0]!.json.revision, 1)
  assert.equal(bad[0]!.json.problems[0].code, 'REVISION_CONFLICT')
  const head = await store.head('s')
  assert.ok('revision' in head)
  assert.equal(head.revision, 1)
})

test('writeDrafts refreshes LRU order when re-remembering an existing draft', () => {
  const drafts = writeDrafts()
  const first = drafts.remember({ baseRevision: 0, jsx: '<Text>0</Text>' })
  assert.ok(first.draft)
  const second = drafts.remember({ baseRevision: 0, jsx: '<Text>1</Text>' })
  assert.ok(second.draft)
  for (let i = 2; i < 8; i++)
    drafts.remember({ baseRevision: 0, jsx: `<Text>${i}</Text>` })
  // Re-remember first so it becomes most-recently-used; second is now oldest
  const refreshed = drafts.remember({ baseRevision: 0, jsx: '<Text>0</Text>' })
  assert.equal(refreshed.draft, first.draft)
  // Adding a 9th distinct draft evicts second, not first
  drafts.remember({ baseRevision: 0, jsx: '<Text>8</Text>' })
  const kept = drafts.amend({
    baseRevision: 0,
    draft: first.draft,
    edits: [{ op: 'replace', path: '/jsx', value: '<Text>fixed</Text>' }],
  })
  assert.ok('input' in kept)
  const evicted = drafts.amend({
    baseRevision: 0,
    draft: second.draft,
    edits: [{ op: 'replace', path: '/jsx', value: '<Text>fixed</Text>' }],
  })
  assert.ok('error' in evicted)
})
