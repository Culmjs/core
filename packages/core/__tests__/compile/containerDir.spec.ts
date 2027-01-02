import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compilePage,
  compileSubtree,
  compileSurface,
  validateSite,
  type CompileOptions,
  type Language,
  type Node,
  type ShapeGeometry,
  type SiteDocument,
  type Style,
} from '../../src/index.ts'
import { DIRECTED_TRAP_CSS } from '../../src/compile/baseGroups.ts'
import { toElements } from '../../src/compile/elements.ts'
import type { ElementCtx } from '../../src/compile/elementsBase.ts'
import { writeHtml } from '../../src/compile/html.ts'
import { SITE_PARTS } from '../../src/compile/siteParts.ts'
import type { FieldOption } from '../../src/document/types.ts'
import { catalogue } from '../../src/ops/catalogue.ts'
import { focusMarkProblems } from '../../src/validate/focusMark.ts'
import { node, ruleBodies, sampleRegistry, siteWith, text } from '../kit.ts'
import { PROFILE, n, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'

const reg = sampleRegistry()
const RTL: Language[] = [{ code: 'fa', dir: 'rtl' }]
const CONTAINERS = ['row', 'column', 'grid', 'box'] as const
const px = (v: number) => ({ n: v, unit: 'px' }) as const
const SAMPLE: Style = {
  base: {
    position: 'absolute',
    inset: { start: px(20), top: px(0) },
    padding: [4, 24, 4, 8],
    borderLeft: { width: 2, color: 'brand' },
    fade: 'start',
    move: { x: px(12), y: px(0) },
  },
}

const boxOf = (
  id: string,
  kind: Node['kind'],
  props?: Node['props'],
  children?: Node[],
  more: Partial<Node> = {},
): Node => ({
  ...node(id, kind, children),
  ...(props ? { props } : {}),
  ...more,
})

const compile = (
  nodes: Node[],
  more: Partial<SiteDocument> = {},
  mode: 'live' | 'measure' = 'measure',
  data?: CompileOptions['data'],
) => {
  const doc = siteWith(nodes, more)
  assert.deepEqual(validateSite(doc, reg), [])
  const r = compilePage(doc, 'home', {
    registry: reg,
    mode,
    ...(data ? { data } : {}),
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}

const tagOf = (html: string, id: string) => {
  const m = new RegExp(`<([a-z0-9]+)[^>]*\\bdata-id="${id}"[^>]*>`).exec(html)
  assert.ok(m, `missing data-id="${id}"`)
  return m[0]
}
const cssOf = (html: string, css: string, id: string) => {
  const m = /\bclass="([^"]+)"/.exec(tagOf(html, id))
  assert.ok(m, `missing class on ${id}`)
  return ruleBodies(css, `.${m[1]!.split(' ')[0]!}`).join(';')
}
const chart = (
  id: string,
  g: Partial<Extract<ShapeGeometry, { type: 'chart' }>> = {},
): Node =>
  boxOf(id, 'shape', {
    label: `Chart ${id}`,
    geometry: {
      type: 'chart',
      chart: 'bar',
      labels: ['Jan', 'Feb', 'Mar'],
      series: [{ name: 'Sales', values: [10, 20, 30] }],
      ...g,
    },
  })
const firstBarX = (html: string, id: string) => {
  const start = html.indexOf(`data-id="${id}"`)
  const m = /<rect x="([\d.]+)"[^>]*rx="4"/.exec(
    html.slice(start, html.indexOf('</svg>', start)),
  )
  assert.ok(start >= 0 && m, `missing bar in ${id}`)
  return Number(m[1])
}

const assertSide = (css: string, rtl: boolean) => {
  assert.match(css, rtl ? /\bright:20px\b/ : /\bleft:20px\b/)
  assert.doesNotMatch(css, rtl ? /\bleft:20px\b/ : /\bright:20px\b/)
  assert.match(
    css,
    rtl ? /padding:4px 8px 4px 24px/ : /padding:4px 24px 4px 8px/,
  )
  assert.match(
    css,
    rtl
      ? /border-right:2px solid var\(--s-brand\)/
      : /border-left:2px solid var\(--s-brand\)/,
  )
  assert.match(
    css,
    rtl ? /linear-gradient\(to left,/ : /linear-gradient\(to right,/,
  )
  assert.match(css, rtl ? /translate\(-12px,0px\)/ : /translate\(12px,0px\)/)
}

test('row, column, grid and box validate props.dir ltr/rtl while representative other kinds and text/field keep their rules', () => {
  for (const kind of CONTAINERS) {
    for (const dir of ['ltr', 'rtl'])
      assert.deepEqual(
        validateSite(
          siteWith([boxOf('c', kind, { dir }, [text('m', 'Jan')])], {
            languages: RTL,
          }),
          reg,
        ),
        [],
      )
    for (const bad of ['auto', 'up', '', 1, true])
      assert.deepEqual(
        validateSite(
          siteWith([boxOf('c', kind, { dir: bad }, [text('m', 'Jan')])]),
          reg,
        ).map(p => p.path),
        ['props.dir'],
      )
  }
  for (const [kind, props, kids] of [
    ['free', { dir: 'ltr' }, []],
    [
      'list',
      { dir: 'ltr' },
      [boxOf('li', 'box', undefined, [text('lt', 'A')])],
    ],
    ['details', { summary: 'S', dir: 'ltr' }, [text('dt', 'Body')]],
  ] as [Node['kind'], Node['props'], Node[]][])
    assert.ok(
      validateSite(siteWith([boxOf('u', kind, props, kids)]), reg).some(
        p => p.path === 'props.dir',
      ),
      kind,
    )
  for (const dir of ['auto', 'ltr', 'rtl'])
    assert.deepEqual(
      validateSite(
        siteWith([
          text('t', 'Jan', {
            props: { level: 'p', runs: [{ text: 'Jan' }], dir },
          }),
        ]),
        reg,
      ),
      [],
    )
  assert.deepEqual(
    validateSite(
      siteWith([
        boxOf('fm', 'form', { formId: 'F' }, [
          boxOf('f', 'field', {
            name: 'email',
            label: 'Email',
            input: 'email',
            dir: 'ltr',
          }),
          boxOf('ok', 'button', { label: 'Send' }),
        ]),
      ]),
      reg,
    ),
    [],
  )
})

test('omitting props.dir writes no dir attributes and preserves LTR and RTL defaults', () => {
  const tree = (): Node[] => [
    boxOf('r', 'row', undefined, [text('r1', 'Jan'), text('r2', 'Feb')]),
    boxOf('c', 'column', undefined, [text('c1', 'Jan')]),
    boxOf('g', 'grid', { cols: 2 }, [text('g1', 'Jan'), text('g2', 'Feb')]),
    boxOf('b', 'box', undefined, [text('b1', 'Jan')], { style: SAMPLE }),
    chart('ch'),
  ]
  for (const rtl of [false, true]) {
    const more = rtl ? { languages: RTL } : {}
    const live = compile(tree(), more, 'live')
    assert.doesNotMatch(live.html.slice(live.html.indexOf('<main>')), /\bdir=/)
    const m = compile(tree(), more, 'measure')
    for (const id of ['r', 'c', 'g', 'b', 'b1'])
      assert.doesNotMatch(tagOf(m.html, id), /\bdir=/)
    assertSide(cssOf(m.html, m.css, 'b'), rtl)
    assert.equal(firstBarX(m.html, 'ch') > 240, rtl)
    assert.doesNotMatch(tagOf(m.html, 'ch'), /direction:/)
  }
})

test('each of row, column, grid and box writes dir across tag variants and fails closed on direct toElements', () => {
  const r = compile(
    [
      boxOf('r1', 'row', { dir: 'ltr' }, [text('rt1', 'Jan')]),
      boxOf('r2', 'row', undefined, [text('rt2', 'Feb')]),
      boxOf('c1', 'column', { as: 'section', dir: 'ltr' }, [
        text('ct1', 'Jan'),
      ]),
      boxOf('g1', 'grid', { cols: 2, dir: 'ltr' }, [
        text('gt1', 'Jan'),
        text('gt2', 'Feb'),
      ]),
      boxOf('b1', 'box', { dir: 'rtl' }, [text('bt1', 'Jan')]),
      boxOf(
        'lnk',
        'box',
        { dir: 'ltr', link: { url: 'https://example.org/' } },
        [text('lt1', 'Open')],
      ),
      boxOf('lst', 'list', undefined, [
        boxOf('item', 'row', { dir: 'ltr' }, [text('it1', 'Jan')]),
      ]),
      boxOf(
        'rep',
        'grid',
        { cols: 2, dir: 'ltr' },
        [boxOf('repitem', 'box', undefined, [text('repw', 'Jan')])],
        {
          repeat: { source: 'projects' },
        },
      ),
    ],
    { languages: RTL },
    'measure',
    { rows: { projects: [{ title: 'Jan' }, { title: 'Feb' }] } },
  )
  for (const [id, re] of [
    ['r1', /^<div [^>]*dir="ltr"/],
    ['c1', /^<section [^>]*dir="ltr"/],
    ['g1', /^<div [^>]*dir="ltr"/],
    ['b1', /^<div [^>]*dir="rtl"/],
    ['lnk', /^<a [^>]*dir="ltr"/],
    ['item', /^<li [^>]*dir="ltr"/],
    ['rep', /^<ul [^>]*dir="ltr"/],
  ] as const)
    assert.match(tagOf(r.html, id), re, id)
  assert.doesNotMatch(tagOf(r.html, 'r2'), /\bdir=/)
  const ctx: ElementCtx = {
    doc: { pages: [] },
    links: { page: s => s, file: f => `/f/${f}`, form: () => '/_forms' },
    mode: 'live',
    parts: SITE_PARTS,
    classOf: new Map([['x', 'c0']]),
  }
  for (const w of [
    boxOf('x', 'row', { dir: 'auto' }),
    boxOf('x', 'box', { dir: 'up' }),
    boxOf('x', 'free', { dir: 'ltr' }),
  ]) {
    const out = toElements(w, ctx)!
    assert.equal('dir' in (out.attrs ?? {}), false)
    assert.doesNotMatch(writeHtml(out), /\bdir=/)
  }
})

test('nested overrides govern logical-to-physical CSS, mirroring, focusMarkProblems and native logical properties', () => {
  const scroller: Style = { base: { overflow: 'scroll-x', edgeFade: true } }
  const r = compile(
    [
      boxOf('sib', 'box', undefined, [], { style: SAMPLE }),
      boxOf('sibs', 'row', undefined, [], { style: scroller }),
      boxOf('out', 'box', { dir: 'ltr' }, [
        boxOf('in', 'box', undefined, [], { style: SAMPLE }),
        boxOf('ins', 'row', undefined, [], { style: scroller }),
        boxOf('log', 'box', undefined, [], {
          placement: { mode: 'front', from: 'start', x: 12, y: 0 },
          style: { base: { place: 'start', textAlign: 'start' } },
        }),
        boxOf('back', 'column', { dir: 'rtl' }, [
          boxOf('deep', 'box', undefined, [], { style: SAMPLE }),
          boxOf('deeps', 'row', undefined, [], { style: scroller }),
          boxOf('again', 'grid', { cols: 2, dir: 'ltr' }, [
            boxOf('leaf', 'box', undefined, [], { style: SAMPLE }),
          ]),
        ]),
      ]),
    ],
    { languages: RTL },
  )
  for (const [id, sid, rtl] of [
    ['sib', 'sibs', true],
    ['in', 'ins', false],
    ['deep', 'deeps', true],
    ['leaf', undefined, false],
  ] as const) {
    assert.doesNotMatch(tagOf(r.html, id), /\bdir=/)
    assertSide(cssOf(r.html, r.css, id), rtl)
    if (sid)
      assert.match(
        cssOf(r.html, r.css, sid),
        rtl ? /linear-gradient\(to left,/ : /linear-gradient\(to right,/,
      )
  }
  const log = cssOf(r.html, r.css, 'log')
  assert.match(log, /inset-inline-start:12px/)
  assert.match(log, /margin-inline-end:auto/)
  assert.match(log, /text-align:start/)

  const border = { width: 2, color: 'brand' } as const
  const blocked: Style = {
    base: { fade: 'start' },
    focus: { outline: 'none', borderLeft: border },
  }
  const visible: Style = {
    base: { fade: 'start' },
    focus: { outline: 'none', borderRight: border },
  }
  for (const dir of ['ltr', 'rtl'] as const) {
    assert.equal(
      focusMarkProblems(blocked, 'row', { dir, link: { url: '/x' } }).length,
      1,
    )
    assert.deepEqual(
      focusMarkProblems(visible, 'row', { dir, link: { url: '/x' } }),
      [],
    )
    const out = compile(
      [
        boxOf(
          'lnk',
          'row',
          { dir, link: { url: 'https://example.org/' } },
          [text('w', 'Go')],
          { style: visible },
        ),
      ],
      {
        languages: RTL,
      },
    )
    assert.match(
      cssOf(out.html, out.css, 'lnk'),
      dir === 'ltr'
        ? /linear-gradient\(to right,/
        : /linear-gradient\(to left,/,
    )
    assert.match(
      out.css,
      dir === 'ltr'
        ? /border-right:2px solid var\(--s-brand\)/
        : /border-left:2px solid var\(--s-brand\)/,
    )
  }
})

test('list markers, select arrows and motion follow container direction overrides', () => {
  const options: FieldOption[] = [{ value: 'jan', label: 'Jan' }]
  const mk = (p: string, xPx: number): Node[] => [
    boxOf(`${p}lst`, 'list', { marker: 'disc' }, [
      boxOf(`${p}li`, 'box', undefined, [text(`${p}lw`, 'Item')]),
    ]),
    boxOf(`${p}fm`, 'form', { formId: p.toUpperCase() }, [
      boxOf(`${p}sel`, 'field', {
        name: 'name',
        label: 'Month',
        input: 'select',
        options,
      }),
      boxOf(`${p}ok`, 'button', { label: 'Go', type: 'submit' }),
    ]),
    boxOf(`${p}mv`, 'box', undefined, [text(`${p}mw`, 'Slide')], {
      motion: {
        trigger: 'load',
        steps: [
          { target: 'self', from: { xPx }, to: { xPx: 0 }, durationMs: 400 },
        ],
      },
    }),
  ]
  const r = compile(
    [boxOf('ltrbox', 'box', { dir: 'ltr' }, mk('l', 37)), ...mk('r', 41)],
    { languages: RTL },
  )
  const bundle = r.html + (r.assets ?? []).map(a => a.content).join('')
  for (const re of [
    /transform-origin:100% 50%/,
    /transform-origin:0 50%/,
    /background-position:calc\(100% - 1\.15em\) 55%/,
    /background-position:\.8em 55%/,
  ])
    assert.match(r.css, re)
  assert.ok(
    bundle.includes('37px') &&
      !bundle.includes('-37px') &&
      bundle.includes('-41px'),
  )
})

test('text and chart defaults stay unchanged on RTL pages while charts inside a dir container inherit cleanly', () => {
  const r = compile(
    [
      text('tdef', 'Plain'),
      text('tltr', 'Left', {
        props: { level: 'p', runs: [{ text: 'Left' }], dir: 'ltr' },
      }),
      chart('cdef'),
      chart('cltr', { dir: 'ltr' }),
      boxOf('wrap', 'column', { dir: 'ltr' }, [
        chart('cinh'),
        chart('covr', { dir: 'rtl' }),
      ]),
    ],
    { languages: RTL },
  )
  assert.doesNotMatch(tagOf(r.html, 'tdef'), /\bdir=/)
  assert.match(tagOf(r.html, 'tltr'), /\bdir="ltr"/)
  for (const [id, rtl, inline] of [
    ['cdef', true, undefined],
    ['cltr', false, 'ltr'],
    ['cinh', false, undefined],
    ['covr', true, 'rtl'],
  ] as const) {
    assert.equal(firstBarX(r.html, id) > 240, rtl, id)
    if (inline)
      assert.match(tagOf(r.html, id), new RegExp(`direction:${inline}`), id)
    else assert.doesNotMatch(tagOf(r.html, id), /direction:/, id)
  }
})

test('surfaces accept container props.dir, omit dir by default and keep surface.dir refusal for text', () => {
  const sreg = surfaceRegistry()
  const compileRtl = (...nodes: Node[]) => {
    const doc = surfaceDoc(...nodes)
    doc.languages = RTL
    assert.deepEqual(validateSite(doc, sreg, PROFILE), [])
    const r = compileSurface(doc, {
      registry: sreg,
      profile: PROFILE,
      links: { page: s => s, file: id => id },
    })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return { ...r, html: writeHtml(r.tree) }
  }
  const insetStyle: Style = {
    base: {
      position: 'absolute',
      inset: { start: px(16), top: px(0) },
      fade: 'start',
    },
  }

  const o = compileRtl(
    n('r', 'row', { children: [text('t', 'Jan')] }),
    n('b', 'box', { style: insetStyle }),
  )
  assert.doesNotMatch(o.html, /\bdir=/)
  assert.match(cssOf(o.html, o.css, 'b'), /\bright:16px\b/)
  assert.match(cssOf(o.html, o.css, 'b'), /linear-gradient\(to left,/)

  const out = compileRtl(
    n('r', 'row', { props: { dir: 'ltr' }, children: [text('rt', 'Jan')] }),
    n('c', 'column', { props: { dir: 'ltr' }, children: [text('ct', 'Feb')] }),
    n('g', 'grid', {
      props: { cols: 2, dir: 'ltr' },
      children: [text('gt', 'Mar')],
    }),
    n('b', 'box', {
      props: { dir: 'ltr' },
      children: [n('in', 'box', { style: insetStyle })],
    }),
    n('sib', 'box', { style: insetStyle }),
  )
  for (const id of ['r', 'c', 'g', 'b'])
    assert.match(tagOf(out.html, id), /\bdir="ltr"/, id)
  assert.doesNotMatch(tagOf(out.html, 'sib'), /\bdir=/)
  assert.match(cssOf(out.html, out.css, 'in'), /\bleft:16px\b/)
  assert.match(cssOf(out.html, out.css, 'in'), /linear-gradient\(to right,/)
  assert.match(cssOf(out.html, out.css, 'sib'), /\bright:16px\b/)
  assert.match(cssOf(out.html, out.css, 'sib'), /linear-gradient\(to left,/)

  assert.equal(
    validateSite(
      surfaceDoc(n('b', 'box', { props: { dir: 'auto' } })),
      sreg,
      PROFILE,
    )[0]?.path,
    'props.dir',
  )
  assert.equal(
    validateSite(
      surfaceDoc(
        text('t', 'Hi', {
          props: { level: 'p', runs: [{ text: 'Hi' }], dir: 'ltr' },
        }),
      ),
      sreg,
      PROFILE,
    )[0]?.rule,
    'surface.dir',
  )
})

test('catalogue keeps dir unlisted in one-line kind summaries and exposes ltr/rtl in kind details', () => {
  const rows = (
    catalogue(reg, { what: 'kinds' }) as { ok: true; rows: string[] }
  ).rows
  for (const kind of CONTAINERS) {
    const line = rows.find(r => r.startsWith(`${kind}(container): `))!
    assert.ok(line && !/\bdir\b/.test(line), `${kind}: ${line}`)
    const detailRows: { key: string; options?: string[] }[] = []
    let cursor: string | undefined
    do {
      const d = catalogue(reg, { what: 'kinds', id: kind, cursor }) as {
        ok: true
        rows: { key: string; options?: string[] }[]
        cursor?: string
      }
      detailRows.push(...d.rows)
      cursor = d.cursor
    } while (cursor)
    assert.deepEqual(
      detailRows.find(r => r.key === 'dir')?.options,
      ['ltr', 'rtl'],
      kind,
    )
  }
})

test('mixed-direction divided containers pin dividers to the parent side across responsive and state turns without changing uniform output or cache keys', () => {
  const clsOf = (html: string, id: string) =>
    /\bclass="([^"]+)"/.exec(tagOf(html, id))![1]!.split(' ')[0]!
  const divCss = (css: string, cls: string) =>
    [
      ...css.matchAll(
        new RegExp(`\\.${cls}(?::where\\([^)]*\\))?>[^{}]*\\{[^}]*\\}`, 'g'),
      ),
    ]
      .map(m => m[0])
      .join('')
  const pair = (p: string, childDir?: 'ltr' | 'rtl') => [
    boxOf(`${p}0`, 'box', undefined, [text(`${p}0t`, 'A')]),
    boxOf(`${p}1`, 'box', childDir ? { dir: childDir } : undefined, [
      text(`${p}1t`, 'B'),
    ]),
  ]
  const turnStyle: Style = {
    base: { direction: 'column' },
    tablet: { direction: 'row' },
    phone: { direction: 'column' },
    when: [{ state: 'wide', is: 'on', decl: { direction: 'row' } }],
  }
  const r = compile(
    [
      boxOf(
        'host',
        'column',
        undefined,
        [
          // Uniform divided LTR row & grid keep logical border-inline-start-width
          boxOf('ulrow', 'row', { dir: 'ltr', divide: true }, pair('ulr')),
          boxOf(
            'ulgrd',
            'grid',
            { cols: 2, tabletCols: 3, phoneCols: 1, dir: 'ltr', divide: true },
            pair('ulg'),
          ),
          // Mixed LTR parent + RTL child pins dividers to border-left-width
          boxOf(
            'mlrow',
            'row',
            { dir: 'ltr', divide: true },
            pair('mlr', 'rtl'),
          ),
          boxOf(
            'mlgrd',
            'grid',
            { cols: 2, tabletCols: 3, phoneCols: 1, dir: 'ltr', divide: true },
            pair('mlg', 'rtl'),
          ),
          boxOf(
            'mlcol',
            'column',
            { dir: 'ltr', divide: true },
            pair('mlc', 'rtl'),
            { style: turnStyle },
          ),
          // Mixed RTL parent (page RTL) + LTR child pins dividers to border-right-width
          boxOf('mrrow', 'row', { divide: true }, pair('mrr', 'ltr')),
          boxOf(
            'mrgrd',
            'grid',
            { cols: 2, tabletCols: 3, phoneCols: 1, divide: true },
            pair('mrg', 'ltr'),
          ),
          boxOf('mrcol', 'column', { divide: true }, pair('mrc', 'ltr'), {
            style: turnStyle,
          }),
        ],
        { state: [{ name: 'wide', values: 'on-off', initial: 'off' }] },
      ),
    ],
    { languages: RTL },
  )

  // Uniform and mixed twins on the same page never share a CSS class
  const ulr = clsOf(r.html, 'ulrow')
  const mlr = clsOf(r.html, 'mlrow')
  const mrr = clsOf(r.html, 'mrrow')
  assert.notEqual(ulr, mlr)
  assert.notEqual(mlr, mrr)
  assert.notEqual(clsOf(r.html, 'ulgrd'), clsOf(r.html, 'mlgrd'))
  assert.notEqual(clsOf(r.html, 'mlgrd'), clsOf(r.html, 'mrgrd'))

  // Uniform containers keep byte-identical border-inline-start-width
  for (const id of ['ulrow', 'ulgrd']) {
    const s = divCss(r.css, clsOf(r.html, id))
    assert.match(s, /border-inline-start-width:1px/, id)
    assert.doesNotMatch(s, /border-(left|right)-width:1px/, id)
  }

  // Mixed LTR -> border-left-width; mixed RTL -> border-right-width (including responsive + state turns)
  for (const [ids, side] of [
    [['mlrow', 'mlgrd', 'mlcol'], 'left'],
    [['mrrow', 'mrgrd', 'mrcol'], 'right'],
  ] as const)
    for (const id of ids) {
      const s = divCss(r.css, clsOf(r.html, id))
      assert.match(s, new RegExp(`border-${side}-width:1px`), id)
      assert.doesNotMatch(s, /border-inline-start-width/, id)
    }
  // Responsive tablet/grid and state turns use the pinned side too
  const turn = (cls: string, side: 'left' | 'right') =>
    `@media (max-width:1024px){.${cls}>:not([data-cm-m])+:not([data-cm-m]){border-width:0}.${cls}>:not([data-cm-m])+:not([data-cm-m]){border-${side}-width:1px}}`
  const gridTurn = (cls: string, side: 'left' | 'right') =>
    `@media (max-width:1024px){.${cls}>:not([data-cm-m])+:not([data-cm-m]){border-width:0}.${cls}>:nth-child(n+4 of :not([data-cm-m])){border-top-width:1px}.${cls}>:not(:nth-child(3n+1 of :not([data-cm-m]))){border-${side}-width:1px}}`
  const whenTurn = (cls: string, side: 'left' | 'right') =>
    `.${cls}:where([data-s-wide="on"])>:not([data-cm-m])+:not([data-cm-m]){border-${side}-width:1px}`
  for (const [colId, gridId, side] of [
    ['mlcol', 'mlgrd', 'left'],
    ['mrcol', 'mrgrd', 'right'],
  ] as const) {
    const c = clsOf(r.html, colId)
    assert.ok(r.css.includes(turn(c, side)), `${colId} tablet`)
    assert.ok(r.css.includes(whenTurn(c, side)), `${colId} when`)
    assert.ok(
      r.css.includes(gridTurn(clsOf(r.html, gridId), side)),
      `${gridId} tablet`,
    )
  }

  // Omission preservation: legacy text dir ("auto" | "rtl") and chart geometry.dir without any container props.dir keep border-inline-start-width and share the uniform divide class
  const legacy = compile([
    boxOf('lplain', 'row', { divide: true }, [
      text('lp0', 'A'),
      text('lp1', 'B'),
    ]),
    boxOf('lauto', 'row', { divide: true }, [
      text('la0', 'A'),
      text('la1', 'B', {
        props: { level: 'p', runs: [{ text: 'B' }], dir: 'auto' },
      }),
    ]),
    boxOf('lrtl', 'row', { divide: true }, [
      text('lr0', 'A'),
      text('lr1', 'B', {
        props: { level: 'p', runs: [{ text: 'B' }], dir: 'rtl' },
      }),
    ]),
    boxOf('lchart', 'row', { divide: true }, [
      text('lc0', 'A'),
      chart('lc1', { dir: 'rtl' }),
    ]),
  ])
  const plainCls = clsOf(legacy.html, 'lplain')
  for (const id of ['lplain', 'lauto', 'lrtl', 'lchart']) {
    const c = clsOf(legacy.html, id)
    assert.equal(c, plainCls, id)
    const s = divCss(legacy.css, c)
    assert.match(s, /border-inline-start-width:1px/, id)
    assert.doesNotMatch(s, /border-(left|right)-width:1px/, id)
  }
})

test('forms inside directed containers clip .s-trap in place without altering omitted or form-free output', () => {
  const form = (id: string) =>
    boxOf(id, 'form', { formId: id }, [
      boxOf(`${id}n`, 'field', { name: 'name', label: 'Name' }),
      boxOf(`${id}ok`, 'button', { label: 'Send', type: 'submit' }),
    ])

  // Undirected pages with forms keep legacy .s-trap untouched
  for (const rtl of [false, true]) {
    const r = compile([form('f')], rtl ? { languages: RTL } : {}, 'live')
    assert.ok(!r.css.includes(DIRECTED_TRAP_CSS))
    assert.ok(r.css.includes(rtl ? 'right:-9999px' : 'left:-9999px'))
  }
  // Form-free page with directed container and page with form outside directed container emit no directed trap rule
  assert.ok(
    !compile(
      [boxOf('d', 'box', { dir: 'rtl' }, [text('t', 'Hi')])],
      {},
      'live',
    ).css.includes('.s-trap'),
  )
  assert.ok(
    !compile(
      [boxOf('d', 'box', { dir: 'rtl' }, [text('t', 'Hi')]), form('f')],
      {},
      'live',
    ).css.includes(DIRECTED_TRAP_CSS),
  )

  // Form inside a directed container emits the scoped clip rule on both LTR and RTL pages and in compileSubtree
  for (const [rtl, dir] of [
    [false, 'rtl'],
    [true, 'ltr'],
  ] as const) {
    const doc = siteWith(
      [boxOf('d', 'box', { dir }, [form('f')])],
      rtl ? { languages: RTL } : {},
    )
    const r = compilePage(doc, 'home', { registry: reg, mode: 'live' })
    assert.ok(r.ok)
    assert.ok(r.css.includes(DIRECTED_TRAP_CSS))
    assert.match(
      r.html,
      /<label class="s-trap" aria-hidden="true" inert>[^<]*<input name="website" tabindex="-1" autocomplete="off"><\/label>/,
    )
    const sub = compileSubtree(doc, 'home', 'd', { registry: reg })
    assert.ok(sub.ok && sub.pageCss.includes(DIRECTED_TRAP_CSS))
  }
})
