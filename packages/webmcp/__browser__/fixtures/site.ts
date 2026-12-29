/** The sample application with the WebMCP plugin, built, served under its own policy and opened in Chromium with the API on. */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join } from 'node:path'
import type { TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { edit } from '../../../tools/__tests__/cuj/kit.ts'
import { startBackend } from '../../../tools/__browser__/fixtures/backend.ts'
import { sampleApp } from '../../../tools/__browser__/fixtures/sample-app.ts'
import { buildSite } from '../../../tools/src/build/bundle.ts'
import { openProject } from '../../../tools/src/folder/project.ts'
import { openBrowser, type Page } from '../../../tools/src/measure/browser.ts'
import { MIME } from '../../../tools/src/shared.ts'

const plugins = [
  {
    name: '@culmjs/webmcp',
    entry: fileURLToPath(new URL('../../src/index.ts', import.meta.url)),
  },
]

export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

export async function serveSite(
  t: TestContext,
  options: {
    prepare?(dir: string): Promise<void>
    delay?: Record<string, number>
    /** Changes a page after the build has accepted it: what a build rule refuses, to see what the browser would do. */
    patch?(html: string): string
  } = {},
) {
  const backend = await startBackend({ delay: options.delay })
  t.after(() => backend.close())
  const dir = await sampleApp(t, { tools: true, plugins })
  await edit(dir, 'site.json', ['backends', 0, 'url'], backend.url)
  await edit(dir, 'culm.json', ['host'], 'netlify')
  await options.prepare?.(dir)
  const built = await buildSite(await openProject(dir))
  assert.ok(built.ok, JSON.stringify(!built.ok && built.problems))
  const header = /Content-Security-Policy: (.+)\n/.exec(
    await readFile(join(built.out, '_headers'), 'utf8'),
  )![1]!
  /** POSTs to the site itself: what a static form sends. */
  const posts: { path: string; body: string }[] = []
  const server = createServer(async (req, res) => {
    let path = new URL(req.url!, 'http://x').pathname
    if (req.method === 'POST') {
      let body = ''
      req.on('data', c => (body += c))
      // 204: the document stays, so the call's result can be read
      return void req.on('end', () => {
        posts.push({ path, body })
        res.writeHead(204).end()
      })
    }
    // the menu links to `/items`, with no slash, as a host serves it
    if (!extname(path)) path = path.replace(/\/?$/, '/index.html')
    // Chrome 158 asks for the icon at a varying time: a 404 console line would race the backend's 401 lines
    if (path === '/favicon.ico') return void res.writeHead(204).end()
    if (path.includes('..')) return void res.writeHead(404).end()
    try {
      let body: Buffer | string = await readFile(join(built.out, path.slice(1)))
      if (options.patch && extname(path) === '.html')
        body = options.patch(body.toString())
      res
        .setHeader('content-type', MIME[extname(path)] ?? 'text/html')
        .setHeader('content-security-policy', header)
        .end(body)
    } catch {
      res.writeHead(404).end()
    }
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  t.after(
    () =>
      new Promise<void>(r => {
        server.closeAllConnections()
        server.close(() => r())
      }),
  )
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return { origin, backend, posts }
}

/** Polls until `ok` is truthy. */
export async function until(ok: () => unknown, what: string): Promise<void> {
  for (let n = 0; n < 150; n++) {
    if (await ok()) return
    await sleep(20)
  }
  assert.fail(what)
}

/** Waits for the page's load and a moment more, for its deferred scripts. */
export async function loaded(p: Page) {
  await until(
    () => p.evaluate<boolean>(`document.readyState === 'complete'`),
    'the page did not load',
  )
  await sleep(300)
}

/** Chrome 158 needs both features for `document.modelContext`; 156 needs only the first. */
export const WEBMCP_FLAGS = ['--enable-features=WebMCPTesting,WebMCP']

export const chromium = (initScript?: string) =>
  openBrowser({ addArgs: [...WEBMCP_FLAGS], initScript })

/** A new browser on `url` at 1280 wide, with no request answered by the driver. */
/** `before` runs in each document ahead of the page's own scripts. */
export async function openPage(
  t: TestContext,
  url: string,
  before?: string,
): Promise<Page> {
  const b = await chromium(before)
  assert.ok(b.ok, JSON.stringify(b))
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  await p.unblock()
  await p.setViewport(1280, 900)
  await go(p, url)
  return p
}

export async function go(p: Page, url: string) {
  assert.ok((await p.goto(url, 10000)).ok)
  await loaded(p)
}

export const names = (p: Page) =>
  p.evaluate<string[]>(
    `document.modelContext.getTools().then(all => all.map(t => t.name))`,
  )

/** The expression that calls a tool: it resolves to what `executeTool` does, a JSON string. */
export const calling = (name: string, input: unknown) =>
  `document.modelContext.getTools().then(all => document.modelContext.executeTool(all.find(t => t.name === ${JSON.stringify(name)}), ${JSON.stringify(input)}))`

export const parse = (s: string): unknown =>
  s === 'undefined' ? undefined : JSON.parse(s)

export const call = async (p: Page, name: string, input: unknown = {}) =>
  parse(await p.evaluate<string>(calling(name, input)))

/** The visitor signs in on `/`; resolves once the key is stored. */
export async function signIn(p: Page, origin: string) {
  await go(p, origin + '/')
  await p.evaluate(
    `{const f = document.querySelector('[data-key=pw]'); f.value = 'ok'; f.form.requestSubmit()}`,
  )
  await until(
    () =>
      p.evaluate<boolean>(
        `document.documentElement.getAttribute('data-v-token') === 'set'`,
      ),
    'sign in did not store the key',
  )
}

/** Every element's tag and attributes, every field's value, and which popovers and `details` are open. */
export const snapshot = (p: Page) =>
  p.evaluate<unknown[]>(`[...document.querySelectorAll('*')].map(e => [
    e.tagName,
    [...e.attributes].map(a => a.name + '=' + a.value).sort(),
    'value' in e ? e.value : null,
    e.matches(':popover-open') || (e.tagName === 'DETAILS' && e.open),
  ])`)
