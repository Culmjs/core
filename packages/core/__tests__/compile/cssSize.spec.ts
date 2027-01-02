import '../asWritten.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { compilePage } from '../../src/index.ts'
import { compileStyles } from '../compileStyles.ts'
import type { Look, Node } from '../../src/document/index.ts'
import type { IslandDef } from '../../src/registry/island.ts'
import { baseCss, BASE_GROUPS } from '../../src/style/baseCss.ts'
import { SYSTEM_STACKS } from '../../src/style/fonts.ts'
import {
  agentRegistry,
  LOOK,
  pressTool,
  siteWith,
  text,
  twoPages,
} from '../kit.ts'
import { counter, island, packageRegistry, registryWith } from '../islandKit.ts'
import {
  beta3,
  BETA5,
  featuresDoc,
  listDoc,
  PAGES,
  pageOf,
  placeholderDoc,
  plainDoc,
  sameTree,
  styleOf,
} from './cssSize.fixtures.ts'

const CORE_FIRST = ':where(*,*::before,*::after)'
/** beta.3's `BASE_CSS`: its 4,505 B, from its first rule, in the plain page. */
const beta3Base = () => {
  const css = styleOf(beta3('plain'))
  const at = css.indexOf(CORE_FIRST)
  return css.slice(at, at + 4505)
}
const all = new Set(BASE_GROUPS)
const FORM_LINK =
  ':where(.s-embed-form){background:var(--s-ink);color:var(--s-bg)}' +
  ':where(.s-embed-form) :where(span){background:none}'

const SKIP =
  ':where(.s-skip){position:absolute;inset-inline-start:8px;top:8px;z-index:50;padding:8px 12px;background:var(--s-bg);color:var(--s-ink);transform:translateY(-200%)}:where(.s-skip):focus{transform:none}'

const HELP =
  ':where(.s-hint,.s-error){font-size:.875em;font-weight:400}:where(.s-error){color:color-mix(in srgb,#d92d20 70%,var(--s-ink))}:where(.s-words){display:flex;flex-direction:column;gap:2px;min-width:0}:where(.s-to){scroll-margin-top:3em}'
const LABEL =
  ':where(.s-site) :where(.s-lb){font-family:var(--s-label,inherit);text-transform:var(--s-label-case,none);letter-spacing:var(--s-label-track,normal)}'
const LONG_FORM =
  ':where(.s-site) :where(blockquote){margin:0}:where(.s-site) :where(th,caption){text-align:inherit}'
const PICTURE =
  ':where(.s-pic,.s-pic-w){height:auto}:where(.s-pic-w){width:auto}'
const READ =
  ':where(.s-site) :where([aria-current=location]){text-decoration:underline;text-underline-offset:4px}'
const LINKS =
  ':where(.s-site) :where(header,nav){--s-lu:none;--s-lv:none}:where(.s-a){color:var(--s-lc,var(--s-brand));text-decoration-line:var(--s-lu,underline)}:where(.s-a:hover,.s-a:focus-visible){color:var(--s-lh,var(--s-lc,var(--s-brand)));text-decoration-line:var(--s-lv,var(--s-lu,underline))}'
const CALENDAR =
  ':where(.s-cal){display:flex;flex-wrap:wrap;gap:8px}.s-cal>select{width:auto;flex:1 1 auto;min-width:0}'
// beta.12: the handles of one range
const HANDLES =
  /\.s-many\{display:grid.*?\.s-many>input:first-child\{border:1px solid\}\}/
// beta.12: a field for a file
const FILE =
  /input\[type=file\]::file-selector-button\{.*?\.s-file>input\+svg\{[^}]*\}/
const TWO =
  ':where(.s-two){--s-ar:var(--s-ar-w)}:where(.s-two>svg:last-of-type){display:none}@media (max-width:600px){:where(.s-two){--s-ar:var(--s-ar-p)}:where(.s-two>svg:first-of-type){display:none}:where(.s-two>svg:last-of-type){display:inline}}'
// code reads left to right on a right-to-left page (beta.11)
const CODE =
  ':where(.s-code){font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.9em;direction:ltr;unicode-bidi:isolate;padding:.1em .3em;border-radius:4px;background:color-mix(in srgb,currentColor 8%,transparent);-webkit-box-decoration-break:clone;box-decoration-break:clone}:where(.s-code code){font:inherit}'

test('the plain page writes no flex:0 1 auto, and keeps the flex of a grown or sized child', () => {
  const css = styleOf(pageOf(plainDoc()))
  assert.ok(!css.includes('flex:0 1 auto'))
  assert.ok(css.includes('flex:1 1 0%'))
  assert.ok(css.includes('flex:0 1 200px'))
})

test("every page keeps beta.3's element tree", () => {
  for (const [name, { doc, mode }] of Object.entries(PAGES))
    sameTree(pageOf(doc(), mode), beta3(name))
})

test("baseCss with every group equals beta.3's BASE_CSS, and the form link's rule", () => {
  const was = beta3Base()
  assert.equal(Buffer.byteLength(was), 4505)
  assert.ok(was.endsWith('font:500 14px/1.4 system-ui,sans-serif}'))
  // the two rules beta.4 adds to the embed group, right after the link's rules
  const at = was.indexOf(':where(.s-embed) :where(iframe)')
  // the skip rule (beta.9) and a field's help and error code among words a linked button's label, quotes and table heads, a picture's own size the two views of a chart, the `links` style and the part being read (beta.11) are groups of their own; beta.3 had none
  const everyRule = baseCss(all)
    .replace(SKIP, '')
    .replace(CALENDAR, '')
    .replace(HELP, '')
    .replace(CODE, '')
    .replace(LABEL, '')
    .replace(LONG_FORM, '')
    .replace(PICTURE, '')
    .replace(HANDLES, '')
    .replace(FILE, '')
    .replace(TWO, '')
    .replace(LINKS, '')
    .replace(READ, '')
  assert.equal(everyRule, BETA5(was.slice(0, at) + FORM_LINK + was.slice(at)))
  assert.equal(
    everyRule.length,
    was.length + FORM_LINK.length + 2 * 'color-scheme:dark;'.length + 16,
  )
})

test('a page writes only the base groups its markup uses', () => {
  const plain = styleOf(pageOf(plainDoc()))
  assert.ok(plain.includes('form button[type=submit]'))
  assert.ok(plain.includes('.s-mk-end'))
  for (const gone of [
    's-embed-go',
    'data-s-pattern=glow',
    'dialog:not([open])',
    's-placeholder',
    's-a)',
    'aria-current=location',
  ])
    assert.ok(!plain.includes(gone), gone)
  const features = styleOf(pageOf(featuresDoc()))
  for (const kept of [
    's-embed-go',
    'data-s-pattern=glow',
    'data-s-pattern=cells',
    'dialog:not([open])',
    '[popover]:not(:popover-open)',
    '.s-mk-none',
  ])
    assert.ok(features.includes(kept), kept)
  // it has no form, and no placeholder
  assert.ok(
    !features.includes('.s-trap') && !features.includes('.s-placeholder'),
  )
})

test("a form inside a live list's row template keeps the form rules", () => {
  const css = styleOf(pageOf(listDoc()))
  assert.ok(css.includes('.s-trap') && css.includes('form button[type=submit]'))
  assert.ok(!styleOf(pageOf(siteWith([text('t', 'x')]))).includes('.s-trap'))
})

test('edit mode writes the placeholder rule for a sample image, and the live page does not', () => {
  const doc = placeholderDoc()
  assert.ok(styleOf(pageOf(doc, 'edit')).includes(':where(.s-placeholder)'))
  assert.ok(!styleOf(pageOf(doc, 'live')).includes('.s-placeholder'))
})

const GROUPED = {
  layer: 'dialog:not([open])',
  form: ':where(.s-trap)',
  table: ':where(th,caption)',
  quote: ':where(blockquote)',
}
const NEVER = ['s-embed-go', 'data-s-pattern', 's-placeholder', 's-mk-', 's-to']
/** The groups of elements a page's CSS has rules for; a group of Culm's own classes fails. */
const has = (css: string) => {
  for (const g of NEVER) assert.ok(!css.includes(g), g)
  return Object.entries(GROUPED).flatMap(([k, v]) =>
    css.includes(v) ? [k] : [],
  )
}

test('an island, a host script or a tool script brings the base rules of the elements its text makes, and no others', () => {
  const page = (module: string, creates?: IslandDef['creates']) => {
    const def = counter({ module, budget: 20000, ...(creates && { creates }) })
    const r = compilePage(siteWith([island('a')]), 'home', {
      registry: registryWith(def),
      mode: 'live',
    })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    assert.deepEqual(r.problems, [])
    return has(styleOf(r.html))
  }
  const m = (body: string) => `export default (el)=>{${body}}`
  assert.deepEqual(page(m('el.textContent=1')), [])
  for (const [body, groups] of [
    ['el.innerHTML="<dialog>"', ['layer']],
    ['document.createElement("dialog")', ['layer']],
    ['el.firstChild.showModal()', ['layer']],
    ['el.setAttribute("popover","")', ['layer']],
    ['document.createElement("form")', ['form']],
    ['el.innerHTML=`<FORM action=x>`', ['form']],
    ['h("th",{})', ['table']],
    ["el.innerHTML='<caption>a</caption>'", ['table']],
    ['h("blockquote")', ['quote']],
    // names that only begin alike
    ['el.innerHTML="<thead></thead>";const formal=1,dialogue=2', []],
  ] as const)
    assert.deepEqual(page(m(body)), groups, body)
  // what the text does not show, the descriptor says
  assert.deepEqual(page(m('el.innerHTML=x'), ['form', 'quote']), [
    'form',
    'quote',
  ])

  const host = (hostScripts: string[]) => {
    const r = compilePage(siteWith([text('t', 'x')]), 'home', {
      registry: registryWith(counter()),
      mode: 'live',
      hostScripts,
    })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return has(styleOf(r.html))
  }
  assert.deepEqual(host(['window.a=1']), [])
  assert.deepEqual(host(['window.a=1', 'x("form")']), ['form'])
})

test('a frame brings no base rule: its document is its own', () => {
  const def = counter({
    module: 'export default el=>{el.innerHTML="<form>"}',
    budget: 20000,
    creates: ['quote'],
  })
  const r = compilePage(siteWith([island('a')]), 'home', {
    registry: packageRegistry(def),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.ok(r.html.includes('data-f="counter"'))
  assert.deepEqual(has(styleOf(r.html)), [])
})

test('the skip rule is in the CSS only when the link is', () => {
  assert.ok(baseCss(all).includes(SKIP))
  assert.ok(!baseCss(new Set()).includes('s-skip'))
  const withLink = baseCss(new Set(['skip'] as const))
  assert.equal(withLink, baseCss(new Set()) + SKIP.replace(/^/, ''))
  assert.equal(Buffer.byteLength(SKIP), 200)
})

test('a page with no group writes the core only', () => {
  const css = styleOf(pageOf(siteWith([])))
  const core = baseCss(new Set())
  // beta.3's core, and the 18 B of `color-scheme:dark;` each dark scheme rule (fixed and auto) has since
  assert.equal(Buffer.byteLength(core), 4505 - 2392 + 2 * 18)
  assert.equal(Buffer.byteLength(core), 2149)
  // no font faces on this page: the style starts with the core rules
  assert.ok(css.startsWith(core))
  assert.ok(css.indexOf(CORE_FIRST) === 0)
  for (const gone of [
    '.s-trap',
    's-mk-',
    's-embed',
    'data-s-pattern',
    'popover',
    's-placeholder',
  ])
    assert.ok(!core.includes(gone), gone)
  assert.ok(core.includes('.s-vh') && core.includes('.s-sent'))
})

test("a page that loads a plug-in's tool script has the base rules of what that script makes", () => {
  const page = (tools: boolean, nodes = [pressTool('go')]) => {
    const r = compilePage(
      twoPages(nodes, [text('t', 'Hi')], tools ? { agents: { tools } } : {}),
      'home',
      { registry: agentRegistry('x("dialog")'), mode: 'live' },
    )
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return { css: styleOf(r.html), loads: r.html.includes('_culm/agent.js') }
  }
  const on = page(true)
  assert.ok(on.loads)
  assert.deepEqual(has(on.css), ['layer'])
  // tools off, or a page with no tool: the script is not loaded, and the groups follow the markup
  for (const off of [page(false), page(true, [text('x', 'Hi')])]) {
    assert.ok(!off.loads)
    assert.deepEqual(has(off.css), [])
  }
})

const STACKS = Object.values(SYSTEM_STACKS)

test('a style that names a look font writes its variable', () => {
  const css = styleOf(pageOf(plainDoc()))
  for (const v of ['head', 'body', 'label'])
    assert.match(
      css,
      new RegExp(`\\.c\\d+\\{[^}]*font-family:var\\(--s-${v}\\)`),
      v,
    )
  // the look block holds the stacks; no class rule repeats one
  for (const stack of STACKS)
    assert.ok(!css.includes(`font-family:${stack}`), stack)
})

test('a font the look does not use stays literal', () => {
  const doc = siteWith([
    {
      ...text('t', 'Hi'),
      style: { base: { font: 'sys:mono' } },
    },
  ])
  const css = styleOf(pageOf(doc))
  assert.ok(css.includes(`font-family:${SYSTEM_STACKS.mono}`))
  assert.ok(!css.includes('font-family:var(--s-label)'))
})

test('the look block still defines the variables with the stacks', () => {
  const css = styleOf(pageOf(plainDoc()))
  assert.ok(css.includes(`--s-head:${SYSTEM_STACKS.serif}`))
  assert.ok(css.includes(`--s-body:${SYSTEM_STACKS.sans}`))
  assert.ok(css.includes(`--s-label:${SYSTEM_STACKS.mono}`))
  assert.ok(!css.includes('--s-head:var('))
})

test('a font ref with no family writes nothing, as before', () => {
  // compileStyles takes the stored values as they are; the page compiler refuses a font the site lacks. The look's own ref is the one the guard must not turn into var(--s-head), whose stack would fall back to sans.
  const ref = 'cat:nosuch'
  const look = {
    ...LOOK,
    headingFont: ref,
    bodyFont: ref,
  } as Look
  const node: Node = {
    id: 't',
    kind: 'text',
    name: 't',
    slot: {},
    props: { level: 'p', runs: [] },
    style: { base: { font: ref, padding: 8 } } as Node['style'],
  }
  const { css } = compileStyles(
    { id: 'root', kind: 'free', name: 'P', slot: {}, children: [node] },
    {
      look,
      mode: 'live',
      style: { fileUrl: () => undefined, fontFamily: () => undefined },
    },
  )
  assert.match(css, /\.c\d+\{[^}]*padding/, 'the class rule is written')
  assert.ok(!/\.c\d+\{[^}]*font-family/.test(css))
})

test('measure mode reports the styleBytes of the build for a page with an island or a tool table', () => {
  const links = { page: (s: string) => s, file: (s: string) => s }
  const cases = [
    [siteWith([island('a')]), registryWith(counter())],
    [
      twoPages([pressTool('go')], [text('w', 'About')], {
        agents: { tools: true },
        navigation: 'swap',
      }),
      agentRegistry('x()'),
    ],
    // a tool whose button a showIf leaves out draws no table, so the build keeps only the drawn groups
    [
      twoPages(
        [
          {
            ...pressTool('go'),
            showIf: { from: 'site' as const, field: 'show' },
          },
        ],
        [text('w', 'About')],
        { agents: { tools: true } },
      ),
      agentRegistry('x()'),
    ],
  ] as const
  for (const [doc, registry] of cases) {
    const bytes = (mode: 'live' | 'measure') => {
      const r = compilePage(doc, 'home', { registry, links, mode })
      assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
      return r.stats.styleBytes
    }
    assert.equal(bytes('measure'), bytes('live'))
  }
})
