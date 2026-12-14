import test from 'node:test'
import assert from 'node:assert/strict'
import { API_VERSION, createRegistry, emptySite } from '@culmjs/core'
import type { Node, Plugin } from '@culmjs/core'
import { LOOK, STYLES } from '../../src/cli/blank.ts'
import { parseJsx, type JsxError } from '../../src/jsx/parse.ts'
import { htmlElements } from '../../src/jsx/html.ts'
import { layoutDecl } from '../../src/jsx/css-layout.ts'
import { emit } from '../../src/jsx/tree.ts'
import { findNodes, parseSelector } from '../../src/jsx/find.ts'
import { buildWrite, diagnose } from '../../src/jsx/write.ts'
import { buildRequest } from '../../src/jsx/batch.ts'
import { colour, type Warning } from '../../src/jsx/normalise.ts'

const doc = () => ({ ...emptySite('Ada', LOOK), styles: STYLES })
const reg = () => createRegistry()

const customKindPlugin: Plugin = {
  name: 'custom-kind',
  version: 1,
  api: [API_VERSION],
  runs: ['load', 'edit', 'build'],
  trust: 'declarative',
  kinds: {
    badge: {
      role: 'leaf',
      parents: 'any',
      tag: () => 'span',
      display: () => 'inline',
      props: { label: { type: 'text' } },
      styles: ['color', 'bg'],
      states: [],
      bindable: [],
      repeatable: false,
      label: 'Badge',
      icon: 'star',
    },
  },
}

test('html: @media prefers-color-scheme:dark and :hover target dark/hover layers, not phone', () => {
  const errors: JsxError[] = []
  const warnings: Warning[] = []
  const els = htmlElements(
    '<div id="box" class="card"><p>Hello</p></div>',
    `
      .card { color: #111111; padding-top: 10px; }
      .card:hover { color: #222222; padding-top: 12px; }
      @media (prefers-color-scheme: dark) {
        .card { color: #eeeeee; padding-top: 16px; }
      }
      @media (max-width: 600px) {
        .card { color: #333333; }
      }
    `,
    errors,
    warnings,
  )
  assert.deepEqual(errors, [])
  const card = els[0]!
  assert.equal(
    (card.attrs.get('style')?.value as Record<string, string>).color,
    '#111111',
  )
  assert.equal(
    (card.attrs.get('phone')?.value as Record<string, string>).color,
    '#333333',
  )
  assert.equal(
    (card.attrs.get('hover')?.value as Record<string, string>).color,
    '#222222',
  )
  assert.equal(
    (card.attrs.get('hover')?.value as Record<string, string>).padding,
    '12px 0 0 0',
  )
  assert.equal(
    (card.attrs.get('dark')?.value as Record<string, string>).color,
    '#eeeeee',
  )
  assert.equal(
    (card.attrs.get('dark')?.value as Record<string, string>).padding,
    '16px 0 0 0',
  )
})

test('html: Grid grid-template-columns in dark/hover does not create darkCols/hoverCols, and inline hover/dark is refused', () => {
  const errors: JsxError[] = []
  const warnings: Warning[] = []
  const els = htmlElements(
    '<div class="g"><p>A</p><p>B</p></div>',
    `
      .g { display: grid; grid-template-columns: repeat(2, 1fr); }
      @media (prefers-color-scheme: dark) { .g { grid-template-columns: repeat(3, 1fr); } }
    `,
    errors,
    warnings,
  )
  assert.deepEqual(errors, [])
  assert.equal(els[0]!.attrs.get('cols')?.value, 2)
  assert.equal(els[0]!.attrs.has('darkCols'), false)

  const inlineErrs: JsxError[] = []
  htmlElements(
    '<p><span class="hl">hi</span></p>',
    '.hl:hover { color: #ff0000; }',
    inlineErrs,
    [],
  )
  assert.ok(inlineErrs.some(e => /inline mark/.test(e.message)))
})

test('html: CSS properties are case-insensitive and block uppercase prototype keys', () => {
  const errors: JsxError[] = []
  const els = htmlElements(
    '<div class="a"><p>Hi</p></div>',
    '.a { COLOR: #112233; BOX-SIZING: BORDER-BOX; PADDING: 8px; CONSTRUCTOR: bad; PROTOTYPE: bad; }',
    errors,
    [],
  )
  assert.equal(
    errors.filter(e => /Invalid CSS property/.test(e.message)).length,
    2,
  )
  const style = els[0]!.attrs.get('style')?.value as Record<string, unknown>
  assert.equal(style.color, '#112233')
  assert.equal(style['box-sizing'], undefined)
  assert.equal(style.padding, '8px 8px 8px 8px')
})

test('css-layout: rejects empty z-index and NaN gradient angle, lowercases units, preserves explicit inset', () => {
  assert.equal(layoutDecl({ 'z-index': '' }).z, undefined)
  assert.equal(layoutDecl({ 'z-index': '   ' }).z, undefined)
  assert.equal(layoutDecl({ 'z-index': '12' }).z, 12)

  const badGrad = layoutDecl({
    background: 'linear-gradient(..deg, #ffffff, #000000)',
  })
  assert.equal(badGrad.gradient, undefined)
  assert.equal(badGrad.background, 'linear-gradient(..deg, #ffffff, #000000)')

  const shifted = layoutDecl({ transform: 'translateX( 10PX )' })
  assert.deepEqual(shifted.move, {
    x: { n: 10, unit: 'px' },
    y: { n: 0, unit: 'px' },
  })

  const withInset = layoutDecl({ inset: '0', top: '10px' })
  assert.equal(withInset.inset, '0')
  assert.equal(withInset.top, '10px')
})

test('parse: prototype entities are untouched and overflowing numeric literals fail cleanly', () => {
  const els = parseJsx('<Text>&toString; &constructor; &valueOf; &amp;</Text>')
  assert.equal(els[0]!.text, '&toString; &constructor; &valueOf; &')
  assert.throws(() => parseJsx('<Column style={{ width: 1e500 }} />'), /range/)
})

test('find: prototype attribute selectors never match and quoted attribute values handle inner quotes', () => {
  const d = doc()
  d.pages[0]!.root.children = [
    {
      id: 't1',
      kind: 'text',
      name: 'Text',
      slot: {},
      props: { level: 'p', runs: [{ text: "It's fine" }] },
    },
  ]
  const r1 = findNodes(d, reg(), { selector: 'Text[toString*=native]' })
  assert.ok('hits' in r1 && r1.total === 0)
  const r2 = findNodes(d, reg(), { selector: 'Text[constructor*=Object]' })
  assert.ok('hits' in r2 && r2.total === 0)
  const r3 = findNodes(d, reg(), { selector: 'Text[text="It\'s fine"]' })
  assert.ok('hits' in r3 && r3.total === 1)
  assert.equal(typeof parseSelector('Text[text="mismatched\']'), 'string')
})

const textNode = (id: string, text: string): Node =>
  ({
    id,
    kind: 'text',
    name: 'Text',
    slot: {},
    props: { level: 'p', runs: [{ text }] },
  }) as Node

test('find: a child and a descendant selector start at the tree root, in a page, the header and the footer', () => {
  const d = doc()
  d.pages[0]!.root.children = [textNode('pt', 'page')]
  d.header.children = [textNode('ht', 'head')]
  d.footer.children = [textNode('ft', 'foot')]
  for (const [root, id] of [
    [d.pages[0]!.root, 'pt'],
    [d.header, 'ht'],
    [d.footer, 'ft'],
  ] as const) {
    for (const sel of [
      `#${root.id} > *`,
      `#${root.id} *`,
      `#${root.id} Text`,
    ]) {
      const r = findNodes(d, reg(), { selector: sel })
      assert.ok('hits' in r, sel)
      assert.deepEqual(
        r.hits.map(h => h.id),
        [id],
        sel,
      )
    }
  }
})

test('find: the jsx of a hit is whole or absent, never cut, at 3,001 and 5,000 characters', () => {
  for (const n of [3001, 5000]) {
    const d = doc()
    d.pages[0]!.root.children = [textNode('long', 'x'.repeat(n))]
    for (const full of [false, true]) {
      const r = findNodes(d, reg(), { id: 'long', full })
      assert.ok('hits' in r)
      const { jsx } = r.hits[0]!
      assert.ok(jsx.endsWith('</Text>'), `${n} ${full}: ${jsx.slice(-20)}`)
      assert.ok(jsx.includes('x'.repeat(n)) && !jsx.includes('…'))
    }
  }
})

test('tree: emit forwards registry to child plugin kinds, blocks prototype lookups, and preserves link round-trip', () => {
  const r = reg()
  r.use(customKindPlugin)
  const parent: Node = {
    id: 'wrap',
    kind: 'column',
    name: 'Column',
    slot: {},
    children: [
      {
        id: 'b1',
        kind: 'badge',
        name: 'Badge',
        slot: {},
        props: { label: 'New' },
      },
    ],
  }
  const out = emit(parent, '', r)
  assert.match(out, /<Badge id="b1" label="New" \/>/)

  // findNodes also emits plugin kinds using registry
  const d = doc()
  d.pages[0]!.root.children = [parent]
  const found = findNodes(d, r, { id: 'wrap', full: true })
  assert.ok('hits' in found)
  assert.match(found.hits[0]!.jsx, /<Badge id="b1"/)

  // Prototype attribute names never match LAYERS or Field types
  const b = buildWrite(doc(), reg(), {
    page: 'home',
    jsx: '<Column toString={{ a: 1 }}><Form><Field type="toString" label="X" /></Form></Column>',
  })
  assert.ok(b.ok)
  assert.ok(
    !b.warnings.some(w => w.message.includes('[native code]')),
    JSON.stringify(b.warnings),
  )

  // hrefOf only emits <a href=...> when linkOf round-trips to the exact same Link object
  const links: Node = {
    id: 't1',
    kind: 'text',
    name: 'Text',
    slot: {},
    props: {
      level: 'p',
      runs: [
        { text: 'a', link: { url: 'MAILTO:x@y.com' } },
        { text: 'b', link: { url: 'user@example.com' } },
        { text: 'c', link: { page: '/About' } },
      ],
    },
  }
  const jsx = emit(links)
  // Must fall back to runs={...} rather than emitting misleading <a href=...>
  assert.match(jsx, /runs=\{/)
})

test('normalise: prototype names never leak functions, mark font drop removes key, clamp trims, and box update keeps kind', () => {
  assert.equal(colour('toString'), undefined)
  assert.equal(colour('constructor'), undefined)

  const b = buildWrite(doc(), reg(), {
    page: 'home',
    jsx: '<Column style={{ toString: "x", color: "toString", shadow: "toString", align: "toString", justify: "toString", font: "toString", weight: "toString", border: "200px SOLID #123456" }}><Text level="h1" style={{ size: " clamp(24px, 5vw, 72px) " }}>Hi</Text><Text style={{ size: 0, lineHeight: "24px", letterSpacing: 1 }}>Zero</Text></Column>',
  })
  assert.ok(b.ok, JSON.stringify(b))
  const add = b.ops.find(o => o.op === 'add')!.node as Record<string, unknown>
  const base = (add.style as Record<string, Record<string, unknown>>).base!
  assert.equal(typeof base.color, 'undefined')
  assert.equal(typeof base.shadow, 'undefined')
  assert.equal(typeof base.weight, 'undefined')
  assert.deepEqual(base.border, {
    width: 64,
    style: 'solid',
    color: '#123456',
  })
  const kids = add.children as Record<string, unknown>[]
  const h1Style = (kids[0]!.style as Record<string, Record<string, unknown>>)
    .base!
  assert.deepEqual(h1Style.fluidSize, { min: 24, max: 72, vw: 5 })
  const zeroStyle = (kids[1]!.style as Record<string, Record<string, unknown>>)
    .base!
  assert.equal(zeroStyle.lineHeight, 1.5)

  // Compact shape mark font:"heading" is deleted, not left as "heading"
  const markWrite = buildRequest(
    doc(),
    reg(),
    {
      page: 'home',
      ops: [
        {
          op: 'insert',
          node: {
            kind: 'shape',
            id: 's1',
            marks: [{ label: 'Hi', at: [10, 10], font: 'heading' }],
          },
        },
      ],
    },
    { convert: true },
  )
  assert.ok(markWrite.ok, JSON.stringify(markWrite))
  const sNode = markWrite.ops.find(o => o.op === 'add')!.node as {
    props: { marks: Record<string, unknown>[] }
  }
  assert.equal('font' in sNode.props.marks[0]!, false)

  // Updating an existing Box with align does not falsely claim it became a Column or emit invalid align
  const d = doc()
  d.pages[0]!.root.children = [{ id: 'bx', kind: 'box', name: 'Box', slot: {} }]
  const upd = buildRequest(d, reg(), {
    page: 'home',
    ops: [{ op: 'update', id: 'bx', style: { align: 'center', padding: 12 } }],
  })
  assert.ok(upd.ok, JSON.stringify(upd))
  assert.deepEqual(diagnose(upd, d, reg()), [])
  const setStyle = upd.ops.find(o => o.op === 'setStyle') as {
    decl: Record<string, unknown>
  }
  assert.equal(setStyle.decl.align, undefined)
  assert.equal(setStyle.decl.padding, 12)
})

test('batch & write: explicit addPage + insert in same batch, slot+placement merge, mergeFonts italic, and accent palette sync', () => {
  const d = doc()
  // Explicit addPage + insert for the same new page in one batch
  const sameBatch = buildRequest(d, reg(), {
    page: 'about',
    ops: [
      { op: 'addPage', page: 'about', title: 'About Us', slug: '/about-us' },
      { op: 'insert', node: { kind: 'text', id: 'abtitle', text: 'About' } },
    ],
  })
  assert.ok(sameBatch.ok, JSON.stringify(sameBatch))
  assert.deepEqual(diagnose(sameBatch, d, reg()), [])
  assert.equal(
    sameBatch.ops.filter(o => o.op === 'addPage').length,
    1,
    'only the explicit addPage runs',
  )

  // Compact converted insert onto nonexistent page auto-creates the page
  const convInsert = buildRequest(
    d,
    reg(),
    {
      page: 'news',
      ops: [{ node: { kind: 'text', id: 'nt1', text: 'Hello' } }],
    },
    { convert: true },
  )
  assert.ok(convInsert.ok, JSON.stringify(convInsert))
  assert.deepEqual(diagnose(convInsert, d, reg()), [])

  // update with both placement and flexGrow keeps both
  const d2 = doc()
  d2.pages[0]!.root.children = [
    { id: 'c1', kind: 'column', name: 'Column', slot: {} },
  ]
  const slotAndPlacement = buildRequest(d2, reg(), {
    page: 'home',
    ops: [
      {
        op: 'update',
        id: 'c1',
        placement: { mode: 'front', x: 10, y: 20 },
        style: { flexGrow: 2 },
      },
    ],
  })
  assert.ok(slotAndPlacement.ok, JSON.stringify(slotAndPlacement))
  const setSlot = slotAndPlacement.ops.find(o => o.op === 'setSlot') as {
    slot?: Record<string, unknown>
    placement?: Record<string, unknown>
  }
  assert.equal(setSlot.slot?.grow, 2)
  assert.deepEqual(setSlot.placement, { mode: 'front', x: 10, y: 20 })

  // mergeFonts preserves italic when merging duplicate google font entries
  const italicFont = buildWrite(d, reg(), {
    page: 'home',
    jsx: '<Site fonts={{ heading: "google:Lora" }} /><Text style={{ font: "Lora", italic: true }}>Hi</Text>',
  })
  assert.ok(italicFont.ok, JSON.stringify(italicFont))

  // theme accent syncs to site colors when palette has an accent entry
  const dAccent = doc()
  dAccent.styles = {
    ...STYLES,
    colors: [
      ...STYLES.colors,
      { id: 'accent', name: 'Accent', value: '#111111' },
    ],
  }
  const acc = buildRequest(
    dAccent,
    reg(),
    { ops: [{ op: 'theme', value: { colors: { accent: '#004488' } } }] },
    { convert: true },
  )
  assert.ok(acc.ok, JSON.stringify(acc))
  const setStyles = acc.ops.find(o => o.op === 'setSiteStyles') as {
    styles: { colors: { id: string; value: string }[] }
  }
  assert.equal(
    setStyles.styles.colors.find(c => c.id === 'accent')?.value,
    '#004488',
  )
})

test('write: an italic the writer inferred does not make an author’s own italic automatic', () => {
  const d = doc()
  const lora = { google: 'Lora', weights: [400] }
  for (const fonts of [
    [
      { ...lora, italic: true, autoItalic: true },
      { ...lora, italic: true },
    ],
    [
      { ...lora, italic: true },
      { ...lora, italic: true, autoItalic: true },
    ],
  ]) {
    d.fonts = fonts as unknown as typeof d.fonts
    const b = buildWrite(d, reg(), {
      page: 'home',
      jsx: '<Site fonts={{ heading: "google:Lora" }} /><Text>Hi</Text>',
    })
    assert.ok(b.ok, JSON.stringify(b))
    const set = b.ops.find(o => o.op === 'setFonts') as {
      fonts: Record<string, unknown>[]
    }
    const f = set.fonts.find(x => x.google === 'Lora')!
    assert.equal(f.italic, true)
    assert.equal(f.autoItalic, undefined, JSON.stringify(set.fonts))
  }
})

test('find: memoized selector matching avoids exponential backtracking and caps length and steps', () => {
  // Build a chain of depth 32 (HOST_LIMITS.depth.to)
  let leaf: Node = textNode('leaf', 'deep')
  for (let i = 31; i >= 1; i--) {
    leaf = {
      id: `c${i}`,
      kind: 'column',
      name: 'Column',
      slot: {},
      children: [leaf],
    } as Node
  }
  const d = doc()
  d.pages[0]!.root.children = [leaf]
  const t0 = performance.now()
  const miss = findNodes(d, reg(), {
    selector: '#missing ' + Array(15).fill('*').join(' '),
  })
  const elapsed = performance.now() - t0
  assert.ok('hits' in miss && miss.total === 0)
  assert.ok(elapsed < 500, `selector took ${elapsed.toFixed(1)} ms`)

  const hit = findNodes(d, reg(), {
    selector: `#c1 > #c2 * #c20 > #c21 * #leaf`,
  })
  assert.ok('hits' in hit && hit.total === 1 && hit.hits[0]!.id === 'leaf')

  const badChild = findNodes(d, reg(), {
    selector: `#c1 > #c3 * #leaf`,
  })
  assert.ok('hits' in badChild && badChild.total === 0)

  assert.equal(
    typeof parseSelector(Array(17).fill('Column').join(' ')),
    'string',
    'more than 16 steps refused',
  )
  assert.equal(
    typeof parseSelector(`Text[text="${'a'.repeat(520)}"]`),
    'string',
    'over 512 chars refused',
  )
})

test('find & write: trailing combinator is refused and targeting a tree root suggests page', () => {
  for (const bad of ['Row >', 'Column > ', 'Row > Column >']) {
    assert.equal(typeof parseSelector(bad), 'string', bad)
    const r = findNodes(doc(), reg(), { selector: bad })
    assert.ok('error' in r, bad)
  }
  const d = doc()
  for (const [tree, root] of [
    ['home', d.pages[0]!.root],
    ['header', d.header],
    ['footer', d.footer],
  ] as const) {
    const w = buildWrite(d, reg(), {
      target: root.id,
      jsx: '<Text>Hi</Text>',
    })
    assert.equal(w.ok, false, tree)
    assert.match(w.problems[0]!.message, new RegExp(`use page: "${tree}"`))
  }
})
