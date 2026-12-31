// Writes packages/core/src/scripts/scriptsMin.ts: the shipped page scripts, minified from their readable sources.
// Run `npm run gen:scripts` after changing a script source. esbuild is a pinned devDependency of this repo.
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build, buildSync, transformSync, type Plugin } from 'esbuild'
import ts from 'typescript'
import { replaced } from './build-client.ts'
import type { Trigger } from '../packages/core/src/document/types.ts'
import { shareScriptKeys } from './share-script-keys.ts'
import {
  BACK_SOURCE,
  BASE_SOURCE,
  CALENDAR_SOURCE,
  DAYS_SOURCE,
  EMAIL_SOURCE,
  FORM_SOURCE,
  KEYS_SOURCE,
  LAYER_SOURCE,
  FOLLOW_SOURCE,
  READ_SOURCE,
  FILM_SOURCE,
  OPEN_SOURCE,
  SAY_SOURCE,
  SHARE_SOURCE,
  TABS_SOURCE,
} from '../packages/core/src/scripts/base.ts'

const dir = new URL('../packages/core/src/scripts/', import.meta.url)

/** `let` for each `const`: two bytes less, and the minifier joins more of them. The type check has already held each to one value. */
function lets(js: string): string {
  const file = ts.createSourceFile('host.js', js, ts.ScriptTarget.Latest, true)
  const at: number[] = []
  const visit = (n: ts.Node): void => {
    if (ts.isVariableDeclarationList(n) && n.flags & ts.NodeFlags.Const)
      at.push(n.getStart(file))
    ts.forEachChild(n, visit)
  }
  visit(file)
  return at.reduceRight(
    (out, i) => out.slice(0, i) + 'let' + out.slice(i + 'const'.length),
    js,
  )
}

/** A self-contained typed entry, minified to ES2017 syntax (a syntax target: no missing API is added) and invoked with fixed arguments. `short`: with `lets`, for a script that is near its limit. */
function shipHost(
  file = 'statesHost',
  name = 'hostStates',
  args = 'document,window',
  arrow = false,
  target = 'es2017',
  polling?: boolean,
  short = false,
): string {
  let src = readFileSync(new URL(`${file}.ts`, dir), 'utf8')
  // Leave the directly imported host fully functional, as with renderTimeline.
  if (polling !== undefined) {
    const declaration = 'const polling = true'
    if (src.split(declaration).length !== 2)
      throw Error('Missing or ambiguous polling declaration')
    src = src.replace(declaration, '')
  }
  if (short) src = lets(transformSync(src, { loader: 'ts', target }).code)
  const code = transformSync(src, {
    loader: 'ts',
    minify: true,
    define: polling === undefined ? undefined : { polling: String(polling) },
    target,
  }).code.trim()
  const fn = arrow
    ? code.replace(
        new RegExp(`^export function ${name}\\(([^)]*)\\)\\{`),
        '($1)=>{',
      )
    : code.replace(`export function ${name}`, 'function')
  return shareScriptKeys(
    `(${fn})(${args})`,
    arrow ? ['args', 'defaults', 'vars'] : ['defaults', 'vars'],
    false,
    target,
  )
}

/** A leading `;` (how a script joins the one before it) is kept. */
function minify(src: string): string {
  const lead = src.startsWith(';') ? ';' : ''
  return (
    lead +
    transformSync(src.slice(lead.length), { minify: true, target: 'es2017' })
      .code.trim()
      .replace(/;$/, '')
  )
}

/** One priced artifact, including the invocation and its text/layout dependencies. */
export function renderTimeline(
  playbackOnly = false,
  scenes = !playbackOnly,
): string {
  // Specialize lexical constants in the build input, never an ambient
  // global that could alter the directly imported editor host.
  const src = readFileSync(new URL('motionHost.ts', dir), 'utf8')
  const declaration = 'const interactive = true,'
  const abortDecl = 'abortable = true'
  const sceneDecl = 'scenes = true'
  if ([declaration, abortDecl, sceneDecl].some(d => src.split(d).length !== 2))
    throw Error('Missing or ambiguous timeline profile declaration')
  const shipped = src
    .replace(abortDecl, 'abortable = false')
    .replace(sceneDecl, `scenes = ${scenes}`)
  return shareScriptKeys(
    bundle(
      (playbackOnly
        ? shipped.replace(declaration, 'const interactive = false,')
        : shipped) + '\nhostMotion(document,window)',
      undefined,
      'ts',
    ),
  )
}

function bundle(
  contents: string,
  define?: Record<string, string>,
  loader: 'js' | 'ts' = 'js',
  // for a file that is imported for what it does: the package says it has no side effects
  ignoreAnnotations = false,
) {
  return buildSync({
    stdin: {
      contents,
      loader,
      resolveDir: fileURLToPath(dir),
    },
    define,
    ignoreAnnotations,
    bundle: true,
    format: 'iife',
    target: 'es2017',
    minify: true,
    write: false,
  }).outputFiles[0].text.trim()
}

export function renderGpuWorker(): string {
  const src = readFileSync(new URL('gpuWorker.ts', dir), 'utf8')
  const worker = bundle(
    src.replace('export const acquire =', 'onmessage ='),
    undefined,
    'ts',
  )
  return shareScriptKeys(worker, ['args', 'defaults', 'vars'], true)
}

/** `refusals`: the copy `culm check` runs, which writes on each region why it stays static. It draws nothing, so it holds no worker. */
export function renderGpuHost(refusals = false): string {
  const worker = renderGpuWorker()
  const placeholder = '__CULM_WORKER_PLACEHOLDER__'
  const src =
    readFileSync(new URL('gpuHost.ts', dir), 'utf8').replace(
      'export function hostGpu',
      'function hostGpu',
    ) + '\nhostGpu(document,window)'
  const pre = shareScriptKeys(
    bundle(
      src,
      { WORKER_SOURCE: JSON.stringify(placeholder), REFUSALS: `${refusals}` },
      'ts',
    ),
    ['args', 'defaults', 'vars'],
    false,
  )
  if (refusals) return pre
  if (worker.includes('`') || worker.includes('${'))
    throw Error('Unexpected template delimiter in worker source')
  const tpl = '`' + worker.replace(/\\/g, '\\\\') + '`'
  if (new Function(`return ${tpl}`)() !== worker)
    throw Error('Embedded worker template round-trip mismatch')
  const token = JSON.stringify(placeholder)
  if (!pre.includes(token))
    throw Error('Missing worker placeholder in GPU host bundle')
  return pre.replace(token, () => tpl)
}

// An inferred literal type would repeat the entire script in the .d.ts file.
function scriptModule(scripts: Record<string, string>): string {
  const body = Object.entries(scripts)
    .map(([k, v]) => `export const ${k}: string = ${JSON.stringify(v)}\n`)
    .join('')
  return `// Generated by scripts/gen-scripts.ts. Do not edit; run \`npm run gen:scripts\`.\n${body}`
}

export function render(): string {
  const hash = (s: string) =>
    `sha256-${createHash('sha256').update(s).digest('base64')}`
  const GPU_HOST_SCRIPT = renderGpuHost()
  const GPU_HOST_INTEGRITY = hash(GPU_HOST_SCRIPT)
  const GPU_HOST_PATH = '_culm/gpu.js'
  const GPU_LOADER_SCRIPT = shipHost(
    'gpuLoader',
    'loadGpu',
    `document,window,"/${GPU_HOST_PATH}","${GPU_HOST_INTEGRITY}"`,
    true,
  )
  // an external script with its own integrity, like the GPU host: not one of the inline hashes
  // it calls Object.hasOwn, so no browser that runs it lacks the syntax of ES2020
  const live = (polling: boolean) =>
    shipHost('liveHost', 'hostLive', 'document,window', true, 'es2020', polling)
  const LIVE_SCRIPT = live(false)
  const POLLING_SCRIPT = live(true)
  // one more file of its own, on a page whose rows follow their data in the page: its own reported row (`rows`), outside `appScripts`
  const ROWS_SCRIPT = shipHost(
    'rowsHost',
    'hostRows',
    'document,window',
    false,
    'es2020',
  )
  const NAV_SCRIPT = shipHost(
    'navHost',
    'hostNav',
    'document,window',
    true,
    'es2017',
    undefined,
    true,
  )
  const ISLANDS_SCRIPT = shipHost('islandsHost', 'hostIslands')
  const POINTER_SCRIPT = shipHost('pointerHost', 'hostPointer')
  // a file of its own on every page of a site that names Plausible or Umami: its own reported row (`beacon`), outside `appScripts`
  const BEACON_SCRIPT = shipHost('beaconHost', 'hostBeacon')
  // a file of its own on every page of a site that names a vendor script (GA4, Tag Manager, Meta Pixel, Fathom, Cloudflare): its own reported row (`vendors`), outside `appScripts`
  const VENDORS_SCRIPT = shipHost('vendorsHost', 'hostVendors')
  const PAGE_SCRIPT = shareScriptKeys(
    bundle("import './pageHost.ts'", undefined, 'ts', true),
  )
  const LIST_SCRIPT = shareScriptKeys(
    bundle("import './toolsHost.ts'", undefined, 'ts', true),
  )
  // both in one: a page loads one of the three files
  const TOOLS_SCRIPT = shareScriptKeys(
    bundle(
      "import './pageHost.ts';import './toolsHost.ts'",
      undefined,
      'ts',
      true,
    ),
  )
  // only a page with a search list loads it; its regular expressions need the syntax of ES2018, and optional chaining that of ES2020
  const SEARCH_SCRIPT = shipHost(
    'searchHost',
    'hostSearch',
    'document,window',
    true,
    'es2020',
  )
  // an inline script of its own, right after the site, so the choice is on the page before it paints: its hash goes in the page policy
  const SCHEME_SCRIPT = shipHost('schemeHost', 'hostScheme', 'document')
  // not a file and not one of the inline hashes: it ends the one inline script of each frame document, whose hash goes in the site policy
  const FRAME_SCRIPT = shipHost(
    'frameHost',
    'hostFrame',
    'typeof __m=="function"?__m:0,document',
  )
  const scripts = {
    BASE_SCRIPT: minify(BASE_SOURCE),
    OPEN_SCRIPT: minify(OPEN_SOURCE),
    EMAIL_SCRIPT: minify(EMAIL_SOURCE),
    KEYS_SCRIPT: minify(KEYS_SOURCE),
    FORM_SCRIPT: minify(FORM_SOURCE),
    LAYER_SCRIPT: minify(LAYER_SOURCE),
    FOLLOW_SCRIPT: minify(FOLLOW_SOURCE),
    CALENDAR_SCRIPT: minify(CALENDAR_SOURCE),
    DAYS_SCRIPT: minify(DAYS_SOURCE),
    SAY_SCRIPT: minify(SAY_SOURCE),
    SHARE_SCRIPT: minify(SHARE_SOURCE),
    TABS_SCRIPT: minify(TABS_SOURCE),
    BACK_SCRIPT: minify(BACK_SOURCE),
    READ_SCRIPT: minify(READ_SOURCE),
    FILM_SCRIPT: minify(FILM_SOURCE),
    HOVER_SCRIPT: ';' + shipHost('hoverHost', 'hostHover', 'document'),
    STATES_SCRIPT: shipHost(),
    PICTURES_SCRIPT: shipHost('picturesHost', 'hostPictures'),
    TIMELINE_SCRIPT: renderTimeline(),
    PLAYBACK_TIMELINE_SCRIPT: renderTimeline(true),
    TRIGGERS_TIMELINE_SCRIPT: renderTimeline(false, false),
    GPU_HOST_PATH,
    GPU_HOST_SCRIPT,
    GPU_HOST_INTEGRITY,
    GPU_LOADER_SCRIPT,
    LIVE_PATH: '_culm/live.js',
    LIVE_SCRIPT,
    LIVE_INTEGRITY: hash(LIVE_SCRIPT),
    POLLING_SCRIPT,
    POLLING_INTEGRITY: hash(POLLING_SCRIPT),
    ROWS_PATH: '_culm/rows.js',
    ROWS_SCRIPT,
    ROWS_INTEGRITY: hash(ROWS_SCRIPT),
    NAV_PATH: '_culm/nav.js',
    NAV_SCRIPT,
    NAV_INTEGRITY: hash(NAV_SCRIPT),
    ISLANDS_PATH: '_culm/islands.js',
    ISLANDS_SCRIPT,
    ISLANDS_INTEGRITY: hash(ISLANDS_SCRIPT),
    POINTER_PATH: '_culm/pointer.js',
    POINTER_SCRIPT,
    POINTER_INTEGRITY: hash(POINTER_SCRIPT),
    BEACON_PATH: '_culm/beacon.js',
    BEACON_SCRIPT,
    BEACON_INTEGRITY: hash(BEACON_SCRIPT),
    VENDORS_PATH: '_culm/vendors.js',
    VENDORS_SCRIPT,
    VENDORS_INTEGRITY: hash(VENDORS_SCRIPT),
    PAGE_PATH: '_culm/page.js',
    PAGE_SCRIPT,
    PAGE_INTEGRITY: hash(PAGE_SCRIPT),
    LIST_PATH: '_culm/list-tools.js',
    LIST_SCRIPT,
    LIST_INTEGRITY: hash(LIST_SCRIPT),
    TOOLS_PATH: '_culm/tools.js',
    TOOLS_SCRIPT,
    TOOLS_INTEGRITY: hash(TOOLS_SCRIPT),
    SEARCH_PATH: '_culm/search.js',
    SEARCH_SCRIPT,
    SEARCH_INTEGRITY: hash(SEARCH_SCRIPT),
    SCHEME_SCRIPT,
    SCHEME_INTEGRITY: hash(SCHEME_SCRIPT),
    FRAME_SCRIPT,
  }
  // Hash the original untyped exports so type annotations don't change the digest.
  const digestInput = Object.entries(scripts)
    .map(([k, v]) => `export const ${k} = ${JSON.stringify(v)}\n`)
    .join('')
  return scriptModule({
    ...scripts,
    SCRIPTS_DIGEST: createHash('sha256').update(digestInput).digest('hex'),
  })
}

const measureDir = new URL('../packages/core/src/measure/', import.meta.url)

/** measureNodes (typed, in probe.ts) as PROBE_SCRIPT: the function minified for ES2018, a function expression `(document, window, width) => raw`. */
export function renderProbe(): string {
  const src = readFileSync(new URL('probe.ts', measureDir), 'utf8')
  // measureNodes must end at the first line that is a lone `}` (the function's last line)
  const from = src.indexOf('export function measureNodes')
  const end = from >= 0 ? src.indexOf('\n}\n', from) : -1
  if (from < 0 || end < 0)
    throw Error(
      'probe.ts does not contain expected export function measureNodes',
    )
  const fn = transformSync(src.slice(from, end + 3), {
    loader: 'ts',
    minify: true,
    target: 'es2018', // object spread stays inline; es2017 would put a helper outside the function
  })
    .code.trim()
    .replace(/^export function measureNodes/, 'function')
  return scriptModule({ PROBE_SCRIPT: `(${fn})` })
}

/** The GPU host as GPU_REFUSAL_SCRIPT, for `culm check` alone. */
export function renderGpuRefusals(): string {
  return scriptModule({ GPU_REFUSAL_SCRIPT: renderGpuHost(true) })
}

const surfaceDir = new URL('../packages/surface/src/', import.meta.url)

/**
 * The code of `statesHost.ts` that the mount goes without: each part serves triggers that a surface refuses (`surface.trigger`), and
 * `gen-scripts.spec.ts` holds each to its refusal. Before a surface takes one, its part comes back here, and `mountHost.ts` passes what that
 * part reads: the page root for a site value, `IntersectionObserver` for the view.
 */
export const SURFACE_WITHOUT: {
  triggers: Trigger[]
  code: string
  by: string
}[] = [
  {
    triggers: [{ on: 'click', do: { value: 'v', to: 'a' } }],
    code: "if (v == 'value') {",
    by: 'if (false) {',
  },
  {
    triggers: [{ on: 'hover', do: { set: 'pick', to: 'b' } }],
    code: "if (ev == 'hover') {",
    by: 'if (false) {',
  },
  {
    triggers: [
      { on: 'enter-view', do: { set: 'pick', to: 'b' } },
      { on: 'leave-view', do: { set: 'pick', to: 'b' } },
    ],
    code: '/-view$/.test(ev) &&',
    by: 'false &&',
  },
]
const surfaceStates: Plugin = {
  name: 'surface-states',
  setup(b) {
    b.onLoad({ filter: /[\\/]scripts[\\/]statesHost\.ts$/ }, a => ({
      contents: SURFACE_WITHOUT.reduce(
        (source, { code, by }) => replaced(source, code, () => by),
        // read by the view part alone
        replaced(
          readFileSync(a.path, 'utf8'),
          'IO = w.IntersectionObserver,',
          () => '',
        ),
      ),
      loader: 'ts',
    }))
  },
}

const surfaceBundle = async (contents: string): Promise<string> =>
  (
    await build({
      stdin: { contents, resolveDir: fileURLToPath(surfaceDir), loader: 'ts' },
      bundle: true,
      format: 'esm',
      target: 'es2022',
      platform: 'browser',
      minify: true,
      conditions: ['@culmjs/source'],
      legalComments: 'none',
      plugins: [surfaceStates],
      write: false,
    })
  ).outputFiles[0]!.text
const surfaceModule = async (contents: string): Promise<string> =>
  `// Generated by scripts/gen-scripts.ts. Do not edit; run \`npm run gen:scripts\`.\n${await surfaceBundle(contents)}`

/** The browser mount: one ES module, self-contained; only `mountSurface` is exported. */
export const renderMount = (): Promise<string> =>
  surfaceModule("export { mountSurface } from './mountHost.ts'")

/** The island module of a surface in a page, with the mount in it. */
export const renderPage = (): Promise<string> =>
  surfaceModule("export { default } from './pageHost.ts'")

/** The MCP Apps view as FRAME_SOURCE: one HTML5 document, the mount and frameHost.ts inline, built with `renderMount`'s settings. */
export async function renderFrame(): Promise<string> {
  // the file itself, not an import of it: the package declares no side effects, so esbuild would drop the import
  const js = (
    await surfaceBundle(
      readFileSync(new URL('frameHost.ts', surfaceDir), 'utf8'),
    )
  ).trim()
  if (/<\/script/i.test(js)) throw Error('the bundle closes its own script')
  const doc = `<!doctype html><meta charset=utf-8><title>Surface</title><body><script type=module>${js}</script>`
  return scriptModule({ FRAME_SOURCE: doc })
}

/** The script that makes page tools of a surface in a page (`_culm/surface-tools.js`): a classic script, which every browser runs that loads such a page, as it does agent-tools.js. */
export const renderPageTools = (): string =>
  `// Generated by scripts/gen-scripts.ts. Do not edit; run \`npm run gen:scripts\`.\n${shareScriptKeys(
    buildSync({
      stdin: {
        contents:
          "import { hostPageTools } from './pageToolsHost.ts';hostPageTools(document,window)",
        resolveDir: fileURLToPath(surfaceDir),
        loader: 'ts',
      },
      bundle: true,
      format: 'iife',
      target: 'es2022',
      minify: true,
      write: false,
    }).outputFiles[0]!.text.trim(),
    ['defaults', 'vars'],
    false,
    'es2022',
  )}\n`

const agentDir = new URL('../packages/webmcp/src/', import.meta.url)

// only a browser with `document.modelContext` runs it, and each of those (Chrome 156 and later) has this syntax
const AGENT_TARGET = 'es2022'

/** A tool script (hostAgent in agentHost.ts, hostMore in agentTools.ts) minified, before key sharing: finished text that calls itself with `document` and `window`. */
export function plainAgentCode(
  file = 'agentHost.ts',
  name = 'hostAgent',
): string {
  const src = transformSync(readFileSync(new URL(file, agentDir), 'utf8'), {
    loader: 'ts',
    target: AGENT_TARGET,
  }).code.trim()
  // the leading comment survives the transform and is dropped here
  const head = `export function ${name}`
  const from = src.indexOf(head)
  if (from < 0) throw Error(`${file} does not export ${name}`)
  const fn = src.slice(from + head.length).replace(') {', ') => {')
  return transformSync(`(${lets(fn)})(document,window)`, {
    minify: true,
    target: AGENT_TARGET,
  }).code.trim()
}

/** hostAgent as AGENT_SOURCE and hostMore as MORE_SOURCE, each in whichever of its plain and key-shared forms is shorter. */
export function renderAgentSource(): string {
  const text = (plain: string) => {
    const shared = shareScriptKeys(
      plain,
      ['defaults', 'vars'],
      false,
      AGENT_TARGET,
    )
    return Buffer.byteLength(shared) < Buffer.byteLength(plain) ? shared : plain
  }
  return scriptModule({
    AGENT_SOURCE: text(plainAgentCode()),
    MORE_SOURCE: text(plainAgentCode('agentTools.ts', 'hostMore')),
  })
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  writeFileSync(new URL('scriptsMin.ts', dir), render())
  writeFileSync(new URL('probeMin.ts', measureDir), renderProbe())
  writeFileSync(new URL('gpuRefusalMin.ts', measureDir), renderGpuRefusals())
  writeFileSync(new URL('agentSource.ts', agentDir), renderAgentSource())
  writeFileSync(new URL('mount.js', surfaceDir), await renderMount())
  writeFileSync(new URL('page.js', surfaceDir), await renderPage())
  writeFileSync(new URL('pageTools.js', surfaceDir), renderPageTools())
  writeFileSync(new URL('frameSource.ts', surfaceDir), await renderFrame())
}
