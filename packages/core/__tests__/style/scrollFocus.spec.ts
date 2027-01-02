import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  compilePage,
  validateSite,
  type Node,
  type Style,
} from '../../src/index.ts'
import { defaultSiteStyles } from '../../src/style/index.ts'
import { checkStyle } from '../../src/style/decl.ts'
import { overrideProblem } from '../../src/validate/components.ts'
import { LOOK, node, sampleRegistry, siteWith, text } from '../kit.ts'

const reg = sampleRegistry()
const OUT = { outline: { color: 'brand' } } as const
const SCROLLS = ['free', 'box', 'row', 'column', 'grid', 'list'] as const
const block = (kind: Node['kind'], style: Style): Node => ({
  ...node('b', kind, [text('t', 'words')]),
  style,
})
const said = (w: Node) =>
  validateSite(siteWith([w]), reg).map(p => [p.path, p.message])

test('a block that scrolls takes the focus layers and the outline in them', () => {
  for (const kind of SCROLLS)
    for (const overflow of ['scroll', 'scroll-x', 'scroll-y'] as const)
      assert.deepEqual(
        checkStyle(kind, {
          base: { overflow },
          focus: OUT,
          darkFocus: { outline: { color: 'ink' } },
        }).problems,
        [],
        `${kind} ${overflow}`,
      )
  // a layer that makes it scroll is enough
  assert.deepEqual(
    checkStyle('row', { phone: { overflow: 'scroll-x' }, focus: OUT }).problems,
    [],
  )
})

test('a block that scrolls on paper only does not', () => {
  assert.equal(
    checkStyle('grid', { print: { overflow: 'scroll' }, focus: OUT }).problems
      .length,
    1,
  )
})

test('a block that does not scroll still refuses them, and a leaf or a bad overflow lends nothing', () => {
  for (const overflow of ['clip', 'visible', 7])
    assert.deepEqual(
      checkStyle('grid', { base: { overflow }, focus: OUT }).problems.filter(
        p => p.startsWith('style.focus'),
      ),
      ['style.focus does not apply to grid unless it scrolls'],
      String(overflow),
    )
  assert.deepEqual(checkStyle('box', { focus: OUT }).problems, [
    'style.focus does not apply to box unless it has a link or scrolls',
  ])
  assert.deepEqual(checkStyle('image', { focus: OUT }).problems, [
    'style.focus does not apply to image',
  ])
  assert.match(
    checkStyle('grid', { base: { overflow: 'scroll', outline: 'none' } })
      .problems[0]!,
    /^style\.base\.outline does not belong in this layer/,
  )
})

test('the page writes the outline at the focus of the block, light and dark', () => {
  const page = compilePage(
    siteWith([
      block('grid', {
        base: { overflow: 'scroll-y', height: { n: 90, unit: 'px' } },
        focus: OUT,
      }),
    ]),
    'home',
    { registry: reg },
  )
  assert.ok(page.ok, JSON.stringify(!page.ok && page.problems))
  assert.match(
    page.html,
    /\.c\w+:where\(:focus-visible\)\{outline-color:var\(--s-brand\)\}/,
  )
})

test('a block that scrolls and removes its outline needs another mark', () => {
  const base = { overflow: 'scroll-y' } as const
  assert.deepEqual(
    said(block('column', { base, focus: { outline: 'none' } })).map(x => x[0]),
    ['style.focus.outline'],
  )
  assert.deepEqual(
    said(
      block('column', {
        base,
        focus: { outline: 'none', border: { width: 2, color: 'brand' } },
      }),
    ),
    [],
  )
})

test('a change for a part that scrolls may style its focus; for one that does not, it may not', () => {
  const env = { fonts: [], styles: defaultSiteStyles(LOOK) }
  const change = { style: { focus: OUT } }
  const part = (style: Style) => block('grid', style)
  assert.equal(
    overrideProblem(
      change,
      'grid',
      env,
      part({ base: { overflow: 'scroll-y' } }),
    ),
    null,
  )
  assert.match(
    overrideProblem(change, 'grid', env, part({}))!,
    /does not apply to grid unless it scrolls/,
  )
})

test('a block that does not scroll once its conditions are read keeps the rest of its style', () => {
  const css = (child: 'image' | 'text') => {
    const page = compilePage(
      siteWith([
        block('grid', {
          base: { padding: 19 },
          focus: OUT,
          has: [{ child, decl: { overflow: 'scroll-y' } }],
        }),
      ]),
      'home',
      { registry: reg },
    )
    assert.ok(page.ok, JSON.stringify(!page.ok && page.problems))
    return page.html
  }
  assert.match(css('text'), /padding:19px/)
  assert.match(css('image'), /padding:19px/)
})

test('a change that stops a part from scrolling may not style its focus, and alone it keeps the style of the part', () => {
  const env = { fonts: [], styles: defaultSiteStyles(LOOK) }
  const part = block('grid', {
    base: { overflow: 'scroll-y', padding: 19 },
    focus: OUT,
  })
  const clip = { base: { overflow: 'clip' } } as const
  assert.match(
    overrideProblem({ style: { ...clip, focus: OUT } }, 'grid', env, part)!,
    /does not apply to grid unless it scrolls/,
  )
  // the other layers of the part may still make it scroll
  assert.equal(
    overrideProblem({ style: { ...clip, focus: OUT } }, 'grid', env, {
      ...part,
      style: { phone: { overflow: 'scroll-x' } },
    }),
    null,
  )
  const site = siteWith([
    {
      ...node('u', 'instance'),
      component: 'c',
      overrides: { b: { style: clip } },
    } as Node,
  ])
  site.components = [
    { id: 'c', name: 'C', root: part, props: [], variants: [] },
  ] as never
  const page = compilePage(site, 'home', { registry: reg })
  assert.ok(page.ok, JSON.stringify(!page.ok && page.problems))
  assert.match(page.html, /padding:19px/)
})
