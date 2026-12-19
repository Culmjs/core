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

/** Three tabs, `a` selected; the document disables those in `off`. */
const tabs = (off: string[] = []): Node => {
  const tab = (id: string, v: string): Node => ({
    ...node(id, 'button'),
    props: {
      label: v,
      tabs: 'tab',
      ...(off.includes(v) && { disabled: true }),
    },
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

const at = (p: Page) =>
  p.evaluate<string>(`document.activeElement.textContent.trim()`)

test('tab keys pass over a tab the document disables', async () => {
  await open(siteWith([tabs(['b'])]), async p => {
    await p.tab()
    await key(p, 'ArrowRight')
    assert.equal(await at(p), 'c')
    assert.equal(await picked(p), 'f-1 f-1 t0')
    await key(p, 'ArrowRight')
    assert.equal(await at(p), 'a')
    await key(p, 'ArrowLeft')
    assert.equal(await at(p), 'c')
    await key(p, 'ArrowLeft')
    assert.equal(await at(p), 'a')
    assert.deepEqual(p.errors, [])
  })
  await open(siteWith([tabs(['b', 'c'])]), async p => {
    await p.tab()
    for (const k of ['End', 'ArrowRight', 'ArrowLeft', 'Home']) {
      await key(p, k)
      assert.equal(await at(p), 'a', k)
    }
    assert.equal(await picked(p), 't0 f-1 f-1')
    assert.deepEqual(p.errors, [])
  })
})

test('tab keys pass over a tab that something else in the page hides or marks disabled', async () => {
  const off: Record<string, string> = {
    'aria-disabled': `t.setAttribute('aria-disabled','true')`,
    'display none': `t.style.display='none'`,
    'visibility hidden': `t.style.visibility='hidden'`,
  }
  for (const [how, code] of Object.entries(off))
    await open(siteWith([tabs()]), async p => {
      const turn = (n: number) =>
        p.evaluate(
          `(()=>{const t=document.querySelectorAll('[role=tab]')[${n}];${code}})()`,
        )
      await p.tab()
      await turn(1)
      await key(p, 'ArrowRight')
      assert.equal(await at(p), 'c', how)
      await key(p, 'ArrowLeft')
      assert.equal(await at(p), 'a', how)
      await turn(2)
      await key(p, 'End')
      assert.equal(await at(p), 'a', how)
      await key(p, 'ArrowRight')
      assert.equal(await at(p), 'a', how)
      assert.equal(await picked(p), 't0 f-1 f-1', how)
      assert.deepEqual(p.errors, [])
    })
})

const toggle = (id: string, state: string): Node => ({
  ...node(id, 'button'),
  props: { label: id },
  on: [{ on: 'click', do: { toggle: state } }],
})
const onOff = (name: string) => ({
  name,
  values: 'on-off' as const,
  initial: 'off',
})
const click = (p: Page, label: string) =>
  p.evaluate(
    `(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent==='${label}');b.focus();b.click()})()`,
  )
const said = (p: Page, name: string) =>
  p.evaluate<string>(
    `document.querySelector('[data-s-${name}]').getAttribute('data-s-${name}')`,
  )
/** A real Escape, which the browser also uses to close a dialog or a popover. */
const escape = async (p: Page) => {
  await p.key('Escape', true)
  await p.key('Escape', false)
  await settle()
}

test('one Escape closes one state of a block with two open, the one opened last, and focus returns to its button', async () => {
  const bar: Node = {
    ...node('bar', 'column', [toggle('one', 'menu'), toggle('two', 'more')]),
    state: [onOff('menu'), onOff('more')],
  }
  for (const [first, last] of [
    ['one', 'two'],
    ['two', 'one'],
  ] as const)
    await open(siteWith([bar]), async p => {
      const both = async () => [await said(p, 'menu'), await said(p, 'more')]
      await click(p, first)
      await click(p, last)
      assert.deepEqual(await both(), ['on', 'on'])
      await escape(p)
      assert.deepEqual(
        await both(),
        last === 'two' ? ['on', 'off'] : ['off', 'on'],
      )
      assert.match(await active(p), new RegExp(`\\|${last}\\|`))
      await escape(p)
      assert.deepEqual(await both(), ['off', 'off'])
      assert.match(await active(p), new RegExp(`\\|${first}\\|`))
      assert.deepEqual(p.errors, [])
    })
})

test('Escape with a disabled opener closes the state and sends focus to an opener that is not disabled, or leaves it', async () => {
  const off = (id: string): Node => ({
    ...toggle(id, 'menu'),
    props: { label: id, disabled: true },
  })
  const plain: Node = { ...node('in', 'button'), props: { label: 'in' } }
  for (const [openers, after] of [
    [[off('one'), toggle('two', 'menu')], 'two'],
    [[off('one')], 'in'],
  ] as const) {
    const bar: Node = {
      ...node('bar', 'column', [...openers, plain]),
      state: [{ ...onOff('menu'), initial: 'on' }],
    }
    await open(siteWith([bar]), async p => {
      await click(p, 'in')
      await escape(p)
      assert.equal(await said(p, 'menu'), 'off')
      assert.equal(await at(p), after)
      assert.deepEqual(p.errors, [])
    })
  }
})

const heading = (id: string) =>
  text(id, 'Title', { props: { level: 'h2', runs: [{ text: 'Title' }] } })
const dialogIsOpen = (p: Page) =>
  p.evaluate<boolean>(`document.querySelector('dialog').open`)

test('Escape closes a menu that is open inside a dialog and leaves the dialog open; the next one closes the dialog', async () => {
  const menu: Node = {
    ...node('bar', 'column', [toggle('menu', 'menu')]),
    state: [onOff('menu')],
  }
  const dialog: Node = {
    ...node('dlg', 'column', [heading('dh'), menu]),
    props: { layer: 'dialog' },
  }
  const opener: Node = {
    ...node('open', 'button'),
    props: { label: 'open', opens: 'dlg', command: 'show-modal' },
  }
  await open(siteWith([opener, dialog]), async p => {
    await click(p, 'open')
    await click(p, 'menu')
    assert.equal(await said(p, 'menu'), 'on')
    await escape(p)
    assert.equal(await said(p, 'menu'), 'off')
    assert.equal(await dialogIsOpen(p), true)
    await escape(p)
    assert.equal(await dialogIsOpen(p), false)
    assert.deepEqual(p.errors, [])
  })
})

test('Escape closes a dialog or a popover that is open inside a block with an open state, and leaves the state; the next one closes the state', async () => {
  for (const layer of ['dialog', 'popover-auto'] as const) {
    const dialog = layer === 'dialog'
    const bar: Node = {
      ...node('bar', 'column', [
        toggle('menu', 'menu'),
        {
          ...node('open', 'button'),
          props: {
            label: 'open',
            opens: 'lay',
            command: dialog ? 'show-modal' : 'toggle-popover',
          },
        },
        {
          ...node('lay', 'column', [heading('lh'), toggle('in', 'menu')]),
          props: { layer },
        },
      ]),
      state: [onOff('menu')],
    }
    // focus in the layer, and (a popover only) still on the button that opened it
    for (const inside of dialog ? [true] : [true, false])
      await open(siteWith([bar]), async p => {
        const shown = () =>
          p.evaluate<boolean>(
            `document.getElementById('w-lay').matches(':modal,:popover-open')`,
          )
        await click(p, 'menu')
        await click(p, 'open')
        if (inside)
          await p.evaluate(`document.querySelector('#w-lay button').focus()`)
        assert.equal(await shown(), true, layer)
        await escape(p)
        assert.equal(await shown(), false, layer)
        assert.equal(await said(p, 'menu'), 'on', layer)
        await escape(p)
        assert.equal(await said(p, 'menu'), 'off', layer)
        assert.deepEqual(p.errors, [])
      })
  }
})

test('an Escape that cancels an input method composition, or closes an open picker, leaves the state open', async () => {
  const bar: Node = {
    ...node('bar', 'column', [toggle('menu', 'menu')]),
    state: [onOff('menu')],
  }
  await open(siteWith([bar]), async p => {
    await click(p, 'menu')
    assert.equal(await key(p, 'Escape', ',isComposing:true'), true)
    assert.equal(await said(p, 'menu'), 'on')
    // no Culm style writes this select: an island or a plug-in can
    await p.evaluate(`(()=>{
      const s=document.createElement('style');s.textContent='#pk,#pk::picker(select){appearance:base-select}'
      document.head.append(s)
      document.querySelector('[data-s-menu]').insertAdjacentHTML('beforeend','<select id="pk"><option>x<option>y</select>')
      document.querySelector('#pk').focus()})()`)
    await p.key(' ', true)
    await p.key(' ', false)
    await settle()
    const picker = () =>
      p.evaluate<boolean>(`document.querySelector('#pk').matches(':open')`)
    assert.equal(await picker(), true)
    await escape(p)
    assert.equal(await picker(), false)
    assert.equal(await said(p, 'menu'), 'on')
    await escape(p)
    assert.equal(await said(p, 'menu'), 'off')
    assert.deepEqual(p.errors, [])
  })
})
