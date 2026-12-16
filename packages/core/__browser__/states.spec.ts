import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Node, type SiteDocument } from '../src/index.ts'
import {
  node,
  sampleRegistry,
  siteWith,
  text,
  twoPages,
} from '../__tests__/kit.ts'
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

/** The compiled home page served at `url`; every other request is recorded in `seen` and answered with a bare page. */
async function open(
  doc: SiteDocument,
  run: (p: Page, seen: string[]) => Promise<void>,
) {
  const r = compilePage(doc, 'home', {
    registry: sampleRegistry(),
    mode: 'live',
    // the form posts to its own address, which the run records
    links: { page: s => s, file: f => `/f/${f}`, form: () => '/submitted' },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const files = new Map((r.assets ?? []).map(a => [url + a.path, a.content]))
  const seen: string[] = []
  const p = await browser.newPage()
  try {
    await p.answer(async u => {
      seen.push(u)
      return u === url
        ? { type: 'text/html', body: r.html }
        : files.has(u)
          ? { type: 'text/javascript', body: files.get(u)! }
          : u === url + 'favicon.ico'
            ? { type: 'image/x-icon', body: '' }
            : { type: 'text/html', body: '<!doctype html><title>x</title>' }
    })
    await p.setViewport(800, 600)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p, seen)
  } finally {
    await p.close()
  }
}

const active = (p: Page) =>
  p.evaluate<string>(`(() => {
    const e = document.activeElement
    return e ? e.tagName + '|' + e.className + '|' + (e.textContent || '').trim() + '|' + !!e.closest('main') : ''
  })()`)
const settle = (ms = 250) => new Promise(r => setTimeout(r, ms))

test('a goTo button is reached by Tab, Enter navigates once and submits no form', async () => {
  const go: Node = {
    ...node('go', 'button'),
    props: { label: 'Go' },
    on: [{ on: 'click', do: { goTo: { url: `${url}next` } } }],
  }
  const form = node('fm', 'form', [go])
  await open(siteWith([form]), async (p, seen) => {
    assert.equal(
      await p.evaluate<string>(
        `document.querySelector('form').getAttribute('action')`,
      ),
      '/submitted',
    )
    assert.equal(
      await p.evaluate<string>(`document.querySelector('form button').type`),
      'button',
    )
    await p.tab()
    assert.match(await active(p), /^BUTTON\|[^|]*\|Go\|/)
    await p.key('Enter', true)
    await p.key('Enter', false)
    await settle()
    assert.equal(seen.filter(u => u === `${url}next`).length, 1)
    assert.equal(
      seen.filter(u => u.includes('/submitted')).length,
      0,
      `form posted: ${seen.join(' ')}`,
    )
  })
})

test('a submit trigger that sets a state lets the form post; one that goes to a page does not', async () => {
  const form = (
    id: string,
    d: NonNullable<Node['on']>[number]['do'],
  ): Node => ({
    ...node(id, 'form', [
      { ...node(`${id}b`, 'button'), props: { label: 'Send' } },
    ]),
    on: [{ on: 'submit', do: d }],
  })
  const site = (f: Node) =>
    siteWith([
      {
        ...node('h', 'column', [f]),
        state: [{ name: 'tab', values: ['a', 'b'], initial: 'a' }],
      },
    ])
  const posted = (seen: string[]) =>
    seen.filter(u => u.includes('/submitted')).length
  await open(site(form('fs', { set: 'tab', to: 'b' })), async (p, seen) => {
    await p.evaluate(`document.querySelector('form button').click()`)
    await settle()
    assert.equal(posted(seen), 1, seen.join(' '))
  })
  await open(
    site(form('fg', { goTo: { url: `${url}next` } })),
    async (p, seen) => {
      await p.evaluate(`document.querySelector('form button').click()`)
      await settle()
      assert.equal(seen.filter(u => u === `${url}next`).length, 1)
      assert.equal(posted(seen), 0, seen.join(' '))
    },
  )
})

test('the first Tab lands on the skip link, Enter moves focus so the next Tab is inside main', async () => {
  const doc = twoPages(
    [{ ...node('inmain', 'button'), props: { label: 'In main' } }],
    [],
  )
  doc.header = {
    ...doc.header,
    children: [{ ...node('mn', 'menu'), props: { which: 'menu' } }],
  }
  await open(doc, async p => {
    await p.tab()
    assert.match(await active(p), /^A\|s-skip\|Skip to main content\|false$/)
    await p.key('Enter', true)
    await p.key('Enter', false)
    await settle()
    await p.tab()
    assert.match(await active(p), /^BUTTON\|[^|]*\|In main\|true$/)
  })
})

const tabs = (): Node => {
  const tab = (id: string, v: string): Node => ({
    ...node(id, 'button'),
    props: { label: v, tabs: 'tab' },
    on: [{ on: 'click', do: { set: 'tab', to: v } }],
  })
  const panel = (id: string, v: string): Node => ({
    ...node(id, 'box', [text(`${id}t`, v)]),
    props: { tabs: 'panel' },
    style: {
      base: { hidden: true },
      when: [{ state: 'tab', is: v, decl: { hidden: false } }],
    },
  })
  const vs = ['a', 'b', 'c']
  return {
    ...node('tabs', 'column', [
      {
        ...node(
          'tl',
          'row',
          vs.map(v => tab(`tab${v}`, v)),
        ),
        props: { tabs: 'list' },
      },
      ...vs.map(v => panel(`pan${v}`, v)),
    ]),
    state: [{ name: 'tab', values: vs, initial: 'a' }],
  }
}
const key = (p: Page, k: string, mods = '') =>
  p.evaluate<boolean>(
    `document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(k)},bubbles:true,cancelable:true${mods}}))`,
  )
const picked = (p: Page) =>
  p.evaluate<string>(
    `[...document.querySelectorAll('[role=tab]')].map(t=>t.getAttribute('aria-selected')[0]+t.tabIndex).join(' ')`,
  )

test('tabs: Tab reaches the selected tab only, arrow keys, Home and End select, and a right-to-left list flips', async () => {
  await open(siteWith([tabs()]), async p => {
    assert.equal(await picked(p), 't0 f-1 f-1')
    await p.tab()
    assert.match(await active(p), /^BUTTON\|[^|]*\|a\|/)
    await key(p, 'ArrowRight')
    assert.match(await active(p), /^BUTTON\|[^|]*\|b\|/)
    assert.equal(await picked(p), 'f-1 t0 f-1')
    // the panel followed
    assert.equal(
      await p.evaluate<string>(
        `[...document.querySelectorAll('[role=tabpanel]')].filter(e=>getComputedStyle(e).display!=='none').map(e=>e.textContent).join()`,
      ),
      'b',
    )
    await key(p, 'End')
    assert.match(await active(p), /^BUTTON\|[^|]*\|c\|/)
    await key(p, 'ArrowRight')
    assert.match(await active(p), /^BUTTON\|[^|]*\|a\|/)
    await key(p, 'ArrowLeft')
    assert.match(await active(p), /^BUTTON\|[^|]*\|c\|/)
    await key(p, 'Home')
    assert.match(await active(p), /^BUTTON\|[^|]*\|a\|/)
    assert.equal(await picked(p), 't0 f-1 f-1')
    // a key held with Alt, Ctrl or Meta is the browser's (Alt+ArrowLeft is back): nothing moves and the event is not cancelled
    assert.equal(await key(p, 'ArrowLeft', ',altKey:true'), true)
    assert.equal(await key(p, 'End', ',ctrlKey:true'), true)
    assert.equal(await key(p, 'Home', ',metaKey:true'), true)
    assert.match(await active(p), /^BUTTON\|[^|]*\|a\|/)
    assert.equal(await picked(p), 't0 f-1 f-1')
    assert.equal(await key(p, 'ArrowRight'), false)
    await key(p, 'ArrowLeft')
    await p.evaluate(`document.querySelector('[role=tablist]').dir='rtl'`)
    await key(p, 'ArrowLeft')
    assert.match(await active(p), /^BUTTON\|[^|]*\|b\|/)
    await key(p, 'ArrowRight')
    assert.match(await active(p), /^BUTTON\|[^|]*\|a\|/)
    assert.deepEqual(p.errors, [])
  })
})
