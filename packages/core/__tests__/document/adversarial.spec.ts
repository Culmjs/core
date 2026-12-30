import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  checkShader,
  hasSignIn,
  migrate,
  type Component,
  type Node,
  type SiteDocument,
} from '../../src/document/index.ts'
import { canonicalJson } from '../../src/document/hash.ts'
import { applyOverride } from '../../src/document/components.ts'
import { declsOf } from '../../src/document/layers.ts'
import { walkWithAncestors } from '../../src/document/required.ts'
import { node, siteWith, text } from '../kit.ts'

test('applyOverride ignores prototype keys in style and tolerates malformed when layers', () => {
  const w = text('t', 'Hi')
  const protoOverride = JSON.parse(
    '{"style":{"__proto__":{"polluted":true},"constructor":{"bad":1},"when":"not-an-array","base":{"size":18}}}',
  )
  applyOverride(w, protoOverride)
  assert.equal(Object.getPrototypeOf(w.style), Object.prototype)
  assert.equal(({} as Record<string, unknown>).polluted, undefined)
  assert.equal(w.style?.base?.size, 18)
  assert.deepEqual(w.style?.when, [])
})

test('declsOf safely skips null and non-object layers or when entries', () => {
  assert.deepEqual(declsOf(undefined), [])
  assert.deepEqual(declsOf(null as never), [])
  assert.deepEqual(
    declsOf({
      base: { size: 16 },
      hover: null,
      when: [
        null,
        'bad',
        { state: 'a', is: 'b', decl: null },
        { state: 'a', is: 'b', decl: { hidden: true } },
      ],
    } as never),
    [{ size: 16 }, { hidden: true }],
  )
})

test('walkWithAncestors and v1 migration terminate on cyclic JS node objects', () => {
  const a: Node = node('a', 'column', [])
  const b: Node = node('b', 'form', [a])
  a.children = [b]
  const visited: string[] = []
  walkWithAncestors(a, n => void visited.push(n.id))
  assert.deepEqual(visited, ['a', 'b'])

  const cyclicDoc = siteWith([]) as unknown as Record<string, unknown>
  cyclicDoc.schemaVersion = 1
  const pageRoot = (cyclicDoc.pages as { root: Node }[])[0]!.root
  pageRoot.children = [pageRoot]
  const res = migrate(cyclicDoc)
  // structuredClone preserves cyclic graphs; v1->v2 migration must still terminate without stack overflow
  assert.equal(res.ok, true)
})

test('hasSignIn detects password fields added via instance overrides or active component variants', () => {
  const fieldComp: Component = {
    id: 'inp',
    name: 'Input',
    root: {
      id: 'fld',
      kind: 'field',
      name: 'Field',
      slot: {},
      props: { name: 'q', input: 'text', label: 'Q' },
    },
    props: [
      {
        key: 'mode',
        label: 'Mode',
        type: 'choice',
        options: ['plain', 'secret'],
        default: 'plain',
      },
    ],
    variants: [
      {
        when: { mode: 'secret' },
        patch: { fld: { props: { input: 'password' } } },
      },
    ],
  }
  const inst = (extra: Partial<Node> = {}): Node => ({
    id: 'u1',
    kind: 'instance',
    name: 'U1',
    slot: {},
    component: 'inp',
    ...extra,
  })
  const plainDoc: SiteDocument = siteWith([inst()], { components: [fieldComp] })
  assert.equal(hasSignIn(plainDoc), false)

  const overriddenDoc: SiteDocument = siteWith(
    [inst({ overrides: { fld: { props: { input: 'password' } } } })],
    { components: [fieldComp] },
  )
  assert.equal(hasSignIn(overriddenDoc), true)
  assert.equal(hasSignIn(overriddenDoc, overriddenDoc.pages[0]), true)

  const variantDoc: SiteDocument = siteWith(
    [inst({ set: { mode: 'secret' } })],
    {
      components: [fieldComp],
    },
  )
  assert.equal(hasSignIn(variantDoc), true)
  assert.equal(hasSignIn(variantDoc, variantDoc.pages[0]), true)
})

test('checkShader rejects adversarial literals, syntax tricks, sampler misuse, and prototype setting keys', () => {
  const shade = (body: string) =>
    `vec4 shade(vec2 uv){\n${body}\nreturn vec4(uv,0.0,1.0);\n}`
  const badShaders = [
    shade('float x = 1e39;'), // float32 overflow
    shade('int x = 2147483648;'), // int32 overflow
    shade('int x = 010;'), // octal literal
    shade('int x = 0x10;'), // hex literal
    shade('float x = 1.0;\0'), // null byte
    'vec4 shade(vec2 uv){\\\nreturn vec4(1.0);}', // line continuation
    shade('vec2 v = vec2(1.0, 2.0, 3.0);'), // unused constructor arg
    shade('float f = float(uv);'), // narrowing scalar constructor from vec2
    shade('vec4 c = vec4(u_noise);'), // sampler in constructor
    shade('bool b = u_noise == u_noise;'), // sampler equality
    shade('u_noise;'), // bare sampler statement
    shade('int x = 1; x %= 2;'), // a compound form that does not exist
    shade('vec2 v = uv; v.xx.x = 1.0;'), // duplicate swizzle lvalue
    'float h(float h){return h;}\n' + shade(''), // param shadows helper name
    'float a(float x){return b(x);}\nfloat b(float x){return a(x);}\n' +
      shade(''), // mutual recursion (b undefined in a)
  ]
  for (const src of badShaders) {
    const r = checkShader(src, {})
    assert.equal(r.ok, false, `expected refusal for: ${src}`)
  }

  // Prototype keys and non-records in settings are refused
  const protoSettings = JSON.parse(
    '{"__proto__":{"type":"number","min":0,"max":1,"default":0.5}}',
  )
  assert.equal(checkShader(shade(''), protoSettings).ok, false)
  assert.equal(
    checkShader(shade(''), {
      constructor: { type: 'number' as const, min: 0, max: 1, default: 0.5 },
    }).ok,
    false,
  )
  assert.equal(checkShader(shade(''), [] as never).ok, false)
  assert.equal(checkShader(123 as never, {}).ok, false)
})

test('canonicalJson is deterministic across object property insertion orders', () => {
  const a = siteWith([text('t', 'Hello')])
  const b = JSON.parse(JSON.stringify(a)) as SiteDocument
  const reversed = Object.fromEntries(
    Object.entries(b).reverse(),
  ) as unknown as SiteDocument
  assert.equal(canonicalJson(a), canonicalJson(reversed))
})
