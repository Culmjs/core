import { resolve } from 'node:path'
import type { Links, Registry } from '@culmjs/core'
import {
  folderFingerprint,
  inFileOrder,
  loadFiles,
  readFolder,
  type Loaded,
} from './load.ts'
import { readPackages } from '../packages/read.ts'
import { readHeld } from './held.ts'
import { assetUrl } from '../shared.ts'
import {
  loadPlugins,
  readByPlugins,
  type Located,
  type PluginRecord,
  type ProjectConfig,
} from './plugins.ts'

export type Project = {
  dir: string
  registry: Registry
  config: ProjectConfig
  loaded: Loaded
  links: Links
  plugins: PluginRecord
  /** What the folder holds that a build uses (fonts so far). */
  held: Awaited<ReturnType<typeof readHeld>>
}

type CachedProject = {
  fp: string
  pluginFp: string
  registry: Registry
  config: ProjectConfig
  pluginProblems: Located[]
  pluginNotices: Located[]
  plugins: PluginRecord
  loaded: Loaded
}

const PROJECT_CACHE_MAX = 32
const projectCache = new Map<string, CachedProject>()

const touchCache = (abs: string, entry: CachedProject) => {
  projectCache.delete(abs)
  projectCache.set(abs, entry)
  while (projectCache.size > PROJECT_CACHE_MAX) {
    const oldest = projectCache.keys().next().value
    if (oldest === undefined) break
    projectCache.delete(oldest)
  }
}

const filterBy = (
  m: ReadonlyMap<string, string>,
  pred: (k: string) => boolean,
) => new Map([...m].filter(([k]) => pred(k)))

/** What the loader must know of the problems of the plug-ins: a data file that failed is one source fewer, anything else a registry that is not whole. */
const failed = (problems: Located[]) => ({
  registryFailed: problems.some(p => !p.file?.startsWith('data/')),
  lostSources: problems.flatMap(
    p => /^data\/([^/]+)\.json$/.exec(p.file ?? '')?.[1] ?? [],
  ),
})

/** The links of a folder site: a page is at its slug, and a form posts where culm.json says. */
const linksOf = ({ forms }: ProjectConfig): Links => ({
  page: slug => slug,
  file: assetUrl,
  ...(forms && {
    form: id => (id === undefined ? undefined : forms.get(id)?.to),
    passwords: (id: string) => forms.get(id)?.passwords === true,
  }),
})

/**
 * The registry, the loaded document and the links for a build. The disk is read once; the problems of the plug-ins and of loading
 * are together in `loaded.problems`, each once. Writes nothing, and does not open `.culm/`.
 */
export async function openProject(
  dir: string,
  options?: {
    cache?: boolean
    /** Folders of plug-ins being written: only from a person's command line. */
    plugins?: readonly string[]
  },
): Promise<Project> {
  const abs = resolve(dir)
  const folders = options?.plugins ?? []
  const useCache = options?.cache !== false && !folders.length
  const { files, refused, unreadable } = await readFolder(dir)
  // the packages are read from disk every time: the lock and every byte of each package are part of what the project is
  const packages = await readPackages(dir)
  if (!unreadable) {
    const fp = `${folderFingerprint(files, refused)}:${packages.key}`
    // the blocks of blocks/ are judged by the styles of site.json
    const reads = (file: string) => readByPlugins(file) || file === 'site.json'
    const pluginFp = `${folderFingerprint(
      filterBy(files, reads),
      filterBy(refused, reads),
    )}:${packages.key}`
    const cached = useCache ? projectCache.get(abs) : undefined
    const hasCustomPlugin = (cached?.config.plugins.length ?? 0) > 0
    if (cached && !hasCustomPlugin && cached.fp === fp) {
      touchCache(abs, cached)
      return {
        dir,
        registry: cached.registry,
        config: structuredClone(cached.config),
        plugins: cached.plugins,
        loaded: {
          ...cached.loaded,
          doc:
            cached.loaded.doc === undefined
              ? undefined
              : structuredClone(cached.loaded.doc),
          data: structuredClone(cached.loaded.data),
          problems: [...cached.loaded.problems],
          notices: [...cached.loaded.notices],
          files: cached.loaded.files.map(f => ({ ...f })),
        },
        held: await readHeld(dir),
        links: linksOf(cached.config),
      }
    }
    const canReusePlugins =
      cached && !hasCustomPlugin && cached.pluginFp === pluginFp
    const plugins = canReusePlugins
      ? {
          registry: cached.registry,
          config: cached.config,
          problems: cached.pluginProblems,
          notices: cached.pluginNotices,
          plugins: cached.plugins,
        }
      : await loadPlugins(dir, files, packages, folders)
    const loaded = await loadFiles(
      files,
      plugins.registry,
      { alreadyReported: true, ...failed(plugins.problems) },
      refused,
    )
    if (plugins.problems.length) {
      const all = [...plugins.problems, ...loaded.problems]
      // a plug-in that failed is the first thing to put right, so it stays first
      loaded.problems = failed(plugins.problems).registryFailed
        ? all
        : inFileOrder(all)
    }
    loaded.notices.unshift(...plugins.notices)
    if (useCache && !plugins.config.plugins.length) {
      touchCache(abs, {
        fp,
        pluginFp,
        registry: plugins.registry,
        config: plugins.config,
        pluginProblems: [...plugins.problems],
        pluginNotices: [...plugins.notices],
        plugins: plugins.plugins,
        loaded: {
          ...loaded,
          doc:
            loaded.doc === undefined ? undefined : structuredClone(loaded.doc),
          data: structuredClone(loaded.data),
          problems: [...loaded.problems],
          notices: [...loaded.notices],
          files: loaded.files.map(f => ({ ...f })),
        },
      })
    } else if (useCache) projectCache.delete(abs)
    return {
      dir,
      registry: plugins.registry,
      config: structuredClone(plugins.config),
      plugins: plugins.plugins,
      loaded,
      held: await readHeld(dir),
      links: linksOf(plugins.config),
    }
  }
  const { registry, config, problems, notices, plugins } = await loadPlugins(
    dir,
    files,
    packages,
    folders,
  )
  const loaded = await loadFiles(
    files,
    registry,
    { alreadyReported: true, ...failed(problems) },
    refused,
  )
  loaded.problems.unshift(unreadable, ...problems)
  loaded.notices.unshift(...notices)
  return {
    dir,
    registry,
    config,
    plugins,
    loaded,
    held: await readHeld(dir),
    links: linksOf(config),
  }
}
