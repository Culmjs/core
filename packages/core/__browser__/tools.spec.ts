import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Node } from '../src/index.ts'
import { itemsRegistry, node, siteWith, text } from '../__tests__/kit.ts'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../tools/src/measure/browser.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const url = 'https://site.culm.invalid/'
const ITEMS = [
  { title: 'One', themes: ['ai', 'ml'] },
  { title: 'Two', themes: ['web'] },
  { title: 'Three', themes: ['ai'] },
  { title: 'Four', themes: [] },
  { title: 'Five', themes: ['ml'] },
]

async function open(nodes: Node[], run: (p: Page) => Promise<void>) {
  const r = compilePage(siteWith(nodes), 'home', {
    registry: itemsRegistry(),
    mode: 'live',
    data: { rows: { items: ITEMS } },
  })
  assert.ok(r.ok, JSON.stringify(r.problems))
  const files = new Map((r.assets ?? []).map(a => [url + a.path, a.content]))
  assert.ok(files.has(url + '_culm/tools.js'))
  const p = await browser.newPage()
  try {
    await p.answer(async u =>
      u === url
        ? { type: 'text/html', body: r.html }
        : files.has(u)
          ? { type: 'text/javascript', body: files.get(u)! }
          : u === url + 'favicon.ico'
            ? { type: 'image/x-icon', body: '' }
            : undefined,
    )
    await p.setViewport(800, 600)
    await p.setScheme('light')
    await p.setReducedMotion(false)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

const rows = (props: Node['props'] = {}): Node => ({
  ...node('rows', 'list', [
    {
      ...node('rowsit', 'column', [
        text('rowstt', '', {
          props: {
            level: 'p',
            runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
          },
        }),
      ]),
      bind: { tag: { from: 'item', field: 'themes' } },
    },
  ]),
  repeat: { source: 'items' },
  props,
})
const btn = (id: string, on: unknown[], props: Node['props'] = {}): Node => ({
  ...node(id, 'button'),
  props: { label: id, ...props },
  on: on as Node['on'],
})
const click = (d: object) => ({ on: 'click', do: d })

const js = <T>(p: Page, expr: string) => p.evaluate<T>(expr)
/** A button or bar by its one `data-s-on` entry: only the targets of an action carry an id. */
const at = (entry: string) => `document.querySelector('[data-s-on="${entry}"]')`
const press = (p: Page, entry: string) => js(p, `${at(entry)}.click()`)
const label = (p: Page, entry: string) =>
  js<string>(p, `${at(entry)}.textContent`)
/** The titles of the rows the visitor sees. */
const shown = (p: Page) =>
  js<string>(
    p,
    `JSON.stringify([...document.getElementById('w-rows').children].filter(r => r.offsetParent !== null).map(r => r.textContent))`,
  ).then(s => JSON.parse(s) as string[])
const CP = 'click:copy:w-quote'
const MO = 'click:more:w-rows'
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
/** Stands in for the clipboard: a write resolves and is recorded, or is refused as without permission. */
const clipboard = (p: Page, allowed: boolean) =>
  js(
    p,
    `Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: t => ${
      allowed
        ? '(window.__copied = t, Promise.resolve())'
        : "Promise.reject(new DOMException('denied', 'NotAllowedError'))"
    } } })`,
  )

test('copy puts the block words on the clipboard and shows done for two seconds', async () => {
  const nodes: Node[] = [
    text('quote', 'Words to copy'),
    btn('cp', [click({ copy: 'quote' })], { done: 'Copied', icon: 'star' }),
    btn('ca', [click({ copy: 'address' })], { done: 'Copied' }),
  ]
  await open(nodes, async p => {
    await clipboard(p, true)
    await press(p, CP)
    await wait(50)
    assert.equal(await js<string>(p, 'window.__copied'), 'Words to copy')
    assert.equal(await label(p, CP), 'Copied')
    // the words are written into the label, so the icon stays
    assert.equal(
      await js<number>(p, `${at(CP)}.querySelectorAll('svg').length`),
      1,
    )
    await wait(2100)
    assert.equal(await label(p, CP), 'cp')
    await press(p, 'click:copy:address')
    await wait(50)
    assert.equal(await js<string>(p, 'window.__copied'), url)
  })
  // without permission nothing changes and no done words show
  await open(nodes, async p => {
    await clipboard(p, false)
    await press(p, CP)
    await wait(300)
    assert.equal(await label(p, CP), 'cp')
  })
})

test('filter shows the rows whose tag has the button tag, and all for a button with none', async () => {
  await open(
    [
      rows(),
      btn('fai', [click({ filter: 'rows' })], { tag: 'ai' }),
      btn('fall', [click({ filter: 'rows' })]),
    ],
    async p => {
      assert.deepEqual(await shown(p), ['One', 'Two', 'Three', 'Four', 'Five'])
      await press(p, 'click:filter:w-rows')
      assert.deepEqual(await shown(p), ['One', 'Three'])
      assert.equal(await js<string>(p, 'location.hash'), '#tag=ai')
      // the address keeps the filter, and a page opened on it starts filtered
      assert.ok((await p.goto('about:blank', 15000)).ok)
      assert.ok((await p.goto(url + '#tag=ai', 15000)).ok)
      assert.deepEqual(await shown(p), ['One', 'Three'])
      await js(
        p,
        `document.querySelectorAll('[data-s-on="click:filter:w-rows"]')[1].click()`,
      )
      assert.deepEqual(await shown(p), ['One', 'Two', 'Three', 'Four', 'Five'])
    },
  )
})

test('more reveals the next chunk, says busy and then done', async () => {
  await open(
    [
      rows({ chunk: 2 }),
      btn('mo', [click({ more: 'rows' })], {
        busy: 'Loading',
        done: 'All shown',
      }),
    ],
    async p => {
      assert.deepEqual(await shown(p), ['One', 'Two'])
      await press(p, MO)
      assert.equal(await label(p, MO), 'Loading')
      await wait(600)
      assert.deepEqual(await shown(p), ['One', 'Two', 'Three', 'Four'])
      assert.equal(await label(p, MO), 'mo')
      await press(p, MO)
      await wait(600)
      assert.deepEqual(await shown(p), ['One', 'Two', 'Three', 'Four', 'Five'])
      assert.equal(await label(p, MO), 'All shown')
      assert.equal(
        await js<string>(p, `${at(MO)}.getAttribute('aria-disabled')`),
        'true',
      )
    },
  )
})

test('turn moves a chunked list one row, wrapping at the end', async () => {
  for (const props of [
    { chunk: 1 },
    { chunk: 1, showFirst: true },
  ] as Node['props'][])
    await open(
      [
        rows(props),
        btn('nx', [click({ turn: 'rows', by: 1 })]),
        btn('pv', [click({ turn: 'rows', by: -1 })]),
      ],
      async p => {
        assert.deepEqual(await shown(p), ['One'], JSON.stringify(props))
        await press(p, 'click:turn:w-rows:1')
        assert.deepEqual(await shown(p), ['Two'])
        for (let i = 0; i < 3; i++) await press(p, 'click:turn:w-rows:1')
        assert.deepEqual(await shown(p), ['Five'])
        await press(p, 'click:turn:w-rows:1')
        assert.deepEqual(await shown(p), ['One'])
        await press(p, 'click:turn:w-rows:-1')
        assert.deepEqual(await shown(p), ['Five'])
      },
    )
})

test('scheme toggle flips the colour scheme of the page and survives a reload', async () => {
  const scheme = (p: Page) =>
    js<string>(
      p,
      `JSON.stringify([getComputedStyle(document.documentElement).colorScheme, document.querySelector('.s-site').className, getComputedStyle(document.querySelector('.s-site')).backgroundColor])`,
    ).then(s => JSON.parse(s) as [string, string, string])
  await open(
    [
      btn('flip', [click({ scheme: 'toggle' })]),
      btn('auto', [click({ scheme: 'auto' })]),
    ],
    async p => {
      const [, cls0, bg0] = await scheme(p)
      assert.match(cls0, /s-scheme-auto/)
      await press(p, 'click:scheme:toggle')
      const [cs, cls, bg] = await scheme(p)
      assert.equal(cs, 'dark')
      assert.match(cls, /s-scheme-dark/)
      assert.notEqual(bg, bg0)
      assert.ok((await p.goto(url, 15000)).ok)
      const again = await scheme(p)
      assert.equal(again[0], 'dark')
      assert.match(again[1], /s-scheme-dark/)
      await press(p, 'click:scheme:toggle')
      assert.equal((await scheme(p))[0], 'light')
      await press(p, 'click:scheme:auto')
      assert.match((await scheme(p))[1], /s-scheme-auto/)
    },
  )
})

test('progress sizes a bar to how far the reader is through the page', async () => {
  const px = (n: number) => ({ n, unit: 'px' }) as const
  await open(
    [
      {
        ...node('bar', 'box'),
        on: [{ on: 'scroll', do: { progress: 'page' } }],
        style: { base: { height: px(4) } } as Node['style'],
      },
      ...['t1', 't2'].map(id => ({
        ...node(id, 'box'),
        style: { base: { height: px(1500) } } as Node['style'],
      })),
    ],
    async p => {
      const width = () =>
        js<string>(
          p,
          `new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(${at('scroll:progress:page')}.style.width))))`,
        ).then(parseFloat)
      assert.equal(await width(), 0)
      await js(
        p,
        `window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) / 2)`,
      )
      const half = await width()
      assert.ok(Math.abs(half - 50) < 3, String(half))
    },
  )
})
