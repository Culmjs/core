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

type Run = (
  p: Page,
  reload: (without?: string) => Promise<void>,
  /** The tools file of the page. */
  file: string,
) => Promise<void>

/** Runs on the page as given, which loads page.js or list-tools.js, then with an action of the other half after it, which loads tools.js. */
async function open(nodes: Node[], run: Run, b: Browser = browser) {
  const file = await openOne(nodes, run, b)
  if (file === '_culm/tools.js') return
  const other: Node[] =
    file === '_culm/page.js'
      ? [rows(), btn('zzb', [click({ filter: 'rows' })])]
      : [btn('zzb', [click({ copy: 'address' })])]
  assert.equal(await openOne([...nodes, ...other], run, b), '_culm/tools.js')
}

async function openOne(nodes: Node[], run: Run, b: Browser) {
  const r = compilePage(siteWith(nodes), 'home', {
    registry: itemsRegistry(),
    mode: 'live',
    data: { rows: { items: ITEMS } },
  })
  assert.ok(r.ok, JSON.stringify(r.problems))
  const files = new Map((r.assets ?? []).map(a => [url + a.path, a.content]))
  assert.equal(files.size, 1)
  const file = [...files.keys()][0]!.slice(url.length)
  const p = await b.newPage()
  // the page again, with one of its files not answered
  const reload = async (without?: string) => {
    await p.answer(async u =>
      u === url
        ? { type: 'text/html', body: r.html }
        : files.has(u) && u !== url + without
          ? { type: 'text/javascript', body: files.get(u)! }
          : u === url + 'favicon.ico'
            ? { type: 'image/x-icon', body: '' }
            : undefined,
    )
    assert.ok((await p.goto(url, 15000)).ok)
  }
  try {
    await p.setViewport(800, 600)
    await p.setScheme('light')
    await p.setReducedMotion(false)
    await reload()
    await run(p, reload, file)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
  return file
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
/** The titles of the rows the visitor sees, top to bottom. */
const shown = (p: Page) =>
  js<string>(
    p,
    `JSON.stringify([...document.getElementById('w-rows').children].filter(r => r.offsetParent !== null).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map(r => r.textContent))`,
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

test('a list that shows its first rows and has only filter buttons shows every row once its script runs, as in 0.0.1-beta.3', async () => {
  await open(
    [
      rows({ chunk: 2, showFirst: true }),
      btn('fai', [click({ filter: 'rows' })], { tag: 'ai' }),
      btn('fall', [click({ filter: 'rows' })]),
    ],
    async p => {
      assert.deepEqual(await shown(p), ['One', 'Two', 'Three', 'Four', 'Five'])
      await press(p, 'click:filter:w-rows')
      assert.deepEqual(await shown(p), ['One', 'Three'])
      await js(
        p,
        `document.querySelectorAll('[data-s-on="click:filter:w-rows"]')[1].click()`,
      )
      assert.deepEqual(await shown(p), ['One', 'Two', 'Three', 'Four', 'Five'])
      // a page opened on a filter starts filtered
      assert.ok((await p.goto('about:blank', 15000)).ok)
      assert.ok((await p.goto(url + '#tag=ai', 15000)).ok)
      assert.deepEqual(await shown(p), ['One', 'Three'])
    },
  )
})

test('leaving an in-page anchor for the bare address keeps the rows more has shown', async () => {
  await open(
    [
      rows({ chunk: 1 }),
      btn('fall', [click({ filter: 'rows' })]),
      btn('mo', [click({ more: 'rows' })]),
    ],
    async p => {
      await press(p, MO)
      assert.deepEqual(await shown(p), ['One', 'Two'])
      await js(p, `location.hash = '#x'`)
      await js(p, `history.back()`)
      await wait(100)
      assert.equal(await js<string>(p, 'location.hash'), '')
      assert.deepEqual(await shown(p), ['One', 'Two'])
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

const FI = 'click:filter:w-rows'
const pressed = (p: Page, entry: string, i = 0) =>
  js<string | null>(
    p,
    `document.querySelectorAll('[data-s-on="${entry}"]')[${i}].getAttribute('aria-pressed')`,
  )
const pressNth = (p: Page, entry: string, i: number) =>
  js(p, `document.querySelectorAll('[data-s-on="${entry}"]')[${i}].click()`)

test('filter, more and turn share one state per list', async () => {
  const filters = [
    btn('fai', [click({ filter: 'rows' })], { tag: 'ai' }),
    btn('fall', [click({ filter: 'rows' })]),
  ]
  // (a) a filter with more: the first chunk of the matches, aria-pressed, the address
  await open(
    [
      rows({ chunk: 1 }),
      ...filters,
      btn('mo', [click({ more: 'rows' })], { done: 'All shown' }),
    ],
    async p => {
      // the address opens the list on the filter (a page opened on it is the same list)
      assert.ok((await p.goto('about:blank', 15000)).ok)
      assert.ok((await p.goto(url + '#tag=ai', 15000)).ok)
      assert.deepEqual(await shown(p), ['One'])
      assert.equal(await pressed(p, FI, 0), 'true')
      assert.equal(await pressed(p, FI, 1), 'false')
      await press(p, MO)
      await wait(100)
      assert.deepEqual(await shown(p), ['One', 'Three'])
      assert.equal(
        await js<string>(p, `${at(MO)}.getAttribute('aria-disabled')`),
        'true',
      )
      await pressNth(p, FI, 1)
      assert.deepEqual(await shown(p), ['One'])
      assert.equal(
        await js<string | null>(p, `${at(MO)}.getAttribute('aria-disabled')`),
        null,
      )
      assert.equal(await label(p, MO), 'mo')
      assert.equal(await js<string>(p, 'location.hash'), '')
      await js(p, `location.hash = '#tag=ai'`)
      await wait(100)
      assert.deepEqual(await shown(p), ['One'])
      assert.equal(await pressed(p, FI, 0), 'true')
      // (e) an address that points at a place on the page is not a filter
      await press(p, MO)
      await wait(100)
      assert.deepEqual(await shown(p), ['One', 'Three'])
      await js(p, `location.hash = '#x'`)
      await wait(100)
      assert.deepEqual(await shown(p), ['One', 'Three'])
    },
  )
  // an icon with no done words: the button keeps its svg after load and after a click
  await open(
    [
      rows({ chunk: 1 }),
      btn('mo', [click({ more: 'rows' })], { icon: 'mail', iconOnly: true }),
    ],
    async p => {
      const svgs = () =>
        js<number>(p, `${at(MO)}.querySelectorAll('svg').length`)
      assert.equal(await svgs(), 1)
      await press(p, MO)
      await wait(100)
      assert.equal(await svgs(), 1)
    },
  )
  // (b) a window that wraps shows its rows in order
  await open(
    [rows({ chunk: 3 }), btn('pv', [click({ turn: 'rows', by: -1 })])],
    async p => {
      await press(p, 'click:turn:w-rows:-1')
      assert.deepEqual(await shown(p), ['Five', 'One', 'Two'])
    },
  )
  // (c) a turn moves through the rows the filter keeps
  await open(
    [
      rows({ chunk: 1 }),
      btn('fml', [click({ filter: 'rows' })], { tag: 'ml' }),
      btn('nx', [click({ turn: 'rows', by: 1 })]),
    ],
    async p => {
      await press(p, FI)
      assert.deepEqual(await shown(p), ['One'])
      await press(p, 'click:turn:w-rows:1')
      assert.deepEqual(await shown(p), ['Five'])
      await press(p, 'click:turn:w-rows:1')
      assert.deepEqual(await shown(p), ['One'])
    },
  )
})

test('a scheme button says whether it is the chosen one, a toggle does not', async () => {
  // (d)
  await open(
    [
      btn('dk', [click({ scheme: 'dark' })]),
      btn('lt', [click({ scheme: 'light' })]),
      btn('flip', [click({ scheme: 'toggle' })]),
    ],
    async p => {
      const both = () =>
        js<string>(
          p,
          `JSON.stringify([...document.querySelectorAll('[data-s-on^="click:scheme:"]')].map(b => b.getAttribute('aria-pressed')))`,
        ).then(s => JSON.parse(s) as (string | null)[])
      assert.deepEqual(await both(), ['false', 'false', null])
      await press(p, 'click:scheme:dark')
      assert.deepEqual(await both(), ['true', 'false', null])
      // the choice is kept for the origin, so it must not reach the next test
      await js(p, 'localStorage.clear()')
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

const schemeState = (p: Page) =>
  js<string>(
    p,
    `JSON.stringify([document.querySelector('.s-site').className, getComputedStyle(document.documentElement).colorScheme])`,
  ).then(s => JSON.parse(s) as [string, string])

// the one failed request for the tools file is expected; anything else in p.errors (an uncaught throw) fails
const expectOnlyBlockedTools = (p: Page) => {
  assert.equal(p.errors.length, 1, JSON.stringify(p.errors))
  assert.match(p.errors[0], /ERR_BLOCKED_BY_CLIENT.*_culm\/(page|tools)\.js/)
  p.errors.length = 0
}

test('the chosen scheme is on the page before the tools file is there', async () => {
  // (b) the inline restore script reads the choice; the tools file is not answered, so the one failed request is expected
  await open(
    [btn('flip', [click({ scheme: 'toggle' })])],
    async (p, reload, file) => {
      await js(p, `localStorage.setItem('culm-scheme', 'dark')`)
      await reload(file)
      const [cls, cs] = await schemeState(p)
      assert.match(cls, /s-scheme-dark/)
      assert.equal(cs, 'dark')
      assert.equal(p.blocked.at(-1), url + file)
      expectOnlyBlockedTools(p)
      await js(p, 'localStorage.clear()')
    },
  )
})

test('a stored value that is no scheme, or storage that throws, leaves the compiled scheme', async () => {
  // (c)
  const nodes = [btn('flip', [click({ scheme: 'toggle' })])]
  await open(nodes, async (p, reload, file) => {
    await js(p, `localStorage.setItem('culm-scheme', 'sepia')`)
    await reload(file)
    assert.match((await schemeState(p))[0], /s-scheme-auto/)
    expectOnlyBlockedTools(p)
    await js(p, 'localStorage.clear()')
  })
  const denied = await openBrowser({
    initScript: `Object.defineProperty(window,'localStorage',{get(){throw Error('unavailable')}})`,
  })
  assert.ok(denied.ok, JSON.stringify(denied))
  try {
    await open(
      nodes,
      async (p, reload, file) => {
        await reload(file)
        assert.match((await schemeState(p))[0], /s-scheme-auto/)
        expectOnlyBlockedTools(p)
      },
      denied.browser,
    )
  } finally {
    await denied.browser.close()
  }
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

test('a filter picked while more is busy cancels the pending page', async () => {
  await open(
    [
      rows({ chunk: 1 }),
      btn('fai', [click({ filter: 'rows' })], { tag: 'ai' }),
      btn('mo', [click({ more: 'rows' })], { busy: 'Loading' }),
    ],
    async p => {
      await press(p, MO)
      await press(p, FI)
      assert.equal(await label(p, MO), 'mo')
      assert.equal(
        await js<string | null>(p, `${at(MO)}.getAttribute('aria-busy')`),
        null,
      )
      await wait(600)
      assert.deepEqual(await shown(p), ['One'])
      // and the button still pages the filtered list
      await press(p, MO)
      await wait(600)
      assert.deepEqual(await shown(p), ['One', 'Three'])
    },
  )
})

test('a filter leaves a page pending on another list alone', async () => {
  const other: Node = {
    ...node('others', 'list', [node('othersit', 'column', [])]),
    repeat: { source: 'items' },
  }
  await open(
    [
      rows({ chunk: 2 }),
      other,
      btn('mo', [click({ more: 'rows' }), click({ filter: 'others' })], {
        busy: 'Loading',
      }),
    ],
    async p => {
      const both = 'click:more:w-rows click:filter:w-others'
      await press(p, both)
      await wait(600)
      assert.deepEqual(await shown(p), ['One', 'Two', 'Three', 'Four'])
      assert.equal(await label(p, both), 'mo')
      assert.equal(
        await js<string | null>(p, `${at(both)}.getAttribute('aria-busy')`),
        null,
      )
    },
  )
})

const TU = 'click:turn:w-rows:1'
const ULS = `document.getElementById('w-rows')`
/** The list as a strip of 100 px rows with a 10 px gap, 100 px wide, as a carousel is. */
const strip = (p: Page) =>
  js(
    p,
    `(() => { const u = ${ULS}; u.style.cssText = 'display:flex;flex-direction:row;overflow-x:auto;width:100px;column-gap:10px'; for (const r of u.children) r.style.cssText += ';flex:none;width:100px' ; window.dispatchEvent(new Event('resize')) })()`,
  )

test('turn on a strip scrolls by the first visible row and its gap', async () => {
  await open(
    [
      rows(),
      btn('fweb', [click({ filter: 'rows' })], { tag: 'web' }),
      btn('nx', [click({ turn: 'rows', by: 1 })]),
    ],
    async p => {
      await strip(p)
      await js(p, `${ULS}.scrollBy = o => (window.__by = o.left)`)
      // One is filtered out: the hidden first row has no width
      await press(p, FI)
      await press(p, TU)
      assert.equal(await js<number>(p, 'window.__by'), 110)
    },
  )
})

test('a filter starts the strip again at its start edge, left to right and right to left', async () => {
  // two rows stay, so the strip still scrolls (110 px) and only the reset can bring it back to 0
  await open(
    [rows(), btn('fai', [click({ filter: 'rows' })], { tag: 'ai' })],
    async p => {
      await strip(p)
      for (const [dir, x] of [
        ['ltr', 100],
        ['rtl', -100],
      ] as const) {
        await js(
          p,
          `${ULS}.style.direction = '${dir}'; ${ULS}.scrollLeft = ${x}`,
        )
        assert.equal(await js<number>(p, `${ULS}.scrollLeft`), x, dir)
        await press(p, FI)
        assert.equal(await js<number>(p, `${ULS}.scrollLeft`), 0, dir)
      }
    },
  )
})

test('turn buttons are dimmed again after a filter makes the strip fit', async () => {
  await open(
    [
      rows(),
      btn('fweb', [click({ filter: 'rows' })], { tag: 'web' }),
      btn('nx', [click({ turn: 'rows', by: 1 })]),
    ],
    async p => {
      await strip(p)
      await wait(50)
      assert.equal(
        await js<string | null>(p, `${at(TU)}.getAttribute('aria-disabled')`),
        null,
      )
      await press(p, FI)
      assert.equal(
        await js<string | null>(p, `${at(TU)}.getAttribute('aria-disabled')`),
        'true',
      )
    },
  )
})

test('a chunked turn with no matching rows leaves the place at 0', async () => {
  await open(
    [
      rows({ chunk: 1 }),
      btn('fnone', [click({ filter: 'rows' })], { tag: 'zzz' }),
      btn('nx', [click({ turn: 'rows', by: 1 })]),
    ],
    async p => {
      await press(p, FI)
      assert.deepEqual(await shown(p), [])
      await press(p, TU)
      assert.equal(await js<string>(p, `String(${ULS}._f)`), '0')
      await press(p, TU)
      assert.equal(await js<string>(p, `String(${ULS}._f)`), '0')
    },
  )
})

test('more after a wrapped turn focuses the first new row in visual order', async () => {
  await open(
    [
      rows({ chunk: 2 }),
      btn('nx', [click({ turn: 'rows', by: 1 })]),
      btn('mo', [click({ more: 'rows' })]),
    ],
    async p => {
      await press(p, TU)
      await press(p, TU)
      assert.deepEqual(await shown(p), ['Three', 'Four'])
      await press(p, MO)
      // Five and One are new, and Five comes first on the screen
      assert.deepEqual(await shown(p), ['Three', 'Four', 'Five', 'One'])
      assert.equal(
        await js<string>(p, 'document.activeElement.textContent'),
        'Five',
      )
    },
  )
})

test('a turn while more is busy leaves the busy words', async () => {
  await open(
    [
      rows({ chunk: 2 }),
      btn('nx', [click({ turn: 'rows', by: 1 })]),
      btn('mo', [click({ more: 'rows' })], { busy: 'Loading' }),
    ],
    async p => {
      await press(p, MO)
      assert.equal(await label(p, MO), 'Loading')
      await press(p, TU)
      assert.equal(await label(p, MO), 'Loading')
      assert.equal(
        await js<string | null>(p, `${at(MO)}.getAttribute('aria-busy')`),
        'true',
      )
      await wait(600)
      assert.equal(await label(p, MO), 'mo')
      assert.equal(
        await js<string | null>(p, `${at(MO)}.getAttribute('aria-busy')`),
        null,
      )
    },
  )
})

test("a filter on one list leaves a button's more enabled when its turn on another list fits", async () => {
  const other: Node = {
    ...node('others', 'list', [node('othersit', 'column', [])]),
    repeat: { source: 'items' },
  }
  const both = 'click:more:w-rows click:turn:w-others:1'
  await open(
    [
      rows({ chunk: 2 }),
      other,
      btn('all', [click({ filter: 'rows' })]),
      btn('mx', [click({ more: 'rows' }), click({ turn: 'others', by: 1 })]),
    ],
    async p => {
      await wait(50)
      await press(p, 'click:filter:w-rows')
      assert.equal(
        await js<string | null>(p, `${at(both)}.getAttribute('aria-disabled')`),
        null,
      )
      await press(p, both)
      assert.deepEqual(await shown(p), ['One', 'Two', 'Three', 'Four'])
    },
  )
})
