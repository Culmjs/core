import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compilePage,
  compileSurface,
  validateSite,
  type Language,
  type Node,
  type ShapeGeometry,
  type SiteDocument,
  type Style,
} from '../../src/index.ts'
import { toElements } from '../../src/compile/elements.ts'
import type { ElementCtx } from '../../src/compile/elementsBase.ts'
import { writeHtml } from '../../src/compile/html.ts'
import { SITE_PARTS } from '../../src/compile/siteParts.ts'
import { catalogue } from '../../src/ops/catalogue.ts'
import { focusMarkProblems } from '../../src/validate/focusMark.ts'
import { node, ruleBodies, sampleRegistry, siteWith, text } from '../kit.ts'
import { PROFILE, n, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'

const reg = sampleRegistry()
const RTL: Language[] = [{ code: 'fa', dir: 'rtl' }]
const CONTAINERS = ['row', 'column', 'grid', 'box'] as const
const px = (v: number) => ({ n: v, unit: 'px' }) as const

const boxOf = (
  id: string,
  kind: Node['kind'],
  props?: Node['props'],
  children: Node[] = [],
  more: Partial<Node> = {},
): Node => ({
  ...node(id, kind, children),
  ...(props ? { props } : {}),
  ...more,
})

const styled = (w: Node, style: Style): Node => ({ ...w, style })

const compile = (
  nodes: Node[],
  more: Partial<SiteDocument> = {},
  mode: 'live' | 'measure' = 'measure',
  data?: Parameters<typeof compilePage>[2]['data'],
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

const tagOf = (html: string, id: string): string => {
  const m = new RegExp(`<([a-z0-9]+)[^>]*\\bdata-id="${id}"[^>]*>`).exec(html)
  assert.ok(m, `missing element for data-id="${id}"`)
  return m[0]
}

const classOf = (html: string, id: string): string => {
  const m = /\bclass="([^"]+)"/.exec(tagOf(html, id))
  assert.ok(m, `missing class on data-id="${id}"`)
  return m[1]!.split(' ')[0]!
}

const cssOf = (html: string, css: string, id: string): string =>
  ruleBodies(css, `.${classOf(html, id)}`).join(';')

const chart = (
  id: string,
  g: Partial<Extract<ShapeGeometry, { type: 'chart' }>> = {},
): Node => ({
  ...node(id, 'shape'),
  props: {
    label: `Chart ${id}`,
    geometry: {
      type: 'chart',
      chart: 'bar',
      labels: ['Jan', 'Feb', 'Mar'],
      series: [{ name: 'Sales', values: [10, 20, 30] }],
      ...g,
    },
  },
})

const firstBarX = (html: string, id: string): number => {
  const start = html.indexOf(`data-id="${id}"`)
  assert.ok(start >= 0, `missing chart ${id}`)
  const end = html.indexOf('</svg>', start)
  const svg = html.slice(start, end)
  const m = /<rect x="([\d.]+)"[^>]*rx="4"/.exec(svg)
  assert.ok(m, `missing bar rect in chart ${id}`)
  return Number(m[1])
}

test('row, column, grid and box accept props.dir ltr or rtl and reject other values', () => {
  for (const kind of CONTAINERS) {
    for (const dir of ['ltr', 'rtl']) {
      const doc = siteWith(
        [boxOf('c', kind, { dir }, [text('m1', 'Jan')])],
        { languages: RTL },
      )
      assert.deepEqual(validateSite(doc, reg), [], `${kind} ${dir}`)
    }
    for (const bad of ['auto', 'up', '', 1, true]) {
      const problems = validateSite(
        siteWith([boxOf('c', kind, { dir: bad }, [text('m1', 'Jan')])]),
        reg,
      )
      assert.equal(problems.length, 1, `${kind} ${String(bad)}`)
      assert.equal(problems[0]!.path, 'props.dir', `${kind} ${String(bad)}`)
    }
  }
})

test('other containers reject props.dir while text and field keep their existing rules', () => {
  const unsupported: [Node['kind'], Node[]][] = [
    ['free', []],
    ['list', [boxOf('li', 'box', undefined, [text('lt', 'A')])]],
    [
      'table',
      [boxOf('tr', 'table-row', undefined, [boxOf('td', 'table-cell')])],
    ],
    [
      'form',
      [
        {
          ...node('fi', 'field'),
          props: { name: 'name', label: 'Name' },
        },
        { ...node('ok', 'button'), props: { label: 'Send' } },
      ],
    ],
    ['details', [text('dt', 'Body')]],
  ]
  for (const [kind, children] of unsupported) {
    const props =
      kind === 'form'
        ? { formId: 'F', dir: 'ltr' }
        : kind === 'details'
          ? { summary: 'S', dir: 'ltr' }
          : { dir: 'ltr' }
    const problems = validateSite(
      siteWith([boxOf('u', kind, props, children)]),
      reg,
    )
    assert.ok(
      problems.some(p => p.path === 'props.dir'),
      `${kind}: ${JSON.stringify(problems)}`,
    )
  }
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
      `text ${dir}`,
    )
  assert.deepEqual(
    validateSite(
      siteWith([
        boxOf('fm', 'form', { formId: 'F' }, [
          {
            ...node('f', 'field'),
            props: { name: 'email', label: 'Email', input: 'email', dir: 'ltr' },
          },
          { ...node('ok', 'button'), props: { label: 'Send' } },
        ]),
      ]),
      reg,
    ),
    [],
  )
})

test('omitting props.dir keeps compiled HTML and CSS byte-for-byte identical on LTR and RTL pages', () => {
  const tree = (): Node[] => [
    boxOf('r', 'row', undefined, [text('r1', 'Jan'), text('r2', 'Feb')]),
    boxOf('c', 'column', undefined, [text('c1', 'Jan')]),
    boxOf('g', 'grid', { cols: 2 }, [text('g1', 'Jan'), text('g2', 'Feb')]),
    boxOf('b', 'box', undefined, [text('b1', 'Jan')]),
  ]
  for (const languages of [undefined, RTL]) {
    const a = compile(tree(), languages ? { languages } : {}, 'live')
    const b = compile(tree(), languages ? { languages } : {}, 'live')
    assert.equal(a.html, b.html)
    assert.equal(a.css, b.css)
    const body = a.html.slice(a.html.indexOf('<main>'))
    assert.doesNotMatch(body, /\bdir=/)
  }
})

test('each of row, column, grid and box writes dir only when set, across tag variants and fail-closed on invalid input', () => {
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
        { repeat: { source: 'projects' } },
      ),
    ],
    { languages: RTL },
    'measure',
    { rows: { projects: [{ title: 'Jan' }, { title: 'Feb' }] } },
  )
  assert.match(tagOf(r.html, 'r1'), /^<div [^>]*dir="ltr"/)
  assert.doesNotMatch(tagOf(r.html, 'r2'), /\bdir=/)
  assert.match(tagOf(r.html, 'c1'), /^<section [^>]*dir="ltr"/)
  assert.match(tagOf(r.html, 'g1'), /^<div [^>]*dir="ltr"/)
  assert.match(tagOf(r.html, 'b1'), /^<div [^>]*dir="rtl"/)
  assert.match(tagOf(r.html, 'lnk'), /^<a [^>]*dir="ltr"/)
  assert.match(tagOf(r.html, 'item'), /^<li [^>]*dir="ltr"/)
  assert.match(tagOf(r.html, 'rep'), /^<ul [^>]*dir="ltr"/)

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
  ])
    assert.doesNotMatch(writeHtml(toElements(w, ctx)!), /\bdir=/)
})

test('nested container direction inheritance and overrides govern logical-to-physical CSS and mirroring', () => {
  const sampleStyle = (): Style => ({
    base: {
      position: 'absolute',
      inset: { start: px(20), top: px(0) },
      padding: [4, 24, 4, 8],
      borderLeft: { width: 2, color: 'brand' },
      fade: 'start',
      move: { x: px(12), y: px(0) },
    },
  })
  const scrollerStyle = (): Style => ({
    base: { overflow: 'scroll-x', edgeFade: true },
  })
  const r = compile(
    [
      // RTL sibling (inherits page RTL)
      styled(boxOf('sib', 'box'), sampleStyle()),
      styled(boxOf('sibs', 'row'), scrollerStyle()),
      // LTR override on RTL page
      boxOf('out', 'box', { dir: 'ltr' }, [
        // inherits LTR from out
        styled(boxOf('in', 'box'), sampleStyle()),
        styled(boxOf('ins', 'row'), scrollerStyle()),
        // logical CSS properties stay logical
        styled(
          boxOf('log', 'box', undefined, [], {
            placement: { mode: 'front', from: 'start', x: 12, y: 0 },
          }),
          { base: { place: 'start', textAlign: 'start' } },
        ),
        // nested RTL override inside LTR
        boxOf('back', 'column', { dir: 'rtl' }, [
          styled(boxOf('deep', 'box'), sampleStyle()),
          styled(boxOf('deeps', 'row'), scrollerStyle()),
          // deeper LTR override inside nested RTL
          boxOf('again', 'grid', { cols: 2, dir: 'ltr' }, [
            styled(boxOf('leaf', 'box'), sampleStyle()),
          ]),
        ]),
      ]),
    ],
    { languages: RTL },
  )

  // RTL sibling keeps RTL physical sides and mirroring
  const sib = cssOf(r.html, r.css, 'sib')
  assert.match(sib, /\bright:20px\b/)
  assert.doesNotMatch(sib, /\bleft:20px\b/)
  assert.match(sib, /padding:4px 8px 4px 24px/)
  assert.match(sib, /border-right:2px solid var\(--s-brand\)/)
  assert.match(sib, /linear-gradient\(to left,/)
  assert.match(sib, /translate\(-12px,0px\)/)
  assert.match(cssOf(r.html, r.css, 'sibs'), /linear-gradient\(to left,/)

  // Inherited LTR child resolves start/end and mirroring as LTR
  const inside = cssOf(r.html, r.css, 'in')
  assert.doesNotMatch(tagOf(r.html, 'in'), /\bdir=/)
  assert.match(inside, /\bleft:20px\b/)
  assert.doesNotMatch(inside, /\bright:20px\b/)
  assert.match(inside, /padding:4px 24px 4px 8px/)
  assert.match(inside, /border-left:2px solid var\(--s-brand\)/)
  assert.match(inside, /linear-gradient\(to right,/)
  assert.match(inside, /translate\(12px,0px\)/)
  assert.match(cssOf(r.html, r.css, 'ins'), /linear-gradient\(to right,/)

  // Native logical CSS properties stay logical
  const log = cssOf(r.html, r.css, 'log')
  assert.match(log, /inset-inline-start:12px/)
  assert.match(log, /margin-inline-end:auto/)
  assert.match(log, /text-align:start/)

  // Nested RTL override restores RTL physical sides and mirroring
  const deep = cssOf(r.html, r.css, 'deep')
  assert.doesNotMatch(tagOf(r.html, 'deep'), /\bdir=/)
  assert.match(deep, /\bright:20px\b/)
  assert.match(deep, /border-right:2px solid var\(--s-brand\)/)
  assert.match(deep, /linear-gradient\(to left,/)
  assert.match(deep, /translate\(-12px,0px\)/)
  assert.match(cssOf(r.html, r.css, 'deeps'), /linear-gradient\(to left,/)

  // Deeper LTR override switches back to LTR
  const leaf = cssOf(r.html, r.css, 'leaf')
  assert.match(leaf, /\bleft:20px\b/)
  assert.match(leaf, /border-left:2px solid var\(--s-brand\)/)
  assert.match(leaf, /linear-gradient\(to right,/)
})

test('focus-mark validation stays consistent with compiled border and fade sides under container dir', () => {
  const border = { width: 2, color: 'brand' } as const
  for (const dir of ['ltr', 'rtl'] as const) {
    const blocked: Style = {
      base: { fade: 'start' },
      focus: { outline: 'none', borderLeft: border },
    }
    const visible: Style = {
      base: { fade: 'start' },
      focus: { outline: 'none', borderRight: border },
    }
    assert.equal(
      focusMarkProblems(blocked, 'row', { dir, link: { url: '/x' } }).length,
      1,
      `${dir} blocked`,
    )
    assert.deepEqual(
      focusMarkProblems(visible, 'row', { dir, link: { url: '/x' } }),
      [],
      `${dir} visible`,
    )
    const r = compile(
      [
        styled(
          boxOf('lnk', 'row', { dir, link: { url: 'https://example.org/' } }, [
            text('w', 'Go'),
          ]),
          visible,
        ),
      ],
      { languages: RTL },
    )
    const body = cssOf(r.html, r.css, 'lnk')
    // borderRight stays on the opposite physical edge from fade:start in both directions
    if (dir === 'ltr') {
      assert.match(body, /linear-gradient\(to right,/)
      assert.match(r.css, /border-right:2px solid var\(--s-brand\)/)
    } else {
      assert.match(body, /linear-gradient\(to left,/)
      assert.match(r.css, /border-left:2px solid var\(--s-brand\)/)
    }
  }
})

test('list markers, select arrows and motion follow container direction overrides', () => {
  const r = compile(
    [
      boxOf('ltrbox', 'box', { dir: 'ltr' }, [
        boxOf('lst', 'list', { marker: 'disc' }, [
          boxOf('li', 'box', undefined, [text('lw', 'Item')]),
        ]),
        boxOf('fm', 'form', { formId: 'F' }, [
          {
            ...node('sel', 'field'),
            props: {
              name: 'name',
              label: 'Month',
              input: 'select',
              options: [{ value: 'jan', label: 'Jan' }],
            },
          },
          { ...node('ok', 'button'), props: { label: 'Go', type: 'submit' } },
        ]),
        boxOf('mv', 'box', undefined, [text('mw', 'Slide')], {
          motion: {
            trigger: 'load',
            steps: [
              {
                target: 'self',
                from: { xPx: 37 },
                to: { xPx: 0 },
                durationMs: 400,
              },
            ],
          },
        }),
      ]),
      boxOf('rtllst', 'list', { marker: 'disc' }, [
        boxOf('rtlli', 'box', undefined, [text('rtlw', 'Item')]),
      ]),
      boxOf('rtlfm', 'form', { formId: 'G' }, [
        {
          ...node('rtlsel', 'field'),
          props: {
            name: 'name',
            label: 'Month',
            input: 'select',
            options: [{ value: 'jan', label: 'Jan' }],
          },
        },
        { ...node('rtlok', 'button'), props: { label: 'Go', type: 'submit' } },
      ]),
      boxOf('rtlmv', 'box', undefined, [text('rw', 'Slide')], {
        motion: {
          trigger: 'load',
          steps: [
            {
              target: 'self',
              from: { xPx: 41 },
              to: { xPx: 0 },
              durationMs: 400,
            },
          ],
        },
      }),
    ],
    { languages: RTL },
  )
  const bundle = r.html + (r.assets ?? []).map(a => a.content).join('')
  assert.match(r.css, /transform-origin:100% 50%/)
  assert.match(r.css, /transform-origin:0 50%/)
  assert.match(r.css, /background-position:calc\(100% - 1\.15em\) 55%/)
  assert.match(r.css, /background-position:\.8em 55%/)
  assert.ok(bundle.includes('37px') && !bundle.includes('-37px'))
  assert.ok(bundle.includes('-41px'))
})

test('text and chart defaults are unchanged on RTL pages while charts inside a dir container inherit cleanly', () => {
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
  // page-level chart defaults stay RTL; explicit dir:ltr stays LTR with inline direction
  assert.ok(firstBarX(r.html, 'cdef') > 240)
  assert.doesNotMatch(tagOf(r.html, 'cdef'), /direction:/)
  assert.ok(firstBarX(r.html, 'cltr') < 240)
  assert.match(tagOf(r.html, 'cltr'), /direction:ltr/)
  // chart inside dir="ltr" container inherits LTR; explicit geometry.dir:rtl overrides back
  assert.ok(firstBarX(r.html, 'cinh') < 240)
  assert.doesNotMatch(tagOf(r.html, 'cinh'), /direction:/)
  assert.ok(firstBarX(r.html, 'covr') > 240)
  assert.match(tagOf(r.html, 'covr'), /direction:rtl/)
})

test('surfaces validate and compile container props.dir while keeping surface.dir refusal for text', () => {
  const sreg = surfaceRegistry()
  const compileSurf = (doc: SiteDocument) => {
    const r = compileSurface(doc, {
      registry: sreg,
      profile: PROFILE,
      links: { page: s => s, file: id => id },
    })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return r
  }

  // Omission identity on RTL surface
  const plain = () => {
    const doc = surfaceDoc(
      n('r', 'row', { children: [text('t', 'Jan')] }),
      n('g', 'grid', { props: { cols: 2 }, children: [text('t2', 'Feb')] }),
    )
    doc.languages = RTL
    return doc
  }
  const p1 = compileSurf(plain())
  const p2 = compileSurf(plain())
  assert.equal(writeHtml(p1.tree), writeHtml(p2.tree))
  assert.equal(p1.css, p2.css)
  assert.doesNotMatch(writeHtml(p1.tree), /\bdir=/)

  // Explicit dir on all four containers works on an RTL surface
  const doc = surfaceDoc(
    n('r', 'row', { props: { dir: 'ltr' }, children: [text('rt', 'Jan')] }),
    n('c', 'column', { props: { dir: 'ltr' }, children: [text('ct', 'Feb')] }),
    n('g', 'grid', {
      props: { cols: 2, dir: 'ltr' },
      children: [text('gt', 'Mar')],
    }),
    n('b', 'box', {
      props: { dir: 'ltr' },
      children: [
        n('in', 'box', {
          style: {
            base: {
              position: 'absolute',
              inset: { start: px(16), top: px(0) },
              fade: 'start',
            },
          },
        }),
      ],
    }),
    n('sib', 'box', {
      style: {
        base: {
          position: 'absolute',
          inset: { start: px(16), top: px(0) },
          fade: 'start',
        },
      },
    }),
  )
  doc.languages = RTL
  assert.deepEqual(validateSite(doc, sreg, PROFILE), [])
  const out = compileSurf(doc)
  const html = writeHtml(out.tree)
  for (const id of ['r', 'c', 'g', 'b'])
    assert.match(tagOf(html, id), /\bdir="ltr"/, id)
  assert.doesNotMatch(tagOf(html, 'sib'), /\bdir=/)
  assert.match(cssOf(html, out.css, 'in'), /\bleft:16px\b/)
  assert.match(cssOf(html, out.css, 'in'), /linear-gradient\(to right,/)
  assert.match(cssOf(html, out.css, 'sib'), /\bright:16px\b/)
  assert.match(cssOf(html, out.css, 'sib'), /linear-gradient\(to left,/)

  // Invalid container dir refused; text dir still refused under surface.dir
  const badContainer = surfaceDoc(n('b', 'box', { props: { dir: 'auto' } }))
  assert.equal(
    validateSite(badContainer, sreg, PROFILE)[0]?.path,
    'props.dir',
  )
  const badText = surfaceDoc(
    text('t', 'Hi', {
      props: { level: 'p', runs: [{ text: 'Hi' }], dir: 'ltr' },
    }),
  )
  assert.equal(validateSite(badText, sreg, PROFILE)[0]?.rule, 'surface.dir')
})

test('catalogue keeps dir unlisted in one-line kind summaries and exposes ltr/rtl in kind details', () => {
  const list = catalogue(reg, { what: 'kinds' })
  assert.equal(list.ok, true)
  const rows = (list as { ok: true; rows: string[] }).rows
  for (const kind of CONTAINERS) {
    const line = rows.find(r => r.startsWith(`${kind}(container): `))!
    assert.ok(line, kind)
    assert.ok(!/\bdir\b/.test(line), `${kind}: ${line}`)
    const detailRows: { key: string; options?: string[] }[] = []
    let cursor: string | undefined
    do {
      const detail = catalogue(reg, { what: 'kinds', id: kind, cursor })
      assert.equal(detail.ok, true)
      const ok = detail as {
        ok: true
        rows: { key: string; options?: string[] }[]
        cursor?: string
      }
      detailRows.push(...ok.rows)
      cursor = ok.cursor
    } while (cursor)
    const entry = detailRows.find(r => r.key === 'dir')
    assert.deepEqual(entry?.options, ['ltr', 'rtl'], kind)
  }
})
