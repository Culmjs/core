// The page tools of a surface: a folder whose island offers its act, built with `@culmjs/webmcp`, served under its own policy, and called
// in Chromium as an agent in the page would.
import assert from 'node:assert/strict'
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { API_VERSION, type Data, type Node } from '@culmjs/core'
import { copyFixture } from '../../tools/__tests__/fixtures.ts'
import { buildSite } from '../../tools/src/build/bundle.ts'
import { openProject } from '../../tools/src/folder/project.ts'
import type { Page } from '../../tools/src/measure/browser.ts'
import { MIME } from '../../tools/src/shared.ts'
import {
  chromium,
  names as allNames,
  sleep,
} from '../../webmcp/__browser__/fixtures/site.ts'
import { n, surfaceDoc } from '../../core/__tests__/surfaceKit.ts'
import { make, registry, rows } from '../__tests__/kit.ts'
import { answerPage, type Surface, type SurfaceEvent } from '../src/index.ts'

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
const act = (name: string, more: object = {}) => ({
  name,
  description: `Does ${name}`,
  ...more,
})
const words = (id: string, text: string) =>
  n(id, 'text', { props: { runs: [{ text }] } })
const button = (id: string, label: string, more: object = {}) =>
  n(id, 'button', { props: { label }, ...more })
const field = (id: string, props: object, more: object = {}) =>
  n(id, 'field', { props: { label: id, key: id, ...props }, ...more })

/** With a second source that has keys, so that two lists can hold rows of one key. */
const withGoods = () => {
  const r = registry()
  r.use({
    name: 'goods',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    sources: [
      {
        name: 'goods',
        fields: { id: 'text', title: 'text' },
        sample: [],
        key: 'id',
      },
    ],
  })
  return r
}

type Got = Pick<SurfaceEvent, 'kind'> & Record<string, unknown>
type Options = {
  /** What the surface of this person holds. */
  open(who: string, lesson?: unknown): Node[]
  onEvent?(s: Surface, e: SurfaceEvent): void
  /** A form of the page beside the surface that waits for the visitor. */
  form?: boolean
  /** The island stays over a change of page, and the home page offers it too. */
  kept?: boolean
  /** A second surface on the page, of lesson `two`, whose tools are `other.*`. */
  two?: boolean
  /** Runs in each document before the page's own scripts. */
  before?: string
  data?: Data
}
async function start(
  t: TestContext,
  { open, onEvent, form, kept, two, before, data }: Options,
) {
  const got: Got[] = []
  const server = () => {
    return answerPage({
      open: ({
        person,
        settings,
      }: {
        person?: unknown
        settings: { lesson?: unknown }
      }) =>
        make({
          id: undefined,
          look: undefined,
          registry: withGoods(),
          document: surfaceDoc(
            ...open(person as string, settings.lesson),
          ) as never,
          ...(data && { data }),
        }),
      onEvent: (s: Surface, e: SurfaceEvent) => {
        const { id, surface, v, revision, ...said } = e as never as Record<
          string,
          unknown
        >
        void [id, surface, v, revision]
        got.push(said as Got)
        onEvent?.(s, e)
      },
    } as never)
  }
  const api = {
    who: 'alice',
    status: 200,
    asked: 0,
    hold: undefined as Promise<void> | undefined,
    answer: server() as (body: unknown, who: string) => Promise<unknown>,
    restart: () => void (api.answer = server() as never),
    booked: [] as unknown[],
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
          const body: unknown = JSON.parse(raw)
          if (req.url === '/book') {
            api.booked.push(body)
            return void res
              .setHeader('content-type', 'application/json')
              .end('[]')
          }
          api.asked++
          await api.hold
          if (api.status !== 200) return void res.writeHead(api.status).end()
          res
            .setHeader('content-type', 'application/json')
            .end(JSON.stringify(await api.answer(body, api.who)))
        })()
      })
    }),
  )
  const dir = await copyFixture('site-basic')
  await mkdir(join(dir, 'islands'))
  await mkdir(join(dir, 'node_modules/@culmjs/webmcp'), { recursive: true })
  await symlink(
    join(import.meta.dirname, '..'),
    join(dir, 'node_modules/@culmjs/surface'),
  )
  await writeFile(
    join(dir, 'node_modules/@culmjs/webmcp/package.json'),
    JSON.stringify({ type: 'module', exports: './index.js' }),
  )
  const webmcp = fileURLToPath(
    new URL('../../webmcp/src/index.ts', import.meta.url),
  )
  await writeFile(
    join(dir, 'node_modules/@culmjs/webmcp/index.js'),
    `export { default } from ${JSON.stringify(pathToFileURL(webmcp).href)}\n`,
  )
  await writeFile(
    join(dir, 'islands/practice.json'),
    JSON.stringify({
      module: '@culmjs/surface/page',
      sources: ['practice'],
      size: { h: 200 },
      load: 'now',
      settings: [{ key: 'lesson', label: 'Lesson', type: 'text' }],
      ...(kept && { persistent: true }),
      acts: [
        { name: 'practice', description: 'Now', class: 'send', changes: true },
      ],
    }),
  )
  const edit = async (file: string, f: (s: string) => string) =>
    writeFile(join(dir, file), f(await readFile(join(dir, file), 'utf8')))
  await edit('culm.json', s =>
    s
      .replace('"out"', '"host": "netlify", "out"')
      .replace('"plugins": []', '"plugins": ["@culmjs/webmcp"]'),
  )
  await edit('site.json', s =>
    s.replace(
      '"pages"',
      `"agents": { "tools": true }, "navigation": "swap",
      "values": [{ "name": "token", "type": "text", "initial": "", "keep": "tab", "secret": { "backend": "api" } }],
      "backends": [{ "name": "api", "url": "http://localhost:${port}" }],
      "liveSources": [{ "name": "practice", "backend": "api", "path": "/practice", "method": "POST" },
        { "name": "book", "backend": "api", "path": "/book", "method": "POST" }], "pages"`,
    ),
  )
  const waits = {
    id: 'bookform',
    kind: 'form',
    name: 'Book',
    tool: { name: 'book', description: 'Books.', confirm: 'visitor' },
    live: { source: 'book', load: 'submit', send: { note: { field: 'note' } } },
    children: [
      {
        id: 'notef',
        kind: 'field',
        name: 'Note',
        props: { key: 'note', input: 'text', label: 'Note' },
      },
      {
        id: 'bookb',
        kind: 'button',
        name: 'Book',
        props: { label: 'Book', type: 'submit' },
      },
    ],
  }
  const island = {
    id: 'practice',
    kind: 'island',
    name: 'Practice',
    props: { island: 'practice', settings: {} },
    acts: ['practice'],
    children: [
      {
        id: 'practicef',
        kind: 'text',
        name: 'Fallback',
        props: { level: 'p', runs: [{ text: 'Practice needs scripts.' }] },
      },
    ],
  }
  const second = {
    ...island,
    id: 'other',
    props: { island: 'practice', settings: { lesson: 'two' } },
    acts: [{ act: 'practice', name: 'other', description: 'The other' }],
    children: [{ ...island.children[0], id: 'otherf' }],
  }
  await edit('pages/about.json', s =>
    s.replace(
      '"children": [',
      `"children": [${form ? JSON.stringify(waits) + ',' : ''}${two ? JSON.stringify(second) + ',' : ''}${JSON.stringify(island)},`,
    ),
  )
  if (kept)
    await edit('pages/home.json', s =>
      s.replace(
        '"children": [',
        `"children": [${JSON.stringify(island).replace('"id":"practice"', '"id":"practiceh"').replace('"practicef"', '"practiceg"')},`,
      ),
    )
  const project = await openProject(dir)
  assert.deepEqual(project.loaded.problems, [])
  const built = await buildSite(project)
  assert.ok(built.ok, JSON.stringify(built))
  const header = /Content-Security-Policy: (.+)\n/.exec(
    await readFile(join(built.out, '_headers'), 'utf8'),
  )![1]!
  const site = await listen(
    t,
    createServer((req, res) => {
      let path = new URL(req.url!, 'http://x').pathname
      if (path === '/favicon.ico') return void res.writeHead(204).end()
      if (!extname(path)) path = path.replace(/\/?$/, '/index.html')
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
  const b = await chromium(before)
  assert.ok(b.ok, JSON.stringify(b))
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  await p.unblock()
  await p.setViewport(1280, 900)
  const go = async (path = '/about/') => {
    assert.ok((await p.goto(`http://127.0.0.1:${site}${path}`, 10000)).ok)
  }
  await go()
  /** The names of the surface's tools, once there are some. */
  const names = async () =>
    (await allNames(p))
      .filter(x => x.startsWith('practice.'))
      .map(x => x.slice(9))
      .sort()
  await until(p, `document.modelContext.getTools().then(a => a.length)`)
  return { api, p, go, got, names, built, dir }
}
async function until(p: Page, expression: string) {
  for (let i = 0; i < 400; i++) {
    if (
      await p.evaluate<boolean>(`Promise.resolve(${expression}).then(x => !!x)`)
    )
      return
    await sleep(20)
  }
  assert.fail(
    `${expression}: ${JSON.stringify(p.errors)} ${await p.evaluate<string>(`${ROOT}?.querySelector('.s-site')?.innerText + ' ' + document.querySelector('[data-i=practice]')?.dataset.acts`)}`,
  )
}
const ROOT = `document.querySelector('[data-tm~=practice] > div')?.shadowRoot`
/** Whether the surface shows these words. */
const shows = (t: string) =>
  `${ROOT}?.querySelector('.s-site')?.innerText.includes(${JSON.stringify(t)})`
/** Calls the tool of the surface that has this name now, and gives the answer or, of a call the browser refuses, `{ thrown }`. */
const calling = (name: string, input: unknown = {}) =>
  `(async () => { try {
    const all = await document.modelContext.getTools()
    return JSON.parse(await document.modelContext.executeTool(all.find(t => t.name === ${JSON.stringify(name.replace(/^(?=[^/])/, 'practice.').replace(/^\//, ''))}), ${JSON.stringify(input)}))
  } catch (e) { return { thrown: '' + e } } })()`
type Said = {
  ok?: boolean
  text?: string
  reason?: string
  field?: string
  kept?: string[]
  thrown?: string
} & Record<string, unknown>
const call = (p: Page, name: string, input?: unknown) =>
  p.evaluate<Said>(calling(name, input))
const inside = (selector: string) =>
  `(${ROOT}).querySelector(${JSON.stringify(selector)})`
/** One press of the visitor on the button with this id. */
const press = (id: string) => `${inside(`[data-id=${id}]`)}.click()`
const holding = (api: { hold?: Promise<void> }) => {
  let free = () => {}
  api.hold = new Promise<void>(r => (free = r))
  return () => {
    api.hold = undefined
    free()
  }
}

/** A surface with the words of one person and the same button for everybody. */
const ofPerson = (who: string) => [
  words('who', `The secret of ${who}`),
  button('b', 'Next', { action: act('next') }),
]
/** Holds each call of a tool that was listed: what an agent that was slow has in its hand. The page's own list is asked at each surface. */
const HELD = `window.kept = []; window.early = []
{ const mc = document.modelContext, was = mc.registerTool.bind(mc)
  mc.registerTool = (t, o) => { if (t.name === 'practice.read' || t.name === 'practice.next') kept.push(t); return was(t, o) } }
document.addEventListener('DOMContentLoaded', () => document.addEventListener('culm:surface', () => {
  for (const t of kept) early.push(t.execute({})) }))`

test('two people with the same tools: a tool of the first gives nothing of the second, at once or later', async t => {
  const { api, p, names } = await start(t, { open: ofPerson, before: HELD })
  await until(p, shows('The secret of alice'))
  await until(p, `kept.length >= 2`)
  assert.deepEqual(await names(), ['next', 'read'])
  const mine = await call(p, 'read')
  assert.equal(mine.ok, true)
  assert.match(mine.text!, /The secret of alice/)

  await p.evaluate(`early.length = 0, window.old = [...kept]`)
  api.who = 'bob'
  await p.evaluate(press('b'))
  await until(p, shows('The secret of bob'))
  const early = await p.evaluate<Said[]>(`Promise.all(early)`)
  assert.ok(early.length >= 2)
  for (const x of early) assert.deepEqual(x, { ok: false, reason: 'not-ready' })
  await until(p, `kept.length > old.length`)
  await sleep(300)
  for (const x of await p.evaluate<Said[]>(
    `Promise.all(old.map(t => t.execute({})))`,
  ))
    assert.deepEqual(x, { ok: false, reason: 'not-ready' })
  // and the tools of the second are there
  assert.deepEqual(await names(), ['next', 'read'])
  assert.match((await call(p, 'read')).text!, /The secret of bob/)
  assert.deepEqual(p.errors, [])
})

for (const [name, change] of [
  [
    'another person, whom the page cannot see',
    async ({ api }) => void (api.who = 'bob'),
  ],
  ['a restart', async ({ api }) => api.restart()],
  ['a session that is over', async ({ api }) => void (api.status = 401)],
  [
    'another sign-in key',
    async ({ api, p }) => {
      api.who = 'bob'
      await p.evaluate(
        `sessionStorage.setItem('culm-v-token', '"x"'), document.documentElement.setAttribute('data-v-token', 'x')`,
      )
    },
  ],
  [
    'the island taken out',
    async ({ p }) =>
      void (await p.evaluate(
        `document.querySelector('[data-i=practice]').remove()`,
      )),
  ],
  [
    'a change of page in place',
    async ({ p }) => {
      await p.evaluate(
        `{ window.same = 1; const a = document.createElement('a'); a.href = '/'; document.querySelector('main').append(a); a.click() }`,
      )
      await until(p, `!document.querySelector('[data-i=practice]')`)
      assert.equal(await p.evaluate('window.same'), 1, 'changed in place')
    },
  ],
] as [
  string,
  (x: Pick<Awaited<ReturnType<typeof start>>, 'api' | 'p'>) => Promise<void>,
][])
  test(`a call on its way ends as not-ready and hands over nothing: ${name}`, async t => {
    const { api, p, names } = await start(t, { open: ofPerson })
    await until(p, shows('The secret of alice'))
    await until(
      p,
      `document.querySelector('#culm-tools').textContent.includes('practice.next')`,
    )
    await sleep(300)
    assert.deepEqual(await names(), ['next', 'read'])
    const free = holding(api)
    const before = api.asked
    await p.evaluate(`void (window.answer = ${calling('next')})`)
    while (api.asked === before) await sleep(20)
    await change({ api, p })
    free()
    const said = await p.evaluate<Said>(
      `Promise.race([answer, new Promise(r => setTimeout(r, 6000, { late: 1 }))])`,
    )
    assert.deepEqual(said, { ok: false, reason: 'not-ready' })
  })

test('one tool for each thing the surface offers, and each call is a press of its own', async t => {
  const said = (s: Surface, e: SurfaceEvent) => {
    const r = s.apply([
      {
        op: 'setProps',
        id: 'log',
        props: { runs: [{ text: `Heard ${e.kind}` }] },
      },
    ])
    assert.ok(r.ok, JSON.stringify(r))
  }
  const { p, got, names } = await start(t, {
    onEvent: said,
    data: rows(['r1', 'Tea'], ['r2', 'Cake']),
    open: () => [
      words('log', 'Nothing yet'),
      button('g1', 'Garlic', { action: act('pick', { value: 'garlic' }) }),
      button('g2', 'Basil', { action: act('pick', { value: 'basil' }) }),
      button('s1', 'Stop one', { action: act('stop') }),
      n('fs', 'form', {
        action: act('stop'),
        children: [field('why', {}), button('sb', 'Send')],
      }),
      n('f', 'form', {
        action: act('order'),
        children: [
          field('name', {}),
          field('count', { input: 'number', min: 1, max: 9 }),
          field('size', {
            input: 'select',
            options: [
              { value: 's', label: 'Small' },
              { value: 'l', label: 'Large' },
            ],
          }),
          field('news', { input: 'checkbox' }),
          button('fb', 'Order'),
        ],
      }),
      n('agree', 'form', {
        action: act('agree'),
        children: [
          field('terms', { input: 'checkbox', required: true }),
          button('ab', 'Agree'),
        ],
      }),
      field('colour', { input: 'text' }, { action: act('colour') }),
      n('l', 'list', {
        repeat: { source: 'tasks' },
        children: [
          n('row', 'box', {
            children: [
              n('tt', 'text', {
                props: {
                  runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
                },
              }),
              button('del', 'Delete', { action: act('delete') }),
            ],
          }),
        ],
      }),
    ],
  })
  await until(p, shows('Nothing yet'))
  await until(
    p,
    `document.querySelector('#culm-tools').textContent.includes('practice.delete')`,
  )
  await sleep(300)
  // none for the box only the visitor ticks
  assert.deepEqual(await names(), [
    'colour',
    'delete',
    'order',
    'pick',
    'read',
    'stop.fs',
    'stop.s1',
  ])
  const table = await p.evaluate<
    { n: string; h: object; i: { properties: Record<string, object> } }[]
  >(`JSON.parse(document.querySelector('#culm-tools').textContent)`)
  // only the file's own `read` is said to read
  assert.deepEqual(
    table
      .filter(
        e =>
          'readOnlyHint' in e.h &&
          (e.h as { readOnlyHint: boolean }).readOnlyHint,
      )
      .map(e => e.n),
    ['practice.read'],
  )
  assert.deepEqual(
    table.find(e => e.n === 'practice.delete')!.i.properties.row,
    {
      type: 'string',
      enum: ['r1', 'r2'],
      description: 'r1 = Tea\n\nDelete; r2 = Cake\n\nDelete',
    },
  )

  assert.match((await call(p, 'read')).text!, /Nothing yet/)
  const heard = async (name: string, input: unknown, event: Got) => {
    const r = await call(p, name, input)
    assert.equal(r.ok, true, `${name}: ${JSON.stringify(r)}`)
    assert.match(r.text!, new RegExp(`Heard ${event.kind}`))
    assert.deepEqual(got.splice(0), [event])
    return r
  }
  await heard(
    'pick',
    { value: 'basil' },
    { kind: 'press', node: 'g2', action: 'pick', value: 'basil' },
  )
  await heard('stop.s1', {}, { kind: 'press', node: 's1', action: 'stop' })
  await heard(
    'delete',
    { row: 'r2' },
    { kind: 'press', node: 'del', row: 'r2', action: 'delete' },
  )
  await heard(
    'colour',
    { value: 'red' },
    {
      kind: 'change',
      node: 'colour',
      action: 'colour',
      key: 'colour',
      value: 'red',
    },
  )
  const order = { name: 'Ann', count: 3, size: 'l', news: true }
  await heard('order', order, {
    kind: 'submit',
    node: 'f',
    action: 'order',
    input: order,
  })
  // what was left out and holds something is sent, and named
  const r = await heard(
    'order',
    { name: 'Bo' },
    {
      kind: 'submit',
      node: 'f',
      action: 'order',
      input: { ...order, name: 'Bo' },
    },
  )
  assert.deepEqual(r.kept?.sort(), ['count', 'news', 'size'])
  assert.deepEqual(p.errors, [])
})

const FORM = [
  n('f', 'form', {
    state: [{ name: 'more', values: 'on-off', initial: 'off' }],
    action: act('order'),
    children: [
      field('name', { required: true }),
      field('mail', { input: 'email' }),
      field(
        'why',
        { required: true },
        {
          style: {
            base: { hidden: true },
            when: [{ state: 'more', is: 'on', decl: { hidden: false } }],
          },
        },
      ),
      button('more', 'More', {
        on: [{ on: 'click', do: { toggle: 'more' } }],
      }),
      button('fb', 'Order'),
    ],
  }),
]
const order = async (t: TestContext, nodes: Node[] = FORM, more = {}) => {
  const s = await start(t, { open: () => nodes, ...more })
  await until(
    s.p,
    `document.querySelector('#culm-tools').textContent.includes('practice.order')`,
  )
  await sleep(300)
  return s
}
const inputs = (got: Got[]) => got.map(e => e.input)
const value = (id: string) => `${inside(`[data-key=${id}]`)}.value`

test('a question that does not show is not asked for, and one that is answered anyway is named', async t => {
  const { p, got } = await order(t)
  // answered before it shows, nobody would see what is sent
  assert.deepEqual(await call(p, 'order', { name: 'Ann', why: 'Because' }), {
    ok: false,
    reason: 'invalid',
    field: 'why',
  })
  assert.equal(await p.evaluate(value('name')), '')
  assert.deepEqual(got, [])
  // WebKit has a box for it until the first frame, so the first list may still require it
  await until(
    p,
    `!JSON.parse(document.querySelector('#culm-tools').textContent).find(e => e.n === 'practice.order').i.required.includes('why')`,
  )
  const r = await call(p, 'order', { name: 'Ann' })
  assert.equal(r.ok, true, JSON.stringify(r))
  assert.deepEqual(inputs(got.splice(0)), [{ name: 'Ann', mail: '' }])
  // once it shows it is asked
  await p.evaluate(press('more'))
  assert.deepEqual(await call(p, 'order', { name: 'Bo' }), {
    ok: false,
    reason: 'invalid',
    field: 'why',
  })
  assert.equal(await p.evaluate(value('name')), 'Ann')
  assert.deepEqual(got, [])
})

test('a refused call gives each field back, and names the field', async t => {
  const { p, got } = await order(t)
  await p.evaluate(press('more'))
  await p.evaluate(`${value('mail')} = 'mine@example.com'`)
  const r = await call(p, 'order', { name: 'Ann', mail: 'nonsense', why: 'x' })
  assert.deepEqual(r, { ok: false, reason: 'invalid', field: 'mail' })
  assert.equal(await p.evaluate(value('mail')), 'mine@example.com')
  assert.equal(await p.evaluate(value('name')), '')
  assert.deepEqual(got, [])
})

test('a box that is folded away is not ticked by a call, nor a ticked one by a refusal', async t => {
  const { p, got } = await order(t, [
    n('f', 'form', {
      action: act('order'),
      children: [
        field('name', {}),
        n('out', 'box', {
          children: [
            n('d', 'details', {
              props: { summary: 'More' },
              children: [
                n('in', 'box', {
                  children: [
                    field('news', { input: 'checkbox' }),
                    field('was', { input: 'checkbox', checked: true }),
                  ],
                }),
              ],
            }),
          ],
        }),
        button('fb', 'Order'),
      ],
    }),
  ])
  assert.deepEqual(await call(p, 'order', { name: 'Ann', news: true }), {
    ok: false,
    reason: 'invalid',
    field: 'news',
  })
  assert.equal(await p.evaluate(`${inside('[data-key=news]')}.checked`), false)
  assert.deepEqual(got, [])
  // what starts ticked out of sight is not the visitor's tick, so a refused call must not have made it theirs
  await p.evaluate(press('fb'))
  await until(p, `Promise.resolve(true)`)
  await sleep(300)
  assert.deepEqual(inputs(got), [{ name: '', news: false }])
})

for (const [name, byHand] of [
  ['the document ticked', false],
  ['the visitor ticked', true],
] as const)
  test(`a box that ${name} is that again after a refused call, also once it is folded away`, async t => {
    const { p, got } = await order(t, [
      n('f', 'form', {
        action: act('order'),
        children: [
          field('mail', { input: 'email' }),
          n('out', 'box', {
            children: [
              n('d', 'details', {
                props: { summary: 'More', open: true },
                children: [
                  n('in', 'box', {
                    children: [
                      field('news', { input: 'checkbox', checked: !byHand }),
                    ],
                  }),
                ],
              }),
            ],
          }),
          button('fb', 'Order'),
        ],
      }),
    ])
    const box = inside('[data-key=news]')
    const details = inside('details')
    await p.evaluate(`void (${details}.open = true)`)
    if (byHand) await p.evaluate(`${box}.click()`)
    assert.equal(await p.evaluate(`${box}.checked`), true)
    assert.deepEqual(await call(p, 'order', { mail: 'no', news: false }), {
      ok: false,
      reason: 'invalid',
      field: 'mail',
    })
    assert.equal(await p.evaluate(`${box}.checked`), true)
    assert.deepEqual(got, [])
    await p.evaluate(`void (${details}.open = false)`)
    await p.evaluate(press('fb'))
    await sleep(400)
    assert.deepEqual(inputs(got), [{ mail: '', ...(byHand && { news: true }) }])
  })

for (const sent of [false, true])
  for (const refused of [false, true])
    test(`what the server says a field starts with shows, ${sent ? 'sent' : 'not sent'} before, ${refused ? 'after a refused call' : 'with no call'}`, async t => {
      const list = [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
        { value: 'c', label: 'C' },
      ]
      const starts = (v: string, checked: boolean) => ({
        text: { value: v },
        area: { name: 'message', value: v },
        pick: { input: 'select', options: list, value: v },
        one: { input: 'radio', options: list, value: v },
        box: { input: 'checkbox', checked },
      })
      const { p } = await order(
        t,
        [
          n('f', 'form', {
            action: act('order'),
            children: [
              ...Object.entries(starts('a', true)).map(([k, v]) => field(k, v)),
              field('mail', { input: 'email' }),
              button('fb', 'Order'),
            ],
          }),
          button('b', 'Next', { action: act('next') }),
        ],
        {
          onEvent: (s: Surface, e: SurfaceEvent) => {
            if (e.kind === 'submit') return
            const r = s.apply(
              Object.entries(starts('b', false)).map(([id, props]) => ({
                op: 'setProps',
                id,
                props: { label: id, key: id, ...props },
              })) as never,
            )
            assert.ok(r.ok, JSON.stringify(r))
          },
        },
      )
      const held = () =>
        p.evaluate(
          `[${value('text')}, ${value('area')}, ${value('pick')}, ${inside('[data-key=one]:checked')}?.value, ${inside('[data-key=box]')}.checked]`,
        )
      if (sent) assert.equal((await call(p, 'order', {})).ok, true)
      if (refused)
        assert.deepEqual(
          await call(p, 'order', {
            text: 'c',
            area: 'c',
            pick: 'c',
            one: 'c',
            box: false,
            mail: 'no',
          }),
          { ok: false, reason: 'invalid', field: 'mail' },
        )
      assert.deepEqual(await held(), ['a', 'a', 'a', 'a', true])
      assert.equal((await call(p, 'next')).ok, true)
      assert.deepEqual(await held(), ['b', 'b', 'b', 'b', false])
    })

const list = (id: string, source: string, ...children: Node[]) =>
  n(id, 'list', {
    repeat: { source },
    children: [
      n(id + 'row', 'box', {
        children: [
          n(id + 't', 'text', {
            props: {
              runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
            },
          }),
          ...children,
        ],
      }),
    ],
  })
const TWO: Data = {
  rows: {
    tasks: [
      { id: 'r1', title: 'Tea' },
      { id: 'r2', title: 'Cake' },
    ],
    goods: [
      { id: 'r1', title: 'Soap' },
      { id: 'r2', title: 'Milk' },
    ],
  },
}
const table = (p: Page) =>
  p.evaluate<
    {
      n: string
      i: {
        properties: Record<string, { enum?: string[]; description: string }>
      }
    }[]
  >(`JSON.parse(document.querySelector('#culm-tools').textContent)`)

for (const first of [true, false])
  test(`a button in a row and one outside it with the same name are two tools, the row ${first ? 'first' : 'last'}`, async t => {
    const nodes = [
      list(
        'l',
        'tasks',
        button('in', 'Basil', { action: act('pick', { value: 'basil' }) }),
      ),
      button('out', 'Garlic', { action: act('pick', { value: 'garlic' }) }),
    ]
    const { p, got, names } = await start(t, {
      data: TWO,
      open: () => [
        ...(first ? nodes : nodes.reverse()),
        button('b', 'Next', { action: act('next') }),
      ],
    })
    await until(
      p,
      `document.querySelector('#culm-tools').textContent.includes('practice.pick')`,
    )
    await sleep(300)
    assert.deepEqual(await names(), ['next', 'pick', 'pick.in', 'read'])
    assert.equal((await call(p, 'pick', { value: 'garlic' })).ok, true)
    assert.equal(
      (await call(p, 'pick.in', { value: 'basil', row: 'r2' })).ok,
      true,
    )
    assert.deepEqual(got, [
      { kind: 'press', node: 'out', action: 'pick', value: 'garlic' },
      { kind: 'press', node: 'in', row: 'r2', action: 'pick', value: 'basil' },
    ])
    assert.deepEqual(p.errors, [])
  })

test('a call presses the button whose words its tool showed: two lists with the same keys, two buttons with the same value', async t => {
  const x = { action: act('delete', { value: 'x' }) }
  const { p, got, names } = await start(t, {
    data: TWO,
    open: () => [
      list('a', 'tasks', button('del1', 'Delete', x)),
      list('c', 'goods', button('del2', 'Delete', x)),
      button('u1', 'Undo tea', { action: act('undo', { value: 'x' }) }),
      button('u2', 'Undo milk', { action: act('undo', { value: 'x' }) }),
    ],
  })
  await until(
    p,
    `document.querySelector('#culm-tools').textContent.includes('practice.delete')`,
  )
  await sleep(300)
  assert.deepEqual(await names(), [
    'delete.del1',
    'delete.del2',
    'read',
    'undo.u1',
    'undo.u2',
  ])
  const tools = await table(p)
  for (const node of ['del1', 'del2']) {
    const { row } = tools.find(e => e.n === 'practice.delete.' + node)!.i
      .properties
    assert.match(row!.description, node === 'del1' ? /r2 = Cake/ : /r2 = Milk/)
    assert.equal(
      (await call(p, 'delete.' + node, { value: 'x', row: 'r2' })).ok,
      true,
    )
    assert.deepEqual(got.splice(0), [
      { kind: 'press', node, row: 'r2', action: 'delete', value: 'x' },
    ])
  }
  assert.equal((await call(p, 'undo.u2', { value: 'x' })).ok, true)
  assert.equal(got[0]!.node, 'u2')
})

test('a refused call tells the server nothing, also of a field with an action of its own', async t => {
  const { p, got } = await order(t, [
    n('f', 'form', {
      action: act('order'),
      children: [
        field('name', {}, { action: act('naming') }),
        field('mail', { input: 'email' }),
        field('box', { input: 'checkbox' }),
        button('fb', 'Order'),
      ],
    }),
  ])
  // an `input` is what makes the page say, after a restart, that something typed was lost
  await p.evaluate(`{
    window.heard = []
    for (const e of ['input', 'change'])
      document.querySelector('[data-tm~=practice]').addEventListener(e, () => heard.push(e))
    ;${inside('form')}.addEventListener('change', () => heard.push('in the form'))
  }`)
  assert.deepEqual(
    await call(p, 'order', { name: 'Ann', box: true, mail: 'no' }),
    {
      ok: false,
      reason: 'invalid',
      field: 'mail',
    },
  )
  await sleep(600)
  assert.deepEqual(got, [])
  assert.deepEqual(await p.evaluate('heard'), [])
  assert.equal(
    (await call(p, 'order', { name: 'Ann', mail: 'a@b.c' })).ok,
    true,
  )
  assert.deepEqual(
    got.map(e => (e as Got).action),
    ['naming', 'order'],
  )
})

test('a form whose button is not to be pressed is not ready, and nothing of it is told', async t => {
  const { p, got } = await order(t, [
    n('f', 'form', {
      action: act('order'),
      children: [
        field('name', {}, { action: act('naming') }),
        n('fb', 'button', { props: { label: 'Order', disabled: true } }),
      ],
    }),
  ])
  assert.deepEqual(await call(p, 'order', { name: 'Ann' }), {
    ok: false,
    reason: 'not-ready',
  })
  await sleep(600)
  assert.equal(await p.evaluate(value('name')), '')
  assert.deepEqual(got, [])
})

test('a change the server did not take is sent once by the same call again', async t => {
  const { api, p, got } = await start(t, {
    data: TWO,
    open: () => [
      field('colour', { input: 'text' }, { action: act('colour') }),
      field('news', { input: 'checkbox' }, { action: act('news') }),
      field(
        'one',
        {
          input: 'radio',
          options: [
            { value: 'a', label: 'A' },
            { value: 'b', label: 'B' },
          ],
        },
        { action: act('one') },
      ),
      list(
        'l',
        'tasks',
        field('note', { input: 'text' }, { action: act('note') }),
      ),
    ],
  })
  await until(
    p,
    `document.querySelector('#culm-tools').textContent.includes('practice.one')`,
  )
  await sleep(300)
  for (const [name, input] of [
    ['colour', { value: 'red' }],
    ['news', { value: true }],
    ['one', { value: 'b' }],
    ['note', { value: 'hot', row: 'r1' }],
  ] as const) {
    api.status = 500
    assert.deepEqual(
      await call(p, name, input),
      { ok: false, reason: 'failed' },
      name,
    )
    api.status = 200
    const r = await call(p, name, input)
    assert.equal(r.ok, true, name + JSON.stringify(r))
    // nothing was left out
    assert.equal(r.kept, undefined, name)
    assert.deepEqual(
      got.splice(0).map(e => [e.action, e.value]),
      [[name, input.value]],
    )
  }
})

test('two surfaces with the same tools: each call reaches its own', async t => {
  const { p } = await start(t, {
    two: true,
    open: (_, lesson) => [
      words('w', lesson === 'two' ? 'The second' : 'The first'),
      button('b', 'Next', { action: act('next') }),
    ],
  })
  const has = (n: string) =>
    `document.querySelector('#culm-tools').textContent.includes('${n}.next')`
  await until(p, `${has('practice')} && ${has('other')}`)
  await sleep(300)
  for (const name of ['read', 'next']) {
    const [one, two] = await p.evaluate<Said[]>(
      `Promise.all([${calling(name)}, ${calling('/other.' + name)}])`,
    )
    assert.match(one!.text!, /^The first/, name)
    assert.match(two!.text!, /^The second/, name)
  }
})

test('a call that sends nothing does not say that it did', async t => {
  const { api, p, got } = await order(t, [
    n('f', 'form', {
      action: act('order'),
      children: [field('name', {}), button('fb', 'Order')],
    }),
    field('colour', { input: 'text', value: 'red' }, { action: act('colour') }),
  ])
  // it has that value already
  assert.deepEqual(await call(p, 'colour', { value: 'red' }), {
    ok: false,
    reason: 'invalid',
    field: 'value',
  })
  // nor is it the visitor's own press of the same action, which is still on its way
  const free = holding(api)
  const asked = api.asked
  await p.evaluate(
    `{ const c = ${inside('[data-id=colour] input')}; c.value = 'blue'; c.dispatchEvent(new Event('input', { bubbles: true })); c.dispatchEvent(new Event('change', { bubbles: true })) }`,
  )
  while (api.asked === asked) await sleep(20)
  await p.evaluate(
    `void (window.answer = ${calling('colour', { value: 'blue' })})`,
  )
  await sleep(200)
  free()
  assert.deepEqual(await p.evaluate('answer'), {
    ok: false,
    reason: 'invalid',
    field: 'value',
  })
  await until(p, `!document.querySelector('[data-tm] [aria-busy=true]')`)
  await sleep(300)
  assert.equal(got.splice(0).length, 1)
  // a listener of the page that stops the press
  await p.evaluate(
    `${inside('form')}.addEventListener('submit', e => e.stopImmediatePropagation() || e.preventDefault())`,
  )
  assert.deepEqual(await call(p, 'order', { name: 'Ann' }), {
    ok: false,
    reason: 'invalid',
  })
  // the press was made: what the visitor sees is what was pressed
  assert.equal(await p.evaluate(value('name')), 'Ann')
  assert.deepEqual(got, [])
})

test('one call at a time; reading is let through', async t => {
  const { api, p, got } = await start(t, { open: ofPerson })
  await until(
    p,
    `document.querySelector('#culm-tools')?.textContent.includes('practice.next')`,
  )
  await sleep(300)
  const free = holding(api)
  const before = api.asked
  await p.evaluate(`void (window.answer = ${calling('next')})`)
  while (api.asked === before) await sleep(20)
  assert.deepEqual(await call(p, 'next'), { ok: false, reason: 'busy' })
  assert.match((await call(p, 'read')).text!, /secret of alice/)
  free()
  assert.equal((await p.evaluate<Said>('answer')).ok, true)
  assert.equal(got.length, 1)
  assert.equal((await call(p, 'next')).ok, true)
})

test('a server that does not take it: failed, also for a press that waited behind another, and the next call is right', async t => {
  const { api, p, got } = await start(t, {
    open: () => [
      ...ofPerson('alice'),
      field('colour', { input: 'text' }, { action: act('colour') }),
    ],
  })
  await until(
    p,
    `document.querySelector('#culm-tools')?.textContent.includes('practice.colour')`,
  )
  await sleep(300)
  api.status = 500
  assert.deepEqual(await call(p, 'next'), { ok: false, reason: 'failed' })
  assert.deepEqual(await call(p, 'colour', { value: 'red' }), {
    ok: false,
    reason: 'failed',
  })
  // the visitor's press is on its way when the call comes: both are lost
  const free = holding(api)
  const before = api.asked
  await p.evaluate(press('b'))
  while (api.asked === before) await sleep(20)
  await p.evaluate(`void (window.answer = ${calling('next')})`)
  free()
  assert.deepEqual(await p.evaluate('answer'), { ok: false, reason: 'failed' })
  assert.deepEqual(got, [])
  api.status = 200
  assert.equal((await call(p, 'next')).ok, true)
})

test('beside a form of the page that waits for the visitor a surface only reads, and no form begins to wait during a call', async t => {
  const { api, p, got } = await start(t, { open: ofPerson, form: true })
  await until(
    p,
    `document.querySelector('#culm-tools')?.textContent.includes('practice.next')`,
  )
  await sleep(300)
  const free = holding(api)
  const before = api.asked
  await p.evaluate(`void (window.answer = ${calling('next')})`)
  while (api.asked === before) await sleep(20)
  assert.deepEqual(await call(p, '/book', { note: 'hello' }), {
    ok: false,
    reason: 'busy',
    tool: 'practice.next',
  })
  free()
  assert.equal((await p.evaluate<Said>('answer')).ok, true)
  assert.equal((await call(p, '/book', { note: 'hello' })).pending, 'visitor')
  assert.deepEqual(await call(p, 'next'), {
    ok: false,
    reason: 'busy',
    tool: 'book',
  })
  assert.match((await call(p, 'read')).text!, /secret of alice/)
  assert.equal(got.length, 1)
  assert.deepEqual(api.booked, [])
})

/** Another script's own wrapper of each call, one that keeps the one before it (`wraps`) or not. */
const OTHER = (wraps: boolean) =>
  wraps
    ? `{ const was = window._culmTool; window._culmTool = (e, run, act) => (was || ((_, f) => i => f(i)))(e, run, act) }`
    : `window._culmTool = (_, run) => i => run(i)`
for (const [name, before, after] of [
  ['set before', OTHER(false), ''],
  ['wraps it later', '', OTHER(true)],
  ['takes its place later', '', OTHER(false)],
  [
    'gives the call on a moment later',
    '',
    `{ const was = window._culmTool; window._culmTool = (...a) => { const f = was(...a); return async i => { await 0; return f(i) } } }`,
  ],
  [
    'a client that drops $comment',
    `{ const mc = document.modelContext, was = mc.registerTool.bind(mc)
      mc.registerTool = (t, o) => { const { $comment, ...s } = t.inputSchema; return was({ ...t, inputSchema: s }, o) } }`,
    '',
  ],
] as const)
  test(`another script at the calls (${name}): a right answer or not-ready, never the words of another person`, async t => {
    const { api, p } = await start(t, {
      open: ofPerson,
      before: HELD + '\n' + before,
    })
    await until(p, shows('The secret of alice'))
    await until(p, `kept.length >= 2`)
    if (after) {
      await p.evaluate(after)
      // the tools of alice are listed again, through the other script
      await p.evaluate(`window.n0 = kept.length, ${press('b')}`)
      api.restart()
      await p.evaluate(press('b'))
      await until(p, `kept.length > n0`)
      await sleep(300)
    }
    const right = (r: Said, who: string) =>
      r.ok === false
        ? assert.equal(r.reason, 'not-ready', JSON.stringify(r))
        : assert.match(r.text!, new RegExp(`The secret of ${who}`))
    const mine = await call(p, 'read')
    right(mine, 'alice')
    // this one loses the note of the surface, so it closes the tools
    assert.equal(mine.ok, !/takes/.test(name), JSON.stringify(mine))
    await p.evaluate(`early.length = 0, window.old = [...kept]`)
    api.who = 'bob'
    await p.evaluate(press('b'))
    await until(p, shows('The secret of bob'))
    const all = await p.evaluate<Said[]>(
      `Promise.all([...early, ...old.map(t => t.execute({}))])`,
    )
    assert.ok(all.length >= 4)
    for (const r of all) assert.deepEqual(r, { ok: false, reason: 'not-ready' })
    await until(p, `kept.length > old.length`)
    await sleep(300)
    right(await call(p, 'read'), 'bob')
  })

const goTo = (href: string) =>
  `{ window.same = 1; const a = document.createElement('a'); a.href = '${href}'; document.querySelector('main').append(a); a.click() }`

test('a surface that stays over a change of page keeps its tools', async t => {
  const { p, names, got } = await start(t, { open: ofPerson, kept: true })
  await until(
    p,
    `document.querySelector('#culm-tools')?.textContent.includes('practice.next')`,
  )
  await p.evaluate(goTo('/'))
  await until(
    p,
    `location.pathname === '/' && document.querySelector('#culm-tools')?.textContent.includes('practice.next')`,
  )
  await sleep(300)
  assert.equal(await p.evaluate('window.same'), 1, 'changed in place')
  assert.deepEqual(await names(), ['next', 'read'])
  assert.equal((await call(p, 'next')).ok, true)
  assert.equal(got.length, 1)
})

test('a page that needs the script loads in full, with the tools', async t => {
  const { p, go, names } = await start(t, { open: ofPerson })
  await go('/')
  await until(p, `document.readyState === 'complete'`)
  assert.equal(
    await p.evaluate(`!!document.querySelector('[src$="surface-tools.js"]')`),
    false,
  )
  await p.evaluate(goTo('/about/'))
  await until(
    p,
    `document.querySelector('#culm-tools')?.textContent.includes('practice.next')`,
  )
  await sleep(300)
  assert.equal(await p.evaluate('window.same'), undefined)
  assert.deepEqual(await names(), ['next', 'read'])
})

test('while a transition holds the new list back, no tool of the first person answers', async t => {
  const { api, p } = await start(t, { open: ofPerson, before: HELD })
  await until(p, shows('The secret of alice'))
  await until(p, `kept.length >= 2`)
  await p.evaluate(
    `window.old = [...kept], document.querySelector('main').style.transition = 'opacity 1500ms', document.querySelector('main').getBoundingClientRect(), document.querySelector('main').style.opacity = '0.5'`,
  )
  api.who = 'bob'
  await p.evaluate(press('b'))
  await until(p, shows('The secret of bob'))
  for (let i = 0; i < 6; i++) {
    for (const r of await p.evaluate<Said[]>(
      `Promise.all(old.map(t => t.execute({})))`,
    ))
      assert.deepEqual(r, { ok: false, reason: 'not-ready' })
    await sleep(100)
  }
  await until(p, `kept.length > old.length`)
  await sleep(300)
  assert.match((await call(p, 'read')).text!, /The secret of bob/)
})

test('a call that does not come through the page tools is refused, also just after one that did', async t => {
  const { p } = await start(t, { open: ofPerson, before: HELD })
  await until(p, shows('The secret of alice'))
  await until(p, `kept.length >= 2`)
  assert.equal((await call(p, 'read')).ok, true)
  assert.deepEqual(
    await p.evaluate<Said>(
      `new Promise(reply => document.querySelector('[data-tm][data-i]').dispatchEvent(new CustomEvent('culm-act', { cancelable: true, detail: { item: 'read', input: {}, reply } })))`,
    ),
    { ok: false, reason: 'not-ready' },
  )
})

test('a value that is needed is said to be, and a choice that was there from the start is not named as kept', async t => {
  const { p } = await order(t, [
    button('g1', 'Garlic', { action: act('pick', { value: 'garlic' }) }),
    button('g2', 'Basil', { action: act('pick', { value: 'basil' }) }),
    n('f', 'form', {
      action: act('order'),
      children: [
        field('plan', {
          input: 'radio',
          value: 'free',
          options: [
            { value: 'free', label: 'Free' },
            { value: 'pro', label: 'Pro' },
          ],
        }),
        button('fb', 'Order'),
      ],
    }),
  ])
  const table = await p.evaluate<{ n: string; i: { required?: string[] } }[]>(
    `JSON.parse(document.querySelector('#culm-tools').textContent)`,
  )
  assert.deepEqual(table.find(e => e.n === 'practice.pick')!.i.required, [
    'value',
  ])
  assert.deepEqual(await call(p, 'pick'), {
    ok: false,
    reason: 'invalid',
    field: 'value',
  })
  const kept = async () => {
    const r = await call(p, 'order')
    assert.equal(r.ok, true, JSON.stringify(r))
    return r.kept
  }
  assert.equal(await kept(), undefined)
  await p.evaluate(`${inside('[value=pro]')}.click()`)
  assert.deepEqual(await kept(), ['plan'])
})

/** Counts the observers that look at a surface: "looks()". */
const LOOKS = `{ const all = new Set()
  window.looks = () => all.size
  for (const name of ['MutationObserver', 'ResizeObserver']) {
    const Real = window[name]
    window[name] = class extends Real {
      observe(x, o) { if (x.getRootNode() instanceof ShadowRoot) all.add(this); super.observe(x, o) }
      disconnect() { all.delete(this); super.disconnect() }
    }
  } }`
test('a surface that another takes the place of is watched no more, and one that is offered later has its tools', async t => {
  const { api, p, names } = await start(t, { open: ofPerson, before: LOOKS })
  await until(p, shows('The secret of alice'))
  await sleep(300)
  const first = await p.evaluate<number>('looks()')
  assert.ok(first >= 2, `${first}`)
  const next = async (who: string) => {
    api.who = who
    await p.evaluate(press('b'))
    await until(p, shows(`The secret of ${who}`))
    await sleep(300)
  }
  for (const who of ['bob', 'carol', 'dave']) await next(who)
  assert.equal(await p.evaluate('looks()'), first)
  // as a page in place that does not offer it, and then one that does
  const offered = (name: string) =>
    p.evaluate(
      `document.querySelector('[data-i=practice]').dataset.tm = '${name}', document.body.append('x')`,
    )
  await p.evaluate(`window.host = document.querySelector('[data-i=practice]')`)
  await offered('')
  await p.evaluate(
    `host.firstChild.shadowRoot.querySelector('[data-id=b]').click()`,
  )
  api.who = 'erin'
  await p.evaluate(
    `host.firstChild.shadowRoot.querySelector('[data-id=b]').click()`,
  )
  await until(
    p,
    `host.firstChild.shadowRoot.querySelector('.s-site').innerText.includes('secret of erin')`,
  )
  await sleep(300)
  assert.deepEqual(await names(), [])
  await offered('practice')
  await sleep(300)
  assert.deepEqual(await names(), ['next', 'read'])
  assert.match((await call(p, 'read')).text!, /secret of erin/)
})

for (const [what, name, key] of [
  ['rows', 'delete', 'row'],
  ['buttons with the longest label there is', 'pick', 'value'],
] as const)
  test(`fifty ${what} are all explained`, async t => {
    const all = Array.from({ length: 50 }, (_, i) => ({
      id: `00000000-0000-4000-8000-${`${i}`.padStart(12, '0')}`,
      words: `Number ${i} `.padEnd(name === 'pick' ? 120 : 60, 'x'),
    }))
    const { p } = await start(t, {
      data: rows(...all.map((x): [string, string] => [x.id, x.words])),
      open: () =>
        name === 'pick'
          ? all.map((x, i) =>
              button(`g${i}`, x.words, { action: act(name, { value: x.id }) }),
            )
          : [
              n('l', 'list', {
                repeat: { source: 'tasks' },
                children: [
                  n('row', 'box', {
                    children: [
                      n('tt', 'text', {
                        props: {
                          runs: [
                            {
                              text: '',
                              bind: { from: 'item', field: 'title' },
                            },
                          ],
                        },
                      }),
                      button('del', 'Delete', { action: act(name) }),
                    ],
                  }),
                ],
              }),
            ],
    })
    await until(
      p,
      `document.querySelector('#culm-tools').textContent.includes('practice.${name}')`,
    )
    await sleep(300)
    const told = await p.evaluate<string>(
      `document.modelContext.getTools().then(all => { const s = all.find(t => t.name === 'practice.${name}').inputSchema; return (typeof s === 'string' ? JSON.parse(s) : s).properties.${key}.description })`,
    )
    for (const x of all)
      assert.ok(told.includes(`${x.id} = ${x.words}`), x.words)
  })
