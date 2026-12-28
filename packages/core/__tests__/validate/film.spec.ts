import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BASE_SCRIPT,
  compilePage,
  validateSite,
  type Node,
  type Trigger,
} from '../../src/index.ts'
import { FILM_SCRIPT, LAYER_SCRIPT } from '../../src/scripts/scriptsMin.ts'
import {
  node,
  projectsList,
  sampleRegistry,
  siteWith,
  siteWithProjectsList,
} from '../kit.ts'

const reg = sampleRegistry()
const film = (props: object = {}): Node => ({
  ...node('reel', 'video'),
  props: { assetId: 'walk.mp4', muted: true, autoplay: true, ...props },
})
const press = (id: string, act: Trigger['do']): Node => ({
  ...node(id, 'button'),
  props: { label: id },
  on: [{ on: 'click', do: act }],
})
const held = (...children: Node[]): Node => ({
  ...node('hold', 'box', children),
  state: [{ name: 'reelon', values: 'on-off', initial: 'off' }],
})
const said = (...nodes: Node[]) =>
  validateSite(siteWith(nodes), reg).map(p => [p.path, p.message])

test('a film that starts by itself is silent, can be stopped, and names a state in reach', () => {
  assert.deepEqual(said(film()), [])
  assert.deepEqual(
    said(
      held(
        film({ controls: false, playing: 'reelon' }),
        press('stop', { pause: 'reel' }),
      ),
    ),
    [],
  )
  for (const [nodes, path, message] of [
    [
      [film({ muted: false })],
      'props.autoplay',
      'A browser starts only a silent video: add muted.',
    ],
    [
      [film({ controls: false })],
      'props.controls',
      'A film that plays by itself needs a way to stop it: leave its controls on, or add a button with do: { "pause": "reel" }.',
    ],
    [
      [film({ controls: false }), press('start', { play: 'reel' })],
      'props.controls',
      'A film that plays by itself needs a way to stop it: leave its controls on, or add a button with do: { "pause": "reel" }.',
    ],
    [
      [film({ playing: 'reelon' })],
      'props.playing',
      'playing names an on or off state that this node or the nodes around it hold.',
    ],
    [
      [film({ autoplay: false, playing: 'reelon' })],
      'props.playing',
      'playing says whether a film with autoplay plays: add autoplay, or remove playing.',
    ],
  ] as const)
    assert.deepEqual(said(...nodes), [[path, message]])
})

/** A site whose page has a live list with `row` in its row. */
const liveSite = (row: Node) => {
  const list = projectsList('pl')
  list.children![0]!.children!.push(row)
  list.live = { source: 'rows', load: 'view' }
  const doc = siteWithProjectsList({
    backends: [{ name: 'api', url: 'https://api.example.com' }],
    liveSources: [
      { name: 'rows', backend: 'api', path: '/rows', method: 'GET' },
    ],
  })
  doc.pages[0]!.root.children = [list]
  return doc
}

test('a film in a row of a live list cannot start by itself', () => {
  assert.deepEqual(
    validateSite(liveSite(film()), reg).map(p => [p.nodeId, p.path, p.message]),
    [
      [
        'reel',
        'props.autoplay',
        'A live list copies its rows after the page scripts have run, so a video in a row cannot start by itself. Remove autoplay, or move the video out of the list.',
      ],
    ],
  )
  assert.deepEqual(validateSite(liveSite(film({ autoplay: false })), reg), [])
})

test('the page says it with data-auto, carries the film part last', () => {
  const page = (...nodes: Node[]) => {
    const r = compilePage(siteWith(nodes), 'home', {
      registry: reg,
      mode: 'live',
      links: {
        page: s => s,
        file: id => `/f/${id}`,
        form: () => '/_forms',
      },
    })
    assert.ok(r.ok, JSON.stringify(r.problems))
    return r
  }
  const r = page(
    held(
      film({ controls: false, playing: 'reelon', poster: 'walk.jpg' }),
      press('stop', { pause: 'reel' }),
    ),
  )
  const tag = /<video[^>]*>/.exec(r.html)![0]
  assert.match(tag, / data-auto="data-s-reelon"/)
  assert.match(tag, / preload="none"/)
  assert.doesNotMatch(tag, /autoplay|controls/)
  assert.equal(r.scripts[0]!.code, BASE_SCRIPT + FILM_SCRIPT)
  assert.match(page(film()).html, /<video[^>]* data-auto="" preload="metadata"/)
  // with a button that hides itself the layer part comes first
  const both = page(
    held(film({ playing: 'reelon' }), {
      ...press('stop', { pause: 'reel' }),
      style: {
        when: [{ state: 'reelon', is: 'off', decl: { hidden: true } }],
      },
    }),
  )
  assert.equal(both.scripts[0]!.code, BASE_SCRIPT + LAYER_SCRIPT + FILM_SCRIPT)
  assert.ok(!page(film({ autoplay: false })).html.includes(FILM_SCRIPT))
})
