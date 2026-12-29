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

const px = (n: number) => ({ n, unit: 'px' as const })
const styled = (n: Node, style: object, more: object = {}): Node =>
  ({ ...n, ...more, style }) as Node

test('the ground of a text is not a fixed bar the page passes under', async () => {
  const later = {
    base: { color: '#606966', hidden: true },
    when: [{ state: 'tab', is: 'b', decl: { hidden: false } }],
  }
  const nearlyWhite = {
    angle: 180,
    stops: [
      { color: '#ffffff', at: 0 },
      { color: '#fefefe', at: 100 },
    ],
  }
  const page = (z: object) => [
    styled(node('fill', 'column'), { base: { height: px(850) } }),
    styled(
      node('t', 'column', [styled(words('grey', 'Grey on white'), later)]),
      { base: { minHeight: px(200), gradient: nearlyWhite } },
      { state: TAB.state },
    ),
    styled(node('bar', 'column', [words('barw', 'Overview')]), {
      base: {
        position: 'fixed',
        inset: { left: px(0), right: px(0), bottom: px(0) },
        height: px(56),
        color: '#ffffff',
        bg: '#13322b',
        ...z,
      },
    }),
  ]
  assert.deepEqual(others(await measure(page({}))), [])
})

test('a close button pulled into the padding of its dialog by its margin is no overflow; past the edge of the dialog it is', async () => {
  const at = async (margin: number) => {
    const close = styled(
      node('x', 'button'),
      {
        base: {
          width: px(44),
          height: px(44),
          minHeight: px(0),
          padding: 0,
          margin: [0, margin, 0, 0],
        },
      },
      {
        props: {
          label: 'Close',
          icon: 'close',
          iconOnly: true,
          opens: 'd',
          command: 'close',
        },
      },
    )
    const top = styled(node('top', 'row', [title('dh'), close]), {
      base: { justify: 'between' },
      phone: { direction: 'row' },
    })
    const d = styled(
      node('d', 'column', [top]),
      { base: { padding: 28, width: px(320) } },
      { props: { layer: 'dialog', closedBy: 'any', labelledBy: 'dh' } },
    )
    return others(await measure([opener('o', 'd'), d]))
  }
  assert.deepEqual(await at(-10), [])
  assert.ok((await at(-40)).some(x => / open:d x$/.test(x)))
})

test('a layer is opened only where a visitor can press what opens it', async () => {
  const menu = styled(dialog('m', [words('mt', 'Overview')]), {
    base: { color: '#eeeeee', bg: '#ffffff' },
    phone: { color: '#111111' },
  })
  const hidden = (style: object) => styled(opener('o', 'm'), style)
  const cells = (r: Report) =>
    r.measured.filter(c => c.state).map(c => `${c.width} ${c.theme}`)
  const over = { widths: [1280, 390] }
  const phone = await measure(
    [
      menu,
      hidden({
        base: { hidden: true },
        phone: { hidden: false, minHeight: px(48) },
      }),
    ],
    {},
    over,
  )
  assert.deepEqual(others(phone), [])
  assert.deepEqual(cells(phone), ['390 light'])
  const never = await measure([menu, hidden({ base: { hidden: true } })])
  assert.deepEqual(cells(never), [])
  assert.deepEqual(never.skipped, [
    'open:m: every button that opens it is hidden at these widths',
    'blocks no state shows: m, o',
  ])
  // a scheme can hide it as well
  const dark = await measure(
    [menu, hidden({ base: { minHeight: px(48) }, dark: { hidden: true } })],
    {},
    { themes: ['light', 'dark'] },
  )
  assert.deepEqual(cells(dark), ['390 light'])
  // and a layer only the dark scheme can open has its layout looked at too
  const night = await measure(
    [
      dialog('m', [low('small')]),
      hidden({ base: { hidden: true }, dark: { hidden: false } }),
    ],
    {},
    { themes: ['light', 'dark'] },
  )
  assert.deepEqual(cells(night), ['390 dark'])
  assert.deepEqual(others(night), ['tap-target open:m small'])
  assert.deepEqual(
    night.findings.filter(f => f.state !== 'default').map(f => f.theme),
    ['dark'],
  )
  // the scheme of a finding is that of its own width: light opens it on the desktop, and only dark on the phone
  const mixed = await measure(
    [
      dialog('m', [low('small')]),
      hidden({ base: { minHeight: px(48) }, phone: { hidden: true } }),
      styled(opener('o2', 'm'), {
        base: { hidden: true, minHeight: px(48) },
        dark: { hidden: false },
      }),
    ],
    {},
    { themes: ['light', 'dark'], widths: [1280, 390] },
  )
  assert.deepEqual(cells(mixed), ['1280 light', '1280 dark', '390 dark'])
  assert.deepEqual(
    mixed.findings
      .filter(f => f.state !== 'default')
      .map(f => `${f.check} ${f.width} ${f.theme} ${f.key.includes('|dark|')}`),
    ['tap-target 390 dark true'],
  )
  // hidden as the page opens for want of a state, not of a width; and in a menu that is shut
  const tab = structuredClone(TAB)
  tab.children![1] = styled(node('two', 'column', [opener('o', 'm')]), {
    base: { hidden: true },
    when: [{ state: 'tab', is: 'b', decl: { hidden: false } }],
  })
  assert.ok(others(await measure([menu, tab])).length === 0)
  assert.ok(
    (await measure([menu, tab])).measured.some(c => c.state === 'open:m'),
  )
  // in tab b, and there on a phone only
  const both = structuredClone(tab)
  both.children![1]!.children![0] = hidden({
    base: { hidden: true },
    phone: { hidden: false, minHeight: px(48) },
  })
  assert.deepEqual(
    cells(await measure([menu, both], {}, over)).filter(c => c !== '390 light'),
    ['1280 light'],
    'the tab at 1280, and the menu on a phone only',
  )
  // one button on a phone, another in tab b at every width
  const two = await measure(
    [
      menu,
      styled(opener('o2', 'm'), {
        base: { hidden: true },
        phone: { hidden: false, minHeight: px(48) },
      }),
      tab,
    ],
    {},
    over,
  )
  assert.deepEqual(
    two.measured.filter(c => c.state === 'open:m').map(c => c.width),
    [1280, 390],
  )
  const shut = await measure([
    menu,
    opener('p', 'outer'),
    dialog('outer', [opener('o', 'm')]),
  ])
  assert.ok(shut.measured.some(c => c.state === 'open:m'))
})

/** White words in a dialog at 1280, dark ones on a phone. */
const pale = (id: string, more: Node[] = []) =>
  dialog(id, [
    ...more,
    styled(words('pale', 'Pale words'), {
      base: { ...WHITE },
      phone: { color: '#111111' },
    }),
  ])
const onPhone = (id: string, opens: string) =>
  styled(opener(id, opens), {
    base: { hidden: true },
    phone: { hidden: false, minHeight: px(48) },
  })

test('a search dialog a key opens is looked at where its button is hidden', async () => {
  const find = (search: object) => [
    onPhone('o', 'd'),
    pale('d', [
      {
        ...node('q', 'field'),
        props: { input: 'search', label: 'Find' },
        style: { base: { minHeight: px(48) } },
      } as Node,
      {
        ...node('hits', 'list', [
          node('hit', 'column', [said('hitt', 'title')]),
        ]),
        props: { search: { field: 'q', ...search } },
      },
    ]),
  ]
  const over = { widths: [1280, 390] }
  const at = async (search: object) =>
    others(await measure(find(search), {}, over)).filter(x => / pale$/.test(x))
  assert.deepEqual(await at({ keys: ['mod+k'] }), ['contrast open:d pale'])
  assert.deepEqual(await at({}), [])
})

test('a dialog of the header is looked at again on a page that opens it at a width where the header does not', async () => {
  const doc = input([words('t', 'Home')]).doc
  doc.header = node('head', 'row', [
    onPhone('go', 'cmd'),
    pale('cmd', [low('c1')]),
  ])
  doc.pages.push({
    ...structuredClone(doc.pages[0]!),
    id: 'more',
    slug: '/more',
    root: node('moreroot', 'column', [opener('po', 'cmd')]),
  })
  assert.deepEqual(validateSite(doc, registry), [])
  const r = await runMeasure(input([], {}, { doc, widths: [1280, 390] }))
  assert.deepEqual(
    r.findings
      .filter(f => f.state === 'open:cmd')
      .map(f => `${f.page} ${f.check} ${f.nodes.join()}`),
    ['home tap-target c1', 'more contrast pale'],
  )
})

test('words over a picture of a live row are judged when the picture is there', async () => {
  const card = (color: string) =>
    styled(
      node('card', 'column', [
        {
          ...styled(node('pic', 'image'), {
            base: {
              position: 'absolute',
              inset: { top: px(0), left: px(0) },
              width: px(300),
              height: px(200),
            },
          }),
          props: { assetId: 'dark.svg', alt: 'A train at night' },
          bind: { src: item('photo') },
        } as Node,
        said('to', 'to', {
          style: { base: { color, position: 'relative', z: 2 } } as never,
        }),
      ]),
      { base: { position: 'relative', minHeight: px(200) } },
    )
  const at = async (color: string) =>
    others(
      await measure([trains([card(color)], {}, LIVE)], LIVE_SITE, {
        data: {
          rows: {
            trains: TRAINS.map(t => ({ ...t, photo: '/assets/dark.svg' })),
          },
        } as never,
        assets: async () => {
          await new Promise(r => setTimeout(r, 400))
          return Buffer.from(
            '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="#111"/></svg>',
          )
        },
      }),
    ).filter(x => x.startsWith('contrast'))
  assert.deepEqual(await at('#ffffff'), [])
  assert.deepEqual(await at('#222222'), ['contrast live:ready to'])
})

test('a dialog wider than the phone is found, and so is what is cut off in one; a row made to scroll in it is not', async () => {
  const wide = { base: { width: px(700), maxWidth: px(900) } }
  const found = async (d: Node) => {
    const r = await measure([opener('o', 'd'), d])
    return r.findings
      .filter(f => f.state === 'open:d')
      .map(f => `${f.check}: ${f.message}`)
  }
  assert.deepEqual(await found(styled(dialog('d', []), wide)), [
    'off-screen: Column "d" is 700 px wide on phone with "d" open (310 past the screen).',
  ])
  const box = styled(node('wide', 'column', [words('w', 'Wide words')]), {
    base: { width: px(700) },
  })
  const [first, ...rest] = await found(dialog('d', [box]))
  assert.match(
    first!,
    /^off-screen: .* is 700 px wide on phone with "d" open \(\d+ past Column .*\)\.$/,
  )
  assert.deepEqual(rest, [])
  const rail = styled(node('rail', 'column', [box]), {
    base: { overflow: 'scroll-x' },
  })
  assert.deepEqual(await found(dialog('d', [rail])), [])
  // a drawing of the page's own is no photo
  const shape = styled(
    node('sh', 'shape'),
    { base: { width: px(700), maxWidth: px(900), height: px(100) } },
    { props: { geometry: { type: 'ellipse' }, fill: '#335566' } },
  )
  assert.equal((await found(dialog('d', [shape]))).length, 1)
  const enlarged = styled(
    node('zoom', 'image'),
    { base: { width: px(700), maxWidth: px(900), height: px(500) } },
    { props: { assetId: 'a.png', alt: 'A jumper, enlarged' } },
  )
  assert.deepEqual(await found(dialog('d', [enlarged])), [])
})

test('an accepted contrast covers another state down to 3:1 and not below, and of several states the worst is said', async () => {
  const text = (accept: object, colours: string[]) =>
    styled(
      words('x', 'Words'),
      {
        base: { color: colours[0], bg: '#ffffff' },
        when: colours.slice(1).map((color, i) => ({
          state: 'tab',
          is: 'bc'[i],
          decl: { color },
        })),
      },
      {
        ...accept,
        state: [
          {
            name: 'tab',
            values: ['a', 'b', 'c'].slice(0, colours.length),
            initial: 'a',
          },
        ],
      },
    )
  const rows = async (n: Node) =>
    (await measure([n])).findings
      .filter(f => f.check === 'contrast')
      .map(f => [f.state, f.observed, f.accepted !== undefined])
  const kept = { accept: { contrast: 'A quiet label.' } }
  assert.deepEqual(await rows(text(kept, ['#888888', '#fafafa'])), [
    ['default', 3.5, true],
    ['state:tab=b', 1, false],
  ])
  assert.deepEqual(await rows(text(kept, ['#888888', '#808080'])), [
    ['default', 3.5, true],
  ])
  // a little worse and over the floor: covered, and named with its state
  assert.deepEqual(await rows(text(kept, ['#888888', '#8c8c8c'])), [
    ['default', 3.5, true],
    ['state:tab=b', 3.3, true],
  ])
  assert.deepEqual(await rows(text(kept, ['#888888', '#999999'])), [
    ['default', 3.5, true],
    ['state:tab=b', 2.8, false],
  ])
  assert.deepEqual(await rows(text({}, ['#111111', '#888888', '#fafafa'])), [
    ['state:tab=c', 1, false],
  ])
})

test('no button is pressed: one of a row that also follows a link fills its sheet and goes nowhere', async () => {
  const go = {
    on: [{ on: 'click', do: { goTo: { url: 'https://example.com/x' } } }],
  }
  const r = await measure([
    trains([said('to', 'to'), details(go as never)]),
    sheet([
      title('sheeth'),
      said('note', 'secretNote', { style: { base: WHITE } }),
    ]),
  ])
  assert.deepEqual(
    others(r).filter(x => x.includes('open:')),
    ['contrast open:sheet note'],
  )
  assert.deepEqual(r.blocked, [])
})

test('with no time left the states are named, with how to ask for them, and their faults are not new to a later measure', async () => {
  const made = input([TAB])
  const none = await runMeasure({ ...made, until: performance.now() })
  assert.deepEqual(others(none), [])
  assert.deepEqual(none.late, ['home state:tab=b'])
  assert.deepEqual(none.skipped.slice(0, 1), [
    'no time was left for 1 states: "home" (state:tab=b). Measure one width at a time, such as widths: [390]',
  ])
  const all = await runMeasure({ ...made, until: performance.now() + 60_000 })
  assert.equal(all.late, undefined)
  assert.deepEqual(others(all), ['contrast state:tab=b two'])
  assert.deepEqual(compareReports(none, all, made.doc).added, [])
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
    await p.evaluate(
      `(u=>u.replaceWith(u.cloneNode(true)))(document.querySelector('ul'))`,
    )
    assert.equal(
      await fill(HANDS.replace('clearTimeout(){},', '')),
      'the measure gives the page scripts no window.clearTimeout',
    )
  } finally {
    await p.close()
  }
})
