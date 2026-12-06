import { execFile } from 'node:child_process'
import { after } from 'node:test'
import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { runProcess } from '../../src/packages/add.ts'
import { gzipSync } from 'node:zlib'

const exec = promisify(execFile)
export const FIXTURE = join(
  dirname(fileURLToPath(import.meta.url)),
  '../fixtures/shop-pkg',
)

const made: string[] = []
after(async () => {
  for (const d of made.splice(0)) await rm(d, { recursive: true, force: true })
})
export async function scratch(name = 'pkg') {
  const d = await mkdtemp(join(tmpdir(), `culm-${name}-`))
  made.push(d)
  return d
}

// The npm in these tests has its own cache (the user's may not be writable) and the package's scripts, if one ever ran, would write
// the marker: nothing may.
export const MARKER = join(tmpdir(), `culm-marker-${process.pid}`)
process.env.CULM_MARKER = MARKER
process.env.npm_config_cache = join(tmpdir(), `culm-npm-cache-${process.pid}`)
process.env.npm_config_update_notifier = 'false'
after(async () => {
  await rm(process.env.npm_config_cache!, { recursive: true, force: true })
  await rm(MARKER, { force: true })
})

/** An empty project folder. */
export async function project() {
  const dir = await scratch('project')
  await writeFile(join(dir, 'culm.json'), '{"plugins":[]}\n')
  return dir
}

/** The fixture package as path to text. */
export async function fixtureFiles(): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const walk = async (rel: string) => {
    for (const e of await readdir(join(FIXTURE, rel), {
      withFileTypes: true,
    })) {
      const p = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) await walk(p)
      else out.set(p, await readFile(join(FIXTURE, p), 'utf8'))
    }
  }
  await walk('')
  return out
}

type Entry = {
  name: string
  /** `0` file (default), `1` hard link, `2` symbolic link, `3` character device, `5` folder */
  type?: string
  link?: string
  data?: string
}
const field = (b: Buffer, at: number, len: number, v: string) =>
  b.write(v.slice(0, len), at, 'latin1')

/** A tar archive written by hand, so any name and any kind of entry can be in it. */
export function tar(entries: Entry[]): Buffer {
  const blocks: Buffer[] = []
  for (const e of entries) {
    const data = Buffer.from(e.data ?? '')
    const h = Buffer.alloc(512)
    field(h, 0, 100, e.name)
    field(h, 100, 8, '0000644\0')
    field(h, 108, 8, '0000000\0')
    field(h, 116, 8, '0000000\0')
    field(h, 124, 12, `${data.length.toString(8).padStart(11, '0')}\0`)
    field(h, 136, 12, '00000000000\0')
    field(h, 148, 8, '        ')
    field(h, 156, 1, e.type ?? '0')
    field(h, 157, 100, e.link ?? '')
    field(h, 257, 6, 'ustar\0')
    field(h, 263, 2, '00')
    let sum = 0
    for (const byte of h) sum += byte
    field(h, 148, 8, `${sum.toString(8).padStart(6, '0')}\0 `)
    blocks.push(h, data, Buffer.alloc((512 - (data.length % 512)) % 512))
  }
  blocks.push(Buffer.alloc(1024))
  return Buffer.concat(blocks)
}

/** A `.tgz` of the files under `package/` (what `npm pack` writes), plus any extra entries. */
export async function tgz(
  files: Map<string, string> | Record<string, string>,
  extra: Entry[] = [],
  name = 'a.tgz',
): Promise<string> {
  const dir = await scratch('tgz')
  const entries: Entry[] = [
    ...(files instanceof Map ? files : Object.entries(files)),
  ].map(([path, data]) => ({ name: `package/${path}`, data }))
  const file = join(dir, name)
  await writeFile(file, gzipSync(tar([...entries, ...extra])))
  return file
}

/** `npm pack` of a package folder (the fixture) into a fresh folder: the archive, without running any script of it. */
export async function packFixture(folder = FIXTURE): Promise<string> {
  const to = await scratch('packed')
  await exec(
    'npm',
    ['pack', '--ignore-scripts', '--pack-destination', to, '--', folder],
    {
      cwd: to,
      env: process.env,
    },
  )
  const [file] = (await readdir(to)).filter(f => f.endsWith('.tgz'))
  return join(to, file!)
}

/** A bare git repository holding `files` as one commit (those named in `executable` with their exec bit); the commit's id. */
export async function bareRepo(
  files: Map<string, string>,
  executable: string[] = [],
) {
  const root = await scratch('git')
  const work = join(root, 'work')
  for (const [p, t] of files) {
    await mkdir(dirname(join(work, p)), { recursive: true })
    await writeFile(join(work, p), t, {
      mode: executable.includes(p) ? 0o755 : 0o644,
    })
  }
  const git = (cwd: string, ...args: string[]) =>
    exec(
      'git',
      [
        '-c',
        'user.email=t@example.com',
        '-c',
        'user.name=t',
        '-c',
        'init.defaultBranch=main',
        ...args,
      ],
      { cwd },
    ).then(r => r.stdout.trim())
  await git(work, 'init', '-q')
  await git(work, 'add', '-A')
  await git(work, 'commit', '-q', '-m', 'package')
  const commit = await git(work, 'rev-parse', 'HEAD')
  const bare = join(root, 'repo.git')
  await git(root, 'clone', '-q', '--bare', work, bare)
  return {
    url: `git+file://${bare}`,
    commit,
    spec: `git+file://${bare}#${commit}`,
  }
}

/** Runs `fn` with these variables in process.env, and puts the environment back as it was after. */
export async function withEnv<T>(
  vars: Record<string, string>,
  fn: () => Promise<T>,
): Promise<T> {
  const saved = { ...process.env }
  Object.assign(process.env, vars)
  try {
    return await fn()
  } finally {
    for (const k of Object.keys(process.env))
      if (!(k in saved)) delete process.env[k]
    Object.assign(process.env, saved)
  }
}

type RunOpts = { cwd: string; env?: Record<string, string> }
type Call = { cmd: string; args: string[]; env?: Record<string, string> }

/** What a process was asked to run: `run` replaces the real one and records each call, with the extra environment it was given. */
export function spy(
  real?: (cmd: string, args: string[], o: RunOpts) => Promise<string>,
) {
  const calls: Call[] = []
  return {
    calls,
    run: (cmd: string, args: string[], o: RunOpts) => {
      calls.push({ cmd, args, env: o.env })
      return real
        ? real(cmd, args, o)
        : Promise.reject(new Error('no process may start'))
    },
  }
}

/**
 * A runner for an agent's call with no network: `npm pack` copies `tarball` to where npm would write it, git does nothing but name
 * the commit it was asked to fetch as HEAD and check out the fixture's package.json, every other program is the real one.
 */
export function fakeNpm(tarball: string) {
  let fetched = ''
  return spy(async (cmd, args, o) => {
    if (cmd === 'npm') {
      await copyFile(tarball, join(args[3]!, 'fetched-1.0.0.tgz'))
      return ''
    }
    if (cmd === 'git') {
      if (args.includes('fetch')) fetched = args.at(-1)!
      if (args.includes('checkout'))
        await copyFile(
          join(FIXTURE, 'package.json'),
          join(o.env!.GIT_WORK_TREE!, 'package.json'),
        )
      return args.includes('rev-parse') ? fetched : ''
    }
    return runProcess(cmd, args, o)
  })
}
