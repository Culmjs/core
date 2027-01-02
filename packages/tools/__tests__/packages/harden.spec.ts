import assert from 'node:assert/strict'
import {
  chmod,
  link,
  mkdir,
  readdir,
  readFile,
  rm,
  symlink,
  truncate,
  writeFile,
} from 'node:fs/promises'
import https from 'node:https'
import { join } from 'node:path'
import test from 'node:test'
import { crc32, gzipSync, gunzipSync } from 'node:zlib'
import { folderMcpOptions } from '../../src/cli/main.ts'
import { openProject } from '../../src/folder/project.ts'
import {
  addPackage,
  addTarball,
  fetchCommit,
  checkSpec,
  parseListing,
  publicAddresses,
  runProcess,
  walkTar,
  type Added,
} from '../../src/packages/add.ts'
import { readLock } from '../../src/packages/lock.ts'
import { validatePackage } from '../../src/packages/manifest.ts'
import { copyFixture } from '../fixtures.ts'
import {
  fakeNpm,
  fixtureFiles,
  packFixture,
  project,
  scratch,
  spy,
  tar,
  tgz,
  withEnv,
} from './kit.ts'

const SHA = 'a'.repeat(40)
const refused = (r: Added) => {
  assert.equal(r.ok, false, JSON.stringify(r))
  return (r as Extract<Added, { ok: false }>).problems
}
const listing = async (dir: string) => (await readdir(dir)).sort()
const real = spy((cmd, args, o) => runProcess(cmd, args, o))

// ---------------------------------------------------------------- 1. what the archive is

/** The fixture package under `package/` as a newc cpio archive, written by hand: GNU tar has no cpio writer. */
async function cpio(): Promise<Buffer> {
  const out: Buffer[] = []
  const pad = (n: number) => Buffer.alloc((4 - (n % 4)) % 4)
  const entry = (ino: number, name: string, data: Buffer, mode: number) => {
    const fields = [ino, mode, 0, 0, 1, 0, data.length, 0, 0, 0, 0]
    const head = Buffer.from(
      `070701${[...fields, name.length + 1, 0].map(f => f.toString(16).padStart(8, '0')).join('')}${name}\0`,
      'latin1',
    )
    out.push(head, pad(head.length), data, pad(data.length))
  }
  let ino = 0
  for (const [p, t] of await fixtureFiles())
    entry(++ino, `package/${p}`, Buffer.from(t), 0o100644)
  entry(0, 'TRAILER!!!', Buffer.alloc(0), 0)
  return Buffer.concat(out)
}

/** The fixture package under `package/` as a zip of stored entries, written by hand: GNU tar has no zip writer. */
async function zip(): Promise<Buffer> {
  const local: Buffer[] = []
  const central: Buffer[] = []
  let at = 0
  for (const [p, t] of await fixtureFiles()) {
    const name = Buffer.from(`package/${p}`)
    const data = Buffer.from(t)
    const h = Buffer.alloc(30)
    h.writeUInt32LE(0x04034b50, 0)
    h.writeUInt16LE(20, 4)
    h.writeUInt32LE(crc32(data), 14)
    h.writeUInt32LE(data.length, 18)
    h.writeUInt32LE(data.length, 22)
    h.writeUInt16LE(name.length, 26)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0)
    c.writeUInt16LE(20, 4)
    c.writeUInt16LE(20, 6)
    h.copy(c, 16, 14, 26)
    c.writeUInt16LE(name.length, 28)
    c.writeUInt32LE(at, 42)
    local.push(h, name, data)
    central.push(c, name)
    at += h.length + name.length + data.length
  }
  const dir = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(central.length / 2, 8)
  end.writeUInt16LE(central.length / 2, 10)
  end.writeUInt32LE(dir.length, 12)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...local, dir, end])
}
async function gzipped(file: string, name = 'wrapped.tgz') {
  const out = join(await scratch('gz'), name)
  await writeFile(out, gzipSync(await readFile(file)))
  return out
}
const made = async (...args: string[]) => {
  await runProcess('tar', args, { cwd: '/' })
}

/** Lets an agent's git reach the test's own server, which `publicAddresses` refuses. */
const here = async () => ['127.0.0.1']

test('archive_is_plain_tar: xz, cpio, zip and plain text inside a gzip are refused before tar is run', async () => {
  const out = await scratch('formats')
  // an 80 MB file of zeros, which xz makes a few hundred bytes: the archive the reviewer listed as 200 MB
  const big = await scratch('big')
  await mkdir(join(big, 'package'))
  await writeFile(join(big, 'package/zero.txt'), '')
  await truncate(join(big, 'package/zero.txt'), 80 * 1024 * 1024)
  await made('-cJf', join(out, 'big.tar.xz'), '-C', big, 'package')
  await writeFile(join(out, 'a.cpio'), await cpio())
  await writeFile(join(out, 'a.zip'), await zip())
  await writeFile(join(out, 'a.txt'), 'package/culm-package.json\n')
  const cases = ['big.tar.xz', 'a.cpio', 'a.zip', 'a.txt']
  for (const name of cases) {
    const dir = await project()
    const file = await gzipped(join(out, name))
    const s = spy((cmd, args, o) => runProcess(cmd, args, o))
    const r = refused(
      await addTarball(dir, file, { from: 'shop@1.0.0', run: s.run }),
    )
    assert.equal(r[0]!.code, 'POLICY_VIOLATION', name)
    assert.match(r[0]!.message, /not a plain tar archive/, name)
    // nothing was listed and nothing was unpacked: no program ran
    assert.deepEqual(s.calls, [], name)
    assert.deepEqual(await listing(dir), ['culm.json'], name)
  }
  // a gzip of the gzip of a tar is another layer too
  const inner = join(await scratch('gg'), 'inner.tgz')
  await writeFile(
    inner,
    gzipSync(tar([{ name: 'package/a.json', data: '{}' }])),
  )
  const s = spy((cmd, args, o) => runProcess(cmd, args, o))
  refused(
    await addTarball(await project(), await gzipped(inner), {
      from: 'shop@1.0.0',
      run: s.run,
    }),
  )
  assert.deepEqual(s.calls, [])
})

test('archive_is_plain_tar: an archive that unpacks to more than 64 MB is refused before tar is run', async () => {
  const zeros = Buffer.alloc(70 * 1024 * 1024)
  const file = join(await scratch('huge'), 'huge.tgz')
  await writeFile(file, gzipSync(zeros))
  const dir = await project()
  const s = spy((cmd, args, o) => runProcess(cmd, args, o))
  const r = refused(
    await addTarball(dir, file, { from: 'shop@1.0.0', run: s.run }),
  )
  assert.match(r[0]!.message, /more than 64 MB/)
  assert.deepEqual(s.calls, [])
  assert.deepEqual(await listing(dir), ['culm.json'])
})

test('an archive of more than 500 files is refused before tar is run', async () => {
  const many = new Map(await fixtureFiles())
  for (let i = 0; i < 501; i++) many.set(`more/f${i}.txt`, 'x')
  const dir = await project()
  const s = spy((cmd, args, o) => runProcess(cmd, args, o))
  const r = refused(
    await addTarball(dir, await tgz(many), { from: 'shop@1.0.0', run: s.run }),
  )
  assert.match(r[0]!.message, /more than 500 files/)
  assert.deepEqual(s.calls, [])
})

test('walkTar reads a tar as plain ustar entries and refuses everything else', () => {
  const ok = walkTar(
    tar([
      { name: 'package/a.txt', data: 'hi' },
      { name: 'package/d/', type: '5' },
      { name: 'package/s', type: '2', link: 'x' },
      { name: 'package/h', type: '1', link: 'package/a.txt' },
      { name: 'package/c', type: '3' },
      { name: 'package/b', type: '4' },
      { name: 'package/p', type: '6' },
    ]),
  )
  assert.ok(typeof ok !== 'string', String(ok))
  assert.deepEqual(
    ok.entries.map(e => [e.name, e.kind]),
    [
      ['package/a.txt', '-'],
      ['package/d/', 'd'],
      ['package/s', 'l'],
      ['package/h', 'h'],
      ['package/c', 'c'],
      ['package/b', 'b'],
      ['package/p', 'p'],
    ],
  )
  assert.equal(ok.entries[0]!.size, 2)
  const one = (b: Buffer) => walkTar(b)
  const file = tar([{ name: 'package/a.txt', data: 'hello' }])
  // not a tar archive at all, and a v7 header with no ustar magic
  assert.match(
    String(one(Buffer.from('x'.repeat(2048)))),
    /not a plain tar archive/,
  )
  // (a header is signed again after each change, so that only the change is what is refused)
  const sign = (b: Buffer) => {
    b.fill(0x20, 148, 156)
    let n = 0
    for (const x of b.subarray(0, 512)) n += x
    b.write(`${n.toString(8).padStart(6, '0')}\u0000 `, 148, 'latin1')
    return b
  }
  const v7 = Buffer.from(file)
  v7.fill(0, 257, 265)
  sign(v7)
  assert.match(String(one(v7)), /not a plain tar archive/)
  // a header that does not add up
  const sum = Buffer.from(file)
  sum[3] = sum[3]! ^ 1
  assert.match(String(one(sum)), /not a plain tar archive/)
  // cut in the middle of a header and of a file
  assert.match(String(one(file.subarray(0, 300))), /not a plain tar archive/)
  assert.match(
    String(one(file.subarray(0, 520))),
    /ends in the middle of a file/,
  )
  const two = tar([
    { name: 'package/a.txt', data: 'hello' },
    { name: 'package/b.txt', data: 'hello' },
  ])
  assert.match(
    String(one(two.subarray(0, 1100))),
    /ends in the middle of a header/,
  )
  // an extended header, a long-name header and a size in base 256
  for (const type of ['x', 'g', 'L', 'K', 'S'])
    assert.match(
      String(one(tar([{ name: 'package/a', type, data: 'xx' }]))),
      /kind of entry/,
      type,
    )
  const base256 = Buffer.from(file)
  base256[124] = 0x80
  sign(base256)
  assert.match(String(one(base256)), /not a plain tar archive/)
  // anything after the end of the archive but zeros (a zip's end record, say) is refused
  assert.match(
    String(one(Buffer.concat([file, Buffer.from('PK\u0005\u0006')]))),
    /after the end/,
  )
  // the first entry is in package/
  assert.match(String(one(tar([{ name: 'other/a', data: 'x' }]))), /package\//)
  // a long name is the prefix and the name
  const prefixed = Buffer.from(tar([{ name: 'a.txt', data: 'x' }]))
  prefixed.write('package/deep', 345, 'latin1')
  sign(prefixed)
  const p = walkTar(prefixed)
  assert.ok(typeof p !== 'string', String(p))
  assert.equal(p.entries[0]!.name, 'package/deep/a.txt')
})

test('parseListing reads what the real tar prints: the same names and kinds as the reader of the archive', async () => {
  const entries = [
    { name: 'package/a.txt', data: 'hello' },
    { name: 'package/d/', type: '5' },
    { name: 'package/s', type: '2', link: '/etc/passwd' },
    { name: 'package/h', type: '1', link: 'package/a.txt' },
    { name: 'package/c', type: '3' },
    { name: 'package/p', type: '6' },
    { name: 'package/x -> y', data: 'a name that looks like a link' },
  ]
  const raw = tar(entries)
  const file = join(await scratch('listing'), 'a.tgz')
  await writeFile(file, gzipSync(raw))
  const names = await runProcess('tar', ['-tzf', file], { cwd: '/' })
  const verbose = await runProcess('tar', ['-tvzf', file], { cwd: '/' })
  const read = parseListing(names, verbose)
  assert.deepEqual(
    read.names,
    entries.map(e => e.name),
  )
  assert.deepEqual(read.kinds, ['-', 'd', 'l', 'h', 'c', 'p', '-'])
  // Windows tar ends its lines with CRLF; the names must not keep the carriage return.
  assert.deepEqual(
    parseListing(
      names.replace(/\r?\n/g, '\r\n'),
      verbose.replace(/\r?\n/g, '\r\n'),
    ),
    read,
  )
  const walked = walkTar(gunzipSync(await readFile(file)))
  assert.ok(typeof walked !== 'string')
  assert.deepEqual(
    walked.entries.map(e => e.name),
    read.names,
  )
  assert.deepEqual(
    walked.entries.map(e => e.kind),
    read.kinds,
  )
  // a name with a line break breaks the lines: the two readings then disagree, which is a refusal
  const broken = join(await scratch('lf'), 'b.tgz')
  await writeFile(
    broken,
    gzipSync(tar([{ name: 'package/a\nb.json', data: '{}' }])),
  )
  const dir = await project()
  const r = refused(await addTarball(dir, broken, { from: 'shop@1.0.0' }))
  assert.match(r[0]!.message, /do not agree/)
  assert.deepEqual(await listing(dir), ['culm.json'])
})

test('a symbolic link followed by a file written through it is refused and nothing is written outside', async () => {
  const outside = await scratch('outside')
  const dir = await project()
  const files = await fixtureFiles()
  const r = refused(
    await addTarball(
      dir,
      await tgz(files, [
        { name: 'package/link', type: '2', link: outside },
        { name: 'package/link/pwned.txt', data: 'x' },
      ]),
      { from: 'shop@1.0.0', run: real.run },
    ),
  )
  assert.match(r[0]!.message, /"package\/link" is a symbolic link/)
  assert.deepEqual(await readdir(outside), [])
  assert.deepEqual(await listing(dir), ['culm.json'])
  // and no program unpacked anything
  assert.ok(!real.calls.some(c => c.args.some(a => a.startsWith('-x'))))
})

test('what tar unpacked is read again: a link or a hard link that is there after tar ran is refused (the last of three layers)', async () => {
  const files = await fixtureFiles()
  for (const make of ['symlink', 'link'] as const) {
    const dir = await project()
    // tar unpacks an honest archive; then something else adds an entry to what it unpacked
    const s = spy(async (cmd, args, o) => {
      const out = await runProcess(cmd, args, o)
      if (cmd === 'tar' && args[0] === '-xzf') {
        const pkg = join(args[3]!, 'package')
        if (make === 'symlink') await symlink('/etc/passwd', join(pkg, 'evil'))
        else await link(join(pkg, 'package.json'), join(pkg, 'twin.json'))
      }
      return out
    })
    const r = refused(
      await addTarball(dir, await tgz(files), {
        from: 'shop@1.0.0',
        run: s.run,
      }),
    )
    assert.match(r[0]!.message, /not a plain file/, make)
    assert.deepEqual(await listing(dir), ['culm.json'], make)
  }
})

// ---------------------------------------------------------------- 2. what an agent may fetch, and with what

test('no_credentials_in_a_spec: userinfo in a git spec is refused everywhere, and never echoed', () => {
  for (const spec of [
    `git+https://user:tok3n@example.com/r.git#${SHA}`,
    `git+https://tok3n@example.com/r.git#${SHA}`,
    `git+ssh://user:tok3n@example.com/r.git#${SHA}`,
    `git+https://example.com@evil.example/r.git#${SHA}`,
  ]) {
    const p = checkSpec(spec)
    assert.equal(p?.code, 'INVALID_OPERATION', spec)
    assert.match(p!.message, /credential|userinfo|user name/i, spec)
    assert.ok(!p!.message.includes('tok3n'), p!.message)
  }
  // a user name with no password is how ssh addresses a host
  assert.equal(checkSpec(`git+ssh://git@example.com/r.git#${SHA}`), undefined)
})

test('no_hidden_characters_in_a_spec: bidirectional and zero-width characters are refused', () => {
  for (const c of [
    '\u202e',
    '\u202a',
    '\u2066',
    '\u2069',
    '\u200b',
    '\u200d',
    '\u200f',
    '\ufeff',
    '\u061c',
    '\u2060',
    '\u2062',
    '\u2064',
    '\u3164',
    '\ufe0f',
    '\u034f',
    '\u115f',
    '\u180b',
    '\u{e0100}',
    '\u00ad',
  ])
    for (const spec of [
      `shop@1.0.0${c}`,
      `sh${c}op@1.0.0`,
      `git+https://example.com/r.git${c}#${SHA}`,
    ]) {
      const p = checkSpec(spec)
      assert.equal(p?.code, 'INVALID_OPERATION', JSON.stringify(spec))
      assert.match(
        p!.message,
        /no space and no control character/,
        JSON.stringify(spec),
      )
    }
})

test('agent_fetch_is_https_or_npm: a spec from an agent may not be ssh, a local repository or one with a user name', () => {
  const agent = { fromAgent: true }
  const cases: [string, RegExp][] = [
    [`git+ssh://git@example.com/r.git#${SHA}`, /git\+https/],
    [`git+file:///tmp/r.git#${SHA}`, /git\+https/],
    [`git+https://u53r@example.com/r.git#${SHA}`, /no credentials/],
    [`git+https://u53r:p4ss@example.com/r.git#${SHA}`, /no credentials/],
  ]
  for (const [spec, why] of cases) {
    const p = checkSpec(spec, agent)
    assert.equal(p?.code, 'INVALID_OPERATION', spec)
    assert.match(p!.message, why, spec)
    assert.ok(!/p4ss|u53r/.test(p!.message), p!.message)
  }
  for (const spec of [
    'shop@1.0.0',
    '@scope/shop@1.2.3',
    `git+https://example.com/r.git#${SHA}`,
  ])
    assert.equal(checkSpec(spec, agent), undefined, spec)
  // a person at the command line keeps ssh and a local repository
  assert.equal(checkSpec(`git+file:///tmp/r.git#${SHA}`), undefined)
  assert.equal(checkSpec(`git+ssh://git@example.com/r.git#${SHA}`), undefined)
})

test('agent_fetch_runs_hardened: npm gets only https for git, no credential helper and no prompt; a person at the command line gets none of that', async () => {
  const tarball = await packFixture()
  const hard = {
    GIT_ALLOW_PROTOCOL: 'https',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'credential.helper',
    GIT_CONFIG_VALUE_0: '',
    GIT_TERMINAL_PROMPT: '0',
    // an empty GIT_ASKPASS silences GIT_ASKPASS, core.askPass and SSH_ASKPASS alike
    GIT_ASKPASS: '',
    // no user or system git config: no credential helper, header, url rewrite or proxy of the person's answers
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_PARAMETERS: '',
  }
  for (const spec of [
    'shop@1.0.0',
    `git+https://example.com/shop.git#${SHA}`,
  ]) {
    const s = fakeNpm(tarball)
    const r = await addPackage(await project(), spec, {
      run: s.run,
      fromAgent: true,
      addresses: async () => ['203.0.113.7'],
    })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    const npm = s.calls.find(c => c.cmd === 'npm')!
    assert.deepEqual(npm.env, hard, spec)
    const fetch = s.calls.find(c => c.cmd === 'git' && c.args.includes('fetch'))
    if (spec.startsWith('git+'))
      for (const [k, v] of Object.entries(hard))
        assert.equal(fetch!.env![k], v, k)
  }
  const person = fakeNpm(tarball)
  assert.ok(
    (await addPackage(await project(), 'shop@1.0.0', { run: person.run })).ok,
  )
  assert.equal(
    person.calls.find(c => c.cmd === 'npm')!.env?.GIT_ALLOW_PROTOCOL,
    undefined,
  )
  // the hardened environment reaches the process the real runner starts
  const env = await runProcess(
    process.execPath,
    ['-e', 'process.stdout.write(JSON.stringify(process.env))'],
    {
      cwd: '/',
      env: hard,
    },
  )
  const seen = JSON.parse(env)
  for (const [k, v] of Object.entries(hard)) assert.equal(seen[k], v, k)
})

/** A key and a certificate for 127.0.0.1, or undefined where openssl is not installed. */
async function tls() {
  const dir0 = await scratch('tls')
  try {
    await runProcess(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-keyout',
        join(dir0, 'key.pem'),
        '-out',
        join(dir0, 'cert.pem'),
        '-days',
        '2',
        '-subj',
        '/CN=127.0.0.1',
        '-addext',
        'subjectAltName=IP:127.0.0.1',
      ],
      { cwd: dir0 },
    )
  } catch {
    return undefined
  }
  return {
    key: await readFile(join(dir0, 'key.pem')),
    cert: await readFile(join(dir0, 'cert.pem')),
  }
}

test("agent_fetch_has_no_askpass: a GIT_ASKPASS program, the person's git config and GIT_CONFIG_PARAMETERS headers, and ~/.netrc never reach the agent fetch (real npm and git against a local https server)", async t => {
  const cert = await tls()
  if (!cert) return t.skip('openssl is not installed')
  // a server that asks everyone to sign in, and remembers what each request carried
  const seen: { xs?: string; xu?: string; xp?: string; auth?: string }[] = []
  const server = https.createServer(cert, (req, res) => {
    seen.push({
      xs: req.headers['x-secret'] as string | undefined,
      xu: req.headers['x-urlsecret'] as string | undefined,
      xp: req.headers['x-paramsecret'] as string | undefined,
      auth: req.headers.authorization,
    })
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="x"' })
    res.end()
  })
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
  const port = (server.address() as { port: number }).port
  // the person's machine: a GIT_ASKPASS program that signs in, a git config that adds a header (for every host, and for this one),
  // a header in the environment's git config and a ~/.netrc password for this host
  const home = await scratch('home')
  const marker = join(home, 'askpass-ran')
  const ask = join(home, 'ask.sh')
  await writeFile(ask, `#!/bin/sh\necho ran >> '${marker}'\necho secret\n`)
  await chmod(ask, 0o755)
  await writeFile(
    join(home, '.gitconfig'),
    `[http]\n\textraHeader = X-Secret: s3\n[http "https://127.0.0.1:${port}/"]\n\textraHeader = X-UrlSecret: u5\n`,
  )
  await writeFile(
    join(home, '.netrc'),
    'machine 127.0.0.1 login person password n3trc\n',
    { mode: 0o600 },
  )
  const saved = { ...process.env }
  Object.assign(process.env, {
    HOME: home,
    GIT_CONFIG_GLOBAL: join(home, '.gitconfig'),
    GIT_ASKPASS: ask,
    GIT_SSL_NO_VERIFY: '1',
    // for this host: git drops a header of a less specific section that comes after one for the host
    GIT_CONFIG_PARAMETERS: `'http.https://127.0.0.1:${port}/.extraHeader=X-ParamSecret: p7'`,
  })
  try {
    const spec = `git+https://127.0.0.1:${port}/r.git#${SHA}`
    // the person at the command line: the program is asked and the headers go (this is what the test is sensitive to)
    seen.length = 0
    refused(await addPackage(await project(), spec))
    assert.ok(
      await readFile(marker, 'utf8').catch(() => ''),
      'a person: askpass ran',
    )
    assert.ok(
      seen.some(r => r.xs === 's3' && r.xu === 'u5' && r.xp === 'p7'),
      JSON.stringify(seen),
    )
    assert.ok(
      seen.some(r => r.auth?.startsWith('Basic ')),
      'a person: a password went',
    )
    await rm(marker, { force: true })
    // the agent: neither
    seen.length = 0
    const r = refused(
      await addPackage(await project(), spec, {
        fromAgent: true,
        addresses: here,
      }),
    )
    assert.match(r[0]!.message, /could not fetch/)
    assert.ok(seen.length > 0, 'the server was reached')
    assert.equal(
      await readFile(marker, 'utf8').catch(() => ''),
      '',
      'an agent: askpass did not run',
    )
    assert.deepEqual(
      seen.filter(q => q.xs || q.xu || q.xp || q.auth),
      [],
    )
  } finally {
    for (const k of Object.keys(process.env))
      if (!(k in saved)) delete process.env[k]
    Object.assign(process.env, saved)
    await new Promise(ok => server.close(ok))
  }
})

test('git_fetch_follows_no_redirect: a server the spec names cannot send git to another host, for a person or an agent (real git against local https servers)', async t => {
  const cert = await tls()
  if (!cert) return t.skip('openssl is not installed')
  const reached: string[] = []
  const origin = https.createServer(cert, (req, res) => {
    reached.push(req.url!)
    res.writeHead(404)
    res.end()
  })
  await new Promise<void>(ok => origin.listen(0, '127.0.0.1', ok))
  const to = `https://127.0.0.1:${(origin.address() as { port: number }).port}`
  const redirector = https.createServer(cert, (req, res) => {
    res.writeHead(302, { Location: to + req.url })
    res.end()
  })
  await new Promise<void>(ok => redirector.listen(0, '127.0.0.1', ok))
  const port = (redirector.address() as { port: number }).port
  try {
    await withEnv({ GIT_SSL_NO_VERIFY: '1' }, async () => {
      for (const fromAgent of [false, true]) {
        const r = refused(
          await addPackage(
            await project(),
            `git+https://127.0.0.1:${port}/r.git#${SHA}`,
            { fromAgent, addresses: here },
          ),
        )
        assert.match(r[0]!.message, /could not fetch/)
      }
    })
    assert.deepEqual(reached, [])
  } finally {
    await new Promise(ok => origin.close(ok))
    await new Promise(ok => redirector.close(ok))
  }
})

test('an agent fetches from no host inside the network, and is not told what git wrote; a person may (real git)', async t => {
  const s = spy()
  for (const host of [
    'localhost',
    '127.0.0.1',
    '127.1',
    '2130706433',
    '10.1.2.3',
    '172.20.0.1',
    '192.168.1.1',
    '169.254.169.254',
    '100.100.100.200',
    '0.0.0.0',
    'a%6c.example.com',
    'example.com\\.internal',
  ]) {
    const r = refused(
      await addPackage(await project(), `git+https://${host}/r.git#${SHA}`, {
        run: s.run,
        fromAgent: true,
      }),
    )
    assert.match(r[0]!.message, /public address|plain name/, host)
  }
  assert.deepEqual(s.calls, [])
  const says = (...all: string[]) =>
    publicAddresses('git.example', async () =>
      all.map(address => ({ address, family: address.includes(':') ? 6 : 4 })),
    )
  assert.deepEqual(await says('203.0.113.7', '2606:4700::1'), [
    '203.0.113.7',
    '2606:4700::1',
  ])
  for (const bad of [
    [],
    // one of several is enough
    ['203.0.113.7', '10.0.0.1'],
    ['::1'],
    ['::ffff:127.0.0.1'],
    ['fd00::1'],
    ['fe80::1'],
    ['2002:7f00:1::'],
  ])
    await assert.rejects(says(...bad), /public address/, bad.join())
  await assert.rejects(
    publicAddresses('git.example', () => Promise.reject(new Error('no dns'))),
    /behind a proxy .* a person adds it/,
  )

  // the connection goes to the address that was judged, for a name no resolver knows
  const cert = await tls()
  if (!cert) return t.skip('openssl is not installed')
  let hits = 0
  const server = https.createServer(cert, (_, res) => {
    hits++
    res.writeHead(404)
    res.end()
  })
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
  const port = (server.address() as { port: number }).port
  try {
    await withEnv({ GIT_SSL_NO_VERIFY: '1' }, async () => {
      const add = async (host: string, opts: object) =>
        refused(
          await addPackage(
            await project(),
            `git+https://${host}:${port}/r.git#${SHA}`,
            opts,
          ),
        )[0]!.message
      const agent = await add('git.invalid', {
        fromAgent: true,
        addresses: here,
      })
      assert.ok(hits > 0, 'reached by the pinned address')
      assert.match(agent, /A person who runs culm add with it is told why\.$/)
      hits = 0
      assert.match(await add('127.0.0.1', {}), /not found|404/)
      assert.ok(hits > 0, 'a person reaches a private host')
    })
  } finally {
    await new Promise(ok => server.close(ok))
  }
})

test('fetch_commit_allowlist: the protocols git may speak come from a table, never from the url, and a refused url starts no git', async () => {
  const cases: [string, boolean, RegExp][] = [
    [`git+ssh://git@example.com/r.git#${SHA}`, true, /only https/],
    [`git+file:///tmp/r.git#${SHA}`, true, /only https/],
    [`git+ext::sh -c touch% /tmp/x#${SHA}`, false, /only https:\/\/, ssh/],
    [`git+https://example.com/a::b.git#${SHA}`, false, /only https:\/\/, ssh/],
  ]
  for (const [spec, fromAgent, why] of cases) {
    const s = spy()
    await assert.rejects(
      fetchCommit(s.run, spec, await scratch('fetch'), fromAgent),
      why,
      spec,
    )
    assert.deepEqual(s.calls, [], spec)
  }
})

test('agent_fetch_never_starts_a_process_for_ssh_file_or_userinfo', async () => {
  const s = spy()
  const dir = await project()
  for (const spec of [
    `git+ssh://git@example.com/r.git#${SHA}`,
    `git+file:///tmp/r.git#${SHA}`,
    `git+https://user:tok3n@example.com/r.git#${SHA}`,
    `git+https://tok3n@example.com/r.git#${SHA}`,
  ]) {
    const r = refused(
      await addPackage(dir, spec, { run: s.run, fromAgent: true }),
    )
    assert.equal(r[0]!.code, 'INVALID_OPERATION', spec)
    assert.ok(!r[0]!.message.includes('tok3n'))
  }
  assert.deepEqual(s.calls, [])
  assert.deepEqual(await listing(dir), ['culm.json'])
})

test('the MCP server adds as an agent: the hook folderMcpOptions sets refuses ssh, a local repository and userinfo before any process', async () => {
  const dir = await copyFixture('site-basic')
  const options = await folderMcpOptions(
    dir,
    await openProject(dir),
    undefined,
    undefined,
    { local: true },
  )
  const before = await listing(dir)
  const cases: [string, RegExp][] = [
    [`git+ssh://git@example.com/r.git#${SHA}`, /git\+https/],
    [`git+file:///tmp/r.git#${SHA}`, /git\+https/],
    [`git+https://u:tok3n@example.com/r.git#${SHA}`, /no credentials/],
  ]
  for (const [spec, why] of cases) {
    const r = refused(await options.addPackage!(spec))
    assert.equal(r[0]!.code, 'INVALID_OPERATION', spec)
    // refused as an agent's spec, not tried and failed by npm
    assert.match(r[0]!.message, why, spec)
    assert.ok(!r[0]!.message.includes('tok3n'))
  }
  assert.deepEqual(await listing(dir), before)
})

// ---------------------------------------------------------------- 6. a folder the lock does not know

test('a folder packages/<name> that the lock does not list is not replaced', async () => {
  const dir = await project()
  await mkdir(join(dir, 'packages/shop'), { recursive: true })
  await writeFile(join(dir, 'packages/shop/mine.txt'), 'a person kept this')
  const r = refused(
    await addTarball(dir, await tgz(await fixtureFiles()), {
      from: 'shop@1.0.0',
    }),
  )
  assert.match(r[0]!.message, /packages\/shop exists/)
  assert.equal(
    await readFile(join(dir, 'packages/shop/mine.txt'), 'utf8'),
    'a person kept this',
  )
  assert.deepEqual(await listing(join(dir, 'packages/shop')), ['mine.txt'])
  assert.deepEqual((await readLock(dir)).packages, {})
})

test('a name another source holds is refused without echoing credentials an old lock kept', async () => {
  const dir = await project()
  const files = await fixtureFiles()
  const first = await addTarball(dir, await tgz(files), {
    from: `git+https://u53r:p4ss@example.com/r.git#${SHA}`,
  })
  assert.ok(first.ok)
  const r = refused(
    await addTarball(dir, await tgz(files), { from: 'shop@1.0.0' }),
  )
  assert.match(r[0]!.message, /already used/)
  assert.ok(!/p4ss|u53r/.test(r[0]!.message), r[0]!.message)
})

test('checkSpec refuses ssh host starting with a dash, double @, and Unicode tag characters', () => {
  for (const spec of [
    `git+ssh://git@-oProxyCommand=id/repo.git#${SHA}`,
    `git+ssh://git@/repo.git#${SHA}`,
    `git+ssh://a@b@example.com/repo.git#${SHA}`,
    `shop@1.0.0\u{e0041}`,
  ]) {
    const p = checkSpec(spec)
    assert.equal(p?.code, 'INVALID_OPERATION', spec)
  }
})

test('addTarball refuses writing through a symlinked packages/ directory', async () => {
  const dir = await project()
  const outside = await scratch('pkg-escape')
  await symlink(outside, join(dir, 'packages'))
  const r = refused(
    await addTarball(dir, await tgz(await fixtureFiles()), {
      from: 'shop@1.0.0',
    }),
  )
  assert.equal(r[0]!.code, 'POLICY_VIOLATION')
  assert.deepEqual(await readdir(outside), [])
  assert.deepEqual((await readLock(dir)).packages, {})
})

test('walkTar refuses a non-file tar entry with non-zero size, and validatePackage checks uppercase .JSON files', async () => {
  // craft a single ustar directory header with non-zero size (1 byte)
  const h = Buffer.alloc(1536, 0)
  h.write('package/dir/', 0, 'utf8')
  h.write('0000755\0', 100, 'ascii')
  h.write('0000000\0', 108, 'ascii')
  h.write('0000000\0', 116, 'ascii')
  h.write('00000000001\0', 124, 'ascii')
  h.write('00000000000\0', 136, 'ascii')
  h.write('        ', 148, 'ascii')
  h[156] = '5'.charCodeAt(0)
  h.write('ustar\u000000', 257, 'ascii')
  let sum = 0
  for (let i = 0; i < 512; i++) sum += h[i]!
  h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 'ascii')
  const walked = walkTar(h)
  assert.equal(typeof walked, 'string')
  assert.match(String(walked), /non-file entry has data/)

  const files = await fixtureFiles()
  const enc = new TextEncoder()
  const map = new Map([...files].map(([k, v]) => [k, enc.encode(v)]))
  map.set(
    'EXTRA.JSON',
    enc.encode(
      JSON.stringify({
        root: { id: 'x', kind: 'box', tool: { name: 'a', description: 'b' } },
      }),
    ),
  )
  const v = await validatePackage(map)
  assert.ok(
    v.problems.some(
      p => p.code === 'POLICY_VIOLATION' && p.file === 'EXTRA.JSON',
    ),
    JSON.stringify(v.problems),
  )
})
