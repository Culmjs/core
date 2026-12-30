import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Limits, SiteDocument } from '@culmjs/core'
import { memoryStore, type SiteStore } from '@culmjs/core/ops'
import { copyFixture } from '../fixtures.ts'
import { openProject } from '../../src/folder/project.ts'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../src/measure/browser.ts'
import {
  ids,
  measureSince,
  runMeasure,
  SETTLE,
  skippedStates,
} from '../../src/measure/run.ts'

const INSTALL = 'npx playwright install chromium'

test('a missing Chromium executable gives MEASUREMENT_INCOMPLETE that names the install command', async () => {
  const empty = await mkdtemp(join(tmpdir(), 'culm-none-'))
  try {
    const r = await openBrowser({
      env: { PLAYWRIGHT_BROWSERS_PATH: empty, PATH: empty },
      home: empty,
      system: [],
    })
    assert.equal(r.ok, false)
    assert.ok(!r.ok)
    assert.equal(r.problems.length, 1)
    assert.equal(r.problems[0]!.code, 'MEASUREMENT_INCOMPLETE')
    assert.ok(r.problems[0]!.message.includes(INSTALL), r.problems[0]!.message)
  } finally {
    await rm(empty, { recursive: true, force: true })
  }
  const named = await openBrowser({ executable: '/nonexistent/chrome' })
  assert.ok(!named.ok)
  assert.equal(named.problems[0]!.code, 'MEASUREMENT_INCOMPLETE')
  assert.ok(named.problems[0]!.message.includes(INSTALL))
})

test('a run with no browser is a report that says every page is incomplete', async () => {
  const p = await openProject(await copyFixture('site-basic'))
  const doc = p.loaded.doc!
  const r = await runMeasure({
    doc,
    registry: p.registry,
    data: p.loaded.data,
    revision: 3,
    executable: '/nonexistent/chrome',
  })
  assert.equal(r.revision, 3)
  assert.match(r.build, /^[0-9a-f]{64}$/)
  assert.deepEqual(r.findings, [])
  assert.deepEqual(r.measured, [])
  assert.deepEqual(r.incomplete.map(i => i.page).sort(), [
    'about',
    'home',
    'menu',
  ])
  for (const i of r.incomplete) {
    assert.equal(i.problem.code, 'MEASUREMENT_INCOMPLETE')
    assert.ok(i.problem.message.includes(INSTALL))
  }
})

test('measureSince with a revision the store does not hold is UNSUPPORTED_CAPABILITY', async () => {
  const p = await openProject(await copyFixture('site-basic'))
  const store = memoryStore({ site: p.loaded.doc! })
  for (const since of [5, -1]) {
    const r = await measureSince({
      store,
      site: 'site',
      since,
      registry: p.registry,
      data: p.loaded.data,
      executable: '/nonexistent/chrome',
    })
    assert.ok(!r.ok, `since ${since}`)
    assert.equal(r.problems.length, 1)
    assert.equal(r.problems[0]!.code, 'UNSUPPORTED_CAPABILITY')
  }
  const none = await measureSince({
    store,
    site: 'nope',
    since: 0,
    registry: p.registry,
    data: p.loaded.data,
  })
  assert.ok(!none.ok)
  assert.equal(none.problems[0]!.code, 'INVALID_DOCUMENT')
})

test('a document that is not a site is incomplete, never a throw', async () => {
  const p = await openProject(await copyFixture('site-basic'))
  const broken = {
    ...p.loaded.doc!,
    pages: undefined,
  } as unknown as SiteDocument
  const r = await runMeasure({
    doc: broken,
    registry: p.registry,
    data: p.loaded.data,
    revision: 1,
    executable: '/nonexistent/chrome',
  })
  assert.deepEqual(r.findings, [])
  assert.equal(r.incomplete.length, 1)
  assert.equal(r.incomplete[0]!.problem.code, 'MEASUREMENT_INCOMPLETE')
})

test('class 1 alone needs no browser: the pages are compiled, a compile problem is found, and the report says nothing was measured', async () => {
  const p = await openProject(await copyFixture('site-basic'))
  const run = (over: object = {}) =>
    runMeasure({
      doc: p.loaded.doc!,
      registry: p.registry,
      data: p.loaded.data,
      revision: 0,
      executable: '/nonexistent/chrome',
      classes: [1],
      states: true,
      ...over,
    })
  const r = await run()
  assert.deepEqual(r.incomplete, [])
  assert.deepEqual(r.findings, [])
  assert.deepEqual(r.measured, [])
  assert.deepEqual(r.compiled!.sort(), ['about', 'home', 'menu'])
  assert.deepEqual(r.skipped, [
    'class 1 only: nothing was measured in a browser',
  ])
  const over = await run({ limits: { css: 10 }, pages: ['home'] })
  assert.deepEqual(
    over.findings.map(f => [f.check, f.page]),
    [['invalid', 'home']],
  )
  assert.equal((await run({ classes: [1, 2] })).incomplete.length, 3)
})

test('skippedStates lists the non-initial states of the page, header, footer and the components they draw, and no others', async () => {
  const p = await openProject(await copyFixture('site-basic'))
  const doc = structuredClone(p.loaded.doc!)
  const st = (name: string) => [{ name, values: ['a', 'b'], initial: 'a' }]
  doc.pages.find(x => x.id === 'home')!.root.state = st('page')
  doc.header.state = st('head')
  doc.footer.state = st('foot')
  const used = doc.components[0]!
  used.root.state = st('used')
  doc.components.push({
    ...structuredClone(used),
    id: 'unused',
    root: {
      ...structuredClone(used.root),
      id: 'unusedroot',
      state: st('unused'),
    },
  })
  assert.deepEqual(skippedStates(doc, 'home').sort(), [
    'state:foot=b',
    'state:head=b',
    'state:page=b',
    'state:used=b',
  ])
  assert.deepEqual(skippedStates(doc, 'about').sort(), [
    'state:foot=b',
    'state:head=b',
    'state:used=b',
  ])
})

test('skippedStates names the site values a page shows, hides or restyles a block by', async () => {
  const p = await openProject(await copyFixture('site-basic'))
  const doc = structuredClone(p.loaded.doc!)
  const root = doc.pages.find(x => x.id === 'home')!.root
  root.style = {
    when: [{ state: 'site.signed', is: 'yes', decl: { hidden: false } }],
  }
  root.showIf = { from: 'value', field: 'plan' }
  assert.deepEqual(skippedStates(doc, 'home').sort(), [
    'value:plan',
    'value:signed=yes',
  ])
  assert.deepEqual(skippedStates(doc, 'about'), [])
})

test('ids names the pages a broken run was asked for, else the readable page ids, else one empty id', () => {
  const doc = { pages: [{ id: 'a' }, { id: 5 }, { id: 'b' }] } as never
  assert.deepEqual(ids({ pages: ['x'], doc } as never), ['x'])
  assert.deepEqual(ids({ doc } as never), ['a', 'b'])
  assert.deepEqual(ids({ doc: {} } as never), [''])
})

test('runMeasure rejects prototype keys passed in widths instead of matching LAYOUT', async () => {
  const p = await openProject(await copyFixture('site-basic'))
  const r = await runMeasure({
    doc: p.loaded.doc!,
    registry: p.registry,
    data: p.loaded.data,
    revision: 0,
    pages: ['home'],
    widths: ['toString' as unknown as number],
    executable: '/nonexistent/chrome',
  })
  assert.ok(
    r.incomplete.some(i => i.problem.message.includes('The width toString')),
    JSON.stringify(r.incomplete),
  )
})

test('measure loads every page under reduced motion and settles it before each probe', async () => {
  const p = await openProject(await copyFixture('site-basic'))
  const log: string[] = []
  const page = {
    blocked: [],
    setReducedMotion: async (r: boolean) =>
      void log.push(`setReducedMotion:${r}`),
    answer: async () => {},
    goto: async () => (log.push('goto'), { ok: true }),
    setScheme: async (s: string) => void log.push(`setScheme:${s}`),
    setViewport: async (w: number) => void log.push(`setViewport:${w}`),
    evaluate: async (src: string) => {
      if (src === SETTLE) return void log.push('evaluate:settle')
      if (src.includes('document.fonts')) return true
      log.push('evaluate:probe')
      throw new Error('stop')
    },
    close: async () => {},
  } as unknown as Page
  const browser = {
    newPage: async () => page,
    close: async () => {},
  } as unknown as Browser
  await runMeasure({
    doc: p.loaded.doc!,
    registry: p.registry,
    data: p.loaded.data,
    revision: 0,
    pages: ['home'],
    widths: [1280],
    browser,
  })
  assert.deepEqual(log.slice(0, 2), ['setReducedMotion:true', 'goto'])
  const scheme = log.findIndex(x => x.startsWith('setScheme'))
  const settle = log.indexOf('evaluate:settle')
  assert.ok(scheme >= 0 && settle > scheme, log.join(' '))
  assert.ok(settle < log.indexOf('evaluate:probe'), log.join(' '))
})

/** A browser that loads any page and finds nothing wrong with it: the findings are the compile's. */
const calm = () => {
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
    screenshot: async () => new Uint8Array(),
    evaluate: async (expr: string) => {
      const m = /\)\(document, window, (\d+)\)$/.exec(expr)
      if (m) return { width: +m[1]!, docWidth: +m[1]!, nodes: [], wide: [] }
      return expr.includes('fonts.ready') ? true : []
    },
  }
  return {
    version: 'Fake/1',
    newPage: async () => page,
    close: async () => {},
  } as unknown as Browser
}

/** Revisions 0 and 1 of the same site, judged by `limits[n]`. */
async function twoRevisions(limits: Record<number, Limits | undefined>) {
  const p = await openProject(await copyFixture('site-basic'))
  const doc = p.loaded.doc!
  const memory = memoryStore({ site: doc })
  await memory.commit('site', {
    expected: 0,
    key: 'k',
    request: '{}',
    doc,
    result: {} as never,
  })
  const store = {
    ...memory,
    limitsAt: async (_site: string, n: number) => limits[n],
  } as SiteStore
  return {
    store,
    run: (more: object = {}) =>
      measureSince({
        store,
        site: 'site',
        since: 0,
        registry: p.registry,
        data: p.loaded.data,
        browser: calm(),
        ...more,
      }),
  }
}

test('measureSince judges the old revision by its own limits', async () => {
  // revision 0 was judged with a ceiling the home page overruns, revision 1 with none: the finding is fixed, whatever the caller passes
  const { run } = await twoRevisions({ 0: { css: 2712 }, 1: {} })
  for (const limits of [{ css: 2712 }, {}, undefined]) {
    const r = await run(limits ? { limits } : {})
    assert.ok(r.ok, JSON.stringify(r))
    assert.equal(r.notCompared, undefined)
    const css = r.comparison.was.filter(w => w.finding.check === 'invalid')
    assert.deepEqual(
      css.map(w => [w.finding.page, w.status]),
      [['home', 'fixed']],
    )
    assert.deepEqual(r.comparison.added, [])
    assert.equal(r.report.findings.filter(f => f.check === 'invalid').length, 0)
  }
  // and the other way round: the head's own ceiling makes it new
  const back = await twoRevisions({ 0: {}, 1: { css: 2712 } })
  const r = await back.run()
  assert.ok(r.ok)
  assert.deepEqual(
    r.comparison.added.map(f => [f.page, f.check]),
    [['home', 'invalid']],
  )
})

test('measureSince with limits it cannot rebuild compares nothing and says so', async () => {
  const { run } = await twoRevisions({ 0: undefined, 1: { css: 2712 } })
  const r = await run()
  assert.ok(r.ok, JSON.stringify(r))
  assert.equal(r.notCompared, 'limits')
  assert.deepEqual(r.comparison, { was: [], added: [] })
  // the head is still measured, by its own limits
  assert.equal(r.report.revision, 1)
  assert.deepEqual(
    r.report.findings.filter(f => f.check === 'invalid').map(f => f.page),
    ['home'],
  )
})

test('measureSince with a head whose limits it cannot rebuild compares nothing, whatever limits the caller passes', async () => {
  const { run } = await twoRevisions({ 0: {}, 1: undefined })
  const r = await run({ limits: { css: 2712 } })
  assert.ok(r.ok, JSON.stringify(r))
  assert.equal(r.notCompared, 'limits')
  assert.deepEqual(r.comparison, { was: [], added: [] })
  assert.equal(r.report.revision, 1)
})

test('runMeasure decodes asset URLs per segment (rejecting %2F/%5C) and includes favicon in build identity', async () => {
  const p = await openProject(await copyFixture('site-basic'))
  const doc = p.loaded.doc!
  let capturedAnswer:
    | ((
        url: string,
      ) => Promise<{ type: string; body: string | Uint8Array } | undefined>)
    | undefined
  const fakeBrowser: Browser = {
    version: 'Fake/1',
    close: async () => {},
    newPage: async () =>
      ({
        close: async () => {},
        blocked: [],
        errors: [],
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
        capture: async () => new Uint8Array(),
        evaluate: async (expr: string) =>
          expr.includes('fonts.ready')
            ? true
            : /\)\(document, window, (\d+)\)$/.test(expr)
              ? { width: 1280, docWidth: 1280, wide: [], nodes: [] }
              : [],
      }) as unknown as Page,
  }
  const r1 = await runMeasure({
    doc,
    registry: p.registry,
    data: p.loaded.data,
    revision: 0,
    pages: ['home'],
    widths: [1280],
    themes: ['light'],
    directions: ['ltr'],
    browser: fakeBrowser,
    assets: async path =>
      path === 'assets/sub/a.png' ? new Uint8Array([1]) : undefined,
  })
  assert.ok(capturedAnswer)
  assert.ok(await capturedAnswer!('https://site.culm.invalid/assets/sub/a.png'))
  assert.equal(
    await capturedAnswer!('https://site.culm.invalid/assets/sub%2Fa.png'),
    undefined,
  )
  assert.equal(
    await capturedAnswer!('https://site.culm.invalid/assets/sub%5Ca.png'),
    undefined,
  )

  const r2 = await runMeasure({
    doc,
    registry: p.registry,
    data: p.loaded.data,
    revision: 0,
    pages: ['home'],
    widths: [1280],
    themes: ['light'],
    directions: ['ltr'],
    favicon: 'favicon.ico',
    browser: fakeBrowser,
  })
  assert.notEqual(r1.build, r2.build, 'favicon changes measure build identity')

  // explicit undefined tracker fields normalize away and hash identically to omitted trackers
  const r3 = await runMeasure({
    doc,
    registry: p.registry,
    data: p.loaded.data,
    revision: 0,
    pages: ['home'],
    widths: [1280],
    themes: ['light'],
    directions: ['ltr'],
    trackers: { analytics: undefined, head: undefined },
    browser: fakeBrowser,
  })
  assert.equal(
    r3.build,
    r1.build,
    'explicit undefined tracker keys do not alter build identity',
  )
})
