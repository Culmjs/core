import test from 'node:test'
import assert from 'node:assert/strict'
import { createRegistry, emptySite } from '@culmjs/core'
import { LOOK, STYLES } from '../../src/cli/blank.ts'
import { buildWrite, diagnose } from '../../src/jsx/write.ts'
import { buildRequest } from '../../src/jsx/batch.ts'
import { emit } from '../../src/jsx/tree.ts'

type Obj = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
const registry = createRegistry()
const doc = { ...emptySite('Ada', LOOK), styles: STYLES }

/** Writes one element to a page of the empty site; core must accept the result. */
function one(jsx: string, page = 'home') {
  const b = buildWrite(doc, registry, { page, jsx })
  assert.ok(b.ok, JSON.stringify(!b.ok && b.problems))
  const found = diagnose(b, doc, registry)
  assert.deepEqual(found, [], JSON.stringify(found))
  const add = b.ops.find(o => o.op === 'add')!.node as Obj
  return { node: add, ops: b.ops, warnings: b.warnings.map(w => w.message) }
}

/** What a write of one element is refused with. */
const refused = (jsx: string) => {
  const b = buildWrite(doc, registry, { page: 'home', jsx })
  assert.ok(b.ok)
  return b.errors.map(p => p.message)
}

// CSS authoring inputs and their normalized document values.
const VALUES: [string, string, Obj][] = [
  ['width "100%"', '<Column style={{ width: "100%" }} />', { width: 'fill' }],
  [
    'width "20%"',
    '<Column style={{ width: "20%" }} />',
    { width: { n: 20, unit: '%' } },
  ],
  [
    'width "40%"',
    '<Column style={{ width: "40%" }} />',
    { width: { n: 40, unit: '%' } },
  ],
  [
    'width "560px"',
    '<Column style={{ width: "560px" }} />',
    { width: { n: 560, unit: 'px' } },
  ],
  [
    'width 1',
    '<Column style={{ width: 1 }} />',
    { width: { n: 1, unit: 'px' } },
  ],
  [
    'maxWidth "1.5rem"',
    '<Column style={{ maxWidth: "1.5rem" }} />',
    { maxWidth: { n: 24, unit: 'px' } },
  ],
  [
    'maxWidth "2em"',
    '<Column style={{ maxWidth: "2em" }} />',
    { maxWidth: { n: 32, unit: 'px' } },
  ],
  [
    'maxWidth "none"',
    '<Column style={{ maxWidth: "none" }} />',
    { maxWidth: 'none' },
  ],
  [
    'maxHeight "none"',
    '<Column style={{ maxHeight: "none" }} />',
    { maxHeight: 'none' },
  ],
  [
    'phone maxWidth "none"',
    '<Column phone={{ maxWidth: "none" }} />',
    { phone: { maxWidth: 'none' } },
  ],
  [
    'maxWidth "calc(100% - 32px)"',
    '<Column style={{ maxWidth: "calc(100% - 32px)" }} />',
    { maxWidth: { fillLess: 32 } },
  ],
  [
    'maxHeight "calc(100% - 0px)"',
    '<Column style={{ maxHeight: "calc(100% - 0px)" }} />',
    { maxHeight: { fillLess: 0 } },
  ],
  [
    'maxWidth { fillLess: 32 }',
    '<Column style={{ maxWidth: { fillLess: 32 } }} />',
    { maxWidth: { fillLess: 32 } },
  ],
  ['width "auto"', '<Column style={{ width: "auto" }} />', { width: 'fit' }],
  [
    'height 274',
    '<Column style={{ height: 274 }} />',
    { height: { n: 274, unit: 'px' } },
  ],
  [
    'phone height "fill"',
    '<Column phone={{ height: "fill" }} />',
    { phone: { height: 'fill' } },
  ],
  [
    'height "100vh"',
    '<Column style={{ height: "100vh" }} />',
    { height: { n: 100, unit: 'vh' } },
  ],
  ['padding "24px"', '<Column style={{ padding: "24px" }} />', { padding: 24 }],
  [
    'padding "8px 16px"',
    '<Column style={{ padding: "8px 16px" }} />',
    { padding: [8, 16, 8, 16] },
  ],
  [
    'padding [10, 20]',
    '<Column style={{ padding: [10, 20] }} />',
    { padding: [10, 20, 10, 20] },
  ],
  ['gap "1.5rem"', '<Column style={{ gap: "1.5rem" }} />', { gap: 24 }],
  [
    'radius "50%"',
    '<Column style={{ radius: "50%" }} />',
    { radius: { n: 50, unit: '%' } },
  ],
  [
    'radius "9999px"',
    '<Column style={{ radius: "9999px" }} />',
    { radius: 999 },
  ],
  [
    'inset [28,0,0,15]',
    '<Column style={{ inset: [28, 0, 0, 15] }} />',
    {
      inset: {
        top: { n: 28, unit: 'px' },
        right: { n: 0, unit: 'px' },
        bottom: { n: 0, unit: 'px' },
        left: { n: 15, unit: 'px' },
      },
    },
  ],
  ['shadow "sm"', '<Column style={{ shadow: "sm" }} />', { shadow: 'soft' }],
  ['shadow "md"', '<Column style={{ shadow: "md" }} />', { shadow: 'soft' }],
  [
    'shadow "card"',
    '<Column style={{ shadow: "card" }} />',
    { shadow: 'soft' },
  ],
  ['shadow "lg"', '<Column style={{ shadow: "lg" }} />', { shadow: 'strong' }],
  [
    'shadow CSS string',
    '<Column style={{ shadow: "0 4px 5px #adb5bd" }} />',
    {
      shadow: { x: 0, y: 4, blur: 5, spread: 0, color: '#adb5bd' },
    },
  ],
  [
    'shadow with rgba and spread',
    '<Column style={{ shadow: "0 10px 30px -5px rgba(0,0,0,0.2)" }} />',
    {
      shadow: { x: 0, y: 10, blur: 30, spread: -5, color: '#00000033' },
    },
  ],
  [
    'letterSpacing 1 (px)',
    '<Text level="p" style={{ size: 13, letterSpacing: 1 }}>a</Text>',
    { size: 13, letterSpacing: 0.077 },
  ],
  [
    'letterSpacing -0.6 (px)',
    '<Text level="p" style={{ size: 24, letterSpacing: -0.6 }}>a</Text>',
    { size: 24, letterSpacing: -0.025 },
  ],
  [
    'letterSpacing "0.05em"',
    '<Text level="p" style={{ letterSpacing: "0.05em" }}>a</Text>',
    { letterSpacing: 0.05 },
  ],
  [
    'letterSpacing 0.05 (em)',
    '<Text level="p" style={{ letterSpacing: 0.05 }}>a</Text>',
    { letterSpacing: 0.05 },
  ],
  [
    'color "#ccc"',
    '<Text level="p" style={{ color: "#ccc" }}>a</Text>',
    { color: '#cccccc' },
  ],
  [
    'color rgb',
    '<Text level="p" style={{ color: "rgb(255, 0, 0)" }}>a</Text>',
    { color: '#ff0000' },
  ],
  [
    'color rgba',
    '<Text level="p" style={{ color: "rgba(255,0,0,0.5)" }}>a</Text>',
    { color: '#ff000080' },
  ],
  [
    'color name',
    '<Text level="p" style={{ color: "tomato" }}>a</Text>',
    { color: '#ff6347' },
  ],
  [
    'color hsl',
    '<Text level="p" style={{ color: "hsl(0, 100%, 50%)" }}>a</Text>',
    { color: '#ff0000' },
  ],
  [
    'color transparent',
    '<Text level="p" style={{ bg: "transparent" }}>a</Text>',
    { bg: '#00000000' },
  ],
  [
    'size 10 (site range 11 to 96)',
    '<Text level="p" style={{ size: 10 }}>a</Text>',
    { size: 11 },
  ],
  [
    'size 120 (site range 11 to 96)',
    '<Text level="p" style={{ size: 120 }}>a</Text>',
    { size: 96 },
  ],
  [
    'size "1.5rem"',
    '<Text level="p" style={{ size: "1.5rem" }}>a</Text>',
    { size: 24 },
  ],
  [
    'weight "bold"',
    '<Text level="p" style={{ weight: "bold" }}>a</Text>',
    { weight: 700 },
  ],
  [
    'weight 450',
    '<Text level="p" style={{ weight: 450 }}>a</Text>',
    { weight: 500 },
  ],
  [
    'lineHeight "150%"',
    '<Text level="p" style={{ lineHeight: "150%" }}>a</Text>',
    { lineHeight: 1.5 },
  ],
  [
    'lineHeight 24 (px)',
    '<Text level="p" style={{ size: 16, lineHeight: 24 }}>a</Text>',
    { size: 16, lineHeight: 1.5 },
  ],
  [
    'justify "space-between" on a row',
    '<Row style={{ justify: "space-between" }} />',
    { justify: 'between' },
  ],
  [
    'CSS names',
    '<Row style={{ justifyContent: "flex-start", alignItems: "center", backgroundColor: "#fff", borderRadius: 8, fontSize: 20 }} />',
    {
      justify: 'start',
      align: 'center',
      bg: '#fff'.length === 4 ? '#ffffff' : '',
      radius: 8,
      size: 20,
    },
  ],
  [
    'border CSS string',
    '<Column style={{ border: "1px solid #ddd" }} />',
    { border: { width: 1, style: 'solid', color: '#dddddd' } },
  ],
  [
    'margin "0 auto"',
    '<Column style={{ margin: "0 auto" }} />',
    { margin: 0, place: 'center' },
  ],
  [
    'border object with a short hex',
    '<Column style={{ border: { width: 1, color: "#d2d2d2" } }} />',
    { border: { width: 1, color: '#d2d2d2' } },
  ],
]
for (const [label, jsx, want] of VALUES)
  test(`CSS value ${label} is accepted as ${JSON.stringify(want)}`, () => {
    const st = (
      jsx.includes('phone=') ? one(jsx).node.style : one(jsx).node.style.base
    ) as Obj
    for (const [k, v] of Object.entries(want))
      assert.deepEqual(st[k], v, `${k}: ${JSON.stringify(st)}`)
  })

test('a font-family name is fetched as a Google font and written as up:<name>; a stack and google: both work; a generic family is a system font', () => {
  const r = one(
    '<Text level="p" style={{ font: "google:Bebas Neue", weight: 800 }}>a</Text><Text level="p" style={{ font: "\'Abril Fatface\', sans-serif" }}>b</Text><Text level="p" style={{ font: "Arial, sans-serif" }}>c</Text>',
  )
  const fonts = r.ops.find(o => o.op === 'setFonts')!.fonts as unknown[]
  assert.deepEqual(fonts.slice(0, 1), ['sys:sans'])
  assert.deepEqual(fonts.slice(1), [
    { google: 'Bebas Neue', weights: [400, 700, 800] },
    { google: 'Abril Fatface', weights: [400, 700] },
  ])
  const b = buildWrite(doc, registry, {
    page: 'home',
    jsx: '<Text level="p" style={{ font: "google:Bebas Neue" }}>a</Text><Text level="p" style={{ font: "Abril Fatface, serif" }}>b</Text><Text level="p" style={{ font: "Arial" }}>c</Text><Text level="p" style={{ font: "Open Sans" }}>d</Text>',
  })
  assert.ok(b.ok)
  const adds = b.ops
    .filter(o => o.op === 'add')
    .map(o => (o.node as Obj).style.base.font)
  // a family of the built-in catalogue needs no fetch: cat:<name>
  assert.deepEqual(adds, [
    'up:bebas-neue',
    'up:abril-fatface',
    'sys:sans',
    'cat:open-sans',
  ])
  // a renamed family is mapped, with a warning
  const old = one(
    '<Text level="p" style={{ font: "Source Sans Pro" }}>a</Text>',
  )
  assert.match(old.warnings.join('\n'), /renamed; using "Source Sans 3"/)
})

test('a setting that does not apply is mapped to the closest equivalent with a warning, or refused, with path, line and column', () => {
  // justify on a Box: a Box does not lay out, so it becomes a Column
  const box = one(
    '<Box style={{ justify: "center", align: "center", width: 50 }}><Text level="p">x</Text></Box>',
  )
  assert.equal(box.node.kind, 'column')
  assert.equal(box.node.style.base.justify, 'center')
  assert.match(
    box.warnings[0]!,
    /Box\[0\]: a Box does not align its children; made it a Column/,
  )
  // direction on a Grid has no equivalent: refused
  assert.deepEqual(
    refused(
      '<Grid cols={2} style={{ direction: "row", gap: 8 }}><Text level="p">x</Text></Grid>',
    ),
    ['Grid[0]: style: direction is not a style of a grid'],
  )
  // bg on a Shape is its fill
  const shape = one(
    '<Shape geometry={{ type: "rect", radius: 5 }} style={{ bg: "#cccccc" }} />',
  )
  assert.equal(shape.node.props.fill, '#cccccc')
  assert.equal(shape.node.style?.base?.bg, undefined)
  // color on a Divider is its line
  const hr = one('<Divider style={{ color: "#eeeeee" }} />')
  assert.deepEqual(hr.node.style.base.border, { width: 1, color: '#eeeeee' })
  // span on a cell and the setting written as a style
  const cell = one('<Grid cols={2}><Column style={{ span: 2 }} /></Grid>')
  assert.deepEqual((cell.node.children[0] as Obj).slot, { cols: 2 })
  // an attribute that is not a setting is refused; one that is a style moves to style
  const attr = one('<Form><Field type="email" placeholder="Email" /></Form>')
  assert.equal((attr.node.children as Obj[])[0]!.props.name, 'email')
  assert.match(
    attr.warnings.join(),
    /type="email" is not a setting of <Field>; set name="email"/,
  )
  assert.match(
    refused('<Form><Field name="email" bogus="x" /></Form>').join(),
    /"bogus" is not a setting of <Field>/,
  )
  const moved = one('<Column width="50%" />')
  assert.deepEqual(moved.node.style.base.width, { n: 50, unit: '%' })
  // warnings carry the place
  const b = buildWrite(doc, registry, {
    page: 'home',
    jsx: '<Column>\n  <Divider style={{ color: "#eee" }} />\n</Column>',
  })
  assert.ok(b.ok)
  assert.deepEqual(b.warnings[0]!.jsx, {
    path: 'Column[0] > Divider[0]',
    line: 2,
    column: 3,
  })
})

test('what is truly unsafe or unparseable is still refused: code, a syntax error, an unknown element, a missing node', () => {
  for (const jsx of [
    '<Text level="p" onClick="alert(1)">a</Text>',
    '<Text level="p">{foo()}</Text>',
    '<Row><Text',
    '<Blorp />',
  ]) {
    const b = buildWrite(doc, registry, { page: 'home', jsx })
    const refused = !b.ok || diagnose(b, doc, registry).length > 0
    assert.ok(refused, jsx)
  }
  const b = buildWrite(doc, registry, {
    page: 'home',
    jsx: '<Text level="p" onClick="alert(1)">a</Text>',
  })
  assert.ok(b.ok)
  assert.match(b.errors[0]!.message, /would run code/)
})

test('HTML-style element names map to Culm elements with a warning', () => {
  const r = one(
    '<Div style={{ gap: 8 }}><H1>Hi</H1><P>there</P><Img src="https://x.test/a.png" alt="a" /></Div>',
  )
  assert.equal(r.node.kind, 'column')
  assert.deepEqual(
    (r.node.children as Obj[]).map(c => c.kind),
    ['text', 'text', 'image'],
  )
  assert.equal((r.node.children as Obj[])[0]!.props.level, 'h1')
  assert.match(r.warnings[0]!, /<Div> is not a Culm element; used as <Column>/)
})

/** Writes HTML and CSS to a page of the empty site; returns the added node and the warnings. */
function imported(html: string, css: string) {
  const b = buildWrite(doc, registry, { page: 'home', html, css })
  assert.ok(b.ok, JSON.stringify(!b.ok && b.problems))
  const add = b.ops.find(o => o.op === 'add')!.node as Obj
  return { node: add, warnings: b.warnings.map(w => w.message) }
}

test('a painted link imports as a button; an unpainted link keeps its own colour', () => {
  const { node } = imported(
    '<section id="cta"><a class="btn" href="/tickets">Get tickets</a></section>',
    '.btn{background:#c2410c;color:#ffffff;padding:12px 24px}',
  )
  const btn = node.children[0]
  assert.equal(btn.kind, 'button')
  assert.equal(btn.props.label, 'Get tickets')
  assert.deepEqual(btn.props.link, { page: '/tickets' })
  assert.equal(btn.style.base.bg, '#c2410c')
  assert.equal(btn.style.base.color, '#ffffff')

  const plain = imported(
    '<section id="cta"><a class="plain" href="/about">About</a></section>',
    '.plain{color:#111111}',
  ).node.children[0]
  assert.equal(plain.kind, 'text')
  assert.deepEqual(plain.props.runs[0], {
    text: 'About',
    style: { color: '#111111' },
    link: { page: '/about' },
  })
})

test('a link whose reset CSS paints nothing stays a text link, and a button label collapses whitespace', () => {
  const reset = imported(
    '<section id="cta"><a class="r" href="/a">A</a></section>',
    '.r{background-color:transparent;border:none;padding:0;color:#123456}',
  ).node.children[0]
  assert.equal(reset.kind, 'text')
  for (const [bg, kind] of [
    ['rgb(255,0,0)', 'button'],
    ['rgb(255, 165, 0)', 'button'],
    ['hsl(0, 100%, 0%)', 'button'],
    ['rgba(0,0,0,0)', 'text'],
    ['rgb(0 0 0 / 0)', 'text'],
    ['hsla(0, 0%, 0%, 0.0)', 'text'],
    ['rgba(0, 0, 0, 0) none', 'text'],
    ['rgb(0 0 0 / var(--a))', 'button'],
    ['transparent linear-gradient(rgb(0 0 0 / 0), red)', 'button'],
  ])
    assert.equal(
      imported(
        '<section id="cta"><a class="c" href="/a">A</a></section>',
        `.c{background:${bg}}`,
      ).node.children[0].kind,
      kind,
      bg,
    )
  const btn = imported(
    '<section id="cta"><a class="b" href="/a">\n   Get\n   tickets  </a></section>',
    '.b{background:#c2410c;padding:4px}',
  ).node.children[0]
  assert.equal(btn.props.label, 'Get tickets')
})

test('a paint value with a long run of spaces is read in one pass', () => {
  const t = performance.now()
  const link = imported(
    '<section id="cta"><a class="c" href="/a">A</a></section>',
    `.c{background:rgb(0${' '.repeat(20_000)}0 0)}`,
  ).node.children[0]
  assert.equal(link.kind, 'button')
  // the lookahead split this replaced took seconds at 4,000 spaces, and grew with the cube
  assert.ok(performance.now() - t < 1000, `${performance.now() - t} ms`)
})

test('translate becomes move in any layer, and JSX transform strings are read', () => {
  const hover = imported(
    '<section id="cta"><a class="btn" href="/t">Go</a></section>',
    '.btn{background:#c2410c;padding:4px}.btn:hover{transform:translate(0,-2px)}',
  ).node.children[0]
  assert.deepEqual(hover.style.hover.move, {
    x: { n: 0, unit: 'px' },
    y: { n: -2, unit: 'px' },
  })
  const div = imported(
    '<section id="cta"><div id="d">x</div></section>',
    '#d{transform:translate(-3px,-3px)}',
  )
  const col = div.node.children[0]
  assert.deepEqual(col.style.base.move, {
    x: { n: -3, unit: 'px' },
    y: { n: -3, unit: 'px' },
  })
  assert.ok(!div.warnings.some(w => /transform/.test(w)), div.warnings.join())

  const t = one(
    '<Text style={{transform:"rotate(-2deg)"}} hover={{transform:"translate(-2px,-2px)"}}>Hi</Text>',
  )
  assert.equal(t.node.style.base.rotate, -2)
  assert.deepEqual(t.node.style.hover.move, {
    x: { n: -2, unit: 'px' },
    y: { n: -2, unit: 'px' },
  })
})

test('a translate past the offset range of core is refused in JSX, and a warning in pasted HTML', () => {
  for (const t of [
    'translateX(2001px)',
    'translate(0, -101%)',
    'translateY(201ch)',
  ]) {
    for (const source of [
      { jsx: `<Column style={{ transform: "${t}" }} />` },
      { html: `<section><div style="transform:${t}">a</div></section>` },
    ]) {
      const b = buildWrite(
        doc,
        registry,
        { page: 'home', ...source },
        { convert: true },
      )
      assert.ok(b.ok, JSON.stringify(!b.ok && b.problems))
      const said = 'jsx' in source ? b.errors : b.warnings
      assert.ok(
        said.some(w => /transform/.test(w.message)),
        JSON.stringify(said),
      )
      if ('html' in source) assert.deepEqual(diagnose(b, doc, registry), [], t)
    }
  }
  // the ends of the range still move
  assert.deepEqual(
    one('<Column style={{ transform: "translate(2000px, -100%)" }} />').node
      .style.base.move,
    { x: { n: 2000, unit: 'px' }, y: { n: -100, unit: '%' } },
  )
})

test('fetchFonts: a bare family name on a folder site is a Google family, with italics when the site holds italic text', () => {
  const theme = [
    { op: 'theme', value: { headingFont: 'Newsreader', bodyFont: 'DM Sans' } },
  ]
  const fontsOf = (d: typeof doc, opts: Obj) => {
    const b = buildRequest(d, registry, { ops: theme }, opts)
    assert.ok(b.ok, JSON.stringify(!b.ok && b.problems))
    return b.ops.find(o => o.op === 'setFonts')!.fonts as unknown[]
  }
  assert.deepEqual(
    fontsOf(doc, { convert: true, fetchFonts: true }).slice(0, 2),
    [
      { google: 'Newsreader', weights: [400, 600, 700] },
      { google: 'DM Sans', weights: [400, 600, 700] },
    ],
  )
  assert.deepEqual(fontsOf(doc, { convert: true }).slice(0, 2), [
    'cat:newsreader',
    'cat:dm-sans',
  ])
  // italic text anywhere in the site asks for the italic faces
  const home = doc.pages.find(p => p.id === 'home')!
  const withItalic = {
    ...doc,
    pages: doc.pages.map(p =>
      p === home
        ? {
            ...p,
            root: {
              ...p.root,
              children: [
                {
                  id: 'it',
                  kind: 'text',
                  props: {
                    level: 'p',
                    runs: [{ text: 'x', style: { italic: true } }],
                  },
                },
              ],
            },
          }
        : p,
    ),
  } as typeof doc
  assert.deepEqual(
    fontsOf(withItalic, { convert: true, fetchFonts: true }).slice(0, 2),
    [
      {
        google: 'Newsreader',
        weights: [400, 600, 700],
        italic: true,
        autoItalic: true,
      },
      {
        google: 'DM Sans',
        weights: [400, 600, 700],
        italic: true,
        autoItalic: true,
      },
    ],
  )
  // a node's bare family is `up:` too, and italic text written in the same batch counts
  const b = buildWrite(
    doc,
    registry,
    {
      page: 'home',
      jsx: '<Text level="p" style={{ font: "Open Sans", italic: true }}>d</Text>',
    },
    { convert: true, fetchFonts: true },
  )
  assert.ok(b.ok)
  assert.equal(
    (b.ops.find(o => o.op === 'add')!.node as Obj).style.base.font,
    'up:open-sans',
  )
  assert.deepEqual(
    (b.ops.find(o => o.op === 'setFonts')!.fonts as unknown[]).slice(-1),
    [
      {
        google: 'Open Sans',
        weights: [400, 700],
        italic: true,
        autoItalic: true,
      },
    ],
  )
})

test('fetchFonts: italic is decided on the document after the whole batch, for a theme before the italic text and for an update', () => {
  const italicRun = {
    id: 'it',
    kind: 'text',
    props: { level: 'p', runs: [{ text: 'x', style: { italic: true } }] },
  }
  const fonts = (b: ReturnType<typeof buildRequest>) => {
    assert.ok(b.ok, JSON.stringify(!b.ok && b.problems))
    return b.ops.flatMap(o => (o.op === 'setFonts' ? o.fonts : [])) as Obj[]
  }
  const opts = { convert: true, fetchFonts: true }
  const theme = { op: 'theme', value: { headingFont: 'Newsreader' } }
  const insert = { op: 'insert', node: italicRun }
  for (const ops of [
    [theme, insert],
    [insert, theme],
  ])
    assert.deepEqual(
      fonts(buildRequest(doc, registry, { page: 'home', ops }, opts)).filter(
        f => f.google === 'Newsreader',
      ),
      [
        {
          google: 'Newsreader',
          weights: [400, 600, 700],
          italic: true,
          autoItalic: true,
        },
      ],
    )
  // an update that names a font, on a site that already holds italic text
  const home = doc.pages.find(p => p.id === 'home')!
  const held = {
    ...doc,
    pages: doc.pages.map(p =>
      p === home
        ? {
            ...p,
            root: {
              ...p.root,
              children: [italicRun, ...(p.root.children ?? [])],
            },
          }
        : p,
    ),
  } as typeof doc
  const u = buildRequest(
    held,
    registry,
    {
      page: 'home',
      ops: [{ op: 'update', id: 'it', style: { font: 'Open Sans' } }],
    },
    opts,
  )
  assert.deepEqual(
    fonts(u).filter(f => f.google === 'Open Sans'),
    [
      {
        google: 'Open Sans',
        weights: [400, 700],
        italic: true,
        autoItalic: true,
      },
    ],
  )
})

test('CSS aliases are one warning with counts, and no per-name notes', () => {
  const css = 'background:#eee;border-radius:4px'
  const { warnings } = imported(
    `<section id="s"><div style="${css}">a</div><div style="${css}">b</div><div style="${css}">c</div></section>`,
    '',
  )
  const alias = warnings.filter(m => m.startsWith('CSS names were read'))
  assert.equal(alias.length, 1, JSON.stringify(warnings))
  assert.match(
    alias[0]!,
    /^CSS names were read as style keys: background as bg \(3\), border-radius as radius \(3\)/,
  )
  assert.ok(alias[0]!.length <= 220)
  assert.deepEqual(
    warnings.filter(m => m.includes('is written')),
    [],
  )
})

test('name and required on an element with no such setting set the node name and keep', () => {
  const { node, warnings } = one(
    '<Text name="Big title" required={true}>Hi</Text>',
  )
  assert.equal(node.name, 'Big title')
  assert.equal(node.required, true)
  assert.ok(
    warnings.includes("name is the node's name; written nodeName") ||
      warnings.some(m =>
        m.endsWith("name is the node's name; written nodeName"),
      ),
  )
  assert.ok(warnings.some(m => m.endsWith('required is written keep')))
})

test('a Field keeps its own name and required settings', () => {
  const { node } = one('<Form><Field name="email" required /></Form>')
  const f = node.children[0]
  assert.equal(f.props.name, 'email')
  assert.equal(f.props.required, true)
  assert.equal(f.name, undefined)
})

test('a maximum of none or one that fills less is kept in CSS, in a patch and through emit and write-back; none on another size keeps its answer', () => {
  const css = (decl: string) =>
    buildWrite(doc, registry, {
      page: 'home',
      jsx: `<Column style={{ ${decl} }} />`,
    })
  assert.deepEqual(
    one('<Column style={{ "max-width": "none", "max-height": "none" }} />').node
      .style.base,
    { maxWidth: 'none', maxHeight: 'none' },
  )
  // no warning is said of a form Culm has
  for (const d of ['maxWidth: "none"', 'maxWidth: "calc(100% - 32px)"']) {
    const b = css(d)
    assert.ok(b.ok)
    assert.deepEqual(
      b.warnings.map(w => w.message),
      [],
      d,
    )
  }
  // another calc is refused, another size keeps `none` dropped
  const em = css('maxWidth: "calc(100% - 3em)"')
  assert.ok(em.ok)
  assert.match(em.errors.map(w => w.message).join(), /is not a length Culm has/)
  assert.equal(
    one('<Column style={{ width: "none" }} />').node.style?.base?.width,
    undefined,
  )
  // emit, then write the JSX back
  for (const want of [{ maxWidth: 'none' }, { maxHeight: { fillLess: 32 } }]) {
    const node = {
      id: 'x',
      kind: 'column',
      name: 'Column',
      slot: {},
      style: { base: want, phone: want },
      children: [],
    } as never
    const back = one(emit(node)).node.style as Obj
    assert.deepEqual(back.base, want)
    assert.deepEqual(back.phone, want)
  }
})

test('only a valid calc fills less, and an unset maximum is none; inherit and max-content on a maximum are refused', () => {
  const run = (decl: string) => {
    const b = buildWrite(doc, registry, {
      page: 'home',
      jsx: `<Column style={{ ${decl} }} />`,
    })
    assert.ok(b.ok)
    const add = b.ops.find(o => o.op === 'add')!.node as Obj
    return {
      base: add.style?.base as Obj | undefined,
      notes: b.errors.map(w => w.message).join(),
    }
  }
  for (const bad of [
    'calc(100%-32px)',
    'calc(100% -32px)',
    'calc(100%- 32px)',
  ]) {
    const r = run(`maxWidth: "${bad}"`)
    assert.equal(r.base?.maxWidth, undefined, bad)
    assert.match(r.notes, /is not a length Culm has/, bad)
  }
  assert.deepEqual(run('maxWidth: "calc(100%  -  32px)"').base?.maxWidth, {
    fillLess: 32,
  })
  for (const k of ['maxWidth', 'maxHeight'])
    for (const v of ['initial', 'unset'])
      assert.equal(run(`${k}: "${v}"`).base?.[k], 'none', `${k} ${v}`)
  for (const k of ['maxWidth', 'maxHeight'])
    for (const v of ['inherit', 'max-content']) {
      const r = run(`${k}: "${v}"`)
      assert.equal(r.base?.[k], undefined, `${k} ${v}`)
      assert.match(
        r.notes,
        new RegExp(`${k} "${v}" is not a length Culm has`),
        `${k} ${v}`,
      )
    }
  // other size keys keep today's answers
  assert.equal(run('width: "unset"').base?.width, undefined)
  assert.equal(run('minWidth: "initial"').base?.minWidth, undefined)
})
