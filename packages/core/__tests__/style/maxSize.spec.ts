import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { compileStyles } from '../../src/compile/styles.ts'
import type { Look, Node } from '../../src/document/index.ts'
import { checkStyle, EASES, hint } from '../../src/style/decl.ts'
import { DECL_SCHEMAS } from '../../src/style/index.ts'
import { validateSite } from '../../src/validate/index.ts'
import { sampleRegistry } from '../kit.ts'
import { comp, master, txt, using, withComps } from '../validate/helpers.ts'
import { node } from '../kit.ts'
import { n, PROFILE, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'

const look = {
  id: 'l',
  name: 'L',
  family: 'Minimal',
  brand: '#2244aa',
  ink: '#111111',
  bg: '#ffffff',
  headingFont: 'cat:source-serif-4',
  bodyFont: 'cat:inter',
  corners: 6,
  dark: 'auto',
} as Look
const rules = (centre: boolean, ...children: Node[]) =>
  compileStyles(
    { id: 'root', kind: 'free', name: 'P', slot: {}, children } as Node,
    {
      look,
      mode: 'live',
      centre,
      style: { fileUrl: () => undefined, fontFamily: () => 'x' },
    },
  ).rules
const check = (k: string, v: unknown, layer = 'base') =>
  checkStyle('box', { [layer]: { [k]: v } }).problems

test('a maximum takes fillLess (a whole px, 0 to 2000) and none; the other four size decls refuse both', () => {
  for (const k of ['maxWidth', 'maxHeight']) {
    for (const ok of [
      { fillLess: 0 },
      { fillLess: 32 },
      { fillLess: 2000 },
      'none',
      'fill',
      { n: 5, unit: 'vh' },
    ])
      assert.deepEqual(check(k, ok), [], `${k} ${JSON.stringify(ok)}`)
    for (const bad of [
      { fillLess: -1 },
      { fillLess: 2001 },
      { fillLess: 1.5 },
      { fillLess: '3' },
      { fillLess: 3, n: 1 },
      {},
      'None',
      'auto',
    ])
      assert.equal(check(k, bad).length, 1, `${k} ${JSON.stringify(bad)}`)
  }
  assert.match(hint('maxWidth'), /"none", \{"fillLess":whole px 0 to 2000\}/)
  for (const k of ['width', 'minWidth', 'height', 'minHeight'])
    for (const bad of [{ fillLess: 32 }, 'none'])
      assert.equal(check(k, bad).length, 1, `${k} ${JSON.stringify(bad)}`)
  assert.equal(
    checkStyle('grid', {
      base: { columns: [{ min: { fillLess: 3 }, max: 'fit' }] },
    }).problems.length,
    1,
  )
  assert.equal(
    checkStyle('grid', { base: { columns: [{ min: 'none', max: 'fit' }] } })
      .problems.length,
    1,
  )
})

test('fillLess and none compile to calc(100% - npx) and none in base, tablet, md, sm, phone, a when layer and an atWidth layer', () => {
  const css = rules(
    false,
    n('a', 'box', {
      state: [{ name: 'big', values: 'on-off', initial: 'off' }],
      style: {
        base: { maxWidth: { fillLess: 10 }, maxHeight: 'none' },
        tablet: { maxWidth: { fillLess: 20 } },
        md: { maxWidth: { fillLess: 30 } },
        sm: { maxWidth: 'none', maxHeight: { fillLess: 40 } },
        phone: { maxWidth: { fillLess: 50 }, maxHeight: 'none' },
        when: [
          { state: 'big', is: 'on', decl: { maxWidth: { fillLess: 60 } } },
        ],
        atWidth: [{ min: 200, decl: { maxHeight: { fillLess: 70 } } }],
      },
    }),
  )
  for (const want of [
    'max-width:calc(100% - 10px)',
    'max-height:none',
    'max-width:calc(100% - 20px)',
    'max-width:calc(100% - 30px)',
    'max-width:none',
    'max-height:calc(100% - 40px)',
    'max-width:calc(100% - 50px)',
    'max-width:calc(100% - 60px)',
    'max-height:calc(100% - 70px)',
  ])
    assert.ok(css.includes(want), `${want}: ${css}`)
})

test('maxWidth none centres nothing under centreMaxWidth, a fillLess does as any max width does', () => {
  const kid = (w: unknown) =>
    n('k', 'box', { style: { base: { width: 'fill', maxWidth: w } } })
  const on = (w: unknown) => rules(true, kid(w))
  const off = rules(false, kid({ n: 600, unit: 'px' }))
  const bare = rules(
    true,
    n('k', 'box', { style: { base: { width: 'fill' } } }),
  )
  assert.equal(
    on('none'),
    bare.replace('.c1{width:100%}', '.c1{width:100%;max-width:none}'),
  )
  assert.notEqual(on({ n: 600, unit: 'px' }), off)
  assert.notEqual(on({ fillLess: 32 }), rules(false, kid({ fillLess: 32 })))
})

test('the schema lists both forms for maxWidth and maxHeight only', () => {
  const a = JSON.stringify(DECL_SCHEMAS.maxWidth)
  assert.ok(a.includes('fillLess') && a.includes('none'))
  assert.equal(JSON.stringify(DECL_SCHEMAS.maxHeight), a)
  assert.ok(!JSON.stringify(DECL_SCHEMAS.width).includes('fillLess'))
})

test('the ease curve is the CSS ease keyword in a transition, and the older names are as they were', () => {
  assert.equal(EASES.ease, 'cubic-bezier(0.25,0.1,0.25,1)')
  assert.deepEqual(Object.keys(EASES), [
    'smooth',
    'out',
    'in-out',
    'spring',
    'linear',
    'sine',
    'ease',
  ])
  const t = { transition: { what: 'opacity', ms: 200, ease: 'ease' } }
  assert.deepEqual(checkStyle('box', { base: t }).problems, [])
  assert.ok(
    rules(false, n('a', 'box', { style: { base: t } })).includes(
      'transition-timing-function:cubic-bezier(0.25,0.1,0.25,1)',
    ),
  )
})

test('a surface takes fillLess and none exactly as a site does', () => {
  const reg = surfaceRegistry()
  const doc = surfaceDoc(
    n('x', 'box', {
      style: {
        base: { maxWidth: { fillLess: 32 }, maxHeight: 'none' },
        phone: { maxWidth: 'none', maxHeight: { fillLess: 8 } },
      },
    }),
  )
  assert.deepEqual(validateSite(doc, reg, PROFILE), [])
  assert.deepEqual(validateSite(doc, reg), [])
  const r = compileSurface(doc, {
    registry: reg,
    profile: PROFILE,
    links: { page: x => x, file: () => '' },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.ok(r.css.includes('max-width:calc(100% - 32px)'), r.css)
  assert.ok(r.css.includes('max-height:none'), r.css)
})

test('a component override replaces the maximum of a part with fillLess or none, on both keys', () => {
  const part = (style: object) =>
    ({ ...node('pln', 'box', [txt('x1')]), style }) as Node
  const html = (over: object) => {
    const r = compilePage(
      withComps(
        [using({ overrides: { pln: { style: over } } })],
        comp(
          'card',
          master([
            txt('title'),
            txt('badge'),
            part({ base: { maxWidth: { n: 5, unit: 'px' } } }),
          ]),
        ),
      ),
      'home',
      { registry: sampleRegistry(), mode: 'live' },
    )
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return r.html
  }
  const a = html({ base: { maxWidth: { fillLess: 32 }, maxHeight: 'none' } })
  assert.ok(a.includes('max-width:calc(100% - 32px)'), a)
  assert.ok(a.includes('max-height:none'), a)
  assert.ok(!a.includes('max-width:5px'), a)
  const b = html({ base: { maxWidth: 'none', maxHeight: { fillLess: 8 } } })
  assert.ok(
    b.includes('max-width:none') && b.includes('max-height:calc(100% - 8px)'),
    b,
  )
  assert.ok(!b.includes('max-width:5px'), b)
})

test('a phone surface draws the phone layer of a maximum', () => {
  const reg = surfaceRegistry()
  const doc = surfaceDoc(
    n('x', 'box', {
      style: {
        base: { maxWidth: { fillLess: 32 } },
        phone: { maxWidth: 'none', maxHeight: { fillLess: 8 } },
      },
    }),
  )
  const r = compileSurface(doc, {
    registry: reg,
    profile: { ...PROFILE, layout: 'phone' },
    links: { page: x => x, file: () => '' },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.ok(r.css.includes('max-width:none'), r.css)
  assert.ok(r.css.includes('max-height:calc(100% - 8px)'), r.css)
})
