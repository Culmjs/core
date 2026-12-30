import { SITE_PARTS } from '../../src/compile/siteParts.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { count } from '../../src/document/index.ts'
import type { KindSpec, Node } from '../../src/document/index.ts'
import { writeHtml } from '../../src/compile/index.ts'
import {
  toElements,
  stateAttrs,
  triggerTargets,
} from '../../src/compile/elements.ts'
import {
  SAFE_ID,
  domId,
  type ElementCtx,
} from '../../src/compile/elementsBase.ts'
import { rendersButton } from '../../src/compile/elementsText.ts'
import { tabInfo } from '../../src/document/tabs.ts'

const links = {
  page: (s: string) => s,
  file: (n: string) => `/f/${n}`,
  form: () => '/_forms',
}
const doc = { pages: [] } as ElementCtx['doc']
const base = (
  classOf: [string, string][] = [['t', 'c0']],
  mode: 'edit' | 'live' = 'live',
): ElementCtx => ({
  doc,
  links,
  mode,
  parts: SITE_PARTS,
  classOf: new Map(classOf),
})
const html = (
  w: Node,
  mode: 'edit' | 'live' = 'live',
  extra: Partial<ElementCtx> = {},
  classOf?: [string, string][],
) => {
  const e = toElements(w, { ...base(classOf, mode), ...extra })
  return e ? writeHtml(e) : ''
}
const n = (
  id: string,
  kind: Node['kind'],
  props?: Node['props'],
  more: Partial<Node> = {},
): Node => ({
  id,
  kind,
  name: id,
  slot: {},
  ...(props ? { props } : {}),
  ...more,
})
const text = (runs: unknown[], more: Partial<Node> = {}): Node =>
  n('t', 'text', { level: 'h2', runs } as never, more)

// ---- containers, lists, tables, edit ids, states ----

test('a List renders each child as an li; a decimal marker makes it an ol', () => {
  const kids = [0, 1, 2].map(i => n(`b${i}`, 'box'))
  const out = html(
    n('l', 'list', { marker: 'decimal', start: 4 }, { children: kids }),
  )
  assert.match(out, /^<ol/)
  assert.equal(out.match(/<li/g)?.length, 3)
  assert.equal(
    html(
      n('l', 'list', { marker: 'decimal' }, { children: [n('b~0', 'box')] }),
    ),
    '<ol><li></li></ol>',
  )
})

test('a header table puts th in its first row', () => {
  const table = n(
    'tb',
    'table',
    { header: true },
    {
      children: [
        n('r', 'table-row', undefined, { children: [n('c', 'table-cell')] }),
      ],
    },
  )
  assert.equal(
    html(table),
    '<table><thead><tr><th scope="col"></th></tr></thead></table>',
  )
  // a live header table with only its header row left never wraps <th> inside <template>
  const lone = html(
    n(
      'tb',
      'table',
      { header: true },
      {
        children: [
          n('r', 'table-row', undefined, { children: [n('c', 'table-cell')] }),
        ],
        live: { source: 'items', load: 'view' } as never,
        repeat: { source: 'items' } as never,
      },
    ),
  )
  assert.match(lone, /<thead><tr><th scope="col"><\/th><\/tr><\/thead>/)
  assert.doesNotMatch(lone, /<template>/)
})

test('an empty List renders nothing live and a placeholder in edit; inside a repeated row it renders nothing', () => {
  const empty = n('l', 'list', { marker: 'none' }, { children: [] })
  assert.equal(html(empty), '')
  assert.match(html(empty, 'edit'), /Nothing to show yet/)
  assert.equal(html(n('l~1', 'list', undefined, { children: [] }), 'edit'), '')
})

test("an editor placeholder keeps its node's class and id", () => {
  assert.match(
    html(n('l', 'list', { marker: 'none' }, { children: [] }), 'edit', {}, [
      ['l', 'c4'],
    ]),
    /^<p class="c4 s-placeholder" data-id="l">Nothing to show yet/,
  )
})

test('one element per node: classes, not styles; edit adds data-id', () => {
  const box = n('t', 'box')
  assert.equal(html(box), '<div class="c0"></div>')
  assert.equal(html(box, 'edit'), '<div class="c0" data-id="t"></div>')
})

test("edit mode writes data-id on every node's element; live mode writes none", () => {
  const tree = n('r', 'column', undefined, {
    children: [
      n('a', 'box', undefined, { children: [n('a1', 'divider')] }),
      n('l', 'list', undefined, {
        children: [n('i~0', 'box'), n('i~1', 'box')],
      }),
      n('t', 'table', undefined, {
        children: [
          n('r1', 'table-row', undefined, {
            children: [n('c1', 'table-cell')],
          }),
        ],
      }),
      n('f', 'free', undefined, { children: [n('s', 'box')] }),
    ],
  })
  const edit = html(tree, 'edit')
  assert.equal((edit.match(/data-id="/g) ?? []).length, count(tree))
  assert.ok(edit.includes('data-id="i~1"'))
  assert.ok(!html(tree).includes('data-id'))
})

test('a node hidden on a layout leaves a dashed note in the editor, never on the live site', () => {
  const col = (parent: Node['kind'], hide: Node['hide']) =>
    n('col', parent, undefined, {
      children: [n('pic', 'box', undefined, { name: 'Portrait', hide })],
    })
  const edit = html(col('column', { phone: true }), 'edit')
  assert.match(
    edit,
    /<div class="s-ghost" data-gh="phone"><svg[^>]*aria-hidden="true"/,
  )
  assert.match(edit, /<span data-l="phone">Portrait · hidden on phone<\/span>/)
  assert.ok(!/s-ghost[^>]*data-id/.test(edit), "it can't be picked")
  assert.ok(!html(col('column', { phone: true })).includes('s-ghost'))
  assert.match(
    html(col('column', { desktop: true }), 'edit'),
    /data-gh="desktop tablet"/,
  )
  assert.ok(!html(col('column', undefined), 'edit').includes('s-ghost'))
  assert.match(html(col('free', { phone: true }), 'edit'), /data-in="free"/)
  assert.match(
    html(col('list', { phone: true }), 'edit'),
    /<li class="s-ghost"/,
  )
  const table = n('t', 'table', undefined, {
    children: [
      n('r', 'table-row', undefined, { hide: { phone: true }, children: [] }),
    ],
  })
  assert.ok(!html(table, 'edit').includes('s-ghost'))
})

test('a node hidden on every layout is left out of the live page, kept in the editor', () => {
  const gone = n('g', 'box', undefined, {
    hide: { desktop: true, phone: true },
  })
  assert.equal(html(gone), '')
  assert.match(html(gone, 'edit'), /data-id="g"/)
})

test('an instance that survived expand writes nothing', () => {
  assert.equal(
    html(n('i', 'instance', undefined, { component: 'gone' }), 'edit'),
    '',
  )
})

test('a container with a pattern, a layer, a column span and a breadcrumb', () => {
  const pat = n('b', 'box', {
    pattern: { tile: 'dots', color: 'ink', strength: 20, cursor: 'glow' },
  })
  assert.equal(
    html(pat, 'live', {}, [['b:pattern', 'p0']]),
    '<div><div class="p0" aria-hidden="true" data-s-pattern="glow"></div></div>',
  )
  const pop = n('b', 'box', { layer: 'popover-manual', open: true })
  assert.equal(
    html(pop),
    '<div id="w-b" popover="manual" data-s-open=""></div>',
  )
  assert.equal(html(pop, 'edit'), '<div data-id="b"></div>')
  const dlg = n('b', 'box', { layer: 'dialog' })
  assert.equal(html(dlg), '<dialog id="w-b"></dialog>')
  assert.equal(html(dlg, 'edit'), '<div data-id="b"></div>')
  const cell = n('r', 'table-row', undefined, {
    children: [n('c', 'table-cell', { span: 2 })],
  })
  assert.equal(html(cell), '<tr><td colspan="2"></td></tr>')
  assert.equal(
    html(n('r', 'row', { as: 'breadcrumb' })),
    '<nav aria-label="Breadcrumb"></nav>',
  )
})

test('states and triggers write data-s attributes on live pages only; a tree that skipped the save check writes nothing odd', () => {
  const t = n('b', 'box', undefined, {
    state: [
      { name: 'tab', values: ['one', 'two'], initial: 'one' },
      { name: 'Bad Name', values: 'on-off', initial: 'on' },
    ],
    on: [
      { on: 'click', do: { set: 'tab', to: 'two' } },
      { on: 'hover', do: { goTo: { url: 'javascript:x' } } },
      { on: 'click', do: { scrollTo: 'tgt' } },
    ],
  })
  const root = n('r', 'column', undefined, { children: [t, n('tgt', 'box')] })
  assert.deepEqual(stateAttrs(t), { 'data-s-tab': 'one' })
  const live = html(root)
  assert.match(
    live,
    /<div data-s-tab="one" data-s-on="click:set:tab:two click:scrollTo:w-tgt"><\/div>/,
  )
  assert.match(live, /<div id="w-tgt"><\/div>/)
  assert.ok(!html(root, 'edit').includes('data-s-on'))
  assert.deepEqual([...triggerTargets(root).keys()], ['tgt'])
})

test('a #top link and goTo keep the page top when a node is named top; scrollTo: "top" still finds the node', () => {
  const back = n(
    'b',
    'button',
    { label: 'Up', link: { url: '#top' } } as never,
    {
      on: [
        { on: 'hover', do: { goTo: { url: '#top' } } },
        { on: 'click', do: { scrollTo: 'top' } },
      ],
    },
  )
  const live = html(
    n('r', 'column', undefined, { children: [n('top', 'box'), back] }),
  )
  assert.match(live, /<div id="w-top"><\/div>/)
  assert.match(live, /href="#top"/)
  assert.match(live, /data-s-on="[^"]*goTo:%23top[^"]*click:scrollTo:w-top"/)
})

test('tabs: a list, its tabs and panels get role and aria attributes that pair up', () => {
  const tab = (id: string, to: string) =>
    n(
      id,
      'button',
      { tabs: 'tab', label: id },
      { on: [{ on: 'click', do: { set: 'v', to } }] },
    )
  const panel = (id: string, is: string) =>
    n(
      id,
      'box',
      { tabs: 'panel' },
      {
        style: {
          base: { hidden: true },
          when: [{ state: 'v', is, decl: { hidden: false } }],
        },
      },
    )
  const root = n('r', 'column', undefined, {
    state: [{ name: 'v', values: ['a', 'b'], initial: 'a' }],
    children: [
      n(
        'lst',
        'row',
        { tabs: 'list' },
        { children: [tab('ta', 'a'), tab('tb', 'b')] },
      ),
      panel('pa', 'a'),
      panel('pb', 'b'),
    ],
  })
  const out = html(root)
  assert.match(out, /<div role="tablist">/)
  const tag = (id: string) =>
    out.match(new RegExp(`<[a-z]+[^>]* id="w-${id}"[^>]*>`))![0]
  for (const a of [
    'role="tab"',
    'aria-selected="true"',
    'aria-controls="w-pa"',
    'type="button"',
  ])
    assert.ok(tag('ta').includes(a), a)
  for (const a of ['aria-selected="false"', 'aria-controls="w-pb"'])
    assert.ok(tag('tb').includes(a), a)
  for (const a of ['role="tabpanel"', 'aria-labelledby="w-tb"'])
    assert.ok(tag('pb').includes(a), a)
})

test('a dialog takes aria-labelledby from its first heading, and the heading gets the id; labelledBy wins', () => {
  const h = (id: string, level = 'h2') =>
    n(id, 'text', { level, runs: [{ text: id }] })
  const dlg = (props: Node['props'], ...kids: Node[]) =>
    n('dlg', 'box', { layer: 'dialog', ...props }, { children: kids })
  const out = html(dlg({}, h('p', 'p'), h('t1'), h('t2')))
  assert.match(out, /<dialog[^>]* aria-labelledby="w-t1"/)
  assert.match(out, /<h2[^>]* id="w-t1"/)
  assert.ok(!out.includes('id="w-t2"') && !out.includes('id="w-p"'), out)
  // a boxed dialog (not a div) takes the attribute without a group role
  assert.ok(!out.includes('role="group"'))
  const by = html(
    n('r', 'column', undefined, {
      children: [h('cap'), dlg({ labelledBy: 'cap' }, h('t1'))],
    }),
  )
  assert.match(by, /<dialog[^>]* aria-labelledby="w-cap"/)
  assert.ok(!by.includes('id="w-t1"'), by)
})

test('a dialog whose labelledBy names nothing on the page is named by its heading', () => {
  const h = n('t1', 'text', { level: 'h2', runs: [{ text: 'T' }] })
  const out = html(
    n(
      'dlg',
      'box',
      { layer: 'dialog', labelledBy: 'ghost' },
      { children: [h] },
    ),
  )
  assert.match(out, /<dialog[^>]* aria-labelledby="w-t1"/)
  assert.match(out, /<h2[^>]* id="w-t1"/)
})

test('a dialog skips all-layout-hidden and untouched sample headings when assigning aria-labelledby', () => {
  const hiddenH = n(
    'hh',
    'text',
    { level: 'h2', runs: [{ text: 'Hidden' }] },
    { hide: { desktop: true, tablet: true, phone: true } },
  )
  const sampleH = n('sh', 'text', {
    level: 'h2',
    runs: [{ text: 'Sample' }],
    sample: true,
  })
  const realH = n('ok', 'text', { level: 'h3', runs: [{ text: 'Real' }] })
  const out = html(
    n(
      'dlg',
      'box',
      { layer: 'dialog' },
      { children: [hiddenH, sampleH, realH] },
    ),
  )
  assert.match(out, /<dialog[^>]* aria-labelledby="w-ok"/)
  assert.match(out, /<h3[^>]* id="w-ok"/)
  assert.ok(!out.includes('w-hh') && !out.includes('w-sh'), out)
  // when only an all-layout-hidden heading exists, no dangling aria-labelledby is emitted
  const none = html(
    n('dlg', 'box', { layer: 'dialog' }, { children: [hiddenH] }),
  )
  assert.doesNotMatch(none, /aria-labelledby/)
})

test('a plug-in kind is written as its tag with its class and children', () => {
  const kinds = new Map<string, KindSpec>([
    [
      'callout',
      {
        role: 'container',
        parents: 'any',
        tag: () => 'section',
        display: () => 'block',
        props: {},
        styles: [],
        states: [],
        bindable: [],
        repeatable: true,
        label: 'Callout',
        icon: 'x',
      },
    ],
  ])
  const w = n('c', 'callout', undefined, { children: [n('k', 'divider')] })
  assert.equal(
    html(w, 'live', { kinds }, [['c', 'c9']]),
    '<section class="c9"><hr></section>',
  )
  assert.equal(html(w, 'live', { kinds }, []), '<section><hr></section>')
  assert.equal(html(w), '', 'an unknown kind writes nothing')
})

test('a plug-in kind with a tag the page must not carry is written as a div', () => {
  const spec = (tag: unknown): KindSpec =>
    ({
      role: 'container',
      parents: 'any',
      tag: () => tag,
      display: () => 'block',
      props: {},
      styles: [],
      states: [],
      bindable: [],
      repeatable: true,
      label: 'X',
      icon: 'x',
    }) as unknown as KindSpec
  for (const tag of [
    undefined,
    null,
    7,
    'plaintext',
    'xmp',
    'noscript',
    'template',
    'iframe',
    'script',
    'style',
  ]) {
    const kinds = new Map([['callout', spec(tag)]])
    assert.equal(
      html(n('c', 'callout'), 'live', { kinds }, []),
      '<div></div>',
      String(tag),
    )
  }
})

// ---- text and runs ----

test('one element per text: classes, not styles; a link run is an a', () => {
  const out = html(
    text([
      { text: 'Hello ' },
      { text: 'world', link: { url: 'https://x.org' } },
    ]),
  )
  assert.equal(
    out,
    '<h2 class="c0">Hello <a href="https://x.org">world</a></h2>',
  )
  assert.ok(!out.includes('style='))
  assert.match(
    html(text([{ text: 'x' }]), 'edit'),
    /^<h2 class="c0" data-id="t">/,
  )
})

test('a run with a class of its own is a span; an external link run carries rel', () => {
  assert.equal(
    html(
      text([
        { text: 'a' },
        { text: 'b', link: { url: 'https://x.org' }, external: true },
        { text: 'c' },
      ]),
      'live',
      {},
      [
        ['t', 'c0'],
        ['t:run2', 'r2'],
      ],
    ),
    '<h2 class="c0">a<a href="https://x.org" rel="noopener nofollow ugc">b</a><span class="r2">c</span></h2>',
  )
})

test('unsafe and missing link targets are left out, not broken', () => {
  assert.equal(
    html(text([{ text: 'x', link: { url: 'javascript:alert(1)' } }])),
    '<h2 class="c0">x</h2>',
  )
})

test('a {br:true} run writes a line break', () => {
  assert.equal(
    html(text([{ text: 'a' }, { br: true }, { text: 'b' }])),
    '<h2 class="c0">a<br>b</h2>',
  )
})

test('a run that came from a field is a chip in the editor and plain on the live page', () => {
  const t = text([{ text: 'Kyoto', fromData: true }, { text: ' · March' }])
  assert.match(html(t, 'edit'), /<span class="s-field">Kyoto<\/span> · March/)
  assert.ok(!html(t).includes('s-field'))
  assert.equal(html(t), '<h2 class="c0">Kyoto · March</h2>')
})

test('a math run writes its MathML, inline or display; MathML that does not pass is not written', () => {
  const out = html(
    text([
      { text: 'a ' },
      { math: '<math><mi>x</mi></math>' },
      { math: '<math display="block"><mi>y</mi></math>' },
    ]),
  )
  assert.ok(out.includes('<span><math><mi>x</mi></math></span>'))
  assert.ok(
    out.includes('<span><math display="block"><mi>y</mi></math></span>'),
  )
  assert.ok(
    !html(text([{ math: '<math><script>x</script></math>' }])).includes(
      '<script',
    ),
  )
  assert.ok(
    !html(text([{ math: '<math onclick="x"><mi>x</mi></math>' }])).includes(
      'onclick',
    ),
  )
  assert.equal(
    html(text([{ math: '<math><mi>x</mrow></math>' }])),
    '<h2 class="c0"></h2>',
    'unbalanced',
  )
})

test('MathML text and attribute values are decoded once and escaped once', () => {
  const out = html(
    text([
      {
        math: '<math><mo>&lt;</mo><mn>&#x2212;1</mn><mo>&amp;</mo><mi mathvariant="a&quot;b">q</mi></math>',
      },
    ]),
  )
  assert.ok(
    out.includes(
      '<mo>&lt;</mo><mn>\u22121</mn><mo>&amp;</mo><mi mathvariant="a&quot;b">q</mi>',
    ),
    out,
  )
  assert.ok(!out.includes('&amp;lt;'))
  assert.equal(
    html(text([{ math: '<math><mo>&bogus;</mo></math>' }])),
    '<h2 class="c0"></h2>',
  )
})

test('a code text writes pre and code, each coloured run with its page class', () => {
  const runs = [
    { text: 'let', style: { color: '#112233' }, dark: '#aabbcc' },
    { text: ' x' },
  ]
  const w = n('t', 'text', { level: 'code', runs } as never)
  assert.equal(
    html(w, 'live', {}, [
      ['t', 'c0'],
      ['code:{"color":"#112233"}|#aabbcc', 'k0'],
    ]),
    '<pre class="c0"><code><span class="k0">let</span> x</code></pre>',
  )
})

test('a current text is aria-current="page"', () => {
  assert.equal(
    html(n('t', 'text', { level: 'p', runs: [{ text: 'x' }], current: true })),
    '<p class="c0" aria-current="page">x</p>',
  )
})

test('a text writes its direction: auto, ltr or rtl, and no other value', () => {
  for (const dir of ['auto', 'ltr', 'rtl'])
    assert.equal(
      html(n('t', 'text', { level: 'p', runs: [{ text: 'x' }], dir })),
      `<p class="c0" dir="${dir}">x</p>`,
    )
  assert.equal(
    html(n('t', 'text', { level: 'p', runs: [{ text: 'x' }], dir: 'up' })),
    '<p class="c0">x</p>',
  )
})

test("a form's hidden trap is labelled in the page's language", () => {
  const form = n('fm', 'form', undefined, { children: [] })
  assert.match(
    html(form),
    /<label class="s-trap" aria-hidden="true" inert>Leave this empty</,
  )
  const fa = {
    doc: {
      pages: [],
      languages: [
        { code: 'en' },
        { code: 'fa', dir: 'rtl', labels: { trap: 'این را خالی بگذارید' } },
      ],
    },
    lang: 'fa',
  } as Partial<ElementCtx>
  assert.match(
    html(form, 'live', fa),
    /<label class="s-trap" aria-hidden="true" inert>این را خالی بگذارید</,
  )
})

test('text, alt, link text and a field label from hostile input come out escaped', () => {
  const evil = '</p><script>x()</script>"><img src=x onerror=y>'
  const tree = n('r', 'column', undefined, {
    children: [
      text([
        { text: evil },
        { text: evil, link: { url: 'https://x.org/"><b>' } },
      ]),
      n('i', 'image', { src: 'https://x.org/a.png', alt: evil }),
      n('f', 'field', { name: 'name', label: evil }),
      n('b', 'button', { label: evil, link: { url: 'https://x.org' } }),
    ],
  })
  const out = html(tree, 'edit')
  assert.ok(!out.includes('<script>'))
  assert.ok(!out.includes('<img src=x'))
  assert.ok(!out.includes('onerror=y>'))
  assert.ok(
    out.includes(
      '&lt;/p&gt;&lt;script&gt;x()&lt;/script&gt;&quot;&gt;&lt;img src=x onerror=y&gt;',
    ),
  )
  assert.ok(out.includes('href="https://x.org/&quot;&gt;&lt;b&gt;"'), out)
  assert.ok(out.includes('alt="&lt;/p&gt;'), 'alt is escaped')
  assert.ok(out.includes('<label data-id="f">&lt;/p&gt;'), 'label is escaped')
})

// ---- image, icon, video ----

test('an image resolves through links.file; a missing file writes nothing live and a plate in edit', () => {
  assert.equal(
    html(n('i', 'image', { assetId: 'a1', alt: 'Me' })),
    '<img src="/f/a1" alt="Me">',
  )
  const links0 = { ...links, file: () => undefined }
  const gone = n('i', 'image', { assetId: 'gone', alt: '' })
  assert.equal(html(gone, 'live', { links: links0 }), '')
  const edit = html(gone, 'edit', { links: links0 })
  assert.match(
    edit,
    /^<div class="s-placeholder s-plate" data-id="i" data-sample="image" style="[^"]+" role="img"/,
  )
  assert.match(
    edit,
    /style="display:grid;place-items:center;box-sizing:border-box"/,
  )
  assert.match(
    edit,
    /<svg[^>]*aria-hidden="true"[^>]*><rect x="6" y="9" width="36" height="30" rx="3"><\/rect><circle/,
  )
})

test('an image with a fallback and no file is a labelled span; an unsafe src is dropped', () => {
  const links0 = { ...links, file: () => undefined }
  assert.equal(
    html(n('i', 'image', { fallback: 'Logo' }), 'live', { links: links0 }),
    '<span role="img" aria-label="Logo">Logo</span>',
  )
  assert.equal(html(n('i', 'image', { src: 'javascript:x', alt: 'a' })), '')
  assert.equal(
    html(n('i', 'image', { src: 'https://x.org/a.png' })),
    '<img src="https://x.org/a.png" alt="">',
  )
})

test("an icon's svg is 1em, so the size style sizes it; its markup comes from the table", () => {
  const out = html(n('ic', 'icon', { name: 'home' }))
  assert.match(
    out,
    /^<span><svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">.+<\/svg><\/span>$/,
  )
})

test('an icon name outside the table writes no svg, not even an inherited name', () => {
  for (const name of ['nope', 'toString', '__proto__', undefined])
    assert.equal(
      html(n('ic', 'icon', { name } as never), 'edit'),
      '',
      String(name),
    )
  assert.ok(
    !html(
      n('b', 'button', {
        label: 'x',
        icon: 'constructor',
        link: { url: '/a' },
      }),
    ).includes('<svg'),
  )
})

test('new icon names write an svg', () => {
  for (const name of [
    'home',
    'lock',
    'help-circle',
    'newspaper',
    'search',
    'sun',
    'moon',
    'printer',
    'share-2',
    'eye',
    'user',
  ])
    assert.match(html(n('ic', 'icon', { name })), /<svg/, name)
})

test('a linked icon is an a named by its label; a link that points nowhere leaves a plain icon', () => {
  assert.match(
    html(n('ic', 'icon', { name: 'home', link: { url: '/a' }, label: 'Home' })),
    /^<a href="\/a" aria-label="Home"><svg/,
  )
  assert.match(
    html(n('ic', 'icon', { name: 'home', link: { url: 'javascript:x' } })),
    /^<span><svg/,
  )
})

test('a linked image is an img inside an a that takes no part in the layout; a link that points nowhere leaves the img alone', () => {
  const img = (link?: unknown) =>
    n('im', 'image', {
      assetId: 'logo',
      alt: 'Culm',
      ...(link ? { link } : {}),
    } as never)
  assert.equal(
    html(img()),
    '<img src="/f/logo" alt="Culm">',
    'no link: as before',
  )
  assert.equal(
    html(img({ url: '/' })),
    '<a href="/" style="display:contents"><img src="/f/logo" alt="Culm"></a>',
  )
  assert.equal(
    html(img({ url: 'https://example.com/x' })).startsWith(
      '<a href="https://example.com/x"',
    ),
    true,
  )
  assert.equal(
    html(img({ url: 'javascript:x' })),
    '<img src="/f/logo" alt="Culm">',
  )
  // the picture keeps its class and its id; the a has neither
  const out = html(img({ url: '/' }), 'live', {}, [['im', 'c9']])
  assert.match(out, /<a href="\/" style="display:contents"><img class="c9"/)
})

test('a video resolves its file and poster through links.file, and has controls unless they are turned off', () => {
  assert.equal(
    html(
      n('v', 'video', {
        assetId: 'v1',
        poster: 'p1',
        controls: true,
        muted: true,
      }),
    ),
    '<video src="/f/v1" poster="/f/p1" controls="" muted="" playsinline=""></video>',
  )
  // with no word on `controls` a visitor can still start it; only `controls: false` takes them off
  assert.equal(
    html(n('v', 'video', { assetId: 'v1' }, {})),
    '<video src="/f/v1" controls="" playsinline=""></video>',
  )
  assert.equal(
    html(n('v', 'video', { assetId: 'v1', controls: false }, {})),
    '<video src="/f/v1" playsinline=""></video>',
  )
  assert.equal(html(n('v', 'video', {}), 'live'), '')
  assert.match(
    html(n('v', 'video', {}), 'edit'),
    /aria-label="Sample video, not yet chosen"/,
  )
})

// ---- button ----

const btn = (props: Node['props'], more: Partial<Node> = {}) =>
  n('b', 'button', props, more)

test('form buttons keep explicit native actions, while ordinary buttons submit', () => {
  const props: Node['props'][] = [
    { label: 'Submit' },
    { label: 'Open', command: 'show-modal', opens: 'dlg' },
    { label: 'Close', command: 'close', opens: 'dlg' },
  ]
  const form = n('fm', 'form', undefined, {
    children: props.map((p, i) => btn(p, { id: `b${i}` })),
  })
  for (const mode of ['live', 'edit'] as const) {
    const buttons = html(form, mode).match(/<button\b[^>]*>/g)!
    assert.equal(buttons.length, 3)
    assert.match(buttons[0], /type="submit"/)
    for (const b of buttons.slice(1)) assert.match(b, /type="button"/)
    assert.match(buttons[1], /commandfor="w-dlg" command="show-modal"/)
    assert.match(buttons[2], /commandfor="w-dlg" command="close"/)
    if (mode === 'edit') for (const b of buttons) assert.match(b, /disabled=""/)
  }
})

test('a popover command also writes popovertarget; a trigger that opens a layer is a native command, not data-s-on', () => {
  assert.match(
    html(btn({ label: 'x', command: 'toggle-popover', opens: 'p1' })),
    /commandfor="w-p1" command="toggle-popover" popovertarget="w-p1" popovertargetaction="toggle"/,
  )
  const root = n('r', 'column', undefined, {
    children: [
      btn({ label: 'Open' }, { on: [{ on: 'click', do: { open: 'dlg' } }] }),
      n('dlg', 'box', { layer: 'dialog' }),
    ],
  })
  const out = html(root)
  assert.match(
    out,
    /<button[^>]* commandfor="w-dlg" command="show-modal" type="button">Open<\/button>/,
  )
  assert.ok(!out.includes('data-s-on'))
})

test('a button that sets a state is a real button; one that goes to a page is a link', () => {
  assert.match(
    html(
      btn(
        { label: 'Next' },
        {
          on: [{ on: 'click', do: { set: 's', to: 'b' } }],
          state: [{ name: 's', values: ['a', 'b'], initial: 'a' }],
        },
      ),
    ),
    /^<button[^>]*type="button">Next<\/button>$/,
  )
  assert.equal(
    html(btn({ label: 'Go', link: { url: 'https://x.org' }, download: true })),
    '<a href="https://x.org" download="">Go</a>',
  )
})

test('a button with no link is a focusable <button type="button">; with a link it is an <a>; in a form it submits', () => {
  const plain = btn({ label: 'Save' })
  assert.match(html(plain), /^<button[^>]* type="button">Save<\/button>$/)
  assert.equal(rendersButton(plain, {}), true)
  assert.match(
    html(btn({ label: 'Save', link: { url: '/a' } })),
    /^<a href="\/a">Save<\/a>$/,
  )
  const form = n('fm', 'form', undefined, { children: [btn({ label: 'Go' })] })
  assert.match(html(form), /<button[^>]* type="submit">Go<\/button>/)
  // a button that changes a state does not submit the form it sits in
  const sets = btn(
    { label: 'Next' },
    {
      on: [{ on: 'click', do: { set: 's', to: 'b' } }],
      state: [{ name: 's', values: ['a', 'b'], initial: 'a' }],
    },
  )
  assert.match(
    html(n('fm', 'form', undefined, { children: [sets] })),
    /<button[^>]* type="button">Next<\/button>/,
  )
})

test('a button that sets a gap writes its icon without a margin of its own; one without a gap keeps it', () => {
  const props = { label: 'Go', icon: 'home', link: { url: '/a' } }
  assert.match(
    html(btn(props)),
    /<svg[^>]*style="margin-inline-end:0\.5em;flex:none"/,
  )
  const gapped = html(
    btn(props, { style: { base: { gap: 8 } } } as Partial<Node>),
  )
  assert.match(gapped, /<svg[^>]*style="flex:none"/)
  assert.ok(!gapped.includes('margin-inline'))
  // a gap set only in another layer leaves the margin, so the icon and label never touch at the base layout
  const other = html(
    btn({ ...props, iconAfter: true }, {
      style: { phone: { gap: 4 } },
    } as Partial<Node>),
  )
  assert.match(other, /<svg[^>]*style="margin-inline-start:0\.5em;flex:none"/)
})

test('a button with an iconSize marks its icon with s-bi and keeps its margin or its gap as before; one without writes no class', () => {
  const props = { label: 'Go', icon: 'home', link: { url: '/a' } }
  assert.match(
    html(btn(props, { style: { base: { iconSize: 16 } } } as Partial<Node>)),
    /<svg[^>]*class="s-bi"[^>]*style="margin-inline-end:0\.5em;flex:none"/,
  )
  assert.match(
    html(
      btn(props, {
        style: { base: { gap: 8 }, hover: { iconSize: 20 } },
      } as Partial<Node>),
    ),
    /<svg[^>]*class="s-bi"[^>]*style="flex:none"/,
  )
  assert.ok(!html(btn(props)).includes('s-bi'))
})

test('a goTo-only button is a button type="button", alone and inside a form, and one with a link stays an <a>', () => {
  const go = (more: Partial<Node> = {}, props: Node['props'] = {}) =>
    btn(
      { label: 'Go', ...props },
      {
        on: [{ on: 'click', do: { goTo: { url: 'https://x.org/t' } } }],
        ...more,
      },
    )
  assert.match(html(go()), /^<button[^>]* type="button">Go<\/button>$/)
  const form = html(n('fm', 'form', undefined, { children: [go()] }))
  assert.match(form, /<button[^>]* type="button">Go<\/button>/)
  assert.ok(!form.includes('type="submit"'), form)
  // nested under a form, inside a box
  const nested = html(
    n('fm', 'form', undefined, {
      children: [n('bx', 'box', undefined, { children: [go()] })],
    }),
  )
  assert.ok(!nested.includes('type="submit"'), nested)
  // a button with a link is still an <a href>
  assert.match(html(go({}, { link: { url: '/a' } })), /^<a [^>]*href="\/a"/)
  // a plain button in the same form still submits it
  const both = html(
    n('fm', 'form', undefined, {
      children: [go({ id: 'g' }), btn({ label: 'Send' }, { id: 's' })],
    }),
  )
  assert.match(both, /type="button">Go</)
  assert.match(both, /type="submit">Send</)
})

test('a link whose address fails urlOk is written without href', () => {
  assert.equal(
    html(btn({ label: 'x', link: { url: 'javascript:x' } })),
    '<a>x</a>',
  )
  assert.equal(
    html(btn({ label: 'x', link: { url: '//evil.org' } })),
    '<a>x</a>',
  )
})

test('a button with an icon: before the label, after it, or alone with a visually hidden label', () => {
  const before = html(btn({ label: 'Go', icon: 'home', link: { url: '/a' } }))
  assert.match(
    before,
    /^<a href="\/a"><svg[^>]*style="margin-inline-end:0\.5em;flex:none">.+<\/svg>Go<\/a>$/,
  )
  assert.match(
    html(
      btn({ label: 'Go', icon: 'home', iconAfter: true, link: { url: '/a' } }),
    ),
    /Go<svg[^>]*margin-inline-start:0\.5em/,
  )
  const only = html(
    btn({ label: 'Go', icon: 'home', iconOnly: true, link: { url: '/a' } }),
  )
  assert.match(only, /<span class="s-vh">Go<\/span>/)
  assert.ok(!only.includes('style='))
})

test('a hidden-mail link has no address in it, and sets the flag the page reads', () => {
  const mail = { used: false }
  const out = html(btn({ label: 'a@b.c', link: { email: 'a@b.c' } }), 'live', {
    mail,
  })
  assert.equal(out, '<a href="#" data-u="a" data-d="b.c">a [at] b.c</a>')
  assert.ok(mail.used)
  const run = html(text([{ text: 'Mail', link: { email: 'a@b.c' } }]), 'live', {
    mail: { used: false },
  })
  assert.ok(!run.includes('a@b.c'))
})

test('{address} in a mailto link is empty: Links has no origin to fill it', () => {
  assert.equal(
    html(
      btn({ label: 'Share', link: { url: 'mailto:?body={address}' } }),
      'live',
    ),
    '<a href="mailto:?body=">Share</a>',
  )
})

test('a button in a repeated row that links to the open page is aria-current', () => {
  const pages = [{ id: 'p1', slug: '/about', on: true }] as never
  const ctx = { doc: { pages }, current: 'p1' }
  const a = btn({ label: 'About', link: { page: '/about' } }, { id: 'b~0' })
  assert.match(html(a, 'live', ctx), /aria-current="page"/)
  assert.ok(!html({ ...a, id: 'b' }, 'live', ctx).includes('aria-current'))
})

// ---- menu ----

const pages = [
  {
    id: 'a',
    slug: 'javascript:alert(1)',
    title: 'Bad',
    on: true,
    inMenu: true,
    inFooter: false,
    icon: 'home',
  },
  {
    id: 'b',
    slug: '/talks',
    title: 'Talks',
    on: true,
    inMenu: true,
    inFooter: true,
    icon: 'home',
  },
  {
    id: 'c',
    slug: '/cv',
    title: 'CV <b>',
    on: true,
    inMenu: true,
    inFooter: false,
    icon: 'nope',
  },
  {
    id: 'd',
    slug: '/off',
    title: 'Off',
    on: false,
    inMenu: true,
    inFooter: false,
    icon: 'home',
  },
] as never
const menu = (
  props: Node['props'],
  extra: Partial<ElementCtx> = {},
  mode: 'edit' | 'live' = 'live',
) => html(n('m', 'menu', props), mode, { doc: { pages }, ...extra })

test('menu links go through href and unsafe or off pages are left out', () => {
  assert.equal(
    menu({ which: 'menu', limit: 2 }),
    '<nav aria-label="Site menu"><a href="/talks">Talks</a><a href="/cv">CV &lt;b&gt;</a></nav>',
  )
  assert.equal(
    menu({ which: 'footer' }),
    '<nav aria-label="Footer menu"><a href="/talks">Talks</a></nav>',
  )
})

test('a menu marks the open page; in the editor its links have no href', () => {
  assert.match(
    menu({ which: 'menu' }, { current: 'b' }),
    /<a href="\/talks" aria-current="page">/,
  )
  assert.ok(!menu({ which: 'menu' }, {}, 'edit').includes('href='))
})

test('a menu can be halved, and ends with a view-all link', () => {
  assert.match(
    menu({ which: 'menu', half: 'second' }),
    /aria-label="Site menu \(2\)"><a href="\/cv">/,
  )
  const out = menu(
    { which: 'menu', limit: 1, viewAll: { page: '/cv' }, viewAllLabel: 'All' },
    { current: 'c' },
  )
  assert.match(
    out,
    /<a href="\/talks">Talks<\/a><a href="\/cv" data-all="" aria-current="page">All<\/a>/,
  )
})

test("a menu's icons come only from the table", () => {
  const out = menu({ which: 'menu', icons: 'on' })
  assert.match(out, /<a href="\/talks"><svg[^>]*>.*<\/svg>Talks<\/a>/)
  assert.match(out, /<a href="\/cv">CV &lt;b&gt;<\/a>/)
})

test("a menu draws a page's icon from the site's own files", () => {
  const page = { ...(pages as unknown as object[])[1], icon: 'lucide:zap' }
  const out = menu(
    { which: 'menu', icons: 'on' },
    {
      doc: { pages: [page] } as never,
      icons: {
        'lucide:zap':
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M1 2h3"/></svg>',
      },
    },
  )
  assert.match(out, /<svg[^>]*><path d="M1 2h3"\/><\/svg>Talks/)
})

test('a dropdown menu is a native disclosure', () => {
  assert.equal(
    menu({ which: 'footer', as: 'dropdown', drop: 'up' }),
    '<nav aria-label="Footer menu"><details class="s-dd" data-up=""><summary>Menu</summary><div><a href="/talks">Talks</a></div></details></nav>',
  )
})

test('a menu with foldOn phone renders details.s-dd with the menu glyph and "Menu" in its summary and every link in its panel', () => {
  const out = menu({ which: 'menu', foldOn: 'phone' })
  assert.match(
    out,
    /^<nav aria-label="Site menu"><details class="s-dd"><summary><svg[^>]*>.*<\/svg>Menu<\/summary><div><a href="\/talks">Talks<\/a><a href="\/cv">CV &lt;b&gt;<\/a><\/div><\/details><\/nav>$/,
  )
})

test('dropdown with toggle outline and no foldOn shows a label or a menu glyph', () => {
  for (const toggle of ['outline', 'box', 'icon']) {
    const out = menu({ which: 'menu', as: 'dropdown', toggle })
    const summary = out.match(/<summary[^>]*>(.*?)<\/summary>/)?.[1] ?? ''
    // text outside .s-vh, or a drawn glyph
    const visible = summary
      .replace(/<span class="s-vh">.*?<\/span>/g, '')
      .replace(/<[^>]*>/g, '')
    assert.ok(visible.includes('Menu') || summary.includes('<svg'), toggle)
  }
})

test('a folded menu keeps its glyph, and the label stays for screen readers only when a toggle is set', () => {
  assert.equal(
    menu({ which: 'menu', foldOn: 'phone' }).includes('</svg>Menu</summary>'),
    true,
  )
  assert.match(
    menu({ which: 'menu', foldOn: 'phone', toggle: 'box' }),
    /<summary><svg[^>]*>.*<\/svg><span class="s-vh">Menu<\/span><\/summary>/,
  )
})

// ---- form, field, details ----

test('a form posts to the site, with a hidden form name and a trap field', () => {
  const f = n(
    'fm',
    'form',
    { formId: 'Newsletter' },
    { children: [n('k', 'text', { level: 'p', runs: [{ text: 'Hi' }] })] },
  )
  assert.equal(
    html(f),
    '<form action="/_forms" method="post"><input type="hidden" name="form" value="Newsletter"><label class="s-trap" aria-hidden="true" inert>Leave this empty<input name="website" tabindex="-1" autocomplete="off"></label><p>Hi</p></form>',
  )
  assert.match(
    html(n('fm', 'form'), 'live', {
      links: { page: s => s, file: () => undefined },
    }),
    /^<form method="post"><input type="hidden" name="form" value="Contact">/,
  )
})

test('input and textarea receive their own compiled control class', () => {
  for (const name of ['name', 'email', 'message', 'subject']) {
    const w = n('f', 'field', { name, label: 'Your value', required: true })
    for (const mode of ['live', 'edit'] as const) {
      const out = html(w, mode, {}, [
        ['f', 'label-class'],
        ['f:control', 'control-class'],
      ])
      assert.match(out, /^<label class="label-class"/)
      assert.match(
        out,
        new RegExp(
          `<${name === 'message' ? 'textarea' : 'input'}[^>]*class="control-class"`,
        ),
      )
      assert.ok(!out.includes('style='))
      assert.equal(out.includes('disabled=""'), mode === 'edit')
      assert.ok(out.includes('required=""'))
    }
  }
  assert.match(
    html(n('f', 'field', { name: 'email' })),
    /Email<input name="email" required|Email<input[^>]*type="email"/,
  )
  assert.match(
    html(n('f', 'field', { name: 'subject' })),
    /Subject<input[^>]*maxlength="200"/,
  )
  assert.match(
    html(n('f', 'field', { name: 'message' })),
    /<textarea[^>]* rows="3"><\/textarea>/,
  )
})

test('a field posts under its post name, else under the four old names; its key does not change what it posts', () => {
  assert.match(html(n('f', 'field', { name: 'email' })), /<input name="email"/)
  // a key is for a live form's send, not a posted name
  const keyed = html(n('f', 'field', { name: 'email', key: 'ordemail' }))
  assert.match(keyed, /<input name="email"[^>]*data-key="ordemail"/)
  // the label default, type and autocomplete follow the role, not the post name
  const phone = html(n('f', 'field', { name: 'email', post: 'phone' }))
  assert.match(phone, /Email<input name="phone"[^>]*type="email"/)
  assert.ok(!phone.includes('data-key'))
  const notes = html(n('f', 'field', { name: 'message', post: 'notes' }))
  assert.match(notes, /Message<textarea[^>]*name="notes"/)
  assert.match(
    html(n('f', 'field', { name: 'subject', post: 'topic' })),
    /Subject<input name="topic"[^>]*maxlength="200"/,
  )
  // a post name that is a property of the label table takes no wrong label
  for (const post of ['play', 'trap']) {
    const out = html(n('f', 'field', { post }))
    assert.match(out, new RegExp(`<label[^>]*>Name<input name="${post}"`))
  }
})

test('a field the author named name or email says so to the browser; a field with no name, a subject and a number do not', () => {
  const auto = (props: Record<string, string>) =>
    /autocomplete="([^"]*)"/.exec(html(n('f', 'field', props)))?.[1]
  assert.equal(auto({ name: 'name' }), 'name')
  assert.equal(auto({ name: 'email' }), 'email')
  assert.equal(auto({ key: 'city', input: 'email' }), 'email')
  assert.equal(auto({ key: 'city' }), undefined)
  assert.equal(auto({ name: 'subject' }), undefined)
  assert.equal(auto({ name: 'message' }), undefined)
  assert.equal(auto({ name: 'name', input: 'number' }), undefined)
})

const opts = [
  { value: 'a', label: 'Alpha' },
  { value: 'b b', label: 'Beta <b>' },
]

test('a select is a select with a blank first choice that holds the placeholder, then each option', () => {
  assert.equal(
    html(
      n('f', 'field', {
        name: 'subject',
        label: 'Topic',
        input: 'select',
        options: opts,
        placeholder: 'Pick one',
        required: true,
        key: 'topic',
      }),
      'live',
      {},
      [['f:control', 'k']],
    ),
    '<label>Topic<select name="subject" class="k" required="" data-key="topic"><option value="">Pick one</option><option value="a">Alpha</option><option value="b b">Beta &lt;b&gt;</option></select></label>',
  )
  assert.match(
    html(n('f', 'field', { input: 'select', options: opts }), 'edit'),
    /<select[^>]* disabled=""/,
  )
})

test('a select option with a group is written inside an optgroup of that label, one for each run of the same group, and an option with none stays outside', () => {
  const o = (value: string, group?: string) => ({
    value,
    label: value.toUpperCase(),
    ...(group ? { group } : {}),
  })
  assert.equal(
    html(
      n('f', 'field', {
        input: 'select',
        options: [
          o('a'),
          o('b', 'Fruit & <veg>'),
          o('c', 'Fruit & <veg>'),
          o('d', 'Meat'),
          o('e'),
        ],
        value: 'c',
      }),
      'live',
      {},
      [['f:control', 'k']],
    ),
    '<label>Name<select name="name" class="k"><option value=""></option><option value="a">A</option><optgroup label="Fruit &amp; &lt;veg&gt;"><option value="b">B</option><option value="c" selected="">C</option></optgroup><optgroup label="Meat"><option value="d">D</option></optgroup><option value="e">E</option></select></label>',
  )
})

test('a checkbox is a label with its box before the words; a radio is a fieldset with a legend and a radio for each option', () => {
  const box = html(
    n('f', 'field', { name: 'name', label: 'Agree', input: 'checkbox' }),
    'live',
    {},
    [
      ['f', 'f0'],
      ['f:control', 'k'],
    ],
  )
  assert.equal(
    box,
    '<label class="f0"><input name="name" class="k" type="checkbox">Agree</label>',
  )
  const radio = html(
    n('f', 'field', {
      name: 'subject',
      label: 'Size',
      input: 'radio',
      options: opts,
      required: true,
      key: 'size',
    }),
    'live',
    {},
    [
      ['f:control', 'k'],
      ['f:opt', 'o0'],
    ],
  )
  assert.equal(
    radio,
    '<fieldset><legend>Size</legend><label class="o0"><input name="subject" class="k" required="" data-key="size" type="radio" value="a">Alpha</label><label class="o0"><input name="subject" class="k" required="" data-key="size" type="radio" value="b b">Beta &lt;b&gt;</label></fieldset>',
  )
  // no label: no legend
  assert.ok(
    !html(
      n('f', 'field', { input: 'radio', options: opts, placeholder: 'Size' }),
    ).includes('<legend'),
  )
})

test('a date is an input of type date; a number and a date take their bounds, and no other input does', () => {
  assert.match(
    html(
      n('f', 'field', { input: 'date', min: '2026-01-01', max: '2026-12-31' }),
    ),
    /<input[^>]* type="date" min="2026-01-01" max="2026-12-31">/,
  )
  assert.match(
    html(n('f', 'field', { input: 'number', min: 0, max: 10, step: 0.5 })),
    /<input[^>]* type="number" min="0" max="10" step="0.5"/,
  )
  assert.ok(!html(n('f', 'field', { input: 'text', min: 3 })).includes('min='))
})

test('a live form keeps a radio group together under r-<key> (never clobbering form members), and every other control loses its name', () => {
  const radio = n('r', 'field', {
    name: 'subject',
    input: 'radio',
    options: opts,
    key: 'querySelector',
  })
  const text = n('t', 'field', { name: 'name', key: 'who' })
  const out = html(
    n('fm', 'form', undefined, { children: [radio, text], live: {} as never }),
  )
  assert.equal(
    out.match(
      /<input[^>]*type="radio"[^>]*name="r-querySelector"|name="r-querySelector"[^>]*type="radio"/g,
    )?.length,
    2,
  )
  assert.equal(out.match(/data-key="querySelector"/g)?.length, 2)
  assert.ok(!/name="querySelector"|name="subject"|name="who"/.test(out))
})

test('a live form gives each radio group with no key a name of its own, so two groups stay apart', () => {
  const radio = (id: string) =>
    n(id, 'field', { input: 'radio', options: opts, label: id })
  const out = html(
    n('fm', 'form', undefined, {
      children: [radio('r1'), radio('r2')],
      live: {} as never,
    }),
  )
  const names = [...out.matchAll(/<input name="([^"]*)" type="radio"/g)].map(
    m => m[1],
  )
  assert.equal(names.length, 4)
  assert.equal(names[0], names[1])
  assert.equal(names[2], names[3])
  assert.notEqual(names[0], names[2])
})

test('a field named message is a textarea unless its input is another kind', () => {
  const msg = (p: object) => html(n('f', 'field', { name: 'message', ...p }))
  for (const p of [{}, { input: 'text' }])
    assert.match(msg(p), /<textarea name="message"/, JSON.stringify(p))
  for (const input of ['password', 'email', 'search', 'number']) {
    const out = msg({ input })
    assert.match(
      out,
      new RegExp(`<input name="message"[^>]* type="${input}"`),
      input,
    )
    assert.doesNotMatch(out, /<textarea/, input)
  }
  assert.match(
    msg({ input: 'date', min: '2026-01-01' }),
    /<input name="message"[^>]* type="date" min="2026-01-01">/,
  )
  assert.match(msg({ input: 'date' }), /type="date"/)
  assert.match(
    msg({ input: 'number', min: 1, max: 5 }),
    /<input name="message"[^>]* type="number" min="1" max="5">/,
  )
})

test('details: summary, marker class, open, a group name', () => {
  const d = n(
    'd',
    'details',
    { summary: 'More', marker: 'chevron-end', open: true, name: 'faq' },
    { children: [n('k', 'box')] },
  )
  assert.equal(
    html(d, 'live', {}, [['d', 'c1']]),
    '<details class="c1 s-mk-end" open="" name="faq"><summary>More</summary><div></div></details>',
  )
  assert.equal(
    html(n('d', 'details', { foldOn: 'never', name: 'bad name!' })),
    '<details open=""><summary></summary></details>',
  )
  assert.match(
    html(n('d', 'details', { marker: 'none' }), 'live', {}, []),
    /<details class="s-mk-none">/,
  )
})

// ---- embed ----

test('an embed is written as its static markup: a play link over a poster, no frame', () => {
  const out = html(n('e', 'embed', { provider: 'youtube', id: 'dQw4w9WgXcQ' }))
  assert.equal(
    out,
    '<div class="s-embed"><a class="s-embed-go" href="https://www.youtube.com/watch?v=dQw4w9WgXcQ" target="_blank" rel="noopener noreferrer" data-embed="youtube" data-embed-id="dQw4w9WgXcQ"><img src="https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg" alt="" loading="lazy" referrerpolicy="no-referrer"><span>Play YouTube</span></a></div>',
  )
  assert.ok(!out.includes('<iframe'))
  assert.match(
    html(n('e', 'embed', { provider: 'vimeo', id: '123456789' })),
    /^<div class="s-embed"><a [^>]*data-embed="vimeo"[^>]*><span>Play Vimeo<\/span><\/a><\/div>$/,
  )
  assert.equal(
    html(n('e', 'embed', { provider: 'youtube', id: '"><script>' }), 'live'),
    '',
  )
  assert.equal(html(n('e', 'embed', { provider: 'toString', id: 'x' })), '')
  assert.match(
    html(n('e', 'embed', { provider: 'youtube', id: 'bad' }), 'edit'),
    /Sample video, not yet chosen/,
  )
})

// ---- fix round 1 ----

test('a text level outside the tag set is a div holding the text', () => {
  for (const level of [
    'script',
    'style',
    'H1',
    'img',
    '',
    'iframe',
    'textarea',
  ])
    assert.equal(
      html(n('t', 'text', { level, runs: [{ text: 'x' }] } as never)),
      '<div class="c0">x</div>',
      level,
    )
})

test('a plug-in tag core does not write itself is a div', () => {
  const spec = (tag: string): KindSpec => ({
    role: 'container',
    parents: 'any',
    tag: () => tag,
    display: () => 'block',
    props: {},
    styles: [],
    states: [],
    bindable: [],
    repeatable: true,
    label: 'X',
    icon: 'x',
  })
  const w = n('c', 'callout', undefined, { children: [n('k', 'divider')] })
  for (const tag of ['Section', 'script', 'style', 'img', '', 'a b', 'on'])
    assert.doesNotThrow(
      () => html(w, 'live', { kinds: new Map([['callout', spec(tag)]]) }),
      tag,
    )
  assert.equal(
    html(w, 'live', { kinds: new Map([['callout', spec('img')]]) }),
    '<div><hr></div>',
  )
  assert.equal(
    html(n('c', 'callout'), 'live', {
      kinds: new Map([['callout', spec('img')]]),
    }),
    '<div></div>',
  )
})

test('MathML with an unknown or inherited character reference, or a null or surrogate one, is not written', () => {
  for (const m of [
    '&constructor;',
    '&toString;',
    '&#0;',
    '&#xD800;',
    '&#x110000;',
  ])
    assert.equal(
      html(text([{ math: `<math><mo>${m}</mo></math>` }])),
      '<h2 class="c0"></h2>',
      m,
    )
})

test('a null run is skipped', () => {
  assert.equal(
    html(text([null, { text: 'a' }, 5, 'x'])),
    '<h2 class="c0">a</h2>',
  )
})

test('a prop that is not text never prints [object Object]', () => {
  const bad = { x: 1 }
  const tree = n('r', 'column', undefined, {
    children: [
      n('b', 'button', { label: bad } as never),
      n('d', 'details', { summary: bad } as never),
      n('f', 'form', { formId: bad } as never),
      n('i', 'image', { src: 'https://x.org/a.png', alt: bad } as never),
    ],
  })
  const out = html(tree)
  assert.ok(!out.includes('object'), out)
  assert.ok(out.includes('value="Contact"'))
})

test('a form action that fails urlOk is not written', () => {
  const form = html(n('fm', 'form'), 'live', {
    links: { ...links, form: () => 'javascript:x' },
  })
  assert.ok(
    !form.includes('javascript') && form.startsWith('<form method="post">'),
  )
})

test('the ids flag (measure mode) writes data-id on a live element and changes nothing else', () => {
  const tree = n('r', 'column', undefined, { children: [n('a', 'box')] })
  const live = html(tree)
  const ids = html(tree, 'live', { ids: true })
  assert.deepEqual(ids.match(/ data-id="[^"]*"/g), [
    ' data-id="r"',
    ' data-id="a"',
  ])
  assert.equal(ids.replace(/ data-id="[^"]*"/g, ''), live)
})

test('rendersButton says what the compiler writes: a <button> or an <a>, link or not, in a form or not, with a command or a state change', () => {
  const set: Node['on'] = [{ on: 'click', do: { set: 's', to: 'b' } }]
  const state: Node['state'] = [{ name: 's', values: ['a', 'b'], initial: 'a' }]
  const dlg = n('dlg', 'box', { layer: 'dialog' })
  const link = { url: '/a' }
  const cases: [string, Node, Node?][] = [
    ['plain', btn({ label: 'x' })],
    ['link', btn({ label: 'x', link })],
    ['state', btn({ label: 'x' }, { on: set, state })],
    ['state and link', btn({ label: 'x', link }, { on: set, state })],
    [
      'go to',
      btn(
        { label: 'x' },
        { on: [{ on: 'click', do: { goTo: { page: 'p' } } }] },
      ),
    ],
    ['command', btn({ label: 'x', command: 'show-modal', opens: 'dlg' })],
    [
      'command and link',
      btn({ label: 'x', link, command: 'close', opens: 'dlg' }),
    ],
    [
      'native open',
      btn({ label: 'x' }, { on: [{ on: 'click', do: { open: 'dlg' } }] }),
      dlg,
    ],
    [
      'in a form',
      n('fm', 'form', undefined, { children: [btn({ label: 'x' })] }),
    ],
    [
      'in a form, link',
      n('fm', 'form', undefined, { children: [btn({ label: 'x', link })] }),
    ],
    [
      'deep in a form',
      n('fm', 'form', undefined, {
        children: [
          n('c', 'column', undefined, { children: [btn({ label: 'x' })] }),
        ],
      }),
    ],
    [
      'tab',
      n(
        'l',
        'row',
        { tabs: 'list' },
        { state, children: [btn({ label: 'x', tabs: 'tab' }, { on: set })] },
      ),
    ],
  ]
  for (const [name, root, extra] of cases) {
    const top = n('r', 'column', undefined, {
      children: [root, ...(extra ? [extra] : [])],
    })
    const written = html(top).includes('<button')
    const ctx = {
      tabs: tabInfo(top, id => (SAFE_ID.test(id) ? domId(id) : undefined)),
      targets: triggerTargets(top),
    }
    let said = false
    const go = (w: Node, parent: Node | null, inForm: boolean) => {
      if (w.kind === 'button') said = rendersButton(w, ctx)
      for (const c of w.children ?? []) go(c, w, inForm || w.kind === 'form')
    }
    go(top, null, false)
    assert.equal(said, written, name)
  }
})

test("a row's picture named by its file is drawn, as assetId is; an address that is not allowed is not", () => {
  const img = (src: string) => html(n('t', 'image', { src, alt: 'A' }))
  assert.match(img('bannai.svg'), /<img[^>]*src="\/f\/bannai\.svg"/)
  assert.match(img('rooms/bannai 2.svg'), /src="\/f\/rooms\/bannai 2\.svg"/)
  assert.match(img('عکس.png'), /src="\/f\/عکس\.png"/)
  assert.match(img('Café (1)@2x.jpg'), /src="\/f\/Café \(1\)@2x\.jpg"/)
  for (const bad of [
    'javascript:alert(1).js',
    '//evil.example/a.png',
    '../a.png',
    'data:image/png',
  ])
    assert.ok(!img(bad).includes('<img'), bad)
})
