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
const measureWith = async (plugin: Plugin) => {
  const { registry } = await openProject(dir, { cache: false })
  registry.use(plugin)
  assert.equal(registry.measures().length, 1)
  return runMeasure(input({ registry, pages: ['home'] }))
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
    }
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
  // returns at once, then hangs the page for good, so the next width cannot be set
  const r = await measureWith(
    toy(
      `(doc, win) => { win.setTimeout(() => { while (true) {} }, 0); return [] }`,
      () => [],
    ),
  )
  assert.deepEqual(core(r), core(home))
  assert.deepEqual(r.measured, home.measured)
  assert.deepEqual(r.blocked, home.blocked)
  assert.ok(r.incomplete.length > 0)
  for (const i of r.incomplete) {
    assert.equal(i.plugin, 'toy')
    assert.match(i.problem.message, /^Plug-in "toy" probe at \d+: /)
  }
})
