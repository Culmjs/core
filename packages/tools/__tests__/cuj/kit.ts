import { after } from 'node:test'
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { applyEdits, modify, parse } from 'jsonc-parser'
import {
  createRegistry,
  memoryStore,
  type BlockDef,
  type Data,
  type Links,
  type Plugin,
  type Registry,
  type Row,
  type SiteDocument,
} from '@culmjs/core'
import { init } from '../../src/cli/init.ts'
import { openProject } from '../../src/folder/project.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { protect } from '../../src/mcp/protect.ts'
import { connectClient, files, serve } from '../mcp/serve.ts'
import { copyFixture } from '../fixtures.ts'

const made: string[] = []
after(async () => {
  for (const d of made.splice(0)) await rm(d, { recursive: true, force: true })
})

/** A site made by `culm init`, finding the starter the way an installed site does. */
export async function starterFolder(): Promise<string> {
  const parent = await mkdtemp(join(tmpdir(), 'culm-cuj-'))
  made.push(parent)
  const dir = join(parent, 'site')
  const r = await init(dir)
  if (!r.ok) throw new Error(JSON.stringify(r.problems))
  const pkg = join(dir, 'node_modules/@culmjs/starter')
  await mkdir(pkg, { recursive: true })
  await writeFile(
    join(pkg, 'package.json'),
    '{"name":"@culmjs/starter","type":"module","exports":"./index.js"}',
  )
  await writeFile(
    join(pkg, 'index.js'),
    `export { default } from ${JSON.stringify(import.meta.resolve('@culmjs/starter'))}\n`,
  )
  return dir
}

/** A copy of the fixture site. */
export const siteFolder = (): Promise<string> => copyFixture('site-basic')

/** That copy with the header and footer blocks of `chrome-pkg`. */
export async function chromeFolder(): Promise<string> {
  const dir = await siteFolder()
  await mkdir(join(dir, 'node_modules'))
  await symlink(
    fileURLToPath(new URL('../fixtures/chrome-pkg', import.meta.url)),
    join(dir, 'node_modules/chrome-pkg'),
    'dir',
  )
  await edit(dir, 'culm.json', ['plugins'], ['chrome-pkg'])
  // the ids are written: without one the loader derives another, and `header.nav` is not found
  for (const [key, block] of [
    ['header', 'page-header'],
    ['footer', 'page-footer'],
  ] as const)
    await edit(dir, 'site.json', [key], { block, id: key })
  return dir
}

/** The fixture site's document made finished, so a run that asks for no finding measures what is added, not the fixture. */
export function finish(doc: SiteDocument): void {
  const home = doc.pages[0]!.root
  // removes overflow, orphan-heading and bleed-gutter on hero1: its title is too wide on purpose
  home.children = home.children!.filter(n => n.id !== 'hero1')
  // removes no-accent on every page: the footer is read below each page's hero
  doc.footer.style = {
    ...doc.footer.style,
    base: {
      ...doc.footer.style?.base,
      border: { width: 2, style: 'solid', color: 'brand', sides: ['top'] },
    },
  }
  // removes all-stacked on every page: each page holds the visit card, now two texts side by side
  doc.components![0]!.root.kind = 'row'
}

/** Sets a JSON value in a file of the folder, keeping its comments. */
export async function edit(
  dir: string,
  file: string,
  path: (string | number)[],
  value: unknown,
) {
  const p = join(dir, file)
  const text = await readFile(p, 'utf8')
  await writeFile(
    p,
    applyEdits(
      text,
      modify(text, path, value, {
        formattingOptions: { insertSpaces: true, tabSize: 2 },
      }),
    ),
  )
}

/** The rows of the folder's menu. */
export async function menuRows(dir: string): Promise<Row[]> {
  return parse(await readFile(join(dir, 'data/menu.json'), 'utf8')).rows
}

/** A registry built in code: the source `menu` with sample rows, and (when given) the folder's own blocks. */
export function codeRegistry(rows: Row[], local: BlockDef[] = []): Registry {
  const data: Plugin = {
    name: 'rows',
    version: 1,
    api: [1],
    runs: ['build'],
    trust: 'declarative',
    sources: [
      {
        name: 'menu',
        fields: { name: 'text', text: 'text', price: 'text', image: 'text' },
        sample: rows,
      },
    ],
  }
  const reg = createRegistry()
  reg.use(data)
  if (local.length)
    reg.use({
      name: 'local',
      version: 1,
      api: [1],
      runs: ['build'],
      trust: 'declarative',
      blocks: local,
    })
  return reg
}

export async function localBlocks(dir: string): Promise<BlockDef[]> {
  return Promise.all(
    ['cards', 'hero', 'top'].map(async name => {
      const b = parse(await readFile(join(dir, `blocks/${name}.json`), 'utf8'))
      delete b.$schema
      return b
    }),
  )
}

export type Target = {
  call: (
    name: string,
    args?: Record<string, unknown>,
  ) => Promise<{ error: boolean; json: any }> // eslint-disable-line @typescript-eslint/no-explicit-any
  /** The registry, rows and links a compile of this target's site uses. */
  registry: Registry
  data: Data
  links: Links
  /** A second, independent client of the same site. */
  another(): Promise<Target['call']>
  /** The head document. */
  doc(): Promise<SiteDocument>
  /** The folder, when the target is one. */
  dir?: string
  files?: () => Promise<Record<string, string>>
}

/** The same MCP client over a copy of the fixture site, after `prepare` changed its files. */
export async function folderTarget(
  prepare: (dir: string) => Promise<void> = async () => {},
  executable?: string,
): Promise<Target> {
  const dir = await siteFolder()
  await prepare(dir)
  const { call, project } = await serve(dir, executable)
  return {
    call,
    another: async () => (await serve(dir, executable)).call,
    dir,
    registry: project.registry,
    data: project.loaded.data,
    links: project.links,
    files: () => files(dir),
    doc: async () => {
      const p = await openProject(dir)
      if (p.loaded.problems.length)
        throw new Error(JSON.stringify(p.loaded.problems))
      return p.loaded.doc!
    },
  }
}

/** The same client over a `memoryStore` holding the document `make` builds from the fixture site, with a registry built in code. */
export async function memoryTarget(
  make: (site: SiteDocument) => SiteDocument,
  executable?: string,
): Promise<Target> {
  const dir = await siteFolder()
  const project = await openProject(dir)
  const rows = await menuRows(dir)
  const registry = codeRegistry(rows, await localBlocks(dir))
  const store = memoryStore({ site: make(project.loaded.doc!) })
  const options = {
    store,
    registry,
    site: 'site',
    data: project.loaded.data,
    allow: protect,
    executable,
  }
  const call = await connectClient(createMcpServer(options))
  return {
    call,
    another: () => connectClient(createMcpServer(options)),
    registry,
    data: project.loaded.data,
    links: project.links,
    doc: async () => {
      const h = await store.head('site')
      if ('problems' in h) throw new Error(JSON.stringify(h.problems))
      return h.doc
    },
  }
}
