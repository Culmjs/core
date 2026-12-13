import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createRegistry, emptySite, type Data } from '@culmjs/core'
import { READ_CAP, memoryStore } from '@culmjs/core/ops'
import { LOOK, STYLES } from '../../src/cli/blank.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { JSON_GUIDE } from '../../src/mcp/json-authoring.ts'
import { approvedShop } from '../packages/shop.ts'
import { folderMcpOptions } from '../../src/cli/main.ts'
import { openProject } from '../../src/folder/project.ts'
import { connectClient } from './serve.ts'
import { goodPlugin, siteWithPlugins } from '../fixtures.ts'

const data: Data = { rows: {} }
const closers: (() => Promise<void>)[] = []
after(async () => {
  for (const c of closers) await c()
})

async function connect(
  site = { ...emptySite('Ada', LOOK), styles: STYLES },
  more: Partial<Parameters<typeof createMcpServer>[0]> = {},
) {
  const registry = createRegistry()
  const server = createMcpServer({
    store: memoryStore({ s: site }),
    registry,
    site: 's',
    data,
    jsonOps: true,
    ...more,
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  closers.push(() => client.close())
  return async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args })
    const text = (r.content as { text: string }[])[0]!.text
    assert.ok(text.length <= READ_CAP, `${name} reply is ${text.length} chars`)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { error: r.isError === true, json: JSON.parse(text) as any, text }
  }
}

type Page = ReturnType<typeof emptySite>['pages'][number]
/** A site with `pages` pages of `sections` text sections each. */
function bigSite(pages: number, sections: number) {
  const site = { ...emptySite('Ada', LOOK), styles: STYLES }
  const home = site.pages[0]!
  site.pages = Array.from({ length: pages }, (_, p) => ({
    ...home,
    id: `page${p}`,
    slug: p ? `/page-number-${p}` : '/',
    root: {
      ...home.root,
      id: `page${p}root`,
      children: Array.from({ length: sections }, (_, s) => ({
        ...home.root,
        kind: 'text',
        id: `p${p}s${s}`,
        name: `Section ${s}`,
        children: undefined,
        props: { runs: [{ text: `Section ${s} of page ${p}, some words` }] },
      })),
    },
  })) as Page[]
  return site
}

test('describe_outline_equals_find: the compact describe carries the outline a bare find returns', async () => {
  const call = await connect(bigSite(3, 4))
  const d = await call('describe')
  const f = await call('find')
  assert.equal(d.error, false, d.text)
  assert.ok(d.json.outline.length > 0)
  assert.deepEqual(d.json.outline, f.json.outline)
  assert.equal(d.json.outline.at(-1).sections[3].id, 'p2s3')
  assert.equal(d.json.revision, f.json.revision)
  assert.equal(d.json.guide, JSON_GUIDE)
  const keys = Object.keys(d.json)
  assert.ok(keys.indexOf('outline') > keys.indexOf('pages'), 'after pages')
  assert.ok(keys.indexOf('guide') > keys.indexOf('outline'), 'guide last')
})

test('compact describe lists ceilings: the object the full describe reports, with the CSS ceiling culm.json sets', async () => {
  const limits = { css: 24000 }
  const compact = await connect(bigSite(1, 1), { limits })
  const full = await connect(bigSite(1, 1), { limits, jsonOps: false })
  const c = (await compact('describe')).json
  const f = (await full('describe')).json
  assert.ok(c.ceilings, 'the compact reply names ceilings')
  // the compact profile's write takes at most 32 edits; a full batch, 200 operations
  assert.deepEqual(c.ceilings, { ...f.ceilings, operations: 32 })
  assert.equal(c.ceilings.page.css, 24000)
  assert.equal(f.ceilings.operations, 200)
})

test('describe_example_unchanged: describe {example} carries no outline', async () => {
  const call = await connect(bigSite(2, 2))
  const d = await call('describe', { example: 'figure' })
  assert.equal(d.error, false, d.text)
  assert.equal(d.json.outline, undefined)
  assert.equal(d.json.guide, undefined)
})

test('describe_fits: 40 pages of 10 sections are cut to the cap, the outline first, the pages whole, the guide intact', async () => {
  const call = await connect(bigSite(40, 10))
  const f = await call('find')
  const d = await call('describe')
  assert.ok(d.text.length <= READ_CAP, `${d.text.length}`)
  assert.equal(d.json.cut, true)
  assert.equal(d.json.guide, JSON_GUIDE)
  assert.equal(
    d.json.pages.length,
    40,
    'pages are kept while the outline can lose',
  )
  assert.ok(d.json.outline.length < 42, `${d.json.outline.length}`)
  // what is kept is the start of the find outline
  assert.deepEqual(
    d.json.outline,
    f.json.outline.slice(0, d.json.outline.length),
  )
})

test('describe_cut_order: past the outline, the pages are cut; the guide never', async () => {
  const call = await connect(bigSite(4000, 1))
  const d = await call('describe')
  assert.equal(d.json.cut, true)
  assert.equal(d.json.outline.length, 0, 'the outline went first')
  assert.ok(d.json.pages.length < 4000)
  assert.equal(d.json.guide, JSON_GUIDE)
})

test('describe_small_site_not_cut: a small site is whole', async () => {
  const call = await connect(bigSite(3, 4))
  const d = await call('describe')
  assert.equal(d.json.cut, false)
  assert.equal(d.json.pages.length, 3)
})

test('describe_redacted: the outline is the agent-facing document, as find reads it', async () => {
  const redact = (doc: object) =>
    JSON.parse(JSON.stringify(doc).replaceAll('PKGSECRET', '[package]'))
  const site = bigSite(2, 2)
  const hero = site.pages[0]!.root.children![0]!
  ;(hero.props as { runs: { text: string }[] }).runs[0]!.text =
    'PKGSECRET offer'
  const call = await connect(site, { redact })
  const d = await call('describe')
  assert.ok(!d.text.includes('PKGSECRET'), d.text)
  assert.equal(
    d.json.outline.find((t: { tree: string }) => t.tree === 'page0').sections[0]
      .text,
    '[package] offer',
  )
  assert.deepEqual(d.json.outline, (await call('find')).json.outline)
})

test('describe_package_opaque: on a site with an approved package piece, describe and find read the same outline, with none of the package author text', async () => {
  const dir = await approvedShop()
  const call = await connectClient(
    createMcpServer(
      Object.assign(await folderMcpOptions(dir, await openProject(dir)), {
        jsonOps: true,
      }),
    ),
  )
  const d = await call('describe')
  const f = await call('find')
  assert.equal(d.error, false)
  assert.ok(d.json.outline.length > 0)
  assert.deepEqual(d.json.outline, f.json.outline)
  assert.ok(!JSON.stringify(d.json.outline).includes('ZQX'))
})

test('describe_plugins: the compact and the full reply name each loaded code plug-in and its version, and no path', async () => {
  const dir = await siteWithPlugins({ good: goodPlugin('good') }, [
    'good',
    'gone',
  ])
  for (const jsonOps of [true, false]) {
    const call = await connectClient(
      createMcpServer(
        Object.assign(await folderMcpOptions(dir, await openProject(dir)), {
          jsonOps,
        }),
      ),
    )
    const d = await call('describe')
    assert.deepEqual(d.json.plugins, [{ name: 'good', npmVersion: '1.2.3' }])
    // the temporary folders' own names, which hold whether or not /var is shown as /private/var
    assert.doesNotMatch(
      JSON.stringify(d.json),
      /culm-linked-|culm-site-basic-|not installed/,
    )
  }
})

test('describe_plugins_kept: a large site is trimmed and the plug-ins stay; a path handed in is not passed on', async () => {
  const given = {
    name: 'good',
    npmVersion: '1.2.3',
    root: '/secret/good',
    toolScript: true as const,
  }
  const call = await connect(bigSite(4000, 1), { plugins: [given] })
  const d = await call('describe')
  assert.equal(d.json.cut, true)
  assert.deepEqual(d.json.plugins, [{ name: 'good', npmVersion: '1.2.3' }])
})

test('find_pages: offset reaches every match past the limit, and cut is true while more remain', async () => {
  for (const jsonOps of [true, false]) {
    const call = await connect(bigSite(1, 120), { jsonOps })
    const first = await call('find', { kind: 'Text', tree: 'page0' })
    assert.equal(first.json.total, 120)
    assert.equal(first.json.matches.length, 20)
    assert.equal(first.json.cut, true, 'a partial list says so')
    assert.match(first.json.hint, /offset: 20\b/)
    const ids: string[] = []
    for (let offset = 0, more = true; more;) {
      const r = await call('find', {
        kind: 'Text',
        tree: 'page0',
        full: true,
        limit: 50,
        offset,
      })
      assert.equal(r.error, false, r.text)
      assert.ok(r.json.matches.length > 0, `nothing at offset ${offset}`)
      ids.push(...r.json.matches.map((m: { id: string }) => m.id))
      offset += r.json.matches.length
      more = r.json.cut
      assert.equal(more, offset < 120, `cut at offset ${offset}`)
    }
    assert.deepEqual(
      ids,
      Array.from({ length: 120 }, (_, s) => `p0s${s}`),
      `jsonOps ${jsonOps}`,
    )
    for (const offset of [-1, 1.5, '3']) {
      const bad = await call('find', { kind: 'Text', offset })
      assert.equal(bad.error, true, `${offset}`)
      assert.equal(bad.json.problems[0].path, 'offset')
    }
    const past = await call('find', { kind: 'Text', offset: 500 })
    assert.deepEqual([past.json.matches, past.json.cut], [[], false])
  }
})

test('find_large_section: a match too large to show whole comes back without its subtree and says how to read it', async () => {
  const site = bigSite(1, 400)
  const page = site.pages[0]!
  page.root = {
    ...page.root,
    children: [
      {
        ...page.root,
        id: 'big',
        kind: 'column',
        name: 'Big',
        children: page.root.children,
      },
    ],
  } as typeof page.root
  const call = await connect(site)
  const r = await call('find', { id: 'big', full: true })
  assert.equal(r.error, false, r.text)
  assert.equal(r.json.total, 1)
  assert.equal(r.json.matches.length, 1)
  assert.equal(r.json.cut, true)
  const [m] = r.json.matches
  assert.deepEqual(
    [m.id, m.children, m.cut, 'node' in m],
    ['big', 400, true, false],
  )
  assert.ok(r.json.hint.includes('#<id> > *'), r.json.hint)
  const inside = await call('find', { selector: '#big > *', limit: 50 })
  assert.equal(inside.json.total, 400)
  assert.equal(inside.json.matches[0].id, 'p0s0')
})

test('find_large_section_root: a root too large to show whole says to list its children, and "#<root> > *" does', async () => {
  const call = await connect(bigSite(1, 400))
  const r = await call('find', { id: 'page0root', full: true })
  assert.equal(r.error, false, r.text)
  assert.deepEqual(
    [r.json.total, r.json.cut, r.json.matches[0].cut, r.json.matches[0].id],
    [1, true, true, 'page0root'],
  )
  assert.ok(r.json.hint.includes('#<id> > *'), r.json.hint)
  const inside = await call('find', { selector: '#page0root > *', limit: 50 })
  assert.equal(inside.json.total, 400)
  assert.equal(inside.json.matches[0].id, 'p0s0')
})

/** A site whose first page holds one Text node per entry of `texts`, ids `t0`, `t1`, ... */
function textSite(texts: string[]) {
  const site = bigSite(1, 0)
  const page = site.pages[0]!
  page.root = {
    ...page.root,
    children: texts.map((t, i) => ({
      id: `t${i}`,
      kind: 'text',
      name: 'Text',
      slot: {},
      props: { level: 'p', runs: [{ text: t }] },
    })),
  } as typeof page.root
  return site
}

test('find: a code-level text over the reply cap comes back cut: true with no jsx', async () => {
  const call = await connect(textSite(['y'.repeat(20000)]), {
    jsonOps: false,
  })
  const r = await call('find', { id: 't0' })
  assert.equal(r.error, false, r.text)
  assert.equal(r.json.cut, true)
  assert.equal(r.json.matches.length, 1)
  assert.deepEqual(
    [r.json.matches[0].id, r.json.matches[0].cut, 'jsx' in r.json.matches[0]],
    ['t0', true, false],
  )
})

test('find: twenty 1,000-character hits fit by count and say cut: true with the next offset', async () => {
  const call = await connect(
    textSite(Array.from({ length: 20 }, () => 'z'.repeat(1000))),
    { jsonOps: false },
  )
  const r = await call('find', { kind: 'Text' })
  assert.equal(r.error, false, r.text)
  const n = r.json.matches.length
  assert.ok(n > 0 && n < 20, `${n}`)
  assert.equal(r.json.cut, true)
  assert.ok(r.json.hint.includes(`offset: ${n}.`), r.json.hint)
  for (const m of r.json.matches)
    assert.ok(m.jsx.includes('z'.repeat(1000)) && m.jsx.endsWith('</Text>'))
  const next = await call('find', { kind: 'Text', offset: n })
  assert.equal(next.json.matches[0].id, `t${n}`)
})

test('find: a surrogate pair at every cut point never produces a lone surrogate in the reply', async () => {
  const lone =
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
  // the first emoji starts at a different offset in each text, so the 79-unit text clip lands inside a pair for half of them
  const texts = Array.from(
    { length: 20 },
    (_, i) => 'a'.repeat(70 + i) + '😀'.repeat(300),
  )
  for (const jsonOps of [true, false]) {
    const call = await connect(textSite(texts), { jsonOps })
    for (const q of [{ kind: 'Text' }, { kind: 'Text', full: true }]) {
      for (let offset = 0; offset < 20;) {
        const r = await call('find', { ...q, offset })
        // the wire form escapes a lone surrogate, so the decoded strings are what is scanned
        const bad: string[] = []
        JSON.stringify(r.json, (_k, v) => {
          if (typeof v === 'string' && lone.test(v)) bad.push(v.slice(0, 20))
          return v
        })
        assert.deepEqual(bad, [], `${jsonOps} ${JSON.stringify(q)} ${offset}`)
        offset += Math.max(r.json.matches.length, 1)
      }
    }
  }
})

test('describe_pages_every_profile: the profiles whose instructions send an agent to describe for the pages get them there', async () => {
  for (const more of [{ jsonOps: false }, { sections: true }, {}]) {
    const call = await connect(bigSite(3, 1), more)
    const d = await call('describe')
    assert.equal(d.error, false, d.text)
    assert.deepEqual(
      d.json.pages,
      [
        { id: 'page0', path: '/' },
        { id: 'page1', path: '/page-number-1' },
        { id: 'page2', path: '/page-number-2' },
      ],
      JSON.stringify(more),
    )
  }
  // more pages than a reply holds: the list is cut and says so
  const many = await (
    await connect(bigSite(2000, 0), { jsonOps: false })
  )('describe')
  assert.equal(many.error, false, many.text)
  assert.equal(many.json.cut, true)
  assert.ok(many.json.pages.length > 100, `${many.json.pages.length}`)
  assert.equal(many.json.readCap, READ_CAP)
})
