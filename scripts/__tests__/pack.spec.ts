import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  mkdtempSync,
  cpSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { attachedGpuFolder } from '../../packages/tools/__tests__/fixtures/shader.ts'

const core = join(import.meta.dirname, '../../packages/core')
const run = (cmd: string, args: string[], cwd: string) =>
  execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: 'pipe' })
const callPublic = `import * as root from '@culmjs/core';import * as scripts from '@culmjs/core/scripts';import {publicCall} from './gpu-public-call.mjs';publicCall(root,scripts)`
test('each package names the licence holder as its author and has keywords', () => {
  const root = join(core, '../..')
  const holder = readFileSync(join(root, 'LICENSE'), 'utf8').match(
    /^Copyright \(c\) \d{4} (.+)$/m,
  )![1]
  for (const name of ['core', 'tools', 'surface', 'webmcp', 'culmjs']) {
    const pkg = JSON.parse(
      readFileSync(join(root, 'packages', name, 'package.json'), 'utf8'),
    )
    assert.equal(pkg.author, holder, name)
    assert.ok(pkg.keywords?.includes('culm'), name)
    assert.ok(pkg.keywords.length > 1, name)
  }
})

test('culmjs pins the packages it runs to the version it ships with, and nothing else', () => {
  const read = (name: string) =>
    JSON.parse(
      readFileSync(join(core, '..', name, 'package.json'), 'utf8'),
    ) as {
      version: string
      dependencies?: Record<string, string>
      bin?: Record<string, string>
    }
  const launcher = read('culmjs')
  assert.deepEqual(launcher.dependencies, {
    '@culmjs/core': read('core').version,
    '@culmjs/tools': read('tools').version,
  })
  assert.equal(launcher.version, read('tools').version)
  assert.deepEqual(launcher.bin, { culmjs: 'bin/culmjs.js' })
})

test('public source GPU entry follows the fixed release loader', () => {
  run(
    'node',
    [
      '--conditions=@culmjs/source',
      '--import',
      'tsx',
      '--input-type=module',
      '-e',
      callPublic,
    ],
    import.meta.dirname,
  )
})

test('packed core installs offline, every sub-path imports, and its declarations check in a project with no DOM lib', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'culm-pack-'))
  try {
    const app = join(tmp, 'app')
    mkdirSync(app)
    run(
      'npm',
      ['pack', '--pack-destination', tmp, '--cache', join(tmp, 'cache')],
      core,
    )
    const name = readdirSync(tmp).find(f => f.endsWith('.tgz'))
    assert.ok(name, 'npm pack produced no tarball')
    const tarball = join(tmp, name)
    writeFileSync(join(app, 'package.json'), '{"type":"module"}')
    run(
      'npm',
      [
        'install',
        tarball,
        '--offline',
        '--no-audit',
        '--no-fund',
        '--cache',
        join(tmp, 'cache'),
      ],
      app,
    )

    const { exports } = JSON.parse(
      readFileSync(join(core, 'package.json'), 'utf8'),
    )
    for (const key of Object.keys(exports)) {
      const spec = '@culmjs/core' + key.slice(1)
      run('node', ['-e', `await import(${JSON.stringify(spec)})`], app)
    }
    cpSync(
      join(import.meta.dirname, 'gpu-public-call.mjs'),
      join(app, 'gpu-public-call.mjs'),
    )
    run('node', ['--input-type=module', '-e', callPublic], app)

    // a Node-only TypeScript project that checks the libraries it uses: no DOM lib and no @types of its own
    writeFileSync(
      join(app, 'use.ts'),
      Object.keys(exports)
        .map(
          (key, i) =>
            `import * as m${i} from ${JSON.stringify('@culmjs/core' + key.slice(1))}\nvoid m${i}\n`,
        )
        .join(''),
    )
    writeFileSync(
      join(app, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          target: 'es2022',
          lib: ['es2022'],
          types: [],
          module: 'nodenext',
          strict: true,
          noEmit: true,
          skipLibCheck: false,
        },
        files: ['use.ts'],
      }),
    )
    const tsc = spawnSync(
      'node',
      [join(core, '../../node_modules/typescript/bin/tsc'), '-p', app],
      { encoding: 'utf8' },
    )
    assert.equal(tsc.status, 0, tsc.stdout + tsc.stderr)

    const files = run('tar', ['-tzf', tarball], tmp).split('\n').filter(Boolean)
    assert.deepEqual(
      files.filter(
        f => f.includes('/src/') || (f.endsWith('.ts') && !f.endsWith('.d.ts')),
      ),
      [],
    )
    assert.ok(files.includes('package/LICENSE'), 'missing LICENSE')
    assert.ok(files.includes('package/README.md'), 'missing README.md')
  } finally {
    rmSync(tmp, { recursive: true, force: true, maxRetries: 3 })
    // a stale dist would satisfy a run that forgot --conditions=@culmjs/source
    rmSync(join(core, 'dist'), { recursive: true, force: true, maxRetries: 3 })
  }
})

test('pack:all installs core, tools, webmcp, surface and culmjs; packed CLI and the culmjs launcher initialize a project and builds the GPU delivery files', async () => {
  const root = join(import.meta.dirname, '../..')
  const tmp = mkdtempSync(join(tmpdir(), 'culm-packall-'))
  const packDir = join(tmp, 'pack')
  const app = join(tmp, 'app')
  mkdirSync(packDir)
  mkdirSync(app)
  try {
    for (const ws of ['core', 'tools', 'webmcp', 'surface', 'culmjs'])
      run(
        'npm',
        [
          'pack',
          '--workspace=packages/' + ws,
          '--pack-destination',
          packDir,
          '--cache',
          join(tmp, 'cache'),
        ],
        root,
      )
    const tars = readdirSync(packDir).filter(f => f.endsWith('.tgz'))
    const core = tars.find(f => f.startsWith('culmjs-core-'))
    const tools = tars.find(f => f.startsWith('culmjs-tools-'))
    const webmcp = tars.find(f => f.startsWith('culmjs-webmcp-'))
    const surface = tars.find(f => f.startsWith('culmjs-surface-'))
    // the launcher's tarball is culmjs-<version>.tgz: the scoped ones are culmjs-<name>-<version>.tgz
    const launcher = tars.find(f => /^culmjs-\d/.test(f))
    assert.ok(
      core && tools && webmcp && surface && launcher,
      `missing tarballs in packDir: ${tars.join()}`,
    )
    for (const tar of [core, tools, webmcp, surface, launcher]) {
      const files = run('tar', ['-tzf', join(packDir, tar)], tmp)
        .split('\n')
        .filter(Boolean)
      assert.ok(files.includes('package/LICENSE'), `${tar} missing LICENSE`)
      assert.ok(files.includes('package/README.md'), `${tar} missing README.md`)
    }
    // core and surface ship the Lucide icon shapes, so they carry that notice beside the plain MIT LICENSE
    for (const tar of [core, surface])
      assert.match(
        run(
          'tar',
          ['-xzOf', join(packDir, tar), 'package/THIRD_PARTY_NOTICES'],
          tmp,
        ),
        /Lucide\s+Contributors 2022/,
        `${tar} THIRD_PARTY_NOTICES lacks the Lucide notice`,
      )
    const surfaceFiles = run('tar', ['-tzf', join(packDir, surface)], tmp)
      .split('\n')
      .filter(Boolean)
    for (const f of [
      'package/dist/mount.js',
      'package/dist/mount.d.ts',
      'package/dist/page.js',
      'package/dist/page.d.ts',
      'package/dist/client.js',
      'package/dist/client.d.ts',
      'package/dist/clientIcons.js',
      'package/dist/clientIcons.d.ts',
      'package/dist/mcpApps.js',
      'package/dist/mcpApps.d.ts',
      'package/dist/frameSource.js',
    ])
      assert.ok(surfaceFiles.includes(f), `surface missing ${f}`)
    for (const f of ['mountHost', 'pageHost'])
      assert.ok(
        !surfaceFiles.includes(`package/dist/${f}.js`),
        `surface ships ${f}.js`,
      )
    const webmcpFiles = run('tar', ['-tzf', join(packDir, webmcp)], tmp)
      .split('\n')
      .filter(Boolean)
    assert.ok(
      !webmcpFiles.some(f => /dist\/agent(Host|Tools)\.js$/.test(f)),
      'webmcp ships the source of a tool script',
    )
    writeFileSync(join(app, 'package.json'), '{"type":"module"}')
    run(
      'npm',
      [
        'install',
        join(packDir, core),
        join(packDir, tools),
        join(packDir, webmcp),
        join(packDir, surface),
        join(packDir, launcher),
        '--prefer-offline',
        // with no registry, fail at the first refusal: npm's retries take minutes
        '--fetch-retries=0',
        '--no-audit',
        '--no-fund',
        '--cache',
        join(tmp, 'cache'),
      ],
      app,
    )
    run(
      'node',
      ['-e', "await import('@culmjs/core'); await import('@culmjs/tools')"],
      app,
    )
    run(
      'node',
      [
        '--input-type=module',
        '-e',
        "const m = await import('@culmjs/webmcp'); if (!(m.default.toolScript.code.length > 0)) process.exit(1)",
      ],
      app,
    )
    run(
      'node',
      [
        '--input-type=module',
        '-e',
        "const m = await import('@culmjs/surface'); if (typeof m.createSurface !== 'function') process.exit(1)",
      ],
      app,
    )
    run(
      'node',
      [
        '--input-type=module',
        '-e',
        "const m = await import('@culmjs/surface/mount'); if (typeof m.mountSurface !== 'function') process.exit(1)",
      ],
      app,
    )
    assert.doesNotMatch(
      readFileSync(
        join(app, 'node_modules/@culmjs/surface/dist/client.js'),
        'utf8',
      ),
      /\bimport\s*[\s{("'*]/,
      'client.js is not bundled',
    )
    run(
      'node',
      [
        '--input-type=module',
        '-e',
        "const m = await import('@culmjs/surface/client-icons'); if (!m.ICONS.mail) process.exit(1)",
      ],
      app,
    )
    assert.doesNotMatch(
      readFileSync(
        join(app, 'node_modules/@culmjs/surface/dist/clientIcons.js'),
        'utf8',
      ),
      /\bfrom\s*["']/,
      'clientIcons.js is not bundled',
    )
    run(
      'node',
      [
        '--input-type=module',
        '-e',
        "const m = await import('@culmjs/surface/client'); if (typeof m.createSurface !== 'function' || typeof m.createRegistry !== 'function' || typeof m.API_VERSION !== 'number') process.exit(1)",
      ],
      app,
    )
    run(
      'node',
      [
        '--input-type=module',
        '-e',
        "const m = await import('@culmjs/surface/mcp-apps'); if (m.MCP_APPS_ACTION_TOOL !== 'culm_surface_event' || !m.mcpAppsResource({ origin: 'https://p.example' }).text.startsWith('<!doctype html>') || m.mcpAppsActionTool().name !== m.MCP_APPS_ACTION_TOOL) process.exit(1)",
      ],
      app,
    )
    const out = run('npx', ['culm', '--help'], app)
    assert.match(out, /culm/)
    const made = run('npx', ['culm', 'init', 'my-site', '--from', packDir], app)
    assert.match(made, /Wrote/)
    const pkg = JSON.parse(
      readFileSync(join(app, 'my-site/package.json'), 'utf8'),
    )
    assert.deepEqual(Object.keys(pkg.dependencies), [
      '@culmjs/core',
      '@culmjs/tools',
    ])
    for (const n of ['core', 'tools'])
      assert.match(
        pkg.dependencies[`@culmjs/${n}`],
        new RegExp(`^file:.*culmjs-${n}-.*\\.tgz$`),
      )
    const siteFiles = [
      'culm.json',
      'site.json',
      'pages/home.json',
      'culm.schema.json',
      '.gitignore',
    ]
    for (const f of siteFiles) readFileSync(join(app, 'my-site', f))

    // the launcher is the same command: --no keeps npx from fetching `culmjs` from the registry, which would hide a missing bin; after -- the flags reach culm, not npx
    const usage = run('npx', ['--no', 'culmjs', '--', '--help'], app)
    assert.match(usage, /^Usage: culm <command>/)
    assert.equal(
      run('npx', ['--no', 'culmjs', '--', '--version'], app),
      run('npx', ['--no', 'culm', '--', '--version'], app),
    )
    const launched = run(
      'npx',
      ['--no', 'culmjs', 'init', 'launched-site', '--from', packDir],
      app,
    )
    assert.match(launched, /Wrote/)
    assert.match(
      launched,
      /Next: cd launched-site && npm install && npm run dev/,
    )
    for (const f of siteFiles) readFileSync(join(app, 'launched-site', f))
    // the exit code of the command comes through: 2 is wrong usage
    const wrong = spawnSync('npx', ['--no', 'culmjs', 'no-such-command'], {
      cwd: app,
      encoding: 'utf8',
    })
    assert.equal(wrong.status, 2, wrong.stdout + wrong.stderr)
    assert.match(wrong.stderr, /Usage: culm <command>/)
    const fixture = join(tmp, 'gpu')
    cpSync(
      join(root, 'packages/tools/__tests__/fixtures/site-basic'),
      fixture,
      { recursive: true },
    )
    await attachedGpuFolder(fixture)
    run(
      'node',
      [join(app, 'node_modules/@culmjs/tools/bin/culm.js'), 'build'],
      fixture,
    )
    const dist = join(fixture, 'dist')
    const host = readFileSync(join(dist, '_culm/gpu.js'))
    const hash = `sha256-${createHash('sha256').update(host).digest('base64')}`
    assert.ok(readFileSync(join(dist, 'index.html'), 'utf8').includes(hash))
    assert.ok(
      readFileSync(join(dist, '_headers'), 'utf8').includes(`'${hash}'`),
    )
    const m = JSON.parse(readFileSync(join(dist, 'culm-manifest.json'), 'utf8'))
    assert.deepEqual(
      m.scripts.find((s: { name: string }) => s.name === 'gpuHost'),
      { name: 'gpuHost', bytes: host.length, pages: ['home'] },
    )
  } finally {
    rmSync(tmp, { recursive: true, force: true, maxRetries: 3 })
    for (const pkg of ['core', 'tools', 'webmcp', 'surface'])
      rmSync(join(root, 'packages', pkg, 'dist'), {
        recursive: true,
        force: true,
        maxRetries: 3,
      })
  }
})
