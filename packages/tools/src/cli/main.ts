import { existsSync } from 'node:fs'
import { shown as readable } from '@culmjs/core/internal/projection'
import { access, readFile, stat } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import {
  buildFiles,
  buildPreflight,
  buildSite,
  everyProblem,
  lossNotices,
  openWhole,
} from '../build/bundle.ts'
import { readAsset } from '../folder/files.ts'
import { parseFile } from '../folder/jsonc.ts'
import { startDev } from '../dev/server.ts'
import { expandShortForm } from '../folder/write.ts'
import { fileStore, withFolderLock, writeAtomic } from '../folder/store.ts'
import { checkNotices, loadFolder } from '../folder/load.ts'
import { tryPlugin } from '../folder/pluginCheck.ts'
import { nameHint } from './blank.ts'
import { trackerOptions, widenedNotice } from '../folder/trackers.ts'
import {
  linkTextNotices,
  sharedHostNotices,
  unshownValueNotices,
} from '@culmjs/core'
import type { TreeRef } from '@culmjs/core'
import { apply } from '@culmjs/core/ops'
import { openProject, type Project } from '../folder/project.ts'
import { agentsMayTurnToolsOn, type Located } from '../folder/plugins.ts'
import { failsCheck } from '@culmjs/core/measure'
import { runMeasure } from '../measure/run.ts'
import type { Browser } from '../measure/browser.ts'
import { folderMcpOptions } from '../mcp/folderOptions.ts'
import { authoringSchema } from '../schema/authoring.ts'
import { locateFinding } from '../folder/locateFinding.ts'
import type { Finding, Report } from '@culmjs/core/measure'
import { renderImage, type RenderInput } from '../render/render.ts'
import { isObj } from '../shared.ts'
import {
  countsText,
  findingLines,
  foldLocated,
  formatLocated,
  noticeLine,
  pluginLines,
  printTools,
  shippedText,
  searchText,
  swapText,
  surfaceText,
  toolNotices,
  toolsCount,
  toolsText,
} from './print.ts'
import { init } from './init.ts'
import { addFont, addIcons } from './addHeld.ts'
import type { FetchOptions } from '../folder/fetch.ts'
import { addPackage, checkPackageFolder } from '../packages/add.ts'
import {
  approvePackage,
  factLines,
  line,
  terminalConfirm,
} from '../packages/approve.ts'
import { readLock } from '../packages/lock.ts'
import { MANIFEST_FILE, nameOk } from '../packages/manifest.ts'

export interface Io {
  /** The project folder; default: the working folder. */
  cwd?: string
  out?: (text: string) => void
  err?: (text: string) => void
  /** Replaces the measuring run (tests). */
  measure?: typeof runMeasure
  /** Replaces Chrome for `culm render` (tests). */
  browser?: Browser
  /** Replaces the hosts `culm add font` and `culm add icon` fetch from (tests). */
  fetch?: FetchOptions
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
  build [--fresh]              write the compiled site to the output folder; a page
                               whose sources did not change since the last build is
                               taken from it, and --fresh compiles every page
  check [--chrome path] [--classes 1,2,3] [--pages a,b]
        [--widths 1280,834,390] [--no-states]
                               validate, then measure every page in Chrome: as it opens,
                               then with each dialog open, each state and value set and
                               each live list filled with its sample rows (--no-states:
                               only as it opens); --classes 1 opens no browser, and
                               --pages takes the ids of pages
                               (in a folder with culm-package.json: validate that
                               package of data; for a code plug-in, culm check
                               --plugin . in its folder runs its code, with your
                               rights, and tries each of its blocks)
                               --plugin <folder> on dev, build and check runs the
                               plug-in you are writing in that folder, with your
                               rights; give it again for another
  add <spec>                   copy a package, name@1.2.3 or git+https://…#<commit>,
                               into packages/ and wait for approval
  add font <family> [--weights 400,700] [--italic]
                               fetch a Google font and its licence into fonts/
  add icon <set:name> …        fetch Iconify icons, such as lucide:camera, and the
                               licence of their set into assets/icons/
  approve <name>               a person at a terminal approves a package that was added:
                               it shows what the package is and asks for its name, typed
  agents on|off [--name text]  turn the site's declared tools on (a person at a terminal:
                               it shows them and asks for the site's name, typed; with
                               --name, no terminal, but culm.json must say
                               "agents": { "mayTurnToolsOn": true }) or off
  expand <file> <id>           rewrite the short form <id> in <file> as its nodes
  render [spec.json | page] --out <file> [--id node] [--size name|WxH] [--scale 1-4]
         [--format png|webp|svg] [--transparent] [--dark] [--chrome path]
                               export a standalone node/page/shape as PNG, WebP, or SVG;
                               --id exports one node of the page; --size is square, og,
                               poster, story, wide, icon or WIDTHxHEIGHT (16 to 4096 each,
                               default 1200x630); a width of 600 or less draws the
                               phone layout, 1024 or less the tablet layout;
                               --dark uses the dark scheme
  schema                       write culm.schema.json in the project folder
  mcp [--port n] [--chrome path] [--full | --sections]
                               JSON authoring by default; --full exposes the low-level tools;
                               --sections serves 5 tools with short write receipts
                               serve the site to an agent over standard input and
                               output; --port also opens a local port with a token;
                               a folder server also offers add_package (it cannot approve)

culm --version prints the version, culm --help this text.
Exit codes: 0 done, 1 problems or findings, 2 wrong usage, no browser, or approve or agents on with no terminal
(or, with --name, no consent in culm.json).
--chrome (or CULM_CHROME) names the Chrome or Chromium that measuring opens.
`

const stdout = (text: string) => void process.stdout.write(text)
const stderr = (text: string) => void process.stderr.write(text)

/** A reader that closed its end of the pipe (`culm check | head`) is not a failure of the command; any other stream error still is. */
const closedPipe = (e: NodeJS.ErrnoException) => {
  if (e.code !== 'EPIPE') throw e
}

/** Resolves on the first of SIGINT and SIGTERM. */
const untilStopped = () =>
  new Promise<void>(done => {
    const stop = () => {
      process.off('SIGINT', stop)
      process.off('SIGTERM', stop)
      done()
    }
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
  })

/** The signals that end a command that has Chrome open, with the exit code of each. */
const SIGNALS = [
  ['SIGHUP', 129],
  ['SIGINT', 130],
  ['SIGTERM', 143],
] as const

/** Runs work that opens Chrome. A signal meanwhile ends the process with 128 + its number through `process.exit`, so the browser's `exit` handler removes its temporary profile; a signal's default action would skip it. */
async function interruptible<T>(work: () => Promise<T>): Promise<T> {
  const on = SIGNALS.map(([signal, code]) => {
    const exit = () => process.exit(code)
    process.once(signal, exit)
    return [signal, exit] as const
  })
  try {
    return await work()
  } finally {
    for (const [signal, exit] of on) process.off(signal, exit)
  }
}

const NO_CONSENT =
  'culm agents on --name needs "agents": { "mayTurnToolsOn": true } in culm.json; without it, run culm agents on at a terminal.'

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
  /** `--name`: the site's name given in place of a person at a terminal, which culm.json must have allowed. */
  given?: string,
): Promise<number> {
  const store = await fileStore(cwd, project.registry, {
    // `--name` holds only while the culm.json of the snapshot a change is made to still consents; the store refuses a commit over any
    // other snapshot, so a consent withdrawn later is caught here, at the next read
    onHead: loaded =>
      on &&
      given !== undefined &&
      !agentsMayTurnToolsOn(
        loaded.files.find(f => f.path === 'culm.json')?.text ?? '',
      )
        ? { code: 'POLICY_VIOLATION', message: NO_CONSENT }
        : undefined,
  })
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
    // the count last, directly above the question
    const shown = `${toolsText(head.doc, project.registry)}${toolsCount(head.doc, project.registry)}`
    if (given !== undefined) {
      if (given !== name) {
        err('The name does not match the site name. Nothing was changed.\n')
        return 1
      }
      out(`${shown}\n`)
    } else {
      const confirm = terminalConfirm(
        name,
        terminal.input,
        terminal.output,
        `Type the site's name (${line(name, Infinity)}) to turn tools on, anything else to decline: `,
      )!
      if (!(await confirm(shown))) {
        err('Tools were not turned on. Nothing was changed.\n')
        return 1
      }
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
    if ('problems' in now) return (show(now.problems), 1)
    if (isDeepStrictEqual(now.doc, head.doc)) r = await send(now.revision)
  }
  if (!r.ok) return (show(r.problems), 1)
  out(`Tools are ${on ? 'on' : 'off'}.\n`)
  return 0
}

/**
 * What to write in culm.json for the live sources a package asks for and culm.json does not bind yet: once the package is approved,
 * the folder does not load until each is bound. Empty when there is nothing to bind.
 */
async function bindingNote(
  cwd: string,
  name: string,
  asks: string[],
): Promise<string> {
  const config = parseFile(
    await readFile(join(cwd, 'culm.json'), 'utf8').catch(() => ''),
    1,
  ).value
  const packages = isObj(config) ? config.packages : undefined
  const entry =
    isObj(packages) && Object.hasOwn(packages, name)
      ? packages[name]
      : undefined
  const bound = isObj(entry) && isObj(entry.sources) ? entry.sources : {}
  // a name the lock gives that is not a source name is not put on the screen
  const unbound = asks.filter(a => nameOk(a) && !Object.hasOwn(bound, a))
  if (!unbound.length) return ''
  const sources = Object.fromEntries(unbound.map(a => [a, a]))
  return `It asks for the live source${unbound.length > 1 ? 's' : ''} ${unbound.map(a => `"${a}"`).join(', ')}. An approved package's sources must each be bound in culm.json to a live source that site.json declares, or the site does not load. With a source of the same name in site.json, culm.json holds:\n  "packages": ${JSON.stringify({ [name]: { sources } })}\n`
}

export { folderMcpOptions }

// pnpm, Yarn and Bun set this when they run a package binary, so init can
// tell the user to install with the manager they already chose.
export const packageManager = (userAgent: string | undefined): string =>
  ['pnpm', 'yarn', 'bun'].find(name => userAgent?.startsWith(name + '/')) ??
  'npm'

// pnpm 12 ends `install` with an error when a dependency has a build script nobody approved (pnpm 10 only warned), so what follows
// && would not run. Culm needs none of them: esbuild works without its own.
const installWith = (pm: string) =>
  pm === 'pnpm' ? 'pnpm install --ignore-scripts' : `${pm} install`

// how each manager runs a binary of the site: there is no pnpmx or yarnx
const RUN_BIN: Record<string, string> = {
  npm: 'npx',
  pnpm: 'pnpm exec',
  yarn: 'yarn',
  bun: 'bunx',
}

export async function main(argv: string[], io: Io = {}): Promise<number> {
  const cwd = resolve(io.cwd ?? process.cwd())
  // a line break is one Culm wrote: a value that may hold one goes through `readable` first
  const plain = (write: (text: string) => void) => (text: string) =>
    write(text.split('\n').map(readable).join('\n'))
  const out = plain(io.out ?? stdout)
  const err = plain(io.err ?? stderr)
  const reason = (e: unknown) =>
    readable(e instanceof Error ? e.message : String(e))
  for (const [given, stream] of [
    [io.out, process.stdout],
    [io.err, process.stderr],
  ] as const)
    if (!given && !stream.listeners('error').includes(closedPipe))
      stream.on('error', closedPipe)
  const usage = (why?: string) => {
    err(`${why ? `${why}\n\n` : ''}${USAGE}`)
    return 2
  }
  const show = (problems: Located[]) =>
    foldLocated(problems).forEach(l => err(`${l}\n`))

  let parsed
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        help: { type: 'boolean' },
        version: { type: 'boolean' },
        port: { type: 'string' },
        chrome: { type: 'string' },
        full: { type: 'boolean' },
        sections: { type: 'boolean' },
        from: { type: 'string' },
        classes: { type: 'string' },
        pages: { type: 'string' },
        widths: { type: 'string' },
        'no-states': { type: 'boolean' },
        out: { type: 'string' },
        id: { type: 'string' },
        size: { type: 'string' },
        scale: { type: 'string' },
        format: { type: 'string' },
        transparent: { type: 'boolean' },
        dark: { type: 'boolean' },
        name: { type: 'string' },
        weights: { type: 'string' },
        italic: { type: 'boolean' },
        fresh: { type: 'boolean' },
        plugin: { type: 'string', multiple: true },
      },
    })
  } catch (e) {
    return usage(reason(e))
  }
  const { values, positionals } = parsed
  if (values.help) {
    out(USAGE)
    return 0
  }
  if (values.version) {
    out(
      `${JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8')).version}\n`,
    )
    return 0
  }
  const [command, ...args] = positionals
  const held =
    command === 'add' && (args[0] === 'font' || args[0] === 'icon')
      ? args[0]
      : undefined
  const wants: Record<
    string,
    {
      args: number | [number, number]
      port?: true
      chrome?: true
      from?: true
      classes?: true
      render?: true
      name?: true
      plugin?: true
    }
  > = {
    dev: { args: 0, port: true, plugin: true },
    build: { args: 0, plugin: true },
    check: { args: 0, chrome: true, classes: true, plugin: true },
    add: { args: held ? [1, Infinity] : 1 },
    approve: { args: 1 },
    agents: { args: 1, name: true },
    expand: { args: 2 },
    render: { args: [0, 1], chrome: true, render: true },
    schema: { args: 0 },
    mcp: { args: 0, port: true, chrome: true },
    init: { args: 1, from: true },
  }
  const want =
    command && Object.hasOwn(wants, command) ? wants[command] : undefined
  if (values.full && command !== 'mcp') return usage('--full is for culm mcp.')
  if (values.sections && command !== 'mcp')
    return usage('--sections is for culm mcp.')
  if (values.sections && values.full)
    return usage('Use --sections or --full, not both.')
  if (!command || !want)
    return usage(
      command ? `Unknown command "${readable(command)}".` : undefined,
    )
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
  for (const flag of ['pages', 'widths', 'no-states'] as const)
    if (values[flag] !== undefined && command !== 'check')
      return usage(`--${flag} is for culm check.`)
  if (values.plugin !== undefined && !want.plugin)
    return usage(`culm ${command} has no --plugin.`)
  if (values.fresh && command !== 'build')
    return usage('--fresh is for culm build.')
  if (values.name !== undefined && !(want.name && args[0] === 'on'))
    return usage('--name is for culm agents on.')
  if ((values.weights !== undefined || values.italic) && held !== 'font')
    return usage('--weights and --italic are for culm add font.')
  if (held === 'font' && args.length !== 2)
    return usage(
      'culm add font takes one family; put a name of several words in quotes, as in culm add font "Roboto Slab".',
    )
  if (held === 'icon' && args.length < 2)
    return usage('culm add icon takes one or more names, as in lucide:camera.')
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
  const listed = (v: string | undefined) =>
    v === undefined
      ? undefined
      : [
          ...new Set(
            v
              .split(',')
              .map(s => s.trim())
              .filter(Boolean),
          ),
        ]
  const pages = listed(values.pages)
  if (pages && !pages.length)
    return usage('--pages takes page ids, with commas between.')
  const widths = listed(values.widths)
  if (
    widths &&
    (!widths.length || widths.some(w => !['1280', '834', '390'].includes(w)))
  )
    return usage('--widths takes 1280, 834 and 390, with commas between.')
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
  if (command === 'agents' && args[0] === 'on') {
    if (values.name !== undefined) {
      // a person's written consent stands in for the terminal; nothing else is read first
      const consent = await readFile(join(cwd, 'culm.json'), 'utf8').then(
        agentsMayTurnToolsOn,
        () => false,
      )
      if (!consent) {
        err(`${NO_CONSENT}\n`)
        return 2
      }
    } else if (!terminalConfirm('', terminal.input, terminal.output)) {
      err('Turning tools on needs a person at a terminal.\n')
      return 2
    }
  }

  if (command === 'init') {
    try {
      const r = await init(resolve(cwd, args[0]!), {
        from: values.from !== undefined ? resolve(cwd, values.from) : undefined,
      })
      if (!r.ok)
        return (r.problems.forEach(p => err(`${readable(p.message)}\n`)), 1)
      const dir = args[0]!
      const shown = /^[\w@%+=:,./-]+$/.test(dir)
        ? dir
        : `'${dir.replaceAll("'", `'\\''`)}'`
      const pm = packageManager(process.env.npm_config_user_agent)
      if (r.notice) out(`${r.notice}\n`)
      out(
        `Wrote ${r.files.length} files to ${readable(dir)}\nNext: ${r.notice ? `add what is missing to package.json, then cd ${readable(shown)} && ${installWith(pm)} && ${RUN_BIN[pm]} culm dev` : `cd ${readable(shown)} && ${installWith(pm)} && ${pm} run dev`}\n`,
      )
      return 0
    } catch (e) {
      err(`${reason(e)}\n`)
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
          (await stat(resolve(cwd, target)).then(
            s => s.isFile(),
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
        const parsedFile = parseFile(raw, 1)
        if (parsedFile.errors.length) {
          const e = parsedFile.errors[0]!
          show([
            {
              code: 'INVALID_DOCUMENT',
              message: `Invalid JSON: ${e.message}.`,
              file: target,
              line: e.line,
              column: e.column,
            },
          ])
          return 1
        }
        const parsedSpec = parsedFile.value
        if (!isObj(parsedSpec)) {
          err(`${readable(target!)} must be a JSON object.\n`)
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
      const res = await interruptible(() =>
        renderImage(spec, {
          cwd,
          containInDir: Boolean(hasProject),
          intoBuild: true,
          doc: project?.loaded.doc,
          registry: project?.registry,
          data: project?.loaded.data,
          fonts: project?.held.fonts,
          icons: project?.held.icons,
          ...(project?.config.limits ? { limits: project.config.limits } : {}),
          ...(project?.config.favicon
            ? { favicon: project.config.favicon }
            : {}),
          ...(project ? { trackers: trackerOptions(project.config) } : {}),
          assets: p => readAsset(cwd, p),
          executable: values.chrome,
          ...(io.browser ? { browser: io.browser } : {}),
          images: project?.config.images,
        }),
      )
      if (!res.ok) {
        show(res.problems)
        return res.problems.some(p => p.code === 'MEASUREMENT_INCOMPLETE')
          ? 2
          : 1
      }
      for (const f of res.findings) err(`${formatLocated(f)}\n`)
      out(
        `Rendered ${readable(res.out ?? outPath)} (${res.format}, ${res.width}x${res.height}@${res.scale}x, ${res.bytes} bytes, ${res.layout ? `${res.layout} layout, ` : ''}${res.findings.length} findings${countsText(res.findings)})\n`,
      )
      if (res.note) out(`${readable(res.note)}\n`)
      // advice, and a finding a plug-in allows or a node accepts, is printed and does not fail, as in `culm check`
      return res.findings.some(failsCheck) ? 1 : 0
    } catch (e) {
      err(`${reason(e)}\n`)
      return 1
    }
  }

  const began = performance.now()
  /** Prints what a check measured, and gives its exit code. */
  const measuredLines = (
    report: Report,
    located: (f: Finding) => Finding,
  ): number => {
    for (const l of findingLines(report.findings.map(located))) err(`${l}\n`)
    for (const i of report.incomplete)
      err(`${readable(i.page)}: ${formatLocated(i.problem)}\n`)
    const states = report.measured.filter(c => c.state).length
    if (report.compiled) {
      const bad = new Set(report.incomplete.map(i => i.page))
      out(
        `Compiled ${report.compiled.filter(p => !bad.has(p)).length} pages: ${report.findings.length} findings. Class 1 only: nothing was measured in a browser.\n`,
      )
      return bad.size ? 2 : report.findings.length ? 1 : 0
    }
    out(
      `Measured ${report.measured.length - states} cells${states ? ` and ${states} other states of them` : ''}: ${report.findings.length} findings${countsText(report.findings)}, ${report.incomplete.length} not measured.\n`,
    )
    if (states) {
      const s = Math.round((performance.now() - began) / 1000)
      out(
        `It took ${s} s${s < 10 ? '' : '; --no-states looks at each page only as it first opens, and is quicker'}.\n`,
      )
    }
    if (report.skipped?.length)
      out(
        `Not looked at${values['no-states'] ? ', since a page is measured as it first opens' : ''}:\n${report.skipped
          .slice(0, 20)
          .map(s => `  ${s}\n`)
          .join(
            '',
          )}${report.skipped.length > 20 ? `  and ${report.skipped.length - 20} more\n` : ''}`,
      )
    return report.incomplete.length
      ? 2
      : report.findings.some(failsCheck)
        ? 1
        : 0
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
    const plugins = values.plugin ?? []
    const running = () => {
      for (const folder of plugins)
        err(`Running the plug-in in ${readable(folder)} with your rights.\n`)
    }
    // no site here: the plug-in is tried by itself
    if (!exists && command === 'check' && plugins.length) {
      if (pages)
        return usage('--pages is for a site: a plug-in alone has none.')
      running()
      let code = 0
      for (const folder of plugins) {
        const r = await tryPlugin(cwd, folder)
        if (r.problems.length || !('doc' in r)) {
          show(r.problems)
          code = 1
          continue
        }
        let own = 0
        if (r.doc.pages.length && !classes?.every(c => c === 1)) {
          const report = await interruptible(() =>
            (io.measure ?? runMeasure)({
              doc: r.doc,
              registry: r.registry,
              data: r.data,
              revision: 0,
              executable: values.chrome,
              ...(classes ? { classes } : {}),
              ...(widths ? { widths: widths.map(Number) } : {}),
              states: !values['no-states'],
              // a file of the site the block would stand on, which is not here
              assets: async () => undefined,
            }),
          )
          own = measuredLines(report, f => ({
            ...f,
            message: `Block "${r.block.get(f.page)}": ${f.message}`,
          }))
        }
        if (!own) out(`The plug-in ${readable(r.name)} has no problems.\n`)
        out(`${readable(r.said)}\n`)
        code = Math.max(code, own)
      }
      return code
    }
    if (!exists) {
      show([
        {
          code: 'INVALID_DOCUMENT',
          message: `culm.json is missing: this is not a Culm project folder.${
            command === 'check' && existsSync(join(cwd, 'package.json'))
              ? ` culm check covers a site folder and a package of data (${MANIFEST_FILE}). For a code plug-in, culm check --plugin . runs its code and tries each of its blocks.`
              : ''
          }`,
          file: 'culm.json',
        },
      ])
      return 1
    }
    running()
    if (command === 'dev') {
      const s = await startDev(cwd, {
        ...(port !== undefined && { port }),
        plugins,
      })
      if (s.notice) err(`${s.notice}\n`)
      out(`Serving ${s.url}\n`)
      await untilStopped()
      await s.close()
      return 0
    }

    if (held) {
      const project = await openProject(cwd)
      const r =
        held === 'font'
          ? await addFont(
              project,
              args[1]!,
              values.weights,
              values.italic === true,
              io.fetch,
            )
          : await addIcons(project, args.slice(1), io.fetch)
      if (!r.ok) return (show(r.problems), 1)
      out(r.said)
      return 0
    }

    if (command === 'add') {
      const r = await addPackage(cwd, args[0]!)
      if (!r.ok) return (show(r.problems), 1)
      out(
        `${r.unchanged ? `packages/${r.name} already holds this package (${r.fingerprint}); nothing changed.` : `Added ${r.name} to packages/${r.name} (${r.fingerprint}).`}\n${factLines(r.facts)}`,
      )
      if (r.note) out(`${r.note}\n`)
      out(await bindingNote(cwd, r.name, r.facts.sources))
      out(
        r.status === 'approved'
          ? 'It is approved already.\n'
          : `It is waiting for approval. A person runs: ${r.command}\n`,
      )
      return 0
    }

    if (command === 'approve') {
      const name = args[0]!
      const r = await approvePackage(cwd, name, confirm!)
      if (!r.ok) return (show(r.problems), 1)
      const entry = (await readLock(cwd)).packages[name]
      out(
        `Approved ${name} (${entry?.fingerprint}). A site may use it as { "use": "${name}/<component>" }.\n`,
      )
      out(await bindingNote(cwd, name, entry?.facts.sources ?? []))
      return 0
    }

    const opened = await (
      command === 'build' || command === 'check' ? openWhole : openProject
    )(cwd, {
      plugins,
      // only a session opens the folder again: another command would copy the site for nothing
      cache: command === 'mcp',
    })
    if ('problems' in opened) return (show(opened.problems), 1)
    const project: Project = opened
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
      show(
        command === 'check' || command === 'build'
          ? await everyProblem(project)
          : loaded.problems,
      )
      return 1
    }

    const unnamed =
      command === 'build' || command === 'check'
        ? nameHint(loaded.doc!.name)
        : undefined
    if (unnamed)
      err(
        `${noticeLine(
          loaded.map.locateProblem({
            code: 'INVALID_DOCUMENT',
            message: unnamed,
            path: 'name',
          }),
        )}\n`,
      )

    if (command === 'agents')
      return await setTools(
        cwd,
        project,
        args[0] === 'on',
        terminal,
        out,
        show,
        err,
        values.name,
      )

    if (command === 'schema') {
      await withFolderLock(cwd, () =>
        writeAtomic(
          cwd,
          'culm.schema.json',
          `${JSON.stringify(authoringSchema(project.registry), null, 2)}\n`,
        ),
      )
      out('Wrote culm.schema.json\n')
      return 0
    }
    if (command === 'build') {
      const r = await buildSite(project, undefined, {
        fresh: values.fresh,
      })
      if (!r.ok) return (show(r.problems), 1)
      for (const n of r.notices) err(`${noticeLine(n)}\n`)
      for (const n of [
        ...sharedHostNotices(loaded.doc!),
        ...linkTextNotices(loaded.doc!),
        ...unshownValueNotices(loaded.doc!),
      ])
        err(`${n}\n`)
      const widened = widenedNotice(
        project.config.analytics,
        loaded.doc!.origins?.img !== undefined,
      )
      if (widened) err(`${widened}\n`)
      out(`Built ${r.files.length} files to ${readable(r.out)}\n`)
      if (r.reused) out(`Reused ${r.reused.pages} of ${r.reused.of} pages.\n`)
      // only a host with a header file of its own is certain to send it; for an unset or other host `_headers` is written for any host that reads it
      const host = project.config.host
      out(
        r.policyDelivery === 'header' && (!host || host === 'other')
          ? '_headers is written; a host that reads it (Netlify, Cloudflare Pages) sends the policy as a header; otherwise only the <meta> applies, without frame-ancestors.\n'
          : r.policyDelivery === 'header'
            ? `The site policy is written to _headers${host === 'vercel' ? ' and vercel.json' : host === 'firebase' ? ' and firebase.json' : ''}, so the host sends it as a header.\n`
            : 'This host cannot send headers: the site policy reaches visitors only in the <meta> of each page, which leaves out frame-ancestors and report-uri.\n',
      )
      out(swapText(r.swap))
      out(searchText(r.search))
      out(shippedText(r.tools))
      out(surfaceText(r.surface))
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
      for (const n of [
        ...sharedHostNotices(loaded.doc!),
        ...linkTextNotices(loaded.doc!),
        ...unshownValueNotices(loaded.doc!),
      ])
        err(`${n}\n`)
      const widened = widenedNotice(
        project.config.analytics,
        loaded.doc!.origins?.img !== undefined,
      )
      if (widened) err(`${widened}\n`)
      // what `culm build` refuses, before any browser: media, slugs, packages, the site's own problems and fonts
      const { problems, site, hashes } = await buildPreflight(project, {
        checking: true,
      })
      if (problems.length) {
        show(problems)
        return 1
      }
      for (const n of [...lossNotices(project, site), ...checkNotices(loaded)])
        err(`${noticeLine(n)}\n`)
      printTools(loaded.doc!, project.registry, out)
      for (const n of toolNotices(
        loaded.doc!,
        project.registry,
        project.plugins,
      ))
        out(`${n}\n`)
      out(swapText(site.swap))
      out(surfaceText(site.surface))
      const files = await buildFiles(
        project,
        loaded.doc!,
        loaded.data,
        hashes,
        site,
      )
      const report = await interruptible(() =>
        (io.measure ?? runMeasure)({
          doc: loaded.doc!,
          registry: project.registry,
          data: loaded.data,
          revision: 0,
          executable: values.chrome,
          ...(classes ? { classes } : {}),
          ...(pages ? { pages } : {}),
          ...(widths ? { widths: widths.map(Number) } : {}),
          states: !values['no-states'],
          files,
          compiled: site,
          fonts: project.held.fonts,
          icons: project.held.icons,
          ...(project.config.limits ? { limits: project.config.limits } : {}),
          ...(project.config.favicon
            ? { favicon: project.config.favicon }
            : {}),
          trackers: trackerOptions(project.config),
          assets: p => readAsset(cwd, p),
        }),
      )
      return measuredLines(report, f =>
        locateFinding(
          f,
          p => loaded.map.locateProblem(p) as typeof p,
          id => loaded.map.pageFile(id),
        ),
      )
    }

    // Only mcp reaches here. Keep the SDK out of every other command's startup.
    const [{ createMcpServer }, { StdioServerTransport }] = await Promise.all([
      import('../mcp/server.ts'),
      import('@modelcontextprotocol/sdk/server/stdio.js'),
    ])
    const options = Object.assign(
      await folderMcpOptions(cwd, project, values.chrome, undefined, {
        local: true,
      }),
      {
        jsonOps: !values.full,
        sections: values.sections,
      },
    )
    let local
    if (port !== undefined) {
      const { listenLocal } = await import('../mcp/http.ts')
      local = await listenLocal(
        () => createMcpServer(options),
        port,
        line => err(`${line}\n`),
      )
      err(`MCP listening on http://127.0.0.1:${local.port}/\n`)
    }
    const server = createMcpServer(options)
    // The SDK closes the transport on a buffer overflow, even if the
    // client keeps stdin open. Other errors (such as bad JSON) can recover.
    let closed = false
    let tooLarge = false
    const stopped = new Promise<void>(resolve => {
      // These handlers stay after `main` returns: the process ends once what is under way, such as a commit, is done. A second signal does not
      // wait for that; it goes through `process.exit`, so Chrome and its profile are removed even then.
      let signals = 0
      for (const [signal, code] of SIGNALS)
        process.on(signal, () => {
          if (signals++) process.exit(code)
          resolve()
        })
      process.stdin.once('end', resolve)
      server.onerror = error => {
        tooLarge = error.message.startsWith('ReadBuffer exceeded maximum size')
      }
      server.onclose = () => {
        closed = true
        process.stdin.off('end', resolve)
        resolve()
      }
    })
    await server.connect(new StdioServerTransport())
    await stopped
    // the calls under way are cancelled with the connection: a measure or a render ends its Chrome
    if (!closed) await server.close()
    await local?.close()
    if (tooLarge) {
      err('An MCP request was larger than 10 MiB. Send smaller requests.\n')
      return 1
    }
    return 0
  } catch (e) {
    err(
      (e as NodeJS.ErrnoException).code === 'EADDRINUSE'
        ? `Port ${port ?? 4321} is in use by another program. Stop it, or pass --port with another number (0 takes a free one).\n`
        : `${reason(e)}\n`,
    )
    return 1
  }
}
