// Task 1.35: `props.keys: 'arrows'` on a container moves focus between its buttons and links with the arrow keys, Home and End.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { API_VERSION, validateSite } from '../../src/index.ts'
import type { Node } from '../../src/index.ts'
import { KINDS } from '../../src/document/kinds.ts'
import {
  BASE_SCRIPT,
  EMAIL_SCRIPT,
  KEYS_SCRIPT,
  OPEN_SCRIPT,
  STATES_SCRIPT,
} from '../../src/scripts/index.ts'
import {
  found,
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../surfaceKit.ts'
import { node, sampleRegistry, siteWith, stateful, text } from '../kit.ts'
import { mail, mailButton, openPopover } from './fixtures.ts'
import { menus } from './keysKit.ts'

const reg = sampleRegistry()
const kinds = KINDS as unknown as Record<
  string,
  { props: Record<string, unknown> } | undefined
>
const compiled = (children: Node[], mode: 'live' | 'edit' = 'live') => {
  const r = compilePage(siteWith(children), 'home', { registry: reg, mode })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const said = (x: Node) =>
  validateSite(siteWith([x]), reg)
    .filter(p => p.nodeId === 'k')
    .map(p => [p.path, p.message])
const holder = (kind: string, props: object, children: Node[] = []): Node =>
  ({ ...node('k', kind, children), props }) as Node
const item = (id: string): Node =>
  ({ ...node(id, 'button'), props: { label: id } }) as Node

test('keys is a select prop with the one choice arrows on a box, a row, a column and a list, and on no other kind', () => {
  for (const kind of ['box', 'row', 'column', 'list'])
    assert.deepEqual(
      kinds[kind]!.props.keys,
      { type: 'select', options: ['arrows'] },
      kind,
    )
  for (const kind of [
    'text',
    'button',
    'grid',
    'free',
    'field',
    'form',
    'details',
    'menu',
  ])
    assert.equal(kinds[kind]?.props.keys, undefined, kind)
})

test('a container takes keys: "arrows", and any other value is refused at props.keys', () => {
  for (const kind of ['box', 'row', 'column'])
    assert.deepEqual(
      said(holder(kind, { keys: 'arrows' }, [item('i')])),
      [],
      kind,
    )
  assert.deepEqual(
    said({
      ...holder('list', { keys: 'arrows' }, [node('li', 'box', [item('i')])]),
    } as Node),
    [],
  )
  for (const keys of ['arrow', 'Arrows', 'wasd', '', true, false, 1, null, {}])
    assert.deepEqual(
      said(holder('column', { keys }, [item('i')])),
      [['props.keys', 'Its keys is not one of the choices: "arrows".']],
      String(keys),
    )
})

test('a kind that is no container refuses keys as a setting it does not have, at props.keys', () => {
  for (const kind of ['text', 'button', 'grid'])
    assert.deepEqual(
      said(holder(kind, { keys: 'arrows' })).filter(p => p[0] === 'props.keys'),
      [['props.keys', 'It has a setting "keys" that this kind does not have.']],
      kind,
    )
})

test('a container with no item, or one, is accepted and writes the attribute', () => {
  assert.deepEqual(said(holder('column', { keys: 'arrows' })), [])
  assert.deepEqual(said(holder('row', { keys: 'arrows' }, [item('i')])), [])
})

const tabs = (keys: object = {}): Node[] => {
  const tab = (id: string, v: string): Node => ({
    ...node(id, 'button'),
    props: { label: v, tabs: 'tab' },
    on: [{ on: 'click', do: { set: 'tab', to: v } }],
  })
  const panel = (id: string, v: string): Node => ({
    ...node(id, 'box', [text(`${id}t`, v)]),
    props: { tabs: 'panel' },
    style: {
      base: { hidden: true },
      when: [{ state: 'tab', is: v, decl: { hidden: false } }],
    },
  })
  return [
    {
      ...node('tabs', 'column', [
        {
          ...node('k', 'row', [tab('ta', 'a'), tab('tb', 'b')]),
          props: { tabs: 'list', ...keys },
        },
        panel('pa', 'a'),
        panel('pb', 'b'),
      ]),
      state: [{ name: 'tab', values: ['a', 'b'], initial: 'a' }],
    },
  ]
}

test('a tab list refuses keys at props.keys, because it already moves with the arrow keys', () => {
  assert.deepEqual(
    validateSite(siteWith(tabs()), reg).map(p => p.message),
    [],
  )
  assert.deepEqual(
    validateSite(siteWith(tabs({ keys: 'arrows' })), reg).map(p => [
      p.nodeId,
      p.path,
      p.message,
    ]),
    [
      [
        'k',
        'props.keys',
        'A tab list already moves with the arrow keys: remove keys.',
      ],
    ],
  )
})

test('a tab list inside a keys container is accepted', () => {
  const [t] = tabs()
  const outer = holder('column', { keys: 'arrows' }, [item('i'), t!])
  outer.id = 'outer'
  assert.deepEqual(validateSite(siteWith([outer]), reg), [])
})

test('a keys container is written data-keys, on a layer, a row and a list, and on no other element', () => {
  const html = compiled([menus('arrows')]).html.replace(
    /<script[\s\S]*?<\/script>/g,
    '',
  )
  assert.equal(html.match(/data-keys/g)?.length, 3, html)
  assert.match(
    html,
    /<div class="c\d+" id="w-layer" data-keys popover="auto"( style="[^"]*")?>/,
  )
  assert.match(html, /<div class="c\d+" data-keys><button/)
  assert.match(html, /<ul class="c\d+" data-keys>/)
  // the opener, the items and the box carry none
  assert.doesNotMatch(html, /<(button|a)[^>]*data-keys/)
  assert.match(
    html,
    /<div class="c\d+"><button class="c\d+" type="button">e<\/button>/,
  )
})

test('keys writes no role, no tabindex and no aria attribute', () => {
  const html = compiled([menus('arrows')]).html
  const plain = compiled([menus()]).html
  const strip = (s: string) => s.replace(/ data-keys/g, '')
  const body = (s: string) => /<main[\s\S]*<\/main>/.exec(s)![0]
  assert.equal(body(strip(html)), body(plain))
})

test('a page with a keys container adds the keys script to the base script, and only then', () => {
  const r = compiled([menus('arrows')])
  assert.equal(r.scripts[0]!.code, BASE_SCRIPT + KEYS_SCRIPT)
  assert.deepEqual(
    r.scripts.map(s => s.name),
    ['base'],
    'no states script: data-keys is not a state attribute',
  )
  assert.ok(r.html.includes(KEYS_SCRIPT))
  const plain = compiled([menus()])
  assert.equal(plain.scripts[0]!.code, BASE_SCRIPT)
  assert.ok(!plain.html.includes(KEYS_SCRIPT))
})

test('the keys script joins the open and email parts in their order, with the states script after', () => {
  const r = compiled([
    menus('arrows'),
    openPopover(),
    mail(),
    mailButton,
    stateful(),
  ])
  assert.equal(
    r.scripts[0]!.code,
    BASE_SCRIPT + OPEN_SCRIPT + EMAIL_SCRIPT + KEYS_SCRIPT,
  )
  assert.deepEqual(
    r.scripts.map(s => s.name),
    ['base', 'states'],
  )
  assert.equal(r.scripts[1]!.code, STATES_SCRIPT)
  assert.deepEqual(r.problems, [])
})

test('the page policy allows the hash of the bytes it ships, for a page with keys and for one without', () => {
  for (const doc of [
    [menus('arrows')],
    [menus('arrows'), openPopover(), mail(), mailButton, stateful()],
    [menus()],
  ]) {
    const r = compiled(doc)
    const policy = /script-src ((?:&#39;sha256-[A-Za-z0-9+/=]+&#39; ?)+)/.exec(
      r.html,
    )![1]!
    const shipped = r.scripts.map(s => s.code).join(';')
    assert.ok(
      policy.includes(
        `sha256-${createHash('sha256').update(shipped).digest('base64')}`,
      ),
      policy,
    )
  }
})

test('the keys script adds its bytes to stats.scriptBytes.base, and a page without keys reports what it did before', () => {
  const withKeys = compiled([menus('arrows')])
  const without = compiled([menus()])
  const bytes = (s: string) => Buffer.byteLength(s)
  assert.equal(without.stats.scriptBytes.base, bytes(BASE_SCRIPT))
  assert.equal(
    withKeys.stats.scriptBytes.base,
    bytes(BASE_SCRIPT + KEYS_SCRIPT),
  )
  assert.equal(
    withKeys.stats.scriptBytes.base - without.stats.scriptBytes.base,
    bytes(KEYS_SCRIPT),
  )
})

test("a document that uses no keys compiles as it did at beta.9, apart from the bytes of Culm's own scripts, but for the rules of one body Task 1.33 shares and where an anchor's name is written", () => {
  // the script bodies and their hashes are left out: this test is about keys, not about the scripts' text
  const r = compiled([menus(), stateful()])
  assert.equal(
    r.html
      .replace(/<script[^>]*>[\s\S]*?<\/script>/g, '<script></script>')
      .replace(/sha256-[A-Za-z0-9+/=]+/g, 'sha256-'),
    readFileSync(
      new URL('./keys-baseline.ebd27f27.html.txt', import.meta.url),
      'utf8',
    ),
  )
})

test('the editor writes the attribute and no script: nothing handles a key there', () => {
  const r = compiled([menus('arrows')], 'edit')
  assert.deepEqual(r.scripts, [])
  assert.ok(!r.html.includes(KEYS_SCRIPT))
})

test('a surface refuses keys under surface.trigger, with a sentence, at its node', () => {
  const doc = surfaceDoc(
    n('k', 'column', {
      props: { keys: 'arrows' },
      children: [n('i', 'button', { props: { label: 'i' } })],
    }),
  )
  assert.deepEqual(found(doc), [['POLICY_VIOLATION', 'surface.trigger', 'k']])
  assert.equal(
    validateSite(doc, surfaceRegistry(), PROFILE)[0]!.message,
    'A surface cannot have a setting that moves focus with the arrow keys. Remove keys.',
  )
  // the same container without keys is fine, and a surface compile of the refused one writes nothing
  assert.deepEqual(
    found(
      surfaceDoc(
        n('k', 'column', {
          children: [n('i', 'button', { props: { label: 'i' } })],
        }),
      ),
    ),
    [],
  )
  const r = compileSurface(doc, {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.equal(r.ok, false)
})

test('a plug-in kind with a setting of its own named keys is accepted on a surface', () => {
  const r = surfaceRegistry()
  r.use({
    name: 'pad',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    kinds: {
      keypad: {
        ...KINDS.divider,
        label: 'Keypad',
        props: { keys: { type: 'text' } },
      },
    },
  })
  const doc = surfaceDoc(n('p', 'keypad', { props: { keys: '123' } }))
  const profile = { ...PROFILE, kinds: [...PROFILE.kinds, 'keypad'] }
  assert.deepEqual(validateSite(doc, r, profile), [])
})

test('wave 5: a linked row, a current button and a menubar whose buttons open anchored menus are accepted in a keys container, and their items are written as a[href] and button inside it', () => {
  const card = {
    ...node('card', 'row', [text('ct', 'card')]),
    props: { link: { url: 'https://x.org/card' } },
  } as Node
  const cur = {
    ...node('here', 'button'),
    props: { label: 'here', current: true },
  } as Node
  const k = {
    ...node('k', 'column', [item('a'), card, cur]),
    props: { keys: 'arrows' },
  } as Node
  const opener = {
    ...node('file', 'button'),
    props: { label: 'file', opens: 'm1', command: 'toggle-popover' },
  } as Node
  const bar = {
    ...node('bar', 'row', [opener]),
    props: { keys: 'arrows' },
  } as Node
  const m1 = {
    ...node('m1', 'column', [item('new')]),
    props: { layer: 'popover-auto', keys: 'arrows' },
    style: { base: { anchor: { side: 'bottom', align: 'start' } } },
  } as Node
  assert.deepEqual(validateSite(siteWith([k, bar, m1]), reg), [])
  const html = /<main[\s\S]*<\/main>/.exec(compiled([k, bar, m1]).html)![0]
  assert.match(
    html,
    /<div class="c\d+" data-keys><button class="c\d+" type="button">a<\/button><a class="c\d+" href="https:\/\/x\.org\/card">[\s\S]*?<\/a><button [^>]*aria-current="page"[^>]*>here<\/button><\/div>/,
  )
  assert.match(
    html,
    /<div class="c\d+" data-keys><button [^>]*popovertarget="w-m1"[^>]*>file<\/button><\/div><div class="c\d+" id="w-m1" data-keys popover="auto" style="--s-a:--s-a-m1">/,
  )
})
