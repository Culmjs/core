import test, { after, mock } from 'node:test'
import assert from 'node:assert/strict'
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  launchArgs,
  openBrowser,
  systemChromes,
} from '../../src/measure/browser.ts'
import { runMeasure } from '../../src/measure/run.ts'
import { openProject } from '../../src/folder/project.ts'
import { copyFixture } from '../fixtures.ts'
import { fakeChrome } from './fakeChrome.ts'

const made: string[] = []
after(async () => {
  for (const d of made.splice(0)) await rm(d, { recursive: true, force: true })
})
// a temporary folder of this file's own: other programs start Chrome too, and their profiles are not ours to count
process.env.TMPDIR = await mkdtemp(join(tmpdir(), 'culm-browser-'))
made.push(process.env.TMPDIR)
const empty = async () => {
  const d = await mkdtemp(join(tmpdir(), 'culm-find-'))
  made.push(d)
  return d
}
const problem = async (o: Parameters<typeof openBrowser>[0]) => {
  const r = await openBrowser(o)
  assert.equal(r.ok, false)
  const ps = r.ok ? [] : r.problems
  assert.equal(ps.length, 1)
  assert.equal(ps[0]!.code, 'MEASUREMENT_INCOMPLETE')
  return ps[0]!.message
}
const WAYS = [
  /--chrome <path>/,
  /CULM_CHROME/,
  /npx playwright install chromium/,
  /install Google Chrome/,
]

test('an explicit executable that is missing is reported, and no other Chrome is tried', async () => {
  const m = await problem({ executable: '/nonexistent/chrome', env: {} })
  assert.match(m, /"\/nonexistent\/chrome" is not an executable file/)
  for (const w of WAYS) assert.match(m, w)
})

test('a CULM_CHROME that is missing is reported by name', async () => {
  const m = await problem({
    env: { CULM_CHROME: '/nonexistent/chrome2' },
    system: [],
  })
  assert.match(m, /CULM_CHROME "\/nonexistent\/chrome2"/)
})

test('with every source pointed at empty folders nothing is found, and the three ways are named', async () => {
  const dir = await empty()
  const m = await problem({
    env: { PLAYWRIGHT_BROWSERS_PATH: dir, PATH: dir },
    home: dir,
    system: [],
  })
  assert.match(m, /No Chrome or Chromium was found/)
  for (const w of WAYS) assert.match(m, w)
})

test('the newest Chromium that Playwright installed is the one found, without Playwright', async () => {
  const dir = await empty()
  for (const rev of ['9', '10'])
    for (const [name, exe] of [
      ['chromium_headless_shell', 'chrome-headless-shell'],
    ] as const) {
      const sub = join(dir, `${name}-${rev}`, 'chrome-headless-shell-x')
      await mkdir(sub, { recursive: true })
      await writeFile(join(sub, exe), '#!/bin/sh\nexit 0\n')
      await chmod(join(sub, exe), 0o755)
    }
  const m = await problem({
    env: { PLAYWRIGHT_BROWSERS_PATH: dir, PATH: dir },
    home: dir,
    system: [],
  })
  assert.match(
    m,
    /chromium_headless_shell-10\/chrome-headless-shell-x\/chrome-headless-shell" did not start/,
  )
})

test('an executable that is not Chrome is reported, and leaves no profile folder behind', async () => {
  const before = (await readdir(tmpdir())).filter(d =>
    d.startsWith('culm-chrome-'),
  )
  const m = await problem({ executable: process.execPath })
  assert.match(m, /did not start/)
  const now = (await readdir(tmpdir())).filter(d =>
    d.startsWith('culm-chrome-'),
  )
  assert.deepEqual(now, before)
})

const script = async (body: string) => {
  const exe = join(await empty(), 'chrome')
  await writeFile(exe, `#!/bin/sh\n${body}\n`)
  await chmod(exe, 0o755)
  return exe
}

test('what Chrome wrote to standard error before it closed is in the message, on one line', async () => {
  const m = await problem({
    executable: await script(
      'echo "FATAL: No usable sandbox!" >&2; echo "see the page" >&2; exit 1',
    ),
  })
  assert.match(m, /did not start: Chrome closed/)
  assert.match(m, /FATAL: No usable sandbox! see the page/)
  assert.doesNotMatch(m, /\n/)
})

test('a Chrome that closed without a word adds nothing to the message', async () => {
  const exe = await script('exit 1')
  assert.equal(
    await problem({ executable: exe }),
    `Chrome at "${exe}" did not start: Chrome closed`,
  )
})

test('close returns when Chrome has exited, even while a helper it detached still holds its standard error', async t => {
  // Chrome on macOS starts chrome_crashpad_handler in its own process group, holding Chrome's standard error for minutes after Chrome is gone.
  const dir = await empty()
  const pidFile = join(dir, 'helper.pid')
  const fake = join(dir, 'chrome.cjs')
  await writeFile(
    fake,
    `const { spawn } = require('node:child_process')
const fs = require('node:fs')
const h = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { detached: true, stdio: ['ignore', 'ignore', 'inherit'] })
fs.writeFileSync(${JSON.stringify(pidFile)}, String(h.pid))
h.unref()
const out = fs.createWriteStream(null, { fd: 4 })
let buf = ''
fs.createReadStream(null, { fd: 3 }).on('data', d => {
  buf += d
  let i
  while ((i = buf.indexOf('\\0')) >= 0) {
    const m = JSON.parse(buf.slice(0, i))
    buf = buf.slice(i + 1)
    if (m.method === 'Browser.close') process.exit(0)
    out.write(JSON.stringify({ id: m.id, result: { product: 'Fake/1' } }) + '\\0')
  }
})`,
  )
  const exe = await script(`exec "${process.execPath}" "${fake}"`)
  const b = await openBrowser({ executable: exe })
  assert.ok(b.ok, JSON.stringify(b))
  t.after(async () => {
    try {
      process.kill(Number(await readFile(pidFile, 'utf8')), 'SIGKILL')
    } catch {}
  })
  const started = Date.now()
  await b.browser.close()
  assert.ok(
    Date.now() - started < 10_000,
    `close took ${Date.now() - started} ms`,
  )
})

/** Until `done`, moves a clock that only the timers of this process read; gives the ms it moved. */
async function pass(done: () => Promise<boolean> | boolean, step: number) {
  let ms = 0
  while (!(await done())) {
    mock.timers.tick(step)
    ms += step
    await new Promise(r => setImmediate(r))
  }
  return ms
}

test('a frozen Chrome is asked for a page once, and the pages after it are not waited for', async t => {
  const chrome = await fakeChrome(
    await empty(),
    `on['Target.createTarget'] = () => {}`,
  )
  const project = await openProject(await copyFixture('site-basic'))
  const o = await openBrowser({ executable: chrome.executable })
  assert.ok(o.ok, JSON.stringify(o))
  t.after(() => o.browser.close())
  mock.timers.enable({ apis: ['setTimeout'] })
  t.after(() => mock.timers.reset())
  let report: Awaited<ReturnType<typeof runMeasure>> | undefined
  void runMeasure({
    doc: project.loaded.doc!,
    registry: project.registry,
    data: project.loaded.data,
    revision: 0,
    browser: o.browser,
  }).then(r => (report = r))
  // the clock starts once Chrome was asked: the run may take long to get there on a busy machine
  while (!(await chrome.sent('Target.createTarget')))
    await new Promise(r => setImmediate(r))
  const waited = await pass(() => !!report, 5000)
  mock.timers.reset()
  assert.ok(waited <= 130_000, `waited ${waited} ms`)
  const said = report!.incomplete.map(i => i.problem.message)
  assert.equal(said.length, 3)
  assert.match(said[0]!, /Target\.createTarget did not answer/)
  for (const m of said.slice(1)) assert.match(m, /Chrome stopped answering/)
  assert.equal(await chrome.sent('Target.createTarget'), 1)
})

test('a Chrome so slow that a page takes 100 s to open is waited for, and asked once', async t => {
  const dir = await empty()
  const go = join(dir, 'go')
  const chrome = await fakeChrome(
    dir,
    `const open = on['Target.createTarget']
on['Target.createTarget'] = m => {
  const late = setInterval(() => fs.existsSync(${JSON.stringify(go)}) && (clearInterval(late), open(m)), 20)
}`,
  )
  const o = await openBrowser({ executable: chrome.executable })
  assert.ok(o.ok, JSON.stringify(o))
  t.after(() => o.browser.close())
  mock.timers.enable({ apis: ['setTimeout'] })
  t.after(() => mock.timers.reset())
  const page = o.browser.newPage()
  page.catch(() => {})
  let waited = 0
  await pass(() => (waited += 5000) > 100_000, 5000)
  await writeFile(go, '')
  await (await page).close()
  mock.timers.reset()
  assert.equal(await chrome.sent('Target.createTarget'), 1)
})

test('a long standard error is cut to its end', async () => {
  const m = await problem({
    executable: await script(
      'i=0; while [ $i -lt 400 ]; do echo "noise noise noise $i" >&2; i=$((i+1)); done; echo "the last line" >&2; exit 1',
    ),
  })
  assert.match(m, /the last line$/)
  assert.ok(m.length < 2500, String(m.length))
})

const root = process.getuid?.() === 0 ? ['--no-sandbox'] : []
const DEFAULT_ARGS = [
  '--headless=new',
  '--remote-debugging-pipe',
  '--user-data-dir=/p',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-sync',
  '--disable-default-apps',
  '--disable-extensions',
  '--metrics-recording-only',
  '--no-pings',
  '--dns-prefetch-disable',
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  '--hide-scrollbars',
  '--mute-audio',
  '--force-color-profile=srgb',
  '--font-render-hinting=none',
  '--disable-lcd-text',
  '--blink-settings=primaryPointerType=4,availablePointerTypes=4,primaryHoverType=2,availableHoverTypes=2',
  ...root,
]

test('launchArgs_default', () => {
  assert.deepEqual(launchArgs({}, '/x/chrome', '/p'), DEFAULT_ARGS)
})

test('launchArgs_add', () => {
  assert.deepEqual(launchArgs({ addArgs: ['--x'] }, '/x/chrome', '/p'), [
    ...DEFAULT_ARGS,
    '--x',
  ])
})

test('an executable that fails spawn with ENOEXEC returns MEASUREMENT_INCOMPLETE and leaves no profile behind', async () => {
  const dir = await empty()
  const bad = join(dir, 'not-a-binary')
  await writeFile(bad, 'plain text with no shebang')
  await chmod(bad, 0o755)
  const before = (await readdir(tmpdir())).filter(d =>
    d.startsWith('culm-chrome-'),
  )
  const m = await problem({ executable: bad })
  assert.match(m, /did not start/)
  const now = (await readdir(tmpdir())).filter(d =>
    d.startsWith('culm-chrome-'),
  )
  assert.deepEqual(now, before)
})

test('launchArgs_drop', () => {
  assert.deepEqual(
    launchArgs(
      { dropArgs: ['--mute-audio'], addArgs: ['--mute-audio'] },
      '/x/chrome',
      '/p',
    ),
    [...DEFAULT_ARGS.filter(a => a !== '--mute-audio'), '--mute-audio'],
  )
})

test('on Windows a folder variable that is not set names no candidate: none is a path under the working folder', () => {
  const found = systemChromes(
    { env: { ProgramFiles: join('C:', 'Program Files') } },
    'win32',
  )
  assert.deepEqual(found, [
    join(
      'C:',
      'Program Files',
      'Google',
      'Chrome',
      'Application',
      'chrome.exe',
    ),
  ])
  assert.deepEqual(systemChromes({ env: {} }, 'win32'), [])
})

test('on macOS the Applications folder of the person is tried after the shared one', () => {
  assert.deepEqual(systemChromes({ home: '/Users/x' }, 'darwin'), [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Users/x/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Users/x/Applications/Chromium.app/Contents/MacOS/Chromium',
  ])
})

test('on Linux the beta and unstable channels of Chrome on PATH are tried after the stable names', () => {
  assert.deepEqual(
    systemChromes({ env: { PATH: '/a' } }, 'linux'),
    [
      'google-chrome',
      'google-chrome-stable',
      'chromium',
      'chromium-browser',
      'google-chrome-beta',
      'google-chrome-unstable',
    ].map(n => join('/a', n)),
  )
})

test('on Linux an empty PATH names no candidate', () => {
  assert.deepEqual(systemChromes({ env: {} }, 'linux'), [])
  assert.deepEqual(
    systemChromes({ env: { PATH: `${delimiter}/a${delimiter}` } }, 'linux')
      .length,
    6,
  )
})

test('every Chrome the product starts is sealed: only a test measures a real address', async () => {
  const packages = fileURLToPath(new URL('../../../', import.meta.url))
  const calls: string[] = []
  for (const name of await readdir(packages))
    for (const f of await readdir(join(packages, name, 'src'), {
      recursive: true,
    }).catch(() => [])) {
      if (!/\.tsx?$/.test(f)) continue
      const text = await readFile(join(packages, name, 'src', f), 'utf8')
      for (const m of text.matchAll(/(?<!function )\bopenBrowser\(/g)) {
        calls.push(f)
        assert.match(
          text.slice(m.index, m.index + 200),
          /^openBrowser\(\s*\{\s*addArgs: SEALED,/,
          `${name}/src/${f} starts Chrome without addArgs: SEALED`,
        )
      }
    }
  assert.ok(calls.length >= 3, 'the calls are found')
})
