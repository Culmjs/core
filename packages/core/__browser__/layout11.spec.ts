import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import test, { type TestContext } from 'node:test'
import {
  compilePage,
  type Decl,
  type Node,
  type SiteDocument,
} from '../src/index.ts'
import { node, sampleRegistry, siteWith, text } from '../__tests__/kit.ts'
import { openBrowser } from '../../tools/src/measure/browser.ts'

const px = (n: number) => ({ n, unit: 'px' }) as const
/** The page in a browser, and the box of a block on it. */
async function open(
  t: TestContext,
  nodes: Node[],
  o: { w?: number; doc?: Partial<SiteDocument> } = {},
) {
  const page = compilePage(siteWith(nodes, o.doc), 'home', {
    registry: sampleRegistry(),
  })
  assert.ok(page.ok, JSON.stringify(!page.ok && page.problems))
  const files = new Map(
    (page.assets ?? []).map(a => [`/${a.path}` as string, a.content] as const),
  )
  const server = createServer((req, res) => {
    const js = files.get(req.url!)
    res
      .setHeader('content-type', js ? 'text/javascript' : 'text/html')
      .end(js ?? page.html)
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  t.after(async () => {
    await b.browser.close()
    server.close()
    server.closeAllConnections()
  })
  const p = await b.browser.newPage()
  await p.unblock()
  await p.setViewport(o.w ?? 1200, 800)
  const { port } = server.address() as AddressInfo
  assert.ok((await p.goto(`http://127.0.0.1:${port}/`, 15000)).ok)
  const box = (what: string) =>
    p.evaluate<{ x: number; y: number; w: number; h: number; r: number }>(
      `(()=>{const r=document.querySelector(${JSON.stringify(what)}).getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,r:r.right}})()`,
    )
  const press = (label: string) =>
    p.evaluate(
      `[...document.querySelectorAll('button')].find(b=>b.textContent==='${label}').click()`,
    )
  return { p, box, press }
}
const styled = (n: Node, base: Decl, more: Node['style'] = {}): Node => ({
  ...n,
  style: { ...n.style, base, ...more },
})
const button = (id: string, label: string, on: Node['on']): Node => ({
  id,
  kind: 'button',
  name: id,
  slot: {},
  props: { label },
  on,
})
const opener = button('go', 'Open', [{ on: 'click', do: { open: 'dlg' } }])
const dialog = (base: Decl): Node => ({
  ...styled(node('dlg', 'column', [text('dt', 'Bag')]), {
    width: px(300),
    ...base,
  }),
  props: { layer: 'dialog', labelledBy: 'dt' },
})

test('a dialog with a place sits at that side, in both directions', async t => {
  for (const [place, x] of [
    ['end', 900],
    ['start', 0],
    ['center', 450],
  ] as const) {
    const r = await open(t, [opener, dialog({ place })])
    await r.press('Open')
    assert.equal((await r.box('dialog')).x, x, place)
  }
  const r = await open(t, [opener, dialog({ place: 'end' })], {
    doc: { languages: [{ code: 'fa', dir: 'rtl' }] },
  })
  await r.press('Open')
  assert.equal((await r.box('dialog')).x, 0)
})

test('a margin beside a place keeps its distance from that side', async t => {
  const r = await open(t, [opener, dialog({ place: 'end', margin: 20 })])
  await r.press('Open')
  assert.equal((await r.box('dialog')).r, 1180)
})

test('a dialog held to one side by inset opens at that side', async t => {
  const r = await open(t, [
    opener,
    dialog({ inset: { top: px(0), right: px(0), bottom: px(0) }, margin: 0 }),
  ])
  await r.press('Open')
  assert.equal((await r.box('dialog')).r, 1200)
})

test('under centreMaxWidth an anchored layer with a max width opens at its button', async t => {
  const r = await open(
    t,
    [
      opener,
      {
        ...styled(node('dlg', 'column', [text('dt', 'Hi')]), {
          maxWidth: px(300),
          anchor: { side: 'bottom', align: 'start' },
        } as Decl),
        props: { layer: 'popover-auto' },
      },
    ],
    { doc: { centreMaxWidth: true } },
  )
  await r.press('Open')
  const [b, l] = [await r.box('button'), await r.box('[popover]')]
  assert.ok(Math.abs(b.x - l.x) < 2, `${b.x} ${l.x}`)
})

test('the phone layer wins over a `when` on a site value, as over one on a local state', async t => {
  const r = await open(
    t,
    [
      button('go', 'Rail', [{ on: 'click', do: { value: 'nav', to: 'rail' } }]),
      styled(
        node('bx', 'box', [text('bt', 'x')]),
        { width: px(200) },
        {
          when: [{ state: 'site.nav', is: 'rail', decl: { width: px(60) } }],
          phone: { width: px(300) },
        },
      ),
    ],
    {
      w: 390,
      doc: {
        values: [{ name: 'nav', type: 'text', initial: 'open', keep: 'view' }],
      },
    },
  )
  await r.press('Rail')
  assert.equal(
    await r.p.evaluate(`document.documentElement.getAttribute('data-v-nav')`),
    'rail',
  )
  assert.equal((await r.box('div:has(>p)')).w, 300)
})

test('align on a row places blocks that carry the slot every added block carries', async t => {
  const r = await open(t, [
    styled(
      node('rw', 'row', [
        {
          ...node('bx', 'box', [text('bt', 'x')]),
          slot: { grow: 0, align: 'stretch' },
        },
      ]),
      { align: 'center', height: px(200) },
    ),
  ])
  const b = await r.box('div:has(>p)')
  const row = await r.box('div:has(>div>p)')
  assert.ok(b.h < 100, String(b.h))
  assert.ok(Math.abs(b.y + b.h / 2 - (row.y + row.h / 2)) < 1)
})

test('equal fr columns stay equal beside a block with an aspect', async t => {
  const r = await open(t, [
    {
      ...styled(
        node('gr', 'grid', [
          node(
            'a',
            'column',
            Array.from({ length: 30 }, (_, i) => text(`l${i}`, 'line')),
          ),
          styled(node('pic', 'box', []), { aspect: 1.5 }),
        ]),
        { columns: [{ fr: 1 }, { fr: 1 }] },
      ),
      props: { cols: 2 },
    },
  ])
  const [a, b] = [await r.box('div:has(>p)'), await r.box('div:has(>p) + div')]
  assert.equal(a.w, 600)
  assert.equal(b.w, 600)
})

test('a tablet count equal to the desktop one keeps the widths of the columns', async t => {
  const r = await open(
    t,
    [
      {
        ...styled(node('gr', 'grid', [text('a', 'a'), text('b', 'b')]), {
          columns: [{ n: 56, unit: 'px' }, { fr: 1 }],
        }),
        props: { cols: 2, tabletCols: 2, phoneCols: 2 },
      },
    ],
    { w: 390 },
  )
  assert.equal((await r.box('div:has(>p)>p')).w, 56)
})

test('centreMaxWidth centres a form and a list with a max width, as a box', async t => {
  const at = (n: Node) => styled(n, { maxWidth: px(400) })
  const r = await open(
    t,
    [
      node('c', 'column', [
        at(node('fm', 'form', [button('s', 'Send', undefined)])),
        at(node('li', 'list', [node('i', 'row', [text('it', 'item')])])),
      ]),
    ],
    { doc: { centreMaxWidth: true } },
  )
  assert.equal((await r.box('form')).x, 400)
  assert.equal((await r.box('form + *')).x, 400)
})
