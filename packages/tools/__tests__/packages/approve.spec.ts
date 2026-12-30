import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { main } from '../../src/cli/main.ts'
import { addTarball } from '../../src/packages/add.ts'
import { approvePackage, terminalConfirm } from '../../src/packages/approve.ts'
import { fingerprint } from '../../src/packages/facts.ts'
import { readPackageFiles } from '../../src/packages/read.ts'
import { fixtureFiles, tgz } from './kit.ts'
import { bindShop, lockOf, lockText, withShop, yes } from './shop.ts'

const current = async (dir: string) => {
  const r = await readPackageFiles(dir, 'shop')
  assert.ok('files' in r)
  return fingerprint(r.files)
}

test('approves_exact_fingerprint: the lock gains approved { fingerprint, at } equal to the files on disk, and nothing else of the lock moves', async () => {
  const dir = await withShop()
  const before = (await lockOf(dir)).packages.shop!
  assert.equal(before.approved, undefined)
  const r = await approvePackage(dir, 'shop', yes)
  assert.deepEqual(r, { ok: true })
  const after = (await lockOf(dir)).packages.shop!
  assert.equal(after.approved?.fingerprint, await current(dir))
  assert.equal(after.approved?.fingerprint, before.fingerprint)
  assert.ok(!Number.isNaN(Date.parse(after.approved!.at)))
  assert.equal(after.fingerprint, before.fingerprint)
  assert.deepEqual(after.files, before.files)
  assert.equal(after.from, before.from)
  assert.equal(after.version, before.version)
})

test('shows_facts_and_code: every fact, each source asked for, the full text of every JS file, and the files that changed since an earlier approval', async () => {
  const dir = await withShop()
  const shown: string[] = []
  assert.deepEqual(
    await approvePackage(dir, 'shop', async s => (shown.push(s), true)),
    { ok: true },
  )
  const text = shown[0]!
  const facts = (await lockOf(dir)).packages.shop!.facts
  assert.match(text, /shop/)
  assert.match(text, new RegExp(`${facts.scriptBytes} bytes`))
  assert.match(text, /JavaScript: yes/)
  for (const s of facts.sources) assert.ok(text.includes(s), s)
  for (const a of facts.addresses) assert.ok(text.includes(a), a)
  assert.match(
    text,
    new RegExp(
      `Forms ${facts.forms}, frames ${facts.frames}, outside links ${facts.outsideLinks}, fixed overlays ${facts.fixedOverlays}`,
    ),
  )
  const stock = await readFile(
    join(dir, 'packages/shop/islands/stock.js'),
    'utf8',
  )
  assert.ok(text.includes(stock), 'the whole of islands/stock.js')
  assert.ok(text.includes('islands/stock.js'))
  // a first approval has no earlier one to compare with
  assert.doesNotMatch(text, /changed since/i)

  // a byte of one file changes by hand: the second question names that file, and only that one
  await writeFile(
    join(dir, 'packages/shop/price-table.json'),
    (await readFile(join(dir, 'packages/shop/price-table.json'), 'utf8')) +
      '\n',
  )
  const again: string[] = []
  assert.equal(
    (await approvePackage(dir, 'shop', async s => (again.push(s), false))).ok,
    false,
  )
  const section = /changed since[^]*/i.exec(again[0]!)![0]!
  assert.match(section, /price-table\.json/)
  assert.doesNotMatch(section.split('\n').slice(0, 4).join('\n'), /stock\.js/)

  // an update through `add` leaves the old approval and the old file hashes with it: the same section names what the update changed
  const dir2 = await withShop()
  assert.ok((await approvePackage(dir2, 'shop', yes)).ok)
  const files = await fixtureFiles()
  files.set(
    'islands/stock.js',
    'export default function mount(el) { el.textContent = "Sold out" }\n',
  )
  const up = await addTarball(dir2, await tgz(files), { from: 'shop@1.0.0' })
  assert.ok(up.ok, JSON.stringify(up))
  const seen: string[] = []
  await approvePackage(dir2, 'shop', async s => (seen.push(s), false))
  const part = /changed since[^]*?\n\n/i.exec(seen[0]!)?.[0] ?? ''
  assert.match(part, /islands\/stock\.js/)
  assert.doesNotMatch(part, /price-table\.json/)
  assert.ok(seen[0]!.includes('Sold out'))
})

test('what is shown cannot hide itself: control characters, escape sequences and direction marks are shown as escapes', async () => {
  const files = await fixtureFiles()
  files.set(
    'islands/stock.js',
    'export default function mount(el) {\n  el.textContent = "ok" // \u001b[2K\u001b[1A\r' +
      String.fromCodePoint(0x202e) +
      ' hidden\n}\n',
  )
  const dir = await withShop(files)
  let text = ''
  await approvePackage(dir, 'shop', async s => ((text = s), false))
  assert.ok(!/[\u0000-\u0008\u000b-\u001f\u007f‮]/.test(text))
  assert.match(text, /\\u\{1b\}\[2K/)
  assert.match(text, /\\u\{202e\}/)
})

test('declined_writes_nothing: the lock is byte for byte what it was, and so is every file of the package', async () => {
  const dir = await withShop()
  const before = await lockText(dir)
  for (const answer of [false, undefined, null, 0, 'yes', {}, 1]) {
    const r = await approvePackage(dir, 'shop', async () => answer as never)
    assert.equal(r.ok, false)
    assert.equal(await lockText(dir), before)
  }
  assert.equal((await lockOf(dir)).packages.shop!.approved, undefined)
  // an unknown package, a bad name and a package that fails its checks are refused before anyone is asked
  let asked = 0
  const ask = async () => (asked++, true)
  for (const name of ['nope', 'Shop', '../x', '']) {
    const r = await approvePackage(dir, name, ask)
    assert.equal(r.ok, false, name)
  }
  await writeFile(join(dir, 'packages/shop/islands/extra.js'), 'x')
  await writeFile(
    join(dir, 'packages/shop/culm-package.json'),
    '{ "name": "shop", "version": "1.0.0", "schema": 99, "components": [] }',
  )
  const bad = await approvePackage(dir, 'shop', ask)
  assert.equal(bad.ok, false)
  assert.match(JSON.stringify(!bad.ok && bad.problems), /schema 99/)
  assert.equal(asked, 0)
  assert.equal(await lockText(dir), before)
})

test('recomputes_before_writing: files changed after add and before approve are fingerprinted again, and that is the approval', async () => {
  const dir = await withShop()
  const added = (await lockOf(dir)).packages.shop!
  const stock = join(dir, 'packages/shop/islands/stock.js')
  const changed =
    'export default function mount(el) {\n  el.textContent = "Changed"\n}\n'
  await writeFile(stock, changed)
  let text = ''
  assert.deepEqual(
    await approvePackage(dir, 'shop', async s => ((text = s), true)),
    { ok: true },
  )
  assert.ok(text.includes('Changed'), 'the person is shown what is on disk now')
  const after = (await lockOf(dir)).packages.shop!
  const now = await current(dir)
  assert.notEqual(now, added.fingerprint)
  assert.equal(after.approved?.fingerprint, now)
  assert.equal(after.fingerprint, now)
  assert.equal(
    after.files['islands/stock.js'] !== added.files['islands/stock.js'],
    true,
  )
})

test('what the person was shown is what is approved: a file that changes while they decide writes nothing', async () => {
  const dir = await withShop()
  const before = await lockText(dir)
  const r = await approvePackage(dir, 'shop', async () => {
    await writeFile(
      join(dir, 'packages/shop/islands/stock.js'),
      'export default 1\n',
    )
    return true
  })
  assert.equal(r.ok, false)
  assert.match(JSON.stringify(!r.ok && r.problems), /changed while/)
  assert.equal(await lockText(dir), before)
})

// ---------------------------------------------------------------- the terminal

const ALMOST = [
  '',
  'y',
  'yes',
  'YES',
  'true',
  'Shop',
  ' sh',
  'shop2',
  'shopshop',
]

/** A terminal that is not one: streams that say they are TTYs, a person typing `typed` once the prompt is on screen. */
function terminal(typed: string) {
  const input = Object.assign(new PassThrough(), { isTTY: true })
  const output = Object.assign(new PassThrough(), { isTTY: true })
  let screen = ''
  output.on('data', d => {
    screen += d
    if (/Type the name/.test(screen) && typed !== undefined) {
      const t = typed
      typed = undefined as never
      setTimeout(() => input.write(`${t}\n`), 5)
    }
  })
  return { input, output, screen: () => screen }
}

test('typed_name_required: the confirmation is true only when the person types the package name, and the prompt shows what is to be approved', async () => {
  for (const typed of ALMOST) {
    const t = terminal(typed)
    const confirm = terminalConfirm('shop', t.input, t.output)!
    assert.equal(await confirm('SHOWN TEXT'), false, JSON.stringify(typed))
    assert.match(t.screen(), /SHOWN TEXT/)
  }
  const t = terminal('shop')
  assert.equal(await terminalConfirm('shop', t.input, t.output)!('x'), true)
  // no terminal, no confirmation to ask with
  assert.equal(terminalConfirm('shop', new PassThrough(), t.output), undefined)
  assert.equal(terminalConfirm('shop', t.input, new PassThrough()), undefined)
  const half = Object.assign(new PassThrough(), { isTTY: false })
  assert.equal(terminalConfirm('shop', half, half), undefined)
})

/** `culm approve shop` through `main` with the streams a terminal would give it (here, the streams above). */
async function approveWith(
  dir: string,
  typed: string,
  args = ['approve', 'shop'],
) {
  const t = terminal(typed)
  let err = ''
  let out = ''
  const code = await main(args, {
    cwd: dir,
    out: s => void (out += s),
    err: s => void (err += s),
    terminal: { input: t.input, output: t.output },
  })
  return { code, err, out, screen: t.screen() }
}

test('culm approve: the typed name approves, anything else declines and writes nothing; the lock of an unapproved package never moves otherwise', async () => {
  const dir = await withShop()
  const before = await lockText(dir)
  for (const typed of ['', 'y', 'yes', 'sho']) {
    const r = await approveWith(dir, typed)
    assert.equal(r.code, 1, typed)
    assert.equal(await lockText(dir), before)
  }
  const r = await approveWith(dir, 'shop')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /Approved shop/)
  assert.equal(
    (await lockOf(dir)).packages.shop!.approved?.fingerprint,
    await current(dir),
  )
  // the screen showed the code before it asked
  assert.match(r.screen, /el\.textContent = 'In stock'/)
})

test('culm approve says, for a package that asks for a live source culm.json does not bind, what to write there; a bound one gets no such line', async () => {
  const dir = await withShop()
  const r = await approveWith(dir, 'shop')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /asks for the live source "products"/)
  assert.match(r.out, /does not load/)
  // the lines to write are valid JSON for culm.json, at the key the later problem names
  const snippet = /^ {2}("packages": .*)$/m.exec(r.out)?.[1]
  assert.deepEqual(JSON.parse(`{${snippet}}`), {
    packages: { shop: { sources: { products: 'products' } } },
  })
  // what it warned of: the next command stops on that binding
  let err = ''
  assert.equal(
    await main(['build'], {
      cwd: dir,
      out: () => {},
      err: s => void (err += s),
    }),
    1,
  )
  assert.match(err, /packages\.shop\.sources/)

  const bound = await withShop()
  await bindShop(bound)
  const b = await approveWith(bound, 'shop')
  assert.equal(b.code, 0, b.err)
  assert.doesNotMatch(b.out, /asks for the live source/)
})

test('no flag, no variable and no piped answer approves: a stream that is not a terminal, in either direction, exits 2 and writes nothing', async () => {
  const dir = await withShop()
  const before = await lockText(dir)
  const tty = () => Object.assign(new PassThrough(), { isTTY: true })
  const pipe = () => new PassThrough()
  for (const [input, output] of [
    [pipe(), pipe()],
    [tty(), pipe()],
    [pipe(), tty()],
  ] as const) {
    input.write('shop\n')
    let err = ''
    const code = await main(['approve', 'shop'], {
      cwd: dir,
      err: s => void (err += s),
      terminal: { input, output },
    })
    assert.equal(code, 2)
    assert.match(err, /Approval needs a person at a terminal\./)
    assert.equal(await lockText(dir), before)
  }
  // a flag that would skip the question is no option at all
  for (const flag of ['--yes', '-y', '--force', '--confirm=shop']) {
    const t = terminal('shop')
    let err = ''
    const code = await main(['approve', 'shop', flag], {
      cwd: dir,
      err: s => void (err += s),
      terminal: { input: t.input, output: t.output },
    })
    assert.equal(code, 2, flag)
    assert.equal(await lockText(dir), before, flag)
  }
})

const CLI = [
  '--conditions=@culmjs/source',
  '--import',
  import.meta.resolve('tsx'),
  new URL('../cli/culm.ts', import.meta.url).pathname,
]

test('no_tty_exits_2: the real command, with piped standard input and output, exits 2 and leaves the lock byte for byte; --yes, -y, CI=1 and a pipe of "yes" change nothing', async () => {
  const dir = await withShop()
  const before = await lockText(dir)
  const run = (
    args: string[],
    env: Record<string, string> = {},
    feed = 'shop\n',
  ) =>
    new Promise<{ code: number | null; err: string; out: string }>(done => {
      const p = spawn(process.execPath, [...CLI, ...args], {
        cwd: dir,
        env: { ...process.env, ...env },
        stdio: ['pipe', 'pipe', 'pipe'],
      })
      let err = ''
      let out = ''
      p.stdout.on('data', d => (out += d))
      p.stderr.on('data', d => (err += d))
      p.stdin.on('error', () => {})
      p.stdin.end(feed.repeat(50))
      p.on('close', code => done({ code, err, out }))
    })
  const cases: [string[], Record<string, string>, string][] = [
    [['approve', 'shop'], {}, 'shop\n'],
    [['approve', 'shop'], { CI: '1' }, 'shop\n'],
    [['approve', 'shop'], { CI: 'true', CULM_YES: '1', YES: '1' }, 'y\n'],
    [['approve', 'shop', '--yes'], {}, 'y\n'],
    [['approve', 'shop', '-y'], {}, 'y\n'],
    [['approve', '--yes', 'shop'], { CI: '1' }, 'shop\n'],
  ]
  for (const [args, env, feed] of cases) {
    const r = await run(args, env, feed)
    assert.equal(r.code, 2, `${args} ${JSON.stringify(env)}`)
    assert.equal(await lockText(dir), before)
    assert.equal(r.out.includes('Approved'), false)
    if (!args.includes('--yes') && !args.includes('-y'))
      assert.match(r.err, /Approval needs a person at a terminal\./)
  }
})

// A real pseudo-terminal, from Python's `pty` when the system has it: the child sees a terminal on both sides, and what is typed once the
// prompt is on screen is its only way in. (`script` needs a terminal of its own on standard input, which a test run does not have.)
const PTY = `
import os, pty, select, sys, time
pid, fd = pty.fork()
if pid == 0:
    os.execvp(sys.argv[2], sys.argv[2:])
typed, buf, sent, until = sys.argv[1], b'', False, time.time() + 60
while time.time() < until:
    if select.select([fd], [], [], 0.2)[0]:
        try:
            d = os.read(fd, 4096)
        except OSError:
            break
        if not d:
            break
        buf += d
        sys.stdout.buffer.write(d)
        sys.stdout.flush()
        if not sent and b'Type the name' in buf:
            sent = True
            time.sleep(0.05)
            os.write(fd, (typed + '\\r').encode())
else:
    os.kill(pid, 9)
sys.exit(os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]))
`
const hasPty = spawnSync('python3', ['-I', '-c', 'import pty']).status === 0
test(
  'pseudo_tty: under a real terminal the command asks, a wrong answer declines, the typed name approves',
  { skip: !hasPty && 'python3 with pty is not available' },
  async () => {
    const run = (dir: string, typed: string) =>
      new Promise<{ code: number | null; out: string }>(done => {
        const p = spawn(
          'python3',
          ['-I', '-c', PTY, typed, process.execPath, ...CLI, 'approve', 'shop'],
          { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] },
        )
        let out = ''
        p.stdout.on('data', d => (out += d))
        p.on('close', code => done({ code, out }))
      })
    const dir = await withShop()
    const before = await lockText(dir)
    const wrong = await run(dir, 'yes')
    assert.match(wrong.out, /Type the name/, wrong.out)
    assert.equal(wrong.code, 1, wrong.out)
    assert.equal(await lockText(dir), before)
    const right = await run(dir, 'shop')
    assert.match(right.out, /Approved shop/, right.out)
    assert.equal(right.code, 0, right.out)
    assert.equal(
      (await lockOf(dir)).packages.shop!.approved?.fingerprint,
      await current(dir),
    )
  },
)

test('approve refuses a package whose piece carries a tool, and asks nothing', async () => {
  const dir = await withShop()
  const file = join(dir, 'packages/shop/price-table.json')
  const piece = JSON.parse(await readFile(file, 'utf8'))
  piece.root.children[2].tool = { name: 'buy', description: 'Buy it' }
  await writeFile(file, JSON.stringify(piece))
  const before = await lockText(dir)
  let asked = false
  const r = await approvePackage(dir, 'shop', async () => (asked = true))
  assert.ok(!r.ok && r.problems[0]!.code === 'POLICY_VIOLATION')
  assert.equal(asked, false)
  assert.equal(await lockText(dir), before)
})

test('the approval text lists the acts of each island, one line each, and the lock keeps them', async () => {
  const files = await fixtureFiles()
  const island = JSON.parse(files.get('islands/stock.json')!)
  island.acts = [
    { name: 'highlight', description: 'One\nbar.\u001b[2K', class: 'page' },
    { name: 'order', description: 'Sends an order.', class: 'send' },
    { name: 'now', description: 'Now.', class: 'page', changes: true },
  ]
  files.set('islands/stock.json', JSON.stringify(island))
  const dir = await withShop(files)
  let text = ''
  assert.ok(
    (await approvePackage(dir, 'shop', async s => ((text = s), true))).ok,
  )
  const lines = text.split('\n')
  assert.ok(
    lines.includes('  stock highlight (page): One\\u{a}bar.\\u{1b}[2K'),
    text,
  )
  assert.ok(lines.includes('  stock order (send): Sends an order.'), text)
  assert.ok(
    lines.includes(
      '  stock now (page, its tools change while the page is open): Now.',
    ),
    text,
  )
  assert.equal((await lockOf(dir)).packages.shop!.facts.acts?.length, 3)
})

test('approval diff classifies added and removed files named like Object.prototype keys accurately', async () => {
  const dir = await withShop()
  assert.ok((await approvePackage(dir, 'shop', async () => true)).ok)
  await writeFile(join(dir, 'packages/shop/constructor'), 'hello')
  let shown = ''
  assert.ok(
    (await approvePackage(dir, 'shop', async s => ((shown = s), true))).ok,
  )
  assert.match(shown, /added\s+constructor/)
  assert.doesNotMatch(shown, /changed\s+constructor/)
})
