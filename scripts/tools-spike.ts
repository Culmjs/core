// Stage 7a Phase 0 measurement spike. Throwaway: production code never imports this file.
//   node --conditions=@culmjs/source --import tsx scripts/tools-spike.ts
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { transformSync } from 'esbuild'
import { BUDGETS, byteLength } from '../packages/core/src/compile/budgets.ts'
import { compilePage } from '../packages/core/src/compile/page.ts'
import { createRegistry, emptySite } from '../packages/core/src/index.ts'
import { catalogue } from '../packages/core/src/ops/index.ts'
import type { Head } from '../packages/core/src/ops/types.ts'
import starter, { LOOK } from '../packages/starter/src/index.ts'
import { openProject } from '../packages/tools/src/folder/project.ts'
import { JSON_GUIDE } from '../packages/tools/src/mcp/json-authoring.ts'
import { addTarball } from '../packages/tools/src/packages/add.ts'
import { approvePackage } from '../packages/tools/src/packages/approve.ts'
import { estimateTokens } from './image-token-bench.ts'

// ---- pure arithmetic ----

/** A module against its own budget and against a page's `appScripts` room; negative `free` is over. */
export const priceModule = (
  module: string,
  budget: number,
  appScripts: number,
) => ({
  bytes: byteLength(module),
  budgetFree: budget - byteLength(module),
  appScripts,
  pageFree: BUDGETS.appScripts - appScripts,
})

/** What a text costs before and after a draft, in characters and in the characters/4 estimate. */
export const priceText = (today: string, draft: string) => ({
  chars: today.length,
  tokens: estimateTokens(today),
  draftChars: draft.length,
  draftTokens: estimateTokens(draft),
  addedTokens: estimateTokens(draft) - estimateTokens(today),
})

// ---- the sample application, copied ----

const APP = 'packages/tools/__browser__/fixtures/app'
const SHOP = 'packages/tools/__tests__/fixtures/shop-pkg'
const made: string[] = []
const scratch = () => {
  const d = mkdtempSync(join(tmpdir(), 'culm-tools-spike-'))
  made.push(d)
  return d
}

/** A copy of the sample with the shop package added, bound and approved, as cuj6 does; `stock` replaces the package's island module. */
async function app(stock?: string) {
  const pkg = scratch()
  cpSync(SHOP, pkg, { recursive: true })
  if (stock) writeFileSync(join(pkg, 'islands/stock.js'), stock)
  const packed = scratch()
  const tgz = execFileSync(
    'npm',
    ['pack', pkg, '--ignore-scripts', '--pack-destination', packed],
    {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, npm_config_cache: scratch() },
    },
  ).trim()
  const dir = scratch()
  cpSync(APP, dir, { recursive: true })
  const added = await addTarball(dir, join(packed, tgz), { from: 'shop@1.0.0' })
  if (!added.ok) throw new Error(JSON.stringify(added))
  writeFileSync(
    join(dir, 'culm.json'),
    JSON.stringify({
      plugins: [],
      out: 'dist',
      host: 'netlify',
      packages: { shop: { sources: { products: 'products' } } },
    }),
  )
  const approved = await approvePackage(dir, 'shop', async () => true)
  if (!approved.ok) throw new Error(JSON.stringify(approved))
  return dir
}

async function compiled(dir: string, pageId: string) {
  const project = await openProject(dir)
  if (!project.loaded.doc || project.loaded.problems.length)
    throw new Error(JSON.stringify(project.loaded.problems))
  const r = compilePage(project.loaded.doc, pageId, {
    registry: project.registry,
    data: project.loaded.data,
    links: project.links,
    fonts: project.held.fonts,
    icons: project.held.icons,
    mode: 'live',
  })
  if (!r.ok || r.problems.length) throw new Error(JSON.stringify(r.problems))
  return { ...r, doc: project.loaded.doc }
}

// ---- Q1: chart with a listener for one act ----

/** The listeners measured. `preventDefault` is the synchronous acknowledgment: the design names no shape. */
export const LISTENERS = {
  'ack and reply only': `  el.addEventListener('culm-act', e => {
    e.preventDefault()
    e.detail.reply({ ok: true })
  })
`,
  highlight: `  el.addEventListener('culm-act', e => {
    const { name, input, reply } = e.detail
    if (name != 'highlight') return
    e.preventDefault()
    const bar = el.children[input.row]
    if (bar) bar.style.background = '#e60'
    reply({ found: !!bar })
  })
`,
  'compact highlight, name check': `  el.addEventListener('culm-act', e => {
    let d = e.detail, b = el.children[d.input.row]
    if (d.name != 'highlight') return
    e.preventDefault()
    if (b) b.style.background = '#e60'
    d.reply({ found: !!b })
  })
`,
  'compact highlight, no name check': `  el.addEventListener('culm-act', e => {
    let d = e.detail, b = el.children[d.input.row]
    e.preventDefault()
    if (b) b.style.background = '#e60'
    d.reply({ found: !!b })
  })
`,
}

/** Inserted as the first statement of mount, so it is there before the first `await`. */
export const withListener = (module: string, listener: string) =>
  module.replace(/(export default[^\n]*\{\n)/, `$1${listener}`)

async function q1() {
  // cuj6's own stock module, read from the test so it is not copied here
  const cuj6 = /^const STOCK = `([\s\S]*?)`\n/m.exec(
    readFileSync('packages/tools/__browser__/cuj6.spec.ts', 'utf8'),
  )![1]
  const budget = JSON.parse(
    readFileSync(join(APP, 'islands/chart.json'), 'utf8'),
  ).budget as number
  const chart = readFileSync(join(APP, 'islands/chart.js'), 'utf8')
  const modules: [string, string][] = [
    ['chart today', chart],
    ...Object.entries(LISTENERS).map(([n, l]): [string, string] => [
      `chart + ${n}`,
      withListener(chart, l),
    ]),
  ]
  const rows: Record<string, string>[] = [
    {
      check: 'Q1',
      case: "chart's leading comment line",
      result: `${byteLength(/^\/\/.*\n/.exec(chart)![0])} B of the ${budget} B budget`,
    },
  ]
  for (const [setup, stock] of [
    ['fixture stock.js', undefined],
    ['cuj6 STOCK', cuj6],
  ] as const) {
    const dir = await app(stock)
    // the budget is raised in the copy only, so an over-budget module still compiles and the page total is measured
    const json = join(dir, 'islands/chart.json')
    writeFileSync(
      json,
      JSON.stringify({
        ...JSON.parse(readFileSync(json, 'utf8')),
        budget: 20000,
      }),
    )
    for (const [name, module] of modules) {
      writeFileSync(join(dir, 'islands/chart.js'), module)
      for (const page of ['home', 'items', 'account']) {
        const s = (await compiled(dir, page)).stats.scriptBytes
        const p = priceModule(
          module,
          budget,
          (s.live ?? 0) +
            (s.nav ?? 0) +
            (s.islands ?? 0) +
            (s.frame ?? 0) +
            (s.modules ?? 0),
        )
        // minified is for information: the compiler ships and counts the module as written
        const min = byteLength(
          transformSync(module, { minify: true, target: 'es2017' }).code.trim(),
        )
        rows.push({
          check: 'Q1',
          case: `${name} | ${page} | ${setup}`,
          result: `module ${p.bytes} B (budget ${budget}, free ${p.budgetFree}; minified ${min}); appScripts ${p.appScripts} (free ${p.pageFree})`,
        })
      }
    }
  }
  return rows
}

// ---- Q2: a scripted click on the compiler's own open and close buttons ----

async function q2() {
  const layers = ['popover-auto', 'popover-manual', 'dialog']
  const button = (id: string, verb: 'open' | 'close', target: string) => ({
    id,
    kind: 'button',
    name: id,
    props: { label: id },
    on: [{ on: 'click', do: { [verb]: target } }],
  })
  const dir = await app()
  writeFileSync(
    join(dir, 'pages/about.json'),
    JSON.stringify({
      id: 'about',
      title: 'Spike',
      slug: '/about',
      on: true,
      inMenu: false,
      inFooter: false,
      root: {
        id: 'spikeroot',
        kind: 'column',
        name: 'Page',
        children: layers.flatMap((layer, i) => [
          button(`open${i}`, 'open', `layer${i}`),
          {
            id: `layer${i}`,
            kind: 'column',
            name: layer,
            props: { layer },
            children: [button(`close${i}`, 'close', `layer${i}`)],
          },
        ]),
      },
    }),
  )
  const { html } = await compiled(dir, 'about')
  // every script is removed, so nothing but the browser can answer the click
  const bare = html.replace(/<script\b[\s\S]*?<\/script>/g, '')
  const { openBrowser } =
    await import('../packages/tools/src/measure/browser.ts')
  const opened = await openBrowser()
  if (!opened.ok) throw new Error(`BLOCKED: ${JSON.stringify(opened.problems)}`)
  const server = createServer((_, res) =>
    res.writeHead(200, { 'content-type': 'text/html' }).end(bare),
  )
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  const rows: Record<string, string>[] = []
  try {
    const page = await opened.browser.newPage()
    await page.unblock()
    const r = await page.goto(
      `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
      8000,
    )
    if (!r.ok) throw new Error(String(r.problem))
    for (const [i, layer] of layers.entries())
      for (const verb of ['open', 'close']) {
        // no user gesture: `evaluate` sends userGesture false
        const s = await page.evaluate<{
          tag: string
          before: boolean
          after: boolean
        }>(`(() => {
          const b = [...document.querySelectorAll('button')].find(b => b.textContent === '${verb}${i}')
          const layer = document.getElementById(b.getAttribute('commandfor'))
          const isOpen = () => layer.matches('dialog') ? layer.open : layer.matches(':popover-open')
          const before = isOpen()
          b.click()
          return { tag: b.outerHTML.replace(/ class="[^"]*"/, '').match(/^<[^>]*>/)[0], before, after: isOpen() }
        })()`)
        const ran =
          s.before === (verb === 'close') && s.after === (verb === 'open')
        rows.push({
          check: 'Q2',
          case: `${layer} ${verb} | ${opened.browser.version}`,
          result: `${ran ? 'ran' : 'DID NOT RUN'} (open ${s.before} -> ${s.after}) ${s.tag}`,
        })
      }
    await page.close()
  } finally {
    await opened.browser.close()
    server.close()
  }
  return rows
}

// ---- authoring text ----

/** Draft entries for the new ops, in the catalogue's own formats. */
const DRAFT_OPS = [
  'setAgents(agents:object|null)',
  'setTool(tree:T, id:string, tool:Tool|null)',
  'setActs(tree:T, id:string, acts:list|null)',
]
const DRAFT_ROW =
  'setAgents {agents:{tools:true}|null} turns tools on or off; a person turns them on. setTool {tree,id,tool:{name,description,confirm?:"visitor"}|null} declares a tool on a submit form, static form, trigger-loaded live node or click-trigger node; name unique on the page, no < or >; null clears; a field takes props.description. setActs {tree,id,acts:[name]|null} offers an island\'s declared acts.'
const DRAFT_JSON_GUIDE =
  ' update also takes tool:{name,description,confirm?:"visitor"} on a form, a trigger-loaded live node or a click-trigger node (null clears); name is unique on the page, text with no < or >. A field\'s props.description describes its parameter. A person turns tools on.'

async function text() {
  const registry = createRegistry()
  registry.use(starter)
  const plain: Head = { doc: emptySite('Ada', LOOK), revision: 0 }
  const live: Head = {
    doc: (await compiled(await app(), 'home')).doc,
    revision: 0,
  }
  const lists = ['guide', 'kinds', 'operations', 'recipes', 'blocks'] as const
  const read = (site: Head) =>
    Object.fromEntries(
      lists.map(what => {
        const r = catalogue(registry, { what, site })
        if (!r.ok || r.cut) throw new Error(`catalogue ${what} refused or cut`)
        return [what, JSON.stringify(r)]
      }),
    ) as Record<(typeof lists)[number], string>
  const addRows = (reply: string, rows: string[]) => {
    const r = JSON.parse(reply)
    r.rows.push(...rows)
    return JSON.stringify(r)
  }
  const sites = [
    ['plain site', plain],
    ['live-data site', live],
  ] as const
  const before = sites.map(([, s]) => read(s))
  // the `description` prop `field` gains is listed by `kinds` on every site
  const FIELD = 'field(leaf): name, label,'
  const after = before.map(r => {
    if (!r.kinds.includes(FIELD)) throw new Error('the field row changed shape')
    return { ...r, kinds: r.kinds.replace(FIELD, `${FIELD} description,`) }
  })

  const rows: Record<string, string>[] = []
  const add = (name: string, today: string, draft: string) => {
    const p = priceText(today, draft)
    rows.push({
      check: 'text',
      case: name,
      result: `today ${p.chars} chars / ${p.tokens} tokens; draft ${p.draftChars} / ${p.draftTokens}; +${p.addedTokens} tokens`,
    })
  }
  sites.forEach(([label], i) => {
    const today = before[i]
    // what a site with tools would be served
    const draft = {
      ...after[i],
      guide: addRows(after[i].guide, [DRAFT_ROW]),
      operations: addRows(after[i].operations, DRAFT_OPS),
    }
    for (const what of ['guide', 'kinds', 'operations'] as const)
      add(`full, ${what}, ${label}, with tools`, today[what], draft[what])
    const join3 = (r: typeof today) => r.guide + r.kinds + r.operations
    add(
      `full, guide+kinds+operations, ${label}, with tools`,
      join3(today),
      join3(draft),
    )
    const five = (r: typeof today) => lists.map(w => r[w]).join('')
    add(
      `full, five capped lists, ${label}, with tools`,
      five(today),
      five(draft),
    )
    add(
      `full, five capped lists, ${label}, no tools (field prop only)`,
      five(today),
      five(after[i]),
    )
  })
  // the default profile serves the guide as a string field of a JSON reply, so it is counted escaped, quotes included
  add(
    'default, JSON_GUIDE as served',
    JSON.stringify(JSON_GUIDE),
    JSON.stringify(JSON_GUIDE + DRAFT_JSON_GUIDE),
  )
  return rows
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const rows = [...(await q1()), ...(await q2()), ...(await text())]
    // not console.table: it pads every row to the longest tag
    console.log('| check | case | result |\n| --- | --- | --- |')
    for (const r of rows)
      console.log(
        `| ${r.check} | ${r.case.replaceAll('|', '/')} | ${r.result} |`,
      )
  } finally {
    for (const d of made) rmSync(d, { recursive: true, force: true })
  }
}
