import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createRegistry, emptySite } from '@culmjs/core'
import { memoryStore } from '@culmjs/core/ops'
import { LOOK, STYLES } from '../../src/cli/blank.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import {
  folderMcpOptions,
  folderMcpOptionsWith,
} from '../../src/mcp/folderOptions.ts'
import { openProject } from '../../src/folder/project.ts'
import { copyFixture } from '../fixtures.ts'
import { edit as editJson } from '../cuj/kit.ts'
import { fixtureFiles } from '../packages/kit.ts'
import {
  approvedShop,
  bindShop,
  useShop,
  withShop,
  yes,
} from '../packages/shop.ts'
import { approvePackage } from '../../src/packages/approve.ts'
import { connectClient } from './serve.ts'

/** A browser that finds nothing wrong with a page and keeps the HTML each page was served, by path. */
const capturing = () => {
  const html: Record<string, string> = {}
  let serve: ((url: string) => Promise<unknown>) | undefined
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
      const a = (await serve?.(url)) as { body?: string } | undefined
      if (typeof a?.body === 'string') html[new URL(url).pathname] = a.body
      return { ok: true }
    },
    screenshot: async () => new Uint8Array(),
    capture: async () => new Uint8Array([1, 2, 3]),
    evaluate: async (expr: string) => {
      const m = /\)\(document, window, (\d+)\)$/.exec(expr)
      if (m) return { width: +m[1]!, docWidth: +m[1]!, nodes: [], wide: [] }
      return expr.includes('fonts.ready') ? true : []
    },
  }
  return {
    html,
    browser: {
      version: 'Fake/1',
      newPage: async () => page,
      close: async () => {},
    } as never,
  }
}

/** A server over the folder the way `culm mcp` serves it (`--full` when `jsonOps` is false), and what its browser was served. */
async function open(jsonOps: boolean, dir?: string) {
  dir ??= await copyFixture('site-basic')
  const { html, browser } = capturing()
  // what to do at a pause between the reads of one snapshot, once
  const pause: Partial<Record<'project' | 'media', () => Promise<void>>> = {}
  const options = Object.assign(
    await folderMcpOptionsWith(
      dir,
      await openProject(dir),
      undefined,
      undefined,
      {},
      async step => {
        const go = pause[step]
        delete pause[step]
        await go?.()
      },
    ),
    { jsonOps, browser },
  )
  const call = await connectClient(createMcpServer(options))
  return { dir, options, call, html, pause }
}
type Call = Awaited<ReturnType<typeof open>>['call']

const edit = async (dir: string, file: string, from: string, to: string) => {
  const text = await readFile(join(dir, file), 'utf8')
  assert.ok(text.includes(from), `${file} holds ${from}`)
  await writeFile(join(dir, file), text.replace(from, to))
}
const row = async (dir: string, n: number) => {
  const file = join(dir, 'data/menu.json')
  await writeFile(
    file,
    (await readFile(file, 'utf8')).replace(
      /"name": "(Sourdough|Row\d+)"/,
      `"name": "Row${n}"`,
    ),
  )
}
const image = async (dir: string, n: number) => {
  await mkdir(join(dir, 'assets'), { recursive: true })
  await writeFile(
    join(dir, `assets/img${n}.svg`),
    `<svg xmlns="http://www.w3.org/2000/svg"><title>${n}</title></svg>`,
  )
}
const setCss = (dir: string, css: number) =>
  writeFile(
    join(dir, 'culm.json'),
    JSON.stringify({ plugins: [], out: 'dist', limits: { css } }),
  )
const built = (dir: string, page: string) =>
  readFile(join(dir, 'dist', page, 'index.html'), 'utf8')
/** The measured page carries `data-id` on each node so a finding can name it; the built page does not. Nothing else differs. */
const plain = (h: string | undefined) =>
  (h ?? '').replace(/ data-id="[^"]*"/g, '')
const SENTENCE = 'The folder changed while it was read; run it again.'

// site-basic's home page is 2,868 B of CSS counted against the limit (3,068 B with the skip link rule, which the limit does not count; 2,945 B before Task 1.33 shared rules of one body): 2867 puts it, and only it, over
const LOW = 2867

for (const jsonOps of [true, false]) {
  const profile = jsonOps ? 'culm mcp' : 'culm mcp --full'

  test(`measure, render and build use one snapshot after a row change (${profile})`, async () => {
    const { dir, call, html } = await open(jsonOps)
    await edit(dir, 'data/menu.json', 'Sourdough', 'NewRow1')
    const m = await call('measure', { pages: ['menu'] })
    assert.equal(m.error, false, JSON.stringify(m.json))
    assert.ok(html['/menu']!.includes('NewRow1'))
    const b = await call('build')
    assert.equal(b.error, false, JSON.stringify(b.json))
    assert.equal(plain(html['/menu']), await built(dir, 'menu'))
    assert.equal(m.json.build, b.json.build)
    // the next row change is the next measure, and the render serves it too
    await edit(dir, 'data/menu.json', 'NewRow1', 'NewRow2')
    delete html['/menu']
    const r = await call('render', { page: 'menu', out: 'shots/menu.png' })
    assert.equal(r.error, false, JSON.stringify(r.json))
    assert.ok(
      Object.values(html).some(h => h.includes('NewRow2')),
      'the render served the row as it is now',
    )
    await call('measure', { pages: ['menu'] })
    const b2 = await call('build')
    assert.equal(plain(html['/menu']), await built(dir, 'menu'))
    assert.ok(html['/menu']!.includes('NewRow2'))
    assert.notEqual(b2.json.build, b.json.build)
  })

  test(`measure, render and build use one snapshot after a limit change by hand (${profile})`, async () => {
    const { dir, call } = await open(jsonOps)
    const before = (await call('describe')).json.ceilings.page.css
    assert.notEqual(before, LOW)
    await setCss(dir, LOW)
    assert.equal((await call('describe')).json.ceilings.page.css, LOW)
    const m = await call('measure', { pages: ['home'] })
    assert.equal(m.error, false, JSON.stringify(m.json))
    const over = m.json.findings.filter((f: { message: string }) =>
      /CSS/i.test(f.message),
    )
    assert.equal(over.length, 1, JSON.stringify(m.json))
    const b = await call('build')
    assert.equal(b.error, true, JSON.stringify(b.json))
    assert.ok(
      b.json.problems.some(
        (p: { message: string }) => p.message === over[0].message,
      ),
      `${JSON.stringify(b.json.problems)} vs ${over[0].message}`,
    )
    // raised again, the finding and the refusal both go
    await setCss(dir, 30000)
    assert.equal((await call('describe')).json.ceilings.page.css, 30000)
    const again = await call('measure', { pages: ['home'] })
    assert.equal(
      again.json.findings.filter((f: { message: string }) =>
        /CSS/i.test(f.message),
      ).length,
      0,
    )
    assert.equal((await call('build')).error, false)
  })

  test(`measure, render and build use one snapshot after an asset is added (${profile})`, async () => {
    const { dir, call } = await open(jsonOps)
    const one = await call('measure', { pages: ['menu'] })
    const b1 = await call('build')
    assert.equal(one.json.build, b1.json.build)
    await mkdir(join(dir, 'assets'))
    await writeFile(
      join(dir, 'assets/loaf.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg"/>',
    )
    const two = await call('measure', { pages: ['menu'] })
    const b2 = await call('build')
    assert.equal(b2.error, false, JSON.stringify(b2.json))
    assert.notEqual(two.json.build, one.json.build)
    assert.equal(two.json.build, b2.json.build)
  })

  test(`two clients on one folder see each other's limit and row change (${profile})`, async () => {
    const a = await open(jsonOps)
    const b = await open(jsonOps, a.dir)
    await setCss(a.dir, LOW)
    assert.equal((await b.call('describe')).json.ceilings.page.css, LOW)
    await edit(a.dir, 'data/menu.json', 'Sourdough', 'NewRow1')
    const m = await b.call('measure', { pages: ['menu'] })
    assert.equal(m.error, false, JSON.stringify(m.json))
    assert.ok(b.html['/menu']!.includes('NewRow1'))
    await setCss(a.dir, 30000)
    const built = await a.call('build')
    assert.equal(built.error, false, JSON.stringify(built.json))
    assert.equal(
      (await b.call('measure', { pages: ['menu'] })).json.build,
      built.json.build,
    )
  })

  test(`a change during the read is a stale error, not mixed content (${profile})`, async () => {
    const { dir, options, call, html } = await open(jsonOps)
    const head = options.store.head.bind(options.store)
    let arm: (() => Promise<void>) | undefined
    options.store.head = async s => {
      const h = await head(s)
      const go = arm
      arm = undefined
      await go?.()
      return h
    }
    let row = 'Sourdough'
    const change = () => {
      const was = row
      row = `${row}x`
      return edit(dir, 'data/menu.json', was, row)
    }
    const stale = (r: Awaited<ReturnType<Call>>) => {
      assert.equal(r.error, true, JSON.stringify(r.json))
      assert.equal(r.json.problems[0].code, 'REVISION_CONFLICT')
      assert.equal(r.json.problems[0].message, SENTENCE)
    }
    for (const [name, args] of [
      ['measure', { pages: ['menu'] }],
      ['render', { page: 'menu', out: 'shots/menu.png' }],
      ['describe', {}],
      ['build', {}],
    ] as const) {
      arm = change
      for (const k of Object.keys(html)) delete html[k]
      stale(await call(name, args))
      assert.deepEqual(html, {}, `${name} served nothing`)
    }
    // run again, it reads the folder as it is now
    const m = await call('measure', { pages: ['menu'] })
    assert.equal(m.error, false, JSON.stringify(m.json))
  })

  test(`a change between the project read and the media read is a stale error, not mixed content (${profile})`, async () => {
    const { dir, call, html, pause } = await open(jsonOps)
    let n = 0
    const changes = {
      'a row, after the project was read': ['project', () => row(dir, ++n)],
      'an image, after the project was read': [
        'project',
        () => image(dir, ++n),
      ],
      'a row and its image together': [
        'project',
        async () => {
          await row(dir, ++n)
          await image(dir, n)
        },
      ],
      'a row, after the media was read': ['media', () => row(dir, ++n)],
    } as const
    for (const [name, [step, change]] of Object.entries(changes))
      for (const [tool, args] of [
        ['measure', { pages: ['menu'] }],
        ['render', { page: 'menu', out: 'shots/menu.png' }],
        ['describe', {}],
        ['build', {}],
      ] as const) {
        pause[step] = change
        for (const k of Object.keys(html)) delete html[k]
        const r = await call(tool, args)
        assert.equal(
          r.error,
          true,
          `${tool}, ${name}: ${JSON.stringify(r.json)}`,
        )
        assert.equal(
          r.json.problems[0].code,
          'REVISION_CONFLICT',
          `${tool}, ${name}: ${JSON.stringify(r.json)}`,
        )
        assert.equal(r.json.problems[0].message, SENTENCE)
        assert.deepEqual(html, {}, `${tool} served nothing`)
      }
    // run again, it reads the folder as it is now
    const m = await call('measure', { pages: ['menu'] })
    assert.equal(m.error, false, JSON.stringify(m.json))
  })

  test(`a commit under way while the folder is read is a stale error, not mixed content (${profile})`, async () => {
    const { dir, options, call, html } = await open(jsonOps)
    const head = options.store.head.bind(options.store)
    const journal = join(dir, '.culm/journal.json')
    let arm = false
    options.store.head = async s => {
      const h = await head(s)
      if (arm) {
        // a commit that wrote its journal after the head's check and has not renamed every file yet
        await mkdir(join(dir, '.culm'), { recursive: true })
        await writeFile(journal, '{"paths":[],"sums":{}}')
      }
      return h
    }
    for (const [name, args] of [
      ['measure', { pages: ['menu'] }],
      ['render', { page: 'menu', out: 'shots/menu.png' }],
      ['describe', {}],
      ['build', {}],
    ] as const) {
      arm = true
      const r = await call(name, args)
      assert.equal(r.error, true, `${name}: ${JSON.stringify(r.json)}`)
      assert.equal(r.json.problems[0].code, 'REVISION_CONFLICT')
      assert.equal(r.json.problems[0].message, SENTENCE)
      assert.deepEqual(html, {}, `${name} served nothing`)
      arm = false
      await rm(journal, { force: true })
    }
    const m = await call('measure', { pages: ['menu'] })
    assert.equal(m.error, false, JSON.stringify(m.json))
  })

  test(`a damaged commit journal is refused with a sentence that names it, not "run it again" (${profile})`, async () => {
    const { dir, call, html } = await open(jsonOps)
    const journal = join(dir, '.culm/journal.json')
    await mkdir(join(dir, '.culm'), { recursive: true })
    // a commit writes its journal whole, so a file that is not JSON is damage, not a commit under way
    await writeFile(journal, '{not json')
    for (const [name, args] of [
      ['measure', { pages: ['menu'] }],
      ['render', { page: 'menu', out: 'shots/menu.png' }],
      ['describe', {}],
      ['build', {}],
    ] as const) {
      const r = await call(name, args)
      assert.equal(r.error, true, `${name}: ${JSON.stringify(r.json)}`)
      assert.equal(r.json.problems[0].code, 'INVALID_DOCUMENT')
      assert.equal(
        r.json.problems[0].message,
        'The commit journal .culm/journal.json is damaged and cannot be read, so the folder was not read. Check that your files are as you want them, delete that file, then run it again.',
      )
      assert.notEqual(r.json.problems[0].message, SENTENCE)
      assert.deepEqual(html, {}, `${name} served nothing`)
    }
    await rm(journal)
    const m = await call('measure', { pages: ['menu'] })
    assert.equal(m.error, false, JSON.stringify(m.json))
  })

  test(`a spread options object still measures the live row (${profile})`, async () => {
    const dir = await copyFixture('site-basic')
    const options = await folderMcpOptions(dir, await openProject(dir))
    const { html, browser } = capturing()
    const call = await connectClient(
      createMcpServer({ ...options, jsonOps, browser }),
    )
    await edit(dir, 'data/menu.json', 'Sourdough', 'NewRow1')
    const m = await call('measure', { pages: ['menu'] })
    assert.equal(m.error, false, JSON.stringify(m.json))
    assert.ok(html['/menu']!.includes('NewRow1'))
  })
}

/** A server over a folder that already has history, and the revision it holds; `about` is hand-edited by `hand`. */
async function withHistory() {
  const o = await open(true)
  const insert = (id: string) => ({
    page: 'home',
    ops: [{ op: 'insert', node: { kind: 'text', id, text: id } }],
  })
  const first = await o.call('write', {
    baseRevision: (await o.call('describe')).json.revision,
    ...insert('one'),
  })
  assert.equal(first.error, false, JSON.stringify(first.json))
  const about = join(o.dir, 'pages/about.json')
  let n = 0
  const hand = async () =>
    writeFile(
      about,
      (await readFile(about, 'utf8')).replace(
        /"title": "[^"]*"/,
        `"title": "By hand ${++n}"`,
      ),
    )
  return { ...o, insert, hand, n: first.json.revision as number }
}
const OUTSIDE = /changed outside this session/

test('a describe that fails does not count as a read of the edit it named', async () => {
  const { options, call, insert, hand, n } = await withHistory()
  await hand()
  options.snapshot = () =>
    Promise.reject(new Error('the folder cannot be read'))
  const failed = await call('describe')
  assert.equal(failed.error, true, JSON.stringify(failed.json))
  // the edit was named n + 1 and never read: a write from it is blind, and the store refuses it
  const w = await call('write', { baseRevision: n + 1, ...insert('two') })
  assert.equal(w.error, true, JSON.stringify(w.json))
  assert.equal(w.json.problems[0].code, 'REVISION_CONFLICT')
  assert.match(w.json.problems[0].message, OUTSIDE)
})

test('a describe whose head is refused as stale leaves the marker of a read that completed meanwhile', async () => {
  const { options, call, insert, hand, n } = await withHistory()
  await hand()
  const head = options.store.head.bind(options.store)
  let arm = false
  options.store.head = async s => {
    const h = await head(s)
    if (!arm) return h
    arm = false
    // the describe has its head; a person saves again and a find reads the folder as it is now
    await hand()
    const f = await call('find', { query: 'about' })
    assert.equal(f.error, false, JSON.stringify(f.json))
    return h
  }
  arm = true
  const stale = await call('describe')
  assert.equal(stale.error, true, JSON.stringify(stale.json))
  assert.equal(stale.json.problems[0].message, SENTENCE)
  // the find read n + 2: its marker stands, so a write from n + 2 is not blind
  const w = await call('write', { baseRevision: n + 2, ...insert('two') })
  assert.equal(w.error, false, JSON.stringify(w.json))
})

test('a describe whose reply cannot be built is not a read of the edit it named', async () => {
  const { options, insert, hand, n } = await withHistory()
  await hand()
  // the compact profile redacts the document it shows: one that throws leaves an error and no read
  const call = await connectClient(
    createMcpServer({
      ...options,
      jsonOps: true,
      redact: () => {
        throw new Error('redaction failed')
      },
    }),
  )
  // the same folder, as another session's: its first describe names the edit and fails
  const failed = await call('describe')
  assert.equal(failed.error, true, JSON.stringify(failed.json))
  const w = await call('write', { baseRevision: n + 1, ...insert('two') })
  assert.equal(w.error, true, JSON.stringify(w.json))
  assert.match(w.json.problems[0].message, OUTSIDE)
})

test('a read that is refused does not count as a read of the edit it named', async () => {
  const { call, insert, hand, n } = await withHistory()
  await hand()
  // the edit is named n + 1 by this head read, and the reply is a refusal that shows none of it
  const refused = await call('find', { selector: '[[' })
  assert.equal(refused.error, true, JSON.stringify(refused.json))
  const w = await call('write', { baseRevision: n + 1, ...insert('two') })
  assert.equal(w.error, true, JSON.stringify(w.json))
  assert.match(w.json.problems[0].message, OUTSIDE)
  // a read that shows it counts
  assert.equal((await call('find', { query: 'about' })).error, false)
  const ok = await call('write', { baseRevision: n + 1, ...insert('two') })
  assert.equal(ok.error, false, JSON.stringify(ok.json))
})

test('a describe whose head arrives after a newer describe finished does not replace its marker', async () => {
  const { options, call, insert, hand, n } = await withHistory()
  // a host with no snapshot has nothing to refuse the older head as stale
  ;(options as { snapshot?: unknown }).snapshot = undefined
  const head = options.store.head.bind(options.store)
  let hold = true
  let reached!: () => void
  const atGate = new Promise<void>(r => (reached = r))
  let release!: () => void
  const gate = new Promise<void>(r => (release = r))
  options.store.head = async s => {
    const h = await head(s)
    if (hold) {
      hold = false
      reached()
      await gate
    }
    return h
  }
  await hand()
  const older = call('describe')
  await atGate
  await hand()
  assert.equal((await call('describe')).json.revision, n + 2)
  release()
  assert.equal((await older).json.revision, n + 1)
  const w = await call('write', { baseRevision: n + 2, ...insert('two') })
  assert.equal(w.error, false, JSON.stringify(w.json))
})

test('of two describes under way together, the newer head is the marker whichever finishes first', async () => {
  const { options, call, insert, hand, n } = await withHistory()
  const gate = () => {
    let open!: () => void
    const promise = new Promise<void>(r => (open = r))
    return { promise, open }
  }
  const reached = [gate(), gate()]
  const held = [gate(), gate()]
  const snapshot = options.snapshot!.bind(options)
  let turn = 0
  // each describe's snapshot is whole, then waits: both have their heads before either marks a read
  options.snapshot = async h => {
    const i = turn++
    const s = await snapshot(h)
    reached[i]!.open()
    await held[i]!.promise
    return s
  }
  await hand()
  const first = call('describe')
  await reached[0]!.promise
  await hand()
  const second = call('describe')
  await reached[1]!.promise
  // the older head finishes first, the newer second
  held[0]!.open()
  assert.equal((await first).json.revision, n + 1)
  held[1]!.open()
  assert.equal((await second).json.revision, n + 2)
  const w = await call('write', { baseRevision: n + 2, ...insert('two') })
  assert.equal(w.error, false, JSON.stringify(w.json))
})

test('a commit that finishes during the final scan is a stale error, with and without a history, and a folder nobody commits to is not', async () => {
  const history = await withHistory()
  // the folder has a history: a commit records its head and removes its journal while the last scan runs, and no file it read has changed
  const head = join(history.dir, '.culm/head')
  const was = await readFile(head, 'utf8')
  // an unchanged folder is no conflict
  assert.equal((await history.call('describe')).error, false)
  assert.equal(
    (await history.call('measure', { pages: ['menu'] })).error,
    false,
  )
  for (const tool of ['describe', 'measure', 'build'] as const) {
    history.pause.media = () => writeFile(head, `${Number(was) + 1}\n`)
    const r = await history.call(
      tool,
      tool === 'measure' ? { pages: ['menu'] } : {},
    )
    await writeFile(head, was)
    assert.equal(r.error, true, `${tool}: ${JSON.stringify(r.json)}`)
    assert.equal(r.json.problems[0].message, SENTENCE)
  }
  // no history: the first commit creates the head while the last scan runs
  const bare = await open(true)
  const created = join(bare.dir, '.culm/head')
  bare.pause.media = async () => {
    await mkdir(join(bare.dir, '.culm'), { recursive: true })
    await writeFile(created, '1\n')
  }
  const r = await bare.call('describe')
  await rm(join(bare.dir, '.culm'), { recursive: true, force: true })
  assert.equal(r.error, true, JSON.stringify(r.json))
  assert.equal(r.json.problems[0].message, SENTENCE)
  assert.equal((await bare.call('describe')).error, false)
})

test('a real commit by another server during the reads is a stale error, and the next run reads the folder after it', async () => {
  const a = await open(true)
  const b = await open(true, a.dir)
  const rev = (await b.call('describe')).json.revision as number
  a.pause.media = async () => {
    const w = await b.call('write', {
      baseRevision: rev,
      page: 'home',
      ops: [{ op: 'insert', node: { kind: 'text', id: 'late', text: 'late' } }],
    })
    assert.equal(w.error, false, JSON.stringify(w.json))
  }
  const stale = await a.call('measure', { pages: ['menu'] })
  assert.equal(stale.error, true, JSON.stringify(stale.json))
  assert.equal(stale.json.problems[0].message, SENTENCE)
  assert.equal((await a.call('measure', { pages: ['menu'] })).error, false)
})

test('the limits op moves the ceiling that measure, describe and build read', async () => {
  const { dir, call, html } = await open(true)
  const first = await call('write', {
    baseRevision: (await call('describe')).json.revision,
    page: 'home',
    ops: [{ op: 'update', id: 'intro', text: 'Mine' }],
  })
  assert.equal(first.error, false, JSON.stringify(first.json))
  const w = await call('write', {
    baseRevision: first.json.revision,
    ops: [{ op: 'limits', css: LOW }],
  })
  assert.equal(w.error, false, JSON.stringify(w.json))
  assert.equal((await call('describe')).json.ceilings.page.css, LOW)
  const m = await call('measure', { pages: ['home'] })
  assert.equal(
    m.json.findings.filter((f: { message: string }) => /CSS/i.test(f.message))
      .length,
    1,
    JSON.stringify(m.json),
  )
  assert.equal((await call('build')).error, true)
  assert.ok(html['/']!.length > 0)
  assert.equal(
    await readFile(join(dir, 'culm.json'), 'utf8').then(t =>
      t.includes(String(LOW)),
    ),
    true,
  )
})

test('measure names the same build as build for a site that uses an approved package', async () => {
  const { call } = await open(true, await approvedShop())
  const m = await call('measure', { pages: ['about'] })
  assert.equal(m.error, false, JSON.stringify(m.json))
  const b = await call('build')
  assert.equal(b.error, false, JSON.stringify(b.json))
  assert.match(b.json.build, /^[0-9a-f]{64}$/)
  assert.equal(m.json.build, b.json.build)
})

test('measure warns, as culm check does, of an accept of a package that was left out', async () => {
  const files = await fixtureFiles()
  const piece = JSON.parse(files.get('price-table.json')!)
  piece.root.accept = { contrast: 'The author likes it faint.' }
  files.set('price-table.json', JSON.stringify(piece))
  const dir = await withShop(files)
  await bindShop(dir)
  await useShop(dir)
  assert.ok((await approvePackage(dir, 'shop', yes)).ok)
  const m = await (await open(true, dir)).call('measure', { pages: ['about'] })
  assert.match(m.json.warning, /"shop" accepts findings of culm check/)
  const plain = await (
    await open(true, await approvedShop())
  ).call('measure', { pages: ['about'] })
  assert.equal(plain.json.warning, undefined)
})

test('a package the site uses that is changed and approved again after the session began is refused, with a next step that fits in a write reply', async () => {
  const dir = await approvedShop()
  const { call } = await open(true, dir)
  assert.equal((await call('measure', { pages: ['about'] })).error, false)
  assert.equal((await call('describe')).error, false)
  const file = join(dir, 'packages/shop/price-table.json')
  await writeFile(file, (await readFile(file, 'utf8')) + '\n')
  // changed, not yet approved again: the next step is to approve it
  const changed = await call('measure', { pages: ['about'] })
  assert.equal(changed.error, true, JSON.stringify(changed.json))
  assert.match(
    changed.json.problems[0].message,
    /^The package "shop" is no longer as approved\. The folder was not read; run culm approve shop, then start the MCP server again \(a host builds its options again\)\.$/,
  )
  const again = await approvePackage(dir, 'shop', yes)
  assert.ok(again.ok, JSON.stringify(again))
  for (const [tool, args] of [
    ['measure', { pages: ['about'] }],
    ['render', { page: 'about', out: 'shots/about.png' }],
    ['build', {}],
    ['describe', {}],
  ] as const) {
    const r = await call(tool, args)
    assert.equal(r.error, true, `${tool}: ${JSON.stringify(r.json)}`)
    assert.equal(r.json.problems[0].code, 'POLICY_VIOLATION')
    assert.equal(
      r.json.problems[0].message,
      'The package "shop" changed after this session began. The folder was not read; start the MCP server again (a host builds its options again) to use it.',
    )
    assert.ok(r.json.problems[0].message.length < 160)
  }
  // a server started now has the new package
  const fresh = await open(true, dir)
  const m = await fresh.call('measure', { pages: ['about'] })
  assert.equal(m.error, false, JSON.stringify(m.json))
  assert.equal((await fresh.call('build')).json.build, m.json.build)
})

test('a write whose measure is refused for a changed package says what was not read, next to its committed revision', async () => {
  const dir = await approvedShop()
  const { call } = await open(true, dir)
  const n = (await call('describe')).json.revision as number
  const file = join(dir, 'packages/shop/price-table.json')
  await writeFile(file, (await readFile(file, 'utf8')) + '\n')
  const again = await approvePackage(dir, 'shop', yes)
  assert.ok(again.ok, JSON.stringify(again))
  const w = await call('write', {
    baseRevision: n,
    page: 'home',
    ops: [{ op: 'insert', node: { kind: 'text', id: 'one', text: 'one' } }],
    measure: true,
  })
  assert.equal(w.error, false, JSON.stringify(w.json))
  assert.equal(w.json.revision, n + 1)
  assert.equal(
    w.json.measure.error,
    'The package "shop" changed after this session began. The folder was not read; start the MCP server again (a host builds its options again) to use it.',
  )
  assert.ok(!/Nothing was done/.test(JSON.stringify(w.json)))
})

test('a package the site does not use that is changed and approved again during the session is no refusal', async () => {
  // approved, bound and unused
  const dir = await withShop()
  await bindShop(dir)
  const first = await approvePackage(dir, 'shop', yes)
  assert.ok(first.ok, JSON.stringify(first))
  const { call } = await open(true, dir)
  assert.equal((await call('measure', { pages: ['about'] })).error, false)
  const file = join(dir, 'packages/shop/price-table.json')
  await writeFile(file, (await readFile(file, 'utf8')) + '\n')
  assert.equal((await call('describe')).error, false)
  const again = await approvePackage(dir, 'shop', yes)
  assert.ok(again.ok, JSON.stringify(again))
  for (const tool of ['describe', 'build'] as const)
    assert.equal((await call(tool)).error, false, tool)
  assert.equal((await call('measure', { pages: ['about'] })).error, false)
})

test("the sources culm.json binds a used package to change during the session: refused; an unused package's sources: not", async () => {
  // used, and the site declares a second source to bind it to
  const used = await approvedShop()
  await editJson(
    used,
    'site.json',
    ['liveSources'],
    [
      { name: 'shopProducts', backend: 'api', path: '/products' },
      { name: 'shopOrders', backend: 'api', path: '/orders' },
    ],
  )
  const a = await open(true, used)
  assert.equal((await a.call('measure', { pages: ['about'] })).error, false)
  await editJson(
    used,
    'culm.json',
    ['packages', 'shop', 'sources', 'products'],
    'shopOrders',
  )
  for (const [tool, args] of [
    ['measure', { pages: ['about'] }],
    ['render', { page: 'about', out: 'shots/about.png' }],
    ['build', {}],
    ['describe', {}],
  ] as const) {
    const r = await a.call(tool, args)
    assert.equal(r.error, true, `${tool}: ${JSON.stringify(r.json)}`)
    assert.equal(r.json.problems[0].code, 'POLICY_VIOLATION')
    assert.equal(
      r.json.problems[0].message,
      'The package "shop" changed after this session began. The folder was not read; start the MCP server again (a host builds its options again) to use it.',
    )
  }
  // not used: nothing in the session was built from it
  const idle = await withShop()
  await bindShop(idle)
  await editJson(
    idle,
    'site.json',
    ['liveSources'],
    [
      { name: 'shopProducts', backend: 'api', path: '/products' },
      { name: 'shopOrders', backend: 'api', path: '/orders' },
    ],
  )
  assert.ok((await approvePackage(idle, 'shop', yes)).ok)
  const b = await open(true, idle)
  assert.equal((await b.call('measure', { pages: ['about'] })).error, false)
  await editJson(
    idle,
    'culm.json',
    ['packages', 'shop', 'sources', 'products'],
    'shopOrders',
  )
  for (const tool of ['describe', 'build'] as const)
    assert.equal((await b.call(tool)).error, false, tool)
})

test("a used package's trust changing during the session is refused, framed islands or not, and an unused package's is not", async () => {
  const refused = async (a: Awaited<ReturnType<typeof open>>) => {
    for (const [tool, args] of [
      ['measure', { pages: ['about'] }],
      ['render', { page: 'about', out: 'shots/about.png' }],
      ['build', {}],
      ['describe', {}],
    ] as const) {
      const r = await a.call(tool, args)
      assert.equal(r.error, true, `${tool}: ${JSON.stringify(r.json)}`)
      assert.equal(r.json.problems[0].code, 'POLICY_VIOLATION')
      assert.match(r.json.problems[0].message, /^The package "shop" /, tool)
    }
  }
  // the package's islands are only framed, and a person turns trusted on: the build identity hashes the island's trust, so it is refused
  const framed = await approvedShop()
  const f = await open(true, framed)
  assert.equal((await f.call('measure', { pages: ['about'] })).error, false)
  await editJson(framed, 'culm.json', ['packages', 'shop', 'trusted'], true)
  await refused(f)
  // a page runs the island in the page, and a person takes trusted off
  const dir = await approvedShop({ trusted: true })
  const about = join(dir, 'pages/about.json')
  const text = await readFile(about, 'utf8')
  await writeFile(
    about,
    text.replace(
      '"children": [',
      `"children": [ { "id": "own", "kind": "island", "name": "Own", "props": { "island": "stock", "run": "in-page" },
        "children": [{ "id": "ownfb", "kind": "text", "name": "Fb", "props": { "level": "p", "runs": [{ "text": "wait" }] } }] },`,
    ),
  )
  const a = await open(true, dir)
  assert.equal((await a.call('measure', { pages: ['about'] })).error, false)
  await editJson(dir, 'culm.json', ['packages', 'shop', 'trusted'], undefined)
  await refused(a)
  // not used: nothing in the session was built from it
  const idle = await withShop()
  await bindShop(idle)
  assert.ok((await approvePackage(idle, 'shop', yes)).ok)
  const b = await open(true, idle)
  assert.equal((await b.call('measure', { pages: ['about'] })).error, false)
  await editJson(idle, 'culm.json', ['packages', 'shop', 'trusted'], true)
  for (const tool of ['describe', 'build'] as const)
    assert.equal((await b.call(tool)).error, false, tool)
})

test('a host with its own setLimits and no snapshot sees its ceiling move after the limits op', async () => {
  const call = await connectClient(
    createMcpServer({
      store: memoryStore({ s: { ...emptySite('Ada', LOOK), styles: STYLES } }),
      registry: createRegistry(),
      site: 's',
      data: { rows: {} },
      jsonOps: true,
      setLimits: async () => ({ ok: true as const, revision: 1 }),
    }),
  )
  const d = await call('describe')
  assert.equal(d.json.ceilings.page.css, 40000)
  const w = await call('write', {
    baseRevision: d.json.revision,
    ops: [{ op: 'limits', css: 24000 }],
  })
  assert.equal(w.error, false, JSON.stringify(w.json))
  assert.equal((await call('describe')).json.ceilings.page.css, 24000)
})
