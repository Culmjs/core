// A surface in a page of a Culm site: a folder with `"module": "@culmjs/surface/page"`, built, and served under its own policy.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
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
import {
  leave,
  until as when,
  untilPage as until,
} from '../../tools/__browser__/fixtures/until.ts'
import { MIME } from '../../tools/src/shared.ts'
import { answerPage, type Patch } from '../src/index.ts'
import { heldForm, make, text } from '../__tests__/kit.ts'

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

/** `home`: the island on the home page too. `kept`: it stays over a change of page, which `site` turns on. `key`: the page has a sign-in key for the server. */
async function start(
  t: TestContext,
  islands = 1,
  { home = false, kept = false, key = false, tools = '' } = {},
) {
  const api = {
    answer: newAnswer() as (body: unknown) => Promise<Patch[]>,
    status: 200,
    bodies: [] as Body[],
    /** The sign-in key each request came with. */
    keys: [] as (string | undefined)[],
    hold: undefined as Promise<void> | undefined,
  }
  const port = await listen(
    t,
    createServer((req, res) => {
      res.setHeader('access-control-allow-origin', '*')
      res.setHeader(
        'access-control-allow-headers',
        'content-type, authorization',
      )
      if (req.method === 'OPTIONS') return void res.writeHead(204).end()
      let raw = ''
      req.on('data', c => (raw += String(c)))
      req.on('end', () => {
        void (async () => {
          const body = JSON.parse(raw) as Body
          api.bodies.push(body)
          api.keys.push(req.headers.authorization)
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
        ...(kept && { persistent: true }),
        settings: [
          { key: 'lesson', label: 'Lesson', type: 'text' },
          { key: 'failed', label: 'Words when it fails', type: 'text' },
          { key: 'restarted', label: 'When it starts again', type: 'text' },
        ],
      }),
    )
  const edit = async (file: string, f: (s: string) => string) =>
    writeFile(join(dir, file), f(await readFile(join(dir, file), 'utf8')))
  await edit('culm.json', s => s.replace('"out"', '"host": "netlify", "out"'))
  await edit('site.json', s =>
    s.replace(
      '"pages"',
      `${kept ? '"navigation": "swap",' : ''}
      ${key ? '"values": [{ "name": "token", "type": "text", "initial": "", "keep": "tab", "secret": { "backend": "api" } }],' : ''}
      "backends": [{ "name": "api", "url": "http://localhost:${port}" }],
      "liveSources": [{ "name": "practice", "backend": "api", "path": "/practice", "method": "POST" }], "pages"`,
    ),
  )
  for (const page of home ? ['about', 'home'] : ['about'])
    await edit(`pages/${page}.json`, s =>
      s.replace(
        '"children": [',
        `"children": [${names
          .map(
            name => `{ "id": "${name}${page === 'home' ? 'h' : ''}", "kind": "island", "name": "Practice", "props": { "island": "${name}", "settings": { "lesson": "fractions", "failed": "Not now", "restarted": "Not sent, write it again" } },
        "children": [{ "id": "${name}${page === 'home' ? 'hf' : 'f'}", "kind": "text", "name": "Fallback", "props": { "level": "p", "runs": [{ "text": "Practice needs scripts." }] } }] },`,
          )
          .join('')}`,
      ),
    )
  const project = await openProject(dir)
  assert.deepEqual(project.loaded.problems, [])
  const built = await buildSite(project)
  assert.ok(built.ok, JSON.stringify(built))
  let header = /Content-Security-Policy: (.+)\n/.exec(
    await readFile(join(built.out, '_headers'), 'utf8'),
  )![1]!
  if (tools) {
    // as the compiler will write it: a file of its own, which the policy lists, before the islands
    const hash = createHash('sha256').update(tools).digest('base64')
    await writeFile(join(built.out, 'tools.js'), tools)
    header = header.replace('script-src ', `script-src 'sha256-${hash}' `)
    for (const name of ['about/index.html', 'index.html']) {
      const page = join(built.out, name)
      await writeFile(
        page,
        (await readFile(page, 'utf8'))
          .replace('script-src ', `script-src 'sha256-${hash}' `)
          .replace(
            '</head>',
            `<script type="module" src="/tools.js" integrity="sha256-${hash}"></script></head>`,
          ),
      )
    }
  }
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
    assert.ok((await p.goto(`http://127.0.0.1:${site}/about/`, 30_000)).ok)
  return { api, p, go, built, dir, loads: () => loads }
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
  await when(
    () => api.bodies.at(-1)!.layout === 'phone',
    'the server is not told the new width',
  )

  // a restart: the page takes the new surface, and the event about the old one is dropped
  api.answer = newAnswer()
  await p.evaluate(click)
  await until(p, words('Lesson fractions'))
  // a link is a click of the page
  await leave(p, `${ROOT}.querySelector('[data-id=l]').click()`)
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
  await when(() => api.bodies.length, 'the server is not asked')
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
  // the half minute after which the page says the same without an answer never ends here
  await p.evaluate(
    `{const real = setTimeout; window.setTimeout = (f, ms, ...a) => ms === 3e4 ? 0 : real(f, ms, ...a)}`,
  )
  await p.evaluate(click)
  await until(p, `${line} === 'Not now'`)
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
  await when(() => loads() > 1, 'the page is not loaded again')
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

/** Requests, once there are `n` of them. */
const asked = async (api: { bodies: Body[] }, n: number) => {
  for (let i = 0; i < 250 && api.bodies.length < n; i++)
    await new Promise(r => setTimeout(r, 20))
  assert.equal(api.bodies.length, n)
}
const rest = (ms = 200) => new Promise(r => setTimeout(r, ms))
const shows = (p: Page) =>
  p.evaluate<string>(
    `document.querySelector('[data-i=practice]').textContent.trim()`,
  )
const FALLBACK = 'Practice needs scripts.'
const holding = (api: { hold?: Promise<void> }) => {
  let free = () => {}
  api.hold = new Promise(r => (free = r))
  return () => {
    api.hold = undefined
    free()
  }
}

test('a kept surface follows the light and dark of the page it is on now', async t => {
  const { p, go, api } = await start(t, 1, { home: true, kept: true })
  await go()
  await until(p, words('Lesson fractions'))
  await p.evaluate(
    `{ window.same = 1; ${ROOT}.querySelector('[data-id=l]').click() }`,
  )
  await until(p, `location.pathname === '/'`)
  await until(p, words('Lesson fractions'))
  assert.equal(await p.evaluate('window.same'), 1, 'changed in place')
  assert.equal(api.bodies.length, 1)
  await p.evaluate(
    `(s => { s.className = s.className.replace(/s-scheme-\\w+/, 's-scheme-dark') })(document.querySelector('body > .s-site, .s-site'))`,
  )
  await until(
    p,
    `${ROOT}.querySelector('.s-site').className.includes('s-scheme-dark')`,
  )
})

test('a first answer with nothing to draw leaves the fallback', async t => {
  const { api, p, go } = await start(t)
  api.answer = () => Promise.resolve([])
  await go()
  await asked(api, 1)
  await rest()
  assert.equal(await shows(p), FALLBACK)
  assert.equal(await p.evaluate(ROOT), undefined)
})

/** Every long wait of the page is over in 300 ms. */
const HURRY = `{ const s = window.setTimeout; window.setTimeout = (f, ms, ...a) => s(f, ms > 5000 ? 300 : ms, ...a) }`

test('an answer that does not come is reported after a time, the presses that waited are not all done later, and the next one is', async t => {
  const { api, p, go } = await start(t)
  await go()
  await until(p, words('Lesson fractions'))
  await p.evaluate(HURRY)
  const free = holding(api)
  for (let i = 0; i < 6; i++) await p.evaluate(click)
  await until(p, `${line} === 'Not now'`)
  assert.equal(api.bodies.length, 2, 'one at a time')
  // the answer that comes too late is no longer drawn
  free()
  await rest()
  assert.equal(api.bodies.length, 2)
  assert.equal(await p.evaluate(words('Lesson fractions')), true)
  // the server did the first, so the press that is made again is not a second one
  await p.evaluate(click)
  await until(p, words('Question 1'))
  assert.equal(await p.evaluate(line), '')
  await p.evaluate(click)
  await until(p, words('Question 2'))
  assert.equal(api.bodies.length, 4)
})

test('what a person wrote while the server did not answer is sent before the next press', async t => {
  const { api, p, go } = await start(t)
  const got: unknown[] = []
  api.answer = answerPage({
    open() {
      const s = make({ id: undefined })
      const act = (name: string) => ({ name, description: name })
      const r = s.apply([
        text('q', 'Lesson fractions'),
        {
          op: 'add',
          parent: 'homeroot',
          index: 1,
          node: {
            id: 'f',
            kind: 'field',
            props: { label: 'f', input: 'checkbox' },
            action: act('tick'),
          } as never,
        },
        {
          op: 'add',
          parent: 'homeroot',
          index: 2,
          node: button('b', 'Next', { action: act('next') }) as never,
        },
      ])
      assert.ok(r.ok, JSON.stringify(r))
      return s
    },
    onEvent: (_, e) =>
      void got.push([e.kind, 'value' in e ? e.value : undefined]),
  }) as never
  await go()
  await until(p, words('Lesson fractions'))
  api.status = 500
  const tick = `${ROOT}.querySelector('[data-id=f] input').click()`
  await p.evaluate(tick)
  await until(p, `${line} === 'Not now'`)
  assert.deepEqual(got, [])
  api.status = 200
  await p.evaluate(click)
  await asked(api, 4)
  await rest()
  assert.deepEqual(got, [
    ['change', true],
    ['press', undefined],
  ])
})

test('events go one at a time, each after the answer to the one before', async t => {
  const { api, p, go } = await start(t)
  await go()
  await until(p, words('Lesson fractions'))
  const free = holding(api)
  for (let i = 0; i < 3; i++) await p.evaluate(click)
  await rest()
  assert.equal(api.bodies.length, 2)
  free()
  await until(p, words('Question 3'))
  assert.deepEqual(
    api.bodies.slice(1).map(b => b.v),
    [0, 1, 2].map(n => api.bodies[1]!.v! + n),
  )
})

test('an answer that starts from a state the page has not is not taken for one: the next asks for all of it', async t => {
  const { api, p, go } = await start(t)
  await go()
  await until(p, words('Lesson fractions'))
  const answer = api.answer
  api.answer = async body =>
    (await answer(body)).map(x => ({ ...x, from: x.from + 5, v: x.v + 5 }))
  await p.evaluate(click)
  await until(p, `${line} === 'Not now'`)
  api.answer = answer
  await p.evaluate(click)
  await asked(api, 3)
  assert.equal(api.bodies[2]!.v, 0)
  await until(p, `${line} === ''`)
})

test('a surface that leaves the page stops, and what waits is still sent', async t => {
  const { api, p, go } = await start(t)
  await go()
  await until(p, words('Lesson fractions'))
  const free = holding(api)
  await p.evaluate(click)
  await p.evaluate(click)
  await p.evaluate(
    `{ window.was = ${ROOT}; document.querySelector('[data-i=practice]').remove() }`,
  )
  await rest(50)
  assert.equal(await p.evaluate('window.was.childNodes.length'), 0)
  free()
  await asked(api, 3)
  await rest()
  assert.equal(await p.evaluate('window.was.childNodes.length'), 0)
  assert.deepEqual(p.errors, [])
})

const sign = (key: string) => `__culm.set('token', ${JSON.stringify(key)})`

test('a surface ends with the sign-in key it was made with: signing out, another person, and Back', async t => {
  const { api, p, go } = await start(t, 1, {
    home: true,
    kept: true,
    key: true,
  })
  // the server knows who may open one by the key
  const answer = api.answer
  let refuse = true
  api.answer = body => (refuse ? Promise.resolve([]) : answer(body))
  await go()
  await asked(api, 1)
  await rest()
  assert.equal(await shows(p), FALLBACK)
  // signing in, with no page load
  refuse = false
  await p.evaluate(sign('alice'))
  await until(p, words('Lesson fractions'))
  assert.equal(api.keys.at(-1), 'Bearer alice')
  await p.evaluate(click)
  await until(p, words('Question 1'))
  const alice = api.bodies.at(-1)!.surface
  assert.equal(typeof alice, 'string')

  // signing out while one press is on its way and one waits
  const free = holding(api)
  await p.evaluate(click)
  await p.evaluate(click)
  await rest(50)
  const sent = api.bodies.length
  await p.evaluate(`{ window.was = ${ROOT}; ${sign('')} }`)
  await rest(50)
  assert.equal(await shows(p), FALLBACK)
  assert.equal(await p.evaluate('window.was.childNodes.length'), 0)
  refuse = true
  free()
  await rest()
  assert.equal(await shows(p), FALLBACK)
  // it asked once more, as nobody, and the press that waited went nowhere
  assert.equal(api.bodies.length, sent + 1)
  assert.deepEqual(
    [api.keys.at(-1), api.bodies.at(-1)!.surface, api.bodies.at(-1)!.event],
    [undefined, undefined, undefined],
  )

  // another person, straight after the first
  refuse = false
  await p.evaluate(sign('alice'))
  await until(p, words('Lesson fractions'))
  await p.evaluate(click)
  await until(p, `!(${words('Lesson fractions')})`)
  await p.evaluate(sign('bob'))
  await until(p, words('Lesson fractions'))
  assert.equal(api.keys.at(-1), 'Bearer bob')
  assert.equal(api.bodies.at(-1)!.surface, undefined)

  // signed out on the next page, then Back
  await p.evaluate(
    `{ window.same = 1; ${ROOT}.querySelector('[data-id=l]').click() }`,
  )
  await until(p, `location.pathname === '/'`)
  refuse = true
  await p.evaluate(sign(''))
  await rest()
  await p.evaluate('history.back()')
  await until(p, `location.pathname === '/about/'`)
  await rest()
  assert.equal(await p.evaluate('window.same'), 1)
  assert.equal(await shows(p), FALLBACK)
  assert.deepEqual(p.errors, [])
})

test('a page the browser kept whole and shows again on Back loads again when the key it had is gone', async t => {
  const { p, go, loads } = await start(t, 1, { key: true })
  await go()
  await p.evaluate(sign('alice'))
  await until(p, words('Lesson fractions'))
  // a browser says both: a page's own guard compares what it held as it was left
  const event = (name: string) =>
    `dispatchEvent(new PageTransitionEvent('${name}', { persisted: true }))`
  const back = event('pageshow')
  await p.evaluate(`{ ${event('pagehide')}; ${back} }`)
  await rest()
  assert.equal(loads(), 1, 'the same person')
  // as the page after it left the tab's storage
  await p.evaluate(
    `{ ${event('pagehide')}; sessionStorage.removeItem('culm-v-token'); ${back} }`,
  )
  await when(() => loads() > 1, 'the page is not loaded again')
  assert.equal(loads(), 2)
})

/** A script of tools as the docs ask for: each time it hears of a surface it drops its old tools, then makes new ones. */
const TOOLS = `window.told = []; window.tools = []
document.addEventListener('culm:surface', ({ target, detail: { el, view } }) => {
  tools = view ? view.actions().map(a => a.name) : []
  told.push([target === document, el.dataset.i, el.isConnected, tools.join()])
})`

test('a script of tools hears of each surface in the page: drawn, replaced and gone', async t => {
  const { api, p, go } = await start(t, 1, {
    key: true,
    kept: true,
    tools: TOOLS,
  })
  /** A server whose surfaces each have an action of their own. */
  const server = () =>
    answerPage({
      open({ person }) {
        const s = make({ id: undefined })
        const name = `for-${person}-${++made}`
        const r = s.apply([
          text('q', name),
          {
            op: 'add',
            parent: 'homeroot',
            index: 1,
            node: button('b', 'Next', {
              action: { name, description: name },
            }) as never,
          },
        ])
        assert.ok(r.ok, JSON.stringify(r))
        return s
      },
      onEvent() {},
    })
  let made = 0
  let who = 'alice'
  let answer = server()
  api.answer = body => answer(body, who)
  const told = async (n: number) => {
    await until(p, `told.length >= ${n}`)
    await rest()
    const all = await p.evaluate<unknown[][]>('told.splice(0)')
    assert.equal(all.length, n, JSON.stringify(all))
    assert.ok(all.every(x => x[0] && x[1] === 'practice'))
    return all.map(x => x.slice(2))
  }
  await go()
  assert.deepEqual(await told(1), [[true, 'for-alice-1']])
  // an answer of the same surface is no news
  await p.evaluate(click)
  await rest()
  assert.deepEqual(await p.evaluate('told'), [])

  // another person, whom the page cannot see
  who = 'bob'
  await p.evaluate(click)
  assert.deepEqual(await told(1), [[true, 'for-bob-2']])
  // a restart
  answer = server()
  await p.evaluate(click)
  assert.deepEqual(await told(1), [[true, 'for-bob-3']])
  // a person the page sees, by the sign-in key: the surface goes, and another comes
  await p.evaluate(sign('bob'))
  assert.deepEqual(await told(2), [
    [true, ''],
    [true, 'for-bob-4'],
  ])

  // the page changes in place, to one with no such island
  await p.evaluate(
    `{ const a = document.createElement('a'); a.href = '/'; document.querySelector('main').append(a); a.click() }`,
  )
  assert.deepEqual(await told(1), [[false, '']])
  // the island is taken out
  await go()
  await told(1)
  await p.evaluate(`document.querySelector('[data-i=practice]').remove()`)
  assert.deepEqual(await told(1), [[false, '']])
  assert.deepEqual(p.errors, [])
})

/** A server whose surface has a text to write and a button; `got` is what `onEvent` was given. */
const writing = (got: unknown[]) =>
  answerPage({
    open() {
      const s = make({ id: undefined })
      const act = (name: string) => ({ name, description: name })
      const r = s.apply([
        text('q', 'Lesson fractions'),
        {
          op: 'add',
          parent: 'homeroot',
          index: 1,
          node: {
            id: 'f',
            kind: 'field',
            props: { label: 'f', input: 'text' },
            action: act('write'),
          } as never,
        },
        {
          op: 'add',
          parent: 'homeroot',
          index: 2,
          node: button('b', 'Next', { action: act('next') }) as never,
        },
        {
          op: 'add',
          parent: 'homeroot',
          index: 3,
          node: {
            id: 'fm',
            kind: 'form',
            action: act('order'),
            children: [
              {
                id: 'm',
                kind: 'field',
                props: { label: 'm', input: 'text', key: 'm' },
              },
              button('send', 'Send', {}),
            ],
          } as never,
        },
      ])
      assert.ok(r.ok, JSON.stringify(r))
      return s
    },
    onEvent: (_, e) =>
      void got.push(
        'value' in e
          ? [e.kind, e.value]
          : 'input' in e
            ? [e.kind, e.input]
            : [e.kind],
      ),
  })
const INPUT = `${ROOT}.querySelector('[data-id=f] input')`
const write = (words: string) =>
  `{ ${INPUT}.focus(); document.execCommand('insertText', false, ${JSON.stringify(words)}) }`
/** The text has rested, and what it told is sent. */
const told = () => rest(500)

test('what was done on one surface never reaches the next one: another person on the server, or a restart', async t => {
  const { api, p, go } = await start(t)
  for (const change of ['person', 'restart'])
    for (const before of ['rested', 'resting']) {
      const got: unknown[] = []
      let who = 'alice'
      let answer = writing(got)
      api.answer = body => answer(body, who)
      await go()
      await until(p, words('Lesson fractions'))
      const was = api.bodies.at(-1)!
      assert.equal(was.surface, undefined)
      const free = holding(api)
      await p.evaluate(click)
      await p.evaluate(write('dear diary'))
      if (before === 'rested') await told()
      if (change === 'person') who = 'bob'
      else answer = writing(got)
      free()
      await until(p, `${INPUT}.value === ''`)
      await told()
      assert.deepEqual(got, [], `${change}, ${before}`)
      // the page sends none either, for a server that would not refuse it
      for (const b of api.bodies)
        if (b.event)
          assert.equal((b.event as { surface: string }).surface, b.surface)
      // the new surface takes what is done on it
      await p.evaluate(write('mine'))
      await p.evaluate(click)
      await told()
      assert.deepEqual(
        got,
        [['change', 'mine'], ['press']],
        `${change}, ${before}`,
      )
    }
  assert.deepEqual(p.errors, [])
})

test('a text whose sending failed, and one behind a request that fails, are sent when the island leaves the page', async t => {
  const { api, p, go } = await start(t)
  const leave = `document.querySelector('[data-i=practice]').remove()`
  const got: unknown[] = []
  api.answer = writing(got)
  await go()
  await until(p, words('Lesson fractions'))
  api.status = 500
  await p.evaluate(write('kept words'))
  await until(p, `${line} === 'Not now'`)
  assert.deepEqual(got, [])
  api.status = 200
  await p.evaluate(leave)
  await told()
  assert.deepEqual(got, [['change', 'kept words']])

  got.length = 0
  await go()
  await until(p, words('Lesson fractions'))
  const failing = api.bodies.length + 1
  Object.defineProperty(api, 'status', {
    get: () => (api.bodies.length === failing ? 500 : 200),
  })
  const free = holding(api)
  await p.evaluate(click)
  await p.evaluate(write('last words'))
  await p.evaluate(leave)
  await rest(50)
  free()
  await told()
  assert.deepEqual(got, [['change', 'last words']])
  // each is tried once: a server that is gone is not asked for ever
  assert.equal(api.bodies.length, failing + 1)
})

test('a text typed just before the sign-in key changes goes to nobody', async t => {
  const { api, p, go } = await start(t, 1, { key: true })
  const got: unknown[] = []
  api.answer = writing(got)
  await go()
  await p.evaluate(sign('alice'))
  await until(p, words('Lesson fractions'))
  await rest()
  const sent = api.bodies.length
  await p.evaluate(`{ ${write('dear diary')}; ${sign('bob')} }`)
  await asked(api, sent + 1)
  await told()
  assert.deepEqual(
    api.bodies.slice(sent).map(b => b.event),
    [undefined],
  )
  assert.deepEqual(got, [])
  assert.equal(api.keys.at(-1), 'Bearer bob')
})

test('a new look at the page by the live script, as after each list it draws, leaves the surface and what was typed', async t => {
  const { api, p, go } = await start(t, 1, { key: true })
  api.answer = writing([])
  await go()
  await p.evaluate(sign('alice'))
  await until(p, words('Lesson fractions'))
  await rest()
  const sent = api.bodies.length
  await p.evaluate(`{ window.was = ${ROOT}; ${write('dear diary')} }`)
  await p.evaluate('__culm.scan(document)')
  await rest()
  assert.equal(await p.evaluate(`window.was === ${ROOT}`), true)
  assert.equal(await p.evaluate(`${INPUT}.value`), 'dear diary')
  assert.ok(api.bodies.slice(sent).every(b => b.surface !== undefined))
})

test('a server that answers 401 ends the surface, and the next key makes a new one', async t => {
  const { api, p, go } = await start(t, 1, { key: true })
  const got: unknown[] = []
  api.answer = writing(got)
  await go()
  await p.evaluate(sign('alice'))
  await until(p, words('Lesson fractions'))
  await rest()
  api.status = 401
  const free = holding(api)
  await p.evaluate(click)
  await p.evaluate(write('dear diary'))
  await told()
  const sent = api.bodies.length
  free()
  await until(p, `!${ROOT}`)
  assert.equal(await shows(p), FALLBACK)
  await told()
  assert.equal(api.bodies.length, sent, 'what waited is not sent')
  api.status = 200
  await p.evaluate(sign('bob'))
  await until(p, words('Lesson fractions'))
  assert.equal(await p.evaluate(`${INPUT}.value`), '')
  assert.deepEqual(got, [])
})

test('a form sent after a restart says that it was not sent, until something is', async t => {
  const { api, p, go } = await start(t)
  const got: unknown[] = []
  const M = `${ROOT}.querySelector('[data-id=m] input')`
  const fill = `{ ${M}.focus(); document.execCommand('insertText', false, 'ten minutes') }`
  const submit = `${ROOT}.querySelector('[data-id=send]').click()`
  api.answer = writing(got)
  await go()
  await until(p, words('Lesson fractions'))
  assert.equal(await p.evaluate(line), '')
  await p.evaluate(fill)
  api.answer = writing(got)
  const free = holding(api)
  await p.evaluate(submit)
  // asked for behind it, and no answer to what the visitor sent
  await p.setViewport(400, 900)
  await rest()
  free()
  await asked(api, 3)
  await rest()
  assert.equal(await p.evaluate(line), 'Not sent, write it again')
  assert.equal(await p.evaluate(`${M}.value`), '')
  assert.deepEqual(got, [])
  await p.evaluate(fill)
  await p.evaluate(submit)
  await until(p, `${line} === ''`)
  assert.deepEqual(got, [['submit', { m: 'ten minutes' }]])
})

test('a form that a hidden box holds back says so in the page, and nothing is sent', async t => {
  const { api, p, go } = await start(t)
  const got: unknown[] = []
  api.answer = answerPage({
    open: () =>
      make({
        id: undefined,
        look: undefined,
        document: heldForm({ missing: 'Answer this:' }),
      }),
    onEvent: (_, e) => void got.push(e.kind),
  })
  await go()
  const at = (id: string) => `${ROOT}?.querySelector('[data-id=${id}]')`
  const alert = `${ROOT}.querySelector('[role=alert]')?.textContent ?? ''`
  await until(p, `!!${at('b')}`)
  await p.evaluate(`${at('b')}.click()`)
  assert.equal(await p.evaluate(alert), 'Answer this: I agree')
  await p.evaluate(`${at('show')}.click()`)
  await until(p, `(${alert}) === ''`)
  await rest()
  assert.deepEqual(got, [])
  assert.deepEqual(p.errors, [])
})

test('after a restart the page asks for nothing again when nothing was typed or pressed', async t => {
  const { api, p, go } = await start(t)
  const M = `${ROOT}.querySelector('[data-id=m] input')`
  api.answer = writing([])
  await go()
  await until(p, words('Lesson fractions'))
  let width = 400
  /** A new width is asked for, and a server that started again answers. */
  const restarted = async () => {
    const sent = api.bodies.length
    api.answer = writing([])
    await p.setViewport(width, 900)
    width = width === 400 ? 1000 : 400
    await asked(api, sent + 1)
    await rest()
    assert.equal(api.bodies.at(-1)!.event, undefined)
  }
  await restarted()
  assert.equal(await p.evaluate(line), '')
  // a form that was not sent yet is typed again
  await p.evaluate(
    `{ ${M}.focus(); document.execCommand('insertText', false, 'ten') }`,
  )
  await restarted()
  assert.equal(await p.evaluate(`${M}.value`), '')
  assert.equal(await p.evaluate(line), 'Not sent, write it again')
})
