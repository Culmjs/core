import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchArgs, openBrowser } from '../../src/measure/browser.ts'

const made: string[] = []
after(async () => {
  for (const d of made.splice(0)) await rm(d, { recursive: true, force: true })
})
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
