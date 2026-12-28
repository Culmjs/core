import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validateSite } from '../../src/validate/index.ts'
import {
  BUDGETS,
  compilePage,
  compileSubtree,
} from '../../src/compile/index.ts'
import { byteLength } from '../../src/compile/budgets.ts'
import { SKIP_CSS } from '../../src/style/baseCss.ts'
import type { CompileOptions } from '../../src/compile/index.ts'
import type { KindSpec, Node, SiteDocument } from '../../src/document/index.ts'
import {
  applySetting,
  createRegistry,
  insertBlock,
} from '../../src/registry/index.ts'
import {
  BASE_SCRIPT,
  EMAIL_SCRIPT,
  OPEN_SCRIPT,
  STATES_SCRIPT,
} from '../../src/scripts/index.ts'
import {
  DEMO_PLUGIN,
  node,
  projectsList,
  sampleRegistry,
  siteWith,
  siteWithProjectsList,
  stateful,
  text,
} from '../kit.ts'
import { FIXTURES, mail, mailButton, openPopover } from './fixtures.ts'
import { styleOf } from './cssSize.fixtures.ts'

const registry = sampleRegistry()
const compile = (
  doc: SiteDocument,
  more: Partial<CompileOptions> = {},
  pageId = 'home',
) => compilePage(doc, pageId, { registry, ...more })
/** The compiled page, failing the test with its problems when it did not compile. */
const page = (doc: SiteDocument, more: Partial<CompileOptions> = {}) => {
  const r = compile(doc, more)
  assert.ok(r.ok, r.ok ? '' : JSON.stringify(r.problems))
  return r
}
const noScripts = (html: string) =>
  html.replace(/<script[\s\S]*?<\/script>/g, '')
const rows = (...titles: string[]) => ({
  rows: { projects: titles.map(title => ({ title })) },
})
const patterned = (): Node => ({
  ...node('pat', 'box'),
  props: {
    pattern: { tile: 'dots', color: 'ink', strength: 10, cursor: 'glow' },
  },
})
const scriptOf = (html: string) => /<script>([\s\S]*)<\/script>/.exec(html)?.[1]

// ---- the document ----

test('a plain page is one HTML document with its content, and ships no script', () => {
  const r = page(siteWith([text('t', 'Hello')]))
  assert.match(r.html, /^<!doctype html><html lang="en">/)
  assert.ok(r.html.includes('Hello'))
  assert.deepEqual(
    r.scripts.map(s => s.name),
    [],
  )
  assert.deepEqual(r.problems, [])
  assert.ok(!r.html.includes('<script'))
  assert.ok(!/\sstyle="/.test(r.html), 'no inline styles')
  assert.ok(r.stats.bytes <= 100_000 && r.stats.styleBytes <= BUDGETS.css)
})

test('the head holds the charset, the script policy, the viewport, the title and one style', () => {
  const r = page(siteWith([text('t', 'Hi')], { name: 'Ada', title: 'Home' }))
  const head = r.html.slice(r.html.indexOf('<head>'), r.html.indexOf('</head>'))
  assert.ok(
    /^<head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="[^"]+"><meta name="viewport"/.test(
      head,
    ),
  )
  assert.ok(head.includes('<title>Home · Ada</title>'))
  assert.equal(head.match(/<style>/g)?.length, 1)
  assert.equal(head.match(/<(?!\/?(?:head|meta|title|style)[ >])[a-z]+/g), null)
  assert.ok(head.includes(':where(*,*::before,*::after)'), 'the base rules')
  assert.ok(head.includes('.s-site{--s-brand:'), 'the look')
})

test('a menu entry shows the page navLabel while the title stays the page title', () => {
  const mn = { ...node('mn', 'menu'), props: { which: 'menu' } }
  const doc = siteWith([mn], {
    name: 'Ada',
    title: 'Selected writing 2010–2026',
  })
  doc.pages[0] = { ...doc.pages[0], inMenu: true, navLabel: 'Writing' }
  const r = page(doc)
  assert.match(r.html, /<a[^>]*>Writing<\/a>/)
  assert.ok(!/<a[^>]*>Selected writing/.test(r.html))
  assert.ok(r.html.includes('<title>Selected writing 2010–2026 · Ada</title>'))
})

const headed = (
  which: string | undefined,
  more: Partial<SiteDocument> = {},
) => {
  const doc = siteWith([text('t', 'Hi')], more)
  const mn = {
    ...node('mn', 'menu'),
    ...(which ? { props: { which } } : {}),
  }
  return { ...doc, header: { ...doc.header, children: [mn] } }
}

test('a page with a header menu starts with a skip link to #main and main carries the id', () => {
  for (const which of [undefined, 'menu', 'footer']) {
    const r = page(headed(which))
    assert.match(
      r.html,
      /<div class="s-site [^"]*"><a class="s-skip" href="#main">Skip to main content<\/a><header/,
      String(which),
    )
    assert.ok(r.html.includes('<main id="main">'))
    assert.ok(styleOf(r.html).includes(':where(.s-skip)'))
  }
})

test('a page with no header menu, or a languages-only header, has neither skip link nor main id', () => {
  const none = page(siteWith([text('t', 'Hi')])).html
  const langs = page(headed('languages')).html
  for (const h of [none, langs]) {
    assert.ok(!h.includes('s-skip') && !h.includes('Skip to main'), h)
    assert.ok(h.includes('<main>') && !h.includes('id="main"'))
  }
})

test('a header menu hidden at every width, or inside a hidden block, gives no skip link', () => {
  const hidden = { style: { base: { hidden: true } } }
  const mn = { ...node('mn', 'menu'), props: { which: 'menu' } }
  const asHeader = (kid: Node) => {
    const doc = siteWith([text('t', 'Hi')])
    return { ...doc, header: { ...doc.header, children: [kid] } }
  }
  for (const kid of [
    { ...mn, ...hidden },
    { ...node('wrap', 'row', [mn]), ...hidden },
  ])
    assert.ok(!page(asHeader(kid)).html.includes('s-skip'), kid.id)
  const phone = {
    ...mn,
    style: { base: { hidden: true }, phone: { hidden: false } },
  }
  assert.ok(page(asHeader(phone)).html.includes('s-skip'), 'shown on a phone')
})

test('the skip rule does not count against the css limit; a page over it without the rule is still refused', () => {
  const doc = headed('menu')
  const withRule = page(doc).stats!.styleBytes
  const rule = byteLength(SKIP_CSS)
  const refused = (css: number) =>
    page(doc, { limits: { css } }).problems.filter(p => p.path === 'css')
  // over the limit with the rule, under it without
  assert.deepEqual(refused(withRule - 1), [])
  assert.deepEqual(refused(withRule - rule), [])
  assert.equal(
    page(doc, { limits: { css: withRule - 1 } }).stats!.styleBytes,
    withRule,
    'the size reported still holds the rule',
  )
  // over the limit without the rule
  assert.equal(refused(withRule - rule - 1).length, 1)
})

test('the skip link is absent in the editor mode', () => {
  const h = page(headed('menu'), { mode: 'edit' }).html
  assert.ok(!h.includes('s-skip'))
  assert.ok(h.includes('<main>'))
})

test('a favicon is one icon link in the head at the file address; without one the page is the same bytes', () => {
  const doc = siteWith([text('t', 'Hi')])
  const links = {
    page: (s: string) => s,
    file: (id: string) => `/assets/${id}`,
  }
  const r = page(doc, { links, favicon: 'favicon.ico' })
  const head = r.html.slice(r.html.indexOf('<head>'), r.html.indexOf('</head>'))
  assert.equal(head.match(/<link rel="icon"/g)?.length, 1)
  assert.ok(head.includes('<link rel="icon" href="/assets/favicon.ico">'))
  assert.ok(!r.html.includes('</link>'))
  assert.equal(
    page(doc, { links, favicon: undefined }).html,
    page(doc, { links }).html,
  )
  const held = new Set(['/assets/favicon.ico'])
  assert.ok(
    compile(doc, { links, favicon: 'favicon.ico', availableMedia: held }).ok,
  )
  for (const more of [
    { links, favicon: 'other.ico', availableMedia: held },
    {
      links: { ...links, file: () => 'https://cdn.example/f.ico' },
      favicon: 'f.ico',
    },
    { favicon: 'favicon.ico' },
  ]) {
    const missing = compile(doc, more)
    assert.equal(missing.ok, false, JSON.stringify(more.favicon))
    assert.deepEqual(
      missing.problems.map(p => p.path),
      ['favicon'],
    )
  }
})

test("with an inventory of the site's files, a picture or video that names a file not in it is a problem at the node; names match letter for letter", () => {
  const links = {
    page: (s: string) => s,
    file: (id: string) => `/assets/${id}`,
  }
  const media = (
    id: string,
    kind: 'image' | 'video',
    props: Node['props'],
  ) => ({
    ...node(id, kind),
    props,
  })
  const nfd = 'café.svg'
  const held = new Set([
    '/assets/hero.svg',
    `/assets/${encodeURIComponent(nfd)}`,
    '/assets/film.mp4',
    '/assets/still.jpg',
  ])
  const at = (children: Node[], more: Partial<CompileOptions> = {}) =>
    page(siteWith(children), { links, availableMedia: held, ...more }).problems
  assert.deepEqual(
    at([
      media('a', 'image', { assetId: 'hero.svg', alt: 'A' }),
      media('b', 'image', { assetId: nfd, alt: 'B' }),
      media('c', 'video', { assetId: 'film.mp4', poster: 'still.jpg' }),
      media('d', 'image', { src: 'https://cdn.example/x.png', alt: 'D' }),
    ]),
    [],
  )
  const found = at([
    media('case', 'image', { assetId: 'Hero.svg', alt: 'A' }),
    media('form', 'image', { assetId: nfd.normalize('NFC'), alt: 'B' }),
    media('gone', 'video', { assetId: 'none.mp4' }),
    media('still', 'video', { assetId: 'film.mp4', poster: 'Still.jpg' }),
  ])
  assert.deepEqual(
    found.map(p => [p.code, p.nodeId, p.path]),
    [
      ['INVALID_NODE', 'case', 'props.assetId'],
      ['INVALID_NODE', 'form', 'props.assetId'],
      ['INVALID_NODE', 'gone', 'props.assetId'],
      ['INVALID_NODE', 'still', 'props.poster'],
    ],
  )
  assert.match(found[0]!.message, /Hero\.svg/)
  // without an inventory nothing is known about the files, and a file served from elsewhere is not the site's to hold
  const wrong = [media('case', 'image', { assetId: 'Hero.svg', alt: 'A' })]
  assert.deepEqual(at(wrong, { availableMedia: undefined }), [])
  assert.deepEqual(
    at(wrong, {
      links: { ...links, file: id => `https://cdn.example/${id}` },
    }),
    [],
  )
  // the page is drawn the same either way
  assert.equal(
    page(siteWith(wrong), { links, availableMedia: held }).html,
    page(siteWith(wrong), { links }).html,
  )
})

test('the site wrapper holds header, page and footer in that order, with the classes the styles select on', () => {
  const doc = siteWith([text('t', 'Body')], {
    header: node('hd', 'row', [text('hx', 'Nav')]),
    footer: node('ft', 'row', [text('fx', 'Foot')]),
  })
  const html = page(doc).html
  assert.match(html, /<body><div class="s-site s-scheme-auto s-site--live">/)
  const at = (s: string) => html.indexOf(s)
  assert.ok(
    at('<header class="s-header">') < at('Nav') &&
      at('Nav') < at('<main>') &&
      at('<main>') < at('Body') &&
      at('Body') < at('<footer class="s-footer">') &&
      at('<footer class="s-footer">') < at('Foot'),
  )
  assert.match(
    page({ ...doc, look: { ...doc.look, dark: 'dark' } }).html,
    /class="s-site s-scheme-dark s-site--live"/,
  )
  assert.match(
    page(doc, { mode: 'edit' }).html,
    /<div class="s-site s-scheme-auto">/,
    'no live class in edit mode',
  )
})

test('an empty or hidden header renders no strip; one with a child does; the editor keeps both', () => {
  const none = siteWith([text('t', 'x')])
  assert.ok(!page(none).html.includes('<header'))
  assert.ok(!page(none).html.includes('<footer'))
  const hidden = siteWith([text('t', 'x')], {
    header: {
      ...node('hd', 'row', [text('hx', 'Nav')]),
      style: { base: { hidden: true } },
    },
  })
  assert.ok(!page(hidden).html.includes('<header'))
  const shown = siteWith([text('t', 'x')], {
    header: node('hd', 'row', [text('hx', 'Nav')]),
  })
  assert.match(page(shown).html, /<header class="s-header"/)
  const edit = page(none, { mode: 'edit' }).html
  assert.ok(
    edit.includes('<header class="s-header"') &&
      edit.includes('<footer class="s-footer"'),
  )
})

test('the content is in the HTML with the script removed', () => {
  const r = page(siteWithProjectsList(), { data: rows('Alpha', 'Beta') })
  const body = noScripts(r.html)
  assert.ok(body.includes('Alpha') && body.includes('Beta'))
})

test('a page may be compiled by id although it is off', () => {
  const doc = siteWith([text('t', 'Hidden page')])
  doc.pages[0].on = false
  const r = page(doc, { mode: 'edit' })
  assert.ok(r.html.includes('data-id="homeroot"'))
})

test('a right-to-left language sets dir on the html element and in the styles', () => {
  const doc = siteWith([text('t', 'x')], {
    languages: [{ code: 'en' }, { code: 'fa', dir: 'rtl' }],
  })
  assert.match(
    page(doc, { lang: 'fa' }).html,
    /^<!doctype html><html lang="fa" dir="rtl">/,
  )
  assert.match(
    page(doc).html,
    /^<!doctype html><html lang="en">/,
    'the first language is the default',
  )
  assert.match(page(doc, { lang: 'en' }).html, /<html lang="en">/)
})

test('the same input compiles to the same bytes twice', () => {
  const doc = siteWithProjectsList({
    header: node('hd', 'row', [stateful('hs')]),
  })
  const a = compile(doc, { data: rows('A', 'B') })
  const b = compile(doc, { data: rows('A', 'B') })
  assert.deepEqual(a, b)
})

// ---- scripts ----

test('a page with a pattern and a declared state ships the pattern script and states, in that order, in one script; without the pattern, states alone', () => {
  const r = page(siteWith([stateful()]))
  assert.deepEqual(
    r.scripts.map(s => s.name),
    ['states'],
  )
  assert.equal(r.scripts[0].code, STATES_SCRIPT)
  assert.equal(scriptOf(r.html), STATES_SCRIPT)
  const both = page(siteWith([patterned(), stateful()]))
  assert.deepEqual(
    both.scripts.map(s => s.name),
    ['base', 'states'],
  )
  assert.equal(both.scripts[0].code, BASE_SCRIPT)
  const code = scriptOf(both.html)!
  assert.ok(code.startsWith(BASE_SCRIPT) && code.endsWith(STATES_SCRIPT))
  assert.ok(code.indexOf(BASE_SCRIPT) < code.indexOf(STATES_SCRIPT))
})

test('a state in the header or footer alone adds the states script', () => {
  for (const where of ['header', 'footer'] as const) {
    const r = page(siteWith([text('t', 'x')], { [where]: stateful('s') }))
    assert.deepEqual(
      r.scripts.map(s => s.name),
      ['states'],
      where,
    )
  }
})

test('a page with no states has no states script, nor does one that only opens a layer', () => {
  assert.equal(scriptOf(page(siteWith([text('t', 'x')])).html), undefined)
  const dlg = node('dlg', 'box')
  dlg.props = { layer: 'dialog', labelledBy: 'dlgname' }
  dlg.children = [text('dlgname', 'Hi')]
  const open = node('op', 'button')
  open.props = { label: 'Open' }
  open.on = [{ on: 'click', do: { open: 'dlg' } }]
  assert.deepEqual(
    page(siteWith([dlg, open])).scripts.map(s => s.name),
    [],
  )
})

test('a trigger other than open or close adds the states script, with no state declared', () => {
  const go = node('go', 'button')
  go.props = { label: 'Go', link: { url: 'https://x.org' } }
  go.on = [{ on: 'click', do: { goTo: { url: 'https://x.org/t' } } }]
  assert.deepEqual(
    page(siteWith([go])).scripts.map(s => s.name),
    ['states'],
  )
})

test('a loose trigger entry cannot crash the compile', () => {
  const loose = text('t', 'Hi', { on: [null, 3, { on: 'click' }] as never })
  const r = compile(siteWith([loose]))
  assert.equal(typeof r.ok, 'boolean')
})

test('a popover marked open at load adds the open snippet to the base script', () => {
  const r = page(siteWith([openPopover()]))
  assert.equal(r.scripts[0].code, OPEN_SCRIPT)
  const plain = openPopover('pop2')
  plain.props = { layer: 'popover-manual' }
  assert.deepEqual(page(siteWith([plain])).scripts, [])
})

test('a hidden address: no mailto and no address in the HTML, the words read user [at] domain, the script is on the page', () => {
  const r = page(siteWith([mail(), mailButton]))
  assert.ok(!noScripts(r.html).includes('mailto:'))
  assert.ok(!r.html.includes('ada@lab.example'))
  assert.match(
    r.html,
    /<a[^>]*href="#"[^>]*data-u="ada"[^>]*data-d="lab.example"[^>]*>ada \[at\] lab.example<\/a>/,
  )
  assert.match(r.html, /<a[^>]*data-u="ada"[^>]*>Write to me<\/a>/)
  assert.equal(r.scripts[0].code, EMAIL_SCRIPT)
  assert.ok(r.html.includes(EMAIL_SCRIPT))
})

test('a page with no email address has no email script and keeps its markup whole', () => {
  const r = page(siteWith([text('t', 'x')]))
  assert.ok(!r.html.includes(EMAIL_SCRIPT))
  assert.ok(r.html.endsWith('</body></html>'))
})

test('owner text that looks like a script marker stays text, and the email script still follows it', () => {
  const html = page(
    siteWith([mail()], { name: 'before /*@email*/ after' }),
  ).html
  assert.ok(html.includes('before /*@email*/ after'))
  assert.ok(html.indexOf(EMAIL_SCRIPT) > html.indexOf('before /*@email*/'))
})

test('the words of a hidden address are right as the page loads, and the first touch makes the link mailto:', () => {
  const handlers: Record<string, (e: unknown) => void> = {}
  const attrs: Record<string, string> = { href: '#' }
  const a = {
    dataset: { u: 'ada', d: 'lab.example' },
    getAttribute: (k: string) => attrs[k],
    set href(v: string) {
      attrs.href = v
    },
  }
  const words = { data: 'ada [at] lab.example' }
  const target = { closest: (q: string) => (q === '[data-u]' ? a : null) }
  new Function('document', EMAIL_SCRIPT)({
    querySelectorAll: () => [a],
    createTreeWalker: () => {
      const texts = [words]
      return { nextNode: () => texts.shift() }
    },
    addEventListener: (t: string, f: (e: unknown) => void) => {
      handlers[t] = f
    },
  })
  assert.deepEqual(Object.keys(handlers).sort(), [
    'click',
    'focusin',
    'keydown',
    'pointerdown',
  ])
  assert.equal(words.data, 'ada@lab.example')
  assert.equal(attrs.href, '#')
  handlers.pointerdown({ target })
  assert.equal(attrs.href, 'mailto:ada@lab.example')
})

test('hideEmails false writes the address as it is, in the page and its twin, and loads no script for it', () => {
  const doc = siteWith([mail(), mailButton], { hideEmails: false })
  assert.deepEqual(validateSite(doc, registry), [])
  const r = page(doc)
  assert.match(
    r.html,
    /<a[^>]*href="mailto:ada@lab.example"[^>]*>ada@lab.example<\/a>/,
  )
  assert.ok(!r.html.includes('data-u'))
  assert.deepEqual(r.scripts, [])
  assert.deepEqual(
    validateSite({ ...doc, hideEmails: 'no' } as never, registry).map(
      p => p.message,
    ),
    ['hideEmails must be true or false, or left out.'],
  )
})

test('every script that can share one page is written, and its reported bytes are the written bytes', () => {
  const all = BASE_SCRIPT + OPEN_SCRIPT + EMAIL_SCRIPT
  const r = page(siteWith([patterned(), openPopover(), mail(), stateful()]))
  assert.deepEqual(r.problems, [])
  // the reported bytes are the written bytes: base and states together are the script element's content, joiner included
  assert.equal(
    r.stats.scriptBytes.base + r.stats.scriptBytes.states,
    byteLength(r.scripts.map(s => s.code).join(';')),
  )
  assert.equal(r.stats.scriptBytes.base, byteLength(all) + 1)
})

// ---- edit mode ----

test('edit mode ships no script and marks every node', () => {
  const doc = siteWith([text('t', 'Hello'), stateful()])
  const r = page(doc, { mode: 'edit' })
  assert.deepEqual(r.scripts, [])
  assert.ok(!r.html.includes('<script'))
  for (const id of ['homeroot', 't', 'tabs', 'tabsgo'])
    assert.ok(r.html.includes(`data-id="${id}"`), id)
  assert.ok(
    !page(doc).html.includes('data-id='),
    'the live page carries no node ids',
  )
  assert.deepEqual(r.stats.scriptBytes, { base: 0, states: 0 })
})

// ---- states and triggers ----

const stateRoot = (kids: Node[]): Node => ({
  ...node('tabs', 'box', kids),
  state: [
    { name: 'tab', values: ['talks', 'papers'], initial: 'talks' },
    { name: 'menu', values: 'on-off', initial: 'off' },
  ],
})
const goBtn = (on: unknown): Node => {
  const b = node('go', 'button')
  b.props = { label: 'Papers', link: { url: 'https://x.org/p' } }
  b.on = on as Node['on']
  return b
}

test('without script the initial value shows, and the link still works', () => {
  const html = page(
    siteWith([
      stateRoot([goBtn([{ on: 'click', do: { set: 'tab', to: 'papers' } }])]),
    ]),
  ).html
  assert.match(html, /<div[^>]*data-s-tab="talks"/)
  assert.match(html, /data-s-menu="off"/)
  assert.match(html, /<a [^>]*href="https:\/\/x\.org\/p"/)
})

test('triggers write data-s-on as event:verb:arg[:value]', () => {
  const html = page(
    siteWith([
      stateRoot([
        goBtn([
          { on: 'click', do: { set: 'tab', to: 'papers' } },
          { on: 'hover', do: { toggle: 'menu' } },
          { on: 'enter-view', do: { scrollTo: 'go' } },
          { on: 'click', do: { goTo: { url: 'https://x.org/t' } } },
        ]),
      ]),
    ]),
  ).html
  const m = html.match(/data-s-on="([^"]*)"/)
  assert.ok(m, html)
  assert.deepEqual(m[1].split(' '), [
    'click:set:tab:papers',
    'hover:toggle:menu',
    'enter-view:scrollTo:w-go',
    'click:goTo:https%3A%2F%2Fx.org%2Ft',
  ])
})

test("a click that opens a dialog uses the browser's own command attributes", () => {
  const dlg = node('dlg', 'box')
  dlg.props = { layer: 'dialog', labelledBy: 'dlgname' }
  dlg.children = [text('dlgname', 'Hi')]
  const open = node('op', 'button')
  open.props = { label: 'Open' }
  open.on = [{ on: 'click', do: { open: 'dlg' } }]
  const html = page(siteWith([stateRoot([dlg, open])])).html
  assert.match(html, /<button[^>]*command="show-modal"/)
  assert.match(html, /<button[^>]*commandfor="w-dlg"/)
  assert.ok(!html.includes('data-s-on="'), 'no script needed')
})

test('a state name that could break out of an attribute is refused', () => {
  const bad = stateRoot([])
  bad.state = [{ name: 'x" onload="y', values: ['a', 'b'], initial: 'a' }]
  const r = compile(siteWith([bad]))
  assert.ok(
    !r.ok && r.problems[0].path === 'state',
    'validation refuses it, so no attribute can be written',
  )
})

test('a reserved state name is refused', () => {
  const bad = stateRoot([])
  bad.state = [
    { name: 'open', values: ['a', 'b'], initial: 'a' },
    { name: 'tab', values: ['a', 'b'], initial: 'a' },
  ]
  const r = compile(siteWith([bad]))
  assert.ok(!r.ok && r.problems[0].path === 'state')
  bad.state = [{ name: 'tab', values: ['a', 'b'], initial: 'a' }]
  assert.match(page(siteWith([bad])).html, /data-s-tab="a"/)
})

test('a header switch sets a state the header, page and footer react to, written once on the site wrapper', () => {
  const react = (id: string): Node =>
    text(id, id, {
      style: {
        when: [{ state: 'mode', is: 'dark', decl: { color: 'brand' } }],
      },
    })
  const sw = node('sw', 'button')
  sw.props = { label: 'Dark', link: { url: 'https://x.org' } }
  sw.on = [{ on: 'click', do: { set: 'mode', to: 'dark' } }]
  const header: Node = {
    ...node('hd', 'row', [sw, react('hr')]),
    state: [{ name: 'mode', values: ['light', 'dark'], initial: 'light' }],
  }
  const footer = node('ft', 'row', [react('fr')])
  const root = react('pr')
  const doc = siteWith([root], { header, footer })
  doc.pages[0].root.state = [{ name: 'pg', values: ['a', 'b'], initial: 'b' }]
  const html = page(doc).html
  const body = html.slice(html.indexOf('</style>'))
  assert.equal(body.match(/data-s-mode=/g)?.length, 1, 'one holder')
  assert.match(html, /<div class="s-site[^"]*"[^>]*data-s-mode="light"/)
  assert.ok(
    !/<div class="s-site[^"]*"[^>]*data-s-pg/.test(html),
    'the page state stays on the page root',
  )
  assert.match(html, /<div class="c[0-9a-z]+"[^>]*data-s-pg="b"/)
  assert.match(html, /click:set:mode:dark/)
  const css = html.slice(html.indexOf('<style'), html.indexOf('</style>'))
  assert.ok(
    (css.match(/data-s-mode="dark"/g) ?? []).length >= 2,
    'the classes react',
  )
})

// ---- tabs ----

const tabBtn = (id: string, v: string): Node => {
  const b = node(id, 'button')
  b.props = { label: v, tabs: 'tab' }
  b.on = [{ on: 'click', do: { set: 'tab', to: v } }]
  return b
}
const tabPanel = (id: string, v: string): Node => ({
  ...node(id, 'box', [text(`${id}t`, v)]),
  props: { tabs: 'panel' },
  style: {
    base: { hidden: true },
    when: [{ state: 'tab', is: v, decl: { hidden: false } }],
  },
})
const tabList = (): Node => ({
  ...node('tl', 'row', [tabBtn('b1', 'talks'), tabBtn('b2', 'papers')]),
  props: { tabs: 'list' },
})

test('tabs are announced as tabs: roles, selection and the ids that tie tab and panel together', () => {
  const html = page(
    siteWith([
      stateRoot([tabList(), tabPanel('p1', 'talks'), tabPanel('p2', 'papers')]),
    ]),
  ).html
  assert.match(html, /<div[^>]*role="tablist"/)
  assert.match(
    html,
    /<button(?=[^>]*role="tab")(?=[^>]*id="w-b1")(?=[^>]*aria-selected="true")(?=[^>]*aria-controls="w-p1")/,
  )
  assert.match(
    html,
    /<button(?=[^>]*id="w-b2")(?=[^>]*aria-selected="false")(?=[^>]*aria-controls="w-p2")/,
  )
  assert.match(
    html,
    /<div(?=[^>]*role="tabpanel")(?=[^>]*id="w-p1")(?=[^>]*aria-labelledby="w-b1")/,
  )
  assert.match(
    html,
    /<div(?=[^>]*role="tabpanel")(?=[^>]*id="w-p2")(?=[^>]*aria-labelledby="w-b2")/,
  )
  const loose = compile(siteWith([stateRoot([tabBtn('b1', 'talks')])]))
  assert.equal(loose.ok, false, 'a tab with no list around it is refused')
})

test('only the selected tab is a tab stop', () => {
  const html = page(
    siteWith([
      stateRoot([tabList(), tabPanel('p1', 'talks'), tabPanel('p2', 'papers')]),
    ]),
  ).html
  assert.match(html, /<button(?=[^>]*id="w-b1")(?=[^>]*tabindex="0")/)
  assert.match(html, /<button(?=[^>]*id="w-b2")(?=[^>]*tabindex="-1")/)
})

test('a tab list whose state starts on no tab still has one tab stop', () => {
  const root = stateRoot([
    tabList(),
    tabPanel('p1', 'talks'),
    tabPanel('p2', 'papers'),
  ])
  root.state = [
    { name: 'tab', values: ['talks', 'papers', 'none'], initial: 'none' },
  ]
  const html = page(siteWith([root])).html
  assert.match(html, /<button(?=[^>]*id="w-b1")(?=[^>]*tabindex="0")/)
  assert.match(html, /<button(?=[^>]*id="w-b2")(?=[^>]*tabindex="-1")/)
  assert.doesNotMatch(html, /aria-selected="true"/)
})

const tabBlock = (id: string): Node => ({
  ...node(id, 'column', [
    {
      ...node(`${id}l`, 'row', [
        tabBtn(`${id}b1`, 'a'),
        tabBtn(`${id}b2`, 'z'),
      ]),
      props: { tabs: 'list' },
    },
    tabPanel(`${id}p1`, 'a'),
    tabPanel(`${id}p2`, 'z'),
  ]),
  state: [{ name: 'tab', values: ['a', 'z'], initial: 'a' }],
})
const tied = (html: string, tabs: number) => {
  const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]))
  const refs = [
    ...html.matchAll(/aria-(?:controls|labelledby)="([^"]+)"/g),
  ].map(m => m[1])
  assert.equal((html.match(/role="tab"/g) ?? []).length, tabs)
  assert.equal(refs.length, tabs * 2)
  assert.ok(
    refs.every(r => ids.has(r)),
    html,
  )
}

test('tabs inside a repeat get aria ids that resolve', () => {
  const list: Node = {
    ...node('tabsl', 'list', [tabBlock('it')]),
    repeat: { source: 'projects' },
  }
  tied(page(siteWith([list]), { data: rows('A', 'B') }).html, 4)
})

test('tabs inside a component used twice get aria ids that resolve', () => {
  const inst = (id: string): Node => ({
    id,
    kind: 'instance',
    name: id,
    slot: {},
    component: 'tabs',
  })
  const doc = siteWith([inst('u1'), inst('u2')], {
    components: [
      {
        id: 'tabs',
        name: 'Tabs',
        root: tabBlock('m'),
        props: [],
        variants: [],
      },
    ],
  })
  tied(page(doc).html, 4)
})

// ---- stats and ceilings ----

test('stats match the output', () => {
  const r = page(siteWith([text('t', 'Hello'), stateful()]))
  assert.equal(r.stats.bytes, byteLength(r.html))
  assert.equal(r.stats.styleBytes, byteLength(r.css))
  assert.equal(r.scripts.length, 1)
  assert.equal(r.stats.scriptBytes.states, byteLength(STATES_SCRIPT))
  assert.equal(
    r.stats.scriptBytes.base + r.stats.scriptBytes.states,
    byteLength(r.scripts.map(s => s.code).join(';')),
  )
  assert.ok(
    r.html.includes(`>${r.scripts.map(s => s.code).join(';')}</script>`),
  )
  const base = page(siteWith([text('t', 'Hello')]))
  assert.equal(base.scripts.length, 0)
  assert.equal(base.stats.scriptBytes.base, 0)
  assert.ok(r.css.length > 0 && r.html.includes(r.css))
  assert.equal(page(siteWith([text('t', 'Hello')])).stats.scriptBytes.states, 0)
})

test('elements and depth count the expanded tree, nested repeats included', () => {
  const inner = projectsList('in')
  const outer = projectsList('out')
  outer.children![0].children!.push(inner)
  const r = page(siteWith([outer]), { data: rows('A', 'B', 'C') })
  const body = r.html.slice(
    r.html.indexOf('<body>') + 6,
    r.html.indexOf('</body>'),
  )
  assert.equal(r.stats.elements, body.match(/<[a-zA-Z][^>]*>/g)!.length)
  assert.ok(r.stats.elements >= 25, `got ${r.stats.elements}`)
  assert.ok(r.stats.depth >= 5, `depth ${r.stats.depth}`)
})

test('a page over a ceiling still compiles and reports RESOURCE_LIMIT_EXCEEDED', () => {
  const many = Array.from({ length: 1_800 }, (_, i) =>
    node(`n${i}`, 'column', undefined),
  ).map((n, i) => ({
    ...n,
    style: { base: { width: { n: i + 1, unit: 'px' as const } } },
  }))
  const r = page(siteWith(many))
  assert.ok(r.stats.styleBytes > BUDGETS.css, String(r.stats.styleBytes))
  assert.equal(r.problems[0].code, 'RESOURCE_LIMIT_EXCEEDED')
  assert.equal(r.problems[0].path, 'css')
})

test('a list past the node limit stops there and reports it, in bounded time', () => {
  const big = Array.from({ length: 10_000 }, (_, i) => ({ title: `P${i}` }))
  const outer = projectsList('out')
  outer.repeat!.max = 200
  const inner = projectsList('in')
  inner.repeat!.max = 200
  outer.children![0].children!.push(inner)
  const t0 = Date.now()
  const r = page(siteWith([outer]), { data: { rows: { projects: big } } })
  assert.ok(Date.now() - t0 < 5000)
  // the cut and the ceiling are one cause: reported once
  assert.equal(
    r.problems.filter(
      p => p.code === 'RESOURCE_LIMIT_EXCEEDED' && p.path === 'elements',
    ).length,
    1,
  )
  assert.ok(r.stats.elements <= BUDGETS.elements + 10)
})

// ---- refusals ----

test('an invalid document, an unknown page, and rows that break the source schema compile nothing', () => {
  const bad = compile(siteWith([node('x', 'frame')]))
  const unknown = compile(siteWith([text('t', 'x')]), {}, 'nope')
  const rowsBad = compile(siteWithProjectsList(), {
    data: { rows: { projects: [{ title: 3 } as never] } },
  })
  const notList = compile(siteWithProjectsList(), {
    data: { rows: { projects: 'x' as never } },
  })
  for (const r of [bad, unknown, rowsBad, notList]) {
    assert.equal(r.ok, false)
    assert.ok(!r.ok && r.problems.length > 0)
  }
  assert.equal(!unknown.ok && unknown.problems[0].code, 'INVALID_DOCUMENT')
  assert.ok(!rowsBad.ok && rowsBad.problems[0].path?.startsWith('projects'))
})

test('a font address that is not a plain path or address is refused', () => {
  for (const fontBase of [
    '/_fonts);x{}',
    '</style>',
    '/a b',
    "/a'b",
    'javascript:x',
    '//host/f',
    '/a;b',
    '/a\\b',
  ])
    assert.deepEqual(
      compile(siteWith([text('t', 'x')]), { fontBase }).ok,
      false,
      fontBase,
    )
  for (const fontBase of [
    '/_fonts',
    'https://cdn.example.org/fonts',
    '/a/b-c_d.e',
  ])
    assert.ok(compile(siteWith([text('t', 'x')]), { fontBase }).ok, fontBase)
})

test('a mode that is not live or edit is refused, by every entry point', () => {
  const doc = siteWith([text('t', 'x')])
  for (const mode of ['foo', '', 3, null])
    for (const r of [
      compile(doc, { mode: mode as never }),
      compileSubtree(doc, 'home', 't', { registry, mode: mode as never }),
    ]) {
      assert.equal(r.ok, false, String(mode))
      assert.ok(!r.ok && r.problems.some(p => p.path === 'mode'))
    }
  for (const mode of ['live', 'edit'] as const)
    assert.ok(compile(doc, { mode }).ok, mode)
})

test('input that is not a document returns problems and does not throw', () => {
  for (const doc of [null, 7, {}, { pages: 3 }])
    assert.equal(compile(doc as never).ok, false)
})

test('a throw inside the compile steps becomes a problem naming the page', () => {
  const boom: KindSpec = {
    role: 'container',
    parents: 'any',
    tag: () => {
      throw new Error('outside code failed')
    },
    display: () => 'block',
    props: {},
    styles: [],
    states: [],
    bindable: [],
    repeatable: true,
    label: 'Boom',
    icon: 'x',
  }
  const reg = createRegistry()
  reg.use({ ...DEMO_PLUGIN, kinds: { boom: boom } })
  const r = compilePage(siteWith([node('b', 'boom')]), 'home', {
    registry: reg,
  })
  assert.equal(r.ok, false)
  assert.ok(!r.ok)
  assert.equal(r.problems[0].code, 'INVALID_DOCUMENT')
  assert.ok(r.problems[0].message.includes('home'))
})

test('a free slot that is not a finite row is refused, not thrown', () => {
  const far = text('a', 'a', { slot: { x: 0, y: Infinity, w: 24, h: 2, z: 0 } })
  const free = { ...node('fr', 'free', [far]) }
  const r = compile(siteWith([free]))
  assert.equal(r.ok, false)
})

// ---- hostile text ----

test('hostile text in the site name, page title, a row and a setting cannot open a tag', () => {
  const evil = '</title></style></script><script>window.x=1</script>'
  const inserted = insertBlock(registry, 'demo', 'default', 'abc')
  assert.ok(inserted.ok)
  const set = applySetting(registry, inserted.root, 'heading', evil)
  assert.ok(set.ok)
  const doc = siteWithProjectsList({ name: evil, title: evil })
  doc.pages[0].root.children!.push(set.root)
  const r = page(doc, { data: rows(evil) })
  assert.ok(
    (r.html.match(/&lt;\/script&gt;/g)?.length ?? 0) >= 4,
    'written as text in each place',
  )
  assert.equal(r.html.match(/<script>/g), null)
  assert.ok(!r.html.includes('window.x=1</script><'))
  assert.ok(!r.html.includes('<script>window.x'))
  assert.equal(r.html.match(/<\/script>/g), null)
  assert.equal(r.html.match(/<\/style>/g)?.length, 1)
  assert.equal(r.html.match(/<\/title>/g)?.length, 1)
  assert.ok(r.html.includes('&lt;/title&gt;&lt;/style&gt;'))
})

// ---- untouched sample content ----

test('a published page leaves out an untouched sample text, header and footer included; the editor keeps it', () => {
  const sample = (id: string, words: string) =>
    text(id, words, {
      props: { level: 'p', runs: [{ text: words }], sample: true },
    })
  const doc = siteWith([
    node('blk', 'column', [
      text('own', 'Mine'),
      sample('s1', 'Write a quote.'),
    ]),
  ])
  doc.header = node('header', 'column', [
    text('hown', 'Menu'),
    sample('s2', 'Write a tagline.'),
  ])
  doc.footer = node('footer', 'column', [
    text('fown', 'Foot'),
    sample('s3', 'Write a note.'),
  ])
  const live = page(doc).html
  for (const w of ['Mine', 'Menu', 'Foot']) assert.ok(live.includes(w), w)
  for (const w of ['Write a quote.', 'Write a tagline.', 'Write a note.'])
    assert.ok(!live.includes(w), w)
  const edit = page(doc, { mode: 'edit' }).html
  for (const w of ['Write a quote.', 'Write a tagline.', 'Write a note.'])
    assert.ok(edit.includes(w), w)
})

test("words set through a setting are the owner's and are written in live and edit mode", () => {
  const inserted = insertBlock(registry, 'demo', 'default', 'abc')
  assert.ok(inserted.ok)
  const fresh = siteWith([inserted.root])
  assert.ok(page(fresh, { mode: 'edit' }).html.includes('Old'))
  assert.ok(
    !page(fresh).html.includes('Old'),
    'the untouched sample is not published',
  )
  const set = applySetting(registry, inserted.root, 'heading', 'Selected work')
  assert.ok(set.ok)
  for (const mode of ['live', 'edit'] as const)
    assert.ok(
      page(siteWith([set.root]), { mode }).html.includes('Selected work'),
      mode,
    )
})

// ---- words set on a component use are the owner's ----

const hours: SiteDocument['components'][number] = {
  id: 'c1',
  name: 'Hours',
  root: node('m', 'column', [
    text('title', 'Office hours', {
      props: { level: 'h2', runs: [{ text: 'Office hours' }], chrome: true },
    }),
    text('times', 'Write the days and times.', {
      props: {
        level: 'p',
        runs: [{ text: 'Write the days and times.' }],
        sample: true,
      },
    }),
  ]),
  props: [
    {
      key: 't',
      label: 'Times',
      type: 'text',
      part: 'times',
      field: 'text',
      default: 'Write the days and times.',
    },
  ],
  variants: [],
}
const use = (more: Partial<Node> = {}): Node => ({
  ...node('u1', 'instance'),
  component: 'c1',
  ...more,
})
const withUse = (n: Node, c = hours) =>
  siteWith([node('root2', 'column', [n])], { components: [c] })

test('words an override, a property or a variant sets on a component use are written in a live page; an untouched use shows nothing', () => {
  const words = (n: Node, c?: typeof hours) => page(withUse(n, c)).html
  assert.ok(
    words(
      use({
        overrides: { times: { props: { runs: [{ text: 'Tuesdays 10-12' }] } } },
      }),
    ).includes('Tuesdays 10-12'),
  )
  assert.ok(words(use({ set: { t: 'Mondays 2-4' } })).includes('Mondays 2-4'))
  const untouched = words(use())
  assert.ok(
    !untouched.includes('Write the days and times.') &&
      !untouched.includes('Office hours'),
  )
  const variant = {
    ...hours,
    props: [
      {
        key: 'look',
        label: 'Look',
        type: 'choice' as const,
        options: ['a', 'b'],
        default: 'a',
      },
    ],
    variants: [
      {
        when: { look: 'b' },
        patch: { times: { props: { runs: [{ text: 'Fridays' }] } } },
      },
    ],
  }
  assert.ok(words(use({ set: { look: 'b' } }), variant).includes('Fridays'))
  assert.ok(!words(use({ set: { look: 'a' } }), variant).includes('Fridays'))
  // and the editor still shows the sample
  assert.ok(
    page(withUse(use()), { mode: 'edit' }).html.includes(
      'Write the days and times.',
    ),
  )
})

test('the states script ships only when a state attribute or trigger entry is written', () => {
  const names = (doc: SiteDocument) => {
    const r = page(doc)
    assert.ok(r.ok)
    return r.scripts.map(s => s.name)
  }
  const hiddenEverywhere = {
    ...stateful(),
    hide: {
      desktop: true as const,
      tablet: true as const,
      phone: true as const,
    },
  }
  // not drawn, so no attribute and no script
  const doc = siteWith([text('t', 'x'), hiddenEverywhere])
  const r = page(doc)
  assert.ok(r.ok && !r.html.includes('data-s-tab'))
  assert.deepEqual(names(doc), [])
  // drawn: attribute, trigger entry and script together
  const shown = page(siteWith([text('t', 'x'), stateful()]))
  assert.ok(shown.ok)
  assert.ok(shown.html.includes('data-s-tab="talks"'))
  assert.ok(shown.html.includes('data-s-on='))
  assert.deepEqual(
    shown.scripts.map(s => s.name),
    ['states'],
  )
  // a state on the header root is written on the wrapper: the script follows what was written
  const withHeader = siteWith([text('t', 'x')])
  withHeader.header = {
    ...withHeader.header,
    state: [{ name: 'm', values: 'on-off', initial: 'off' }],
  } as never
  const h = page(withHeader)
  assert.ok(h.ok)
  assert.equal(
    h.scripts.some(s => s.name === 'states'),
    h.html.includes('data-s-m="off"'),
  )
})

// ---- measure mode ----

test('measure mode is live mode plus data-id', () => {
  for (const [name, doc, options] of FIXTURES) {
    const live = compilePage(doc, 'home', { ...options, mode: 'live' })
    const measured = compilePage(doc, 'home', { ...options, mode: 'measure' })
    assert.ok(live.ok && measured.ok, name)
    assert.equal(
      measured.html.replace(/ data-id="[^"]*"/g, ''),
      live.html,
      name,
    )
    assert.equal(measured.css, live.css, name)
    assert.deepEqual(measured.scripts, live.scripts, name)
  }
})

test('pulse and drift animate on a live page only: edit and measure hold still, the pattern stays', () => {
  const doc = siteWith([
    {
      ...node('p', 'box', []),
      style: { base: { pulse: { kind: 'ping', ms: 1800 } } },
      props: {
        pattern: { tile: 'dots', color: 'brand', strength: 40, drift: 'x' },
      },
    },
  ])
  const live = page(doc, { mode: 'live' }).css
  assert.ok(live.includes('animation:var(--s-pu)'))
  assert.ok(live.includes('@keyframes s-dr-'))
  for (const mode of ['edit', 'measure'] as const) {
    const css = page(doc, { mode }).css
    assert.ok(!css.includes('animation:var(--s-pu)'), mode)
    assert.ok(!css.includes('@keyframes s-dr-'), mode)
    assert.ok(css.includes('background:'), `${mode}: the pattern stays`)
  }
})

test('measure mode writes data-id on every node element, and a repeated node carries its id once per row', () => {
  const doc = siteWith([text('t', 'Hello'), stateful()])
  const r = page(doc, { mode: 'measure' })
  for (const id of ['homeroot', 't', 'tabs', 'tabsgo'])
    assert.ok(r.html.includes(`data-id="${id}"`), id)
  assert.ok(r.scripts.length > 0, 'the live scripts stay')
  const list = page(siteWithProjectsList(), {
    mode: 'measure',
    data: rows('Alpha', 'Beta'),
  })
  const ids = [...list.html.matchAll(/ data-id="([^"]*)"/g)].map(m => m[1])
  assert.deepEqual(ids, [
    'homeroot',
    'plist',
    'plistitem~0',
    'plisttitle~0',
    'plistitem~1',
    'plisttitle~1',
  ])
})

test('mode "print" is refused', () => {
  const r = compile(siteWith([text('t', 'x')]), { mode: 'print' as never })
  assert.ok(!r.ok && r.problems.some(p => p.path === 'mode'))
})

test('a labelled tab list keeps role tablist, and a labelled panel keeps role tabpanel', () => {
  const list = { ...tabList(), props: { tabs: 'list', labelledBy: 'cap' } }
  const panel = {
    ...tabPanel('p1', 'talks'),
    props: { tabs: 'panel', labelledBy: 'cap' },
  }
  const h = page(
    siteWith([
      text('cap', 'Years'),
      stateRoot([list, panel, tabPanel('p2', 'papers')]),
    ]),
  ).html
  assert.match(h, /<div(?=[^>]*role="tablist")(?=[^>]*aria-labelledby="w-cap")/)
  assert.match(
    h,
    /<div(?=[^>]*role="tabpanel")(?=[^>]*id="w-p1")(?=[^>]*aria-labelledby="w-cap")/,
  )
})

const links = { page: (s: string) => s, file: () => undefined }
const linksTo = (...urls: string[]) =>
  siteWith(
    urls.map((url, i) => ({
      ...node(`b${i}`, 'button'),
      props: { label: 'Go', link: { url } },
    })),
  )
/** The DNS tags of a compiled page, in order. */
const dnsTags = (html: string) =>
  html.match(
    /<meta http-equiv="x-dns-prefetch-control"[^>]*>|<link rel="dns-prefetch"[^>]*>/g,
  ) ?? []
const prefetch = (host: string) =>
  `<link rel="dns-prefetch" href="https://${host}">`

test('dnsPrefetch true names each outside host the page links to once, in document order, and false writes the one meta', () => {
  const doc = linksTo(
    'https://b.example.com/x',
    'http://a.example.org:8080/y',
    'https://B.example.com/z?q=1',
    'mailto:a@mail.example',
    '/about',
    '#part',
  )
  const bare = page(doc, { links }).html
  assert.deepEqual(dnsTags(bare), [])
  const on = page({ ...doc, dnsPrefetch: true }, { links }).html
  assert.deepEqual(dnsTags(on), [
    prefetch('b.example.com'),
    prefetch('a.example.org'),
  ])
  assert.ok(on.indexOf('dns-prefetch') < on.indexOf('<style>'))
  assert.equal(
    dnsTags(on).reduce((h, t) => h.replace(t, ''), on),
    bare,
  )
  const off = page({ ...doc, dnsPrefetch: false }, { links }).html
  assert.deepEqual(dnsTags(off), [
    '<meta http-equiv="x-dns-prefetch-control" content="off">',
  ])
})

test('dnsPrefetch names 8 hosts at most, and a page wins over the site, false included', () => {
  const doc = linksTo(
    ...Array.from({ length: 10 }, (_, i) => `https://h${i}.example.com/`),
  )
  doc.dnsPrefetch = true
  assert.deepEqual(
    dnsTags(page(doc, { links }).html),
    Array.from({ length: 8 }, (_, i) => prefetch(`h${i}.example.com`)),
  )
  doc.pages[0]!.dnsPrefetch = false
  assert.equal(dnsTags(page(doc, { links }).html).length, 1)
  doc.dnsPrefetch = false
  doc.pages[0]!.dnsPrefetch = true
  assert.equal(dnsTags(page(doc, { links }).html).length, 8)
})

test('dnsPrefetch writes no tag for an IP address or localhost, and none of the 8 places goes to one', () => {
  const doc = linksTo(
    'https://1.2.3.4/',
    'http://0x7f.1/',
    'https://[::1]:8080/',
    'http://localhost:3000/',
    'http://app.localhost/',
    ...Array.from({ length: 8 }, (_, i) => `https://h${i}.example.com/`),
  )
  assert.deepEqual(
    dnsTags(page({ ...doc, dnsPrefetch: true }, { links }).html),
    Array.from({ length: 8 }, (_, i) => prefetch(`h${i}.example.com`)),
  )
})

test('dnsPrefetch leaves out the host of the site itself, where the host tells its address, and a link the page does not draw', () => {
  const doc = linksTo('https://me.example.com/blog', 'https://out.example.com/')
  doc.dnsPrefetch = true
  const own = {
    page: (slug: string) => `https://me.example.com${slug}`,
    file: () => undefined,
  }
  const out = [prefetch('out.example.com')]
  assert.deepEqual(dnsTags(page(doc, { links: own }).html), out)
  const canonical = {
    tag: 'link',
    attrs: { rel: 'canonical', href: 'https://me.example.com/' },
  }
  assert.deepEqual(dnsTags(page(doc, { links, head: [canonical] }).html), out)
  doc.pages[0]!.root.children![1]!.hide = {
    desktop: true,
    tablet: true,
    phone: true,
  }
  assert.deepEqual(dnsTags(page(doc, { links: own }).html), [])
})

test('dnsPrefetch writes nothing in the editor or on a measured page', () => {
  for (const dnsPrefetch of [true, false])
    for (const mode of ['edit', 'measure'] as const)
      assert.deepEqual(
        dnsTags(
          page(
            { ...linksTo('https://a.example.com/'), dnsPrefetch },
            { links, mode },
          ).html,
        ),
        [],
      )
})
