import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validateSite, type Node } from '../../src/index.ts'
import { geometryBad } from '../../src/validate/tree.ts'
import { unrollInstances } from '../../src/validate/unroll.ts'
import { defaultSiteStyles } from '../../src/style/index.ts'
import { LOOK, node, siteWith, text } from '../kit.ts'
import { comp, inst, master, n, reg } from './helpers.ts'

test('style.side on the header root stays valid when the header contains component instances', () => {
  const badge = comp('badge', master([text('b', 'Hi')]), { props: [] })
  const doc = siteWith([text('p', 'Body')], { components: [badge] })
  doc.header = {
    ...node('hdr', 'column', [inst('u1', 'badge')]),
    style: { base: { side: 240 } },
  }
  assert.deepEqual(validateSite(doc, reg), [])

  // Deeply nested header child with side is still refused (direct or via component)
  const deepComp = comp(
    'deep',
    master([
      node('wrap', 'column', [
        { ...node('nested', 'column', []), style: { base: { side: 240 } } },
      ]),
    ]),
    { props: [] },
  )
  const badDoc = siteWith([text('p', 'Body')], { components: [deepComp] })
  badDoc.header = node('hdr', 'column', [inst('u1', 'deep')])
  assert.ok(validateSite(badDoc, reg).some(p => /Side belongs/.test(p.message)))
})

test('geometryBad validates chart series colors and diagram node fills directly', () => {
  assert.ok(
    geometryBad({
      type: 'chart',
      chart: 'bar',
      series: [{ values: [1, 2], color: 'not-a-color;x:1' }],
    }),
  )
  assert.ok(
    geometryBad({
      type: 'diagram',
      nodes: [{ id: 'a', label: 'A', fill: 'evil;background:red' }],
      edges: [],
    }),
  )
  assert.equal(
    geometryBad({
      type: 'chart',
      chart: 'bar',
      series: [{ values: [1, 2], color: 'brand' }],
    }),
    null,
  )
  // Unknown site color style is refused by validateSite
  const badSiteStyle = siteWith([
    n({
      id: 's',
      kind: 'shape',
      name: 'S',
      slot: {},
      props: {
        geometry: {
          type: 'diagram',
          nodes: [{ id: 'a', label: 'A', fill: { style: 'missing' } }],
          edges: [],
        },
      },
    }),
  ])
  assert.ok(validateSite(badSiteStyle, reg).length > 0)
})

test('scene marks refuse arbitrary sys:* fonts and invalid up: font refs', () => {
  const withMarkFont = (font: string) =>
    siteWith([
      n({
        id: 's',
        kind: 'shape',
        name: 'S',
        slot: {},
        props: {
          geometry: { type: 'scene', view: [100, 100] },
          marks: [{ label: 'Hi', at: [10, 10], font }],
        },
      }),
    ])
  for (const good of ['sys:sans', 'sys:serif', 'sys:mono'])
    assert.deepEqual(validateSite(withMarkFont(good), reg), [], good)
  for (const bad of ['sys:toString', 'sys:anything-goes', 'up:../escape'])
    assert.ok(validateSite(withMarkFont(bad), reg).length > 0, bad)
})

test('nested component whose root is an instance of a field component cannot sit outside a form', () => {
  const inner = comp(
    'inner',
    n({
      id: 'fld',
      kind: 'field',
      name: 'F',
      slot: {},
      props: { name: 'email', label: 'Email' },
    }),
    { props: [] },
  )
  const outer = comp('outer', inst('sub', 'inner'), { props: [] })
  const badDoc = siteWith([inst('u1', 'outer')], {
    components: [inner, outer],
  })
  assert.ok(
    validateSite(badDoc, reg).some(p =>
      /^Nothing uses this field: put it in a form/.test(p.message),
    ),
  )
  const okDoc = siteWith([node('fm', 'form', [inst('u1', 'outer')])], {
    components: [inner, outer],
  })
  assert.deepEqual(validateSite(okDoc, reg), [])
})

test('unrollInstances terminates on cyclic JS node objects without hanging', () => {
  const cyclic: Node = node('a', 'column', [])
  cyclic.children = [cyclic]
  const out = unrollInstances(cyclic, [], {
    fonts: ['sys:sans'],
    styles: defaultSiteStyles(LOOK),
  })
  assert.equal(out, cyclic)
})

test('validateSite never throws on malformed, null, or prototype-polluting JSON payloads', () => {
  const payloads: unknown[] = [
    null,
    undefined,
    42,
    'str',
    [],
    JSON.parse('{"__proto__":{"polluted":true},"schemaVersion":2}'),
    {
      ...siteWith([text('t', 'Hi')]),
      look: JSON.parse(
        '{"__proto__":{"x":1},"brand":"#111111","ink":"#111111","bg":"#ffffff"}',
      ),
    },
    {
      ...siteWith([
        {
          id: 't',
          kind: 'text',
          name: 'T',
          slot: {},
          props: { level: 'p', runs: [{ text: 'hi' }] },
          style: JSON.parse('{"__proto__":{"x":1},"when":[null,123]}'),
        } as never,
      ]),
    },
    {
      ...siteWith([text('t', 'Hi')]),
      fonts: ['up:../etc/passwd', 'sys:toString'],
    },
  ]
  for (const p of payloads) {
    const probs = validateSite(p, reg)
    assert.ok(probs.length > 0, JSON.stringify(p))
  }
  assert.equal(({} as Record<string, unknown>).polluted, undefined)
})
