// The states of a page a measure looks at besides the one it opens in: an open layer, a chosen value, a live list with its rows.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { validateSite, type Node, type SiteDocument } from '@culmjs/core'
import { compareReports, type Report } from '@culmjs/core/measure'
import { node, siteWith } from '../../core/__tests__/kit.ts'
import {
  details,
  item,
  LIVE,
  LIVE_SITE,
  registry,
  said,
  sheet,
  TRAINS,
  trains,
} from '../../core/__tests__/rowsKit.ts'
import { openBrowser, type Browser, type Page } from '../src/measure/browser.ts'
import { runMeasure, type MeasureInput } from '../src/measure/run.ts'
import { HANDS } from '../src/measure/states.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const words = (id: string, text: string, more: Partial<Node> = {}): Node => ({
  ...node(id, 'text'),
  props: { level: 'p', runs: [{ text }] },
  ...more,
})
/** A button 30 px high: too low for a finger on a phone. */
const low = (id: string, props: object = {}): Node => ({
  ...node(id, 'button'),
  props: { label: 'Go now', ...props },
  style: {
    base: {
      height: { n: 30, unit: 'px' },
      padding: [0, 12, 0, 12],
      size: 14,
      minHeight: { n: 0, unit: 'px' },
    },
  } as Node['style'],
})
const title = (id: string): Node => ({
  ...node(id, 'text'),
  props: { level: 'h2', runs: [{ text: 'A title' }] },
})
const dialog = (id: string, children: Node[]): Node => ({
  ...node(id, 'column', [title(`${id}h`), ...children]),
  props: { layer: 'dialog', closedBy: 'any' },
})
const opener = (id: string, opens: string): Node => ({
  ...node(id, 'button'),
  props: { label: 'Open it', opens, command: 'show-modal' },
  style: { base: { minHeight: { n: 48, unit: 'px' } } } as Node['style'],
})
const WHITE = { color: '#ffffff', bg: '#ffffff' } as const

const input = (
  children: Node[],
  site: Partial<SiteDocument> = {},
  over: Partial<MeasureInput> = {},
): MeasureInput => {
  const doc = siteWith(children, site)
  assert.deepEqual(validateSite(doc, registry), [])
  return {
    doc,
    registry,
    data: { rows: { trains: TRAINS } } as never,
    revision: 0,
    browser,
    states: true,
    themes: ['light'],
    widths: [390],
    ...over,
  }
}
const measure = async (...a: Parameters<typeof input>): Promise<Report> => {
  const r = await runMeasure(input(...a))
  assert.deepEqual(r.incomplete, [])
  return r
}
/** `check state nodes` of what the opening state does not have. */
const others = (r: Report) =>
  r.findings
    .filter(f => f.state !== 'default')
    .map(f => `${f.check} ${f.state} ${f.nodes.join()}`)

const TAB: Node = {
  ...node('tabs', 'column', [
    words('one', 'The first words'),
    words('two', 'The second words', {
      style: { base: { when: undefined } } as never,
    }),
  ]),
  state: [{ name: 'tab', values: ['a', 'b'], initial: 'a' }],
}
TAB.children![1]!.style = {
  base: { ...WHITE, hidden: true },
  when: [{ state: 'tab', is: 'b', decl: { hidden: false } }],
}

test('a text only another value of a state shows is judged in that state, once, and not while states are off', async () => {
  const r = await measure([TAB])
  assert.deepEqual(others(r), ['contrast state:tab=b two'])
  const f = r.findings.find(x => x.state !== 'default')!
  assert.match(f.message, /at 1:1 .*\(when tab is b\)\.$/)
  assert.deepEqual(
    r.measured.filter(c => c.state),
    [
      {
        page: 'home',
        width: 390,
        theme: 'light',
        dir: 'ltr',
        state: 'state:tab=b',
      },
    ],
  )
  assert.deepEqual(r.skipped, [])
  const off = await measure([TAB], {}, { states: false })
  assert.deepEqual(others(off), [])
  assert.deepEqual(off.skipped, ['state:tab=b'])
})

test('small buttons in a dialog of the header are found once, on the first page, and nothing behind the dialog is', async () => {
  const doc = input([words('t', 'Home')]).doc
  doc.header = node('head', 'row', [
    opener('go', 'cmd'),
    dialog('cmd', [low('c1'), low('c2')]),
  ])
  doc.pages.push({
    ...structuredClone(doc.pages[0]!),
    id: 'more',
    slug: '/more',
    root: node('moreroot', 'column', [words('m', 'More')]),
  })
  assert.deepEqual(validateSite(doc, registry), [])
  const r = await runMeasure(input([], {}, { doc }))
  assert.deepEqual(others(r), [
    'tap-target open:cmd c1',
    'tap-target open:cmd c2',
  ])
  assert.deepEqual([...new Set(r.findings.map(f => f.page))], ['home'])
  assert.match(
    r.findings.find(f => f.nodes[0] === 'c1')!.message,
    / x 30 px on phone with "cmd" open; a tap target needs 44 x 44\.$/,
  )
})

test('a text a site value shows is judged with that value', async () => {
  const r = await measure(
    [
      words('next', 'Your next visit is on Monday', {
        style: {
          base: { ...WHITE, hidden: true },
          when: [{ state: 'site.signed', is: 'yes', decl: { hidden: false } }],
        },
      }),
    ],
    {
      values: [{ name: 'signed', type: 'text', initial: 'no', keep: 'view' }],
    },
  )
  assert.deepEqual(others(r), ['contrast value:signed=yes next'])
})

test('a live list is filled with its sample rows by the live script; its rows are judged and dressed by their data', async () => {
  const list = trains(
    [
      { ...low('pick'), bind: { label: item('code') } },
      said('late', 'to', {
        style: {
          base: {},
          when: [{ state: 'item.status', is: 'Delayed', decl: WHITE }],
        },
      }),
    ],
    {},
    LIVE,
  )
  const r = await measure([list], LIVE_SITE)
  assert.deepEqual(others(r).sort(), [
    'contrast live:ready late',
    'tap-target live:ready pick',
  ])
  assert.match(
    r.findings.find(f => f.nodes[0] === 'pick')!.message,
    /with its sample rows/,
  )
  const none = await runMeasure(
    input([list], LIVE_SITE, { data: { rows: { trains: [] } } }),
  )
  assert.deepEqual(others(none), [])
  assert.deepEqual(none.skipped, [
    'live:ready on "trains": it has no sample rows. Give its repeat a source, a file in data/.',
  ])
})

test('a sheet that a button of a row fills is judged with the words of that row, from rows in the page and live ones', async () => {
  for (const [more, site] of [
    [{}, {}],
    [LIVE, LIVE_SITE],
  ] as const) {
    const r = await measure(
      [
        trains([said('to', 'to'), details()], {}, more),
        sheet([
          title('sheeth'),
          said('note', 'secretNote', { style: { base: WHITE } }),
        ]),
      ],
      site,
    )
    assert.deepEqual(
      others(r).filter(x => x.includes('open:')),
      ['contrast open:sheet note'],
      JSON.stringify([others(r), r.skipped]),
    )
  }
})

test('a block inside a dialog that only a state shows is judged with both, and a layer in a layer with both open', async () => {
  const inner = dialog('inner', [low('deep')])
  const r = await measure([
    opener('o1', 'outer'),
    dialog('outer', [opener('o2', 'inner'), inner, structuredClone(TAB)]),
  ])
  assert.deepEqual(others(r).sort(), [
    'contrast state:tab=b two',
    'tap-target open:inner deep',
  ])
  assert.match(
    r.findings.find(f => f.nodes[0] === 'two')!.message,
    /\(with "outer" open, when tab is b\)\.$/,
  )
})

/** The browser, keeping the page's HTML as it opened and as it was closed, and what it asked for. */
const watched = () => {
  const seen = { before: '', after: '', blocked: [] as string[], open: -1 }
  const html = (p: Page) =>
    p.evaluate<string>('document.documentElement.outerHTML')
  const b: Browser = {
    ...browser,
    newPage: async () => {
      const p = await browser.newPage()
      const { goto, close } = p
      p.goto = async (...a) => {
        const r = await goto.apply(p, a)
        seen.before = await html(p)
        return r
      }
      p.close = async () => {
        seen.after = await html(p)
        seen.open = await p.evaluate<number>(
          `document.querySelectorAll('dialog[open],:popover-open,details[open]').length`,
        )
        seen.blocked.push(...p.blocked)
        await close.apply(p)
      }
      return p
    },
  }
  return { b, seen }
}

test('the page is as it was after every state, and nothing left it', async () => {
  const { b, seen } = watched()
  const rows = trains([said('to', 'to'), details()], {}, LIVE)
  const r = await runMeasure(
    input(
      [
        structuredClone(TAB),
        opener('o1', 'box'),
        dialog('box', [low('b1')]),
        {
          ...node('more', 'details', [words('inside', 'Hidden words')]),
          props: { summary: 'More' },
        },
        rows,
        sheet([title('sheeth'), said('note', 'secretNote')]),
        words('count', '', {
          props: {
            level: 'p',
            runs: [{ text: '', bind: { from: 'value', field: 'train' } }],
          },
          style: {
            base: {},
            when: [
              { state: 'site.train', is: 'n1', decl: { color: '#aa0000' } },
            ],
          },
        }),
      ],
      LIVE_SITE,
      { browser: b, widths: [1280, 390], themes: ['light', 'dark'] },
    ),
  )
  assert.deepEqual(r.incomplete, [])
  const looked = new Set(r.measured.map(c => c.state))
  assert.deepEqual([...looked].sort(), [
    'live:ready',
    'open:box',
    'open:more',
    'open:sheet',
    'state:tab=b',
    'value:train=n1',
    undefined,
  ])
  assert.deepEqual(r.skipped, [])
  assert.ok(seen.before.includes('data-id="trains"'))
  assert.equal(seen.after, seen.before)
  assert.equal(seen.open, 0)
  assert.deepEqual(seen.blocked, [])
  assert.deepEqual(r.blocked, [])
})

test('a finding of a state is not fixed by a measure that did not look at it', async () => {
  const made = input([TAB])
  const old = await runMeasure(made)
  const of = (r: Report) =>
    compareReports(old, r, made.doc)
      .was.filter(w => w.finding.state !== 'default')
      .map(w => w.status)
  assert.deepEqual(of(await runMeasure({ ...made, states: false })), [
    'unchecked',
  ])
  const right = structuredClone(TAB)
  right.children![1]!.style!.base = { hidden: true }
  assert.deepEqual(of(await runMeasure(input([right]))), ['fixed'])
})

test('of 33 states one is left out and said', async () => {
  const states = [0, 1, 2].map(i => ({
    ...words(`t${i}`, 'Words'),
    state: [
      {
        name: `s${i}`,
        values: Array.from({ length: 12 }, (_, v) => `v${v}`),
        initial: 'v0',
      },
    ],
  }))
  const r = await measure(states)
  assert.deepEqual(r.skipped, ['state:s2=v11'])
  assert.equal(r.measured.filter(c => c.state).length, 32)
})

// A later live script that reads one more member of the window stops here, by name: without this the rows would be missing and nothing said so.
test('the page scripts find what they need on the window a measure gives them, and a member it lacks is named', async () => {
  const list = trains([said('to', 'to')], {}, LIVE)
  assert.deepEqual((await measure([list], LIVE_SITE)).skipped, [])
  const p = await browser.newPage()
  try {
    await p.setScripts(true)
    await p.answer(async () => ({
      type: 'text/html',
      body: '<ul data-id="l" data-l=\'{"source":"x","load":"view"}\' data-s-live="loading"><template><li data-l-text="a"></li></template></ul>',
    }))
    await p.goto('https://site.culm.invalid/', 15000)
    const fill = (hands: string) =>
      p.evaluate<string | undefined>(
        `(async()=>{${hands};const why=await __culmStates.fill([{id:'l',rows:[{a:'one'},{a:'two'}]}],[]);const n=document.querySelectorAll('li').length;await __culmStates.empty();return why??n})()`,
      )
    assert.equal(await fill(HANDS), 2)
    await p.evaluate(`document.querySelector('ul')._w=0`)
    assert.equal(
      await fill(HANDS.replace('clearTimeout(){},', '')),
      'the measure gives the page scripts no window.clearTimeout',
    )
  } finally {
    await p.close()
  }
})
