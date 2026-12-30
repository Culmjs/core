// Every fenced example of the docs is run by the real code. The word after the language says how:
//   json, jsonc, js, css, glsl   file=<path>   a file of a site; the files of one page of the docs make one site, and a path met again starts the next site
//                                add=<path>    keys put over the ones that file of the site holds, for a part of site.json
//                                node          a node of a page
//                                write         the arguments of the MCP tool `write`, sent in order; `baseRevision: 0` starts on a new site
//                                output        what Culm answers: read as JSON, not run
//   jsx, html                    write         sent through `write` to a new site
//   ts                           (nothing)     type-checked against the packages
//                                plugin        its default export is also registered as a plug-in, and each of its blocks inserted and set
//                                types=<name>  its types are the ones the package exports
//   sh                           (nothing)     each command is known, with its options and their values
//   text                         outline       an outline a surface takes; with no word, a drawing or printed text
//   md                           (nothing)     printed text
// `fragment` marks an example that is a part of something on purpose, and is not run. Any other fence fails.
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import {
  applySetting,
  createRegistry,
  emptySite,
  insertBlock,
  type Look,
  readSettings,
  validateSite,
} from '@culmjs/core'
import { createSurface } from '@culmjs/surface'
import { init } from '../src/cli/init.ts'
import { folderMcpOptions, main } from '../src/cli/main.ts'
import { buildSite } from '../src/build/bundle.ts'
import { parseFile } from '../src/folder/jsonc.ts'
import { openProject } from '../src/folder/project.ts'
import { examples } from '../src/mcp/json-authoring.ts'
import { createMcpServer, INSTRUCTIONS } from '../src/mcp/server.ts'
import { checkSpec } from '../src/packages/add.ts'
import { connectClient } from './mcp/serve.ts'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
/** Records of what was measured or decided on a day, which nobody edits to follow the code. */
const HISTORY =
  /^docs\/(?:comparison|evaluation|gpu)\/|^docs\/motion\/|^docs\/stage-/

type Example = {
  at: string
  doc: string
  lang: string
  how: string
  text: string
}

/** The fences of a Markdown text, each with the place it starts at. */
export function fences(doc: string, source: string): Example[] {
  const out: Example[] = []
  let open: { pad: string; e: Example; lines: string[] } | undefined
  source.split('\n').forEach((line, i) => {
    if (open) {
      if (line === `${open.pad}\`\`\``) {
        out.push({ ...open.e, text: open.lines.join('\n') })
        open = undefined
      } else open.lines.push(line.slice(open.pad.length))
      return
    }
    const m = /^(\s*)```(\S*) *(.*)$/.exec(line)
    if (m)
      open = {
        pad: m[1]!,
        lines: [],
        e: { at: `${doc}:${i + 1}`, doc, lang: m[2]!, how: m[3]!, text: '' },
      }
  })
  assert.ok(!open, `${open?.e.at} is never closed`)
  return out
}

const docs = [
  'README.md',
  'CONTRIBUTING.md',
  ...(await readdir(join(ROOT, 'packages'))).map(
    p => `packages/${p}/README.md`,
  ),
  ...(await readdir(join(ROOT, 'docs'), { recursive: true }))
    .filter(f => f.endsWith('.md'))
    .map(f => `docs/${f}`)
    .filter(f => !HISTORY.test(f)),
]
const all = (
  await Promise.all(
    docs.map(async d => fences(d, await readFile(join(ROOT, d), 'utf8'))),
  )
).flat()

const RUN: Record<string, RegExp> = {
  json: /^(?:file=\S+|node|write|output)$/,
  jsonc: /^(?:(?:file|add)=\S+|node|write|output)$/,
  js: /^file=\S+$/,
  css: /^file=\S+$/,
  glsl: /^file=\S+$/,
  jsx: /^write$/,
  html: /^write$/,
  ts: /^(?:plugin|types=\S+)?$/,
  sh: /^$/,
  text: /^(?:outline)?$/,
  md: /^$/,
  mermaid: /^$/,
}

test('every example says how it is checked, or that it is a fragment', () => {
  const bad = all
    .filter(e => e.how !== 'fragment' && !RUN[e.lang]?.test(e.how))
    .map(e => `${e.at} \`\`\`${e.lang} ${e.how}`)
  assert.deepEqual(bad, [])
})

const dirs: string[] = []
after(async () => {
  for (const d of dirs) await rm(d, { recursive: true, force: true })
})
const temp = async () => {
  const dir = await mkdtemp(join(tmpdir(), 'culm-doc-'))
  dirs.push(dir)
  return dir
}

const read = (e: Example) => {
  const { value, errors } = parseFile(e.text, 1)
  assert.deepEqual(errors, [], e.at)
  assert.ok(value !== undefined, `${e.at} is not JSON`)
  return value as Record<string, unknown>
}

/** The site `culm init` writes, with `files` over it, built with nothing to say. Each page file is listed in site.json. */
async function buildWith(
  files: { path: string; text: string; add?: boolean }[],
  at: string,
) {
  const dir = await temp()
  assert.ok((await init(dir)).ok)
  // a plug-in of an example imports @culmjs/core as an installed one does
  await mkdir(join(dir, 'node_modules/@culmjs'), { recursive: true })
  for (const name of ['core', 'surface'])
    await symlink(
      join(ROOT, 'packages', name),
      join(dir, 'node_modules/@culmjs', name),
    )
  for (const f of files) {
    await mkdir(dirname(join(dir, f.path)), { recursive: true })
    const text = f.add
      ? JSON.stringify({
          ...(parseFile(await readFile(join(dir, f.path), 'utf8'), 1)
            .value as object),
          ...(parseFile(f.text, 1).value as object),
        })
      : f.text
    await writeFile(join(dir, f.path), text)
    // a picture an example names and cannot show
    for (const [, name] of f.text.matchAll(/: "([\w-]+\.(?:jpg|mp4))"/g)) {
      await mkdir(join(dir, 'assets'), { recursive: true })
      await writeFile(join(dir, 'assets', name!), '')
    }
  }
  const read = async () =>
    parseFile(await readFile(join(dir, 'site.json'), 'utf8'), 1).value as {
      pages: string[]
    }
  const pages = files.flatMap(
    f => /^pages\/(.+\.json)$/.exec(f.path)?.slice(1) ?? [],
  )
  const site = await read()
  await writeFile(
    join(dir, 'site.json'),
    JSON.stringify({ ...site, pages: [...new Set([...site.pages, ...pages])] }),
  )
  if (files.some(f => f.path === 'site.json' && !f.add)) {
    // its own site.json, with a page of its own for each one the example lists and does not show
    if (!pages.includes('home.json')) await rm(join(dir, 'pages/home.json'))
    for (const name of (await read()).pages.filter(n => !pages.includes(n))) {
      const id = name.replace('.json', '')
      await writeFile(
        join(dir, 'pages', name),
        JSON.stringify({
          id,
          title: id,
          slug: id === 'home' ? '/' : `/${id}`,
          inMenu: false,
          root: { kind: 'column', children: [] },
        }),
      )
    }
  }
  const project = await openProject(dir)
  const r = await buildSite(project)
  assert.ok(
    r.ok,
    `${at}\n${r.ok ? '' : r.problems.map(p => `${p.file}:${p.line} ${p.code} ${p.message} (${p.path})`).join('\n')}`,
  )
  assert.deepEqual(r.ok && r.notices.map(n => n.message), [], at)
}

test('the site files of each page of the docs build as one site', async () => {
  for (const doc of docs) {
    const sites: Example[][] = []
    for (const e of all.filter(
      e => e.doc === doc && /^(?:file|add)=/.test(e.how),
    )) {
      const site = sites.at(-1)
      if (!site || site.some(x => x.how === e.how)) sites.push([e])
      else site.push(e)
    }
    for (const site of sites) {
      const ownSite = site.some(e => e.how === 'file=site.json')
      const files = site.map(e => ({
        path: e.how.replace(/^\w+=/, ''),
        // A standalone page goes on the starter site. Keep it out of that menu unless it opts in.
        text:
          !ownSite && /^file=pages\/.+\.json$/.test(e.how)
            ? JSON.stringify({ inMenu: false, ...read(e) }, null, 2)
            : e.text,
        add: e.how.startsWith('add='),
      }))
      // the plug-in of the page, compiled as its text says, in the package the example shows
      const pkg = files.find(f => f.path.startsWith('node_modules/'))
      const plugin = all.find(e => e.doc === doc && e.how === 'plugin')
      if (pkg && plugin)
        files.push({
          path: join(dirname(pkg.path), JSON.parse(pkg.text).exports),
          text: ts.transpile(
            plugin.text.replace('  sources: [loaves],\n', ''),
            {
              module: ts.ModuleKind.ESNext,
              target: ts.ScriptTarget.ES2022,
            },
          ),
          add: false,
        })
      await buildWith(files, site.map(e => e.at).join(', '))
    }
  }
})

test('each node of the docs builds on a page', async () => {
  for (const e of all.filter(e => e.how === 'node'))
    await buildWith(
      [
        {
          path: 'pages/doc.json',
          text: `{"id":"doc","title":"Doc","slug":"/doc","inMenu":false,"root":{"kind":"column","children":[\n${e.text}\n]}}`,
        },
      ],
      e.at,
    )
})

test('what the docs show as an answer is JSON', () => {
  for (const e of all.filter(e => e.how === 'output')) read(e)
})

/** The site `culm init` writes, served the way `culm mcp` (or `culm mcp --full`) serves it. */
async function fresh(full: boolean) {
  const dir = await temp()
  assert.ok((await init(dir)).ok)
  const options = await folderMcpOptions(
    dir,
    await openProject(dir),
    undefined,
    undefined,
    { local: true },
  )
  return connectClient(
    createMcpServer(Object.assign(options, { jsonOps: !full })),
  )
}

test('the write examples are taken by the site culm init writes', async () => {
  // each example that starts at revision 0 is a first write; the ones after it follow on the same site
  const chains: { full: boolean; writes: [string, object][] }[] = []
  for (const e of all.filter(e => e.how === 'write')) {
    const w =
      e.lang === 'jsx' || e.lang === 'html'
        ? { baseRevision: 0, page: 'home', [e.lang]: e.text }
        : read(e)
    if (w.baseRevision === 0)
      chains.push({ full: 'html' in w || 'jsx' in w, writes: [] })
    chains.at(-1)!.writes.push([e.at, w])
  }
  assert.ok(chains.length >= 3)
  for (const chain of chains) {
    const call = await fresh(chain.full)
    let revision = (await call('describe')).json.revision as number
    for (const [at, w] of chain.writes) {
      const r = await call('write', { ...w, baseRevision: revision })
      assert.ok(!r.error, `${at} ${JSON.stringify(r.json)}`)
      revision = r.json.revision
    }
  }
})

test('the examples the MCP server serves are taken by its own write', async () => {
  for (const [name, node] of Object.entries(examples)) {
    const call = await fresh(false)
    const { revision } = (await call('describe')).json
    const r = await call('write', {
      baseRevision: revision,
      page: 'home',
      ops: [{ op: 'insert', node }],
    })
    assert.ok(!r.error, `${name} ${JSON.stringify(r.json)}`)
  }
  const jsx = /Example: (<Column id="hero".*?<\/Column>) The header/s.exec(
    INSTRUCTIONS,
  )![1]!
  const call = await fresh(true)
  const { revision } = (await call('describe')).json
  const r = await call('write', {
    baseRevision: revision,
    jsx: `<Page path="/bread" title="Bread">${jsx}</Page>`,
  })
  assert.ok(!r.error, JSON.stringify(r.json))
})

// the names an example uses and does not make: each is the reader's own, with the type the packages give it
const GLOBALS = `
import type * as core from '@culmjs/core'
import type * as ops from '@culmjs/core/ops'
import type * as surfaces from '@culmjs/surface'
import type { SurfaceView } from '@culmjs/surface/mount'
import type { IncomingMessage } from 'node:http'
declare global {
  const dir: string, port: number, pageId: string
  const signedIn: (req: IncomingMessage) => boolean
  const store: ops.SiteStore, registry: core.Registry, myPlugin: core.Plugin
  const doc: core.SiteDocument, site: core.SiteDocument
  const a: core.SiteDocument, b: core.SiteDocument
  const data: core.Data, look: core.Look, profile: core.SurfaceProfile
  const surface: surfaces.Surface, view: SurfaceView, el: HTMLElement
  const send: (message: unknown) => void, askForSnapshot: () => void
  const reply: AsyncIterable<string>, queue: surfaces.Patch[], patch: surfaces.Patch
  const report: (line: number, problems: core.Problem[]) => void
}
`

test('the TypeScript examples fit the types of the packages', () => {
  const texts = new Map([
    [join(ROOT, 'scripts/doc-globals.ts'), GLOBALS],
    // the address a product serves the browser module at
    [
      join(ROOT, 'scripts/doc-served.d.ts'),
      "declare module '*/culm-surface/client.js' { export * from '@culmjs/surface/client' }",
    ],
  ])
  const where = new Map<string, Example>()
  for (const [i, e] of all
    .filter(e => e.lang === 'ts' && e.how !== 'fragment')
    .entries()) {
    const path = join(ROOT, `scripts/doc-example-${i}.ts`)
    where.set(path, e)
    const from = /^types=(.+)$/.exec(e.how)?.[1]
    // each type of the example and the exported one of that name take each other's values
    const same = from
      ? [...e.text.matchAll(/^(?:export )?type (\w+)/gm)].map(
          ([, name], n) =>
            `export const to${n} = (x: ${name}): import('${from}').${name} => x; export const from${n} = (x: import('${from}').${name}): ${name} => x`,
        )
      : []
    if (from) assert.ok(same.length, `${e.at} names no type`)
    texts.set(path, `${e.text}\nexport {}\n${same.join('\n')}`)
  }
  const { config } = ts.readConfigFile(join(ROOT, 'tsconfig.json'), p =>
    ts.sys.readFile(p),
  )
  const { options } = ts.convertCompilerOptionsFromJson(
    { ...config.compilerOptions, noUnusedLocals: false },
    ROOT,
  )
  const host = ts.createCompilerHost(options)
  const { fileExists, readFile: readText, getSourceFile } = host
  host.fileExists = p => texts.has(p) || fileExists(p)
  host.readFile = p => texts.get(p) ?? readText(p)
  host.getSourceFile = (p, v, ...more) => {
    const text = texts.get(p)
    return text === undefined
      ? getSourceFile(p, v, ...more)
      : ts.createSourceFile(p, text, v)
  }
  const program = ts.createProgram([...texts.keys()], options, host)
  const said = [...texts.keys()].flatMap(p =>
    [
      ...program.getSyntacticDiagnostics(program.getSourceFile(p)),
      ...program.getSemanticDiagnostics(program.getSourceFile(p)),
    ].map(d => {
      const line = d.file!.getLineAndCharacterOfPosition(d.start!).line
      return `${where.get(p)?.at ?? 'GLOBALS'} line ${line + 1}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`
    }),
  )
  assert.deepEqual(said, [])
})

const LOOK: Look = {
  id: 'plain',
  name: 'Plain',
  family: 'Minimal',
  brand: '#9a3412',
  ink: '#1c1917',
  bg: '#ffffff',
  headingFont: 'sys:serif',
  bodyFont: 'sys:sans',
  corners: 6,
  dark: 'light',
}

test('a plug-in of the docs is registered, and its blocks are inserted and set', async () => {
  const plugins = all.filter(e => e.lang === 'ts' && e.how === 'plugin')
  assert.ok(plugins.length)
  for (const e of plugins) {
    const dir = await temp()
    // so that its imports are found
    await symlink(join(ROOT, 'node_modules'), join(dir, 'node_modules'))
    await writeFile(join(dir, 'plugin.ts'), e.text)
    const { default: plugin } = await import(join(dir, 'plugin.ts'))
    const registry = createRegistry()
    registry.use(plugin)
    for (const block of registry.blocks())
      for (const look of block.looks) {
        const made = insertBlock(registry, block.id, look.id, 'b1')
        assert.ok(made.ok, `${e.at} ${JSON.stringify(made)}`)
        for (const s of block.settings) {
          const value = s.type === 'number' ? s.max! : 'Words'
          const set = applySetting(registry, made.root, s.key, value)
          assert.ok(set.ok, `${e.at} ${JSON.stringify(set)}`)
          assert.equal(readSettings(registry, set.root)[s.key], value, e.at)
        }
        const doc = emptySite('Site', LOOK)
        doc.pages[0]!.root.children = [{ ...made.root, slot: {} }]
        assert.deepEqual(validateSite(doc, registry), [], e.at)
      }
  }
})

/** The options and commands a help text names. */
const named = (text: string) => ({
  flags: [...new Set(text.match(/--[a-z]+/g))].sort(),
  commands: [
    ...new Set(
      [...text.matchAll(/^(?:culm| {2}) ?([a-z]+) /gm)].map(m => m[1]),
    ),
  ].sort(),
})

test('the commands of the docs are commands, with options they take', async () => {
  const cwd = await temp()
  let help = ''
  await main(['--help'], { cwd, out: s => void (help += s) })
  const scripts = {
    ...(JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))
      .scripts as object),
    dev: '',
    build: '',
  }
  for (const e of all.filter(e => e.lang === 'sh' && e.how !== 'fragment'))
    for (const line of e.text.split('\n')) {
      const words = [
        ...line
          .replace(/(?:^|\s)#.*$/, '')
          .matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g),
      ].map(m =>
        (m[1] ?? m[2] ?? m[3]!).replace('<40 hex characters>', 'a'.repeat(40)),
      )
      if (!words.length) continue
      const at = `${e.at} ${line}`
      const culm =
        /^(?:culm|npx culmjs|npx -p @culmjs\/tools@beta culm|node packages\/tools\/bin\/culm\.js)(?= )/.exec(
          words.join(' '),
        )?.[0]
      if (culm) {
        // in an empty folder a command that is written right gets no further than "this is not a project"
        let said = ''
        await main(words.slice(culm.split(' ').length), {
          cwd,
          out: s => void (said += s),
          err: s => void (said += s),
        })
        assert.ok(
          !said.includes('Usage: culm'),
          `${at}\n${said.split('\n')[0]}`,
        )
        // the spec is judged only inside a project
        if (words.includes('add'))
          assert.equal(checkSpec(words.at(-1))?.message, undefined, at)
      } else if (words[0] === 'npm' && words[1] === 'run')
        assert.ok(
          Object.hasOwn(scripts, words.filter(w => !w.startsWith('-'))[2]!),
          at,
        )
      else if (words[0] === 'node') {
        const file = words.find(w => /\.(?:ts|mjs|js)$/.test(w))
        assert.ok(file && (await stat(join(ROOT, file))).isFile(), at)
        const code = await readFile(join(ROOT, file), 'utf8')
        for (const flag of words.slice(words.indexOf(file) + 1))
          assert.ok(code.includes(`'${flag}'`), at)
      } else
        assert.match(
          words.join(' '),
          /^(?:cd [\w-]+|npm (?:install|ci|test)(?: @culmjs\/(?:core|tools|surface|webmcp)@beta)*|git clone \S+)$/,
          at,
        )
    }
  // the README prints the commands in its own words, and names the same ones
  const printed = all.find(
    e => e.doc === 'packages/tools/README.md' && e.text.startsWith('culm init'),
  )!
  const { flags, commands } = named(help.slice(help.indexOf('Commands:')))
  const theirs = named(printed.text)
  assert.deepEqual(theirs.commands, commands)
  assert.deepEqual(
    flags.filter(f => !theirs.flags.includes(f)),
    [],
  )
})

test('the outline examples are taken by a surface', () => {
  for (const e of all.filter(e => e.how === 'outline')) {
    const made = createSurface({
      registry: createRegistry(),
      profile: {
        kinds: [
          ...['column', 'row', 'box', 'text', 'form', 'field', 'button'],
          ...['list', 'shape', 'grid'],
        ],
        blocks: [],
        layout: 'desktop',
        elements: 160,
        depth: 8,
      },
      look: {
        id: 'plain',
        name: 'Plain',
        family: 'Minimal',
        brand: '#2255aa',
        ink: '#111111',
        bg: '#ffffff',
        headingFont: 'sys:serif',
        bodyFont: 'sys:sans',
        corners: 4,
        dark: 'auto',
      },
    })
    assert.ok(made.ok)
    const s = made.surface.stream({ spelling: 'outline' })
    const lines = [...s.write(`${e.text}\n`).lines, ...s.close().lines]
    assert.deepEqual(
      lines.filter(l => !l.ok),
      [],
      e.at,
    )
  }
})

test('the page of what Culm does not do has the words people look for, and its links lead to a heading', async () => {
  const text = await readFile(join(ROOT, 'docs/not-supported.md'), 'utf8')
  for (const word of [
    'lazy',
    'srcset',
    'sitemap',
    'carousel',
    'server rendering',
    'custom JavaScript',
    'comments',
    'CMS',
    'payments',
  ])
    assert.ok(text.includes(word), word)
  for (const [, file, anchor] of text.matchAll(
    /\]\(([\w/-]+\.md)(?:#([\w-]+))?\)/g,
  )) {
    const to = await readFile(join(ROOT, 'docs', file!), 'utf8')
    const anchors = [...to.matchAll(/^#+ (.+)$/gm)].map(m =>
      m[1]!
        .toLowerCase()
        .replace(/[^\w\- ]/g, '')
        .replaceAll(' ', '-'),
    )
    if (anchor) assert.ok(anchors.includes(anchor), `${file}#${anchor}`)
  }
  assert.match(
    (await readFile(join(ROOT, 'docs/overview.md'), 'utf8')).slice(0, 3000),
    /\(not-supported\.md\)/,
  )
})
