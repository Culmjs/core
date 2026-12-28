// Task 1.48: `props.openOn: 'hover'`: a button also opens its popover when the mouse rests on it or the keyboard focus comes to it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage } from '../../src/compile/index.ts'
import { KINDS } from '../../src/document/kinds.ts'
import { validateSite, type Node } from '../../src/index.ts'
import {
  BASE_SCRIPT,
  HOVER_SCRIPT,
  KEYS_SCRIPT,
} from '../../src/scripts/scriptsMin.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'
import { found, n, surfaceDoc } from '../surfaceKit.ts'

const reg = sampleRegistry()
const compiled = (children: Node[], mode: 'live' | 'edit' = 'live') => {
  const r = compilePage(siteWith(children), 'home', { registry: reg, mode })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const btn = (id: string, props: object = {}): Node => ({
  ...node(id, 'button'),
  props: { label: id, ...props },
})
const HOVER = { opens: 'lay', command: 'toggle-popover', openOn: 'hover' }
const layer = (kids: Node[], props: object = {}): Node => ({
  ...node('lay', 'column', kids),
  props: { layer: 'popover-auto', ...props },
})
const tagOf = (html: string) =>
  /<button[^>]*popovertarget="w-lay"[^>]*>/.exec(html)![0]
const NONE =
  'Its openOn opens a popover, and this button has none to open: give it opens and the command toggle-popover or show-popover, or give it a link beside its opens, or remove openOn.'
const said = (props: object, lay: object = {}) =>
  validateSite(siteWith([btn('b', props), layer([text('t', 'x')], lay)]), reg)
    .filter(p => p.nodeId === 'b')
    .map(p => [p.path, p.message])

test('openOn marks the button data-hover and adds the hover script as the last part of the base script; without it the page is byte for byte as before', () => {
  const kids = (more: object) => [
    btn('b', { opens: 'lay', command: 'toggle-popover', ...more }),
    layer([btn('in')], { keys: 'arrows' }),
  ]
  const r = compiled(kids({ openOn: 'hover' })),
    plain = compiled(kids({}))
  assert.match(tagOf(r.html), / data-hover[ >]/)
  assert.equal(r.scripts[0]!.code, BASE_SCRIPT + KEYS_SCRIPT + HOVER_SCRIPT)
  assert.equal(r.scripts.length, 1, 'no states script')
  assert.equal(plain.scripts[0]!.code, BASE_SCRIPT + KEYS_SCRIPT)
  const strip = (s: string) =>
    s
      .replace(HOVER_SCRIPT, '')
      .replace(/ data-hover/, '')
      .replace(/sha256-[A-Za-z0-9+/=]+/g, '')
  assert.equal(strip(r.html), strip(plain.html))
  assert.equal(r.css, plain.css)
})

test('a layer of words and pictures only is read out with the button that opens it on hover; one with a link or a control is not, nor is one opened by a click, and no role is written', () => {
  const described = (kids: Node[], props: object = HOVER) => {
    const { html } = compiled([btn('b', props), layer(kids)])
    assert.doesNotMatch(html, / role=/)
    return /aria-describedby="([^"]*)"/.exec(tagOf(html))?.[1]
  }
  const words = node('r', 'row', [text('t', 'Adds it to the library')])
  assert.equal(described([words]), 'w-lay')
  assert.equal(described([words, btn('in')]), undefined)
  assert.equal(
    described([
      text('t', '', {
        props: {
          level: 'p',
          runs: [{ text: 'more', link: { url: 'https://x.org' } }],
        },
      }),
    ]),
    undefined,
  )
  assert.equal(
    described([words], { opens: 'lay', command: 'toggle-popover' }),
    undefined,
  )
})

test('openOn goes beside a command that shows a popover, of either kind, and is refused elsewhere at props.openOn', () => {
  assert.deepEqual(KINDS.button.props.openOn!.options, ['hover'])
  for (const command of ['toggle-popover', 'show-popover'])
    for (const lay of ['popover-auto', 'popover-manual'])
      assert.deepEqual(said({ ...HOVER, command }, { layer: lay }), [])
  for (const props of [
    { openOn: 'hover' },
    { openOn: 'hover', link: { url: 'https://x.org' } },
    { ...HOVER, command: 'hide-popover' },
  ])
    assert.deepEqual(said(props), [['props.openOn', NONE]])
  assert.deepEqual(
    validateSite(
      siteWith([
        btn('b', { ...HOVER, command: 'show-modal' }),
        {
          ...node('lay', 'column', [
            text('h', 'T', { props: { level: 'h2', runs: [{ text: 'T' }] } }),
          ]),
          props: { layer: 'dialog' },
        },
      ]),
      reg,
    )
      .filter(p => p.nodeId === 'b')
      .map(p => p.path),
    ['props.openOn'],
  )
  for (const openOn of ['focus', '', true, 1, null])
    assert.deepEqual(said({ ...HOVER, openOn }), [
      ['props.openOn', 'Its openOn is not one of the choices: "hover".'],
    ])
  assert.deepEqual(
    validateSite(
      siteWith([{ ...node('b', 'row'), props: { openOn: 'hover' } }]),
      reg,
    ).map(p => p.path),
    ['props.openOn'],
  )
})

test("a component's button with openOn is judged at its use: an override that takes its command to another is refused there, one that sets openOn on an opener is taken", () => {
  const use = (part: object, over: object) =>
    validateSite(
      siteWith(
        [
          {
            ...node('u1', 'instance'),
            component: 'card',
            overrides: { go: { props: over } },
          } as unknown as Node,
        ],
        {
          components: [
            {
              id: 'card',
              name: 'Card',
              props: [],
              variants: [],
              root: node('cr', 'column', [
                btn('go', part),
                layer([text('t', 'x')]),
              ]),
            },
          ],
        } as never,
      ),
      reg,
    ).map(p => [p.path, p.message])
  const plain = { opens: 'lay', command: 'toggle-popover' }
  assert.deepEqual(use(plain, { openOn: 'hover' }), [])
  assert.deepEqual(
    use(HOVER, { command: 'hide-popover' }).map(x => x[1]),
    [NONE],
  )
})

test('a link or a submit with opens and openOn and no command names its layer in data-hover, and keeps its own click', () => {
  const HOVERS = { opens: 'lay', openOn: 'hover' }
  const link = { link: { url: 'https://x.org' } }
  const words = [text('t', 'A card')]
  const r = compiled([
    btn('b', { ...HOVERS, ...link }),
    {
      ...layer(words),
      style: { base: { anchor: { side: 'bottom' } } },
    } as Node,
  ])
  const a = /<a [^>]*>/.exec(r.html)![0]
  assert.match(a, / href="https:\/\/x\.org"/)
  assert.match(a, / data-hover="w-lay"/)
  assert.match(a, / aria-describedby="w-lay"/)
  assert.match(a, /anchor-name:--s-a-lay/)
  assert.doesNotMatch(a, /popovertarget|commandfor/)
  assert.ok(r.scripts[0]!.code!.endsWith(HOVER_SCRIPT))
  assert.deepEqual(said({ ...HOVERS, ...link }), [])
  // with nothing to click it is not a link: it still needs a command
  assert.deepEqual(
    said(HOVERS).map(x => x[0]),
    ['props.openOn', 'props.command'],
  )
  assert.deepEqual(said({ opens: 'lay', ...link }), [
    ['props.command', 'Its command and its target go together.'],
  ])
  assert.deepEqual(
    said({ ...HOVERS, ...link }, { layer: 'dialog', label: 'x' }).map(
      x => x[0],
    ),
    ['props.opens'],
  )
  assert.deepEqual(
    said({ ...HOVERS, ...link, opens: 'gone' }).map(x => x[0]),
    ['props.opens'],
  )
  const form = compiled([
    {
      ...node('f', 'form', [btn('b', { ...HOVERS, type: 'submit' })]),
    } as Node,
    layer(words),
  ])
  assert.match(
    form.html,
    /<button(?=[^>]* type="submit")(?=[^>]* data-hover="w-lay")[^>]*>/,
  )
})

test('a button with a tip keeps it as its one description, and its layer adds none', () => {
  const words = [text('t', 'A card')]
  const { html } = compiled([
    btn('b', { ...HOVER, tip: 'Short' }),
    layer(words),
  ])
  assert.match(tagOf(html), / aria-description="Short"/)
  assert.match(tagOf(html), / data-hover[ >]/)
  assert.doesNotMatch(tagOf(html), /aria-describedby/)
})

test('the editor writes no mark and runs no script for openOn', () => {
  const r = compiled([btn('b', HOVER), layer([text('t', 'x')])], 'edit')
  assert.deepEqual(r.scripts, [])
  assert.doesNotMatch(r.html, /data-hover|aria-describedby/)
})

test('a surface refuses openOn under surface.overlay', () => {
  assert.ok(
    found(
      surfaceDoc(n('b', 'button', { props: { label: 'b', openOn: 'hover' } })),
    ).some(p => p[1] === 'surface.overlay' && p[2] === 'b'),
  )
})
