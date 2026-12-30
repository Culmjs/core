import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  API_VERSION,
  type Plugin,
  type PluginCheckInput,
  type PluginHit,
} from '@culmjs/core'
import type { Report } from '@culmjs/core/measure'
import { copyFixture } from '../__tests__/fixtures.ts'
import { openProject, type Project } from '../src/folder/project.ts'
import { openBrowser, type Browser } from '../src/measure/browser.ts'
import { runMeasure, type MeasureInput } from '../src/measure/run.ts'

let browser: Browser
let project: Project
let dir: string
let plain: Report
// the home page alone, to compare a run with a plug-in against
let home: Report
before(async () => {
  const o = await openBrowser()
  assert.ok(o.ok, o.ok ? '' : JSON.stringify(o.problems))
  browser = o.browser
  dir = await copyFixture('site-basic')
  project = await openProject(dir)
  plain = await runMeasure(input())
  home = await runMeasure(input({ pages: ['home'] }))
})
after(async () => {
  await browser?.close()
})

const input = (over: Partial<MeasureInput> = {}): MeasureInput => ({
  doc: project.loaded.doc!,
  registry: project.registry,
  data: project.loaded.data,
  revision: 0,
  browser,
  assets: async p => readFile(join(dir, p)).catch(() => undefined),
  ...over,
})

// each [data-id] and its font size in px
const SIZES = `(doc, win, cell) => [...doc.querySelectorAll('[data-id]')].map(e => [e.getAttribute('data-id'), parseFloat(win.getComputedStyle(e).fontSize)])`
// the node with the largest font size at each width
const largest = (i: PluginCheckInput): PluginHit[] =>
  i.probe.map(({ width, data }) => {
    const [id, px] = (data as [string, number][]).reduce((a, b) =>
      b[1] > a[1] ? b : a,
    )
    return {
      rule: 'largest',
      nodes: [id],
      width,
      theme: 'light',
      observed: px,
      expected: 'none',
      message: `"${id}" has the largest text, ${px}px.`,
    }
  })
const toy = (
  code: string,
  checks: (i: PluginCheckInput) => PluginHit[] = largest,
): Plugin => ({
  name: 'toy',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'in-page',
  styles: { namespace: 'toy', colors: [], shadows: [] },
  measure: { probe: { code }, rules: { largest: { class: 2 } }, checks },
})
// the site's own registry, read afresh so the shared one stays without the toy
const measureWith = async (
  plugin: Plugin,
  over: Partial<MeasureInput> = {},
  ...more: Plugin[]
) => {
  const { registry } = await openProject(dir, { cache: false })
  for (const p of [plugin, ...more]) registry.use(p)
  assert.equal(registry.measures().length, 1 + more.length)
  return runMeasure(input({ registry, pages: ['home'], ...over }))
}
// a plug-in with checks and no probe, in another namespace
const quiet: Plugin = {
  name: 'quiet',
  version: 2,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  styles: { namespace: 'quiet', colors: [], shadows: [] },
  measure: { rules: { none: { class: 2 } }, checks: () => [] },
}
const core = (r: Report) => r.findings.filter(f => !f.check.includes('.'))

test('a site with no measure plug-in has the report it had before plug-in probes', async () => {
  const golden = JSON.parse(
    await readFile(
      new URL('./fixtures/site-basic.report.json', import.meta.url),
      'utf8',
    ),
  )
  const rest: Partial<Report> = { ...plain }
  delete rest.browser
  // the build identity moves with every shipped script, which is no change to what was measured
  assert.match(plain.build, /^[0-9a-f]{64}$/)
  delete rest.build
  assert.deepEqual(rest, golden)
  assert.equal('plugins' in plain, false)
})

test('a run of class 3 takes no picture, opens no second page and leaves out a plug-in with no rule of class 3', async () => {
  // words over a gradient are read from a picture
  const doc = structuredClone(project.loaded.doc!)
  const { root } = doc.pages.find(p => p.id === 'home')!
  root.style = {
    ...root.style,
    base: {
      ...root.style?.base,
      gradient: {
        angle: 90,
        stops: [
          { color: '#ffffff', at: 0 },
          { color: '#eeeeee', at: 100 },
        ],
      },
    },
  }
  let shots = 0
  let pages = 0
  const counting: Browser = {
    ...browser,
    newPage: async () => {
      pages++
      const p = await browser.newPage()
      const { screenshot } = p
      p.screenshot = async (...a) => {
        shots++
        return screenshot.apply(p, a)
      }
      return p
    },
  }
  const run = async (classes: (1 | 2 | 3)[]) => {
    shots = pages = 0
    const r = await measureWith(
      toy(`() => { throw new Error('probe broke') }`),
      { doc, classes, browser: counting, states: true },
    )
    return { r, shots, pages }
  }
  const two = await run([2])
  assert.ok(two.shots > 0)
  assert.equal(two.r.incomplete.length, 3)
  const three = await run([3])
  assert.equal(three.shots, 0)
  assert.equal(three.pages, 1)
  assert.deepEqual(three.r.incomplete, [])
  assert.deepEqual(three.r.measured, home.measured)
  const all = await runMeasure(
    input({ doc, pages: ['home'], classes: [1, 2, 3] }),
  )
  assert.deepEqual(
    core(three.r),
    all.findings.filter(f => f.class === 3),
  )
})

test("a plug-in's probe output reaches its checks, and its findings are in the report beside core's", async () => {
  const r = await measureWith(toy(SIZES))
  assert.deepEqual(r.plugins, [{ name: 'toy', version: 1 }])
  assert.deepEqual(r.incomplete, [])
  const mine = r.findings.filter(f => f.check === 'toy.largest')
  assert.deepEqual(
    mine.map(f => f.width).sort(),
    [1280, 390, 834],
    JSON.stringify(mine),
  )
  for (const f of mine) {
    assert.equal(typeof f.observed, 'number')
    assert.ok((f.observed as number) > 0)
  }
  assert.deepEqual(core(r), core(home))
  assert.deepEqual(r.measured, home.measured)
})

for (const [what, code, why] of [
  ['throws', `() => { throw new Error('probe broke') }`, 'probe broke'],
  [
    'runs past 2 s',
    `() => new Promise(r => setTimeout(() => r(1), 5000))`,
    'ran past 2000 ms',
  ],
  ['loops forever', `() => { while (true) {} }`, 'ran past 2000 ms'],
  ['returns 600 KB', `() => 'x'.repeat(600000)`, 'over 524288 bytes'],
] as const)
  test(`a probe that ${what} makes each width incomplete, naming the plug-in, and core's findings stay the same`, async () => {
    const r = await measureWith(toy(code))
    assert.deepEqual(core(r), core(home))
    assert.deepEqual(r.measured, home.measured)
    assert.equal(r.findings.filter(f => f.check.includes('.')).length, 0)
    assert.deepEqual(
      r.incomplete.map(i => [i.page, i.dir, i.width, i.plugin, i.problem.code]),
      [390, 834, 1280].map(w => [
        'home',
        'ltr',
        w,
        'toy',
        'MEASUREMENT_INCOMPLETE',
      ]),
      JSON.stringify(r.incomplete),
    )
    for (const i of r.incomplete) {
      assert.match(i.problem.message, /^Plug-in "toy" probe at \d+: /)
      assert.ok(i.problem.message.includes(why), i.problem.message)
      assert.equal(i.namespace, 'toy')
    }
  })

test('a plug-in whose probe failed is still listed in the report plug-ins, with its incomplete entries', async () => {
  const failed = await measureWith(
    toy(`() => { throw new Error('probe broke') }`),
    {},
    quiet,
  )
  assert.deepEqual(failed.plugins, [
    { name: 'toy', version: 1 },
    { name: 'quiet', version: 2 },
  ])
  assert.equal(failed.incomplete.length, 3, JSON.stringify(failed.incomplete))
  assert.ok(failed.incomplete.every(i => i.plugin === 'toy'))
  const ran = await measureWith(toy(SIZES), {}, quiet)
  assert.deepEqual(ran.plugins, [
    { name: 'toy', version: 1 },
    { name: 'quiet', version: 2 },
  ])
})

test('with no theme to run the probe in, each plug-in with a probe is incomplete and all are still listed', async () => {
  const r = await measureWith(toy(SIZES), { themes: [] }, quiet)
  assert.deepEqual(r.incomplete, [
    {
      page: 'home',
      dir: 'ltr',
      plugin: 'toy',
      namespace: 'toy',
      problem: {
        code: 'MEASUREMENT_INCOMPLETE',
        message:
          'Plug-in "toy" probe: the run measured no theme, so the probe did not run. Measure with the light or dark theme.',
      },
    },
  ])
  assert.deepEqual(r.plugins, [
    { name: 'toy', version: 1 },
    { name: 'quiet', version: 2 },
  ])
})

test('a probe that threw in time, whose answer reaches the runner after 2000 ms, is labelled as its own throw, not as running past the limit', async () => {
  // the page's answer to a probe comes late, as a slow machine would give it
  const slow: Browser = new Proxy(browser, {
    get: (b, k) =>
      k === 'newPage'
        ? async () =>
            new Proxy(await b.newPage(), {
              get: (p, k2) =>
                k2 === 'evaluate'
                  ? async (code: string, ...rest: unknown[]) => {
                      if (!code.includes('ran past'))
                        return p.evaluate(code, ...(rest as []))
                      await new Promise(r => setTimeout(r, 2100))
                      throw new Error('probe broke')
                    }
                  : Reflect.get(p, k2),
            })
        : Reflect.get(b, k),
  })
  const r = await measureWith(toy(SIZES), { browser: slow, widths: [1280] })
  assert.deepEqual(
    r.incomplete.map(i => i.problem.message),
    ['Plug-in "toy" probe at 1280: probe broke'],
  )
})

test('checks that throw make the page and direction incomplete, naming the plug-in', async () => {
  const r = await measureWith(
    toy(SIZES, () => {
      throw new Error('checks broke')
    }),
  )
  assert.deepEqual(core(r), core(home))
  assert.deepEqual(r.incomplete, [
    {
      page: 'home',
      dir: 'ltr',
      plugin: 'toy',
      namespace: 'toy',
      problem: {
        code: 'MEASUREMENT_INCOMPLETE',
        message: 'Plug-in "toy" checks: checks broke',
      },
    },
  ])
})

test("a probe that changes the page and asks for something leaves core's findings, measured and blocked as without it", async () => {
  // hides every node and asks for a file the runner blocks
  const r = await measureWith(
    toy(
      `(doc, win) => { for (const e of doc.querySelectorAll('[data-id]')) e.style.display = 'none'; win.fetch('https://elsewhere.example/x.png').catch(() => {}); return [[doc.querySelector('[data-id]').getAttribute('data-id'), 1]] }`,
    ),
  )
  assert.deepEqual(r.incomplete, [], JSON.stringify(r.incomplete))
  assert.equal(r.findings.filter(f => f.check === 'toy.largest').length, 3)
  assert.ok(core(home).length > 0)
  assert.deepEqual(core(r), core(home))
  assert.deepEqual(r.measured, home.measured)
  assert.deepEqual(r.blocked, home.blocked)
})

test('a probe whose text ends in a line comment still runs', async () => {
  const r = await measureWith(toy(`${SIZES} // the largest text`))
  assert.deepEqual(r.incomplete, [], JSON.stringify(r.incomplete))
  assert.equal(r.findings.filter(f => f.check === 'toy.largest').length, 3)
})

test("a probe that breaks the page keeps core's results, and the probes left are incomplete", async () => {
  // returns at once, then hangs the page for good, so the next width cannot be set; the driver would wait 60 s for that answer, the wrapper gives up after 2 s with the driver's own words
  const hung: Browser = new Proxy(browser, {
    get: (b, k) =>
      k === 'newPage'
        ? async () =>
            new Proxy(await b.newPage(), {
              get: (p, k2) =>
                k2 === 'setViewport'
                  ? (...a: Parameters<typeof p.setViewport>) =>
                      Promise.race([
                        p.setViewport(...a),
                        new Promise<never>((_, no) =>
                          setTimeout(
                            () =>
                              no(
                                new Error(
                                  'Emulation.setDeviceMetricsOverride did not answer within 2000 ms',
                                ),
                              ),
                            2000,
                          ),
                        ),
                      ])
                  : Reflect.get(p, k2),
            })
        : Reflect.get(b, k),
  })
  const r = await measureWith(
    toy(
      `(doc, win) => { win.setTimeout(() => { while (true) {} }, 0); return [] }`,
      () => [],
    ),
    { browser: hung },
  )
  assert.deepEqual(core(r), core(home))
  assert.deepEqual(r.measured, home.measured)
  assert.deepEqual(r.blocked, home.blocked)
  assert.ok(r.incomplete.length > 0)
  for (const i of r.incomplete) {
    assert.equal(i.plugin, 'toy')
    assert.match(i.problem.message, /^Plug-in "toy" probe at \d+: /)
    assert.match(i.problem.message, /the page broke before it ran: /)
  }
})
