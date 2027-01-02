import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { compareTarballs, init } from '../../src/cli/init.ts'
import { main, packageManager } from '../../src/cli/main.ts'

const version: string = JSON.parse(
  await readFile(new URL('../../package.json', import.meta.url), 'utf8'),
).version
const made: string[] = []
after(async () => {
  for (const d of made) await rm(d, { recursive: true, force: true })
})
const tmp = async () => {
  const d = await mkdtemp(join(tmpdir(), 'culm-init-'))
  made.push(d)
  return d
}
const list = async (dir: string): Promise<string[]> =>
  (await readdir(dir, { recursive: true }))
    .map(f => f.split(sep).join('/'))
    .sort()

test('init into a new folder writes the blank site, package.json, .gitignore and culm.schema.json, and installs nothing', async () => {
  const dir = join(await tmp(), 'my-site')
  const r = await init(dir)
  assert.ok(r.ok, JSON.stringify(r))
  const names = await list(dir)
  for (const f of [
    'culm.json',
    'site.json',
    'pages/home.json',
    'package.json',
    '.gitignore',
    'culm.schema.json',
  ])
    assert.ok(names.includes(f), `missing ${f}`)
  for (const f of [
    'pieces/visit-card.json',
    'blocks/opening-hours.json',
    'data/menu.json',
    'assets/loaf.svg',
    'pages/menu.json',
  ])
    assert.ok(!names.includes(f), `unexpected ${f}`)
  assert.ok(!existsSync(join(dir, 'node_modules')))
  assert.equal(
    await readFile(join(dir, '.gitignore'), 'utf8'),
    'node_modules\ndist\n.dist-build-*\n.culm/\n',
  )
  // git must not convert the line endings of a package: an approval is of its bytes
  assert.equal(
    await readFile(join(dir, '.gitattributes'), 'utf8'),
    'packages/** -text\n',
  )
  const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'))
  assert.equal(pkg.name, 'my-site')
  assert.equal(pkg.private, true)
  assert.equal(pkg.type, 'module')
})

test('the version written is the version of the running tools', async () => {
  const dir = join(await tmp(), 'v')
  await init(dir)
  const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'))
  assert.deepEqual(pkg.dependencies, {
    '@culmjs/core': version,
    '@culmjs/tools': version,
  })
})

test('init into an existing empty folder works', async () => {
  const dir = await tmp()
  assert.ok((await init(dir)).ok)
  assert.ok(existsSync(join(dir, 'site.json')))
})

for (const [label, name] of [
  ['a file', 'notes.txt'],
  ['only a dot file', '.hidden'],
] as const)
  test(`init into a folder that holds ${label} is refused and lists the names; nothing is written`, async () => {
    const dir = await tmp()
    await writeFile(join(dir, name), 'x')
    const r = await init(dir)
    assert.ok(!r.ok)
    assert.match(JSON.stringify(r), new RegExp(name.replace('.', '\\.')))
    assert.deepEqual(await list(dir), [name])
  })

test('the refusal lists at most five names', async () => {
  const dir = await tmp()
  for (const n of 'abcdefgh') await writeFile(join(dir, `f-${n}`), '')
  const r = await init(dir)
  assert.ok(!r.ok)
  const text = JSON.stringify(r)
  assert.equal((text.match(/f-[a-h]/g) ?? []).length, 5)
})

test('init twice: the second run is refused and no file changes', async () => {
  const dir = join(await tmp(), 'twice')
  assert.ok((await init(dir)).ok)
  const before = await Promise.all(
    (await list(dir)).map(f => readFile(join(dir, f)).catch(() => null)),
  )
  assert.ok(!(await init(dir)).ok)
  const files = await list(dir)
  const after = await Promise.all(
    files.map(f => readFile(join(dir, f)).catch(() => null)),
  )
  assert.deepEqual(after, before)
})

test('init into a path with a space works', async () => {
  const dir = join(await tmp(), 'my bakery site')
  const r = await init(dir)
  assert.ok(r.ok, JSON.stringify(r))
  assert.ok(existsSync(join(dir, 'pages/home.json')))
})

test('--from writes file: paths to the two tarballs; a folder that lacks one of them is refused', async () => {
  const from = await tmp()
  for (const n of ['core', 'tools'])
    await writeFile(join(from, `culmjs-${n}-0.0.0.tgz`), '')
  const dir = join(await tmp(), 'f')
  const r = await init(dir, { from })
  assert.ok(r.ok, JSON.stringify(r))
  const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'))
  assert.deepEqual(Object.keys(pkg.dependencies), [
    '@culmjs/core',
    '@culmjs/tools',
  ])
  for (const n of ['core', 'tools'])
    assert.equal(
      pkg.dependencies[`@culmjs/${n}`],
      `file:${join(from, `culmjs-${n}-0.0.0.tgz`)}`,
    )
  await rm(join(from, 'culmjs-tools-0.0.0.tgz'))
  const dir2 = join(await tmp(), 'g')
  const r2 = await init(dir2, { from })
  assert.ok(!r2.ok)
  assert.match(JSON.stringify(r2), /tools/)
  assert.ok(!existsSync(dir2))
})

test('--from picks the newest prerelease, whatever the input order', () => {
  const t = (v: string) => `culmjs-core-1.0.0-${v}.tgz`
  for (const names of [
    [t('beta.1'), t('beta.2')],
    [t('beta.2'), t('beta.1')],
  ])
    assert.equal(
      names.sort((a, b) => compareTarballs(a, b, 'culmjs-core-'))[0],
      t('beta.2'),
    )
  // numeric identifiers compare as numbers (semver 11.4.1), so beta.10 is newer than beta.9
  for (const names of [
    [t('beta.9'), t('beta.10')],
    [t('beta.10'), t('beta.9')],
  ])
    assert.equal(
      names.sort((a, b) => compareTarballs(a, b, 'culmjs-core-'))[0],
      t('beta.10'),
    )
  // a numeric identifier is older than an alphanumeric one; a longer list is newer
  for (const [older, newer] of [
    ['1', 'beta'],
    ['beta', 'beta.1'],
  ] as const)
    for (const names of [
      [t(older), t(newer)],
      [t(newer), t(older)],
    ])
      assert.equal(
        names.sort((a, b) => compareTarballs(a, b, 'culmjs-core-'))[0],
        t(newer),
      )
})

test('culm init <dir> through the command, and a usage error without a folder', async () => {
  const dir = join(await tmp(), 'cmd')
  let out = ''
  let err = ''
  const io = {
    cwd: await tmp(),
    out: (s: string) => void (out += s),
    err: (s: string) => void (err += s),
  }
  assert.equal(await main(['init', dir], io), 0, err)
  assert.ok(existsSync(join(dir, 'culm.json')))
  assert.equal(await main(['init'], io), 2)
  assert.equal(await main(['init', dir], io), 1)
})

test("init's next-step hint quotes a path with a space or a quote, and leaves a plain one alone", async () => {
  const cwd = await tmp()
  const hint = async (name: string) => {
    let out = ''
    const io = { cwd, out: (s: string) => void (out += s), err: () => {} }
    assert.equal(await main(['init', name], io), 0)
    return out
  }
  assert.match(await hint('my site'), /Next: cd 'my site' && npm install/)
  assert.match(await hint("it's"), /Next: cd 'it'\\''s' && npm install/)
  assert.match(await hint('plain-site'), /Next: cd plain-site && npm install/)
})

test("init's next-step hint runs the site's own script, never npx with the bare name", async () => {
  let out = ''
  const io = {
    cwd: await tmp(),
    out: (s: string) => void (out += s),
    err: () => {},
  }
  assert.equal(await main(['init', 'site'], io), 0)
  assert.ok(out.endsWith('Next: cd site && npm install && npm run dev\n'), out)
  assert.doesNotMatch(out, /npx/)
})

test('--blank is refused as an unknown option', async () => {
  const cwd = await tmp()
  let err = ''
  const io = { cwd, out: () => {}, err: (s: string) => void (err += s) }
  assert.equal(await main(['init', 'b', '--blank'], io), 2)
  assert.match(err, /blank/)
  assert.deepEqual(await list(cwd), [])
})

test('init writes the package scripts; --from prefers highest semver', async () => {
  const from = await tmp()
  for (const n of ['core', 'tools']) {
    await writeFile(join(from, `culmjs-${n}-0.2.0.tgz`), '')
    await writeFile(join(from, `culmjs-${n}-0.10.0.tgz`), '')
  }
  const dir = join(await tmp(), 'blank-site')
  const r = await init(dir, { from })
  assert.ok(r.ok, JSON.stringify(r))
  const names = await list(dir)
  assert.ok(names.includes('pages/home.json'))
  assert.ok(!names.includes('pages/menu.json'))
  assert.ok(!names.includes('data/menu.json'))
  const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'))
  assert.deepEqual(pkg.scripts, {
    dev: 'culm dev',
    build: 'culm build',
    check: 'culm check',
    mcp: 'culm mcp',
  })
  assert.equal(
    pkg.dependencies['@culmjs/core'],
    `file:${join(from, 'culmjs-core-0.10.0.tgz')}`,
  )
})

test('a failed init leaves what another writer put in the folder after the check', async () => {
  const dir = await tmp()
  const note = join(dir, 'pages', 'home.json', 'note.txt')
  const r = await init(dir, {
    // a directory where init wants a file makes its own write fail
    afterCheck: async () => {
      await mkdir(join(dir, 'pages', 'home.json'), { recursive: true })
      await writeFile(note, 'mine')
    },
  })
  assert.equal(r.ok, false)
  assert.equal(await readFile(note, 'utf8'), 'mine')
})

test(
  'a write that fails part way (a file size limit) leaves no partial file: the folder init made is gone',
  { skip: process.platform === 'win32' && 'ulimit' },
  async () => {
    const dir = join(await tmp(), 'site')
    const script = `const { init } = await import(${JSON.stringify(new URL('../../src/cli/init.ts', import.meta.url).href)})
try { await init(process.env.DIR, { afterWrite: f => console.log('wrote', f) }) } catch (e) { console.log(e.code) }`
    // 32 blocks (16 KB where sh counts 512 bytes, 32 KB where it counts 1024): every blank-site file fits, the 300 KB culm.schema.json
    // does not. Node ignores SIGXFSZ, so the write rejects with EFBIG
    const r = spawnSync(
      'sh',
      [
        '-c',
        'ulimit -f 32; exec "$0" --conditions=@culmjs/source --import tsx --input-type=module -e "$1"',
        process.execPath,
        script,
      ],
      { env: { ...process.env, DIR: dir }, encoding: 'utf8' },
    )
    // the target's own files were written first, so the failure is in a target write, not in making the schema
    assert.match(r.stdout, /^wrote site\.json$/m, r.stderr)
    assert.match(r.stdout, /EFBIG/, r.stderr)
    assert.equal(
      existsSync(dir),
      false,
      String(existsSync(dir) && (await list(dir))),
    )
  },
)

test('a failed init removes new nested folders only up to the first folder it made', async () => {
  const parent = await tmp()
  const dir = join(parent, 'sites', 'new', 'bakery')
  await assert.rejects(
    init(dir, {
      afterWrite: async file => {
        if (file === 'pages/home.json') throw new Error('injected')
      },
    }),
    /injected/,
  )
  assert.deepEqual(await readdir(parent), [])
})

test('a failed init leaves a folder someone put where a file it created was', async () => {
  const dir = await tmp()
  await assert.rejects(
    init(dir, {
      afterWrite: async file => {
        if (file !== 'package.json') return
        await rm(join(dir, 'site.json'))
        await mkdir(join(dir, 'site.json'))
        await writeFile(join(dir, 'site.json', 'note.txt'), 'mine')
        throw new Error('injected')
      },
    }),
    /injected/,
  )
  assert.equal(
    await readFile(join(dir, 'site.json', 'note.txt'), 'utf8'),
    'mine',
  )
})

test('a failed init leaves a file it created that someone else then edited, and removes the rest', async () => {
  const dir = await tmp()
  await assert.rejects(
    init(dir, {
      afterWrite: async file => {
        if (file !== 'site.json') return
        await writeFile(join(dir, 'site.json'), 'edited')
        throw new Error('injected')
      },
    }),
    /injected/,
  )
  assert.deepEqual(await list(dir), ['site.json'])
  assert.equal(await readFile(join(dir, 'site.json'), 'utf8'), 'edited')
})

test('a failed init leaves a file another writer saved in the folder, whether init made the folder or it was there', async () => {
  for (const existing of [false, true]) {
    const dir = join(await tmp(), 'site')
    if (existing) await mkdir(dir)
    await assert.rejects(
      init(dir, {
        afterWrite: async file => {
          if (file !== 'site.json') return
          await writeFile(join(dir, 'other-editor.txt'), 'preserve')
          throw new Error('injected')
        },
      }),
      /injected/,
    )
    assert.equal(
      await readFile(join(dir, 'other-editor.txt'), 'utf8'),
      'preserve',
      String(existing),
    )
    assert.deepEqual(await list(dir), ['other-editor.txt'], String(existing))
  }
})

test('two inits started together on one empty folder: one writes the site, the other is refused and removes nothing', async () => {
  const dir = await tmp()
  const aloneDir = await tmp()
  assert.ok((await init(aloneDir)).ok)
  // each waits after its emptiness check until the other has passed its own
  let release!: () => void
  const both = new Promise<void>(r => (release = r))
  let waiting = 0
  const afterCheck = async () => {
    if (++waiting === 2) release()
    await both
  }
  const rs = await Promise.all([
    init(dir, { afterCheck }),
    init(dir, { afterCheck }),
  ])
  assert.equal(waiting, 2)
  assert.equal(rs.filter(r => r.ok).length, 1, JSON.stringify(rs))
  const lost = rs.find(r => !r.ok)
  assert.equal(lost && !lost.ok && lost.problems[0]!.code, 'INVALID_OPERATION')
  assert.deepEqual(await list(dir), await list(aloneDir))
})

test('the next steps use the package manager that ran init', () => {
  assert.equal(packageManager('pnpm/10.0.0 npm/? node/v24'), 'pnpm')
  assert.equal(packageManager('yarn/4.0.0 npm/? node/v24'), 'yarn')
  assert.equal(packageManager('bun/1.3.0 npm/? node/v24'), 'bun')
  assert.equal(packageManager('npm/11.0.0 node/v24'), 'npm')
  assert.equal(packageManager(undefined), 'npm')
})

test('the printed next steps run culm with the command each manager has for a binary', async () => {
  const was = process.env.npm_config_user_agent
  try {
    for (const [agent, next] of [
      ['npm/11.0.0 node/v24', 'npm install && npx culm dev'],
      [
        'pnpm/10.0.0 npm/? node/v24',
        'pnpm install --ignore-scripts && pnpm exec culm dev',
      ],
      ['yarn/4.0.0 npm/? node/v24', 'yarn install && yarn culm dev'],
      ['bun/1.3.0 npm/? node/v24', 'bun install && bunx culm dev'],
    ] as const) {
      process.env.npm_config_user_agent = agent
      const cwd = await tmp()
      // a package.json that was already there takes the path that runs culm itself
      await writeFile(join(cwd, 'package.json'), '{}\n')
      let out = ''
      const io = { cwd, out: (s: string) => void (out += s), err: () => {} }
      assert.equal(await main(['init', '.'], io), 0)
      assert.ok(out.includes(` && ${next}\n`), out)
    }
  } finally {
    if (was === undefined) delete process.env.npm_config_user_agent
    else process.env.npm_config_user_agent = was
  }
})
