import { readFileSync } from 'node:fs'
import { access, readFile, writeFile } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { parse as parseJsonc } from 'jsonc-parser'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { buildSite, fileHashes } from '../build/bundle.ts'
import { media, readAsset, refusal } from '../folder/files.ts'
import { startDev } from '../dev/server.ts'
import { expandShortForm } from '../folder/write.ts'
import { fileStore, withFolderLock, writeAtomic } from '../folder/store.ts'
import { islandHashes } from '../folder/islands.ts'
import { loadFolder } from '../folder/load.ts'
import { parseFile } from '../folder/jsonc.ts'
import { sharedHostNotices } from '@culmjs/core'
import type { Problem, SiteDocument, TreeRef } from '@culmjs/core'
import { apply, type Allow } from '@culmjs/core/ops'
import { fetchFor, type FetchOptions } from '../folder/fetch.ts'
import { readHeld } from '../folder/held.ts'
import { openProject, type Project } from '../folder/project.ts'
import { agentsMayTurnToolsOn, type Located } from '../folder/plugins.ts'
import { runMeasure } from '../measure/run.ts'
import { createMcpServer } from '../mcp/server.ts'
import { listenLocal } from '../mcp/http.ts'
import { lockPackages, protect, toolsOnGuard } from '../mcp/protect.ts'
import { authoringSchema } from '../schema/authoring.ts'
import { locateFinding } from '../folder/locateFinding.ts'
import { renderImage, type RenderInput } from '../render/render.ts'
import { isObj } from '../shared.ts'
import {
  formatLocated,
  pluginLines,
  printTools,
  shippedText,
  toolNotices,
  toolsCount,
  toolsText,
} from './print.ts'
import { init } from './init.ts'
import { addPackage, checkPackageFolder } from '../packages/add.ts'
import {
  approvePackage,
  factLines,
  line,
  terminalConfirm,
} from '../packages/approve.ts'
import {
  packageNames,
  opaquePackages,
  scrubFinding,
} from '../packages/agent.ts'
import { readLock } from '../packages/lock.ts'
import { MANIFEST_FILE } from '../packages/manifest.ts'

export interface Io {
  /** The project folder; default: the working folder. */
  cwd?: string
  out?: (text: string) => void
  err?: (text: string) => void
  /** Replaces the measuring run (tests). */
  measure?: typeof runMeasure
  /** The streams `culm approve` asks a person through; default: this process's standard input and output. A pipe is no terminal. */
  terminal?: {
    input: Readable & { isTTY?: boolean }
    output: Writable & { isTTY?: boolean }
  }
}

const USAGE = `Usage: culm <command> [options]

Commands:
  init <folder> [--from folder]
                               write a new site
  dev [--port n]               serve the site, recompile on save (default port 4321)
  build                        write the compiled site to the output folder
  check [--chrome path] [--classes 1,2,3]
                               validate, then measure every page in Chrome
                               (in a package folder: validate the package)
  add <spec>                   copy a package, name@1.2.3 or git+https://…#<commit>,
                               into packages/ and wait for approval
  approve <name>               a person at a terminal approves a package that was added:
                               it shows what the package is and asks for its name, typed
  agents on|off                turn the site's declared tools on (a person at a terminal:
                               it shows them and asks for the site's name, typed) or off
  expand <file> <id>           rewrite the short form <id> in <file> as its nodes
  render [spec.json | page] --out <file>
                               export a standalone node/page/shape as PNG, WebP, or SVG
  schema                       write culm.schema.json in the project folder
  mcp [--port n] [--chrome path] [--full | --sections]
                               JSON authoring by default; --full exposes the low-level tools;
                               --sections serves 5 tools with short write receipts
                               serve the site to an agent over standard input and
                               output; --port also opens a local port with a token

Exit codes: 0 done, 1 problems or findings, 2 wrong usage, no browser, or approve or agents on with no terminal.
--chrome (or CULM_CHROME) names the Chrome or Chromium that measuring opens.
`

const stdout = (text: string) => void process.stdout.write(text)
const stderr = (text: string) => void process.stderr.write(text)

/** Resolves on the first of SIGINT, SIGTERM and `also`. */
const untilStopped = (also: Promise<unknown> = new Promise(() => {})) =>
  new Promise<void>(done => {
    const stop = () => {
      process.off('SIGINT', stop)
      process.off('SIGTERM', stop)
      done()
    }
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    void also.then(stop)
  })

/**
 * `culm agents on|off`: a person's own change, so it goes through the folder store with no guard and is a recorded revision. `on` shows
 * the tools of the revision it will change and is made only if the site is still that when the person has typed its name.
 */
async function setTools(
  cwd: string,
  project: Project,
  on: boolean,
  terminal: NonNullable<Io['terminal']>,
  out: (text: string) => void,
  show: (problems: Located[]) => void,
  err: (text: string) => void,
): Promise<number> {
  const store = await fileStore(cwd, project.registry)
  const head = await store.head('site')
  if ('problems' in head) return (show(head.problems), 1)
  if ((head.doc.agents !== undefined) === on) {
    out(`Tools are already ${on ? 'on' : 'off'}.\n`)
    return 0
  }
  if (on) {
    const name = head.doc.name.trim()
    if (!name) {
      err(
        'The site has no name to type; give it one in site.json, then run this again.\n',
      )
      return 1
    }
    const confirm = terminalConfirm(
      name,
      terminal.input,
      terminal.output,
      `Type the site's name (${line(name, Infinity)}) to turn tools on, anything else to decline: `,
    )!
    // the count last, directly above the question
    const shown = `${toolsText(head.doc, project.registry)}${toolsCount(head.doc, project.registry)}`
    if (!(await confirm(shown))) {
      err('Tools were not turned on. Nothing was changed.\n')
      return 1
    }
    // a hand edit makes no new revision, so the revision check alone would not see it
    const now = await store.head('site')
    if ('problems' in now) return (show(now.problems), 1)
    if (!isDeepStrictEqual(now.doc, head.doc)) {
      err(
        'The site changed while you were deciding; tools were not turned on. Run culm agents on again.\n',
      )
      return 1
    }
  }
  const key = randomUUID()
  const send = (baseRevision: number) =>
    apply(store, project.registry, {
      site: 'site',
      baseRevision,
      key,
      ops: [{ op: 'setAgents', agents: on ? { tools: true } : null }],
    })
  let r = await send(head.revision)
  // The store refuses its first commit after a hand edit, which it then records as a revision of its own. Sent once more, and only while
  // the site is still the one read above.
  if (!r.ok && r.problems[0]?.code === 'REVISION_CONFLICT') {
    const now = await store.head('site')
    if (!('problems' in now) && isDeepStrictEqual(now.doc, head.doc))
      r = await send(now.revision)
  }
  if (!r.ok) return (show(r.problems), 1)
  out(`Tools are ${on ? 'on' : 'off'}.\n`)
  return 0
}

/**
 * The options `culm mcp` serves a folder with. The map and the data are read again whenever the store reads the folder, so a later
 * change, by a batch or by hand, is located and used as it is now. Exported so the journey tests serve a folder the same way.
 */
export async function folderMcpOptions(
  cwd: string,
  project: Project,
  executable?: string,
  fetchOptions?: FetchOptions,
) {
  const { loaded } = project
  let map = loaded.map
  // what the authors of packages called their nodes, kept as the folder is read
  let authored = loaded.doc ? packageNames(loaded.doc, map) : []
  const packageLock = lockPackages(
    id => map.pieceFile(id)?.startsWith('packages/') === true,
    // the sources culm.json binds, read as it is now (a person may have changed it since the server started)
    () => {
      const bound: Record<string, string> = {}
      try {
        const v = parseFile(readFileSync(join(cwd, 'culm.json'), 'utf8')).value
        const all = isObj(v) && isObj(v.packages) ? v.packages : {}
        for (const [pkg, c] of Object.entries(all))
          if (isObj(c) && isObj(c.sources))
            for (const to of Object.values(c.sources))
              if (typeof to === 'string') bound[to] = pkg
      } catch {
        // no culm.json to read: nothing is bound
      }
      return bound
    },
  )
  // culm.json as it is now; anything that keeps it from being read is off
  const mayTurnToolsOn = () => {
    try {
      return agentsMayTurnToolsOn(readFileSync(join(cwd, 'culm.json'), 'utf8'))
    } catch {
      return false
    }
  }
  const allow: Allow = (op, doc, head) => {
    const refused = protect(op, doc, head)
    if (refused) return refused
    // the setting is read only when the guard would refuse, and honoured nowhere else
    const toolsOn = toolsOnGuard(op, doc, head)
    if (toolsOn && !mayTurnToolsOn()) return toolsOn
    return packageLock(op, doc, head)
  }
  let data = loaded.data
  const store = await fileStore(cwd, project.registry, {
    onHead(now) {
      map = now.map
      data = now.data
      if (now.doc) authored = packageNames(now.doc, now.map)
      // Installed plugins and their registry are fixed for this MCP session.
      // A later opt-out must not leave that registry's GPU grant usable.
      if (project.registry.gpu?.enabled) {
        const text = now.files.find(f => f.path === 'culm.json')?.text ?? ''
        const config = parseFile(text, 1).value
        if (
          !isObj(config) ||
          !isObj(config.features) ||
          config.features.gpu !== true
        )
          return {
            code: 'UNSUPPORTED_CAPABILITY',
            file: 'culm.json',
            path: 'features.gpu',
            message:
              'GPU support is no longer enabled. Reopen the folder session to use its current configuration.',
          }
      }
    },
  })
  return {
    store,
    registry: project.registry,
    site: 'site',
    // name and version only: where a plug-in is on disk is not an agent's to read
    plugins: project.plugins.loaded.map(({ name, npmVersion }) => ({
      name,
      npmVersion,
    })),
    get data() {
      return data
    },
    // the guard of every session, and the one that keeps a package's own pieces as they were approved
    // an agent reads the pieces of a package as references, never as the author's nodes and texts
    redact: (doc: SiteDocument) => opaquePackages(doc, map),
    scrubFinding: scrubFinding(() => authored),
    allow,
    folder: true,
    cwd,
    images: project.config.images,
    executable,
    // the hashes of assets/ and fonts/, read again for each measure
    files: () => fileHashes(cwd),
    // a Google family or generated image a batch names is fetched once into fonts/ or assets/gen/ (hosts are a parameter for fake tests)
    fetch: (
      ops: unknown[],
      doc: SiteDocument,
      offline?: boolean,
      defer?: boolean,
    ) =>
      fetchFor(
        cwd,
        doc,
        ops,
        offline
          ? {
              ...fetchOptions,
              images: project.config.images,
              offline: true,
              get: () => Promise.reject(new Error('no network for a replay')),
            }
          : { images: project.config.images, ...fetchOptions },
        defer,
      ),
    held: () => readHeld(cwd),
    assets: (p: string) => readAsset(cwd, p),
    // a problem the store already located stays as it is
    locate: <P extends Problem>(p: P): P =>
      (p as { file?: string }).file ? p : (map.locateProblem(p) as P),
    pageFile: (id: string) => map.pageFile(id),
    // the folder may have changed since the server started
    build: async () => buildSite(await openProject(cwd)),
    // copies the package and returns its facts; nothing the agent can reach approves it
    addPackage: (spec: string) => addPackage(cwd, spec, { fromAgent: true }),
  }
}

export async function main(argv: string[], io: Io = {}): Promise<number> {
  const cwd = resolve(io.cwd ?? process.cwd())
  const out = io.out ?? stdout
  const err = io.err ?? stderr
  const usage = (why?: string) => {
    err(`${why ? `${why}\n\n` : ''}${USAGE}`)
    return 2
  }
  const show = (problems: Located[]) =>
    problems.forEach(p => err(`${formatLocated(p)}\n`))

  let parsed
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        help: { type: 'boolean' },
        port: { type: 'string' },
        chrome: { type: 'string' },
        full: { type: 'boolean' },
        sections: { type: 'boolean' },
        from: { type: 'string' },
        classes: { type: 'string' },
        out: { type: 'string' },
        id: { type: 'string' },
        size: { type: 'string' },
        scale: { type: 'string' },
        format: { type: 'string' },
        transparent: { type: 'boolean' },
        dark: { type: 'boolean' },
      },
    })
  } catch (e) {
    return usage(e instanceof Error ? e.message : String(e))
  }
  const { values, positionals } = parsed
  if (values.help) {
    out(USAGE)
    return 0
  }
  const [command, ...args] = positionals
  const wants: Record<
    string,
    {
      args: number | [number, number]
      port?: true
      chrome?: true
      from?: true
      classes?: true
      render?: true
    }
  > = {
    dev: { args: 0, port: true },
    build: { args: 0 },
    check: { args: 0, chrome: true, classes: true },
    add: { args: 1 },
    approve: { args: 1 },
    agents: { args: 1 },
    expand: { args: 2 },
    render: { args: [0, 1], chrome: true, render: true },
    schema: { args: 0 },
    mcp: { args: 0, port: true, chrome: true },
    init: { args: 1, from: true },
  }
  const want = command ? wants[command] : undefined
  if (values.full && command !== 'mcp') return usage('--full is for culm mcp.')
  if (values.sections && command !== 'mcp')
    return usage('--sections is for culm mcp.')
  if (values.sections && values.full)
    return usage('Use --sections or --full, not both.')
  if (!command || !want)
    return usage(command ? `Unknown command "${command}".` : undefined)
  const [minArgs, maxArgs] = Array.isArray(want.args)
    ? want.args
    : [want.args, want.args]
  if (args.length < minArgs || args.length > maxArgs)
    return usage(
      minArgs === maxArgs
        ? `culm ${command} takes ${minArgs} argument${minArgs === 1 ? '' : 's'}.`
        : `culm ${command} takes ${minArgs} to ${maxArgs} arguments.`,
    )
  if (values.port !== undefined && !want.port)
    return usage(`culm ${command} has no --port.`)
  if (values.chrome !== undefined && !want.chrome)
    return usage(`culm ${command} has no --chrome.`)
  if (values.from !== undefined && !want.from)
    return usage(`culm ${command} has no --from.`)
  if (values.classes !== undefined && !want.classes)
    return usage(`culm ${command} has no --classes.`)
  for (const flag of [
    'out',
    'id',
    'size',
    'scale',
    'format',
    'transparent',
    'dark',
  ] as const)
    if (values[flag] !== undefined && !want.render)
      return usage(`culm ${command} has no --${flag}.`)
  let classes: (1 | 2 | 3)[] | undefined
  if (values.classes !== undefined) {
    const parts = values.classes
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
    if (!parts.length || parts.some(p => !['1', '2', '3'].includes(p)))
      return usage(
        `--classes expects 1, 2 or 3 separated by commas, not "${values.classes}".`,
      )
    classes = [...new Set(parts.map(Number))].sort() as (1 | 2 | 3)[]
  }
  let port: number | undefined
  if (values.port !== undefined) {
    port = /^\d{1,5}$/.test(values.port) ? Number(values.port) : NaN
    if (!(port <= 65535))
      return usage(
        `--port needs a number from 0 to 65535, not "${values.port}".`,
      )
  }

  if (command === 'agents' && args[0] !== 'on' && args[0] !== 'off')
    return usage('culm agents takes on or off.')

  // Approval needs a person: the question is made only when both streams are terminals, and nothing else can answer it (no option,
  // no variable, no piped input). This is decided before the folder is read or anything is shown.
  const terminal = io.terminal ?? {
    input: process.stdin,
    output: process.stdout,
  }
  const confirm =
    command === 'approve'
      ? terminalConfirm(args[0]!, terminal.input, terminal.output)
      : undefined
  if (command === 'approve' && !confirm) {
    err('Approval needs a person at a terminal.\n')
    return 2
  }
  // the same check for turning tools on; the word to type, the site's name, is not known yet
  if (
    command === 'agents' &&
    args[0] === 'on' &&
    !terminalConfirm('', terminal.input, terminal.output)
  ) {
    err('Turning tools on needs a person at a terminal.\n')
    return 2
  }

  if (command === 'init') {
    try {
      const r = await init(resolve(cwd, args[0]!), { from: values.from })
      if (!r.ok) return (r.problems.forEach(p => err(`${p.message}\n`)), 1)
      const dir = args[0]!
      const shown = /^[\w@%+=:,./-]+$/.test(dir)
        ? dir
        : `'${dir.replaceAll("'", `'\\''`)}'`
      out(
        `Wrote ${r.files.length} files to ${dir}\nNext: cd ${shown} && npm install && npx culm dev\n`,
      )
      return 0
    } catch (e) {
      err(`${e instanceof Error ? e.message : String(e)}\n`)
      return 1
    }
  }

  if (command === 'render') {
    const outPath = values.out
    if (!outPath) return usage('culm render requires --out <file>.')
    let scale: number | undefined
    if (values.scale !== undefined) {
      scale = /^[1-4]$/.test(values.scale) ? Number(values.scale) : NaN
      if (!Number.isInteger(scale))
        return usage('--scale must be 1, 2, 3, or 4.')
    }
    if (
      values.format !== undefined &&
      !['png', 'webp', 'svg'].includes(values.format)
    )
      return usage('--format must be png, webp, or svg.')
    try {
      const target = args[0]
      const isFile =
        target !== undefined &&
        (/\.(jsonc?)$/i.test(target) ||
          (await access(resolve(cwd, target)).then(
            () => true,
            () => false,
          )))
      const hasProject = await access(join(cwd, 'culm.json')).then(
        () => true,
        () => false,
      )
      const project = hasProject ? await openProject(cwd) : undefined
      if (project && !isFile && project.loaded.problems.length) {
        show(project.loaded.problems)
        return 1
      }
      let spec: RenderInput = {
        out: outPath,
        ...(values.id ? { id: values.id } : {}),
        ...(values.size ? { size: values.size } : {}),
        ...(scale ? { scale } : {}),
        ...(values.format
          ? { format: values.format as 'png' | 'webp' | 'svg' }
          : {}),
        ...(values.transparent ? { transparent: true } : {}),
        ...(values.dark ? { dark: true } : {}),
      }
      if (isFile) {
        const raw = await readFile(resolve(cwd, target!), 'utf8')
        const parsedSpec = parseJsonc(raw)
        if (!isObj(parsedSpec)) {
          err(`${target} must be a JSON object.\n`)
          return 1
        }
        const fromFile: RenderInput =
          typeof parsedSpec.kind === 'string'
            ? { node: parsedSpec }
            : (parsedSpec as RenderInput)
        spec = {
          ...fromFile,
          ...spec,
          out: outPath,
        }
      } else if (target) {
        spec.page = target
      }
      const res = await renderImage(spec, {
        cwd,
        containInDir: Boolean(hasProject),
        doc: project?.loaded.doc,
        registry: project?.registry,
        data: project?.loaded.data,
        fonts: project?.held.fonts,
        icons: project?.held.icons,
        assets: p => readAsset(cwd, p),
        executable: values.chrome,
        images: project?.config.images,
      })
      if (!res.ok) {
        show(res.problems)
        return res.problems.some(p => p.code === 'MEASUREMENT_INCOMPLETE')
          ? 2
          : 1
      }
      for (const f of res.findings) err(`${formatLocated(f)}\n`)
      out(
        `Rendered ${res.out ?? outPath} (${res.format}, ${res.width}x${res.height}@${res.scale}x, ${res.bytes} bytes, ${res.findings.length} findings)\n`,
      )
      return res.findings.length ? 1 : 0
    } catch (e) {
      err(`${e instanceof Error ? e.message : String(e)}\n`)
      return 1
    }
  }

  try {
    // a folder with a package manifest is a package: an author checks it before sharing it
    if (
      command === 'check' &&
      (await access(join(cwd, MANIFEST_FILE)).then(
        () => true,
        () => false,
      ))
    ) {
      const { problems, facts } = await checkPackageFolder(cwd)
      if (problems.length) return (show(problems), 1)
      out(`The package has no problems.\n${factLines(facts!)}`)
      return 0
    }
    const exists = await access(join(cwd, 'culm.json')).then(
      () => true,
      () => false,
    )
    if (!exists) {
      show([
        {
          code: 'INVALID_DOCUMENT',
          message: 'culm.json is missing: this is not a Culm project folder.',
          file: 'culm.json',
        },
      ])
      return 1
    }
    if (command === 'dev') {
      const s = await startDev(cwd, port === undefined ? {} : { port })
      out(`Serving ${s.url}\n`)
      await untilStopped()
      await s.close()
      return 0
    }

    if (command === 'add') {
      const r = await addPackage(cwd, args[0]!)
      if (!r.ok) return (show(r.problems), 1)
      out(
        `Added ${r.name} to packages/${r.name} (${r.fingerprint}).\n${factLines(r.facts)}`,
      )
      if (r.note) out(`${r.note}\n`)
      out(`It is waiting for approval. A person runs: ${r.command}\n`)
      return 0
    }

    if (command === 'approve') {
      const name = args[0]!
      const r = await approvePackage(cwd, name, confirm!)
      if (!r.ok) return (show(r.problems), 1)
      const at = (await readLock(cwd)).packages[name]?.fingerprint
      out(
        `Approved ${name} (${at}). A site may use it as { "use": "${name}/<component>" }.\n`,
      )
      return 0
    }

    const project: Project = await openProject(cwd)
    const { loaded } = project
    // a plug-in, a block file or a data field that fails leaves no registry to serve; any other problem is the agent's to see, located
    const registryProblem = (p: Located) =>
      p.file === 'culm.json' ||
      p.file?.startsWith('blocks/') ||
      p.file?.startsWith('data/')
    // before the stop below: a refused plug-in is one of its problems
    if (command === 'check')
      for (const l of pluginLines(project.plugins)) err(`${l}\n`)
    if (
      command === 'mcp' || command === 'schema'
        ? loaded.problems.some(registryProblem)
        : loaded.problems.length
    ) {
      show(loaded.problems)
      return 1
    }

    if (command === 'agents')
      return await setTools(
        cwd,
        project,
        args[0] === 'on',
        terminal,
        out,
        show,
        err,
      )

    if (command === 'schema') {
      await writeFile(
        join(cwd, 'culm.schema.json'),
        `${JSON.stringify(authoringSchema(project.registry), null, 2)}\n`,
      )
      out('Wrote culm.schema.json\n')
      return 0
    }
    if (command === 'build') {
      const r = await buildSite(project)
      if (!r.ok) return (show(r.problems), 1)
      for (const n of r.notices) err(`${formatLocated(n)}\n`)
      for (const n of sharedHostNotices(loaded.doc!)) err(`${n}\n`)
      out(`Built ${r.files.length} files to ${r.out}\n`)
      // only a host with a header file of its own is certain to send it; for an unset or other host `_headers` is written for any host that reads it
      const host = project.config.host
      out(
        r.policyDelivery === 'header' && (!host || host === 'other')
          ? '_headers is written; a host that reads it (Netlify, Cloudflare Pages) sends the policy as a header; otherwise only the <meta> applies, without frame-ancestors.\n'
          : r.policyDelivery === 'header'
            ? `The site policy is written to _headers${host === 'vercel' ? ' and vercel.json' : host === 'firebase' ? ' and firebase.json' : ''}, so the host sends it as a header.\n`
            : 'This host cannot send headers: the site policy reaches visitors only in the <meta> of each page, which leaves out frame-ancestors and report-uri.\n',
      )
      out(shippedText(r.tools))
      return 0
    }

    if (command === 'expand') {
      const [file, id] = args as [string, string]
      const rel = relative(cwd, resolve(cwd, file)).split(sep).join('/')
      const res = await withFolderLock(cwd, async () => {
        const fresh = await loadFolder(cwd, project.registry)
        if (!fresh.doc || fresh.problems.length)
          return { problems: fresh.problems }
        const trees: TreeRef[] = [
          'header',
          'footer',
          ...fresh.doc.pages.map(p => ({ page: p.id })),
          ...fresh.doc.components.map(c => ({ component: c.id })),
        ]
        const origin = trees
          .map(t => fresh.map.origin(t, id))
          .find(o => o?.file === rel && o.form === 'short')
        const text = fresh.files.find(f => f.path === rel)?.text
        const next =
          origin && text !== undefined
            ? expandShortForm(text, origin.path, project.registry, rel)
            : undefined
        if (next === undefined) {
          return {
            problems: [
              {
                code: 'INVALID_OPERATION' as const,
                message: `"${id}" is not a short form in ${rel}.`,
                file: rel,
              },
            ],
          }
        }
        await writeAtomic(cwd, rel, next)
        return { problems: [] as Located[] }
      })
      if (res.problems.length) {
        show(res.problems)
        return 1
      }
      out(`Expanded ${id} in ${rel}\n`)
      return 0
    }

    if (command === 'check') {
      for (const n of sharedHostNotices(loaded.doc!)) err(`${n}\n`)
      const { refused, hashes } = await media(cwd)
      if (refused.size) {
        show([...refused].map(([rel, why]) => refusal(rel, why)))
        return 1
      }
      printTools(loaded.doc!, project.registry, out)
      for (const n of toolNotices(
        loaded.doc!,
        project.registry,
        project.plugins,
      ))
        out(`${n}\n`)
      const report = await (io.measure ?? runMeasure)({
        doc: loaded.doc!,
        registry: project.registry,
        data: loaded.data,
        revision: 0,
        executable: values.chrome,
        ...(classes ? { classes } : {}),
        files: [...hashes, ...(await islandHashes(cwd))],
        fonts: project.held.fonts,
        icons: project.held.icons,
        assets: p => readAsset(cwd, p),
      })
      for (const f of report.findings)
        err(
          `${formatLocated(
            locateFinding(
              f,
              p => loaded.map.locateProblem(p) as typeof p,
              id => loaded.map.pageFile(id),
            ),
          )}\n`,
        )
      for (const i of report.incomplete)
        err(`${i.page}: ${formatLocated(i.problem)}\n`)
      out(
        `Measured ${report.measured.length} cells: ${report.findings.length} findings, ${report.incomplete.length} not measured.\n`,
      )
      return report.incomplete.length
        ? 2
        : report.findings.some(f => f.class < 3)
          ? 1
          : 0
    }

    const options = {
      ...(await folderMcpOptions(cwd, project, values.chrome)),
      jsonOps: !values.full,
      sections: values.sections,
    }
    const local =
      port === undefined
        ? undefined
        : await listenLocal(
            () => createMcpServer(options),
            port,
            line => err(`${line}\n`),
          )
    if (local) err(`MCP listening on http://127.0.0.1:${local.port}/\n`)
    const server = createMcpServer(options)
    await server.connect(new StdioServerTransport())
    await untilStopped(new Promise(r => process.stdin.once('end', r)))
    await server.close()
    await local?.close()
    return 0
  } catch (e) {
    err(`${e instanceof Error ? e.message : String(e)}\n`)
    return 1
  }
}
