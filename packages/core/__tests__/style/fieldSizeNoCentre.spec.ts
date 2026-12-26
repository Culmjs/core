// Task 1.25: a field's size keys reach the control with or without `centreMaxWidth`.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { validateSite } from '../../src/index.ts'
import type { Node, SiteDocument } from '../../src/index.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'
import { sampleRegistry, siteWith } from '../kit.ts'

const reg = sampleRegistry()
const px = (v: number) => ({ n: v, unit: 'px' })
const field = (props: Record<string, unknown>, style?: unknown): Node =>
  ({
    id: 'f',
    kind: 'field',
    name: 'F',
    slot: {},
    props: { name: 'name', label: 'Who', ...props },
    ...(style ? { style } : {}),
  }) as Node
const docOf = (node: Node, centre: boolean): SiteDocument => ({
  ...siteWith([
    { id: 'fm', kind: 'form', name: 'Fm', slot: {}, children: [node] } as Node,
  ]),
  centreMaxWidth: centre,
})
const compiled = (node: Node, centre: boolean) => {
  const doc = docOf(node, centre)
  assert.deepEqual(validateSite(doc, reg), [])
  const r = compilePage(doc, 'home', { registry: reg, mode: 'live' })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
/** The declarations of every rule whose whole selector is `sel`, in the order written (a media query's rules too, by their inner selector). */
const rulesFor = (css: string, sel: string): string[] => {
  const out: string[] = []
  let at = 0
  for (;;) {
    const i = css.indexOf(`${sel}{`, at)
    if (i < 0) return out
    const end = css.indexOf('}', i)
    if (i === 0 || /[{};,) ]/.test(css[i - 1]!))
      out.push(css.slice(i + sel.length + 1, end))
    at = end
  }
}
const classesOf = (html: string) => {
  const m = /<label class="(c\d+)"[^>]*>Who<[a-z]+[^>]* class="(c\d+)/.exec(
    html,
  )
  assert.ok(m, html)
  return { row: m[1]!, ctl: m[2]! }
}
const SIZED = {
  base: { height: px(36), minHeight: px(36), padding: [4, 12, 4, 12] },
  hover: { padding: 2 },
  phone: { padding: 1, minHeight: px(30) },
}
const KEYS = /height|padding/

test('without centreMaxWidth a text, select and message field takes its height, min-height and padding on the control, in the base, state and width layers, and the label holds none', () => {
  const cases: [string, Record<string, unknown>, string][] = [
    ['text', {}, 'input'],
    [
      'select',
      { input: 'select', options: [{ value: 'a', label: 'A' }] },
      'select',
    ],
    ['message', { name: 'message' }, 'textarea'],
  ]
  for (const [what, props] of cases) {
    const r = compiled(field(props, SIZED), false)
    const { row, ctl } = classesOf(r.html)
    assert.ok(row !== ctl, what)
    for (const sel of [`.${row}`, `.${row}:where(:hover)`])
      for (const d of rulesFor(r.css, sel)) assert.doesNotMatch(d, KEYS, what)
    assert.match(
      rulesFor(r.css, `.${ctl}`).join('|'),
      /height:36px;min-height:36px;padding:4px 12px/,
      what,
    )
    assert.ok(
      rulesFor(r.css, `.${ctl}:where(:hover)`).includes(
        // a select keeps the room of its arrow beside the padding
        what === 'select'
          ? 'padding:2px;padding-inline-end:calc(2px + 1.6em)'
          : 'padding:2px',
      ),
      what,
    )
    assert.match(
      r.css,
      new RegExp(
        `@media \\(max-width: 600px\\)\\{[^}]*\\.${ctl}\\{[^}]*padding:1px`,
      ),
      what,
    )
    // the 44 px default no longer holds the control up: min-height:0 comes before the author's own
    assert.match(
      rulesFor(r.css, `.${ctl}`).join('|'),
      /min-height:0;height:36px/,
    )
  }
})

test('a field whose style sets only a height gets min-height:0 on its control without centreMaxWidth, and none that sets no height does', () => {
  const tall = compiled(field({}, { base: { height: px(30) } }), false)
  const t = classesOf(tall.html)
  assert.match(rulesFor(tall.css, `.${t.ctl}`).join('|'), /min-height:0/)
  const plain = compiled(field({}, { base: { padding: 4 } }), false)
  const p = classesOf(plain.html)
  assert.doesNotMatch(
    rulesFor(plain.css, `.${p.ctl}`).join('|'),
    /min-height:0/,
  )
  assert.match(rulesFor(plain.css, `.${p.ctl}`).join('|'), /padding:4px/)
})

test('a tick field still takes height, min-height and padding on its row, with or without centreMaxWidth', () => {
  for (const centre of [false, true]) {
    const r = compiled(field({ input: 'checkbox' }, SIZED), centre)
    const m = /<label class="(c\d+)"><input[^>]* class="(c\d+)"/.exec(r.html)
    assert.ok(m, r.html)
    assert.match(
      rulesFor(r.css, `.${m[1]}`).join('|'),
      /height:36px;min-height:36px;padding:4px 12px/,
      String(centre),
    )
    assert.doesNotMatch(rulesFor(r.css, `.${m[2]}`).join('|'), /36px|padding/)
  }
})

test('with centreMaxWidth the control takes the size keys as before, and a field with no size key compiles byte for byte as before without it, but for the two rules of one body Task 1.33 shares', () => {
  const r = compiled(field({}, SIZED), true)
  const { ctl, row } = classesOf(r.html)
  assert.match(
    rulesFor(r.css, `.${ctl}`).join('|'),
    /min-height:0;height:36px;min-height:36px;padding:4px 12px/,
  )
  for (const d of rulesFor(r.css, `.${row}`)) assert.doesNotMatch(d, KEYS)
  const plain = compiled(field({}), false)
  assert.equal(
    plain.css.slice(plain.css.indexOf('.c0{')),
    '.c0{display:flex;flex-direction:column}.c1{display:flex;flex-direction:column;gap:10px}.c2{display:flex;flex-direction:column;gap:4px}.c3{box-sizing:border-box;width:100%;min-width:0;max-width:100%;min-height:44px;padding:.6em .8em;border:1px solid color-mix(in srgb,var(--s-ink) 50%,var(--s-bg));border-radius:var(--s-radius,6px);background-color:var(--s-bg);color:var(--s-ink);font:inherit;font-size:max(16px,1em);letter-spacing:inherit;text-align:inherit;text-transform:inherit;text-decoration:inherit}.c1,.c2{min-width:0}',
  )
})

test('a field with a bg and no border keeps its border:0 reset behind centreMaxWidth alone', () => {
  const style = { base: { bg: 'brand', padding: 4 } }
  for (const centre of [false, true]) {
    const r = compiled(field({}, style), centre)
    const { ctl } = classesOf(r.html)
    assert.equal(
      /(^|[;|])border:0/.test(rulesFor(r.css, `.${ctl}`).join('|')),
      centre,
      String(centre),
    )
  }
})

test('a surface site without centreMaxWidth sizes its field control as a site does', () => {
  const doc = surfaceDoc(
    n('fm', 'form', {
      children: [
        n('f', 'field', {
          props: { name: 'message', label: 'Who' },
          style: SIZED,
        }),
      ],
    }),
  )
  assert.deepEqual(found(doc), [])
  const r = compileSurface(doc, {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.match(
    r.css,
    /min-height:0;height:36px;min-height:36px;padding:4px 12px/,
  )
})
