// A surface in a page of a Culm site: a folder with `"module": "@culmjs/surface/page"`, built, and served under its own policy.
import assert from 'node:assert/strict'
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { copyFixture } from '../../tools/__tests__/fixtures.ts'
import { serve } from '../../tools/__tests__/mcp/serve.ts'
import { buildSite } from '../../tools/src/build/bundle.ts'
import { openProject } from '../../tools/src/folder/project.ts'
import { openBrowser, type Page } from '../../tools/src/measure/browser.ts'
import { MIME } from '../../tools/src/shared.ts'
import { answerPage, type Patch } from '../src/index.ts'
import { make, text } from '../__tests__/kit.ts'

const listen = async (t: TestContext, server: Server) => {
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  t.after(
    () =>
      new Promise<void>(r => {
        server.close(() => r())
        server.closeAllConnections()
      }),
  )
  return (server.address() as AddressInfo).port
}
const newAnswer = () => {
  let n = 0
  return answerPage({
    open: ({ settings, layout }) => {
      const s = make({ id: undefined })
      s.setLayout(layout)
      const r = s.apply([
        text('q', `Lesson ${String(settings.lesson)}`),
        {
          op: 'add',
          parent: 'homeroot',
          index: 1,
          node: button('b', 'Next', {
            action: { name: 'next', description: 'Next question' },
          }) as never,
        },
        {
          op: 'add',
          parent: 'homeroot',
          index: 2,
          node: button('l', 'Home', { link: { page: '/' } }) as never,
        },
      ])
      assert.ok(r.ok, JSON.stringify(r))
      return s
    },
    onEvent: (s, e) => {
      assert.equal(e.kind, 'press')
      const r = s.apply([
        {
          op: 'setProps',
          id: 'q',
          props: { runs: [{ text: `Question ${++n}` }] },
        },
      ])
      assert.ok(r.ok, JSON.stringify(r))
    },
  })
}
const button = (
  id: string,
  label: string,
  { link, ...more }: { link?: object; action?: object },
) => ({ id, kind: 'button', props: { label, link }, ...more })
type Body = { layout: string; v?: number; surface?: string; event?: unknown }

async function start(t: TestContext, islands = 1) {
  const api = {
    answer: newAnswer() as (body: unknown) => Promise<Patch[]>,
    status: 200,
    bodies: [] as Body[],
    hold: undefined as Promise<void> | undefined,
  }
  const port = await listen(
    t,
    createServer((req, res) => {
      res.setHeader('access-control-allow-origin', '*')
      res.setHeader('access-control-allow-headers', 'content-type')
      if (req.method === 'OPTIONS') return void res.writeHead(204).end()
      let raw = ''
      req.on('data', c => (raw += String(c)))
      req.on('end', () => {
        void (async () => {
          const body = JSON.parse(raw) as Body
          api.bodies.push(body)
          await api.hold
          if (api.status !== 200) return void res.writeHead(api.status).end()
          res
            .setHeader('content-type', 'application/json')
            .end(JSON.stringify(await api.answer(body)))
        })()
      })
    }),
  )
  const dir = await copyFixture('site-basic')
  await mkdir(join(dir, 'islands'))
  await mkdir(join(dir, 'node_modules/@culmjs'), { recursive: true })
  await symlink(
    join(import.meta.dirname, '..'),
    join(dir, 'node_modules/@culmjs/surface'),
  )
  const names = ['practice', 'progress'].slice(0, islands)
  for (const name of names)
    await writeFile(
      join(dir, `islands/${name}.json`),
      JSON.stringify({
        module: '@culmjs/surface/page',
        sources: ['practice'],
        size: { h: 200 },
        load: 'now',
        settings: [
          { key: 'lesson', label: 'Lesson', type: 'text' },
          { key: 'failed', label: 'Words when it fails', type: 'text' },
        ],
      }),
    )
  const edit = async (file: string, f: (s: string) => string) =>
    writeFile(join(dir, file), f(await readFile(join(dir, file), 'utf8')))
  await edit('culm.json', s => s.replace('"out"', '"host": "netlify", "out"'))
  await edit('site.json', s =>
    s.replace(
      '"pages"',
      `"backends": [{ "name": "api", "url": "http://localhost:${port}" }],
      "liveSources": [{ "name": "practice", "backend": "api", "path": "/practice", "method": "POST" }], "pages"`,
    ),
  )
  await edit('pages/about.json', s =>
    s.replace(
      '"children": [',
      `"children": [${names
        .map(
          name => `{ "id": "${name}", "kind": "island", "name": "Practice", "props": { "island": "${name}", "settings": { "lesson": "fractions" } },
        "children": [{ "id": "${name}f", "kind": "text", "name": "Fallback", "props": { "level": "p", "runs": [{ "text": "Practice needs scripts." }] } }] },`,
        )
        .join('')}`,
    ),
  )
  const project = await openProject(dir)
  assert.deepEqual(project.loaded.problems, [])
  const built = await buildSite(project)
  assert.ok(built.ok, JSON.stringify(built))
  const header = /Content-Security-Policy: (.+)\n/.exec(
    await readFile(join(built.out, '_headers'), 'utf8'),
  )![1]!
  let loads = 0
  const site = await listen(
    t,
    createServer((req, res) => {
      let path = new URL(req.url!, 'http://x').pathname
      if (path === '/favicon.ico') return void res.writeHead(204).end()
      if (!extname(path)) path = path.replace(/\/?$/, '/index.html')
      if (path === '/about/index.html') loads++
      readFile(join(built.out, path)).then(
        body =>
          res
            .setHeader('content-type', MIME[extname(path)] ?? 'text/html')
            .setHeader('content-security-policy', header)
            .end(body),
        () => res.writeHead(404).end(),
      )
    }),
  )
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  await p.unblock()
  await p.setViewport(1280, 900)
  const go = async () =>
    assert.ok((await p.goto(`http://127.0.0.1:${site}/about/`, 10000)).ok)
  return { api, p, go, built, dir, loads: () => loads }
}
async function until(p: Page, expression: string) {
  for (let n = 0; n < 250; n++) {
    if (await p.evaluate<boolean>(`!!(${expression})`)) return
    await new Promise(r => setTimeout(r, 20))
  }
  assert.fail(`${expression}: ${JSON.stringify(p.errors)}`)
}
const ROOT = `document.querySelector('[data-i=practice] > div')?.shadowRoot`
const words = (t: string) =>
  `${ROOT}?.querySelector('[data-id=q]')?.textContent === '${t}'`
const click = `${ROOT}.querySelector('[data-id=b]').click()`
const line = `document.querySelector('[data-i=practice] > [role=status]').textContent`

test('a surface in a page: the fallback until the first answer, then each event answered, the width and the scheme of the page followed', async t => {
  const { api, p, go, built } = await start(t)
  let release = () => {}
  api.hold = new Promise(r => (release = r))
  await go()
  await until(p, `document.querySelector('[data-i=practice]')`)
  assert.equal(
    await p.evaluate(
      `document.querySelector('[data-id=practicef]')?.checkVisibility() ?? document.querySelector('[data-i=practice]').textContent.trim() === 'Practice needs scripts.'`,
    ),
    true,
  )
  release()
  api.hold = undefined
  await until(p, words('Lesson fractions'))
  assert.ok(
    !(
      await p.evaluate<string>(
        `document.querySelector('[data-i=practice]').textContent`,
      )
    ).includes('needs scripts'),
  )
  await p.evaluate(click)
  await until(p, words('Question 1'))
  const sent = api.bodies.at(-1)!
  assert.equal(sent.layout, 'desktop')
  assert.equal(typeof sent.surface, 'string')
  assert.equal((sent.event as { v: number }).v, sent.v)

  const scheme = `${ROOT}.querySelector('.s-site').className.match(/s-scheme-\\w+/)[0]`
  assert.equal(await p.evaluate(scheme), 's-scheme-auto')
  await p.evaluate(
    `(s => { s.className = s.className.replace(/s-scheme-\\w+/, 's-scheme-dark') })(document.querySelector('.s-site'))`,
  )
  await until(p, `${scheme} === 's-scheme-dark'`)

  await p.setViewport(400, 900)
  for (let n = 0; n < 100 && api.bodies.at(-1)!.layout !== 'phone'; n++)
    await new Promise(r => setTimeout(r, 20))
  assert.equal(api.bodies.at(-1)!.layout, 'phone')

  // a restart: the page takes the new surface, and the event about the old one is dropped
  api.answer = newAnswer()
  await p.evaluate(click)
  await until(p, words('Lesson fractions'))
  // a link is a click of the page
  await p.evaluate(`${ROOT}.querySelector('[data-id=l]').click()`)
  await until(p, `location.pathname === '/'`)
  assert.deepEqual(p.errors, [])
  assert.ok(
    built.files.some(f => /^_culm\/islands\/surface\.\w{8}\.js$/.test(f)),
  )
})

test('a server that does not answer: the fallback at first, later a line that says so, and the next answer draws again', async t => {
  const { api, p, go } = await start(t)
  api.status = 500
  await go()
  for (let n = 0; n < 100 && !api.bodies.length; n++)
    await new Promise(r => setTimeout(r, 20))
  await new Promise(r => setTimeout(r, 200))
  assert.equal(
    await p.evaluate(
      `document.querySelector('[data-i=practice]').textContent.trim()`,
    ),
    'Practice needs scripts.',
  )
  api.status = 200
  await go()
  await until(p, words('Lesson fractions'))
  api.status = 500
  await p.evaluate(click)
  await until(
    p,
    `${line}.startsWith('This part of the page could not reach the server')`,
  )
  api.status = 200
  await p.evaluate(click)
  await until(p, words('Question 1'))
  assert.equal(await p.evaluate(line), '')
  assert.equal(api.bodies.at(-1)!.v, 0)
})

test('an answer this module cannot draw loads the page again, once', async t => {
  const { api, p, go, loads } = await start(t)
  await go()
  await until(p, words('Lesson fractions'))
  const answer = api.answer
  // what a later server may send: an element this mount does not know
  api.answer = async body =>
    (await answer(body)).map(x => ({
      ...x,
      nodes: { ...x.nodes, q: { tag: 'later', attrs: {}, content: [] } },
      newer: undefined,
    }))
  await p.evaluate(click)
  for (let n = 0; n < 200 && loads() < 2; n++)
    await new Promise(r => setTimeout(r, 20))
  assert.equal(loads(), 2)
  // the new page gets no better answer: it keeps its fallback and does not load again
  await until(
    p,
    `document.querySelector('[data-i=practice]')?.textContent.trim() === 'Practice needs scripts.'`,
  )
  await new Promise(r => setTimeout(r, 400))
  assert.equal(loads(), 2)
})

test('two surfaces of a page share one file of the module', async t => {
  const { p, go, built } = await start(t, 2)
  assert.equal(
    built.files.filter(f => f.startsWith('_culm/islands/')).length,
    1,
  )
  await go()
  await until(p, words('Lesson fractions'))
  await until(p, words('Lesson fractions').replace('=practice', '=progress'))
  assert.deepEqual(p.errors, [])
})

test('the measure tool names the bytes of the surface script', async t => {
  const { dir, built } = await start(t)
  const { call } = await serve(dir)
  const { json } = await call('measure', { widths: [1280] })
  assert.equal(built.surface?.pages.length, 1)
  assert.deepEqual((json as { surface?: unknown }).surface, built.surface)
  const home = await call('measure', { widths: [1280], pages: ['home'] })
  assert.ok(!('surface' in (home.json as object)))
})
