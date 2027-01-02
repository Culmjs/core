import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, validateSite, type Node } from '../../src/index.ts'
import { checkStyle, declCss } from '../../src/style/decl.ts'
import { defaultSiteStyles } from '../../src/style/siteStyles.ts'
import { unseenValues } from '../../src/validate/sentValues.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'

const reg = sampleRegistry()
const ctx = { fileUrl: () => '/f', fontFamily: () => 'sans-serif' }
const px = (n: number) => ({ n, unit: 'px' }) as const
const FILE = 'quarterly_budget_reconciliation_2026_final_approved.pdf'
const PRINT = /@media print\{(\.c[\s\S]*?\})\}/g
const paper = (s: string) => [...s.matchAll(PRINT)].map(m => m[1]).join('')
const tr = (id: string, style: object, props: object = {}): Node =>
  text(id, FILE, {
    props: { level: 'p', runs: [{ text: FILE }], ...props },
    style: style as never,
  })

test('truncate emits ellipsis CSS, preserves explicit widths, undoes on later layers and is text-only', () => {
  assert.equal(
    declCss({ truncate: true }, ctx),
    'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;max-width:100%',
  )
  assert.equal(
    declCss({ truncate: true, minWidth: px(80), maxWidth: px(180) }, ctx),
    'min-width:80px;max-width:180px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis',
  )
  // the one line wins over what sets `text-wrap`
  for (const more of [{ balance: true }, { hyphens: 'auto' }] as const)
    assert.match(
      declCss({ truncate: true, ...more }, ctx),
      /text-wrap:.*;white-space:nowrap/,
    )
  assert.equal(declCss({ truncate: false }, ctx), '')
  assert.equal(
    declCss({ truncate: false }, ctx, true),
    'white-space:normal;overflow:visible;text-overflow:clip',
  )
  assert.match(
    checkStyle('box', { base: { truncate: true } }).problems.join(),
    /does not apply to box/,
  )
  assert.match(
    checkStyle('text', { base: { truncate: 'yes' } }).problems.join(),
    /truncate/,
  )
})

test('compilePage keeps DOM text, shrinks flex/grid, supports span, preserves default/clampLines and print', () => {
  const row = node('r', 'row', [tr('t1', { base: { truncate: true } })])
  const grid = {
    ...node('g', 'grid', [
      node('c', 'column', [tr('t2', { base: { truncate: true } })]),
    ]),
    props: { cols: 2 },
  } as Node
  const sp = tr('t3', { base: { truncate: true } }, { level: 'span' })
  const cl = text('cl', 'one two three', { style: { base: { clampLines: 2 } } })
  const out = compilePage(
    siteWith([row, grid, sp, cl], { centreMaxWidth: true, print: true }),
    'home',
    { registry: reg, mode: 'live' },
  )
  assert.ok(out.ok, JSON.stringify(!out.ok && out.problems))
  assert.equal(out.html.split(FILE).length - 1, 3)
  assert.match(
    out.css,
    /white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;max-width:100%/,
  )
  assert.match(out.css, /display:inline-block;vertical-align:bottom/)
  assert.match(out.css, /grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/)
  assert.match(out.css, /-webkit-line-clamp:2/)
  assert.match(
    paper(out.css),
    /white-space:normal!important;overflow:visible!important;text-overflow:clip!important/,
  )
  const kept = compilePage(
    siteWith(
      [tr('k', { base: { truncate: true }, print: { truncate: true } })],
      { centreMaxWidth: true, print: true },
    ),
    'home',
    { registry: reg, mode: 'live' },
  )
  assert.ok(kept.ok)
  assert.match(paper(kept.css), /text-overflow:ellipsis/)
  assert.doesNotMatch(
    kept.css,
    /white-space:normal!important|min-width:min-content/,
  )
  const plain = compilePage(siteWith([text('p', 'Plain')]), 'home', {
    registry: reg,
    mode: 'live',
  })
  assert.ok(plain.ok)
  assert.doesNotMatch(plain.css, /text-overflow:ellipsis|-webkit-line-clamp/)
})

test('a later layer or entry keeps the line, the limits and the choices beside truncate', () => {
  const queried = (n: Node): Node => ({
    ...node('q', 'box', [n]),
    style: { base: { queryWidth: true } },
  })
  const css = (style: object) => {
    const doc = siteWith([queried(tr('t', style))], {
      centreMaxWidth: true,
      print: true,
    })
    assert.deepEqual(validateSite(doc, reg), [])
    const out = compilePage(doc, 'home', { registry: reg, mode: 'live' })
    assert.ok(out.ok, JSON.stringify(!out.ok && out.problems))
    return out.css
  }
  const on = { base: { truncate: true } } as const
  // on whichever layer or entry each is, how lines break never says that they do
  for (const more of [{ balance: true }, { hyphens: 'auto' }] as const)
    for (const style of [
      { base: { truncate: true, ...more } },
      { ...on, phone: more },
      { ...on, atWidth: [{ min: 300, decl: more }] },
      { base: {}, atWidth: [{ min: 300, decl: on.base }], phone: more },
    ]) {
      const s = css(style)
      assert.match(s, /text-wrap-style:(balance|pretty)/)
      assert.doesNotMatch(s, /text-wrap:/)
    }
  // `truncate` reads the limits the others set
  for (const style of [
    { base: { maxWidth: px(180) }, phone: on.base },
    {
      base: {},
      atWidth: [
        { min: 500, decl: { maxWidth: px(180) } },
        { min: 300, decl: on.base },
      ],
    },
  ]) {
    const s = css(style)
    assert.match(s, /max-width:180px;--s-tx:180px/)
    assert.match(s, /min-width:0;max-width:var\(--s-tx,100%\)/)
  }
  // turned off beside a choice of its own, or over one it inherits
  for (const s of [
    { ...on, phone: { truncate: false, nowrap: true } },
    { base: { truncate: true, nowrap: true }, phone: { truncate: false } },
  ] as const)
    assert.match(
      css(s),
      /white-space:nowrap;overflow:visible;text-overflow:clip/,
    )
  assert.doesNotMatch(
    css({ ...on, phone: { truncate: false, overflow: 'scroll-x' } }),
    /overflow:visible;text-overflow:clip/,
  )
  // a later `overflowWrap` does not widen the line to its words
  assert.doesNotMatch(
    css({ ...on, phone: { overflowWrap: 'normal' } }),
    /min-width:min-content/,
  )
  // what the print layer sets is not reset
  assert.doesNotMatch(
    css({ ...on, print: { nowrap: true } }),
    /white-space:normal!important/,
  )
  assert.match(
    css({ ...on, print: { overflow: 'clip' } }),
    /overflow:clip;white-space:normal!important;text-overflow:clip!important/,
  )
})

test('validateSite refuses conflicts and sentValues rejects truncated text as visible consent', () => {
  const errs = (n: Node) =>
    validateSite(siteWith([n]), reg).map(p => `${p.path}: ${p.message}`)
  for (const [n, re] of [
    [
      tr('t', { base: { truncate: true, fitWidth: true } }),
      /^style\.base\.truncate: .*fitWidth/,
    ],
    [
      tr('t', { base: { fitWidth: true }, phone: { truncate: true } }),
      /^style\.phone\.truncate: .*fitWidth/,
    ],
    [
      tr('t', { base: { truncate: true, clampLines: 2 } }),
      /^style\.base\.truncate: .*clampLines/,
    ],
    [
      tr('t', { base: { truncate: true, dropCap: { lines: 3 } } }),
      /^style\.base\.dropCap: .*truncate/,
    ],
    [
      tr('t', { base: { truncate: true } }, { level: 'code' }),
      /^style\.base\.truncate: .*level "code"/,
    ],
  ] as const)
    assert.match(errs(n).join('\n'), re)
  assert.deepEqual(
    errs(tr('t', { base: { fitWidth: true, truncate: false } })),
    [],
  )
  const consent = (style?: object) => {
    const v = text('v', '', {
      props: {
        level: 'p',
        runs: [{ text: '', bind: { from: 'value', field: 'code' } }],
      },
      ...(style ? { style: style as never } : {}),
    })
    const doc = siteWith([
      {
        ...node('f', 'form', [
          v,
          { ...node('b', 'button'), props: { label: 'Send', type: 'submit' } },
        ]),
        tool: { name: 'send', description: 'Send.', confirm: 'visitor' },
        live: {
          source: 'api',
          load: 'submit',
          send: { code: { value: 'code' } },
        },
      } as Node,
    ])
    return unseenValues(doc, reg, defaultSiteStyles(doc.look)).length > 0
  }
  assert.deepEqual(
    [
      consent(),
      consent({ base: { truncate: false } }),
      consent({ base: { truncate: true } }),
      consent({ phone: { truncate: true } }),
    ],
    [false, false, true, true],
  )
})
