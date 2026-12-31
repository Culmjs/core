import { createHash } from 'node:crypto'
import { spawn, type ChildProcess } from 'node:child_process'
import { accessSync, constants, readdirSync, statSync } from 'node:fs'
import { mkdtempSync, rmSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { Problem } from '@culmjs/core'

/** The part of a browser the measure runner uses, over Chrome's DevTools Protocol. */
export type Browser = {
  /** The build string, e.g. `Chrome/158.0.8127.37`. */
  version: string
  newPage(): Promise<Page>
  close(): Promise<void>
}
export type Answer = {
  /** Additional deployment policy; the measurement sandbox always applies independently, unless `bare` is set. */
  policy?: string
  /** Serve the answer as it is, with no measurement sandbox: only `policy` applies. For a test of a site's own policy, whose scripts and hosts the sandbox would refuse. Measure never sets it. */
  bare?: true
  status?: number
  type: string
  body: Uint8Array | string
}
/** The keys `Page.key` sends, with their virtual key codes. */
const KEY_CODES = {
  Enter: 13,
  ' ': 32,
  Escape: 27,
  End: 35,
  Home: 36,
  ArrowLeft: 37,
  ArrowUp: 38,
  ArrowRight: 39,
  ArrowDown: 40,
} as const
export type Page = {
  /** Requests the page's answer refused, in order. */
  blocked: string[]
  setViewport(
    width: number,
    height: number,
    deviceScaleFactor?: number,
  ): Promise<void>
  setScheme(scheme: 'light' | 'dark'): Promise<void>
  setReducedMotion(reduce: boolean): Promise<void>
  /** Emulate a system high-contrast theme (`forced-colors: active`). */
  setForcedColors(forced: boolean): Promise<void>
  /** Draw the page as it is printed: `@media print`, at the window's own width. */
  setPrint(print: boolean): Promise<void>
  /** Emulate a touch device's primary (coarse) pointer. */
  setTouch(enabled: boolean): Promise<void>
  /** Move focus with the browser's normal sequential keyboard navigation. */
  tab(): Promise<void>
  /** Send one trusted key transition (an activation key, Escape, an arrow key, Home or End), allowing observation while held. */
  key(key: keyof typeof KEY_CODES, down: boolean): Promise<void>
  /** Move a trusted mouse pointer to a point of the window, so `:hover` follows it; with `click`, press and release the left button there too, or only one of the two for a drag. */
  pointer(x: number, y: number, click?: boolean | 'down' | 'up'): Promise<void>
  /** Turn the wheel over a place, by CSS px: down is positive. */
  wheel(x: number, y: number, by: number): Promise<void>
  /** Actual browser accessibility names, in tree order. */
  names(role: string): Promise<string[]>
  /** Every console error, uncaught exception and failed request the page logged, in order. */
  errors: string[]
  /** Scripts on or off for the next navigation and after (on by default). */
  setScripts(on: boolean): Promise<void>
  /** For a page that reaches a local server: the page, not its workers, keeps `EventSource`, `WebSocket` and `window.open` (the next navigation on). Call it instead of `answer`, which would intercept every request; a page with no `answer` reaches the network. */
  unblock(): Promise<void>
  /** Every request goes to `fn`; `undefined` fails the request and records its address in `blocked`. Nothing reaches the network. */
  answer(fn: (url: string) => Promise<Answer | undefined>): Promise<void>
  goto(
    url: string,
    timeoutMs: number,
  ): Promise<{ ok: boolean; problem?: string }>
  /** `timeout` (ms) makes Chrome terminate a script still running then (a synchronous loop included), and the reply is waited for no longer. */
  evaluate<T>(
    expression: string,
    options?: { userGesture?: boolean; timeout?: number },
  ): Promise<T>
  /** A PNG of the page rectangle (page coordinates, beyond the window); the window when no clip is given. */
  screenshot(clip?: {
    x: number
    y: number
    w: number
    h: number
  }): Promise<Uint8Array>
  /** Capture a PNG or WebP screenshot with optional DPR scale (1..4), element clip, and transparent background. */
  capture(options?: {
    format?: 'png' | 'webp'
    clip?: { x: number; y: number; w: number; h: number }
    scale?: number
    transparent?: boolean
  }): Promise<Uint8Array>
  close(): Promise<void>
}

export type OpenOptions = {
  executable?: string
  /** Defaults to `process.env`. */
  env?: Record<string, string | undefined>
  /** Defaults to the user's home folder. */
  home?: string
  /** The system Chrome paths to try; defaults to the usual ones of the platform and the names on PATH. */
  system?: string[]
  /** Launch arguments to leave out, spelled as the driver writes them. Only a test that measures what a flag hides uses this. */
  dropArgs?: string[]
  /** Launch arguments to add after the driver's own; `dropArgs` does not apply to them. */
  addArgs?: string[]
  /** Script every new page runs after the driver's guard and before any script of the page. */
  initScript?: string
  /** Of a call that may be cancelled, one of many a server gets: Chrome is ended when it fires, and at most `MAX_OPEN` Chromes with a signal are open, so the call may wait here for its turn. */
  signal?: AbortSignal
}
const MAX_OPEN = 2
let opened = 0
const waiting: (() => void)[] = []

const incomplete = (message: string): Problem => ({
  code: 'MEASUREMENT_INCOMPLETE',
  message,
})
const isFile = (p: string) => {
  try {
    if (!statSync(p).isFile()) return false
    accessSync(p, constants.X_OK)
    return true
  } catch {
    return false
  }
}
const dirs = (p: string) => {
  try {
    return readdirSync(p)
  } catch {
    return []
  }
}

const WAYS =
  'Pass --chrome <path> or set CULM_CHROME to a Chrome or Chromium executable, run `npx playwright install chromium`, or install Google Chrome.'

/** A Chromium that `npx playwright install chromium` left on disk, newest first (headless shell before the full build of one revision). */
function playwrightChromes(o: OpenOptions): string[] {
  const env = o.env ?? process.env
  const home = o.home ?? homedir()
  const base =
    env.PLAYWRIGHT_BROWSERS_PATH && env.PLAYWRIGHT_BROWSERS_PATH !== '0'
      ? env.PLAYWRIGHT_BROWSERS_PATH
      : process.platform === 'darwin'
        ? join(home, 'Library', 'Caches', 'ms-playwright')
        : process.platform === 'win32'
          ? join(
              env.LOCALAPPDATA ?? join(home, 'AppData', 'Local'),
              'ms-playwright',
            )
          : join(home, '.cache', 'ms-playwright')
  const win = process.platform === 'win32' ? '.exe' : ''
  const full =
    process.platform === 'darwin'
      ? 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
      : `chrome${win}`
  const found = dirs(base)
    .map(d => /^(chromium_headless_shell|chromium)-(\d+)$/.exec(d))
    .filter((m): m is RegExpExecArray => !!m)
    .sort((a, b) => +b[2]! - +a[2]! || (a[1]! < b[1]! ? 1 : -1))
  return found.flatMap(m =>
    dirs(join(base, m[0])).flatMap(sub =>
      sub.startsWith('chrome-')
        ? [
            join(
              base,
              m[0],
              sub,
              m[1] === 'chromium' ? full : `chrome-headless-shell${win}`,
            ),
          ]
        : [],
    ),
  )
}

/** The system Chrome paths tried, in order. */
export function systemChromes(
  o: OpenOptions,
  platform: string = process.platform,
): string[] {
  if (o.system) return o.system
  const env = o.env ?? process.env
  if (platform === 'darwin')
    return ['/Applications', join(o.home ?? homedir(), 'Applications')].flatMap(
      apps => [
        join(apps, 'Google Chrome.app/Contents/MacOS/Google Chrome'),
        join(apps, 'Chromium.app/Contents/MacOS/Chromium'),
      ],
    )
  // A variable that is not set, or an empty PATH entry, names no folder: joined as it is, it would be a path under the working folder.
  if (platform === 'win32')
    return ['ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA'].flatMap(k =>
      env[k]
        ? [join(env[k], 'Google', 'Chrome', 'Application', 'chrome.exe')]
        : [],
    )
  const path = (env.PATH ?? '').split(delimiter).filter(Boolean)
  return [
    'google-chrome',
    'google-chrome-stable',
    'chromium',
    'chromium-browser',
    'google-chrome-beta',
    'google-chrome-unstable',
  ].flatMap(n => path.map(d => join(d, n)))
}

/** The explicit option, else CULM_CHROME (a missing one is an error, not a reason to look further), else Playwright's Chromium, else the system Chrome. */
function findChrome(o: OpenOptions): { path: string } | { problem: Problem } {
  const env = o.env ?? process.env
  for (const [given, from] of [
    [o.executable, 'The Chrome executable'],
    [env.CULM_CHROME, 'CULM_CHROME'],
  ] as const)
    if (given)
      return isFile(given)
        ? { path: given }
        : {
            problem: incomplete(
              `${from} "${given}" is not an executable file. ${WAYS}`,
            ),
          }
  const path = [...playwrightChromes(o), ...systemChromes(o)].find(isFile)
  return path
    ? { path }
    : {
        problem: incomplete(
          `No Chrome or Chromium was found, so nothing was measured. ${WAYS}`,
        ),
      }
}

/**
 * `addArgs` of a Chrome that opens only pages answered from memory: no host has an address, an IP literal and a proxy included, so what gets past the
 * interception (the first shared worker often does) goes nowhere.
 */
export const SEALED = ['--host-resolver-rules=MAP * ~NOTFOUND']

/** The arguments Chrome is started with. */
export function launchArgs(
  o: OpenOptions,
  path: string,
  profile: string,
): string[] {
  const own = [
    ...(path.includes('headless-shell') ? [] : ['--headless=new']),
    '--remote-debugging-pipe',
    `--user-data-dir=${profile}`,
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
    // Linux draws subpixel (LCD) text on opaque layers and greyscale on composited ones; macOS draws greyscale on both
    '--disable-lcd-text',
    // headless Linux finds no mouse and reports (pointer: none) and (hover: none); macOS always reports a mouse
    '--blink-settings=primaryPointerType=4,availablePointerTypes=4,primaryHoverType=2,availableHoverTypes=2',
    ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
  ].filter(a => !o.dropArgs?.includes(a))
  return [...own, ...(o.addArgs ?? [])]
}

/** Starts Chrome (headless, its own temporary profile, no port: DevTools over a pipe). Never downloads a browser. */
export async function openBrowser(
  o: OpenOptions = {},
): Promise<
  { ok: true; browser: Browser } | { ok: false; problems: Problem[] }
> {
  const found = findChrome(o)
  if ('problem' in found) return { ok: false, problems: [found.problem] }
  const { signal } = o
  // each one woken looks again: with nothing waited for before the count below, no two take one place
  while (signal && !signal.aborted && opened >= MAX_OPEN)
    await new Promise<void>(go => {
      waiting.push(go)
      signal.addEventListener('abort', () => go(), { once: true })
    })
  if (signal?.aborted)
    return { ok: false, problems: [incomplete('The call was cancelled.')] }
  // sync: a signal during a wait would end the process before the `exit` handler below, which removes the folder, is there
  const profile = mkdtempSync(join(tmpdir(), 'culm-chrome-'))
  if (signal) opened++
  const args = launchArgs(o, found.path, profile)
  let child: ChildProcess | undefined
  let gone: Promise<void> = Promise.resolve()
  // the end of what Chrome wrote to standard error: its own reason when it does not start
  let said = ''
  // Chrome leads its own process group (not on Windows), so one kill ends its helper processes with it: one that outlived it would write to the profile after it is removed.
  const own = process.platform !== 'win32'
  const kill = () => {
    try {
      if (!child?.pid || child.exitCode !== null || child.signalCode !== null)
        return
      if (own) process.kill(-child.pid, 'SIGKILL')
      else child.kill('SIGKILL')
    } catch {}
  }
  const onExit = () => {
    kill()
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
    } catch {}
  }
  process.once('exit', onExit)
  signal?.addEventListener('abort', kill)
  const cleanup = async () => {
    kill()
    await gone.catch(() => {})
    await rm(profile, { recursive: true, force: true, maxRetries: 5 }).catch(
      () => {},
    )
    // last: a process that ends meanwhile still removes the profile
    process.off('exit', onExit)
    if (!signal) return
    signal.removeEventListener('abort', kill)
    opened--
    for (const go of waiting.splice(0)) go()
  }
  try {
    child = spawn(found.path, args, {
      stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'],
      detached: own,
    })
    gone = new Promise<void>(r => {
      child!.once('close', () => r())
      child!.once('error', () => r())
    })
    child.on('error', () => {})
    // 'close' waits for every pipe, and Chrome's crashpad handler (its own process group) holds standard error for minutes: a second after Chrome exits, its pipes are closed.
    child.once('exit', () =>
      setTimeout(() => {
        for (const s of child!.stdio) s?.destroy()
      }, 1000).unref(),
    )
    child.stderr?.on('data', d => (said = (said + d).slice(-2000)))
    const cdp = connect(child)
    const v = await cdp.send('Browser.getVersion', {}, undefined, 15000)
    const hub = watch(cdp)
    await cdp.send('Target.setAutoAttach', AUTO)
    let closing: Promise<void> | undefined
    const browser: Browser = {
      version: String(v.product ?? 'Chrome'),
      newPage: () => newPage(cdp, hub, o.initScript),
      close: () =>
        (closing ??= (async () => {
          cdp.send('Browser.close', {}, undefined, 2000).catch(() => {})
          let kill: NodeJS.Timeout | undefined
          await Promise.race([
            gone,
            new Promise<void>(r => (kill = setTimeout(r, 3000).unref())),
          ])
          clearTimeout(kill)
          await cleanup()
        })()),
    }
    return { ok: true, browser }
  } catch (e) {
    await cleanup()
    const why = said.replace(/\s+/g, ' ').trim()
    return {
      ok: false,
      problems: [
        incomplete(
          `Chrome at "${found.path}" did not start: ${e instanceof Error ? e.message : String(e)}${why && `. Chrome wrote: ${why}`}`,
        ),
      ],
    }
  }
}

type Json = any // eslint-disable-line @typescript-eslint/no-explicit-any -- CDP results are read by name
type Cdp = {
  send(
    method: string,
    params?: object,
    session?: string,
    ms?: number,
  ): Promise<Json>
  on(session: string, method: string, fn: (p: Json) => void): void
  off(session: string, method: string, fn: (p: Json) => void): void
  /** Waits for an event; `stop` gives up the wait. */
  once(
    session: string,
    method: string,
    ms: number,
  ): { came: Promise<Json>; stop(): void }
  /** Forgets every listener of a session. */
  drop(session: string): void
  /** Fails what waits for Chrome, now and from now on. */
  end(reason: string): void
}

/** Chrome or a page of it is gone or silent: what was asked could not be done, and that is no fault of the page. */
export class NoAnswer extends Error {}
const CRASHED =
  'the page crashed: its Chrome process ended, most often for lack of memory'

/** The DevTools pipe: JSON messages, each ended by a NUL byte, written to fd 3 and read from fd 4. */
function connect(child: ChildProcess): Cdp {
  const out = child.stdio[3] as NodeJS.WritableStream
  const inn = child.stdio[4] as NodeJS.ReadableStream
  out.on('error', () => {})
  let seq = 0
  /** Why nothing is answered any more. */
  let ended: string | undefined
  const crashed = new Set<string>()
  const calls = new Map<
    number,
    { session?: string; ok(r: Json): void; no(e: Error): void }
  >()
  const listeners = new Map<string, ((p: Json) => void)[]>()
  const key = (s: string, m: string) => `${s}|${m}`
  const end = (reason: string) => {
    if (ended) return
    ended = reason
    for (const c of [...calls.values()]) c.no(new NoAnswer(reason))
  }
  /** What call `id` gets, for at most `ms`. */
  const wait = (
    id: number,
    session: string | undefined,
    ms: number,
    late: string,
  ) =>
    new Promise<Json>((ok, no) => {
      if (ended) return no(new NoAnswer(ended))
      if (session && crashed.has(session)) return no(new NoAnswer(CRASHED))
      const done =
        <T>(settle: (v: T) => void) =>
        (v: T) => {
          clearTimeout(timer)
          calls.delete(id)
          settle(v)
        }
      const call = { session, ok: done(ok), no: done(no) }
      const timer = setTimeout(() => call.no(new NoAnswer(late)), ms)
      calls.set(id, call)
    })
  const got = (text: string) => {
    let m: Json
    try {
      m = JSON.parse(text)
    } catch {
      return
    }
    if (!m || typeof m !== 'object') return
    if (m.method === 'Inspector.targetCrashed') {
      crashed.add(m.sessionId)
      for (const c of [...calls.values()])
        if (c.session === m.sessionId) c.no(new NoAnswer(CRASHED))
    }
    if (m.id !== undefined) {
      const c = calls.get(m.id)
      if (m.error) c?.no(new Error(m.error.message))
      else c?.ok(m.result)
    } else
      for (const f of [
        ...(listeners.get(key(m.sessionId ?? '', m.method)) ?? []),
      ])
        f(m.params)
  }
  // Only each new chunk is scanned for the NUL; a message is joined once, when it ends.
  let parts: Buffer[] = []
  inn.on('data', (chunk: Buffer) => {
    let start = 0
    for (let i = chunk.indexOf(0); i >= 0; i = chunk.indexOf(0, start)) {
      parts.push(chunk.subarray(start, i))
      const text = Buffer.concat(parts).toString('utf8')
      parts = []
      start = i + 1
      got(text)
    }
    if (start < chunk.length) parts.push(chunk.subarray(start))
  })
  child.once('close', () => end('Chrome closed'))
  child.once('error', e => end(e instanceof Error ? e.message : String(e)))
  const on: Cdp['on'] = (s, m, fn) => {
    const k = key(s, m)
    listeners.set(k, [...(listeners.get(k) ?? []), fn])
  }
  const off: Cdp['off'] = (s, m, fn) => {
    const k = key(s, m)
    const rest = (listeners.get(k) ?? []).filter(f => f !== fn)
    if (rest.length) listeners.set(k, rest)
    else listeners.delete(k)
  }
  return {
    on,
    off,
    drop: s => {
      for (const k of [...listeners.keys()])
        if (k.startsWith(`${s}|`)) listeners.delete(k)
    },
    end,
    send(method, params = {}, session, ms = 60000) {
      const id = ++seq
      const late = `${method} did not answer within ${ms} ms`
      const answer = wait(id, session, ms, late)
      if (calls.has(id))
        out.write(
          JSON.stringify({ id, method, params, sessionId: session }) + '\0',
        )
      return answer
    },
    once(s, m, ms) {
      const id = ++seq
      const fire = (p?: Json) => calls.get(id)?.ok(p)
      on(s, m, fire)
      const late = `${m} did not happen within ${ms} ms`
      const came = wait(id, s, ms, late).finally(() => off(s, m, fire))
      return { came, stop: () => fire() }
    },
  }
}

/** What a page answers with, and what it was refused: shared by the page and every target that belongs to it (frames, workers). */
type Owner = {
  fn?: (url: string) => Promise<Answer | undefined>
  blocked: string[]
  hooked: Set<string>
  /** Sessions whose children follow this owner. */
  adopted: Set<string>
}
type Hub = {
  owners: Map<string, Owner>
  /** The session of a top-level page, by target id, once Chrome has attached it. */
  slot(targetId: string): { p: Promise<string>; ok(s: string): void }
  forget(targetId: string): void
  /** Attaches what the session's target starts (frames, workers) to the owner's answer. */
  adopt(owner: Owner, session: string): Promise<void>
  /** The page that answered last: a shared or service worker has no opener to ask. ponytail: pages are measured one at a time. */
  last?: Owner
}
/** Sockets and WebRTC are not requests the interception sees: no page, frame or worker has them. */
const SOCKETS =
  "for (const k of ['RTCPeerConnection','webkitRTCPeerConnection','WebSocket','WebSocketStream','WebTransport','EventSource'])"
const NO_SOCKETS = `${SOCKETS} delete self[k];`
/** In a worker Chrome adds some of them after this has run, and never over a property that is fixed. */
const NO_WORKER_SOCKETS = `${SOCKETS} Object.defineProperty(self, k, { value: undefined, configurable: false });`
const AUTO = { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }

/**
 * Every target Chrome starts is attached before it runs. A page of ours is handed to newPage; a window a page opened is closed and listed; a frame in another
 * process, a worker, a shared worker or a service worker gets the same Fetch answer as the page it belongs to before its first request.
 */
function watch(cdp: Cdp): Hub {
  const slots = new Map<string, { p: Promise<string>; ok(s: string): void }>()
  const hub: Hub = {
    owners: new Map(),
    async adopt(owner, session) {
      owner.adopted.add(session)
      cdp.on(session, 'Target.attachedToTarget', ev => void attached(ev, owner))
      await cdp.send('Target.setAutoAttach', AUTO, session)
    },
    forget: id => void slots.delete(id),
    slot(id) {
      let d = slots.get(id)
      if (!d) {
        let ok!: (s: string) => void
        d = { p: new Promise<string>(r => (ok = r)), ok: s => ok(s) }
        slots.set(id, d)
      }
      return d
    },
  }
  // Whatever happens, an attached target is resumed (or closed): a failed setup must not leave it paused.
  const attached = async (ev: Json, parent?: Owner) => {
    const { sessionId, targetInfo: t, waitingForDebugger } = ev
    const resume = () =>
      waitingForDebugger
        ? cdp
            .send('Runtime.runIfWaitingForDebugger', {}, sessionId)
            .catch(() => {})
        : Promise.resolve()
    const close = () =>
      cdp.send('Target.closeTarget', { targetId: t.targetId }).catch(() => {})
    const mine = !parent && t.type === 'page' && !t.openerId
    if (mine) return hub.slot(t.targetId).ok(sessionId) // newPage sets it up and resumes it
    // A target runs only once its requests are covered: by a Fetch hook of its own, or by its frame's (a dedicated worker, a worklet). Else it is closed.
    let covered = false
    try {
      if (!parent && t.type === 'page') {
        // A window the page opened: its requests fail and are listed, it runs just long enough that its opener is not left waiting, then it goes.
        const opener = hub.owners.get(t.openerId) ?? hub.last
        opener?.blocked.push(t.url || 'a window opened by the page')
        const popup: Owner = {
          blocked: opener?.blocked ?? [],
          hooked: new Set(),
          adopted: new Set(),
        }
        await hook(cdp, popup, sessionId)
        await resume()
        covered = true
        return
      }
      const owner = parent ?? hub.last
      if (!owner) return
      if (t.type === 'worker' || t.type === 'worklet') {
        covered = true
        await hub.adopt(owner, sessionId).catch(() => {})
      } else {
        if (t.type === 'shared_worker') listMissed(cdp, owner, sessionId)
        await hook(cdp, owner, sessionId)
        await hub.adopt(owner, sessionId)
        covered = true
      }
      if (t.type === 'iframe') {
        await cdp.send('Page.enable', {}, sessionId)
        await cdp.send(
          'Page.addScriptToEvaluateOnNewDocument',
          { source: NO_SOCKETS },
          sessionId,
        )
      } else
        // not waited for: a service worker answers only once it runs, and takes this first, as it was sent first
        cdp
          .send(
            'Runtime.evaluate',
            { expression: NO_WORKER_SOCKETS },
            sessionId,
          )
          .catch(() => {})
      await resume()
    } catch {
      // a target that went away, or one that could not be covered
    } finally {
      if (!covered || (!parent && t.type === 'page')) {
        cdp.drop(sessionId)
        await close()
      }
    }
  }
  cdp.on('', 'Target.attachedToTarget', ev => void attached(ev))
  return hub
}

/** Lists what a shared worker asked for past its hook, and only that: the hook ends its own refusals as blocked by the client. */
function listMissed(cdp: Cdp, owner: Owner, session: string) {
  const urls = new Map<string, string>()
  cdp.on(session, 'Network.requestWillBeSent', ({ requestId, request }: Json) =>
    urls.set(requestId, request.url),
  )
  cdp.on(
    session,
    'Network.loadingFailed',
    async ({ requestId, errorText, canceled }: Json) => {
      const url = urls.get(requestId)
      if (
        !url ||
        canceled ||
        errorText.startsWith('net::ERR_BLOCKED_BY_CLIENT')
      )
        return
      // an address the page answers is no request to the outside
      const answer = await owner.fn?.(url).catch(() => undefined)
      if (!answer) owner.blocked.push(url)
    },
  )
  // not waited for: it is sent before the worker is let run
  cdp.send('Network.enable', {}, session).catch(() => {})
}

/** Fetch on a session, answered by the owner's current answer (set again by a second `answer`); a request with no answer fails and is listed. */
async function hook(cdp: Cdp, owner: Owner, session: string) {
  if (owner.hooked.has(session)) return
  owner.hooked.add(session)
  cdp.on(
    session,
    'Fetch.requestPaused',
    async ({ requestId, request }: Json) => {
      const s = (method: string, params: object) =>
        cdp.send(method, params, session)
      try {
        if (/^(data|about|blob):/.test(request.url))
          return void (await s('Fetch.continueRequest', { requestId }))
        let r = await owner.fn?.(request.url)
        // Full Chrome requests a favicon even when the document declares none.
        // The virtual measurement host supplies an empty default locally.
        if (
          request.url === 'https://site.culm.invalid/favicon.ico' &&
          (!r || r.status === 404)
        )
          r = { status: 204, type: 'image/x-icon', body: '' }
        if (!r) {
          owner.blocked.push(request.url)
          return void (await s('Fetch.failRequest', {
            requestId,
            errorReason: 'BlockedByClient',
          }))
        }
        const policies = [
          ...(!r.bare && /^(?:text\/html|image\/svg\+xml)/i.test(r.type)
            ? [scriptPolicy(Buffer.from(r.body).toString('utf8'))]
            : []),
          ...(r.policy ? [r.policy] : []),
        ]
        await s('Fetch.fulfillRequest', {
          requestId,
          responseCode: r.status ?? 200,
          responseHeaders: [
            { name: 'Content-Type', value: r.type },
            { name: 'Access-Control-Allow-Origin', value: '*' },
            ...(policies.length
              ? [
                  {
                    name: 'Content-Security-Policy',
                    value: policies.join(', '),
                  },
                ]
              : []),
          ],
          body: Buffer.from(r.body).toString('base64'),
        })
      } catch {
        await s('Fetch.failRequest', {
          requestId,
          errorReason: 'Failed',
        }).catch(() => {})
      }
    },
  )
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, session)
}

async function newPage(cdp: Cdp, hub: Hub, initScript?: string): Promise<Page> {
  // sent once and waited for long: a loaded machine is slow to answer, and one that never does would be waited for again at every page
  const make = (at?: object) =>
    cdp
      .send(
        'Target.createTarget',
        { url: 'about:blank', ...at },
        undefined,
        120000,
      )
      .catch(e => {
        if (e instanceof NoAnswer) cdp.end('Chrome stopped answering')
        throw e
      })
  // the headless shell on Linux has the mouse at 0,0, so a window there has the page's first block hovered; other Chromes have no mouse and refuse a place
  const { targetId } = await make({ left: 50, top: 50 }).catch(e => {
    if (e instanceof NoAnswer) throw e
    return make()
  })
  let timer: NodeJS.Timeout | undefined
  const sessionId = await Promise.race([
    hub.slot(targetId).p,
    new Promise<never>((_, no) => {
      timer = setTimeout(
        () => no(new Error('Chrome did not attach the new page')),
        15000,
      )
    }),
  ]).finally(() => {
    clearTimeout(timer)
    hub.forget(targetId)
  })
  const s = (method: string, params?: object, ms?: number) =>
    cdp.send(method, params, sessionId, ms)
  const owner: Owner = { blocked: [], hooked: new Set(), adopted: new Set() }
  hub.owners.set(targetId, owner)
  hub.last = owner
  const errors: string[] = []
  // the left button is down (`pointer`)
  let held = false
  let scheme: 'light' | 'dark' | undefined,
    reduce = true,
    forced = false,
    print = false
  const media = () =>
    s('Emulation.setEmulatedMedia', {
      media: print ? 'print' : '',
      features: [
        ...(scheme ? [{ name: 'prefers-color-scheme', value: scheme }] : []),
        {
          name: 'prefers-reduced-motion',
          value: reduce ? 'reduce' : 'no-preference',
        },
        ...(forced ? [{ name: 'forced-colors', value: 'active' }] : []),
      ],
    })
  let guard: { identifier: string }
  const text = (a: Json) =>
    a?.value !== undefined ? String(a.value) : String(a?.description ?? a?.type)
  try {
    await s('Page.enable')
    await s('Log.enable')
    cdp.on(sessionId, 'Runtime.consoleAPICalled', ({ type, args }: Json) => {
      if (type === 'error') errors.push(args.map(text).join(' '))
    })
    cdp.on(
      sessionId,
      'Runtime.exceptionThrown',
      ({ exceptionDetails: e }: Json) =>
        void errors.push(String(e.exception?.description ?? e.text)),
    )
    cdp.on(sessionId, 'Log.entryAdded', ({ entry }: Json) => {
      if (
        entry.source === 'security' &&
        String(entry.text).includes('allow-popups')
      ) {
        owner.blocked.push('a window opened by the page')
        return
      }
      if (entry.level === 'error')
        errors.push(`${entry.text}${entry.url ? ` ${entry.url}` : ''}`)
    })
    // A window the page opens is not made; the address is listed.
    await s('Runtime.enable')
    await s('Runtime.addBinding', { name: 'culmBlocked' })
    cdp.on(sessionId, 'Runtime.bindingCalled', ({ name, payload }: Json) => {
      if (name === 'culmBlocked') owner.blocked.push(String(payload))
    })
    guard = await s('Page.addScriptToEvaluateOnNewDocument', {
      source:
        NO_SOCKETS +
        'window.open = u => { window.culmBlocked(String(u)); return null }',
    })
    if (initScript)
      await s('Page.addScriptToEvaluateOnNewDocument', { source: initScript })
    await hub.adopt(owner, sessionId)
    await s('Runtime.runIfWaitingForDebugger')
  } catch (e) {
    for (const h of [...owner.hooked, ...owner.adopted]) cdp.drop(h)
    cdp.drop(sessionId)
    hub.owners.delete(targetId)
    if (hub.last === owner) hub.last = undefined
    await s('Runtime.runIfWaitingForDebugger').catch(() => {})
    await cdp.send('Target.closeTarget', { targetId }).catch(() => {})
    throw e
  }
  return {
    blocked: owner.blocked,
    errors,
    setScripts: on =>
      s('Emulation.setScriptExecutionDisabled', { value: !on }).then(() => {}),
    unblock: () =>
      s('Page.removeScriptToEvaluateOnNewDocument', {
        identifier: guard.identifier,
      }).then(() => {}),
    setViewport: (width, height, deviceScaleFactor = 1) =>
      s('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor,
        mobile: false,
      }),
    setScheme: async value => {
      scheme = value
      await media()
      // a site fixed to one scheme that has a scheme button shows the other when the visitor presses it, so the class follows (an auto site follows the media),
      // and a button that names a scheme is pressed when it names this one, as the tools script's paint leaves it; a toggle names none
      await s('Runtime.evaluate', {
        expression: `((v,s=document.querySelector('.s-site'),b=document.querySelectorAll('[data-s-on*=":scheme:"]'))=>{if(s&&!/s-scheme-auto/.test(s.className)&&b.length){s.className=s.className.replace(/s-scheme-\\w+/,'s-scheme-'+v);document.documentElement.style.colorScheme=v;b.forEach(e=>e.getAttribute('data-s-on').split(' ').forEach(t=>{const[,k,a]=t.split(':');if(k=='scheme'&&a!='toggle')e.setAttribute('aria-pressed',''+(a==v))}))}})(${JSON.stringify(value)})`,
      })
    },
    setReducedMotion: value => {
      reduce = value
      return media()
    },
    setForcedColors: value => {
      forced = value
      return media()
    },
    setPrint: value => {
      print = value
      return media()
    },
    setTouch: enabled => s('Emulation.setTouchEmulationEnabled', { enabled }),
    async names(role) {
      const { nodes } = await s('Accessibility.getFullAXTree')
      return nodes
        .filter((n: Json) => !n.ignored && n.role?.value === role)
        .map((n: Json) =>
          typeof n.name?.value === 'string' ? n.name.value : '',
        )
    },
    async tab() {
      await s('Page.bringToFront')
      const key = { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }
      await s('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key })
      await s('Input.dispatchKeyEvent', { type: 'keyUp', ...key })
    },
    key(key, down) {
      // Escape and the movement keys make no text, so they go as a raw key down
      const text = key === 'Enter' ? '\r' : key === ' ' ? ' ' : undefined
      return s('Input.dispatchKeyEvent', {
        type: down ? (text === undefined ? 'rawKeyDown' : 'keyDown') : 'keyUp',
        ...(down && text !== undefined && { text }),
        key,
        code: key === ' ' ? 'Space' : key,
        windowsVirtualKeyCode: KEY_CODES[key],
      })
    },
    async pointer(x, y, click) {
      await s('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x,
        y,
        ...(held && { button: 'left', buttons: 1 }),
      })
      if (!click) return
      const at = { x, y, button: 'left', clickCount: 1 }
      held = click === 'down'
      if (click !== 'up')
        await s('Input.dispatchMouseEvent', { type: 'mousePressed', ...at })
      if (click !== 'down')
        await s('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at })
    },
    wheel: (x, y, by) =>
      s('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x,
        y,
        deltaX: 0,
        deltaY: by,
      }),
    async answer(fn) {
      owner.fn = fn
      hub.last = owner
      await hook(cdp, owner, sessionId)
    },
    async goto(url, timeoutMs) {
      const load = cdp.once(sessionId, 'Page.loadEventFired', timeoutMs)
      load.came.catch(() => {})
      try {
        const nav = await s('Page.navigate', { url }, timeoutMs)
        if (nav.errorText) return { ok: false, problem: String(nav.errorText) }
        await load.came
        return { ok: true }
      } catch (e) {
        return {
          ok: false,
          problem: e instanceof Error ? e.message : String(e),
        }
      } finally {
        load.stop()
      }
    },
    async evaluate<T>(
      expression: string,
      options?: { userGesture?: boolean; timeout?: number },
    ) {
      const ms = options?.timeout
      const r = await s(
        'Runtime.evaluate',
        {
          expression,
          returnByValue: true,
          awaitPromise: true,
          userGesture: options?.userGesture ?? false,
          ...(ms !== undefined ? { timeout: ms } : {}),
        },
        // a second more, so Chrome's own answer (the script terminated, or the page's rejection) comes first
        ms === undefined ? undefined : ms + 1000,
      )
      if (r.exceptionDetails)
        throw new Error(
          String(
            r.exceptionDetails.exception?.description ??
              r.exceptionDetails.text,
          ),
        )
      return r.result.value as T
    },
    async screenshot(clip) {
      const r = await s('Page.captureScreenshot', {
        format: 'png',
        ...(clip
          ? {
              clip: {
                x: clip.x,
                y: clip.y,
                width: clip.w,
                height: clip.h,
                scale: 1,
              },
              captureBeyondViewport: true,
            }
          : {}),
      })
      return Buffer.from(r.data, 'base64')
    },
    async capture(options = {}) {
      const format = options.format === 'webp' ? 'webp' : 'png'
      const scale = options.scale ?? 1
      const clip = options.clip
      if (options.transparent)
        await s('Emulation.setDefaultBackgroundColorOverride', {
          color: { r: 0, g: 0, b: 0, a: 0 },
        })
      try {
        const r = await s('Page.captureScreenshot', {
          format,
          ...(format === 'webp' ? { quality: 92 } : {}),
          ...(clip
            ? {
                clip: {
                  x: clip.x,
                  y: clip.y,
                  width: clip.w,
                  height: clip.h,
                  scale,
                },
                captureBeyondViewport: true,
              }
            : scale !== 1
              ? {
                  clip: {
                    x: 0,
                    y: 0,
                    width: await s('Runtime.evaluate', {
                      expression: 'window.innerWidth',
                      returnByValue: true,
                    }).then(v => Number(v.result?.value) || 1280),
                    height: await s('Runtime.evaluate', {
                      expression: 'window.innerHeight',
                      returnByValue: true,
                    }).then(v => Number(v.result?.value) || 720),
                    scale,
                  },
                  captureBeyondViewport: true,
                }
              : {}),
        })
        return Buffer.from(r.data, 'base64')
      } finally {
        if (options.transparent)
          await s('Emulation.setDefaultBackgroundColorOverride', {}).catch(
            () => {},
          )
      }
    },
    async close() {
      for (const h of [...owner.hooked, ...owner.adopted]) cdp.drop(h)
      cdp.drop(sessionId)
      hub.owners.delete(targetId)
      if (hub.last === owner) hub.last = undefined
      await cdp
        .send('Target.closeTarget', { targetId }, undefined, 5000)
        .catch(() => {})
    },
  }
}

const onlyIntegrity = (text: string) => {
  try {
    return Object.keys(JSON.parse(text)).join() === 'integrity'
  } catch {
    return false
  }
}
/**
 * Speculation rules (prefetch, prerender) are loaded by the browser itself, where no interception reaches, and `'unsafe-inline'` allows them. So the page may run
 * only its own inline scripts, named by hash, plus files of its own origin and workers from blob: URLs. A hash is checked against text only, so only a script that runs
 * as JavaScript is hashed, and never one whose text is JSON: Chrome reads rules as strict JSON, so no rules text, written or copied later, matches a hash.
 * The one exception is an import map that holds only `integrity`, which as rules asks for nothing: from Chrome 159 an island's file is refused without it.
 */
function scriptPolicy(html: string): string {
  const hashes = [...html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
    .filter(([, attrs = '', text]) => {
      const t = /(?:^|\s)type\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*))/i.exec(
        attrs,
      )
      const type = (t ? (t[1] ?? t[2] ?? t[3]!) : '').trim()
      if (/^importmap$/i.test(type)) return onlyIntegrity(text!)
      if (!JS_TYPE.test(type)) return false
      try {
        JSON.parse(text!)
        return false
      } catch {
        return true
      }
    })
    .map(([, , text]) => {
      const lf = text!.replace(/\r\n?/g, '\n')
      return `'sha256-${createHash('sha256').update(lf).digest('base64')}'`
    })
  // Apply before the document runs. An intercepted document may use its own
  // scripts, forms and workers, but cannot open an unmeasured browsing context.
  return `sandbox allow-scripts allow-same-origin allow-forms; script-src 'self' blob: ${[...new Set(hashes)].join(' ')}`
}

/** The type values a browser runs as classic or module JavaScript (HTML, "JavaScript MIME type essence match"). */
const JS_TYPE =
  /^(module|(text|application)\/(x-)?(javascript|ecmascript)|text\/javascript1\.[0-5]|text\/(jscript|livescript))?$/i
