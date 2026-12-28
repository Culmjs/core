// The `expanded` layer: a button while the popover or dialog it opens is open.
import '../asWritten.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage } from '../../src/compile/index.ts'
import type { Node, Style } from '../../src/index.ts'
import { validateSite } from '../../src/index.ts'
import { KINDS } from '../../src/document/kinds.ts'
import { WRITE_ORDER } from '../../src/document/layers.ts'
import { checkStyle } from '../../src/style/decl.ts'
import { focusMarkProblems } from '../../src/validate/focusMark.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'
import { n, PROFILE, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'
import { comp } from '../validate/helpers.ts'

const reg = sampleRegistry()
const lit: Style = { expanded: { bg: 'muted' } }
const go = (props: object = {}, style: Style = lit): Node => ({
  ...node('go', 'button'),
  props: { label: 'go', opens: 'pop', command: 'toggle-popover', ...props },
  style,
})
const pop = (id = 'pop', layer = 'popover-auto'): Node => ({
  ...node(id, 'column', [text(`${id}t`, 'Title')]),
  props: { layer, labelledBy: `${id}t` },
})
const use = (id: string, more: object = {}): Node =>
  ({ ...node(id, 'instance'), component: 'c', ...more }) as Node
const cssOf = (nodes: Node[], mode: 'live' | 'edit' = 'live') => {
  const r = compilePage(siteWith(nodes), 'home', { registry: reg, mode })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.css
}
const said = (...nodes: Node[]) =>
  validateSite(siteWith(nodes), reg).map(p => [p.nodeId, p.path, p.message])
const NONE =
  'Its expanded layer holds while the popover or dialog the button opens is open, and this button opens none: set opens and the command toggle-popover, show-popover or show-modal, or remove expanded.'

test('expanded is a layer of a button alone, written after open and before dark', () => {
  const at = (l: string) => (WRITE_ORDER as readonly string[]).indexOf(l)
  assert.equal(at('expanded'), at('open') + 1)
  assert.ok(at('expanded') > at('hover') && at('expanded') < at('dark'))
  for (const kind of Object.keys(KINDS))
    assert.deepEqual(
      checkStyle(kind as 'box', { expanded: {} }).problems,
      kind === 'button' ? [] : [`style.expanded does not apply to ${kind}`],
    )
})

test('it follows the open layer from the page root, at the weight of its neighbours, and needs no script', () => {
  const css = cssOf([
    go({}, { hover: { bg: 'line' }, ...lit, dark: { bg: 'ink' } }),
    pop(),
  ])
  const rule =
    /:where\(:root:has\(#w-pop:where\(\[open\], :popover-open\)\)\) \.(c\w+)\{background-color:var\(--s-muted\)\}/
  const m = rule.exec(css)
  assert.ok(m, css)
  assert.ok(css.indexOf(`.${m[1]}:where(:hover)`) < m.index)
  assert.ok(css.indexOf(`.s-scheme-dark) .${m[1]}`) > m.index)
})

test('buttons of one look share one class and one rule, each lit by the layer it opens itself', () => {
  const two = (opens: string) =>
    cssOf([go(), { ...go({ opens }), id: 'go2' }, pop(), pop('side')])
  assert.equal(two('pop').match(/:root:has\(/g)!.length, 1)
  assert.doesNotMatch(two('pop'), /commandfor/)
  const css = two('side')
  const lit = (id: string) =>
    `:where(:root:has(#w-${id}:where([open], :popover-open))) .c1:where([commandfor="w-${id}"])`
  assert.ok(
    css.includes(
      `${lit('pop')},${lit('side')}{background-color:var(--s-muted)}`,
    ),
    css,
  )
})

test('a part of a component follows the layer of its own use, whose id is escaped', () => {
  const c = comp('c', node('r', 'box', [go(), pop()]), { props: [] })
  const r = compilePage(
    siteWith([use('u1'), use('u2')], { components: [c] }),
    'home',
    {
      registry: reg,
      mode: 'live',
    },
  )
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const ids = [...r.html.matchAll(/ id="(w-[^"]*pop)"/g)].map(m => m[1]!)
  assert.equal(ids.length, 2)
  for (const id of ids)
    assert.ok(r.css.includes(`#${id.replace(/[.~]/g, '\\$&')}:where(`), id)
})

test('a button that opens nothing, or only closes, is refused, on the page and at the use that brings it', () => {
  assert.deepEqual(said(go(), pop()), [])
  assert.deepEqual(
    said(go({ command: 'show-modal' }), pop('pop', 'dialog')),
    [],
  )
  const bare: Node = {
    ...node('b', 'button'),
    props: { label: 'b' },
    style: lit,
  }
  assert.deepEqual(said(bare), [['b', 'style.expanded', NONE]])
  assert.deepEqual(said(go({ command: 'hide-popover' }), pop()), [
    ['go', 'style.expanded', NONE],
  ])
  const c = comp('c', node('r', 'box', [{ ...bare, style: {} }]), { props: [] })
  const doc = siteWith([use('u', { overrides: { b: { style: lit } } })], {
    components: [c],
  })
  assert.deepEqual(
    validateSite(doc, reg).map(p => [p.nodeId, p.path, p.message]),
    [['u', 'parts.b.style.expanded', NONE]],
  )
})

test('the focus guard counts it as a later layer, and a surface, which has no layers, refuses it', () => {
  const shadow = [{ x: 0, y: 0, blur: 0, spread: 3, color: '#3b82f6' }]
  const got = focusMarkProblems({
    focus: { outline: 'none', shadow },
    expanded: { shadow: 'soft' },
  })
  assert.deepEqual(
    got.map(p => p.path),
    ['style.expanded.shadow'],
  )
  assert.match(got[0]!.message, /while the layer it opens is open/)
  const bad = validateSite(
    surfaceDoc(n('b', 'button', { props: { label: 'b' }, style: lit })),
    surfaceRegistry(),
    PROFILE,
  )
  assert.ok(
    bad.some(p => p.rule === 'surface.overlay' && p.path === 'style.expanded'),
    JSON.stringify(bad),
  )
  assert.ok(!bad.some(p => p.message === NONE))
})

test('in the editor, which draws a layer in place, nothing lights the button', () => {
  const r = compilePage(siteWith([go(), pop()]), 'home', {
    registry: reg,
    mode: 'edit',
  })
  assert.ok(r.ok)
  assert.doesNotMatch(r.html, / id="w-pop"/)
})

test('a button that opens its layer by a click trigger takes it too, as an anchor counts that button', () => {
  const by = (verb: 'open' | 'close'): Node => ({
    ...node('go', 'button'),
    props: { label: 'go' },
    on: [{ on: 'click', do: { [verb]: 'pop' } as never }],
    style: lit,
  })
  assert.deepEqual(said(by('open'), pop()), [])
  assert.match(cssOf([by('open'), pop()]), /:root:has\(#w-pop:where/)
  assert.deepEqual(said(by('close'), pop()), [['go', 'style.expanded', NONE]])
})
