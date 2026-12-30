import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { basename, join } from 'node:path'
import type { DataSource, Problem, Registry, SiteDocument } from '@culmjs/core'
import { canonicalJson } from '@culmjs/core/internal/projection'
import type { Allow } from '@culmjs/core/ops'
import {
  buildSite,
  damagedJournal,
  sameMedia,
  staleRead,
  usedPackages,
} from '../build/bundle.ts'
import { media, readAsset } from '../folder/files.ts'
import { fetchFor, type FetchOptions } from '../folder/fetch.ts'
import { readHeld } from '../folder/held.ts'
import { trackerOptions } from '../folder/trackers.ts'
import { editFile, parseFile, removeAt } from '../folder/jsonc.ts'
import {
  agentsMayTurnToolsOn,
  FAVICON_SAYS,
  isFavicon,
} from '../folder/plugins.ts'
import { keptFiles, writeFolderFile } from '../folder/writeFile.ts'
import { folderFingerprint, readFolder, type Loaded } from '../folder/load.ts'
import { readPackages } from '../packages/read.ts'
import { openProject, type Project } from '../folder/project.ts'
import { packagesOf, setPackages } from '../packages/view.ts'
import { commitMark, fileStore, journalDamaged } from '../folder/store.ts'
import { addPackage } from '../packages/add.ts'
import {
  opaquePackages,
  packageNames,
  scrubFinding,
} from '../packages/agent.ts'
import { isObj } from '../shared.ts'
import { lockPackages, protect, toolsOnGuard } from './protect.ts'
import type { FolderSnapshot } from './snapshot.ts'

/** The sources culm.json binds a package to, as one comparable text; none, and an empty object, are the same. */
const boundTo = (c: Project, name: string) => {
  const sources = c.config.packages?.[name]?.sources
  return sources && Object.keys(sources).length ? canonicalJson(sources) : ''
}

/** Whether the registry gives a package's islands the trust a person's culm.json asked for. */
const trustedIn = (registry: Registry, name: string) =>
  registry.islands().some(i => i.plugin === name && i.trusted === true)

/**
 * The first package the head document uses, by the project a session began with or the one it reads now, that is no longer as it
 * was: its files, its approval, the sources culm.json binds it to, or its `trusted`. The registry stamps `trusted` on the package's islands,
 * and the build identity hashes each drawn island, so a flip changes what measure and render see and what `build` names, framed or not. A package the site does not use can change and be approved without a word.
 */
const packageDrift = (
  doc: SiteDocument,
  began: Project,
  now: Project,
): Problem | undefined => {
  const was = packagesOf(began.registry)
  const is = packagesOf(now.registry)
  const used = new Set([
    ...usedPackages(doc, began.loaded, began.registry, was),
    ...usedPackages(doc, now.loaded, now.registry, is),
  ])
  for (const name of [...used].sort()) {
    const a = was.get(name)
    const b = is.get(name)
    if (
      a?.status === b?.status &&
      a?.current === b?.current &&
      boundTo(began, name) === boundTo(now, name) &&
      trustedIn(began.registry, name) === trustedIn(now.registry, name)
    )
      continue
    // the messages are cut to 220 characters in a write's reply: the package and the next step lead, and no fingerprint is in them
    return {
      code: 'POLICY_VIOLATION',
      message:
        b && b.status !== 'approved'
          ? `The package "${name}" is no longer as approved. The folder was not read; run culm approve ${name}, then start the MCP server again (a host builds its options again).`
          : `The package "${name}" changed after this session began. The folder was not read; start the MCP server again (a host builds its options again) to use it.`,
    }
  }
  return undefined
}

const TRACKER_KEYS = ['analytics', 'head'] as const

/** What a culm.json text says under one key, as a comparable text: comments and layout are not part of it. */
const saidOf = (
  text: string | undefined,
  key: (typeof TRACKER_KEYS)[number],
) => {
  const v = text === undefined ? undefined : parseFile(text, 1).value
  const said = isObj(v) ? v[key] : undefined
  return said === undefined ? '' : canonicalJson(said)
}

/**
 * The first of `analytics` and `head` that a hand edit of culm.json changed since the session began. The compile options were made
 * from them when it began (`trackerOptions`), so no read or write goes on as if they were still what is served. Like `packageDrift`,
 * it says to start the server again.
 */
const trackerDrift = (began: string | undefined, now: string | undefined) => {
  const key = TRACKER_KEYS.find(k => saidOf(began, k) !== saidOf(now, k))
  return key === undefined
    ? undefined
    : ({
        code: 'POLICY_VIOLATION',
        file: 'culm.json',
        path: key,
        message: `The ${key} in culm.json changed after this session began. Nothing was read or written; start the MCP server again (a host builds its options again) to use it.`,
      } as Problem)
}

type ProjectHead = {
  revision: number
  doc: SiteDocument
  readStamp?: string
  saw?: string
}
type Idempotency = { key: string; request: string; identity: string }

/** The folder's text files and packages as one fingerprint. */
const textOf = async (cwd: string) => {
  const { files, refused } = await readFolder(cwd)
  return `${folderFingerprint(files, refused)}:${(await readPackages(cwd)).key}`
}

/**
 * The options `culm mcp` serves a folder with. The map and the data are read again whenever the store reads the folder, so a later
 * change, by a batch or by hand, is located and used as it is now. With `where.local` it is what `culm mcp` serves; without, the caller is remote and `mayTurnToolsOn` is never read.
 */
export function folderMcpOptions(
  cwd: string,
  project: Project,
  executable?: string,
  fetchOptions?: FetchOptions,
  // remote unless said otherwise: a caller that forgets the flag must not get the person's setting honoured
  where: { local?: true } = {},
) {
  return folderMcpOptionsWith(cwd, project, executable, fetchOptions, where)
}

/** `folderMcpOptions` with a pause between the reads of a snapshot, as the store's `after` is for a commit's steps; for tests, and not exported from the package. */
export async function folderMcpOptionsWith(
  cwd: string,
  project: Project,
  executable: string | undefined,
  fetchOptions: FetchOptions | undefined,
  where: { local?: true } = {},
  between?: (step: 'project' | 'media') => Promise<void>,
) {
  const { loaded } = project
  let map = loaded.map
  // what the authors of packages called their nodes, kept as the folder is read
  let authored = loaded.doc ? packageNames(loaded.doc, map) : []
  const packageLock = lockPackages(
    id => map.pieceFile(id)?.startsWith('packages/') === true,
    // the sources culm.json binds, read as it is now (a person may have changed it since the server started)
    () => {
      const bound: Record<string, string> = Object.create(null)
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
    // the setting is read only when the guard would refuse, and only for a local caller
    const toolsOn = toolsOnGuard(op, doc, head)
    if (toolsOn && !(where.local && mayTurnToolsOn())) return toolsOn
    return packageLock(op, doc, head)
  }
  let data = loaded.data
  /** What the store read for each head it handed out, so a request that holds a head's document gets the files that document was read from. */
  const reads = new WeakMap<SiteDocument, Loaded>()
  /** The sources of the data files this session wrote, by name; undefined for one it deleted. */
  const wrote = new Map<string, DataSource | undefined>()
  // the registry is fixed for a session but for these: a list of the next write can read a file of this one
  const registry: Registry = {
    ...project.registry,
    source: name =>
      wrote.has(name) ? wrote.get(name) : project.registry.source(name),
    sources: () => [
      ...project.registry.sources().filter(s => !wrote.has(s.name)),
      ...[...wrote.values()].filter(s => s !== undefined),
    ],
  }
  setPackages(registry, packagesOf(project.registry))
  const store = await fileStore(cwd, registry, {
    onHead(now) {
      const drift = trackerDrift(
        loaded.files.find(f => f.path === 'culm.json')?.text,
        now.files.find(f => f.path === 'culm.json')?.text,
      )
      if (drift) return drift
      map = now.map
      data = now.data
      if (now.doc) reads.set(now.doc, now)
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
  // culm.json is edited by the store under its lock, from the file as it is then, and recorded as a revision of its own; a person's comments stay
  const editOwn = async (
    at: string[],
    value: unknown,
    said: Record<string, unknown>,
    cannot: string,
    h: ProjectHead,
    blind?: true,
    idempotency?: Idempotency,
  ) => {
    let bad = false
    const key = idempotency?.key ?? `${at[0]}-${randomUUID()}`
    const receiptFor = (revision: number) =>
      JSON.stringify({ cut: false, revision, ...said })
    const c = await store.commit('', {
      expected: h.revision,
      ...(h.readStamp !== undefined ? { readStamp: h.readStamp } : {}),
      ...(h.saw !== undefined ? { saw: h.saw } : {}),
      ...(blind ? { blind } : {}),
      doc: h.doc,
      key,
      request: idempotency?.request ?? key,
      ...(idempotency
        ? {
            receipt: {
              identity: idempotency.identity,
              text: receiptFor(h.revision + 1),
            },
            receiptFor,
          }
        : {}),
      result: {
        ok: true,
        revision: h.revision + 1,
        created: [],
        changed: [],
        pages: [],
        notes: [],
      },
      own: {
        path: 'culm.json',
        edit: (text: string) => {
          // taking away a key that is not there leaves the text as it is
          const next =
            value === undefined
              ? (removeAt(text, at) ?? text)
              : editFile(text, at, value)
          bad = next === undefined
          return next
        },
      },
    })
    if (c.ok) return { ok: true as const, revision: c.revision }
    return {
      ok: false as const,
      problems: bad
        ? [
            {
              code: 'INVALID_DOCUMENT',
              file: 'culm.json',
              path: at[0],
              message: cannot,
            } as Problem,
          ]
        : (c.problems ?? [
            {
              code: c.code,
              message:
                c.code === 'KEY_CONFLICT'
                  ? 'This key was used for other content; use another key.'
                  : 'The folder changed after it was read; nothing was written. Read it again and send the op from its revision.',
              path: c.code === 'KEY_CONFLICT' ? 'key' : 'baseRevision',
            } as Problem,
          ]),
    }
  }
  return {
    store,
    registry,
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
    // one read of the folder for a head: what a measure, a render, a describe and a build work from, so they cannot see two states of it
    async snapshot(h: {
      revision: number
      doc: SiteDocument
    }): Promise<FolderSnapshot | { problems: Problem[] }> {
      const read = reads.get(h.doc)
      // the ceilings that revision was judged with, read before the files: a culm.json changed since is a stale read below
      const limits = await store.limitsAt?.('site', h.revision)
      // The reads take no lock. A commit that renames files while they run can show the same half-written set to the head read and to
      // these: the commit's mark, taken before the first read and after the last, refuses that (its journal is there, or its head moved).
      // A person's save does not go through the store, so the text files and the media are also read before the project and again
      // after it, and the project is the folder as it was only if the second read finds both as the first did.
      const marked = await commitMark(cwd)
      const text = await textOf(cwd)
      const first = (await media(cwd)).hashes
      const now = await openProject(cwd)
      await between?.('project')
      const { hashes } = await media(cwd)
      await between?.('media')
      // the files this head was read from, and the files as they are now, must be the same set; a head of a store the caller swapped in
      // was not read by this one, so it has no read to compare and the project as just read stands for it
      // shortcut: a save that puts every byte back is not seen, and neither is a commit that failed after some renames and was rolled back wholly between the marks
      if (
        (read && !sameMedia(read.files, now.loaded.files)) ||
        !sameMedia(first, hashes) ||
        text !== (await textOf(cwd)) ||
        // a commit that wrote its journal, or finished (the head moved), while the reads ran
        marked === undefined ||
        marked !== (await commitMark(cwd))
      )
        return {
          problems: [
            marked === undefined && (await journalDamaged(cwd))
              ? damagedJournal
              : staleRead,
          ],
        }
      // the registry and the head's document were built from the packages as they were when this session began: a package changed
      // (or approved) since would be measured with its old pieces and named by its new files
      const drift = packageDrift(h.doc, project, now)
      if (drift) return { problems: [drift] }
      const ceilings = limits ?? now.config.limits
      return {
        revision: h.revision,
        doc: h.doc,
        data: (read ?? now.loaded).data,
        ...(ceilings ? { limits: ceilings } : {}),
        ...(now.config.favicon ? { favicon: now.config.favicon } : {}),
        trackers: trackerOptions(now.config),
        held: now.held,
        hashes,
        project: now,
      }
    },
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
              registry,
              ...fetchOptions,
              images: project.config.images,
              offline: true,
              get: () => Promise.reject(new Error('no network for a replay')),
            }
          : {
              registry,
              images: project.config.images,
              ...fetchOptions,
            },
        defer,
      ),
    held: () => readHeld(cwd),
    setLimits: (
      limits: { css: number },
      h: ProjectHead,
      blind?: true,
      idempotency?: Idempotency,
    ) =>
      editOwn(
        ['limits', 'css'],
        limits.css,
        { limits },
        'culm.json cannot take limits.css here: fix its syntax or its "limits" value first.',
        h,
        blind,
        idempotency,
      ),
    setFavicon: async (
      favicon: string | null,
      h: ProjectHead,
      blind?: true,
      idempotency?: Idempotency,
    ) => {
      const bad = (message: string) => ({
        ok: false as const,
        problems: [
          { code: 'INVALID_OPERATION', message, path: 'ops' } as Problem,
        ],
      })
      if (favicon !== null) {
        if (!isFavicon(favicon)) return bad(FAVICON_SAYS)
        if (!(await readAsset(cwd, favicon)))
          return bad(
            `${favicon} is not in the folder. Write it first with the file op.`,
          )
      }
      return editOwn(
        ['favicon'],
        favicon ?? undefined,
        { favicon },
        'culm.json cannot take favicon here: fix its syntax first.',
        h,
        blind,
        idempotency,
      )
    },
    writeFile: async (op: Parameters<typeof writeFolderFile>[2]) => {
      const w = await writeFolderFile(cwd, registry, op)
      if (w.ok && op.path.startsWith('data/'))
        wrote.set(basename(op.path, '.json'), w.source)
      return w
    },
    whyNotRead: async (revision: number) => {
      const [first, ...more] = await store.problemsAt(revision)
      if (!first) return undefined
      const said = [first, ...more].map(p => p.message).join(' ')
      const gone = (await keptFiles(cwd, 'data')).find(
        k => !registry.source(k.name) && said.includes(`"${k.name}"`),
      )
      return `Revision ${revision} cannot be read with the folder as it is now: ${first.message}${gone ? ` data/${gone.name}.json is gone; its last copy is ${gone.kept}. Put it back, then try again.` : ''}`
    },
    assets: (p: string) => readAsset(cwd, p),
    // a problem the store already located stays as it is
    locate: <P extends Problem>(p: P): P =>
      (p as { file?: string }).file ? p : (map.locateProblem(p) as P),
    pageFile: (id: string) => map.pageFile(id),
    pieceFile: (id: string) => map.pieceFile(id),
    // a request's snapshot is what is built; with none, the folder as it is now
    build: async (s?: FolderSnapshot) =>
      s
        ? buildSite(s.project, undefined, { hashes: s.hashes })
        : buildSite(await openProject(cwd)),
    // copies the package and returns its facts; nothing the agent can reach approves it. Fetching runs with the host's network and npm
    // credentials, so only a local caller gets it; for a remote one the tool is not offered
    ...(where.local
      ? {
          addPackage: (spec: string) =>
            addPackage(cwd, spec, { fromAgent: true }),
        }
      : {}),
  }
}
