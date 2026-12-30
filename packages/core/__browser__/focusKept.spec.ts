import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import test, { type TestContext } from 'node:test'
import { compilePage, type Node, type SiteDocument } from '../src/index.ts'
import { node, sampleRegistry, siteWith, text } from '../__tests__/kit.ts'
import { openBrowser, type Page } from '../../tools/src/measure/browser.ts'

type Key = Parameters<Page['key']>[0]
async function open(
  t: TestContext,
  nodes: Node[],
  doc: Partial<SiteDocument> = {},
  o: { w?: number; hash?: string } = {},
) {
  const page = compilePage(siteWith(nodes, doc), 'home', {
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
  await p.setViewport(o.w ?? 900, 700)
  const { port } = server.address() as AddressInfo
  assert.ok(
    (await p.goto(`http://127.0.0.1:${port}/${o.hash ?? ''}`, 15000)).ok,
  )
  const press = async (k: Key) => {
    await p.key(k, true)
    await p.key(k, false)
    await p.evaluate('new Promise(r=>setTimeout(r,60))')
  }
  const el = (words: string) =>
    `[...document.querySelectorAll('button,summary,a')].find(e=>e.textContent==='${words}')`
  return {
    p,
    press,
    focus: (words: string) => p.evaluate(`${el(words)}.focus()`),
    now: () =>
      p.evaluate<string>(
        `document.activeElement===document.body?'nothing':document.activeElement.textContent`,
      ),
  }
}
const button = (id: string, more: Partial<Node>): Node => ({
  ...node(id.toLowerCase(), 'button'),
  props: { label: id },
  ...more,
})
const opens = (id: string, layer: string): Node =>
  button(id, { on: [{ on: 'click', do: { open: layer } }] as Node['on'] })

test('a dialog opened from a menu gives the focus back to the button of the menu', async t => {
  const r = await open(t, [
    opens('Help', 'menu'),
    {
      ...node('menu', 'column', [opens('Shortcuts', 'dlg')]),
      props: { layer: 'popover-auto', keys: 'arrows' },
    } as Node,
    {
      ...node('dlg', 'column', [text('dt', 'Keys')]),
      props: { layer: 'dialog', labelledBy: 'dt' },
    } as Node,
  ])
  await r.focus('Help')
  await r.press('Enter')
  await r.focus('Shortcuts')
  await r.press('Enter')
  assert.equal(
    await r.p.evaluate(`document.querySelector('dialog').open`),
    true,
  )
  await r.press('Escape')
  assert.equal(await r.now(), 'Help')
})

test('of two menus that open one dialog, the button of the menu that was used gets the focus', async t => {
  const menu = (id: string, item: string): Node =>
    ({
      ...node(id, 'column', [opens(item, 'dlg')]),
      props: { layer: 'popover-auto', keys: 'arrows' },
    }) as Node
  const r = await open(t, [
    opens('First', 'm1'),
    opens('Second', 'm2'),
    menu('m1', 'One'),
    menu('m2', 'Two'),
    {
      ...node('dlg', 'column', [text('dt', 'Keys')]),
      props: { layer: 'dialog', labelledBy: 'dt' },
    } as Node,
  ])
  await r.focus('Second')
  await r.press('Enter')
  await r.focus('Two')
  await r.press('Enter')
  await r.press('Escape')
  assert.equal(await r.now(), 'Second')
})

test('a button in a block that its click hides hands the focus on too', async t => {
  const half = (id: string, to: string): Node =>
    ({
      ...node(`${id.toLowerCase()}b`, 'box', [
        button(id, {
          on: [{ on: 'click', do: { set: 'nav', to } }] as Node['on'],
        }),
      ]),
      style: {
        base: {},
        when: [{ state: 'nav', is: to, decl: { hidden: true } }],
      },
    }) as Node
  const r = await open(t, [
    {
      ...node('side', 'row', [
        half('Collapse', 'rail'),
        half('Expand', 'open'),
      ]),
      state: [{ name: 'nav', values: ['open', 'rail'], initial: 'open' }],
    } as Node,
  ])
  await r.focus('Collapse')
  await r.press('Enter')
  assert.equal(await r.now(), 'Expand')
})

test('a button that its own click hides hands the focus to the one that took its place', async t => {
  const pair = (site: boolean): Node[] => {
    const half = (id: string, to: string): Node =>
      button(id, {
        on: [
          {
            on: 'click',
            do: site ? { value: 'nav', to } : { set: 'nav', to },
          },
        ] as unknown as Node['on'],
        style: {
          when: [
            {
              state: site ? 'site.nav' : 'nav',
              is: to,
              decl: { hidden: true },
            },
          ],
          base: {},
        } as Node['style'],
      })
    return [half('Collapse', 'rail'), half('Expand', 'open')]
  }
  for (const site of [true, false]) {
    const r = await open(
      t,
      [
        button('Other', {}),
        {
          ...node('side', 'row', pair(site)),
          ...(!site && {
            state: [{ name: 'nav', values: ['open', 'rail'], initial: 'open' }],
          }),
        } as Node,
      ],
      site
        ? {
            values: [
              { name: 'nav', type: 'text', initial: 'open', keep: 'view' },
            ],
          }
        : {},
    )
    await r.focus('Collapse')
    await r.press('Enter')
    assert.equal(await r.now(), 'Expand', `site ${site}`)
    await r.press('Enter')
    assert.equal(await r.now(), 'Collapse', `site ${site}`)
  }
})

test('a folded menu closes on Escape, with the focus on its button, and on a press outside it', async t => {
  const home = siteWith().pages[0]!
  const r = await open(
    t,
    [],
    {
      pages: [
        {
          ...home,
          inMenu: true,
          root: {
            ...home.root,
            children: [
              {
                ...node('m', 'menu'),
                props: { which: 'menu', foldOn: 'phone' },
              } as Node,
              text('far', 'Far below'),
            ],
          },
        },
      ],
    },
    { w: 390 },
  )
  const shown = () =>
    r.p.evaluate<boolean>(`document.querySelector('nav details').open`)
  await r.p.evaluate(`document.querySelector('summary').focus()`)
  await r.press('Enter')
  assert.equal(await shown(), true)
  await r.p.evaluate(`document.querySelector('nav a').focus()`)
  await r.press('Escape')
  assert.equal(await shown(), false)
  assert.equal(
    await r.p.evaluate(`document.activeElement.localName`),
    'summary',
  )
  await r.press('Enter')
  assert.equal(await shown(), true)
  await r.p.pointer(200, 600, true)
  assert.equal(await shown(), false)
})

test('a link to a text in a closed details that opens slowly scrolls to it', async t => {
  const r = await open(
    t,
    [
      {
        ...node('top', 'box'),
        style: { base: { height: { n: 1500, unit: 'px' } } },
      } as Node,
      {
        ...node('more', 'details', [
          {
            ...node('gap', 'box'),
            style: { base: { height: { n: 1500, unit: 'px' } } },
          } as Node,
          text('deep', 'Deep words'),
          {
            ...node('gap2', 'box'),
            style: { base: { height: { n: 1500, unit: 'px' } } },
          } as Node,
        ]),
        props: { summary: 'More' },
        style: {
          base: {
            transition: { what: 'size', ms: 400, ease: 'out', opening: true },
          },
        },
      } as Node,
      button('Go', { props: { label: 'Go', link: { url: '#deep' } } }),
    ],
    {},
    { hash: '#w-deep' },
  )
  await r.p.evaluate('new Promise(r=>setTimeout(r,700))')
  const y = await r.p.evaluate<number>(
    `document.getElementById('w-deep').getBoundingClientRect().y`,
  )
  assert.ok(y >= 0 && y < 200, String(y))
})
