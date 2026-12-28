import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  checkedInput,
  checkedInputWith,
  prepare,
  siteElement,
} from '../../src/compile/page.ts'
import { writeHtml } from '../../src/compile/html.ts'
import { ICONS } from '../../src/compile/icons.ts'
import {
  compilePage,
  compileSurface,
  type CompiledSurface,
  type HtmlNode,
} from '../../src/compile/index.ts'
import { countElements } from '../../src/compile/live.ts'
import type { Data } from '../../src/data/index.ts'
import { find, type Node, type SiteDocument } from '../../src/document/index.ts'
import { API_VERSION } from '../../src/registry/index.ts'
import { classNames } from '../../src/compile/stylesRules.ts'
import { declarations } from '../../src/compile/surfaceCss.ts'
import {
  n,
  PROFILE,
  styledNodes,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'

const prepared = (doc: SiteDocument, data?: Data, form?: () => string) => {
  const registry = surfaceRegistry()
  const options = {
    registry,
    data,
    mode: 'measure' as const,
    ...(form
      ? { links: { page: (s: string) => s, file: () => '', form } }
      : {}),
  }
  const checked = checkedInputWith(doc, options, PROFILE, undefined)
  assert.deepEqual(checked.problems, [])
  const page = checked.doc.pages[0]
  const p = prepare(
    checked.doc,
    [page.root, checked.doc.header, checked.doc.footer],
    options,
    undefined,
    { sources: new Map(registry.sources().map(s => [s.name, s])) },
  )
  return { doc: checked.doc, page, p }
}

const draw = (doc: SiteDocument, data?: Data, form?: () => string) => {
  const d = prepared(doc, data, form)
  return writeHtml(siteElement(d.doc, d.page, d.p, { used: false })!)
}

/** The opening tags drawn for `id` and its copies, in order. */
const tags = (html: string, id: string) =>
  html.match(
    new RegExp(`<[a-z]+ [^<>]*data-id="${id}(~[a-z0-9~]*)?"[^<>]*>`, 'g'),
  ) ?? []
const tag = (html: string, id: string) => {
  const [first, ...more] = tags(html, id)
  assert.ok(first && !more.length, id)
  return first
}

const save = { name: 'save', description: 'Save the note' }
const click = (what: object) => ({ on: [{ on: 'click', do: what }] })
const button = (id: string, more: object = {}, props: object = {}) =>
  n(id, 'button', { props: { label: id, ...props }, ...more })
const field = (id: string, more: object = {}) =>
  n(id, 'field', {
    props: { name: 'message', label: id, key: 'note' },
    ...more,
  })
const actionForm = (...children: Node[]) =>
  n('fm', 'form', { action: save, children })

test('only a plain button submits an action form, which has no address and no names', () => {
  const html = draw(
    surfaceDoc(
      actionForm(
        button('away', click({ goTo: { url: 'https://example.com/' } })),
        button('flip', {
          state: [{ name: 'flipped', values: 'on-off', initial: 'off' }],
          ...click({ toggle: 'flipped' }),
        }),
        field('note'),
        n('wrap', 'box', {
          children: [
            n('more', 'details', {
              props: { summary: 'More', name: 'group' },
              children: [
                n('in', 'box', {
                  children: [
                    field('extra', { props: { name: 'name', key: 'who' } }),
                  ],
                }),
              ],
            }),
          ],
        }),
        button('send'),
      ),
    ),
  )
  assert.match(tag(html, 'send'), /type="submit"/)
  assert.match(tag(html, 'flip'), /type="button"/)
  assert.match(tag(html, 'away'), /type="button"/)
  const form = tag(html, 'fm')
  assert.match(form, /^<form /)
  assert.match(form, /method="dialog"/)
  assert.match(form, /data-a="save"/)
  assert.doesNotMatch(html, /action=|s-trap|type="hidden"/)
  assert.deepEqual(html.match(/ name="[^"]*"/g), [' name="group"'])
  assert.match(tag(html, 'more'), / name="group"/)
})

test('outside an action form a button is a button, and a plain form has no names', () => {
  const html = draw(
    surfaceDoc(
      button('go', { action: save }),
      button('idle'),
      button('read', {}, { link: { url: 'https://example.com/a' } }),
      n('plain', 'form', { children: [button('inplain'), field('inside')] }),
    ),
  )
  for (const id of ['go', 'idle', 'inplain'])
    assert.match(tag(html, id), /^<button [^>]*type="button"/, id)
  assert.match(tag(html, 'go'), /data-a="save"/)
  assert.doesNotMatch(tag(html, 'idle'), /data-a=/)
  assert.match(tag(html, 'read'), /^<a [^>]*href="https:\/\/example.com\/a"/)
  assert.match(tag(html, 'plain'), /method="dialog"/)
  assert.doesNotMatch(html, / name=|action=|type="submit"|s-trap/)
})

test('a click that steps a state says so on a surface', () => {
  const html = draw(
    surfaceDoc(
      n('box', 'box', {
        state: [{ name: 'pick', values: ['a', 'b'], initial: 'a' }],
        children: [
          button('next', click({ step: 'pick', by: 1, over: ['a', 'b'] })),
        ],
      }),
    ),
  )
  assert.match(tag(html, 'next'), / data-s-on="click:step:pick:1\.a\.b"/)
})

test('the form address of the caller is never asked for', () => {
  let asked = 0
  draw(
    surfaceDoc(actionForm(field('note'), button('send'))),
    undefined,
    () => (asked++, '/post'),
  )
  assert.equal(asked, 0)
})

const rowLinks = () =>
  surfaceDoc(
    actionForm(
      n('wrap', 'box', {
        children: [
          n('rows', 'list', {
            repeat: { source: 'tasks' },
            children: [
              n('item', 'box', {
                children: [
                  button('open', {
                    bind: { link: { from: 'item', field: 'title' } },
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
      button('send'),
    ),
  )
const ROWS: Data = {
  rows: {
    tasks: [
      { id: 'a', title: 'https://example.com/a' },
      { id: 'b', title: '' },
    ],
  },
}

test('a button whose row link is empty never submits', () => {
  // `expand` drops `bind` and leaves an empty address: that is what makes `submits` say no
  const d = prepared(rowLinks(), ROWS)
  const copy = find(d.p.trees[0], 'open~k62')!
  assert.equal(copy.bind, undefined)
  assert.deepEqual(copy.props?.link, { url: '' })

  const html = draw(rowLinks(), ROWS)
  const [full, empty, ...more] = tags(html, 'open')
  assert.equal(more.length, 0)
  assert.match(full!, /data-id="open~k61".*href="https:\/\/example.com\/a"/)
  assert.match(empty!, /^<a [^>]*data-id="open~k62"/)
  assert.doesNotMatch(empty!, /href=|type=/)
  assert.equal(html.match(/type="submit"/g)?.length, 1)
})

test('a mail link keeps its address', () => {
  const to = 'mailto:a@example.com'
  const html = draw(
    surfaceDoc(
      n('t', 'text', {
        props: { runs: [{ text: 'Write', link: { url: to } }] },
      }),
      button('mail', {}, { link: { url: to } }),
    ),
  )
  assert.equal(html.match(/href="mailto:a@example.com"/g)?.length, 2)
  assert.doesNotMatch(html, /data-u|data-d/)
})

test('rows without their own key stop a surface and not a site', () => {
  const registry = surfaceRegistry()
  const data = { rows: { tasks: [{ id: 'a' }, { id: 'a' }, {}] } }
  const doc = surfaceDoc()
  assert.deepEqual(
    checkedInputWith(doc, { registry, data }, PROFILE, undefined).problems.map(
      p => [p.rule, p.path],
    ),
    [
      ['surface.rowKey', 'tasks.1.id'],
      ['surface.rowKey', 'tasks.2.id'],
    ],
  )
  assert.deepEqual(checkedInput(doc, { registry, data }).problems, [])
})

test('a site form still posts, with its trap', () => {
  const doc = surfaceDoc(
    n('fm', 'form', { children: [field('note'), button('send')] }),
  )
  const out = compilePage(doc, 'home', { registry: surfaceRegistry() })
  assert.ok(out.ok)
  assert.match(out.html, /<form [^>]*method="post"/)
  assert.match(out.html, /class="s-trap"/)
  assert.match(out.html, /name="website"/)
  assert.match(out.html, /name="form" value="Contact"/)
  assert.match(out.html, /<textarea [^>]*name="message"/)
  assert.match(out.html, /type="submit"/)
  assert.doesNotMatch(out.html, /data-a=/)
})

const links = {
  page: (s: string) => s,
  file: (id: string) => `/f/${id}`,
  form: () => {
    throw new Error('links.form was called')
  },
}
const compile = (doc: SiteDocument, more: object = {}) =>
  compileSurface(doc, {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links,
    ...more,
  })
const okay = (r: CompiledSurface) => {
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const elements = (e: HtmlNode | string): HtmlNode[] =>
  typeof e === 'string' ? [] : [e, ...(e.children ?? []).flatMap(elements)]
const noRaw = (tree: HtmlNode) =>
  assert.deepEqual(
    elements(tree).filter(e => 'raw' in e),
    [],
  )
const text = (id: string, words = id, more: object = {}) =>
  n(id, 'text', { props: { runs: [{ text: words }] }, ...more })

test('a surface compiles to a wrapper around one div, no main, and its CSS', () => {
  const doc = surfaceDoc(text('t'))
  const r = okay(compile(doc))
  assert.equal(r.tree.tag, 'div')
  assert.ok(String(r.tree.attrs?.class).split(' ').includes('s-site'))
  assert.deepEqual(
    r.tree.children?.map(c => typeof c !== 'string' && c.tag),
    ['div'],
  )
  assert.ok(r.css.startsWith(':where(.s-site){all:initial'))
  assert.ok(r.css.includes('box-sizing:border-box'))
  assert.ok(/\.s-site\{--s-muted[^}]*;min-height:0;/.test(r.css))
  noRaw(r.tree)
  assert.equal(r.fonts, '')

  doc.look.bodyFont = 'cat:inter'
  const f = okay(compile(doc, { fontBase: '/x' }))
  assert.ok(f.fonts.includes('@font-face') && f.fonts.includes('url(/x/'))
  assert.ok(!f.css.includes('@font-face'))
  assert.equal(okay(compile(doc)).fonts, '')
})

test('a surface has the base rules of what it draws, and none of a page', () => {
  const css = (...nodes: Node[]) => okay(compile(surfaceDoc(...nodes))).css
  const empty = css()
  for (const none of [
    /where\((html|body)/,
    /s-header|s-sent|iframe|main|100d?vh/,
    /:where\((a|button|input|h1)\b/,
    /s-vh|aria-current|nav a|figure|anywhere/,
  ])
    assert.doesNotMatch(empty, none)
  // the host may ask for dark later
  assert.match(empty, /s-scheme-dark\{color-scheme:dark/)
  assert.ok(empty.length < 1200, String(empty.length))
  assert.match(css(text('t')), /figure\)\{margin:0.*anywhere/)
  assert.match(css(button('b')), /:where\(button\)\{border:0/)
  assert.match(css(button('b')), /:where\(button\):focus-visible/)
  assert.match(css(text('h', 'h', { props: { level: 'h2' } })), /:where\(h1,/)
  assert.match(
    css(button('b', {}, { link: { url: 'https://example.com/' } })),
    /:where\(a\)\{color/,
  )
  assert.match(
    css(n('i', 'image', { props: { assetId: 'pic', alt: 'x' } })),
    /:where\(img,video,iframe\)/,
  )
  assert.match(
    css(actionForm(field('f'), button('send'))),
    /:where\(input,select,textarea\)/,
  )
})

// without the sources `prepare` would draw all of this as a site, with no error
test('the elements are drawn the surface way', () => {
  const doc = surfaceDoc(
    actionForm(field('note'), button('send')),
    n('rows', 'list', {
      repeat: { source: 'tasks' },
      children: [
        n('item', 'box', { children: [button('open', { action: save })] }),
      ],
    }),
  )
  const r = okay(compile(doc, { data: ROWS }))
  const html = writeHtml(r.tree)
  assert.match(tag(html, 'fm'), /method="dialog"/)
  assert.match(tag(html, 'fm'), /data-a="save"/)
  assert.match(tag(html, 'send'), /type="submit"/)
  assert.match(tags(html, 'open')[0]!, /data-id="open~k61"/)
  assert.doesNotMatch(html, /action=|formaction| name=|s-trap|type="hidden"/)
})

test('a surface is drawn for one layout, in pixels', () => {
  const doc = surfaceDoc(
    n('g', 'grid', { children: [text('a'), text('b'), text('c')] }),
    text('away', 'away', { hide: { phone: true } }),
    n('half', 'box', {
      style: { base: { width: { n: 50, unit: 'vw' } } },
      children: [text('d')],
    }),
  )
  const widths = {
    desktop: 'width:600px',
    tablet: 'width:400px',
    phone: 'width:195px',
  }
  for (const [layout, width] of Object.entries(widths)) {
    const r = okay(compile(doc, { profile: { ...PROFILE, layout } }))
    assert.doesNotMatch(r.css, /@media[^{]*width/, layout)
    assert.ok(r.css.includes(width), `${layout}: ${r.css}`)
    assert.doesNotMatch(r.css, /\dvw/, layout)
  }
})

test('words are never rewritten', () => {
  const r = okay(compile(surfaceDoc(text('t', '50vw'))))
  assert.ok(writeHtml(r.tree).includes('>50vw<'))
})

test('a language written right to left sets the direction of the reset', () => {
  const doc = surfaceDoc(text('t'))
  assert.ok(okay(compile(doc)).css.includes('direction:ltr'))
  doc.languages = [{ code: 'ar', dir: 'rtl' }]
  assert.ok(okay(compile(doc)).css.includes('direction:rtl'))
})

test('every icon becomes elements', () => {
  const names = [...Object.keys(ICONS), 'set:name']
  const doc = surfaceDoc(
    ...names.map((name, i) => n(`i${i}`, 'icon', { props: { name } })),
  )
  const r = okay(
    compile(doc, {
      profile: { ...PROFILE, kinds: [...PROFILE.kinds, 'icon'] },
      icons: {
        'set:name':
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g><path d="M1 1h2"/></g></svg>',
      },
    }),
  )
  noRaw(r.tree)
  const drawn = elements(r.tree).filter(e => e.tag === 'svg')
  assert.equal(drawn.length, names.length)
  for (const svg of drawn) assert.ok(svg.children?.length)
  assert.equal(r.elements, countElements(r.tree))
})

test('what a surface cannot hold gives problems and no output', () => {
  const image = (props: object) => surfaceDoc(n('p', 'image', { props }))
  const bad: CompiledSurface[] = [
    compile(image({ src: 'https://example.com/a.png' })),
    compile(image({ assetId: '../../x' })),
    compile(surfaceDoc(), {
      data: { rows: { tasks: [{ id: 'a' }, { id: 'a' }] } },
    }),
    compileSurface(null as never, {
      registry: surfaceRegistry(),
      profile: PROFILE,
    }),
    compileSurface(surfaceDoc(), null as never),
    compile(surfaceDoc(), { registry: undefined }),
    compile(surfaceDoc(), { fontBase: 'x){}' }),
  ]
  // without a profile the document would be judged as a site, where an image address is allowed
  for (const profile of [
    undefined,
    null,
    {},
    { kinds: PROFILE.kinds },
    { ...PROFILE, kinds: PROFILE.kinds.join(' ') },
    { ...PROFILE, blocks: undefined },
    { ...PROFILE, layout: 'watch' },
    { ...PROFILE, layout: 'constructor' },
    { ...PROFILE, elements: '9' },
    { ...PROFILE, depth: undefined },
  ])
    bad.push(compile(image({ src: 'https://example.com/a.png' }), { profile }))
  for (const [i, r] of bad.entries()) {
    assert.equal(r.ok, false, `${i}`)
    assert.ok(!r.ok && r.problems.length, `${i}`)
    assert.deepEqual(Object.keys(r), ['ok', 'problems'], `${i}`)
  }
})

test('a surface keeps pulse and drift: they play, although it compiles in measure mode', () => {
  const r = okay(
    compile(
      surfaceDoc(
        n('p', 'box', {
          style: { base: { pulse: { kind: 'ping', ms: 1800 } } },
          props: {
            pattern: { tile: 'dots', color: 'brand', strength: 40, drift: 'x' },
          },
        }),
      ),
    ),
  )
  assert.ok(r.css.includes('s-ping'))
  assert.ok(r.css.includes('s-dr-'))
})

test('a throw that cannot be printed is still a problem', () => {
  const r = compileSurface(
    surfaceDoc(n('im', 'image', { props: { assetId: 'abc', alt: 'x' } })),
    {
      registry: surfaceRegistry(),
      profile: PROFILE,
      links: {
        page: (s: string) => s,
        file: () => {
          throw Object.create(null)
        },
      },
    },
  )
  assert.equal(r.ok, false)
  assert.equal(
    !r.ok && r.problems[0].message,
    'Page "home" could not be compiled: unknown error',
  )
})

test('the only file addresses are the ones links.file gave', () => {
  const registry = surfaceRegistry()
  registry.use({
    name: 'plug',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    kinds: {
      badge: {
        role: 'leaf',
        parents: 'any',
        tag: () => 'span',
        display: () => 'inline-block',
        props: {},
        styles: ['bgImage'],
        states: [],
        bindable: [],
        repeatable: true,
        label: 'Badge',
        icon: 'tag',
      },
    },
  })
  const bg = { style: { base: { bgImage: 'hero' } } }
  const doc = surfaceDoc(
    n('pic', 'image', { props: { assetId: 'pic', alt: 'a' }, ...bg }),
    n('film', 'video', { props: { assetId: 'film', poster: 'still' } }),
    n('back', 'box', {
      style: { base: { bgImage: 'hero', grain: 0.5 } },
      props: { pattern: { tile: 'circuit', color: 'ink', strength: 20 } },
      children: [text('t')],
    }),
    n('s', 'shape', {
      props: {
        geometry: { type: 'ellipse' },
        fill: { from: 'brand', to: 'ink' },
        grain: 0.5,
        blur: 2,
      },
    }),
    n('plug', 'badge', bg),
  )
  doc.look.texture = 'grain'
  const r = okay(
    compile(doc, {
      registry,
      profile: { ...PROFILE, kinds: [...PROFILE.kinds, 'badge'] },
    }),
  )
  const attrs = elements(r.tree).flatMap(e => Object.entries(e.attrs ?? {}))
  const named = attrs.filter(([k]) => /^(src|srcset|poster)$/.test(k))
  assert.equal(named.length, 3)
  for (const [k, v] of named) assert.match(String(v), /^\/f\//, k)
  // a url() inside a data: address is part of that address, so a quoted one is read to its closing quote
  const urls = [r.css, ...attrs.map(([, v]) => String(v))].flatMap(s =>
    [...s.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))/g)].map(
      m => m[1] ?? m[2] ?? m[3]!,
    ),
  )
  for (const start of ['/f/hero', 'data:', '#'])
    assert.ok(
      urls.some(u => u.startsWith(start)),
      start,
    )
  for (const u of urls) assert.match(u, /^(\/f\/|data:|#)/)
  assert.doesNotMatch(r.css, /@import|image-set/)
  noRaw(r.tree)

  // an address links.file gives that is not safe is dropped
  const unsafe = okay(
    compile(surfaceDoc(n('pic', 'image', { props: { assetId: 'pic' } })), {
      links: { ...links, file: () => '//example.com/a.png' },
    }),
  )
  assert.doesNotMatch(writeHtml(unsafe.tree) + unsafe.css, /example\.com/)
})

test('the counts are of what was drawn, and a cut tree is a problem', () => {
  const r = okay(compile(surfaceDoc(n('b', 'box', { children: [text('t')] }))))
  assert.equal(r.elements, countElements(r.tree))
  assert.equal(r.depth, 3)

  // rows inside rows: a repeat takes at most 200, so one level cannot reach the limit
  const list = (id: string, child: Node) =>
    n(id, 'list', {
      repeat: { source: 'tasks', max: 200 },
      children: [n(`${id}item`, 'box', { children: [child] })],
    })
  const rows = Array.from({ length: 200 }, (_, i) => ({ id: `${i}` }))
  const cut = compile(surfaceDoc(list('out', list('in', text('t')))), {
    data: { rows: { tasks: rows } },
  })
  assert.equal(cut.ok, false)
  assert.deepEqual(!cut.ok && cut.problems.map(p => p.code), [
    'RESOURCE_LIMIT_EXCEEDED',
  ])
})

/** The `s-at<n>` classes of the tree in the order met, and the declarations of each rule. */
const atRules = (r: CompiledSurface & { ok: true }) =>
  elements(r.tree)
    .flatMap(e => String(e.attrs?.class ?? '').split(' '))
    .filter(c => /^s-at/.test(c))
    .map(c => ({
      c,
      rules: [...r.css.matchAll(new RegExp(`\\.${c}\\{([^}]*)\\}`, 'g'))],
    }))

test('a surface writes no style attribute: each style is a class with one rule', () => {
  const r = okay(compile(surfaceDoc(...styledNodes())))
  assert.deepEqual(
    elements(r.tree).filter(e => e.attrs && 'style' in e.attrs),
    [],
  )
  const used = atRules(r)
  assert.equal(new Set(used.map(u => u.c)).size, 5)
  // the style attributes the tree held before, in tree order, each declaration with `!important`
  const was = [
    'margin-inline-end:0.5em;flex:none',
    'fill:var(--s-brand);stroke:var(--s-accent,var(--s-brand));stroke-width:2',
    '--s-ar:1/1;fill:url(#w-blob-g)',
    'stop-color:var(--s-brand)',
    'stop-color:var(--s-accent,var(--s-brand))',
  ]
  used.forEach((u, i) => {
    assert.equal(u.rules.length, 1, u.c)
    assert.equal(
      u.rules[0]![1],
      was[i]!.split(';')
        .map(d => `${d}!important`)
        .join(';'),
    )
  })
  assert.ok(
    r.css.endsWith(
      `.${used[4]!.c}{stop-color:var(--s-accent,var(--s-brand))!important}`,
    ),
  )
  // the reset still reads the fallbacks of the styles
  assert.ok(r.css.startsWith(':where(.s-site){all:initial'))
  assert.match(r.css.slice(0, r.css.indexOf('}')), /--s-accent:initial/)
})

test('two elements with the same style share one class, added to the class they have', () => {
  const go = (id: string) =>
    n(id, 'button', { props: { label: id, icon: 'arrow-right' } })
  const r = okay(compile(surfaceDoc(go('a'), go('b'))))
  const used = atRules(r)
  const at = used[0]!.c
  assert.deepEqual(
    used.map(u => u.c),
    [at, at],
  )
  assert.equal(r.css.split(`.${at}{`).length, 2)
  const classes = elements(r.tree).map(e => String(e.attrs?.class))
  assert.ok(classes.some(c => c.endsWith(` ${at}`)) || classes.includes(at))
})

test('a class of a surface is named by what it says, so a block put first renames none', () => {
  const card = (id: string, color: string) =>
    n(id, 'button', {
      props: { label: id, icon: 'arrow-right' },
      style: { base: { bg: color } },
    })
  const names = (...nodes: Node[]) => {
    const r = okay(compile(surfaceDoc(...nodes)))
    return new Map(
      elements(r.tree).flatMap(e =>
        e.attrs?.['data-id'] ? [[e.attrs['data-id'], e.attrs.class]] : [],
      ),
    )
  }
  const was = names(card('a', 'brand'), card('b', 'line'))
  const now = names(card('z', 'ink'), card('a', 'brand'), card('b', 'line'))
  assert.equal(now.get('a'), was.get('a'))
  assert.equal(now.get('b'), was.get('b'))
  assert.equal(new Set(now.values()).size, now.size)
})

test('two classes with one hash get two names, the same ones each time', () => {
  const name = classNames(() => 'x')
  assert.deepEqual(
    [name('c', 'a'), name('c', 'b'), name('c', 'a'), name('c', 'd')],
    ['cx', 'cx-1', 'cx', 'cx-2'],
  )
  assert.equal(name('k', 'a'), 'kx')
})

test('a style is split at the semicolons outside quotes and parentheses', () => {
  assert.deepEqual(
    declarations(
      'a:b; background:url("data:image/svg+xml;base64,AA;B")  ;;font-family:"x;y", \'z;\';c:var(--k,calc(1px;2px))',
    ),
    [
      'a:b',
      'background:url("data:image/svg+xml;base64,AA;B")',
      'font-family:"x;y", \'z;\'',
      'c:var(--k,calc(1px;2px))',
    ],
  )
})
